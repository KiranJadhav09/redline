# Research plan

Written on 25 December 2026, before any strategy return was calculated. Changes go under "Deviations" and are never edited in silently.

## Question
Do large US companies that change their annual-report risk factors the most underperform those that change them the least, after the original paper's data ends in 2014?

## Sample
- Annual reports (10-K and 10-K405; amendments excluded) filed from 2006 to 2023.
- The company was in the S&P 500 on the filing date.
- Risk-factor text of at least 2,000 characters in this filing and the previous one, filed 250 to 500 days apart.
- One filing per company per calendar year (the first).

## Signal
**Primary: redline share.** The share of this year's risk-factor words that sit in sentences without a close match last year. A close match has word-set overlap (Jaccard) of at least 0.8.

**Secondary, reported beside it:** 1 minus cosine similarity of word counts, and 1 minus Jaccard similarity of word sets, both on the whole section and both used in the paper.

No language model output enters any signal.

## Portfolio
- At each month end, rank all companies whose latest eligible filing is at most 12 months old. A filing counts only from the trading day after its filing date.
- The company must still be in the index at that month end.
- Five equal groups. Long the least changed fifth, short the most changed fifth, equal weight, rebalanced monthly, held for the next month.
- Cost: 10 basis points on every unit of turnover on each side. Borrowing cost is not included.
- A month needs at least 100 ranked companies.

## Periods
- **Paper era:** to December 2014.
- **After the paper's data (the test that decides):** January 2015 to December 2024.

## Tests
- Mean monthly return after costs, with a Newey-West t-statistic (6 lags).
- Alpha against the Fama-French five factors plus momentum, same standard errors.
- Permutation test: shuffle the signal between companies filing in the same year 1,000 times.
- Block bootstrap 95% interval for the Sharpe ratio (12-month blocks).

## Decision rule
The idea **holds up** only if, after 2014, the primary signal's return after costs is positive, its six-factor alpha has t > 2, and the permutation p-value is below 0.05. Otherwise the answer is no.

## Known limits, stated in advance
- Free prices are missing for many acquired or failed companies. The direction of the resulting bias is unknown.
- Large companies only. The paper covers all US stocks and also uses quarterly reports.

## Deviations
None yet.
