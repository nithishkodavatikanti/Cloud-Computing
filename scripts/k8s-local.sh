#!/usr/bin/env bash
# CloudShop on a local Kubernetes cluster (kind: 1 control plane + 2 workers).
#
#   scripts/k8s-local.sh up       create the cluster (once), build + load images, deploy, wait
#   scripts/k8s-local.sh deploy   rebuild images and roll out (cluster already up)
#   scripts/k8s-local.sh status   pods, nodes and the HPA
#   scripts/k8s-local.sh down     delete the cluster
#
# Same ports as Docker Compose (shop 5173, api 8080, Grafana 3000, Prometheus 9090),
# so stop Compose first (make down). Needs: docker, kubectl, kind (~/.local/bin/kind).
set -euo pipefail
source "$(dirname "$0")/common.sh"
cd "$REPO_ROOT"

CLUSTER=cloudshop
KIND="${KIND:-$(command -v kind || echo "$HOME/.local/bin/kind")}"
KUBECTL=(kubectl --context "kind-$CLUSTER")
NS=cloudshop

build_images() {
  log "Building images"
  docker build -q -t cloudshop/api:local app >/dev/null
  docker build -q -t cloudshop/indexer:local -f app/indexer.Dockerfile app >/dev/null
  docker build -q -t cloudshop/frontend:local \
    --build-arg VITE_API_URL=http://localhost:8080 --build-arg VITE_USE_MOCK_AUTH=true frontend >/dev/null
  log "Loading images into the cluster nodes"
  "$KIND" load docker-image --name "$CLUSTER" cloudshop/api:local cloudshop/indexer:local cloudshop/frontend:local >/dev/null
}

apply() {
  log "Applying manifests (k8s/overlays/local)"
  kubectl kustomize --load-restrictor LoadRestrictionsNone k8s/overlays/local | "${KUBECTL[@]}" apply -f - >/dev/null
  "${KUBECTL[@]}" -n "$NS" rollout restart deployment/api deployment/indexer deployment/frontend >/dev/null 2>&1 || true
  log "Waiting for pods (Cassandra takes about a minute)"
  for sts in postgres elasticsearch mongo cassandra; do
    "${KUBECTL[@]}" -n "$NS" rollout status "statefulset/$sts" --timeout=300s >/dev/null
  done
  for dep in redis api indexer frontend prometheus grafana; do
    "${KUBECTL[@]}" -n "$NS" rollout status "deployment/$dep" --timeout=300s >/dev/null
  done
}

metrics_server() {
  # The HPA needs CPU numbers. kind's kubelets use self-signed certificates.
  if ! "${KUBECTL[@]}" -n kube-system get deployment metrics-server >/dev/null 2>&1; then
    log "Installing metrics-server (for the HPA)"
    "${KUBECTL[@]}" apply -f https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml >/dev/null
    "${KUBECTL[@]}" -n kube-system patch deployment metrics-server --type=json \
      -p '[{"op":"add","path":"/spec/template/spec/containers/0/args/-","value":"--kubelet-insecure-tls"}]' >/dev/null
  fi
}

case "${1:-up}" in
  up)
    if docker compose ps -q nginx 2>/dev/null | grep -q .; then
      die "Docker Compose is running and uses the same ports. Stop it first: make down"
    fi
    if ! "$KIND" get clusters 2>/dev/null | grep -qx "$CLUSTER"; then
      log "Creating kind cluster '$CLUSTER' (1 control plane + 2 workers)"
      "$KIND" create cluster --config k8s/kind-cluster.yaml >/dev/null
    fi
    metrics_server
    build_images
    apply
    log "CloudShop is running on Kubernetes"
    "${KUBECTL[@]}" -n "$NS" get pods -o wide
    printf '\nShop http://localhost:5173  API http://localhost:8080  Grafana http://localhost:3000  Prometheus http://localhost:9090\n'
    ;;
  deploy) build_images; apply; log "Rolled out" ;;
  status)
    "${KUBECTL[@]}" get nodes
    "${KUBECTL[@]}" -n "$NS" get pods -o wide
    "${KUBECTL[@]}" -n "$NS" get hpa
    ;;
  down) "$KIND" delete cluster --name "$CLUSTER" ;;
  *) die "usage: $0 up|deploy|status|down" ;;
esac
