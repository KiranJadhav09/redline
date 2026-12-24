# Run "make" to list the commands.
.DEFAULT_GOAL := help
RUN := uv run --env-file .env

.PHONY: help setup test lint format
help: ## List commands
	@grep -hE '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  make %-12s %s\n", $$1, $$2}'

setup: ## Install this project's packages
	@test -f .env || cp .env.example .env
	uv sync

test: ## Run the tests
	uv run pytest

lint: ## Check code style
	uv run ruff check .
	uv run ruff format --check .

format: ## Fix code style
	uv run ruff check --fix .
	uv run ruff format .

include project.mk
