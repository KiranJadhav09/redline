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
**1. Before any return was calculated: how the primary signal is measured.** The long-history text turned out to have no punctuation or capitals, so it has no sentences. A first run gave only 0 or 1. The redline share is now the share of this year's words that are not part of any 8-word run found in last year's text. Tokens containing digits are ignored. The idea is the same: the share of the section that is new.

**2. Before any return was calculated: failed extractions are removed.** Some records hold the wrong part of the report. A pair is dropped if either text is outside 500 to 50,000 words, or if the length changes more than three times.

*Order of commits:* deviations 1 and 2 were written before the backtest ran, but that commit was rejected by a line-length check, which was noticed only after the results had printed. Git therefore shows them after the result. Nothing in the method was changed after seeing returns.

**3. Found when the backtest ran: the deciding period is shorter.** The filings end in December 2023 and a filing is used for at most 12 months, so too few companies can be ranked after February 2024. The period is January 2015 to February 2024 (110 months), not December 2024. In the same way the paper era starts in April 2007 (93 months).

**4. After the first result, before the second: the filing text is replaced.** A check of the text, not of the returns, showed that the long-history dataset often holds the wrong part of the report. Its section length was within 10% of a second source for both years in only 34% of 314 companies. There the two sources agree on the redline share (rank correlation 0.93). Elsewhere they do not (0.28). A test on that text mostly measures extraction errors.

The test is run again with EDGAR-CORPUS text and exact filing dates from the SEC. The signal, portfolio, costs, tests and decision rule stay the same. This text ends with reports covering 2020, so the deciding period ends about February 2022. The second run decides the answer. The first run stays in `results/first_run/` and on the website. No third version will be run.

## Outcome
**The idea does not hold up.** Second run, January 2015 to February 2022 (86 months): -0.3% a year after costs, six-factor alpha t = -1.16, permutation p = 0.45. The first run also said no. All figures are in `results/backtest.json` and `results/first_run/`.
