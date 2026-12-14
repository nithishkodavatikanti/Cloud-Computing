locals {
  name_prefix = "sre-dev"
  common_tags = {
    Project     = "sre-reliability-platform"
    Environment = "dev"
    ManagedBy   = "terraform"
    Repo        = "Cloud-Computing"
  }
  azs        = ["${var.region}a", "${var.region}b"]
  account_id = data.aws_caller_identity.current.account_id
  ami_id     = coalesce(var.ami_id, nonsensitive(data.aws_ssm_parameter.al2023.value))
  ecr_image  = "${module.registry.repository_url}:${var.image_tag}"
}

data "aws_caller_identity" "current" {}

# Latest Amazon Linux 2023 AMI for the region (override with var.ami_id).
data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

# Shared secret CloudFront sends to the ALB (X-Origin-Verify header).
resource "random_password" "origin_verify" {
  length  = 40
  special = false
}

module "networking" {
  source             = "../../modules/networking"
  name_prefix        = local.name_prefix
  cidr               = var.vpc_cidr
  azs                = local.azs
  single_nat_gateway = true # cost-optimised for dev
  tags               = local.common_tags
}

module "security" {
  source      = "../../modules/security"
  name_prefix = local.name_prefix
  vpc_id      = module.networking.vpc_id
  vpc_cidr    = module.networking.vpc_cidr
  tags        = local.common_tags
}

module "registry" {
  source       = "../../modules/registry"
  name_prefix  = local.name_prefix
  force_delete = true
  tags         = local.common_tags
}

module "storage" {
  source        = "../../modules/storage"
  bucket_name   = "${local.name_prefix}-ops-${local.account_id}"
  force_destroy = true
  tags          = local.common_tags
}

module "database" {
  source                = "../../modules/database"
  name_prefix           = local.name_prefix
  private_subnet_ids    = module.networking.private_subnet_ids
  db_sg_id              = module.security.db_sg_id
  db_name               = var.db_name
  instance_class        = "db.t4g.micro" # dev: Free plan allows only micro DB classes
  allocated_storage     = 20             # Free plan limit
  max_allocated_storage = 0              # no storage autoscaling in dev
  performance_insights  = false
  multi_az              = false
  backup_retention_days = 1
  deletion_protection   = false
  enhanced_monitoring   = false
  tags                  = local.common_tags
}

module "cache" {
  source               = "../../modules/cache"
  name_prefix          = local.name_prefix
  private_subnet_ids   = module.networking.private_subnet_ids
  redis_sg_id          = module.security.redis_sg_id
  node_type            = "cache.t3.micro"
  num_cache_clusters   = 1
  secret_recovery_days = 0 # destroy + re-create immediately
  tags                 = local.common_tags
}

module "auth" {
  source       = "../../modules/auth"
  project_name = "ccws26"
  environment  = "dev"
  aws_region   = var.region
  tags         = local.common_tags
}

module "compute" {
  source                     = "../../modules/compute"
  name_prefix                = local.name_prefix
  environment                = "dev"
  vpc_id                     = module.networking.vpc_id
  public_subnet_ids          = module.networking.public_subnet_ids
  private_subnet_ids         = module.networking.private_subnet_ids
  alb_sg_id                  = module.security.alb_sg_id
  app_sg_id                  = module.security.app_sg_id
  ami_id                     = local.ami_id
  instance_type              = "t3.small"
  min_size                   = 2
  desired_size               = 2
  max_size                   = 4
  db_pool_max                = 3 # 4 instances x 4 workers x 3 = 48 < ~80 connections of db.t4g.micro
  cpu_target                 = 60
  enable_alb_request_scaling = false
  ecr_image                  = local.ecr_image
  ecr_repository_arn         = module.registry.repository_arn
  db_host                    = module.database.db_address
  db_name                    = var.db_name
  db_secret_arn              = module.database.db_secret_arn
  redis_host                 = module.cache.redis_primary_endpoint
  redis_secret_arn           = module.cache.auth_secret_arn
  cognito_region             = var.region
  cognito_user_pool_id       = module.auth.user_pool_id
  cognito_app_client_id      = module.auth.user_pool_client_id
  origin_verify_secret       = random_password.origin_verify.result
  log_retention_days         = 14
  # Browser and API share the CloudFront origin, so CORS is only needed for local dev.
  frontend_origins = "http://localhost:5173"
  tags             = local.common_tags
}

module "frontend" {
  source               = "../../modules/frontend"
  name_prefix          = local.name_prefix
  environment          = "dev"
  bucket_suffix        = local.account_id
  alb_dns_name         = module.compute.alb_dns_name
  origin_verify_secret = random_password.origin_verify.result
  tags                 = local.common_tags
}

module "monitoring" {
  source                  = "../../modules/monitoring"
  name_prefix             = local.name_prefix
  region                  = var.region
  alert_email             = var.alert_email
  asg_name                = module.compute.asg_name
  alb_arn_suffix          = module.compute.alb_arn_suffix
  target_group_arn_suffix = module.compute.target_group_arn_suffix
  db_identifier           = module.database.db_identifier
  redis_node_id           = module.cache.primary_node_id
  app_log_group_name      = module.compute.app_log_group_name
  tags                    = local.common_tags
}
