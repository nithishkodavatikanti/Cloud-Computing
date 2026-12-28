variable "name_prefix" { type = string }
variable "tags" {
  type    = map(string)
  default = {}
}
variable "api_url" {
  description = "Public API base URL (CloudFront /api), used by the status Lambda."
  type        = string
}
variable "shop_url" {
  description = "Storefront URL, linked in emails."
  type        = string
}
variable "alert_topic_arn" {
  description = "SNS topic the workflow alerts when an order cannot be updated."
  type        = string
}
variable "sender_email" {
  description = "SES sender address. Empty = emails are only logged. SES emails this address a verification link."
  type        = string
  default     = ""
}
variable "ship_after_seconds" {
  description = "Wait before an order is marked Shipped (short, so it can be shown live)."
  type        = number
  default     = 60
}
variable "deliver_after_seconds" {
  type    = number
  default = 120
}
variable "log_retention_days" {
  type    = number
  default = 14
}
