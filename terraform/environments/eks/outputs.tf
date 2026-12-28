output "site_url" { value = module.frontend.site_url }
output "api_base_url" { value = "${module.frontend.site_url}/api" }
output "cluster_name" { value = module.kubernetes.cluster_name }
output "region" { value = var.region }
output "ecr_api_url" { value = module.registry.repository_url }
output "ecr_indexer_url" { value = aws_ecr_repository.indexer.repository_url }
output "db_address" { value = module.database.db_address }
output "db_name" { value = var.db_name }
output "db_secret_arn" {
  value     = module.database.db_secret_arn
  sensitive = true
}
output "redis_endpoint" { value = module.cache.redis_primary_endpoint }
output "redis_secret_arn" {
  value     = module.cache.auth_secret_arn
  sensitive = true
}
output "service_key_secret_arn" {
  value     = module.serverless.service_key_secret_arn
  sensitive = true
}
output "event_bus_name" { value = module.serverless.event_bus_name }
output "state_machine_arn" { value = module.serverless.state_machine_arn }
output "cognito_user_pool_id" { value = module.auth.user_pool_id }
output "cognito_user_pool_client_id" { value = module.auth.user_pool_client_id }
output "frontend_bucket_name" { value = module.frontend.bucket_name }
output "cloudfront_distribution_id" { value = module.frontend.cloudfront_distribution_id }
output "alert_topic_arn" { value = module.monitoring.alert_topic_arn }
