#!/usr/bin/env bash
# Promote an existing (signed-up and confirmed) user to the Cognito "admin" group.
#   scripts/make-admin.sh [dev|prod] user@example.com
# Admins can never be created through the public sign-up; this needs AWS credentials.
set -euo pipefail
source "$(dirname "$0")/common.sh"
ENV="${1:?usage: make-admin.sh [dev|prod] EMAIL}"; EMAIL="${2:?usage: make-admin.sh [dev|prod] EMAIL}"
require_cmd aws; require_cmd terraform
POOL="$(terraform -chdir="$REPO_ROOT/terraform/environments/$ENV" output -raw cognito_user_pool_id)"
aws cognito-idp admin-add-user-to-group --user-pool-id "$POOL" --username "$EMAIL" --group-name admin
log "$EMAIL is now an admin. Sign out and in again to get a token with the new group."
