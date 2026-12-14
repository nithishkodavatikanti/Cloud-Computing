#!/bin/bash
# EC2 boot script (Amazon Linux 2023), rendered by Terraform.
# Installs Docker + CloudWatch agent, reads secrets from Secrets Manager at boot
# (nothing secret is baked into this script or the launch template) and starts
# the FastAPI container.
set -euo pipefail
exec > >(tee -a /var/log/user-data.log) 2>&1
echo "[user-data] starting at $(date -u +%Y-%m-%dT%H:%M:%SZ)"

AWS_REGION="${aws_region}"
APP_PORT="${app_port}"
ECR_IMAGE="${ecr_image}"
REGISTRY="$${ECR_IMAGE%%/*}"
LOG_GROUP="${log_group_name}"

# --- Packages ---------------------------------------------------------------
dnf -y install docker amazon-cloudwatch-agent jq
systemctl enable --now docker

# --- CloudWatch agent: memory/disk metrics + boot log -------------------------
cat > /opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json <<'CWCONFIG'
{
  "agent": { "metrics_collection_interval": 60 },
  "metrics": {
    "namespace": "CWAgent",
    "append_dimensions": { "AutoScalingGroupName": "$${aws:AutoScalingGroupName}", "InstanceId": "$${aws:InstanceId}" },
    "aggregation_dimensions": [["AutoScalingGroupName"]],
    "metrics_collected": {
      "mem": { "measurement": ["mem_used_percent"] },
      "disk": { "measurement": ["used_percent"], "resources": ["/"] }
    }
  },
  "logs": {
    "logs_collected": {
      "files": {
        "collect_list": [
          { "file_path": "/var/log/user-data.log", "log_group_name": "${log_group_name}", "log_stream_name": "boot/{instance_id}" }
        ]
      }
    }
  }
}
CWCONFIG
/opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 -s \
  -c file:/opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json

# --- Secrets (read with the instance role; never written to the AMI) --------
get_secret() {
  aws secretsmanager get-secret-value --region "$AWS_REGION" --secret-id "$1" --query SecretString --output text
}
urlencode() { jq -rn --arg v "$1" '$v|@uri'; }

DB_SECRET="$(get_secret "${db_secret_arn}")"
DB_USER="$(echo "$DB_SECRET" | jq -r .username)"
DB_PASS="$(echo "$DB_SECRET" | jq -r .password)"
REDIS_TOKEN="$(get_secret "${redis_secret_arn}")"

ENV_FILE=/etc/app.env
umask 077
cat > "$ENV_FILE" <<EOF
PORT=$APP_PORT
ENVIRONMENT=${environment}
WORKERS=${workers}
DB_POOL_MAX=${db_pool_max}
DATABASE_URL=postgresql+psycopg://$(urlencode "$DB_USER"):$(urlencode "$DB_PASS")@${db_host}:5432/${db_name}?sslmode=require
REDIS_URL=rediss://:$(urlencode "$REDIS_TOKEN")@${redis_host}:6379/0
COGNITO_AWS_REGION=${cognito_region}
COGNITO_USER_POOL_ID=${cognito_user_pool_id}
COGNITO_APP_CLIENT_ID=${cognito_app_client_id}
FRONTEND_ORIGINS=${frontend_origins}
DEV_AUTH=false
EOF
unset DB_SECRET DB_PASS REDIS_TOKEN

# --- Pull and run the application --------------------------------------------
aws ecr get-login-password --region "$AWS_REGION" | docker login --username AWS --password-stdin "$REGISTRY"
docker pull "$ECR_IMAGE"
INSTANCE_ID="$(cat /sys/devices/virtual/dmi/id/board_asset_tag 2>/dev/null || hostname)"
docker rm -f app >/dev/null 2>&1 || true
docker run -d \
  --name app \
  --restart unless-stopped \
  -p "$APP_PORT:$APP_PORT" \
  --env-file "$ENV_FILE" \
  --log-driver=awslogs \
  --log-opt awslogs-region="$AWS_REGION" \
  --log-opt awslogs-group="$LOG_GROUP" \
  --log-opt awslogs-stream="app/$INSTANCE_ID" \
  "$ECR_IMAGE"

echo "[user-data] done at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
