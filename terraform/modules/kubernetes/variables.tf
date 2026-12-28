variable "name_prefix" { type = string }
variable "tags" {
  type    = map(string)
  default = {}
}
variable "kubernetes_version" {
  type    = string
  default = "1.37" # standard support: $0.10/h (extended support costs $0.60/h)
}
variable "vpc_id" { type = string }
variable "vpc_cidr" { type = string }
variable "public_subnet_ids" { type = list(string) }
variable "private_subnet_ids" { type = list(string) }
variable "alb_sg_id" { type = string }
variable "db_sg_id" { type = string }
variable "redis_sg_id" { type = string }
variable "origin_verify_secret" {
  type      = string
  sensitive = true
}
variable "node_instance_type" {
  description = "m7i-flex.large: 2 vCPU, 8 GiB, Free plan eligible. Two nodes hold the api, indexer and the three StatefulSets."
  type        = string
  default     = "m7i-flex.large"
}
variable "node_min" {
  type    = number
  default = 2
}
variable "node_desired" {
  type    = number
  default = 2
}
variable "node_max" {
  type    = number
  default = 3
}
variable "api_node_port" {
  description = "NodePort of the api Service (k8s/overlays/aws); the ALB sends traffic here."
  type        = number
  default     = 30080
}
variable "endpoint_public_cidrs" {
  description = "Who may reach the Kubernetes API (kubectl). Access still needs IAM."
  type        = list(string)
  default     = ["0.0.0.0/0"]
}
variable "event_bus_arn" {
  description = "EventBridge bus the api pods publish to (Pod Identity)."
  type        = string
}
variable "log_retention_days" {
  type    = number
  default = 14
}
