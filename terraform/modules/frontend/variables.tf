variable "name_prefix" {
  description = "Prefix for naming frontend S3 and CloudFront resources."
  type        = string
}

variable "environment" {
  description = "Deployment environment (e.g. dev, prod)."
  type        = string
}

variable "tags" {
  description = "Common resource tags."
  type        = map(string)
  default     = {}
}

variable "bucket_suffix" {
  description = "Globally unique suffix for the bucket name (e.g. the AWS account id)."
  type        = string
}

variable "alb_dns_name" {
  description = "DNS name of the API load balancer, used as the /api/* origin."
  type        = string
}

variable "origin_verify_secret" {
  description = "Secret header value CloudFront sends to the ALB."
  type        = string
  sensitive   = true
}
