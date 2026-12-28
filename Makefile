.PHONY: help flash-sale demo-open aws-deploy aws-destroy pricing up down restart logs ps validate lint test tf-validate tf-plan tf-apply tf-destroy health backup restore loadtest recover clean db-reindex stores k8s-up k8s-deploy k8s-status k8s-down eks-up eks-down eks-kubeconfig

help: ## Show available targets
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "  %-18s %s\n", $$1, $$2}'

up: ## Start local stack
	@bash scripts/local-up.sh

down: ## Stop local stack
	@bash scripts/local-down.sh

restart: ## Restart app container
	@bash scripts/deploy-app.sh

logs: ## Tail container logs
	@docker compose logs -f --tail=200

ps: ## List containers
	@docker compose ps

validate: ## Validate local environment
	@bash scripts/validate-env.sh

lint: ## Run Python linting (requires ruff)
	@ruff check app || true
	@ruff format --check app || true

test: ## Run unit tests (requires pytest)
	@cd app && pytest -q

aws-deploy: ## Build, push and deploy everything to AWS (ENV=dev|prod)
	@bash scripts/aws-deploy.sh $(or $(ENV),dev)

aws-destroy: ## Tear down the AWS environment (ENV=dev|prod)
	@bash scripts/aws-destroy.sh $(or $(ENV),dev)

pricing: ## Print the monthly cost scenarios
	@python3 pricing/cost_model.py

tf-validate: ## terraform validate (dev)
	@bash scripts/tf-ops.sh validate dev

tf-plan: ## terraform plan (dev)
	@bash scripts/tf-ops.sh plan dev

tf-apply: ## terraform apply (dev)
	@bash scripts/tf-ops.sh apply dev

tf-destroy: ## terraform destroy (dev)
	@bash scripts/tf-ops.sh destroy dev

health: ## Health check
	@bash scripts/health-check.sh

backup: ## Backup local DB
	@bash scripts/db-backup.sh

restore: ## Restore local DB (FILE=path)
	@[ -n "$(FILE)" ] && bash scripts/db-restore.sh $(FILE) || echo "Usage: make restore FILE=backups/x.sql.gz"

loadtest: ## Run Locust load test (HOST=<api_base_url> for AWS)
	@bash scripts/load-test.sh 200 10 10m $(or $(HOST),http://nginx:80)

flash-sale: ## Flash sale: BUYERS (50000) try to buy STOCK (100) of one product (TARGET=local|k8s|dev|eks)
	@BUYERS=$(or $(BUYERS),50000) STOCK=$(or $(STOCK),100) P95_MS=$(or $(P95_MS),2000) bash scripts/flash-sale.sh $(or $(TARGET),local)

demo-open: ## Open the shop, the live flash-sale dashboard and Prometheus in the browser
	@open http://localhost:5173 http://localhost:3000/d/cloudshop-flash-sale http://localhost:9090/targets

k8s-up: ## Run CloudShop on a local Kubernetes cluster (kind, 3 nodes); stop Compose first
	@bash scripts/k8s-local.sh up

k8s-deploy: ## Rebuild images and roll them out to the local cluster
	@bash scripts/k8s-local.sh deploy

k8s-status: ## Nodes, pods and the autoscaler of the local cluster
	@bash scripts/k8s-local.sh status

k8s-down: ## Delete the local Kubernetes cluster
	@bash scripts/k8s-local.sh down

eks-up: ## Deploy to Amazon EKS + EventBridge/Step Functions/Lambda (costs ~$0.40/h until eks-down)
	@bash scripts/eks-deploy.sh

eks-down: ## Destroy the EKS environment (stops the costs)
	@bash scripts/eks-destroy.sh

eks-kubeconfig: ## Write .kube/eks-config for kubectl access to the EKS cluster
	@bash scripts/eks-kubeconfig.sh

db-reindex: ## Rebuild Postgres indexes (once, after the switch to the pgvector image)
	@docker compose exec -T postgres psql -U shop -d shop -c 'REINDEX DATABASE shop;'

stores: ## Show which extra stores are up (search, reviews, events, vectors)
	@curl -s localhost:8080/health | python3 -c 'import sys,json; print(json.load(sys.stdin)["stores"])'

recover: ## Recover a service (SVC=app|redis|postgres|all)
	@bash scripts/service-recovery.sh $(or $(SVC),all)

clean: ## Remove generated/collected artefacts (NOT volumes)
	@rm -rf collected-logs app/.pytest_cache app/**/__pycache__
