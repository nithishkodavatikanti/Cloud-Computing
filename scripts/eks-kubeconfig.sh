#!/usr/bin/env bash
# Write .kube/eks-config for the CloudShop EKS cluster. kubectl gets a fresh
# token from scripts/bin/aws on every call, so no AWS CLI install is needed.
#   scripts/eks-kubeconfig.sh && export KUBECONFIG=$PWD/.kube/eks-config
set -euo pipefail
source "$(dirname "$0")/common.sh"
export PATH="$REPO_ROOT/scripts/bin:$PATH"
TF_DIR="$REPO_ROOT/terraform/environments/eks"
out() { (cd "$TF_DIR" && terraform output -raw "$1"); }
CLUSTER="$(out cluster_name)"; REGION="$(out region)"
mkdir -p "$REPO_ROOT/.kube"
read -r ENDPOINT CA < <(aws eks describe-cluster --region "$REGION" --name "$CLUSTER" \
  --query 'cluster.[endpoint,certificateAuthority.data]' --output text)
umask 077
cat > "$REPO_ROOT/.kube/eks-config" <<YAML
apiVersion: v1
kind: Config
clusters:
  - name: $CLUSTER
    cluster: { server: $ENDPOINT, certificate-authority-data: $CA }
contexts:
  - name: $CLUSTER
    context: { cluster: $CLUSTER, user: $CLUSTER, namespace: cloudshop }
current-context: $CLUSTER
users:
  - name: $CLUSTER
    user:
      exec:
        apiVersion: client.authentication.k8s.io/v1beta1
        command: $REPO_ROOT/scripts/bin/aws
        args: [eks, get-token, --region, $REGION, --cluster-name, $CLUSTER, --output, json]
        interactiveMode: Never
YAML
echo "$REPO_ROOT/.kube/eks-config"
