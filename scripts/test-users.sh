#!/usr/bin/env bash
# Create (or reuse) two Cognito test users and print their access tokens.
#
#   eval "$(scripts/test-users.sh dev)"   # sets CUSTOMER_TOKEN and ADMIN_TOKEN
#
#   loadtest-buyer@example.com  -> group "customer" (places the orders)
#   loadtest-admin@example.com  -> group "admin"    (sets the product's stock)
#
# Each run sets a new random password (admin API, nothing stored on disk), so
# no password ever lives in the repo. The users disappear with the user pool
# when the environment is destroyed. Tokens are valid for 1 hour.
# Needs AWS credentials for the account (same as aws-deploy.sh).
set -euo pipefail
source "$(dirname "$0")/common.sh"
export PATH="$REPO_ROOT/scripts/bin:$PATH" # container wrappers if aws/terraform are not installed
require_cmd aws terraform python3

ENV="${1:-dev}"
case "$ENV" in dev | prod | eks) ;; *) die "usage: test-users.sh [dev|prod|eks]" ;; esac
TF="$REPO_ROOT/terraform/environments/$ENV"
POOL="$(terraform -chdir="$TF" output -raw cognito_user_pool_id)"
CLIENT="$(terraform -chdir="$TF" output -raw cognito_user_pool_client_id)"
REGION="${POOL%%_*}"

# token <email> <group>: make sure the user exists in <group>, print its access token.
token() {
  local email="$1" group="$2" password
  password="$(python3 -c 'import secrets; print("Lt1!" + secrets.token_urlsafe(24))')"
  if ! aws cognito-idp admin-get-user --region "$REGION" --user-pool-id "$POOL" --username "$email" >/dev/null 2>&1; then
    aws cognito-idp admin-create-user --region "$REGION" --user-pool-id "$POOL" --username "$email" \
      --user-attributes Name=email,Value="$email" Name=email_verified,Value=true \
      --message-action SUPPRESS >/dev/null
    warn "created $email" # stderr, so eval only sees the exports
  fi
  aws cognito-idp admin-set-user-password --region "$REGION" --user-pool-id "$POOL" --username "$email" \
    --password "$password" --permanent
  aws cognito-idp admin-add-user-to-group --region "$REGION" --user-pool-id "$POOL" --username "$email" \
    --group-name "$group"
  aws cognito-idp initiate-auth --region "$REGION" --client-id "$CLIENT" --auth-flow USER_PASSWORD_AUTH \
    --auth-parameters USERNAME="$email",PASSWORD="$password" \
    --query AuthenticationResult.AccessToken --output text
}

printf 'export CUSTOMER_TOKEN=%s\n' "$(token loadtest-buyer@example.com customer)"
printf 'export ADMIN_TOKEN=%s\n' "$(token loadtest-admin@example.com admin)"
