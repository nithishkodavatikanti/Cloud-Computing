output "event_bus_name" { value = aws_cloudwatch_event_bus.shop.name }
output "event_bus_arn" { value = aws_cloudwatch_event_bus.shop.arn }
output "state_machine_arn" { value = aws_sfn_state_machine.fulfilment.arn }
output "service_key_secret_arn" { value = aws_secretsmanager_secret.service_key.arn }
output "dlq_url" { value = aws_sqs_queue.dlq.url }
