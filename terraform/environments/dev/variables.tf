variable "region" {
  type    = string
  default = "eu-central-1"
}

variable "vpc_cidr" {
  type    = string
  default = "10.20.0.0/16"
  validation {
    condition     = can(regex("^10\\.|^172\\.|^192\\.168\\.", var.vpc_cidr))
    error_message = "vpc_cidr must be a private RFC1918 range."
  }
}

variable "db_name" {
  type    = string
  default = "shop"
}

variable "ami_id" {
  type        = string
  default     = null
  description = "Optional AMI override. Default: latest Amazon Linux 2023 from SSM."
}

variable "image_tag" {
  type        = string
  default     = "latest"
  description = "Tag of the API image in the project's ECR repository."
}

variable "alert_email" {
  type        = string
  nullable    = true
  default     = null
  description = "Email for CloudWatch alarm notifications (confirm the SNS subscription email)."
}
