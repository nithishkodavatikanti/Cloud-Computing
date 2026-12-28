variable "region" {
  type    = string
  default = "eu-north-1" # the only region our AWS organisation allows (SCP)
}
variable "vpc_cidr" {
  type    = string
  default = "10.30.0.0/16"
}
variable "db_name" {
  type    = string
  default = "shop"
}
variable "alert_email" {
  description = "Email for alarms and failed order workflows (confirm the SNS email)."
  type        = string
  nullable    = true
  default     = null
}
variable "sender_email" {
  description = "SES sender for order and code emails. Empty = emails are only logged."
  type        = string
  default     = ""
}
variable "kubectl_cidrs" {
  description = "Networks allowed to reach the Kubernetes API (kubectl); IAM is still required."
  type        = list(string)
  default     = ["0.0.0.0/0"]
}
