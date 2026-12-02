# Cognito backend authentication integration

This patch integrates Cognito JWT verification and role-based access control into the existing FastAPI app. It uses the existing Terraform Cognito groups `admin` and `customer` (lowercase).

## Files added
- `app/auth.py`: verifies Cognito RS256 access tokens and enforces roles.
- `app/auth_routes.py`: provides `GET /auth/me`.
- `app/tests/test_auth.py`: tests authentication and Admin/Customer access rules.

## Existing files updated
- `app/config.py`, `app/main.py`, `app/requirements.txt`
- `.env.example`, `docker-compose.yml`
- `terraform/modules/compute/*` and `terraform/environments/{dev,prod}/main.tf`
- `docs/SECURITY.md`

## Local setup
1. Extract/merge this patch into the root of your existing repository (do not replace the repository with a new project).
2. Copy `.env.example` to `.env`.
3. Set `COGNITO_AWS_REGION`, `COGNITO_USER_POOL_ID`, and `COGNITO_APP_CLIENT_ID` in `.env`. These values are available from the Terraform dev outputs after Cognito is provisioned.
4. Keep `FRONTEND_ORIGINS=http://localhost:5173` for the Vite development server, or set it to the actual frontend origin.
5. Rebuild and start the stack: `docker compose up --build -d`.
6. Check `http://localhost:8000/docs` and `GET /auth/me`. `/auth/me` requires a Cognito access token.

Terraform output commands (run from `terraform/environments/dev` after `terraform apply`):
- `terraform output -raw cognito_user_pool_id`
- `terraform output -raw cognito_user_pool_client_id`

The region is the `region` value configured for the Terraform environment (for this project, the example region is `eu-central-1`).

## Frontend connection contract
The React app authenticates with the Cognito public App Client, obtains the Cognito **access token**, then calls the API with:
`Authorization: Bearer <access-token>`

Call `GET /auth/me` to obtain the verified user's `role` (`admin`, `customer`, or `unassigned`). The frontend may use the role for navigation, but the backend remains the security boundary. Do not send a role value from the browser as proof of permission.

## Important limitations
- This patch implements backend token verification and role checks. It does not create React login screens or Cognito sign-up forms; those belong in the frontend and should be coordinated with the frontend teammate.
- The current backend has product read endpoints and an `/admin/seed` endpoint, but it does not yet contain product POST/PUT/DELETE routes. Those still need to be implemented as part of the team's product CRUD task and protected with `Depends(require_admin)`.
- Actual sign-in cannot be tested until the Cognito User Pool/App Client exist and a user has been assigned to the `admin` or `customer` group.
- The test suite requires all packages in `app/requirements.txt`. Run `cd app && pytest -q` after installing them.
