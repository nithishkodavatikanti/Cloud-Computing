# Demo runbook

How to demo CloudShop live, from start to finish, with nothing but this repository, Docker and a terminal. Every command is run from the repository root.

- **Part A** runs on the laptop (local Docker stack) and costs nothing. It works without internet once the images are downloaded.
- **Part B** is the same flash sale on AWS. Use it only during the single AWS session.

---

## 1. Before the demo (the day before, then again 30 minutes before)

| Step | Command / action | You should see |
| --- | --- | --- |
| 1. Start Docker Desktop | open the app, wait for "Engine running" | |
| 2. Start the stack | `make up` | `Stack started` and the list of URLs |
| 3. Check it is healthy | `make health` | database `ok`, redis `ok` |
| 4. Fresh catalogue | `scripts/seed-products.sh` → `y` | `40 products: Books 8, Electronics 8, …` |
| 5. Warm-up run (downloads k6 the first time) | `make flash-sale BUYERS=5000` → `y` | `PASS: no overselling, no errors.` |
| 6. Open the browser tabs | `make demo-open` | shop, Grafana, Prometheus |
| 7. Grafana | log in `admin` / `admin`, keep the **CloudShop - Flash Sale (live)** dashboard open, time range **Last 15 minutes**, refresh **2s** | panels refresh every 2 s |
| 8. Close heavy apps | browsers with many tabs, video calls on the same laptop | a load test needs all CPU cores |

Demo logins (local stack only):

| Role | Email | Password |
| --- | --- | --- |
| Customer | `demo@example.com` | `Demo@1234` |
| Admin | `admin@example.com` | `Admin@1234` |

---

## 2. Part A: the live demo (about 10 minutes)

### A1. The shop works (2 min)

1. **http://localhost:5173**: browse the catalogue, search "watch", open **Field Automatic Watch** and point at the stock shown on the page.
2. Sign in as the customer, add an item to the cart, check out. The order appears under **My orders**.
3. Sign out, sign in as the admin: **Admin → Orders** shows the order; **Admin → Inventory** shows stock levels.

What to say: *"The React app calls our FastAPI backend through nginx. Prices and totals are calculated on the server from the database, never trusted from the browser. On AWS the same login is Amazon Cognito."*

### A2. The flash sale: 25,000 buyers, 100 watches (3 min)

Put the terminal and the Grafana dashboard side by side, then run:

```bash
make flash-sale BUYERS=25000
```

Type `y`. The test:

1. sets **Field Automatic Watch** to exactly 100 in stock (as admin);
2. sends 25,000 purchase attempts, 2,000 at the same moment, every buyer a different user;
3. checks the result and prints **PASS** or **FAIL**.

While it runs (about 5 seconds), point at Grafana: *purchase attempts per second* jumps to thousands; the green `201` line stops at 100 and everything else is blue `409 sold out`.

**How to read the result** (numbers from our run on Dec 15, 2026):

```
orders_bought ............ 100        <- exactly the stock, not one more
orders_sold_out .......... 24900      <- everyone else got "sold out" (HTTP 409)
orders_unexpected ........ 0          <- no errors, no timeouts
{ name:order } ... med=298ms p(95)=490ms   <- 95 % of buyers had an answer within half a second
http_reqs ................ 25003  5,904/s
✓ nothing oversold, stock is 0
[INFO] PASS: no overselling, no errors.
```

Then show it is real, not just numbers in a terminal:

- Refresh the watch's product page: **Out of stock**.
- **Admin → Orders**: 100 new orders, one per winning buyer.
- Grafana stat panels: **Orders placed 100**, **Turned away 24,900**, **Answered by Redis, DB untouched 24,900**, **Errors 0**.

What to say: *"The first 100 buyers get the watch. For the other 24,900, Redis answers 'sold out' in under a millisecond and the database never sees them. Postgres only does 100 writes, and its `UPDATE … WHERE stock >= 1` makes overselling impossible even if Redis were wrong."*

### A3. If the professor asks for different numbers

```bash
make flash-sale BUYERS=50000                 # 50,000 buyers (about 8-10 s)
make flash-sale BUYERS=10000 STOCK=1         # 10,000 people, ONE item
make flash-sale BUYERS=25000 STOCK=5000      # a big sale: 5,000 winners
```

The test always passes only if exactly `STOCK` orders succeed, nothing is oversold and there are no errors.

### A4. Resilience: Redis goes down in the middle of the sale (2 min)

```bash
scripts/incident-sim.sh redis-outage         # stops Redis
make flash-sale BUYERS=5000 P95_MS=20000     # still correct, just slower
make recover SVC=redis                       # Redis back
```

Expected (our run): **100 sold, 4,900 sold out, 0 oversold, 0 errors**, at about 750 req/s with p95 about 3 s instead of 0.5 s. Grafana's **Stock gate results** panel shows `bypass`: the gate is skipped and Postgres alone keeps orders correct.

What to say: *"Redis is a speed-up, not a single point of failure. Without it we are slower, but still correct."*

### A5. Before vs. after (1 min, from the README)

| Version | Throughput | 50,000 buyers took | p95 |
| --- | --- | --- | --- |
| Before (every buyer goes to Postgres) | 1,117 req/s | ~45 s | 2.43 s |
| After (Redis gate + atomic update) | 6,349 req/s | ~8 s | 0.45 s |

---

## 3. Part B: the same test on AWS (only during the AWS session)

```bash
scripts/aws-deploy.sh dev                     # ~15-20 min the first time
make flash-sale TARGET=dev BUYERS=10000       # small run first
make flash-sale TARGET=dev BUYERS=25000
scripts/aws-destroy.sh dev                    # ALWAYS at the end: stops the costs
```

- `TARGET=dev` creates two Cognito test users (a customer and an admin, new random password every run) and uses their **real Cognito access tokens**. Every request goes CloudFront → load balancer → EC2 → ElastiCache / RDS.
- Show the **CloudWatch dashboard** (AWS console → CloudWatch → Dashboards) for the same minutes: request count, latency, CPU, instances in service.
- The load comes from this laptop, so the home upload speed can limit the rate before AWS does. If the numbers look capped, say so: it is the client, not the servers.
- Save `load-testing/results/flash-sale-dev-*.txt` and dashboard screenshots: after the teardown they are the evidence.

---

## 4. If something goes wrong

| Symptom | Fix |
| --- | --- |
| `Cannot connect to the Docker daemon` | Start Docker Desktop, wait, `make up` |
| `network cloud-computing_sre-net not found` | The stack is not running: `make up` |
| k6 `could not set stock: 401/403` | Local: the app is not in demo mode; check `docker compose ps`. AWS: tokens expired after 1 h, so run again |
| `FAIL` with `p(95)` above 2000 ms but 100 sold, 0 errors | The laptop is busy (other apps). Correctness still holds; rerun, or allow more with `P95_MS=5000` |
| Counters drop back to 0 after a while | Normal: they count sales *in the selected time range*. Widen it (e.g. Last 1 hour) or run the sale again |
| Grafana panels empty | Time range "Last 15 minutes", wait 5 s; check http://localhost:9090/targets shows `fastapi` **UP** |
| Product page still shows stock | Refresh; product data is cached for at most 30 s and cleared after every order |
| Anything else | `make down && make up`, then `make flash-sale BUYERS=5000` |

**Backup plan.** Every run is saved in `load-testing/results/flash-sale-*.txt`. If the laptop fails during the demo, open the saved 50,000-buyer and 25,000-buyer results and the screenshots instead.
