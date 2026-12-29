# Redline

**Live site:** https://redline-research-eta.vercel.app

![The Redline website, showing words struck out and added in a company's risk report](docs/images/home.png)

An AI research desk that finds what companies changed in their yearly risk reports, answers questions about the changes with exact quotes, and tests whether the changes predict returns.

**The answer: they did not.** From January 2015 to February 2022, buying the large US companies that changed least and shorting those that changed most returned -0.3% a year after costs. The pass mark was fixed before the test.

```mermaid
flowchart LR
    A[Yearly risk reports] --> B[Compare with last year]
    B --> C[Search index of changed passages]
    C --> D[Analyst agent with four tools]
    D --> E{Checker: quotes and numbers}
    E -- fail --> D
    E -- pass --> F[Answer with exact quotes]
    B --> G[Backtest: do changes predict returns?]
```

**Stack:** Python, DuckDB, ONNX embeddings, a local LLM through Ollama, Next.js, TypeScript and Vercel.

## What is inside

| Part | What it does | How it was checked |
|---|---|---|
| `redline.py` | Compares each report with the year before | Tests: identical, moved, edited and unrelated text |
| `history.py`, `backtest.py` | 6,760 yearly comparisons, monthly portfolios, costs, six-factor alpha, 1,000 shuffles | A signal that cheats wins, random signals average zero, future prices cannot change past rankings |
| `rag.py` | Search over 14,890 changed passages by words, by meaning, or both | 100 questions: meaning found the right passage in the top five 82% of the time, words 57%, both 76%. Meaning is used |
| `agents.py` | A local language model that plans, uses four tools, and must quote | Questions with known answers: `results/agents.json` |
| The checker in `agents.py` | Code checks every quote and number, then a second model pass looks for overreach | Good answers damaged on purpose: `results/checker.json` |
| Workbench: `workbench.py`, `web/lib/engine.ts` | Visitors test their own ideas in the browser, on 2007 to 2014, with 2015 to 2022 kept aside | `make check`: monthly returns, alpha, factor exposures and word lookups match Python |
| Live analyst: `web/server/` | The same agent on Claude, for visitors' own questions and research notes. Off until a key is set | `make check-analyst`: 26 checks against a stand-in model. Not yet scored with Claude |
| `web/` | Static pages. Search runs in the visitor's browser | Built, then tried at desktop and phone sizes |

## Run it

```bash
make setup      # Python packages
make site-data  # website files, about 100 MB
make web        # build the site
make preview    # open the built site at http://localhost:8160
make test
make check      # browser engine against the Python backtest
make check-analyst  # live analyst against a stand-in model; costs nothing
make deploy     # build and put it on Vercel; asks you to sign in if needed
```

Rebuild from nothing with `make data universe history backtest rag evals export web`. About 30 GB passes through and 6 GB is kept. `evals` needs [Ollama](https://ollama.com) running with `qwen3.5:9b`.

## Switch on the live analyst

It costs money for every question, so it stays off, and hidden, until a key exists.

1. In the [Claude Console](https://platform.claude.com), create a workspace for this site only. Set its monthly spend limit, then create an API key in it.
2. In the Vercel project's settings, under Environment Variables, add `ANTHROPIC_API_KEY` for Production only and mark it sensitive.
3. Run `make deploy`. Vercel gives a new key only to new deployments.

| Setting (optional) | Default | Meaning |
|---|---|---|
| `ANALYST_DAILY_USD` | 2 | Most to spend in a day, in dollars. 0 switches it off |
| `ANALYST_RUNS_PER_VISITOR` | 5 | Questions one visitor may ask in a day |

A short answer stops making model calls after $0.25, and a note after $0.60, so a run can go over by its last call. To score it on the 22 known questions, run `make preview` with a key and both settings raised, then `make evals-live`. That could cost up to about $8.

Claude Opus 5.6 requires Anthropic to keep requests for 30 days, and the page tells visitors their question goes to Claude. The site itself stores no questions. It keeps a one-way code of each visitor's address for a day, to count questions.

## Read this before trusting it

- **The first run was replaced.** Its filing text was often the wrong part of the report. The change was planned and committed before the second run. Both results are kept.
- **Missing companies.** Free prices leave out many companies that were bought or failed: 184 of 500 index members could be ranked in 2007, and 348 of 505 in 2021.
- **Small effects could hide.** The test would reliably notice an alpha of about 4.5% a year. The paper reported far more, for a wider set of companies and with quarterly reports.
- **"2020 report" means the report whose year ends in 2020.** For a few companies, such as NVIDIA, that is January 2020.
- **The search questions were written by the same model family that reads the filings**, in reworded language, which favours search by meaning.
- **The agents' runs on the site are recordings** of a small local model. The live analyst uses a different model, Claude Opus 5.6, and its answers have not been scored.
- **The live analyst's daily budget is a brake, not a guarantee.** Counts sit in a shared cache that can lose entries. The spend limit on the key's workspace is the real ceiling.
- **The workbench uses other prices.** Its returns reach every visitor, so they come from an openly licensed dataset and are rounded to 0.1%. Its figure for the published idea after 2014 is -0.1% a year, against -0.3% in the main backtest.
- **The workbench can be misused.** It raises the bar with each idea tried, but anyone can clear the list and start again.
- **Weak spots in the checker.** The model reviewer misses some claims whose meaning was reversed (it stopped 7 of 9). The number check only asks whether a number came from some tool, not whether it is the right one, and it ignores minus signs. It missed 1 altered number in 14. Altered quotes and wrong sources were all caught.
- **Known agent failures.** Asked about NVIDIA's 2024 report, it answered with 2020 data. Asked whether to buy Boeing, it gave facts without declining.

## Documents
`docs/research_plan.md` (rules, changes and outcome).

## Data
[EDGAR-CORPUS](https://huggingface.co/datasets/eloukas/edgar-corpus) (Apache 2.0), [10-X](https://huggingface.co/datasets/theaayushbajaj/10-X-raw-v1) (Apache 2.0), SEC submissions API, [S&P 500 history](https://github.com/fja05680/sp500) (MIT), Kenneth French data library, [FINSABER-data](https://huggingface.co/datasets/waylonli/FINSABER-data) prices (labelled Apache 2.0) for the workbench, and Yahoo Finance prices for private calculation only. Raw prices are not published.

Research demonstration, not investment advice.

## More projects
- [BijakVidhi](https://github.com/KiranJadhav09/bijakvidhi): turns messy invoice exports into valid European e-invoices
- [CareGap](https://github.com/KiranJadhav09/caregap): finds patients overdue for preventive care, without showing the AI any record
- [Highwater](https://github.com/KiranJadhav09/highwater): two-day outlook for which rivers may rise
