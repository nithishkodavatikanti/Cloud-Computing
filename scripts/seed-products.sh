#!/usr/bin/env bash
# Replace the product catalogue with the demo catalogue in app/seed_data.py.
#
#   scripts/seed-products.sh                 # local stack (uses the demo admin login)
#   scripts/seed-products.sh dev <TOKEN>     # AWS dev: TOKEN = an admin's Cognito access token
#
# Calls POST /admin/seed, which deletes all products and loads the catalogue.
# Orders keep their item names and prices. Disabled in prod.
set -euo pipefail
source "$(dirname "$0")/common.sh"
require_cmd curl python3

TARGET="${1:-local}"
case "$TARGET" in
  local)
    API="${API_URL:-http://localhost:8080}"
    TOKEN="demo:seed-admin:admin" # demo login, only accepted by the local stack
    ;;
  dev)
    require_cmd terraform
    [ $# -ge 2 ] || die "usage: seed-products.sh dev <admin-id-token>"
    API="$(terraform -chdir="$REPO_ROOT/terraform/environments/dev" output -raw api_base_url)"
    TOKEN="$2"
    ;;
  *) die "usage: seed-products.sh [local | dev <admin-id-token>]" ;;
esac

confirm "Replace ALL products at $API with the demo catalogue?"

code="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "Authorization: Bearer $TOKEN" "$API/admin/seed")"
case "$code" in
  200) ;;
  401 | 403) die "Not allowed ($code): the token must belong to a user in the admin group." ;;
  404) die "Seeding is disabled here (prod) or the URL is wrong: $API" ;;
  *) die "Seeding failed with HTTP $code." ;;
esac

summary="$(curl -s "$API/products?page_size=100" | python3 -c '
import collections, json, sys
items = json.load(sys.stdin)["items"]
by_cat = collections.Counter(p["category"] for p in items)
print(f"{len(items)} products: " + ", ".join(f"{c} {n}" for c, n in sorted(by_cat.items())))
')"
log "Catalogue loaded. $summary"
