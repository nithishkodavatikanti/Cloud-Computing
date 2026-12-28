# CloudShop: Cloud-Native E-Commerce Platform on AWS (CCws26)

CloudShop is an online shop with two user interfaces: a **storefront** for customers and an **admin portal** for shop staff. It runs on AWS in `eu-north-1` (Stockholm), the only region our AWS organisation allows. The whole platform is defined in Terraform, deployed with one command, and torn down with one command.

| | |
| --- | --- |
| **Frontend** | React 19 + Vite + Tailwind CSS, served by S3 + CloudFront |
| **Backend** | Python FastAPI in Docker on an EC2 Auto Scaling Group behind an Application Load Balancer |
| **Data** | Amazon RDS PostgreSQL (orders, products), Amazon ElastiCache Redis (cache) |
| **Identity** | Amazon Cognito user pool with `customer` and `admin` groups |
| **Observability** | CloudWatch (metrics, JSON logs, dashboard, alarms) + SNS email; Prometheus/Grafana locally |
| **IaC / CI** | Terraform (10 modules, dev + prod), GitHub Actions (lint, tests, `terraform validate`, image and secret scans) |

**Contents:** [Problem](#business-problem) · [Architecture](#architecture) · [Infrastructure as Code](#infrastructure-as-code) · [Security](#security) · [Monitoring](#monitoring) · [User Experience](#user-experience) · [Scalability & Load Testing](#scalability--load-testing) · [Pricing](#pricing) · [Local setup](#local-setup--tests)

## Team

| Member | Role | Main ownership |
| --- | --- | --- |
| **Nithish** | Cloud infrastructure & security | Terraform modules, networking, IAM, Cognito, deployment and teardown |
| **Lalit** | Backend & API | FastAPI, PostgreSQL schema, Redis caching and fallback, JWT/RBAC, pytest suite |
| **Varun** | Frontend & UX | Storefront, admin portal, Cognito sign-up/sign-in, S3/CloudFront hosting |
| **Sid** | SRE, performance & FinOps | CloudWatch/Prometheus/Grafana, alarms, Locust load tests, incident drills, cost model |

## Business problem

A small online retailer wants to sell products online without running its own servers. The requirements:

- **Customers** browse and search without an account, then sign up with their email and order in a few clicks.
- **Staff** manage products, stock and orders in a separate, protected admin area.
- The shop **stays up** when a server or the cache fails, and **handles traffic spikes** (sales, newsletters) without manual work.
- Customer data stays in the EU, and only the right people can change the catalogue or see all orders.
- Costs are **predictable** and low while traffic is small.

---

## Architecture

### AWS architecture

```mermaid
flowchart LR
  user([Customers & admins<br/>browser]) -->|HTTPS| cf

  subgraph edge[Edge]
    cf[CloudFront<br/>one HTTPS domain]
    cognito[Cognito user pool<br/>groups: customer, admin]
  end
  user -->|sign-up / sign-in<br/>SRP over HTTPS| cognito
  cognito -. post-confirmation .-> lambda[Lambda<br/>add to 'customer']

  cf -->|"/*"| s3[(S3 bucket<br/>React build, private)]
  cf -->|"/api/* + secret header"| alb

  subgraph vpc["VPC 10.20.0.0/16 (2 AZs)"]
    subgraph public[Public subnets]
      alb[Application Load Balancer<br/>accepts only CloudFront]
      nat[NAT gateway]
    end
    subgraph private[Private subnets]
      asg[EC2 Auto Scaling Group<br/>2-4 × t3.small<br/>Docker: FastAPI]
      rds[(RDS PostgreSQL 16)]
      redis[(ElastiCache Redis 7<br/>TLS + AUTH)]
    end
  end
  alb --> asg
  asg --> rds
  asg --> redis
  asg -->|ECR, Secrets Manager,<br/>CloudWatch, Cognito JWKS| nat

  ecr[(ECR<br/>API image)] -.pull.-> asg
  sm[(Secrets Manager<br/>DB password, Redis token)] -.read at boot.-> asg
  asg -->|JSON logs, metrics| cw[CloudWatch<br/>dashboard, alarms]
  cw --> sns[SNS → email]
```

**How a request flows:** the browser loads the React app from CloudFront (`https://<id>.cloudfront.net`). API calls go to the **same domain** under `/api/...`. CloudFront strips the prefix, adds a secret `X-Origin-Verify` header and forwards the request to the ALB. The ALB only accepts traffic from CloudFront's IP ranges that carries that header, and passes it to a healthy FastAPI instance in a private subnet. The instance checks the Cognito access token, then reads from Redis or PostgreSQL. Because page and API share one HTTPS origin, there is no mixed content and no CORS.

### Why AWS

We compared the three large providers on what this project needs:

| Need | AWS | Azure | Google Cloud |
| --- | --- | --- | --- |
| User sign-up/sign-in with **groups in the token** | Cognito: groups arrive as the `cognito:groups` JWT claim; free up to 10,000 MAU | Entra External ID: app roles possible, more setup | Identity Platform: custom claims need extra code |
| Managed PostgreSQL + Redis in the same VPC | RDS + ElastiCache | Azure Database + Azure Cache | Cloud SQL + Memorystore |
| CDN + private bucket + path routing to an API in one place | CloudFront (OAC, functions, multiple origins) | Front Door | Cloud CDN + load balancer |
| Terraform provider maturity, examples | Largest | Good | Good |
| EU region | Stockholm, the only region our AWS organisation allows (EU data residency, GDPR) | Germany West Central | Frankfurt |
| Team experience | All four members had used AWS before | Little | Little |

All three could run the shop. AWS won because Cognito gives us roles in the token with no extra code, CloudFront can serve the site and the API under one domain, and the team already knew it. That gave us the most time for reliability and observability work.

### Containers vs. managed services

Our rule: **manage it ourselves only where it is our own code**. Everything stateful or generic is a managed service.

| Component | Choice | Why |
| --- | --- | --- |
| API (our code) | **Docker container on EC2** (Auto Scaling Group) | The same image runs locally and in AWS. EC2 gives us OS-level metrics (memory, disk) and simple CPU target-tracking. We picked it over ECS/Fargate to keep the moving parts few and the idle cost low (two t3.small instances). Moving to ECS later only needs a new compute module. |
| Database | **RDS PostgreSQL** (managed) | Backups, patching, encryption, Multi-AZ failover and a managed master password without any work from us. Orders need transactions and row locks. |
| Cache | **ElastiCache Redis** (managed) | A shared cache for all instances. It is optional: the API falls back to PostgreSQL when Redis is down. |
| Frontend | **S3 + CloudFront** (managed, no servers) | A static build needs no compute. Global edge caching and HTTPS for free with the default certificate. |
| Identity | **Cognito** (managed) | We never store passwords. Email verification, password reset and token signing come built in. |
| Sign-up hook | **Lambda** (serverless) | Runs a few times a day, so a server would be wasted. |
| Image registry | **ECR** (managed) | Private, scanned on push, pulled with the instance role. |
| Local development | **Docker Compose** | Postgres, Redis, Nginx, Prometheus, Grafana and Locust in containers, so the whole team runs the same stack. |

### Reliability and fault tolerance

- **Multi-AZ:** instances, NAT and subnets span two availability zones (three in prod). The ASG replaces any instance the ALB marks unhealthy (`/health`, 15 s interval).
- **Graceful degradation:** if Redis fails, requests go to PostgreSQL with short timeouts. The site stays up and only gets slower. A log metric counts these events.
- **Safe deployments:** rolling instance refresh keeps at least 50 % of instances healthy, with a 180 s warm-up.
- **Order integrity:** an order is one database transaction. Rows are locked in ID order so two buyers can never both take the last item, and prices always come from the database, never from the browser.
- **Probes:** `/health` (liveness) and `/ready` (database reachable). The app shuts down gracefully on `SIGTERM`.

### Local architecture (Docker Compose)

```mermaid
flowchart LR
  browser([Browser :5173]) --> fe[React build<br/>nginx]
  fe --> proxy[Nginx :8080]
  proxy --> app[FastAPI ×4 workers]
  app --> pg[(PostgreSQL)]
  app --> rd[(Redis)]
  prom[Prometheus :9090] -->|scrape /metrics| app
  graf[Grafana :3000] --> prom
  locust[Locust :8089] -.load.-> proxy
```

### How the architecture evolved

| # | Decision | Reason |
| --- | --- | --- |
| 1 | Docker Compose stack first, AWS second | Everybody could build and test the API, UI and monitoring before spending money. |
| 2 | EC2 ASG instead of a single VM | Required elasticity, plus self-healing via ALB health checks. |
| 3 | Redis made optional (fallback to DB) | A cache outage must not take the shop down. |
| 4 | Cognito groups → role checks in FastAPI | Authorization is enforced on the server for every request. The UI only hides links. |
| 5 | API moved behind CloudFront under `/api` | The HTTPS site could not call an HTTP-only ALB (browsers block mixed content). One origin also removes CORS and lets us lock the ALB to CloudFront. |
| 6 | Credentials generated into Secrets Manager | No secret is typed by a person, stored in Git or passed as a Terraform variable. |
| 7 | Post-confirmation Lambda | New sign-ups are placed in `customer` automatically. Tokens without a group are refused. |
| 8 | Dev database is a single-AZ `db.t4g.micro` | Our AWS account is on the Free plan, which only allows micro database classes; it also cuts idle cost. Prod keeps Multi-AZ (see [Pricing](#pricing)). |
| 9 | Region eu-north-1 (Stockholm) | Our AWS organisation allows only this region (service control policy). It is in the EU, and changing region is one Terraform variable. |

---

## Infrastructure as Code

All infrastructure is **Terraform**. Nothing is created by hand in the console.

```text
terraform/
├── bootstrap/          # once per account: S3 state bucket (versioned, KMS) + DynamoDB lock table (+ optional GitHub OIDC role)
├── modules/
│   ├── networking/     # VPC, public + private subnets in 2-3 AZs, IGW, NAT gateway(s), routes
│   ├── security/       # security groups: CloudFront → ALB → app → RDS / Redis
│   ├── registry/       # ECR repository (scan on push, keep last 10 images)
│   ├── compute/        # ALB + listener rule, launch template (IMDSv2, encrypted EBS), ASG + scaling, instance IAM role, app log group
│   ├── database/       # RDS PostgreSQL 16, RDS-managed master secret, parameter group, backups
│   ├── cache/          # ElastiCache Redis 7 (TLS + AUTH), token generated into Secrets Manager
│   ├── auth/           # Cognito user pool, app client, admin/customer groups, post-confirmation Lambda
│   ├── frontend/       # S3 + CloudFront (OAC, /api/* → ALB, SPA routing function, security headers)
│   ├── storage/        # S3 ops bucket (backups, logs) with lifecycle rules
│   └── monitoring/     # SNS topic, CloudWatch alarms, log metric filters, dashboard
└── environments/
    ├── dev/            # 2 AZs, 1 NAT, 2-4 × t3.small, single-AZ db.t4g.micro, 1 Redis node
    └── prod/           # 3 AZs, 3 NAT, 3-12 × t3.medium, Multi-AZ db.r6g.large, 2 Redis nodes, deletion protection
```

`dev` and `prod` use the **same modules** with different sizes, so what we test is what production would run.

### Deploy (one command)

Prerequisites: an AWS account with the AWS CLI signed in (`aws configure` or SSO), Terraform ≥ 1.7, Docker, Node.js 22, `jq`.

```bash
# 1. (optional, recommended for a team) remote state, once per account
terraform -chdir=terraform/bootstrap init
terraform -chdir=terraform/bootstrap apply -var state_bucket_name=ccws26-tfstate-<account-id>
cp terraform/environments/dev/backend.hcl.example terraform/environments/dev/backend.hcl   # fill in the bucket name

# 2. settings (nothing secret in here)
cp terraform/environments/dev/terraform.tfvars.example terraform/environments/dev/terraform.tfvars   # set alert_email

# 3. deploy everything
scripts/aws-deploy.sh dev        # or: make aws-deploy
```

`scripts/aws-deploy.sh` runs these steps; all of them are safe to repeat:

1. `terraform init` (S3 remote state if `backend.hcl` exists, otherwise local state).
2. Creates the ECR repository (`-target=module.registry`).
3. Builds the API image and pushes it as `:<git-sha>` and `:latest`.
4. `terraform apply` for everything else (about 15 minutes the first time; RDS and CloudFront are the slow parts).
5. Builds the React app with the new Cognito IDs and `https://<cloudfront>/api`, uploads it to S3, and invalidates CloudFront.
6. Starts a rolling instance refresh so the instances run the new image, then waits until `/api/health` answers.

It ends by printing the shop URL. Make yourself an admin with `scripts/make-admin.sh dev you@example.com` after signing up, and confirm the SNS subscription email to receive alarms.

An empty database is filled with a demo catalogue of 40 products in five categories (`app/seed_data.py`). To reset it later, run `scripts/seed-products.sh dev <admin-id-token>`.

### Update

Run the same command again. Terraform changes only what differs. A new image triggers a rolling refresh with no downtime, and the frontend is re-uploaded.

### Tear down

```bash
scripts/aws-destroy.sh dev       # or: make aws-destroy
```

In dev, every resource is set up to delete cleanly so the stack can be re-created right away: buckets and the ECR repository are emptied, the Redis secret is deleted immediately, the RDS secret goes with the instance, and there's no deletion protection. The state bucket from `bootstrap/` is kept; delete it separately at the end of the project.

### How the setup stays reliable

- **No hidden manual steps:** the AMI comes from the AWS SSM parameter for the latest Amazon Linux 2023, all credentials are generated, and bucket names include the account ID so they never clash.
- **State locking:** S3 + DynamoDB when `backend.hcl` is used, so two team members can't apply at the same time.
- **CI on every push** (`.github/workflows/`): `terraform fmt -check` and `terraform validate` for dev and prod, a Trivy config scan, ruff + pytest, a Docker build + Trivy image scan (fails on fixable HIGH/CRITICAL), gitleaks and pip-audit.

---

## Security

### Users and roles

Identity is handled by **Amazon Cognito**; the app never sees or stores passwords. The browser signs in with SRP (the password never leaves the browser) and sends the Cognito **access token** as `Authorization: Bearer …` on every API call.

| Role | How someone gets it | Can | Cannot |
| --- | --- | --- | --- |
| **Visitor** (no token) | — | Browse and search products, view product details, use the cart | Check out, see orders, anything in `/admin` |
| **`customer`** | Signs up with email + password, confirms the emailed code. The post-confirmation Lambda adds them to the `customer` group. | Everything a visitor can, plus place orders, see **own** order history and details, view profile | See other people's orders, change products, stock or order status |
| **`admin`** | An existing user is promoted by someone with AWS access: `scripts/make-admin.sh dev email` (`cognito-idp admin-add-user-to-group`). Never possible through sign-up. | Everything a customer can, plus create/edit/delete products, restock, see **all** orders, change order status, view system status | — |

Password policy: at least 8 characters with upper case, lower case, number and symbol. Accounts are recovered via verified email. Tokens expire after 1 hour, refresh tokens after 30 days.

### How authorization is enforced

Every protected endpoint has a FastAPI dependency that **verifies the token on the server**: RS256 signature against the pool's JWKS, issuer, expiry, `token_use = access` and our app client ID. It then checks the group (`app/auth.py`):

| Endpoint | Visitor | customer | admin |
| --- | :---: | :---: | :---: |
| `GET /products`, `GET /products/{id}`, `/health`, `/ready` | ✅ | ✅ | ✅ |
| `POST /orders`, `GET /orders`, `GET /orders/{id}` (own) | 401 | ✅ | ✅ |
| `GET /orders/{id}` (someone else's) | 401 | 404 | ✅ |
| `POST/PUT/DELETE /products…`, `POST /products/{id}/restock` | 401 | 403 | ✅ |
| `GET /admin/orders`, `PUT /orders/{id}/status` | 401 | 403 | ✅ |
| `POST /admin/seed` (demo data, disabled in prod) | 401 | 403 | ✅ |

A token **without** a group gets 403. Another user's order returns 404 rather than 403, so order numbers can't be probed. The React route guard (`RequireAuth`) only decides what is shown; the server is the security boundary. These rules are covered by the pytest suite (`app/tests/test_auth.py`, `test_shop.py`).

### Zero trust: every hop is checked

```mermaid
flowchart LR
  b[Browser] -->|"HTTPS only<br/>(HTTP → redirect)"| cf[CloudFront]
  cf -->|"only from CloudFront IP ranges<br/>+ secret X-Origin-Verify header"| alb[ALB]
  alb -->|"SG: port 8000<br/>from ALB SG only"| ec2[EC2, private subnet<br/>no public IP, no SSH]
  ec2 -->|"SG: 5432 from app SG only<br/>TLS (sslmode=require)"| rds[(RDS)]
  ec2 -->|"SG: 6379 from app SG only<br/>TLS + AUTH token"| redis[(Redis)]
```

- **Network:** application, database and cache run only in private subnets without public IPs. Security groups reference each other, never `0.0.0.0/0`, for every inbound rule. The ALB only admits the AWS-managed CloudFront origin-facing prefix list, and its listener returns 403 unless the secret header is present. Instance egress is limited to 80/443 (packages and AWS APIs via NAT) and to PostgreSQL/Redis inside the VPC.
- **No standing access:** no SSH keys at all. Operators use SSM Session Manager, which is logged in CloudTrail.
- **Instance metadata:** IMDSv2 required (hop limit 1).
- **Encryption:** HTTPS at the edge, TLS to RDS and Redis, encryption at rest for RDS, Redis, EBS, S3 and ECR. The S3 ops bucket denies non-TLS access.
- **Secrets:** the database master password is generated and stored by RDS in Secrets Manager (`manage_master_user_password`), and can be rotated. The Redis token and the CloudFront origin secret are generated by Terraform. Instances read secrets at boot with their IAM role into a root-only env file. Nothing secret is in Git, the AMI, the launch template or `terraform.tfvars`. Terraform state does hold the Redis token, so state lives in an encrypted, versioned S3 bucket with restricted access.
- **Browser hardening:** AWS managed security-headers policy (HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`). CORS only allows `localhost:5173` for local development.
- **Supply chain:** image scan on push (ECR) and in CI (Trivy), dependency audit (pip-audit), secret scanning (gitleaks), and a non-root container user.

### IAM policies (least privilege)

| Principal | Allowed actions | Resources |
| --- | --- | --- |
| **EC2 instance role** (`sre-<env>-app-role`) | `secretsmanager:GetSecretValue` | Exactly two ARNs: the RDS master secret and the Redis token secret |
| | `ecr:BatchGetImage`, `GetDownloadUrlForLayer`, `BatchCheckLayerAvailability` | The project's ECR repository only |
| | `ecr:GetAuthorizationToken` | `*` (this action has no resource scoping) |
| | `logs:CreateLogStream`, `PutLogEvents` | The app log group only |
| | AWS managed `AmazonSSMManagedInstanceCore`, `CloudWatchAgentServerPolicy` | Session Manager; agent metrics |
| **Post-confirmation Lambda role** | `cognito-idp:AdminAddUserToGroup` | User pools in this account and region (the pool ARN can't be referenced, as that would create a dependency cycle) |
| | `logs:CreateLogStream`, `PutLogEvents` | Its own log group |
| **CloudFront** (service principal) | `s3:GetObject` | Frontend bucket, only for our distribution's ARN (`AWS:SourceArn` condition) |
| **GitHub Actions role** (optional, `bootstrap`) | State bucket read/write, lock table | Assumable only by this repository via OIDC (no long-lived keys) |

**Known limitations:** CloudFront reaches the ALB over HTTP inside AWS, because the project has no custom domain for an ACM certificate. The ALB is closed to everyone except CloudFront plus the secret header, but with a domain we would add an HTTPS listener. There is no AWS WAF yet; it would add about $5/month plus usage.

---

## Monitoring

### What we observe

| Layer | Signals | Where |
| --- | --- | --- |
| Edge / load balancer | Requests per minute, target 5xx, target response time, healthy/unhealthy hosts | CloudWatch `AWS/ApplicationELB` |
| Application | **P50/P95/P99 latency**, 5xx count, Redis degraded events: CloudWatch metric filters on the JSON request logs (namespace `sre-<env>/App`) | CloudWatch Logs → metrics |
| Compute | CPU (EC2), memory and disk used (CloudWatch agent), in-service vs. desired instances (ASG) | `AWS/EC2`, `CWAgent`, `AWS/AutoScaling` |
| Data | RDS CPU, connections, free storage; Redis CPU, freeable memory | `AWS/RDS`, `AWS/ElastiCache` |
| Logs | One JSON line per request: `timestamp`, `level`, `request_id`, `method`, `path`, `route`, `status`, `duration_ms`. Boot logs of every instance. 14-day retention in dev, 90 in prod. | Log group `/aws/ec2/sre-<env>-app` |
| Sign-ups | Post-confirmation Lambda logs | `/aws/lambda/ccws26-<env>-post-confirmation` |

All of this is on one **CloudWatch dashboard** (`sre-<env>-dashboard`, Terraform `monitoring` module) with six panels: request rate, latency percentiles, errors, scaling, CPU and memory/connections.

Every response carries an `X-Request-ID` header (generated, or taken from the client), and the same ID is in every log line. A user's error report can be traced to the exact request.

**Useful Logs Insights queries** (log group `/aws/ec2/sre-dev-app`):

```sql
-- slowest endpoints in the last hour
filter message = "http.request.end" | stats avg(duration_ms), pct(duration_ms, 95) as p95, count() by route | sort p95 desc

-- all server errors with their request id
filter message = "http.request.end" and status >= 500 | fields @timestamp, request_id, method, path, status

-- follow one request
filter request_id = "<id from the X-Request-ID header>"
```

### Alerts (CloudWatch alarm → SNS → email)

| Alarm | Condition |
| --- | --- |
| `app-p95-latency` | P95 API latency > 500 ms for 3 minutes (our SLO; also sends OK when it recovers) |
| `alb-5xx-rate` | > 20 target 5xx responses per minute |
| `alb-high-latency` | Average target response time > 1 s |
| `alb-unhealthy-targets` | Any unhealthy target |
| `ec2-cpu-high` | ASG average CPU > 75 % |
| `rds-cpu-high` / `rds-connections-high` / `rds-storage-low` | CPU > 80 %, > 150 connections, free storage below threshold |
| `redis-cpu-high` / `redis-memory-low` | CPU > 80 %, freeable memory below threshold |

**Locally**, Prometheus scrapes `/metrics` (request counters and latency histograms labelled by route template, in-flight requests, DB/Redis availability, cache hits/misses). All uvicorn workers report into one set of numbers (Prometheus multiprocess mode). Grafana has two pre-provisioned dashboards: **Overview** and **Flash Sale (live)** (orders placed, sold-out answers, answers from Redis without the DB, errors, latency; 2 s refresh). The alert rules in `monitoring/prometheus/alert_rules.yml` cover P95 latency, 5xx rate, DB down, Redis down, in-flight overload and app down.

### SLOs

| SLI | Target |
| --- | --- |
| Availability (non-5xx responses) | 99.9 % per month (≈ 43 min error budget) |
| Latency | 95 % of API requests < 500 ms |
| Error rate | < 1 % 5xx |

### Incident drills

`scripts/incident-sim.sh` and the app's fault-injection flags (`INJECT_LATENCY_MS`, `INJECT_FAILURE_RATE`, `HIGH_CPU_LOAD`) reproduce:

1. **Redis outage:** requests keep working through PostgreSQL, and `CacheDegradedEvents` rises.
2. **CPU spike:** `ec2-cpu-high` fires and the ASG scales out.
3. **Unhealthy instance:** the ALB deregisters it and the ASG replaces it.
4. **Slow database:** `app-p95-latency` fires.

The response steps are in `docs/RUNBOOK.md` and `docs/INCIDENT_RESPONSE.md`, and the drill catalogue is in `incidents/INCIDENT_CATALOG.md`.

---

## User Experience

There are two interfaces in one React single-page app, served from the same CloudFront domain:

- **Storefront** (`/`): home page with categories, catalogue with category filter, search and sorting, product pages, cart, checkout, order confirmation, order history, profile, and sign-up/sign-in/password-reset pages.
- **Admin portal** (`/admin`): its own layout without the shop navigation. It has a dashboard (product and order counts, low stock, revenue), product management (search, add, edit, delete), inventory/restock, order management with status changes, and a system status page that shows the live `/health` and `/ready` results.

### Decisions

| Decision | Why |
| --- | --- |
| **React + Tailwind CSS**, one consistent design system (brand colour, cards, buttons, form styles in `utils/formStyles.js`) | A common, well-documented stack. Utility classes keep spacing, colours and states consistent across more than 20 pages. |
| **Static hosting on S3 + CloudFront** | Fast from anywhere, no servers to scale for the UI, and HTTPS by default. |
| **One app, two layouts** instead of two deployments | One login and one build. Admins switch with a link, and the admin area is guarded by role. |
| **No account needed to browse** | Visitors see products immediately. Sign-in is asked for only at checkout, after which the user returns to where they were. |
| **Short sign-up** | Email, password and a 6-digit code. The password rules are shown next to the field and match the Cognito policy. |
| **Clear feedback** | Stock badges ("Only 12 left", "Out of stock"), price summary with free-shipping threshold, inline form errors, loading and empty states, an explicit "Access denied" page. |
| **Responsive and accessible** | Mobile navigation with a menu button, labelled form fields, `aria-live` loading messages, keyboard-usable controls. |
| **Server is the source of truth** | Prices, stock and totals are recalculated by the API, so a tampered cart can't change what an order costs. |

### Screenshots

> These screenshots come from the app in local demo mode (`docker compose up`, demo accounts). Replace them with screenshots of the AWS deployment once it has run.

| Storefront | Catalogue | Product |
| --- | --- | --- |
| ![Home](docs/screenshots/storefront-home.png) | ![Catalogue](docs/screenshots/storefront-catalog.png) | ![Product](docs/screenshots/storefront-product.png) |

| Sign up | Checkout | Order confirmation |
| --- | --- | --- |
| ![Sign up](docs/screenshots/sign-up.png) | ![Checkout](docs/screenshots/checkout.png) | ![Order confirmation](docs/screenshots/order-confirmation.png) |

| Admin dashboard | Admin products | Admin orders |
| --- | --- | --- |
| ![Admin dashboard](docs/screenshots/admin-dashboard.png) | ![Admin products](docs/screenshots/admin-products.png) | ![Admin orders](docs/screenshots/admin-orders.png) |

| Customer opens `/admin` | Mobile |
| --- | --- |
| ![Access denied](docs/screenshots/admin-access-denied.png) | <img src="docs/screenshots/mobile-home.png" alt="Mobile" width="260"> |

More screenshots are in `docs/screenshots/`: cart, order history, inventory, product form.

---

## Scalability & Load Testing

### How the system scales

| Layer | Mechanism |
| --- | --- |
| Static content | CloudFront edge cache, so page assets never reach our servers |
| API | **Auto Scaling Group with target tracking on 60 % average CPU**: min 2, max 4 in dev; min 3, max 12 in prod (prod also tracks ALB requests per target). Instances are stateless, so any instance can serve any user. |
| Reads | Redis caches product lists and details (30 s TTL); writes invalidate the affected keys |
| Hot products (flash sales) | Redis stock gate answers "sold out" without the database; Postgres takes stock with one atomic `UPDATE … WHERE stock >= n` |
| Database | Indexes on name/category, connection pooling. 4 workers × 3 connections per instance = 12 in dev, so 4 instances use at most 48 of the roughly 80 connections a `db.t4g.micro` allows. |
| Payloads | Pagination (max 100 items), gzip at CloudFront |

The ASG publishes group metrics (`GroupInServiceInstances`, `GroupDesiredCapacity`), so every scaling action shows on the dashboard next to latency and CPU.

### Flash sale: 50,000 buyers, one product

The hardest moment for a shop is a drop: thousands of people click "buy" on the same item in the same second. If every click goes to Postgres, they all queue on **one row lock**, so latency grows with every extra buyer.

**How we handle it (three layers):**

1. **Redis stock gate** (`app/stock_gate.py`). A Lua script checks and decrements a per-product counter in one atomic step. Once the item is gone, every further buyer gets an instant `409 Sold out` from Redis and **never touches the database**. However many people click, at most `stock` requests reach Postgres.
2. **Atomic update in Postgres** (`app/order_routes.py`). The order takes stock with `UPDATE … SET stock = stock - n WHERE stock >= n`. Postgres stays the source of truth: even a wrong Redis counter cannot oversell. If Redis is down, the gate is skipped and Postgres alone keeps orders correct (degraded but safe).
3. **A lean request path.** Plain ASGI middleware instead of Starlette's `BaseHTTPMiddleware`, one log line per request, and nginx keepalive to the app (`proxy_http_version 1.1`), so connections are reused instead of exhausting ports.

**Result** (`scripts/flash-sale.sh`: k6, 50,000 purchase attempts, 2,000 at the same time, 100 watches in stock; local Docker stack, 1 app container with 4 workers):

| Version | Throughput | Time for 50,000 buyers | p50 | p95 | p99 | Sold | Oversold | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Before (row lock per order) | 1,117 req/s | ~45 s | 1.77 s | 2.43 s | 2.87 s | 100 | 0 | 0 |
| **After (Redis gate + atomic update)** | **6,349 req/s** | **~8 s** | **324 ms** | **448 ms** | **476 ms** | **100** | **0** | **0** |

That is **5.7× the throughput and 5× lower p95 latency**, and correctness held at every load. The test passes only if exactly 100 orders succeed, everyone else gets "sold out", nothing errors and the final stock is 0. The metric `app_stock_gate_total{result="sold_out"}` counts the buyers turned away without touching the database.

**What this means on AWS.** The app is stateless, so throughput scales with instances; Redis (one counter per product) and Postgres (only `stock` writes) are no longer the bottleneck. The AWS run measures throughput per `t3.small` and multiplies it by the instance count. To answer 50,000 buyers within a few seconds, the ASG is scaled out *before* a planned drop (a scheduled action), because target tracking needs minutes to react to a spike measured in seconds.

On AWS every request carries a real **Cognito access token**, which the API verifies (signature, issuer, expiry, app client, group). `scripts/test-users.sh dev` creates a test customer and a test admin through the Cognito admin API, gives them a fresh random password on every run (nothing is stored) and prints their tokens. `flash-sale.sh dev` calls it automatically.

```bash
scripts/flash-sale.sh                       # local: 50,000 buyers for 100 items
BUYERS=10000 STOCK=50 scripts/flash-sale.sh # smaller run
scripts/flash-sale.sh dev                   # AWS dev, through CloudFront, with real Cognito tokens
```

The step-by-step live demo (what to run, what to show, what to say, what to do if something fails) is in [`docs/DEMO.md`](docs/DEMO.md).

### Test setup

`load-testing/locustfile.py` simulates real shoppers. Each simulated user waits 1-3 s between actions and follows this weighted mix:

| Task | Weight | Request |
| --- | --- | --- |
| Browse catalogue pages | 6 | `GET /products?page=…` |
| Open a product | 4 | `GET /products/{id}` |
| Search | 2 | `GET /products?search=…` |
| **Check out** (signed in with a real Cognito token) | 1 | `POST /orders` + `GET /orders` |

The test goes through CloudFront, just like real users:

```bash
cd terraform/environments/dev
export COGNITO_REGION=eu-north-1
export COGNITO_CLIENT_ID=$(terraform output -raw cognito_user_pool_client_id)
export LOADTEST_USERNAME=loadtest@example.com LOADTEST_PASSWORD='…'   # a confirmed customer account
HOST=$(terraform output -raw api_base_url); cd ../../..

scripts/load-test.sh 50  5 10m "$HOST"     # 1. baseline
scripts/load-test.sh 400 10 15m "$HOST"    # 2. ramp-up until the ASG scales out
# 3. Redis degraded: run the baseline while the Redis node reboots (ElastiCache console → Reboot)
```

Each run writes `load-testing/results/loadtest_<time>_stats.csv` and an HTML report with response-time and users-over-time charts.

### Results

> **To be filled in from the AWS runs.** For each run, record the Locust numbers and the CloudWatch dashboard over the same time window, and save the HTML report and a dashboard screenshot to `load-testing/results/` and `docs/screenshots/`.

| Run | Users (spawn/s) | Duration | Requests/s | P50 | P95 | P99 | Errors | Instances (start → peak) | Time to scale out |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Baseline | 50 (5) | 10 min | | | | | | 2 → | |
| Ramp-up | 400 (10) | 15 min | | | | | | 2 → | |
| Redis degraded | 50 (5) | 10 min | | | | | | | |

What to describe below the table: when CPU crossed 60 %, when the new instance became healthy, how P95 changed before and after, and whether users saw any errors during scale-out and scale-in.

---

## Pricing

All prices are on-demand list prices for **eu-north-1 (Stockholm)** in USD, without Free Tier credits or tax, taken from the AWS Price List API in December 2026. The calculation lives in `pricing/cost_model.py`; change the assumptions there and run `make pricing` to regenerate the tables.

**Workload assumptions:** each monthly active user (MAU) visits 15 times a month and makes 25 API calls per visit (≈ 375 calls per MAU). API responses are about 5 KB, and about 0.3 MB of static files per visit (mostly cached by the browser). Peak traffic is 10 × the average.

### Scenarios

| Scenario | MAU | API calls / month | Avg / peak req/s | Monthly cost | Cost per user |
| --- | ---: | ---: | ---: | ---: | ---: |
| Idle (dev stack, no users) | 0 | 0 | 0.0 / 0 | **$135.18** | n/a |
| Small - 1,000 MAU | 1,000 | 375,000 | 0.1 / 1 | **$135.32** | $0.14 |
| Medium - 10,000 MAU | 10,000 | 3,750,000 | 1.4 / 14 | **$285.55** | $0.03 |
| Large - 50,000 MAU (prod config) | 50,000 | 18,750,000 | 7.1 / 71 | **$1,587.83** | $0.03 |
| Large - 50,000 MAU (right-sized) | 50,000 | 18,750,000 | 7.1 / 71 | **$614.77** | $0.01 |

| Cost item | Idle | Small 1k | Medium 10k | Large 50k (prod) | Large 50k (right-sized) |
| --- | ---: | ---: | ---: | ---: | ---: |
| EC2 instances | $31.54 | $31.54 | $47.30 | $126.14 | $63.07 |
| EBS volumes (20 GB each) | $3.34 | $3.34 | $5.02 | $6.69 | $6.69 |
| RDS PostgreSQL | $14.08 | $14.08 | $66.02 | $361.26 | $132.04 |
| ElastiCache Redis | $15.33 | $15.33 | $56.94 | $316.82 | $56.94 |
| Application Load Balancer | $18.03 | $18.03 | $18.03 | $18.19 | $18.19 |
| NAT gateway(s) | $34.04 | $34.05 | $67.95 | $102.18 | $68.60 |
| Public IPv4 addresses | $10.95 | $10.95 | $14.60 | $21.90 | $14.60 |
| CloudFront | $0.00 | $0.00 | $0.00 | $19.50 | $19.50 |
| Cognito | $0.00 | $0.00 | $0.00 | $600.00 | $220.00 |
| CloudWatch (logs, metrics, alarms, dashboard) | $6.80 | $6.92 | $8.62 | $14.07 | $14.07 |
| Secrets Manager, ECR, S3 | $1.07 | $1.07 | $1.07 | $1.07 | $1.07 |
| **Total** | **$135.18** | **$135.32** | **$285.55** | **$1,587.83** | **$614.77** |

| Scenario | Infrastructure assumed |
| --- | --- |
| Idle / Small | The `dev` environment as deployed: 2 × t3.small, single-AZ db.t4g.micro (20 GB), 1 × cache.t3.micro, 1 NAT, ALB in 2 AZs |
| Medium | On average 3 × t3.small (2 at night, 4 at peak), **Multi-AZ** db.t3.small, 2 × cache.t4g.small, 2 NATs |
| Large (prod config) | The `prod` environment: on average 4 × t3.medium, Multi-AZ db.r6g.large (100 GB), 2 × cache.r6g.large, 3 NATs, 3 AZs |
| Large (right-sized) | Same traffic, sized to the load: 4 × t3.small, Multi-AZ db.t3.medium, 2 × cache.t4g.small, 2 NATs, Cognito **Lite** tier |

### What the numbers show

- **Idle is about $135/month (≈ $0.19 per hour), and almost all of it is fixed:** NAT gateway ($34), EC2 minimum of 2 ($32), ALB ($18), Redis ($15), database ($14), public IPv4 ($11). These run whether or not anybody shops, so the first 1,000 users cost almost nothing extra and the price per user is high ($0.14).
- **The price per user falls fast with traffic:** from $0.14 at 1k to $0.03 at 10k MAU. The fixed base is shared by more users, and usage-based parts stay cheap: CloudFront is in its free tier (1 TB, 10 M requests) up to tens of thousands of users, and ALB capacity units are tiny because CloudFront reuses connections.
- **High availability costs about double for the data tier.** Moving from 1k to 10k switches the database to Multi-AZ and adds a NAT per AZ. That is the price of surviving the loss of an availability zone.
- **At 50k MAU, Cognito is the biggest line ($600).** The first 10,000 MAU are free, then the default Essentials tier charges $0.015/MAU. Our sign-in only needs features of the cheaper Lite tier ($0.0055/MAU), which brings this to $220.
- **The prod configuration is over-sized for 50k users:** 7 req/s on average is little load. Right-sizing the database and cache cuts the bill from about $1,590 to about $615 ($0.01 per user). We would start with the right-sized setup and scale up when the dashboard shows the need; the alarms tell us when.
- **Not included:** Free Tier credits, data transfer for very large product images, email (Cognito sends verification mails itself up to its daily quota), WAF, and Reserved Instances/Savings Plans, which would cut EC2/RDS/Redis by about 30-40 % for a 1-year commitment.

**Cost controls in place:** `aws-destroy.sh` outside demo windows (an idle dev stack costs about $4.50 per day), a single NAT and a Free plan-sized single-AZ database in dev, ECR keeps only 10 images, and S3 lifecycle rules for backups and logs. Our AWS account is on the Free plan with $100 of credits, which covers every test session and the final demo.

**Price sources:** AWS Price List API (`aws pricing get-products`, region code `eu-north-1`), December 2026. Cognito, CloudFront, public IPv4 and CloudWatch alarm/dashboard prices are the same in all EU regions (AWS pricing pages). Check them in the [AWS Pricing Calculator](https://calculator.aws) before quoting them.

---

## Local setup & tests

**Prerequisite:** Docker Desktop (or Docker Engine with Compose).

```bash
docker compose up --build
```

Open **http://localhost:5173**. Demo logins only work locally (`DEV_AUTH`; the API ignores them as soon as Cognito is configured or `ENVIRONMENT` is not `local`):

| Account | Password | Role |
| --- | --- | --- |
| admin@example.com | Admin@1234 | admin |
| demo@example.com | Demo@1234 | customer |

The shop starts with a demo catalogue of 40 products in five categories, defined in `app/seed_data.py`. `scripts/seed-products.sh` resets it at any time.

| Service | Address |
| --- | --- |
| Shop | http://localhost:5173 |
| API (through Nginx) | http://localhost:8080 (`/health`, `/products`, `/docs`) |
| Prometheus / Grafana | http://localhost:9090 / http://localhost:3000 (admin/admin) |
| Locust | `docker compose --profile loadtest up locust` → http://localhost:8089 |

Frontend with live reload (Node.js 22):

```bash
docker compose up --build -d nginx   # backend only
cd frontend && cp .env.example .env && npm install && npm run dev
```

Tests and linting:

```bash
pip install -r app/requirements.txt ruff
ruff check app && ruff format --check app
pytest                                # 40 tests, no database needed (SQLite)
cd frontend && npm run lint && npm run build
```

## Cleanup

```bash
docker compose down -v               # local stack and volumes
scripts/aws-destroy.sh dev           # all AWS resources of the dev environment
terraform -chdir=terraform/bootstrap destroy   # only at the very end: the remote state bucket and lock table
```

## Repository structure

```text
├── app/                     FastAPI backend (auth, routes, cache, metrics, logging) + Dockerfile + tests/
├── frontend/                React storefront + admin portal (Vite, Tailwind), docs/API-CONTRACT.md
├── terraform/               bootstrap/, modules/ (10), environments/dev|prod
├── scripts/                 aws-deploy.sh, aws-destroy.sh, make-admin.sh, seed-products.sh, load-test.sh, flash-sale.sh, test-users.sh, incident and ops helpers
├── load-testing/            locustfile.py (shopping mix), flash-sale.js (k6, 50k buyers), results/
├── monitoring/              Prometheus config + alert rules, Grafana provisioning, CloudWatch agent config
├── pricing/                 cost_model.py (generates the Pricing tables)
├── docs/                    DEMO (live demo runbook), RUNBOOK, INCIDENT_RESPONSE, DISASTER_RECOVERY, TROUBLESHOOTING, SLO_SLI_ERROR_BUDGET, screenshots/
├── incidents/               incident drill catalogue
├── nginx/                   local reverse proxy
├── .github/workflows/       CI: lint + tests, Terraform validate + scan, Docker build + scan, secret + dependency scan
├── docker-compose.yml       local stack
└── Makefile                 shortcuts (make help)
```
