#!/usr/bin/env bash
# Post sample reviews for the first products, so the shop shows ratings in a demo.
# Local only: uses the demo login (DEV_AUTH). Safe to run twice (one review per customer).
#   scripts/seed-reviews.sh [API_URL]     default http://localhost:8080
set -euo pipefail
API="${1:-http://localhost:8080}"

ids=$(curl -sf "$API/products?page_size=10&sort=featured" | python3 -c 'import sys,json; print(" ".join(str(p["id"]) for p in json.load(sys.stdin)["items"]))')

reviews=(
  'Anna|5|Exactly as described|Arrived quickly and works perfectly.|quality,fast delivery|'
  'Ben|4|Good value|Does the job well, packaging could be better.|price|packaging'
  'Chloe|5|Love it|Second one I bought, still great.|design,battery|'
  'David|3|Okay|Fine for the price, nothing special.|price|average build'
)

posted=0
for id in $ids; do
  for i in "${!reviews[@]}"; do
    (( (id + i) % 4 == 3 )) && continue   # not every product gets every review
    IFS='|' read -r author rating title body pros cons <<<"${reviews[$i]}"
    body=$(python3 -c 'import json,sys; a=sys.argv; print(json.dumps({"rating":int(a[2]),"title":a[3],"body":a[4],"pros":[p for p in a[5].split(",") if p],"cons":[c for c in a[6].split(",") if c],"author":a[1]}))' \
      "$author" "$rating" "$title" "$body" "$pros" "$cons")
    code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/products/$id/reviews" \
      -H "Authorization: Bearer demo:reviewer-$author:customer" -H 'Content-Type: application/json' -d "$body")
    [[ $code == 201 ]] && posted=$((posted + 1))
  done
done
echo "Posted $posted reviews (409 = already there, skipped)."
