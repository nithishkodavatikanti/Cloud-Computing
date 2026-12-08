terraform { required_version = ">= 1.7.0" }

# Private container registry for the FastAPI image. Instances pull from here;
# images are scanned on push and only the newest ones are kept.
resource "aws_ecr_repository" "app" {
  name                 = "${var.name_prefix}-api"
  image_tag_mutability = "MUTABLE" # deploy script pushes :<git-sha> and moves :latest
  force_delete         = var.force_delete

  image_scanning_configuration { scan_on_push = true }
  encryption_configuration { encryption_type = "AES256" }

  tags = merge(var.tags, { Name = "${var.name_prefix}-api" })
}

resource "aws_ecr_lifecycle_policy" "app" {
  repository = aws_ecr_repository.app.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the 10 most recent images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 10 }
      action       = { type = "expire" }
    }]
  })
}
