#!/usr/bin/env bash
# Deploy CloudShop to Amazon EKS + the serverless back office (eu-north-1).
#
#   scripts/eks-deploy.sh [-y]      -y: no questions (terraform -auto-approve)
#
#  1. terraform init (S3 state if backend.hcl exists, else local state)
#  2. ECR repositories, then build + push the api and indexer images (linux/amd64)
#  3. terraform apply: VPC, EKS, RDS, ElastiCache, Cognito, CloudFront, EventBridge,
#     Step Functions, Lambda, SES, alarms
#  4. kubeconfig, app-secrets (from Secrets Manager), kubectl apply k8s/overlays/aws
#  5. React build -> S3, CloudFront invalidation, wait for /api/health
#
# Costs money while it runs (about $0.40/hour). Tear down: scripts/eks-destroy.sh
# Needs: docker, kubectl, ~/.aws credentials. terraform and the AWS CLI may be
# installed or not: scripts/bin has container wrappers for both.
set -euo pipefail
source "$(dirname "$0")/common.sh"
export PATH="$REPO_ROOT/scripts/bin:$PATH"
AUTO="${1:-}"
for c in docker kubectl git python3; do require_cmd "$c"; done

TF_DIR="$REPO_ROOT/terraform/environments/eks"
tf() { (cd "$TF_DIR" && terraform "$@"); }
out() { tf output -raw "$1"; }
APPROVE=(); [ "$AUTO" = "-y" ] && APPROVE=(-auto-approve)
[ "$AUTO" = "-y" ] || confirm "Create the EKS environment in eu-north-1 (about \$0.40/hour until scripts/eks-destroy.sh)?"

# --- 1. init ------------------------------------------------------------------------
if [ -f "$TF_DIR/backend.hcl" ]; then
  rm -f "$TF_DIR/backend_override.tf"
  tf init -input=false -backend-config=backend.hcl >/dev/null
else
  warn "No backend.hcl: local state in $TF_DIR"
  printf 'terraform {\n  backend "local" {}\n}\n' > "$TF_DIR/backend_override.tf"
  tf init -input=false >/dev/null
fi

# --- 2. images ------------------------------------------------------------------------
log "Creating the ECR repositories"
tf apply -input=false -auto-approve -target=module.registry -target=aws_ecr_repository.indexer >/dev/null
API_REPO="$(out ecr_api_url)"; IDX_REPO="$(out ecr_indexer_url)"; REGION="eu-north-1"  # targeted apply does not write outputs that need other modules
TAG="$(git -C "$REPO_ROOT" rev-parse --short HEAD)$(git -C "$REPO_ROOT" diff --quiet -- app || echo -dirty)"
log "Building and pushing images ($TAG, linux/amd64)"
aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "${API_REPO%%/*}" >/dev/null
docker buildx build --platform linux/amd64 -t "$API_REPO:$TAG" --push "$REPO_ROOT/app"
docker buildx build --platform linux/amd64 -t "$IDX_REPO:$TAG" -f "$REPO_ROOT/app/indexer.Dockerfile" --push "$REPO_ROOT/app"

# --- 3. infrastructure ---------------------------------------------------------------
log "terraform apply (EKS takes about 15 minutes the first time)"
tf apply -input=false ${APPROVE[@]+"${APPROVE[@]}"}

CLUSTER="$(out cluster_name)"; SITE="$(out site_url)"

# --- 4. Kubernetes ----------------------------------------------------------------------
"$REPO_ROOT/scripts/eks-kubeconfig.sh" >/dev/null
export KUBECONFIG="$REPO_ROOT/.kube/eks-config"
log "kubectl: $(kubectl get nodes --no-headers | wc -l | tr -d ' ') nodes ready in $CLUSTER"

kubectl apply -f "$REPO_ROOT/k8s/base/namespace.yaml" >/dev/null
log "Creating app-secrets from Secrets Manager"
secret() { aws secretsmanager get-secret-value --region "$REGION" --secret-id "$1" --query SecretString --output text; }
DB_JSON="$(secret "$(out db_secret_arn)")"
DATABASE_URL="$(python3 -c '
import json, sys, urllib.parse as u
s = json.loads(sys.argv[1])
user, password = u.quote(s["username"], safe=""), u.quote(s["password"], safe="")
print("postgresql+psycopg://%s:%s@%s:5432/%s?sslmode=require" % (user, password, sys.argv[2], sys.argv[3]))
' "$DB_JSON" "$(out db_address)" "$(out db_name)")"
REDIS_URL="rediss://:$(python3 -c 'import sys,urllib.parse as u; print(u.quote(sys.argv[1], safe=""))' "$(secret "$(out redis_secret_arn)")")@$(out redis_endpoint):6379/0"
kubectl -n cloudshop create secret generic app-secrets \
  --from-literal=DATABASE_URL="$DATABASE_URL" --from-literal=REDIS_URL="$REDIS_URL" \
  --from-literal=SERVICE_KEY="$(secret "$(out service_key_secret_arn)")" \
  --dry-run=client -o yaml | kubectl apply -f - >/dev/null
unset DB_JSON DATABASE_URL REDIS_URL

log "Applying k8s/overlays/aws"
kubectl kustomize "$REPO_ROOT/k8s/overlays/aws" | sed \
  -e "s#__ECR_API__#$API_REPO#g" -e "s#__ECR_INDEXER__#$IDX_REPO#g" -e "s#__TAG__#$TAG#g" \
  -e "s#__REGION__#$REGION#g" -e "s#__EVENT_BUS__#$(out event_bus_name)#g" \
  -e "s#__POOL_ID__#$(out cognito_user_pool_id)#g" -e "s#__CLIENT_ID__#$(out cognito_user_pool_client_id)#g" \
  -e "s#__SITE__#$SITE#g" | kubectl apply -f - >/dev/null
for sts in elasticsearch mongo cassandra; do kubectl -n cloudshop rollout status "statefulset/$sts" --timeout=600s >/dev/null; done
for dep in api indexer; do kubectl -n cloudshop rollout status "deployment/$dep" --timeout=600s >/dev/null; done
kubectl -n cloudshop get pods -o wide

# --- 5. frontend ------------------------------------------------------------------------
log "Building the React app for $SITE"
docker run --rm -v "$REPO_ROOT/frontend:/src:ro" -v "$REPO_ROOT/frontend/dist-eks:/out" \
  -e VITE_API_URL="$SITE/api" -e VITE_USE_MOCK_DATA=false -e VITE_USE_MOCK_ORDERS=false -e VITE_USE_MOCK_AUTH=false \
  -e VITE_COGNITO_USER_POOL_ID="$(out cognito_user_pool_id)" -e VITE_COGNITO_CLIENT_ID="$(out cognito_user_pool_client_id)" \
  node:22-alpine sh -c 'cp -r /src /w && cd /w && rm -rf node_modules dist && npm ci --no-audit --no-fund >/dev/null && npm run build >/dev/null && rm -rf /out/* && cp -r dist/. /out/'
BUCKET="$(out frontend_bucket_name)"
(cd "$REPO_ROOT/frontend" && aws s3 sync dist-eks "s3://$BUCKET" --delete --exclude index.html --cache-control "public,max-age=31536000,immutable" >/dev/null \
  && aws s3 cp dist-eks/index.html "s3://$BUCKET/index.html" --cache-control no-cache --content-type text/html >/dev/null)
aws cloudfront create-invalidation --distribution-id "$(out cloudfront_distribution_id)" --paths "/*" >/dev/null

log "Waiting for the API through CloudFront"
for _ in $(seq 1 60); do
  if curl -fsS "$SITE/api/health" >/dev/null 2>&1; then log "API healthy: $(curl -fsS "$SITE/api/health")"; break; fi
  sleep 10
done
log "Shop:            $SITE"
log "kubectl:         export KUBECONFIG=$REPO_ROOT/.kube/eks-config"
log "Step Functions:  AWS console -> Step Functions -> cs-eks-order-fulfilment (one execution per order)"
log "Tear down:       scripts/eks-destroy.sh"
