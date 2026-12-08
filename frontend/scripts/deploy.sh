#!/usr/bin/env bash
# Builds the site and publishes it to S3 + CloudFront.
# Usage (from the frontend folder): ./scripts/deploy.sh my-bucket E123ABC
set -euo pipefail
BUCKET="${1:?Usage: deploy.sh BUCKET DISTRIBUTION_ID}"
DIST="${2:?Usage: deploy.sh BUCKET DISTRIBUTION_ID}"

[ -f .env.production ] || { echo "Missing .env.production. Copy .env.production.example and fill it in."; exit 1; }

npm ci
npm run build

aws s3 sync dist "s3://$BUCKET" --delete --exclude 'index.html' --cache-control 'public,max-age=31536000,immutable'
aws s3 cp dist/index.html "s3://$BUCKET/index.html" --cache-control 'no-cache' --content-type 'text/html'
aws cloudfront create-invalidation --distribution-id "$DIST" --paths '/*' > /dev/null
echo "Done. The new version is live in a minute or two."
