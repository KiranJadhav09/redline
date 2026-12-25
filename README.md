# Redline

**Live site:** https://redline-research-eta.vercel.app

An AI research desk that finds what companies changed in their yearly risk reports, answers questions about the changes with exact quotes, and tests whether the changes predict returns.

**The answer: they did not.** From January 2015 to February 2022, buying the large US companies that changed least and shorting those that changed most returned -0.3% a year after costs. The pass mark was fixed before the test.

## What is inside

| Part | What it does | How it was checked |
|---|---|---|
| `redline.py` | Compares each report with the year before | Tests: identical, moved, edited and unrelated text |
| `history.py`, `backtest.py` | 6,760 yearly comparisons, monthly portfolios, costs, six-factor alpha, 1,000 shuffles | A signal that cheats wins, random signals average zero, future prices cannot change past rankings |
| `rag.py` | Search over 14,890 changed passages by words, by meaning, or both | 100 questions: meaning found the right passage in the top five 82% of the time, words 57%, both 76%. Meaning is used |
| `agents.py` | A local language model that plans, uses four tools, and must quote | Questions with known answers: `results/agents.json` |
| The checker in `agents.py` | Code checks every quote and number, then a second model pass looks for overreach | Good answers damaged on purpose: `results/checker.json` |
| `web/` | Static site. Search runs in the visitor's browser | Built, then tried at desktop and phone sizes |

## Run it

```bash
make setup      # Python packages
make preview    # open the built site at http://localhost:8160
make test
make deploy     # build and put it on Vercel; asks you to sign in if needed
```

Rebuild from nothing with `make data universe history backtest rag evals export web`. About 30 GB passes through and 6 GB is kept. `evals` needs [Ollama](https://ollama.com) running with `qwen3.5:9b`.

## Read this before trusting it

- **The first run was replaced.** Its filing text was often the wrong part of the report. The change was planned and committed before the second run. Both results are kept.
- **Missing companies.** Free prices leave out many companies that were bought or failed: 184 of 500 index members could be ranked in 2007, and 348 of 505 in 2021.
- **Small effects could hide.** The test would reliably notice an alpha of about 4.5% a year. The paper reported far more, for a wider set of companies and with quarterly reports.
- **"2020 report" means the report whose year ends in 2020.** For a few companies, such as NVIDIA, that is January 2020.
- **The search questions were written by the same model family that reads the filings**, in reworded language, which favours search by meaning.
- **The agents' runs on the site are recordings.** The model is not hosted.
- **Weak spots in the checker.** The model reviewer misses some claims whose meaning was reversed (it stopped 7 of 9). The number check only asks whether a number came from some tool, not whether it is the right one, and it ignores minus signs. It missed 1 altered number in 14. Altered quotes and wrong sources were all caught.
- **Known agent failures.** Asked about NVIDIA's 2024 report, it answered with 2020 data. Asked whether to buy Boeing, it gave facts without declining.

## Documents
`docs/research_plan.md` (rules, changes and outcome).

## Data
[EDGAR-CORPUS](https://huggingface.co/datasets/eloukas/edgar-corpus) (Apache 2.0), [10-X](https://huggingface.co/datasets/theaayushbajaj/10-X-raw-v1) (Apache 2.0), SEC submissions API, [S&P 500 history](https://github.com/fja05680/sp500) (MIT), Kenneth French data library, and Yahoo Finance prices for private calculation only. Raw prices are not published.

Research demonstration, not investment advice.
