# CloudShop frontend

React storefront and admin portal for the Cloud Computing team project
(React + Vite + Tailwind CSS, hosted on S3 + CloudFront, login with AWS Cognito).

## Quick start
```
npm install
npm run dev        # http://localhost:5173
```
By default the app uses the project backend on `http://localhost:8080` (start it as described in the
root README) with the **demo login**. For demo data without a backend, set `VITE_USE_MOCK_DATA=true`
and `VITE_USE_MOCK_ORDERS=true` in `.env`.

| Demo account | Password | Role |
|---|---|---|
| admin@example.com | Admin@1234 | admin |
| demo@example.com | Demo@1234 | customer |

New sign-ups in demo mode are confirmed with the code `123456`.

## Features
**Shop:** product list with search, category filter, sorting and pagination, product pages,
cart (saved in the browser), checkout, order confirmation.
**Account:** sign up with email code, sign in, forgot/reset password, profile, order history and details.
**Admin (admin group only):** dashboard, product add/edit/delete, order status management,
inventory with restock and low-stock warnings, system status (`/health`, `/ready`).

## Settings (`.env`)
| Variable | Meaning |
|---|---|
| `VITE_API_URL` | Backend address, for example `http://localhost:8080` |
| `VITE_USE_MOCK_DATA` | `true` = demo products/orders, `false` = real backend |
| `VITE_USE_MOCK_AUTH` | `true` = demo login, `false` = real Cognito |
| `VITE_COGNITO_USER_POOL_ID` | From the team's Terraform output |
| `VITE_COGNITO_CLIENT_ID` | From the team's Terraform output |

Restart `npm run dev` after changing `.env`. These values are public in the browser, so
never put secrets or AWS access keys in them. `.env` is not committed; copy `.env.example`.

## Going from demo to real
1. Backend ready? Implement `docs/API-CONTRACT.md`, set `VITE_API_URL` and `VITE_USE_MOCK_DATA=false`.
2. Cognito ready? Set `VITE_USE_MOCK_AUTH=false` and the two Cognito values. No code changes.
3. Test: sign up, confirm by email, log in, order, then log in as an admin-group user.
Demo mode and real mode are separate: demo orders and accounts do not carry over.

## Project structure
```
src/
  components/   reusable pieces (Navbar, ProductCard, RequireAuth, AdminLayout, ...)
  contexts/     login state and cart state
  hooks/        useAuth, useCart, useAsync
  layouts/      MainLayout (navbar + page + footer)
  pages/        one file per page; pages/admin/ for the admin portal
  routes/       AppRoutes.jsx: every URL and who may open it
  services/     ALL data access: productService, orderService, healthService, authService, apiClient
                (each has a demo mode and a real mode; pages never call fetch directly)
  utils/        formatting, validation, cart math, stock levels
docs/           API-CONTRACT.md (for the backend team), DEPLOYMENT.md
scripts/        deploy.ps1 / deploy.sh
```

## Commands
| Command | What it does |
|---|---|
| `npm run dev` | development server with live reload |
| `npm run build` | production build into `dist/` |
| `npm run preview` | serve the production build locally |
| `npm run lint` | check the code |

## Security notes
- Hiding admin pages in the browser is only for tidiness. The backend must check the Cognito token
  and the `admin` group on every protected request (see the contract).
- The shop is a demo: no payments are taken and no card data is collected.

## More
- Backend interface: `docs/API-CONTRACT.md`
- Publishing the site: `docs/DEPLOYMENT.md`
