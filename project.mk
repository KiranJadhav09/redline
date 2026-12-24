.PHONY: data universe redline backtest rag agents export web
data: ## Download filings (5.4 GB)
	scripts/fetch_filings.sh
universe: ## Match index members to filings and prices
	uv run python -m fde_filing_redline.universe
redline: ## Compare each filing with the one before
	uv run python -m fde_filing_redline.redline
backtest: ## Run the research plan
	uv run python -m fde_filing_redline.backtest
rag: ## Build and score the search index
	uv run python -m fde_filing_redline.rag
agents: ## Run and score the agents (needs Ollama)
	uv run python -m fde_filing_redline.agents
export: ## Write the website's data files
	uv run python -m fde_filing_redline.export
web: ## Start the website locally
	cd web && npm run dev
