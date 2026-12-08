variable "name_prefix" { type = string }
variable "private_subnet_ids" { type = list(string) }
variable "redis_sg_id" { type = string }
variable "node_type" {
  type    = string
  default = "cache.t3.micro"
}
variable "num_cache_clusters" {
  type    = number
  default = 2
}
variable "engine_version" {
  type    = string
  default = "7.1"
}
variable "snapshot_retention_days" {
  type    = number
  default = 7
}
variable "secret_recovery_days" {
  type        = number
  default     = 7
  description = "0 = delete the secret immediately on destroy, so the stack can be re-created right away."
}
variable "tags" {
  type    = map(string)
  default = {}
}
