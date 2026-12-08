# Deploying the frontend to S3 + CloudFront

The site is a static build (`dist/` folder) in a **private** S3 bucket, served by CloudFront.
CloudFront also forwards `/api/*` to the backend load balancer, so the shop and its API share
one HTTPS address (no mixed content, no CORS).

## The normal way: one command for everything

From the project folder (needs the AWS CLI signed in, Terraform, Docker, Node 22):

```bash
scripts/aws-deploy.sh dev
```

It creates or updates the infrastructure, then builds this app with the right values and uploads it:

| Build variable | Value it gets |
|---|---|
| `VITE_API_URL` | `https://<cloudfront-domain>/api` (Terraform output `api_base_url`) |
| `VITE_USE_MOCK_DATA`, `VITE_USE_MOCK_ORDERS`, `VITE_USE_MOCK_AUTH` | `false` |
| `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID` | Terraform outputs `cognito_user_pool_id`, `cognito_user_pool_client_id` |

These values end up in the public JavaScript; they are not secrets.

## Frontend only (after the stack exists)

```bash
cd frontend
cp .env.production.example .env.production   # fill in the values from the table above
./scripts/deploy.sh "$(terraform -chdir=../terraform/environments/dev output -raw frontend_bucket_name)" \
                    "$(terraform -chdir=../terraform/environments/dev output -raw cloudfront_distribution_id)"
```

(Windows: `.\scripts\deploy.ps1 -Bucket ... -DistributionId ...`.) The script uploads the hashed files with
a one-year cache, `index.html` with no cache, deletes old files, and invalidates CloudFront.

## How the hosting is set up (Terraform, `terraform/modules/frontend`)
- S3 bucket with "Block all public access" on; only this CloudFront distribution may read it (Origin Access Control).
- React Router: a CloudFront Function sends page addresses without a file extension (`/admin`, `/products/3`)
  to `index.html`. API errors (401/403/404) are passed through unchanged.
- `/api/*`: never cached, all headers (including `Authorization`) forwarded, `/api` prefix removed.
- AWS managed security headers (HSTS, X-Frame-Options, ...) on every page.

## Check after deploying
- Open the CloudFront URL, sign up, confirm the email code, log in, add to cart, check out.
- Open `/admin` directly and press F5: the page must still load.
- Admin → System status shows the real `/health` and `/ready`.

## Troubleshooting
| Problem | Cause |
|---|---|
| White page, console says a file is missing | Old `index.html` cached. Run an invalidation for `/index.html`. |
| `AccessDenied` XML page | The bucket is empty or the OAC bucket policy is missing. Re-run the deploy. |
| API calls return 403 `{"detail":"Forbidden"}` from the load balancer | Called the ALB directly. Use the CloudFront URL + `/api`. |
| API calls return 502/504 | No healthy instance yet (first boot takes ~3-5 minutes). |
| Login says the pool or client does not exist | Wrong `VITE_COGNITO_*` values, or rebuilt without them. |
| Shop still shows demo products | `VITE_USE_MOCK_DATA` is not `false` in the build. |
| Logged in but ordering gives 403 | The user is in no Cognito group (sign-up confirmation Lambda failed); add them to `customer`. |
