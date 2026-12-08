output "redis_primary_endpoint" { value = aws_elasticache_replication_group.this.primary_endpoint_address }
output "redis_port" { value = aws_elasticache_replication_group.this.port }
output "replication_group_id" { value = aws_elasticache_replication_group.this.id }
output "auth_secret_arn" { value = aws_secretsmanager_secret.auth.arn }
# CloudWatch ElastiCache metrics are per node (CacheClusterId = "<group>-001", ...).
output "primary_node_id" { value = sort(tolist(aws_elasticache_replication_group.this.member_clusters))[0] }
