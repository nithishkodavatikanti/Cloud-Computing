output "site_url" {
  description = "Open this: storefront, admin portal (/admin) and API (/api)."
  value       = module.frontend.site_url
}
output "api_base_url" { value = "${module.frontend.site_url}/api" }
output "alb_dns_name" { value = module.compute.alb_dns_name }
output "ecr_repository_url" { value = module.registry.repository_url }
output "asg_name" { value = module.compute.asg_name }
output "db_endpoint" {
  value     = module.database.db_endpoint
  sensitive = true
}
output "db_secret_arn" {
  value     = module.database.db_secret_arn
  sensitive = true
}
output "redis_endpoint" { value = module.cache.redis_primary_endpoint }
output "alert_topic_arn" { value = module.monitoring.alert_topic_arn }
output "ops_bucket" { value = module.storage.bucket_name }
output "dashboard_name" { value = module.monitoring.dashboard_name }
output "app_log_group" { value = module.compute.app_log_group_name }
output "cognito_user_pool_id" { value = module.auth.user_pool_id }
output "cognito_user_pool_client_id" { value = module.auth.user_pool_client_id }
output "cognito_issuer_url" { value = module.auth.issuer_url }
output "frontend_bucket_name" { value = module.frontend.bucket_name }
output "cloudfront_distribution_id" { value = module.frontend.cloudfront_distribution_id }
