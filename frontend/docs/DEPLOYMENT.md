# Deploying the frontend to S3 + CloudFront

The site is a static build (`dist/` folder). Hosting: a **private** S3 bucket, served by CloudFront.

## 0. Before you build
1. Get the real values from your team: API URL, User Pool ID, App Client ID.
2. Copy `.env.production.example` to `.env.production` and fill it in.
   Vite bakes these values into the build, so **rebuild after every change**.
   They are public in the browser, so never put secrets or AWS keys in them.
3. Run `npm run build`, then `npm run preview` and click through the shop once.

## 1. One-time AWS setup (console or Terraform)
1. **S3 bucket**: create it, keep "Block all public access" ON.
2. **CloudFront distribution**: origin = the bucket, with **Origin Access Control (OAC)**.
   Let CloudFront update the bucket policy. Default root object: `index.html`.
   Viewer protocol: redirect HTTP to HTTPS.
3. **Single-page-app routing** (needed, or `/admin` and `/products/3` give errors on refresh):
   Error pages: map **403** and **404** to `/index.html` with response code **200**.
4. **Cognito**: add the CloudFront URL (`https://dxxxx.cloudfront.net`) to the app client's allowed
   callback and sign-out URLs if your team's pool uses them (direct sign-in from the app does not need it).
5. **Backend CORS**: allow the CloudFront URL (see docs/API-CONTRACT.md, section 5).

## 2. Every release
Windows (PowerShell), from the `frontend` folder:
```
.\scripts\deploy.ps1 -Bucket YOUR_BUCKET -DistributionId YOUR_DISTRIBUTION_ID
```
Mac/Linux:
```
./scripts/deploy.sh YOUR_BUCKET YOUR_DISTRIBUTION_ID
```
You need the AWS CLI installed and signed in (`aws configure`, or SSO). The script builds, uploads
the hashed files in `dist/assets` with a one-year cache, uploads `index.html` with no cache, deletes old
files, and invalidates CloudFront.

## 3. Check after deploying
- Open the CloudFront URL, log in, add to cart, check out.
- Open `/admin` directly and press F5: the page must still load (step 1.3).
- Admin → System status shows your real `/health` and `/ready`.
- Browser console (F12) shows no red CORS errors.

## 4. Troubleshooting
| Problem | Cause |
|---|---|
| White page, console says a file is missing | Old `index.html` cached. Run an invalidation for `/index.html`. |
| `AccessDenied` XML page | OAC bucket policy missing, or the SPA error mapping is not set. |
| API calls fail with a CORS error | Backend does not allow the CloudFront origin or the `Authorization` header. |
| Login says the pool or client does not exist | Wrong `VITE_COGNITO_*` values, or rebuilt without them. |
| Shop still shows demo products | `VITE_USE_MOCK_DATA` is not `false` in `.env.production`. |
