#!/usr/bin/env bash
# Run a local incident simulation.
# Usage: incident-sim.sh <scenario>
# Local Docker stack only. AWS drills are run by hand: see incidents/INCIDENT_CATALOG.md.
# Scenarios: app-crash redis-outage db-outage latency 5xx-spike high-cpu
set -euo pipefail
source "$(dirname "$0")/common.sh"
require_cmd docker
SCENARIO="${1:-}"
[ -n "$SCENARIO" ] || usage "incident-sim.sh <app-crash|redis-outage|db-outage|latency|5xx-spike|high-cpu>"
cd "$REPO_ROOT"

case "$SCENARIO" in
  app-crash)
    log "Simulating application container failure"
    docker compose stop app
    log "Recovery: run scripts/service-recovery.sh app"
    ;;
  redis-outage)
    log "Simulating Redis outage (app should degrade to DB-only mode)"
    docker compose stop redis
    ;;
  db-outage)
    log "Simulating PostgreSQL connection failure"
    docker compose stop postgres
    ;;
  latency)
    log "Injecting 300ms latency into app (via env override)"
    docker compose stop app
    INJECT_LATENCY_MS=300 docker compose up -d app
    ;;
  5xx-spike)
    log "Injecting 50% 5xx error spike into app"
    docker compose stop app
    INJECT_FAILURE_RATE=0.5 docker compose up -d app
    ;;
  high-cpu)
    log "Injecting high CPU load into app workers"
    docker compose stop app
    HIGH_CPU_LOAD=true docker compose up -d app
    ;;
  aws-*)
    die "This script only drills the local stack. Run AWS drills by hand: see 'Running drills on AWS' in incidents/INCIDENT_CATALOG.md."
    ;;
  *) usage "incident-sim.sh <app-crash|redis-outage|db-outage|latency|5xx-spike|high-cpu>" ;;
esac
log "Scenario '$SCENARIO' started. See incidents/ for investigation steps."
