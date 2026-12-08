terraform {
  required_version = ">= 1.7.0"
  # Remote state in S3 + DynamoDB lock (created by terraform/bootstrap).
  # terraform init -backend-config=backend.hcl
  backend "s3" {}
  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 5.0" }
    random  = { source = "hashicorp/random", version = "~> 3.0" }
    archive = { source = "hashicorp/archive", version = "~> 2.4" }
  }
}
