"""The second run: signals for every year from EDGAR-CORPUS text and exact SEC filing dates."""

from concurrent.futures import ProcessPoolExecutor

import pandas as pd

from fde_filing_redline.rag import load_readable
from fde_filing_redline.redline import OUT, score


def with_dates(d: pd.DataFrame) -> pd.DataFrame:
    """Attach the filing date. A report labelled year Y covers a period ending in Y."""
    dates = pd.read_parquet(OUT / "filing_dates.parquet")
    old = pd.read_parquet(OUT / "old_numbers.parquet")
    dates["cik"] = dates.cik.replace(dict(zip(old.old_cik, old.cik, strict=True)))
    dates["year"] = dates.period.dt.year.astype("Int64").astype(str)
    # The latest matching date is the careful choice: a report is never used too early
    dates = dates.sort_values("filed").drop_duplicates(["cik", "year"], keep="last")
    return d.merge(dates[["cik", "year", "filed", "period"]], on=["cik", "year"])


def main() -> None:
    d = with_dates(load_readable()).sort_values(["cik", "filed"])
    g = d.groupby("cik")
    d["prev"], d["old"] = g.filed.shift(), g.text.shift()
    d = d[(d.filed - d.prev).dt.days.between(250, 500)]
    rows = d[["cik", "filed", "prev", "old", "text"]].itertuples(index=False, name=None)
    with ProcessPoolExecutor(8) as pool:
        res = pd.DataFrame(pool.map(score, rows, chunksize=20))
    size_ok = res.words.between(500, 50_000) & res.old_words.between(500, 50_000)
    ratio_ok = (res.words / res.old_words.clip(lower=1)).between(1 / 3, 3)
    print("pairs", len(res), "kept", (size_ok & ratio_ok).sum())
    res = res[size_ok & ratio_ok].reset_index(drop=True)
    res.to_parquet(OUT / "signals_v2.parquet")
    print(
        res.groupby(pd.to_datetime(res.filed).dt.year).redline.agg(["size", "median"]).round(3).T.to_string()
    )


if __name__ == "__main__":
    main()
