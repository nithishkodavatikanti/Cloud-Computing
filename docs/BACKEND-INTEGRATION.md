# Backend and frontend integration

The browser talks only to the FastAPI backend, which talks to PostgreSQL and Redis.
The request and response formats are in `frontend/docs/API-CONTRACT.md`.

## Endpoints

| Access | Endpoints |
| --- | --- |
| Public | `GET /products` (`search`, `category`, `sort`, `page`, `page_size`), `GET /products/{id}`, `/health`, `/ready` |
| Signed in | `POST /orders`, `GET /orders`, `GET /orders/{id}` (own orders; admins any) |
| Admin | `POST /products`, `PUT /products/{id}`, `DELETE /products/{id}`, `POST /products/{id}/restock`, `GET /admin/orders`, `PUT /orders/{id}/status` |

- A signed-in user without a Cognito group is treated as a customer.
- Shipping is 4.90 EUR, free from 50 EUR (`app/order_routes.py` and `frontend/src/utils/cart.js` must match).
- Cancelling an order does **not** put the items back into stock.

## Database

Tables are created at application start. An older `products` table is upgraded automatically
(price to `NUMERIC(10,2)`, new columns `image_url`, `featured`).

```sql
CREATE TABLE orders (
  id              SERIAL PRIMARY KEY,
  order_number    VARCHAR(20) UNIQUE NOT NULL,
  user_id         VARCHAR(64) NOT NULL,               -- Cognito "sub"
  status          VARCHAR(20) NOT NULL DEFAULT 'Processing',
  payment_method  VARCHAR(20) NOT NULL,
  subtotal        NUMERIC(10,2) NOT NULL,
  shipping        NUMERIC(10,2) NOT NULL DEFAULT 0,
  total           NUMERIC(10,2) NOT NULL,
  full_name       VARCHAR(200) NOT NULL,
  email           VARCHAR(256) NOT NULL,
  street          VARCHAR(200) NOT NULL,
  postal_code     VARCHAR(20)  NOT NULL,
  city            VARCHAR(100) NOT NULL,
  country         VARCHAR(100) NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE order_items (
  id          SERIAL PRIMARY KEY,
  order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id  INTEGER REFERENCES products(id) ON DELETE SET NULL,
  name        VARCHAR(200) NOT NULL,
  price       NUMERIC(10,2) NOT NULL,
  quantity    INTEGER NOT NULL CHECK (quantity > 0)
);
```

## Login modes

**Local demo login** (default in `docker-compose.yml`): the backend accepts the frontend's demo
tokens. Anyone who can reach the API could claim to be admin, so it needs `DEV_AUTH=true` **and**
`ENVIRONMENT=local` **and** no Cognito values, and the ports listen on `127.0.0.1` only.

**Real Cognito**: in the root `.env` set `COGNITO_AWS_REGION`, `COGNITO_USER_POOL_ID`,
`COGNITO_APP_CLIENT_ID` and `VITE_USE_MOCK_AUTH=false`, then `docker compose up --build`.
Add your admin to the group:

```bash
aws cognito-idp admin-add-user-to-group --user-pool-id <ID> --username <email> --group-name admin
```

## Still open for AWS

- **HTTPS for the API.** The CloudFront site is HTTPS, but the load balancer has only HTTP unless a
  certificate is set. Browsers block that combination.
- **Frontend settings.** Fill `frontend/.env.production` (see `frontend/docs/DEPLOYMENT.md`).
- The AWS dev stack now also allows `http://localhost:5173`; apply Terraform and refresh the instances.
