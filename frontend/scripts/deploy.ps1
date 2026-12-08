# Builds the site and publishes it to S3 + CloudFront.
# Usage (from the frontend folder):  .\scripts\deploy.ps1 -Bucket my-bucket -DistributionId E123ABC
param(
  [Parameter(Mandatory = $true)][string]$Bucket,
  [Parameter(Mandatory = $true)][string]$DistributionId
)
$ErrorActionPreference = 'Stop'

if (-not (Test-Path '.env.production')) { throw 'Missing .env.production. Copy .env.production.example and fill it in.' }

npm ci
if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
npm run build
if ($LASTEXITCODE -ne 0) { throw 'build failed' }

# Hashed files never change under the same name, so they can be cached for a year.
aws s3 sync dist "s3://$Bucket" --delete --exclude 'index.html' --cache-control 'public,max-age=31536000,immutable'
if ($LASTEXITCODE -ne 0) { throw 'upload failed' }
# index.html points to the newest files, so browsers must always re-check it.
aws s3 cp dist/index.html "s3://$Bucket/index.html" --cache-control 'no-cache' --content-type 'text/html'
if ($LASTEXITCODE -ne 0) { throw 'index.html upload failed' }

aws cloudfront create-invalidation --distribution-id $DistributionId --paths '/*' | Out-Null
Write-Host 'Done. The new version is live in a minute or two.'
