"""Monthly AWS cost model for the shop, region eu-central-1 (Frankfurt).

    python pricing/cost_model.py            # prints the Markdown tables used in README.md

Prices are on-demand list prices in USD (no Free Tier credits, no tax). Each
price says where it came from; "est." means we could not find the Frankfurt
list price and scaled the us-east-1 price, so check it in the AWS Pricing
Calculator (https://calculator.aws) before quoting it.
Change the scenario assumptions below and re-run to update the README tables.
"""

from __future__ import annotations

HOURS = 730  # hours per month

# --- Unit prices, eu-central-1 -------------------------------------------------
PRICE = {
    "ec2.t3.small": 0.024,  # per hour, doit.com spot/on-demand table
    "ec2.t3.medium": 0.048,  # per hour, doit.com
    "ebs.gp3_gb": 0.0952,  # per GB-month (est.)
    "rds.db.t3.small": 0.042,  # PostgreSQL single-AZ, sparecores.com
    "rds.db.t3.small.maz": 0.084,  # Multi-AZ, sparecores.com
    "rds.db.t3.medium.maz": 0.168,  # Multi-AZ, sparecores.com
    "rds.db.r6g.large.maz": 0.548,  # Multi-AZ = 2 x 0.274 single-AZ, sparecores.com
    "rds.gp3_gb": 0.133,  # per GB-month single-AZ (est.); x2 for Multi-AZ
    "redis.cache.t3.micro": 0.019,  # per node-hour (est.)
    "redis.cache.t4g.small": 0.036,  # per node-hour, Redis OSS Frankfurt, upstash.com
    "redis.cache.r6g.large": 0.232,  # per node-hour (est.)
    "alb.hour": 0.027,  # cloudburn.io (Frankfurt)
    "alb.lcu_hour": 0.008,  # AWS ELB pricing page
    "nat.hour": 0.052,  # costfluent.com / projecthelena.com
    "nat.gb": 0.052,
    "ipv4.hour": 0.005,  # every public IPv4 (ALB nodes, NAT EIPs)
    "cognito.essentials": 0.015,  # per MAU over 10k; Essentials = default tier for new pools
    "cognito.lite": 0.0055,  # per MAU over 10k (up to 100k); Lite tier is enough for our SRP login
    "cloudfront.gb_over_1tb": 0.085,  # EU egress after the always-free 1 TB (est.)
    "cloudfront.10k_req_over_10m": 0.012,  # HTTPS requests after the always-free 10 M (est.)
    "secret.month": 0.40,  # Secrets Manager per secret
    "cw.alarm": 0.10,  # standard-resolution alarm
    "cw.metric": 0.30,  # custom metric (agent + log metric filters)
    "cw.dashboard": 3.00,
    "cw.logs_gb": 0.63,  # log ingestion (est.)
    "ecr.gb": 0.10,
    "s3.gb": 0.0245,
}

# --- Traffic assumptions -------------------------------------------------------
VISITS_PER_MAU = 15  # visits per active user per month
API_CALLS_PER_VISIT = 25  # product lists, details, cart, orders
API_RESPONSE_KB = 5
STATIC_MB_PER_VISIT = 0.3  # JS/CSS/images from CloudFront (mostly browser-cached)
LOG_BYTES_PER_CALL = 600  # two JSON log lines per request
PEAK_TO_AVG = 10  # evening peak vs. monthly average


def scenario(
    name,
    mau,
    *,
    instances,
    instance_type,
    db,
    db_storage_gb,
    redis_nodes,
    redis_type,
    nat_gateways,
    alb_azs,
    cognito_tier="essentials",
):
    visits = mau * VISITS_PER_MAU
    calls = visits * API_CALLS_PER_VISIT
    api_gb = calls * API_RESPONSE_KB / 1e6
    static_gb = visits * STATIC_MB_PER_VISIT / 1e3
    log_gb = calls * LOG_BYTES_PER_CALL / 1e9
    avg_rps = calls / (HOURS * 3600)

    multi_az = db.endswith(".maz")
    lines = {
        "EC2 instances": instances * PRICE[f"ec2.{instance_type}"] * HOURS,
        "EBS volumes (20 GB each)": instances * 20 * PRICE["ebs.gp3_gb"],
        "RDS PostgreSQL": PRICE[f"rds.{db}"] * HOURS + db_storage_gb * PRICE["rds.gp3_gb"] * (2 if multi_az else 1),
        "ElastiCache Redis": redis_nodes * PRICE[f"redis.{redis_type}"] * HOURS,
        "Application Load Balancer": PRICE["alb.hour"] * HOURS
        + max(0.1, api_gb / HOURS) * PRICE["alb.lcu_hour"] * HOURS,  # bytes dimension, >= 0.1 LCU
        "NAT gateway(s)": nat_gateways * PRICE["nat.hour"] * HOURS + (log_gb + 5 * instances) * PRICE["nat.gb"],
        "Public IPv4 addresses": (alb_azs + nat_gateways) * PRICE["ipv4.hour"] * HOURS,
        "CloudFront": max(0, static_gb + api_gb - 1000) * PRICE["cloudfront.gb_over_1tb"]
        + max(0, calls + visits * 10 - 10e6) / 1e4 * PRICE["cloudfront.10k_req_over_10m"],
        "Cognito": max(0, mau - 10_000) * PRICE[f"cognito.{cognito_tier}"],
        "CloudWatch (logs, metrics, alarms, dashboard)": log_gb * PRICE["cw.logs_gb"]
        + (3 + 2 * (instances + 1)) * PRICE["cw.metric"]
        + 11 * PRICE["cw.alarm"]
        + PRICE["cw.dashboard"],
        "Secrets Manager, ECR, S3": 2 * PRICE["secret.month"] + 1.5 * PRICE["ecr.gb"] + 5 * PRICE["s3.gb"],
    }
    total = sum(lines.values())
    return {
        "name": name,
        "mau": mau,
        "calls": calls,
        "avg_rps": avg_rps,
        "peak_rps": avg_rps * PEAK_TO_AVG,
        "lines": lines,
        "total": total,
        "per_user": total / mau if mau else None,
    }


SCENARIOS = [
    scenario(
        "Idle (dev stack, no users)",
        0,
        instances=2,
        instance_type="t3.small",
        db="db.t3.small",
        db_storage_gb=50,
        redis_nodes=1,
        redis_type="cache.t3.micro",
        nat_gateways=1,
        alb_azs=2,
    ),
    scenario(
        "Small - 1,000 MAU",
        1_000,
        instances=2,
        instance_type="t3.small",
        db="db.t3.small",
        db_storage_gb=50,
        redis_nodes=1,
        redis_type="cache.t3.micro",
        nat_gateways=1,
        alb_azs=2,
    ),
    scenario(
        "Medium - 10,000 MAU",
        10_000,
        instances=3,  # average over the month: 2 at night, 4 at peak
        instance_type="t3.small",
        db="db.t3.small.maz",
        db_storage_gb=50,
        redis_nodes=2,
        redis_type="cache.t4g.small",
        nat_gateways=2,
        alb_azs=2,
    ),
    scenario(
        "Large - 50,000 MAU (prod config)",
        50_000,
        instances=4,  # average: min 3, scales to 6+ at peak
        instance_type="t3.medium",
        db="db.r6g.large.maz",
        db_storage_gb=100,
        redis_nodes=2,
        redis_type="cache.r6g.large",
        nat_gateways=3,
        alb_azs=3,
    ),
    scenario(
        "Large - 50,000 MAU (right-sized)",
        50_000,
        instances=4,
        instance_type="t3.small",
        db="db.t3.medium.maz",
        db_storage_gb=100,
        redis_nodes=2,
        redis_type="cache.t4g.small",
        nat_gateways=2,
        alb_azs=2,
        cognito_tier="lite",
    ),
]


def money(x):
    return f"${x:,.2f}"


def main():
    print("| Scenario | MAU | API calls / month | Avg / peak req/s | Monthly cost | Cost per user |")
    print("| --- | ---: | ---: | ---: | ---: | ---: |")
    for s in SCENARIOS:
        per_user = money(s["per_user"]) if s["per_user"] else "n/a"
        print(
            f"| {s['name']} | {s['mau']:,} | {s['calls']:,.0f} | {s['avg_rps']:.1f} / {s['peak_rps']:.0f} "
            f"| **{money(s['total'])}** | {per_user} |"
        )
    print()
    short = ["Idle", "Small 1k", "Medium 10k", "Large 50k (prod)", "Large 50k (right-sized)"]
    header = "| Cost item | " + " | ".join(short[: len(SCENARIOS)]) + " |"
    print(header)
    print("| --- |" + " ---: |" * len(SCENARIOS))
    for item in SCENARIOS[0]["lines"]:
        print(f"| {item} | " + " | ".join(money(s["lines"][item]) for s in SCENARIOS) + " |")
    print("| **Total** | " + " | ".join(f"**{money(s['total'])}**" for s in SCENARIOS) + " |")


if __name__ == "__main__":
    main()
