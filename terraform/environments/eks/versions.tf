terraform {
  required_version = ">= 1.7.0"
  backend "s3" {} # terraform init -backend-config=backend.hcl, or local state (scripts/eks-deploy.sh)
  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 5.0" }
    random  = { source = "hashicorp/random", version = "~> 3.0" }
    archive = { source = "hashicorp/archive", version = "~> 2.4" }
  }
}
