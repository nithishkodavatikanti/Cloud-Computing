#!/usr/bin/env bash
# Tear down everything the AWS deployment created (stops all billing for it).
#   scripts/aws-destroy.sh [dev|prod]
# Buckets, the ECR repository and the Redis secret are set up to be deleted
# immediately in dev, so the stack can be re-created right afterwards.
# The Terraform state bucket from terraform/bootstrap is NOT touched.
set -euo pipefail
source "$(dirname "$0")/common.sh"
ENV="${1:-dev}"
case "$ENV" in dev|prod) ;; *) die "usage: aws-destroy.sh [dev|prod]";; esac
require_cmd terraform
confirm "DESTROY all [$ENV] AWS resources?"
terraform -chdir="$REPO_ROOT/terraform/environments/$ENV" destroy -input=false
log "All [$ENV] resources destroyed."
