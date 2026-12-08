variable "region" {
  type        = string
  description = "AWS region for bootstrap resources."
  default     = "eu-central-1"
}

variable "state_bucket_name" {
  type        = string
  description = "Globally unique name for the Terraform state bucket."
}

variable "lock_table_name" {
  type        = string
  description = "Name of the DynamoDB lock table."
  default     = "sre-platform-tf-locks"
}

variable "enable_github_oidc" {
  type        = bool
  default     = false
  description = "Create a GitHub Actions OIDC provider + role (for a future CI deploy workflow)."
}

variable "github_repo" {
  type        = string
  default     = "nithishkodavatikanti/Cloud-Computing"
  description = "GitHub repository in org/name form allowed to assume the OIDC role."
}
