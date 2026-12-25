"""Does a report labelled Y cover a period ending in Y? The first dataset has exact dates to judge by."""

import pandas as pd

from fde_filing_redline.history import with_dates
from fde_filing_redline.rag import load_readable
from fde_filing_redline.redline import words

r = load_readable()
r["s"] = r.text.map(lambda t: set(words(t)))
p = pd.read_parquet("data/built/pairs.parquet", columns=["cik", "filed", "txt"])
p = p[pd.to_datetime(p.filed).dt.year >= int(r.year.min())]
p["ls"] = p.txt.map(lambda t: set(words(t)))
m = r[["cik", "year", "s"]].merge(p[["cik", "filed", "ls"]], on="cik")
m["j"] = [len(a & b) / len(a | b) for a, b in zip(m.s, m.ls, strict=True)]
best = m.sort_values("j").drop_duplicates(["cik", "year"], keep="last")
best = best[best.j > 0.93].rename(columns={"filed": "true"})
w = with_dates(best[["cik", "year", "true", "j"]])
w["ok"] = pd.to_datetime(w.true) == w.filed
print("reports that can be checked", len(w), "date is right", round(w.ok.mean(), 3))
print(w.groupby("year").ok.agg(["size", "mean"]).round(3).T.to_string())
print(w[~w.ok].head(15)[["cik", "year", "true", "filed", "period"]].to_string())
