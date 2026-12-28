# CloudShop on Amazon EKS + serverless back office (eu-north-1).
#
# Same data layer as the EC2 environment (RDS PostgreSQL 16 + pgvector,
# ElastiCache Redis, Cognito, CloudFront + S3), but the app runs as
# containers on Kubernetes, and order fulfilment runs on EventBridge,
# Step Functions, Lambda and SES. terraform/environments/dev (EC2) stays as
# the fallback.
#
# Deploy: scripts/eks-deploy.sh   Tear down: scripts/eks-destroy.sh

locals {
  name_prefix = "cs-eks"
  common_tags = {
    Project     = "cloudshop"
    Environment = "eks"
    ManagedBy   = "terraform"
    Repo        = "Cloud-Computing"
  }
  azs        = ["${var.region}a", "${var.region}b"]
  account_id = data.aws_caller_identity.current.account_id
}

data "aws_caller_identity" "current" {}

resource "random_password" "origin_verify" {
  length  = 40
  special = false
}

module "networking" {
  source             = "../../modules/networking"
  name_prefix        = local.name_prefix
  cidr               = var.vpc_cidr
  azs                = local.azs
  single_nat_gateway = true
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

# Second repository for the indexer image (embeddings model inside).
resource "aws_ecr_repository" "indexer" {
  name                 = "${local.name_prefix}-indexer"
  image_tag_mutability = "MUTABLE"
  force_delete         = true
  image_scanning_configuration { scan_on_push = true }
  encryption_configuration { encryption_type = "AES256" }
  tags = local.common_tags
}

module "database" {
  source                = "../../modules/database"
  name_prefix           = local.name_prefix
  private_subnet_ids    = module.networking.private_subnet_ids
  db_sg_id              = module.security.db_sg_id
  db_name               = var.db_name
  instance_class        = "db.t4g.micro" # Free plan: micro classes only; pgvector is built in
  allocated_storage     = 20
  max_allocated_storage = 0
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
  secret_recovery_days = 0
  tags                 = local.common_tags
}

module "auth" {
  source       = "../../modules/auth"
  project_name = "ccws26-eks"
  environment  = "eks"
  aws_region   = var.region
  tags         = local.common_tags
}

module "kubernetes" {
  source                = "../../modules/kubernetes"
  name_prefix           = local.name_prefix
  vpc_id                = module.networking.vpc_id
  vpc_cidr              = module.networking.vpc_cidr
  public_subnet_ids     = module.networking.public_subnet_ids
  private_subnet_ids    = module.networking.private_subnet_ids
  alb_sg_id             = module.security.alb_sg_id
  db_sg_id              = module.security.db_sg_id
  redis_sg_id           = module.security.redis_sg_id
  origin_verify_secret  = random_password.origin_verify.result
  event_bus_arn         = module.serverless.event_bus_arn
  endpoint_public_cidrs = var.kubectl_cidrs
  tags                  = local.common_tags
}

module "frontend" {
  source               = "../../modules/frontend"
  name_prefix          = local.name_prefix
  environment          = "eks"
  bucket_suffix        = local.account_id
  alb_dns_name         = module.kubernetes.alb_dns_name
  origin_verify_secret = random_password.origin_verify.result
  tags                 = local.common_tags
}

module "monitoring" {
  source                  = "../../modules/monitoring"
  name_prefix             = local.name_prefix
  region                  = var.region
  alert_email             = var.alert_email
  asg_name                = module.kubernetes.node_asg_name
  alb_arn_suffix          = module.kubernetes.alb_arn_suffix
  target_group_arn_suffix = module.kubernetes.target_group_arn_suffix
  db_identifier           = module.database.db_identifier
  redis_node_id           = module.cache.primary_node_id
  app_log_group_name      = module.kubernetes.app_log_group_name
  tags                    = local.common_tags
}

module "serverless" {
  source          = "../../modules/serverless"
  name_prefix     = local.name_prefix
  api_url         = "${module.frontend.site_url}/api"
  shop_url        = module.frontend.site_url
  alert_topic_arn = module.monitoring.alert_topic_arn
  sender_email    = var.sender_email
  tags            = local.common_tags
}
