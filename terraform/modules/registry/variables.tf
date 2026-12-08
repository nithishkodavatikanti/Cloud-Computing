variable "name_prefix" { type = string }
variable "force_delete" {
  type        = bool
  default     = false
  description = "Allow terraform destroy to delete the repository even if it still holds images."
}
variable "tags" {
  type    = map(string)
  default = {}
}
