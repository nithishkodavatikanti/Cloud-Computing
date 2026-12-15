#!/usr/bin/env bash
# Flash-sale load test: BUYERS people try to buy the same product at once.
#
#   scripts/flash-sale.sh                     # local stack, 50,000 buyers for 100 items
#   scripts/flash-sale.sh dev                 # AWS dev (needs the two tokens below)
#
# Settings (environment): BUYERS=50000 STOCK=100 VUS=2000 P95_MS=2000
#   PRODUCT="Field Automatic Watch"
# AWS only: CUSTOMER_TOKEN and ADMIN_TOKEN = Cognito ACCESS tokens of a
#   customer and an admin (all buyers share the customer token).
#
# Runs k6 (load-testing/flash-sale.js) in Docker, so nothing needs installing.
# PASS = exactly STOCK orders, everybody else "sold out", 0 errors,
# 0 oversold, p95 under P95_MS. The output is saved in load-testing/results/.
set -euo pipefail
source "$(dirname "$0")/common.sh"
require_cmd docker

TARGET="${1:-local}"
case "$TARGET" in
  local)
    NETWORK=(--network cloud-computing_sre-net)
    URL="http://nginx:80"
    TOKEN=""
    ADMIN="demo:flash-admin:admin" # demo login, only accepted by the local stack
    ;;
  dev)
    require_cmd terraform
    [ -n "${CUSTOMER_TOKEN:-}" ] && [ -n "${ADMIN_TOKEN:-}" ] || die "Set CUSTOMER_TOKEN and ADMIN_TOKEN (Cognito access tokens)."
    NETWORK=()
    URL="$(terraform -chdir="$REPO_ROOT/terraform/environments/dev" output -raw api_base_url)"
    TOKEN="$CUSTOMER_TOKEN"
    ADMIN="$ADMIN_TOKEN"
    ;;
  *) die "usage: flash-sale.sh [local | dev]" ;;
esac

BUYERS="${BUYERS:-50000}"
STOCK="${STOCK:-100}"
confirm "Send $BUYERS purchase attempts to $URL (this resets the product's stock to $STOCK)?"

mkdir -p "$REPO_ROOT/load-testing/results"
OUT="$REPO_ROOT/load-testing/results/flash-sale-$TARGET-$(date +%Y%m%d-%H%M%S).txt"
log "Running k6, results go to ${OUT#"$REPO_ROOT"/}"

docker run --rm "${NETWORK[@]+"${NETWORK[@]}"}" --ulimit nofile=65535 \
  -v "$REPO_ROOT/load-testing:/lt:ro" \
  -e URL="$URL" -e TOKEN="$TOKEN" -e ADMIN_TOKEN="$ADMIN" \
  -e BUYERS="$BUYERS" -e STOCK="$STOCK" -e VUS="${VUS:-2000}" -e P95_MS="${P95_MS:-2000}" \
  -e PRODUCT="${PRODUCT:-Field Automatic Watch}" \
  grafana/k6 run -q /lt/flash-sale.js 2>&1 | tee "$OUT"

status="${PIPESTATUS[0]}"
[ "$status" -eq 0 ] && log "PASS: no overselling, no errors." || die "FAIL: a threshold was crossed (see above)."
