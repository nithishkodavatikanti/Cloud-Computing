#!/usr/bin/env bash
# Delete the whole EKS environment (stops all costs). Volumes of the
# StatefulSets are deleted first, so no orphaned EBS volumes keep costing money.
set -euo pipefail
source "$(dirname "$0")/common.sh"
export PATH="$REPO_ROOT/scripts/bin:$PATH"
TF_DIR="$REPO_ROOT/terraform/environments/eks"
[ "${1:-}" = "-y" ] || confirm "Destroy the EKS environment (all data in it is lost)?"
if [ -f "$REPO_ROOT/.kube/eks-config" ]; then
  export KUBECONFIG="$REPO_ROOT/.kube/eks-config"
  log "Deleting the cloudshop namespace (pods and their EBS volumes)"
  kubectl delete namespace cloudshop --wait=true --timeout=300s >/dev/null 2>&1 || warn "Cluster not reachable, continuing"
fi
(cd "$TF_DIR" && terraform destroy -input=false -auto-approve)
rm -f "$REPO_ROOT/.kube/eks-config"
log "EKS environment destroyed."
