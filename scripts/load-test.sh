#!/usr/bin/env bash
# Run the Locust load test headless and keep CSV + HTML results.
# Usage: load-test.sh [users] [spawn-rate] [duration] [host]
#   host defaults to the local stack (http://nginx:80 inside Docker).
#   For AWS pass the API base URL, e.g. "$(terraform -chdir=terraform/environments/dev output -raw api_base_url)",
#   and export COGNITO_REGION, COGNITO_CLIENT_ID, LOADTEST_USERNAME, LOADTEST_PASSWORD for the checkout flow.
set -euo pipefail
source "$(dirname "$0")/common.sh"
require_cmd docker
USERS="${1:-200}"; RATE="${2:-10}"; DURATION="${3:-10m}"; HOST="${4:-http://nginx:80}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$REPO_ROOT/load-testing/results"
cd "$REPO_ROOT"
log "Running Locust against $HOST: $USERS users, $RATE/s spawn, $DURATION"
docker compose --profile loadtest run --rm --no-deps locust \
  -f /mnt/locust/locustfile.py --host "$HOST" \
  --headless -u "$USERS" -r "$RATE" -t "$DURATION" \
  --csv "/mnt/locust/results/loadtest_$TS" --html "/mnt/locust/results/loadtest_$TS.html" || true
log "Results: load-testing/results/loadtest_$TS*.csv and loadtest_$TS.html"
