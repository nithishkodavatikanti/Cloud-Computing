resource "aws_cognito_user_pool" "this" {
  name                     = "${var.project_name}-${var.environment}-users"
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  deletion_protection      = var.environment == "prod" ? "ACTIVE" : "INACTIVE"

  password_policy {
    minimum_length                   = 8
    require_lowercase                = true
    require_numbers                  = true
    require_symbols                  = true
    require_uppercase                = true
    temporary_password_validity_days = 7
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }

  # New users are added to the "customer" group right after they confirm their email.
  lambda_config {
    post_confirmation = aws_lambda_function.post_confirmation.arn
  }

  schema {
    attribute_data_type = "String"
    name                = "email"
    required            = true
    mutable             = true

    string_attribute_constraints {
      min_length = 5
      max_length = 256
    }
  }

  tags = merge(var.tags, {
    Name = "${var.project_name}-${var.environment}-user-pool"
  })
}

resource "aws_cognito_user_pool_client" "web" {
  name         = "${var.project_name}-${var.environment}-web-client"
  user_pool_id = aws_cognito_user_pool.this.id

  # Public SPA client (React) does not use a client secret.
  generate_secret               = false
  prevent_user_existence_errors = "ENABLED"

  explicit_auth_flows = [
    "ALLOW_USER_SRP_AUTH",      # browser login (password never leaves the browser)
    "ALLOW_USER_PASSWORD_AUTH", # used by the Locust load test to fetch tokens over HTTPS
    "ALLOW_REFRESH_TOKEN_AUTH",
  ]

  supported_identity_providers = ["COGNITO"]

  access_token_validity  = 1
  id_token_validity      = 1
  refresh_token_validity = 30

  token_validity_units {
    access_token  = "hours"
    id_token      = "hours"
    refresh_token = "days"
  }
}

resource "aws_cognito_user_group" "admin" {
  name         = "admin"
  user_pool_id = aws_cognito_user_pool.this.id
  description  = "Administrators with full product CRUD and cache management access"
  precedence   = 1
}

resource "aws_cognito_user_group" "customer" {
  name         = "customer"
  user_pool_id = aws_cognito_user_pool.this.id
  description  = "Standard customers with storefront read access"
  precedence   = 2
}

# ---------------------------------------------------------------------------
# Post-confirmation Lambda: new sign-ups -> "customer" group
# ---------------------------------------------------------------------------
data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

data "archive_file" "post_confirmation" {
  type        = "zip"
  source_file = "${path.module}/lambda/post_confirmation.py"
  output_path = "${path.module}/.build/post_confirmation.zip"
}

resource "aws_iam_role" "post_confirmation" {
  name = "${var.project_name}-${var.environment}-cognito-post-confirm"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
  tags = var.tags
}

resource "aws_iam_role_policy" "post_confirmation" {
  name = "add-user-to-group"
  role = aws_iam_role.post_confirmation.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "AddToGroup"
        Effect = "Allow"
        Action = "cognito-idp:AdminAddUserToGroup"
        # The pool ARN cannot be referenced here (the pool references this
        # function), so the scope is user pools in this account and region.
        Resource = "arn:aws:cognito-idp:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:userpool/*"
      },
      {
        Sid      = "Logs"
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.post_confirmation.arn}:*"
      }
    ]
  })
}

resource "aws_cloudwatch_log_group" "post_confirmation" {
  name              = "/aws/lambda/${var.project_name}-${var.environment}-post-confirmation"
  retention_in_days = 14
  tags              = var.tags
}

resource "aws_lambda_function" "post_confirmation" {
  function_name    = "${var.project_name}-${var.environment}-post-confirmation"
  role             = aws_iam_role.post_confirmation.arn
  runtime          = "python3.12"
  handler          = "post_confirmation.handler"
  filename         = data.archive_file.post_confirmation.output_path
  source_code_hash = data.archive_file.post_confirmation.output_base64sha256
  timeout          = 5
  environment {
    variables = { DEFAULT_GROUP = "customer" } # literal: referencing the group would create a dependency cycle
  }
  depends_on = [aws_cloudwatch_log_group.post_confirmation]
  tags       = var.tags
}

resource "aws_lambda_permission" "cognito" {
  statement_id  = "AllowCognitoInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.post_confirmation.function_name
  principal     = "cognito-idp.amazonaws.com"
  source_arn    = aws_cognito_user_pool.this.arn
}
