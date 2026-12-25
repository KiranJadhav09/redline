"""Write the data for the website's workbench: monthly returns, report changes and added words.

Prices come from FINSABER-data (Apache-2.0), not from the source used in the main backtest, because
this data is sent to every visitor. Only rounded monthly returns are published, never prices.
"""

import json
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from itertools import pairwise

import numpy as np
import pandas as pd

from fde_filing_redline.backtest import (
    OUT,
    RAW,
    RES,
    SPLIT,
    factors,
    long_short,
    newey_west,
    panel,
    permutation,
)
from fde_filing_redline.export import PUBLIC, dump
from fde_filing_redline.history import with_dates
from fde_filing_redline.rag import load_readable, tokens

SHARDS = 128
CHECK_WORDS = "cyber attack"
MIN_REPORTS = 15  # a word must have been added by at least this many reports to be listed
GROUPS = [
    (1, 9, "Farming"), (10, 14, "Mining, oil and gas"), (15, 17, "Construction"), (20, 39, "Manufacturing"),
    (40, 49, "Transport, telecoms and utilities"), (50, 59, "Wholesale and retail"),
    (60, 67, "Finance and property"), (70, 89, "Services and software"),
]  # fmt: skip


def industry(cik: str) -> str:
    sic = json.loads((RAW / "sec" / f"{cik}.json").read_text()).get("sic") or "0"
    return next((name for a, b, name in GROUPS if a <= int(sic.zfill(4)[:2]) <= b), "Other")


def terms(text: str) -> Counter:
    """Single words, and pairs of words that are neighbours once small words are removed."""
    t = tokens(text)
    return Counter(t) + Counter(f"{a} {b}" for a, b in pairwise(t))


def added(row: tuple) -> tuple[int, dict[str, int]]:
    """How many more times each term appears than in the year before."""
    pair, old, new = row
    return pair, dict(terms(new) - terms(old))


def shard(term: str) -> int:
    h = 0
    for c in term.encode():
        h = (h * 31 + c) & 0xFFFFFFFF
    return h % SHARDS


def open_prices() -> tuple[pd.DataFrame, pd.DataFrame]:
    px = pd.read_csv(
        RAW / "finsaber/prices.csv", usecols=["date", "symbol", "adjusted_close"], parse_dates=["date"]
    )
    px = px.rename(columns={"symbol": "ticker", "adjusted_close": "adj"})
    px = px[(px.date >= "2006-12-01") & (px.adj > 0)]
    members = pd.read_parquet(OUT / "members.parquet")
    have = set(px.ticker)
    members["now"] = [n if n in have else t for n, t in zip(members.now, members.ticker, strict=True)]
    members["has_prices"] = members.now.isin(have) & members.name_ok
    return px, members


def main() -> None:
    signals = pd.read_parquet(OUT / "signals_v2.parquet")
    signals["longer"] = signals.words / signals.old_words - 1
    px, members = open_prices()
    p = panel(signals, members, px)
    assert (pd.to_datetime(p.filed) < p.ranked_on).all(), "a filing was used before it was public"
    p["ret"] = p.ret.round(3)  # what the browser gets
    p = p.sort_values(["month", "cik"], kind="stable").reset_index(drop=True)

    reports = p.drop_duplicates("pair").sort_values("pair").reset_index(drop=True)
    at = pd.Series(reports.index, index=reports.pair)
    names = members.drop_duplicates("cik", keep="last").set_index("cik").company
    names.update(pd.read_parquet(OUT / "firms.parquet").set_index("cik").name)
    firms = sorted(reports.cik.unique())
    where = {c: i for i, c in enumerate(firms)}
    kinds = sorted({industry(c) for c in firms})

    texts = with_dates(load_readable()).sort_values(["cik", "filed"])
    texts["old"] = texts.groupby("cik").text.shift()
    texts["filed"] = pd.to_datetime(texts.filed)
    key = reports[["cik", "filed"]].assign(filed=pd.to_datetime(reports.filed), i=reports.index)
    texts = key.merge(texts, on=["cik", "filed"], validate="one_to_one")
    assert len(texts) == len(reports) and texts.old.notna().all()
    post: dict[str, list] = defaultdict(list)
    with ProcessPoolExecutor(6) as pool:
        for i, up in pool.map(
            added, texts[["i", "old", "text"]].itertuples(index=False, name=None), chunksize=40
        ):
            for term, n in up.items():
                post[term].append((i, n))
    packs: list[dict] = [{} for _ in range(SHARDS)]
    for term, hits in post.items():
        if len(hits) >= MIN_REPORTS:
            hits.sort()
            ids = np.diff([h[0] for h in hits], prepend=0).tolist()
            # Most counts are 1, so only the others are stored, as position and count
            packs[shard(term)][term] = [ids, [x for i, h in enumerate(hits) if h[1] > 1 for x in (i, h[1])]]
    for i, pack in enumerate(packs):
        dump(PUBLIC / "d/words" / f"{i}.json", pack)

    months = sorted(p.month.unique())
    fac = factors().loc[months, ["Mkt-RF", "SMB", "HML", "RMW", "CMA", "Mom"]]
    filed = pd.to_datetime(reports.filed).dt.strftime("%Y-%m-%d")
    dump(PUBLIC / "d/panel.json", {
        "split": SPLIT, "shards": SHARDS, "industries": kinds, "months": [str(m) for m in months],
        "firms": [[names[c], kinds.index(industry(c))] for c in firms],
        "reports": {
            "firm": [where[c] for c in reports.cik], "filed": filed.tolist(),
            "redline": reports.redline.round(6).tolist(), "longer": reports.longer.round(6).tolist(),
            "words": reports.words.tolist(),
        },
        "size": p.groupby("month").size().tolist(),
        "report": at[p.pair].tolist(), "ret": (p.ret * 1000).round().astype(int).tolist(),
        "factors": fac.round(6).to_numpy().tolist(),
    })  # fmt: skip

    # The same ideas run in Python, for web/scripts/check_engine.mts to compare with the browser's engine
    check = {}
    for era, a, b in (("explore", "2007-01", "2014-12"), ("confirm", SPLIT, "2024-12")):
        part = p[(p.month >= a) & (p.month <= b)]
        for s in ("redline", "longer"):
            d, _ = long_short(part, s)
            mean, t, _ = newey_west(d.net)
            alpha, alpha_t, betas = newey_west(d.net, fac)
            check[f"{s}_{era}"] = {
                "net": d.net.tolist(), "year": mean * 12, "t": t, "alpha": alpha * 12, "alpha_t": alpha_t,
                "betas": betas, "luck": permutation(part, s)[0],
            }  # fmt: skip
        up = part.pair.map(at).isin([h[0] for h in post[CHECK_WORDS]])
        g = part.assign(up=up).groupby(["month", "up"]).ret.agg(["mean", "size"]).unstack()
        ok = g["size"].min(axis=1) >= 10
        check[f"words_{era}"] = {"gross": ((g["mean"][False] - g["mean"][True]) * ok).fillna(0).tolist()}
    (RES / "workbench_check.json").write_text(json.dumps(check))
    size = sum(f.stat().st_size for f in (PUBLIC / "d/words").glob("*"))
    print("rows", len(p), "months", len(months), "reports", len(reports), "firms", len(firms))
    print("terms", sum(map(len, packs)), "words MB", size / 1e6)
    for k, v in check.items():
        print(k, {x: round(v[x], 4) for x in ("year", "t", "alpha", "alpha_t", "luck") if x in v})
    print(p.assign(big=p.ret.abs()).nlargest(8, "big")[["month", "now", "ret"]].to_string())


if __name__ == "__main__":
    main()
