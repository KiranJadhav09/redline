.PHONY: site-data check check-analyst evals-live data universe history backtest rag evals export web preview deploy
data: ## Download all source data (about 30 GB passes through, 6 GB is kept)
	scripts/fetch_reference.sh
	scripts/fetch_filings.sh
site-data: ## Download only what the website needs, about 100 MB
	scripts/fetch_site_data.sh
universe: ## Match index members to SEC companies, prices and filing dates
	uv run python -m fde_filing_redline.universe
	uv run python -m fde_filing_redline.redline
	uv run python -m fde_filing_redline.filing_dates
	uv run python scripts/fetch_readable.py
history: ## Compare every report with the one before
	uv run python -m fde_filing_redline.history
backtest: ## Run the research plan
	uv run python -m fde_filing_redline.backtest
rag: ## Build the search index
	uv run python -m fde_filing_redline.rag
evals: ## Score search, agents and checker (needs Ollama running)
	uv run python -m fde_filing_redline.evals rag
	uv run python -m fde_filing_redline.evals agents
	uv run python -m fde_filing_redline.evals checker
export: ## Write the website's data files
	uv run python -m fde_filing_redline.export
	uv run python -m fde_filing_redline.workbench
check: ## Compare the workbench's browser engine with the Python backtest
	node --no-warnings web/scripts/check_engine.mts
check-analyst: ## Test the built live analyst against a stand-in model (costs nothing)
	node --no-warnings web/scripts/check_analyst.mts
evals-live: ## Score the live analyst; needs "make preview" running with a key. Costs money
	uv run python -m fde_filing_redline.evals live
web: ## Build the website
	cd web && npm install && npm run build
preview: ## Open the built website at http://localhost:8160
	node scripts/serve.mjs
deploy: ## Build and put the website on Vercel (asks you to sign in once)
	scripts/deploy.sh
