variable "name_prefix" { type = string }
variable "environment" { type = string }
variable "vpc_id" { type = string }
variable "public_subnet_ids" { type = list(string) }
variable "private_subnet_ids" { type = list(string) }
variable "alb_sg_id" { type = string }
variable "app_sg_id" { type = string }
variable "app_port" {
  type    = number
  default = 8000
}
variable "ami_id" {
  type        = string
  description = "Amazon Linux 2023 AMI id (data-source or hard-coded per region)."
}
variable "instance_type" {
  type    = string
  default = "t3.small"
}
variable "ebs_volume_size" {
  type    = number
  default = 20
}
variable "min_size" {
  type    = number
  default = 2
}
variable "desired_size" {
  type    = number
  default = 2
}
variable "max_size" {
  type    = number
  default = 6
}
variable "cpu_target" {
  type    = number
  default = 60
}
variable "enable_alb_request_scaling" {
  type    = bool
  default = false
}
variable "alb_requests_per_target" {
  type    = number
  default = 1000
}
variable "origin_verify_secret" {
  type        = string
  sensitive   = true
  description = "Shared secret CloudFront sends in X-Origin-Verify; the ALB rejects requests without it."
}
variable "ecr_repository_arn" {
  type        = string
  description = "ARN of the ECR repository the instances may pull from."
}
variable "log_retention_days" {
  type    = number
  default = 14
}
variable "ecr_image" {
  type        = string
  description = "Full ECR image URI to run, e.g. acct.dkr.ecr.region.amazonaws.com/sre-platform:latest"
}
variable "db_host" { type = string }
variable "db_secret_arn" {
  type        = string
  description = "Secrets Manager ARN holding DB credentials."
}
variable "db_name" {
  type    = string
  default = "shop"
}
variable "redis_host" { type = string }
variable "redis_secret_arn" {
  type        = string
  description = "Secrets Manager ARN holding the Redis AUTH token."
}
variable "workers" {
  type    = number
  default = 4
}
variable "db_pool_max" {
  type        = number
  default     = 5
  description = "Max database connections per worker process."
}
variable "tags" {
  type    = map(string)
  default = {}
}

variable "cognito_region" {
  description = "AWS region containing the Cognito User Pool."
  type        = string
}

variable "cognito_user_pool_id" {
  description = "Cognito User Pool ID used by the application for JWT verification."
  type        = string
}

variable "cognito_app_client_id" {
  description = "Public Cognito App Client ID used by the React application."
  type        = string
}

variable "frontend_origins" {
  description = "Comma-separated browser origins permitted to call the API."
  type        = string
  default     = "http://localhost:5173"
}
