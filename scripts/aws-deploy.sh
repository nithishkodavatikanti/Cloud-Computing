#!/usr/bin/env bash
# One-command AWS deployment (and update) of the whole platform.
#
#   scripts/aws-deploy.sh [dev|prod] [-y]
#
# 1. terraform init (remote S3 state if backend.hcl exists, else local state)
# 2. create the ECR repository (first run only)
# 3. build the API image and push it as :<git-sha> and :latest
# 4. terraform apply (everything else)
# 5. build the React app against the new stack and upload it to S3 / CloudFront
# 6. roll the EC2 instances so they run the new image (instance refresh)
#
# Needs: aws CLI v2 (logged in), terraform >= 1.7, docker, node 22 + npm, jq.
set -euo pipefail
source "$(dirname "$0")/common.sh"

ENV="${1:-dev}"; AUTO="${2:-}"
case "$ENV" in dev|prod) ;; *) die "usage: aws-deploy.sh [dev|prod] [-y]";; esac
for c in aws terraform docker npm jq git; do require_cmd "$c"; done
APPROVE=(); [ "$AUTO" = "-y" ] && APPROVE=(-auto-approve)

TF_DIR="$REPO_ROOT/terraform/environments/$ENV"
tf() { terraform -chdir="$TF_DIR" "$@"; }
out() { tf output -raw "$1"; }

# --- 1. init ------------------------------------------------------------------
if [ -f "$TF_DIR/backend.hcl" ]; then
  log "terraform init (remote state from backend.hcl)"
  rm -f "$TF_DIR/backend_override.tf"
  tf init -input=false -backend-config=backend.hcl
else
  warn "No backend.hcl - using LOCAL state in $TF_DIR (fine for one person; see README)."
  printf 'terraform {\n  backend "local" {}\n}\n' > "$TF_DIR/backend_override.tf"
  tf init -input=false
fi

# --- 2. registry --------------------------------------------------------------
log "Ensuring the ECR repository exists"
tf apply -input=false -auto-approve -target=module.registry
REPO_URL="$(out ecr_repository_url)"
REGION="$(aws configure get region || true)"; REGION="${AWS_REGION:-${REGION:-eu-central-1}}"

# --- 3. image -----------------------------------------------------------------
SHA="$(git -C "$REPO_ROOT" rev-parse --short HEAD)"
log "Building API image $REPO_URL:$SHA"
aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "${REPO_URL%%/*}"
docker build --platform linux/amd64 -t "$REPO_URL:$SHA" -t "$REPO_URL:latest" "$REPO_ROOT/app"
docker push "$REPO_URL:$SHA"
docker push "$REPO_URL:latest"

# --- 4. infrastructure ----------------------------------------------------------
log "terraform apply ($ENV)"
tf apply -input=false "${APPROVE[@]}"

SITE="$(out site_url)"
POOL_ID="$(out cognito_user_pool_id)"
CLIENT_ID="$(out cognito_user_pool_client_id)"
BUCKET="$(out frontend_bucket_name)"
DIST="$(out cloudfront_distribution_id)"
ASG="$(out asg_name)"

# --- 5. frontend ----------------------------------------------------------------
log "Building the React app for $SITE"
(
  cd "$REPO_ROOT/frontend"
  export VITE_API_URL="$SITE/api"
  export VITE_USE_MOCK_DATA=false VITE_USE_MOCK_ORDERS=false VITE_USE_MOCK_AUTH=false
  export VITE_COGNITO_USER_POOL_ID="$POOL_ID" VITE_COGNITO_CLIENT_ID="$CLIENT_ID"
  npm ci --no-audit --no-fund
  npm run build
)
aws s3 sync "$REPO_ROOT/frontend/dist" "s3://$BUCKET" --delete --exclude index.html \
  --cache-control "public,max-age=31536000,immutable"
aws s3 cp "$REPO_ROOT/frontend/dist/index.html" "s3://$BUCKET/index.html" \
  --cache-control "no-cache" --content-type "text/html"
aws cloudfront create-invalidation --distribution-id "$DIST" --paths "/*" >/dev/null

# --- 6. roll instances onto the new image ------------------------------------------
if aws autoscaling describe-instance-refreshes --auto-scaling-group-name "$ASG" \
     --query 'InstanceRefreshes[?Status==`InProgress`]' --output text | grep -q .; then
  warn "An instance refresh is already running (started by terraform); not starting another."
else
  log "Starting rolling instance refresh of $ASG"
  aws autoscaling start-instance-refresh --auto-scaling-group-name "$ASG" \
    --preferences '{"MinHealthyPercentage":50,"InstanceWarmup":180}' >/dev/null
fi

# --- done ------------------------------------------------------------------------------
log "Waiting for the API to answer through CloudFront (new instances take ~3-5 min)..."
for _ in $(seq 1 60); do
  if curl -fsS "$SITE/api/health" >/dev/null 2>&1; then
    log "API healthy: $(curl -fsS "$SITE/api/health")"
    break
  fi
  sleep 10
done
log "Shop:          $SITE"
log "Admin portal:  $SITE/admin   (make an admin: scripts/make-admin.sh $ENV you@example.com)"
log "Dashboard:     CloudWatch -> Dashboards -> $(out dashboard_name)"
