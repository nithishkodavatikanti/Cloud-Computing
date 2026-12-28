# Serverless back office: work the web app should not wait for.
#
#   api pod --PutEvents--> EventBridge bus "<prefix>-shop"
#     OrderPlaced  -> Step Functions "order-fulfilment"
#                       SendConfirmation (Lambda + SES) -> wait -> Shipped -> wait -> Delivered
#                       any step failing after retries -> SNS alert
#     OtpRequested -> Lambda send_email (SES)
#   Events that cannot be delivered land in an SQS dead-letter queue, and the
#   bus keeps a 7-day archive so events can be replayed after a fix.

data "aws_region" "current" {}
data "aws_caller_identity" "current" {}

# --- Event bus -----------------------------------------------------------------
resource "aws_cloudwatch_event_bus" "shop" {
  name = "${var.name_prefix}-shop"
  tags = var.tags
}

resource "aws_cloudwatch_event_archive" "shop" {
  name             = "${var.name_prefix}-shop-archive"
  event_source_arn = aws_cloudwatch_event_bus.shop.arn
  retention_days   = 7
}

resource "aws_sqs_queue" "dlq" {
  name                      = "${var.name_prefix}-events-dlq"
  message_retention_seconds = 1209600 # 14 days
  sqs_managed_sse_enabled   = true
  tags                      = var.tags
}

data "aws_iam_policy_document" "dlq" {
  statement {
    actions   = ["sqs:SendMessage"]
    resources = [aws_sqs_queue.dlq.arn]
    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com"]
    }
    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = ["arn:aws:events:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:rule/${aws_cloudwatch_event_bus.shop.name}/*"]
    }
  }
}

resource "aws_sqs_queue_policy" "dlq" {
  queue_url = aws_sqs_queue.dlq.id
  policy    = data.aws_iam_policy_document.dlq.json
}

# --- Service key: lets the workflow update order status through the API ------------
resource "random_password" "service_key" {
  length  = 48
  special = false
}

resource "aws_secretsmanager_secret" "service_key" {
  name                    = "${var.name_prefix}/service-key"
  recovery_window_in_days = 0
  tags                    = var.tags
}

resource "aws_secretsmanager_secret_version" "service_key" {
  secret_id     = aws_secretsmanager_secret.service_key.id
  secret_string = random_password.service_key.result
}

# --- SES sender ------------------------------------------------------------------------
resource "aws_sesv2_email_identity" "sender" {
  count          = var.sender_email == "" ? 0 : 1
  email_identity = var.sender_email
  tags           = var.tags
}

# --- Lambdas -----------------------------------------------------------------------------
data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

locals {
  functions = {
    send_email    = { description = "Emails order confirmations and one-time codes through SES", timeout = 15 }
    update_status = { description = "Sets an order's status through the shop API", timeout = 20 }
  }
}

data "archive_file" "fn" {
  for_each    = local.functions
  type        = "zip"
  source_file = "${path.module}/lambda/${each.key}.py"
  output_path = "${path.module}/build/${each.key}.zip"
}

resource "aws_iam_role" "fn" {
  for_each           = local.functions
  name               = "${var.name_prefix}-${replace(each.key, "_", "-")}-lambda"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
  tags               = var.tags
}

resource "aws_iam_role_policy_attachment" "fn_logs" {
  for_each   = local.functions
  role       = aws_iam_role.fn[each.key].name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy_attachment" "fn_xray" {
  for_each   = local.functions
  role       = aws_iam_role.fn[each.key].name
  policy_arn = "arn:aws:iam::aws:policy/AWSXrayWriteOnlyAccess"
}

data "aws_iam_policy_document" "send_email" {
  statement {
    actions   = ["ses:SendEmail"]
    resources = ["arn:aws:ses:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:identity/*"]
  }
}

resource "aws_iam_role_policy" "send_email" {
  name   = "ses-send"
  role   = aws_iam_role.fn["send_email"].id
  policy = data.aws_iam_policy_document.send_email.json
}

data "aws_iam_policy_document" "update_status" {
  statement {
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_secretsmanager_secret.service_key.arn]
  }
}

resource "aws_iam_role_policy" "update_status" {
  name   = "read-service-key"
  role   = aws_iam_role.fn["update_status"].id
  policy = data.aws_iam_policy_document.update_status.json
}

resource "aws_cloudwatch_log_group" "fn" {
  for_each          = local.functions
  name              = "/aws/lambda/${var.name_prefix}-${replace(each.key, "_", "-")}"
  retention_in_days = var.log_retention_days
  tags              = var.tags
}

resource "aws_lambda_function" "fn" {
  for_each         = local.functions
  function_name    = "${var.name_prefix}-${replace(each.key, "_", "-")}"
  description      = each.value.description
  role             = aws_iam_role.fn[each.key].arn
  runtime          = "python3.12"
  architectures    = ["arm64"] # Graviton: cheaper per GB-second
  handler          = "${each.key}.handler"
  filename         = data.archive_file.fn[each.key].output_path
  source_code_hash = data.archive_file.fn[each.key].output_base64sha256
  timeout          = each.value.timeout
  memory_size      = 128
  tracing_config { mode = "Active" } # X-Ray

  environment {
    variables = each.key == "send_email" ? {
      SENDER   = var.sender_email
      SHOP_URL = var.shop_url
      } : {
      API_URL                = var.api_url
      SERVICE_KEY_SECRET_ARN = aws_secretsmanager_secret.service_key.arn
    }
  }

  depends_on = [aws_cloudwatch_log_group.fn]
  tags       = var.tags
}

# --- Step Functions: order fulfilment -------------------------------------------------------
data "aws_iam_policy_document" "sfn_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["states.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "sfn" {
  name               = "${var.name_prefix}-fulfilment-sfn"
  assume_role_policy = data.aws_iam_policy_document.sfn_assume.json
  tags               = var.tags
}

data "aws_iam_policy_document" "sfn" {
  statement {
    actions   = ["lambda:InvokeFunction"]
    resources = [for f in aws_lambda_function.fn : f.arn]
  }
  statement {
    actions   = ["sns:Publish"]
    resources = [var.alert_topic_arn]
  }
  statement {
    actions = [
      "logs:CreateLogDelivery", "logs:GetLogDelivery", "logs:UpdateLogDelivery", "logs:DeleteLogDelivery",
      "logs:ListLogDeliveries", "logs:PutResourcePolicy", "logs:DescribeResourcePolicies", "logs:DescribeLogGroups",
      "xray:PutTraceSegments", "xray:PutTelemetryRecords", "xray:GetSamplingRules", "xray:GetSamplingTargets",
    ]
    resources = ["*"] # these actions do not support resource-level permissions
  }
}

resource "aws_iam_role_policy" "sfn" {
  name   = "fulfilment"
  role   = aws_iam_role.sfn.id
  policy = data.aws_iam_policy_document.sfn.json
}

resource "aws_cloudwatch_log_group" "sfn" {
  name              = "/aws/vendedlogs/states/${var.name_prefix}-order-fulfilment"
  retention_in_days = var.log_retention_days
  tags              = var.tags
}

resource "aws_sfn_state_machine" "fulfilment" {
  name     = "${var.name_prefix}-order-fulfilment"
  role_arn = aws_iam_role.sfn.arn
  type     = "STANDARD" # exactly-once steps and a visual history per order
  definition = templatefile("${path.module}/state-machine.asl.json", {
    send_email_arn        = aws_lambda_function.fn["send_email"].arn
    update_status_arn     = aws_lambda_function.fn["update_status"].arn
    alert_topic_arn       = var.alert_topic_arn
    ship_after_seconds    = var.ship_after_seconds
    deliver_after_seconds = var.deliver_after_seconds
  })
  logging_configuration {
    log_destination        = "${aws_cloudwatch_log_group.sfn.arn}:*"
    include_execution_data = false # order emails stay out of the logs
    level                  = "ERROR"
  }
  tracing_configuration { enabled = true }
  tags = var.tags
}

# --- Rules -------------------------------------------------------------------------------------
resource "aws_cloudwatch_event_rule" "order_placed" {
  name           = "${var.name_prefix}-order-placed"
  description    = "Start order fulfilment for every new order"
  event_bus_name = aws_cloudwatch_event_bus.shop.name
  event_pattern  = jsonencode({ source = ["cloudshop.api"], "detail-type" = ["OrderPlaced"] })
  tags           = var.tags
}

data "aws_iam_policy_document" "events_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "events_to_sfn" {
  name               = "${var.name_prefix}-events-to-sfn"
  assume_role_policy = data.aws_iam_policy_document.events_assume.json
  tags               = var.tags
}

resource "aws_iam_role_policy" "events_to_sfn" {
  name = "start-fulfilment"
  role = aws_iam_role.events_to_sfn.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "states:StartExecution", Resource = aws_sfn_state_machine.fulfilment.arn }]
  })
}

resource "aws_cloudwatch_event_target" "order_placed" {
  rule           = aws_cloudwatch_event_rule.order_placed.name
  event_bus_name = aws_cloudwatch_event_bus.shop.name
  arn            = aws_sfn_state_machine.fulfilment.arn
  role_arn       = aws_iam_role.events_to_sfn.arn
  retry_policy {
    maximum_event_age_in_seconds = 3600
    maximum_retry_attempts       = 10
  }
  dead_letter_config { arn = aws_sqs_queue.dlq.arn }
}

resource "aws_cloudwatch_event_rule" "otp_requested" {
  name           = "${var.name_prefix}-otp-requested"
  description    = "Email one-time codes for guest order look-up"
  event_bus_name = aws_cloudwatch_event_bus.shop.name
  event_pattern  = jsonencode({ source = ["cloudshop.api"], "detail-type" = ["OtpRequested"] })
  tags           = var.tags
}

resource "aws_cloudwatch_event_target" "otp_requested" {
  rule           = aws_cloudwatch_event_rule.otp_requested.name
  event_bus_name = aws_cloudwatch_event_bus.shop.name
  arn            = aws_lambda_function.fn["send_email"].arn
  retry_policy {
    maximum_event_age_in_seconds = 300 # a code is only valid for 5 minutes
    maximum_retry_attempts       = 3
  }
  dead_letter_config { arn = aws_sqs_queue.dlq.arn }
}

resource "aws_lambda_permission" "otp_from_events" {
  statement_id  = "AllowEventBridge"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.fn["send_email"].function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.otp_requested.arn
}

# Anything in the dead-letter queue means an event was lost: page the team.
resource "aws_cloudwatch_metric_alarm" "dlq" {
  alarm_name          = "${var.name_prefix}-events-dlq-not-empty"
  alarm_description   = "Shop events could not be delivered (see the SQS dead-letter queue; replay from the archive)."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = aws_sqs_queue.dlq.name }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [var.alert_topic_arn]
  tags                = var.tags
}

resource "aws_cloudwatch_metric_alarm" "fulfilment_failed" {
  alarm_name          = "${var.name_prefix}-fulfilment-failed"
  alarm_description   = "An order fulfilment workflow failed after all retries."
  namespace           = "AWS/States"
  metric_name         = "ExecutionsFailed"
  dimensions          = { StateMachineArn = aws_sfn_state_machine.fulfilment.arn }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [var.alert_topic_arn]
  tags                = var.tags
}
