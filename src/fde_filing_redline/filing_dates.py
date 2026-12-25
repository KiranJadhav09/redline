"""Exact dates of every annual report, from the SEC submissions API."""

import json
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from fde_filing_redline.universe import OUT, RAW, get_json


def reports(cik: str) -> list[dict]:
    d = json.loads((RAW / "sec" / f"{cik}.json").read_text())
    parts = [d["filings"]["recent"]]
    for f in d["filings"]["files"]:
        if f["filingTo"] >= "2005-01-01" and f["filingFrom"] <= "2022-12-31":
            parts.append(
                get_json(f"https://data.sec.gov/submissions/{f['name']}", RAW / "sec" / f["name"]) or {}
            )
    return [
        {"cik": cik, "filed": filed, "period": period}
        for p in parts
        for form, filed, period in zip(
            p.get("form", []), p.get("filingDate", []), p.get("reportDate", []), strict=True
        )
        if form in ("10-K", "10-K405") and "2005" <= filed[:4] <= "2022"
    ]


def main() -> None:
    m = pd.read_parquet(OUT / "members.parquet")
    old = pd.read_parquet(OUT / "old_numbers.parquet")
    ids = sorted(set(m[m.has_prices].cik) | set(old.old_cik))
    with ThreadPoolExecutor(4) as pool:
        rows = [r for rs in pool.map(reports, ids) for r in rs]
    d = pd.DataFrame(rows).drop_duplicates()
    d["filed"], d["period"] = pd.to_datetime(d.filed), pd.to_datetime(d.period, errors="coerce")
    d.to_parquet(OUT / "filing_dates.parquet")
    print(len(d), "annual reports,", d.cik.nunique(), "of", len(ids), "companies")
    print(d.groupby(d.filed.dt.year).size().to_dict())


if __name__ == "__main__":
    main()
