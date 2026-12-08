# CloudShop: API contract between frontend and backend

This is exactly what the React frontend sends and expects when `VITE_USE_MOCK_DATA=false`.
Items marked **NEW** do not exist in the backend README yet and must be agreed and built.

Base URL: `VITE_API_URL` (no trailing slash). All bodies are JSON (`Content-Type: application/json`).

## 1. Authentication and roles

- Login is done in the browser with AWS Cognito (email + password, emailed confirmation code).
- For every API call the frontend sends the **Cognito ACCESS token** (not the ID token):
  `Authorization: Bearer <access_token>`. If nobody is logged in, no header is sent.
- This matches the existing backend (`app/auth.py`), which verifies: signature (Cognito JWKS), `iss`
  (the user pool), `exp`, `token_use = "access"` and `client_id` (access tokens have no `aud`).
  The access token has no email or name, so the frontend reads those from the ID token for display only.
- Roles come from the token claim `cognito:groups`: `admin` or `customer`.
  **The frontend only hides admin pages. The backend must enforce roles itself.**
- Who is calling (`userId`) is the token's `sub`. The frontend never sends a user id.

| Access | Rule |
|---|---|
| Public (no token) | `GET /products`, `GET /products/{id}`, `GET /health`, `GET /ready` |
| `customer` or `admin` group | `POST /orders`, `GET /orders`, `GET /orders/{id}` (own orders only) |
| `admin` group only | product create/update/delete/restock, `GET /admin/orders`, `PUT /orders/{id}/status`, and `GET /orders/{id}` for any order |

Errors: use normal HTTP codes. The frontend reads only the code: `401` not logged in / bad token,
`403` wrong role, `404` not found (also use 404 when a customer asks for someone else's order),
`422`/`400` invalid input, `5xx` server error. A JSON error body is optional.

## 2. Products

Product object (this is what every endpoint returns):

```json
{ "id": 1, "name": "Mechanical Keyboard", "description": "Compact keyboard...",
  "price": 89.5, "stock": 60, "category": "Electronics" }
```
`price` is a number in euros. Optional extra fields the frontend can use later:
`image` (S3/CloudFront URL), `featured`, `bestSeller` (booleans).

### GET /products
Query parameters (all optional):

| Param | Meaning |
|---|---|
| `search` | text; match name, description or category, case-insensitive |
| `category` | exact category name |
| `sort` | `featured` (default), `price-asc`, `price-desc`, `name-asc` **NEW** |
| `page` | starts at 1 |
| `page_size` | the frontend asks for up to **100** |

Response:
```json
{ "items": [ ...products ], "total": 42, "page": 1, "page_size": 12, "has_next": true }
```
`search`, `category` and `sort` are **NEW** if the backend does not support them yet. The category
list on the website is built from the product list (there is no categories endpoint).

### GET /products/{id}
Returns one product object, or `404`.

### POST /products (admin) **NEW**
Body: `{ "name", "description", "price", "stock", "category" }`
(`price` number above 0, `stock` whole number 0 or more). Returns the created product (`201` or `200`).

### PUT /products/{id} (admin) **NEW**
Same body as POST. Returns the updated product, or `404`.

### DELETE /products/{id} (admin) **NEW**
Returns `204` (no body) or `200`. `404` if unknown.

### POST /products/{id}/restock (admin) **NEW**
Body: `{ "quantity": 10 }` (whole number above 0). Adds to the stock and returns the updated product.

## 3. Orders

### POST /orders (logged in) 
Request (the frontend sends **no prices and no user id**, the backend must work out both):
```json
{
  "items": [ { "productId": 1, "quantity": 2 } ],
  "shippingAddress": { "fullName": "Max Mustermann", "email": "max@example.com",
                       "street": "Hauptstr. 1", "postalCode": "74072", "city": "Heilbronn", "country": "Germany" },
  "paymentMethod": "card"
}
```
`paymentMethod` is `card`, `paypal` or `transfer`. **No card numbers are ever sent.** The shop is a demo
and takes no real payment.

The backend must: check stock, take prices from the database, calculate
`subtotal`, `shipping` (0 when the subtotal is 50 or more, otherwise the agreed fee) and `total`,
reduce the stock, set `status = "Processing"`, and store the order with the token's `sub`.
Response: the full order object (below). Return `409`/`422` if something is out of stock.

Order object:
```json
{
  "id": "CS-2026-00001",
  "status": "Processing",
  "createdAt": "2026-12-02T18:30:00Z",
  "items": [ { "productId": 1, "name": "Mechanical Keyboard", "price": 89.5, "quantity": 2 } ],
  "shippingAddress": { "fullName": "...", "email": "...", "street": "...", "postalCode": "...", "city": "...", "country": "..." },
  "paymentMethod": "card",
  "subtotal": 179.0, "shipping": 0, "total": 179.0
}
```
`status` is one of `Processing`, `Shipped`, `Delivered`, `Cancelled`.
`id` can be any unique string. `createdAt` must be an ISO 8601 date-time.
Field names are camelCase here, unlike the product list (`page_size`, `has_next`).
If the backend prefers snake_case everywhere, tell the frontend team and we change one file.

### GET /orders (logged in)
The orders of the **calling user only**, newest first. Returns an array of order objects.

### GET /orders/{id} (logged in)
One order. Customers get their own orders only, admins can open any. Otherwise `404`.

### GET /admin/orders (admin) **NEW**
All orders of all customers, newest first, as an array of order objects.

### PUT /orders/{id}/status (admin) **NEW**
Body: `{ "status": "Shipped" }`. Returns the updated order. `404` if unknown, `422` for an invalid status.

## 4. System status

### GET /health and GET /ready (public)
The status page shows any `2xx` answer as healthy and anything else as a problem, plus the response
time and the JSON body. Suggested bodies: `{ "status": "ok" }` for `/health`;
`/ready` should return a non-2xx code (for example `503`) when the database is unreachable.

## 5. Cross-origin (CORS) and security checklist

- The website runs on a CloudFront domain, the API on another, so the API must send CORS headers:
  allow the CloudFront origin, methods `GET, POST, PUT, DELETE, OPTIONS`, and headers
  `Authorization, Content-Type`. Do not use `*` together with credentials.
- Never trust prices, totals, user ids or roles sent from the browser.
- Use HTTPS only (CloudFront in front of the site, an HTTPS URL for the API).
- The frontend stores the Cognito session in the browser (the Cognito library does this). Keep the
  app client without a secret, as in the Terraform.

## 6. Questions for the backend team

1. Which of the **NEW** endpoints can you build, and by when? (Until then the frontend runs on demo data.)
2. Do you want snake_case or camelCase in order objects?
3. What is the shipping fee below 50 €?
4. What do `/health` and `/ready` return exactly?
5. Do product images come from S3? If yes, please add an `image` URL to the product object.
