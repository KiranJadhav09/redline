"""Write the website's data. The page contains no typed-in results: every figure comes from here."""

import json
import shutil
from pathlib import Path

import numpy as np
import pandas as pd

from fde_filing_redline.backtest import MIN_FIRMS

RES, BUILT, WEB = Path("results"), Path("data/built"), Path("web")
PUBLIC, DATA = WEB / "public", WEB / "data"
PACKS = 12  # company files are grouped, and the page finds the group from the rank
HERO = "DIS"
HERO_WORDS = "closing of theaters"


def read(name: str) -> dict:
    return json.loads((RES / name).read_text())


def dump(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")))


def curve(path: Path) -> list[dict]:
    d = pd.read_csv(path, index_col=0)
    return [{"month": m, "value": round(float(v), 4)} for m, v in (1 + d.redline).cumprod().items()]


def slim(r: dict) -> dict:
    keep = {k: v for k, v in r.items() if k not in ("permutation", "betas")}
    draws = np.array(r["permutation"])
    counts, edges = np.histogram(draws[1:], bins=30)
    return keep | {
        "actual_gross": float(draws[0]),
        "histogram": [
            {"from": float(a), "to": float(b), "n": int(n)}
            for a, b, n in zip(edges[:-1], edges[1:], counts, strict=True)
        ],
    }


def main() -> None:
    docs = pd.read_parquet(BUILT / "passages.parquet")
    firms = pd.read_parquet(BUILT / "firms.parquet").sort_values("redline", ascending=False)
    firms = firms.reset_index(drop=True)

    shutil.rmtree(PUBLIC / "d", ignore_errors=True)
    listing = []
    packs: list[dict] = [{} for _ in range(PACKS)]
    for i, f in firms.iterrows():
        mine = docs[docs.ticker == f.ticker]
        listing.append({"t": f.ticker, "name": f["name"], "share": round(float(f.redline), 4), "rank": i + 1})
        packs[i % PACKS][f.ticker] = {
            "words": [int(f.old_words), int(f.words)], "removed": int(f.removed),
            "passages": [{"id": p.id, "kind": p.kind, "text": p.text, "before": p.before} for p in mine.itertuples()],
        }  # fmt: skip
    for i, pack in enumerate(packs):
        dump(PUBLIC / "d/firm" / f"{i}.json", pack)
    where = {t: i for i, t in enumerate(firms.ticker)}
    dump(PUBLIC / "d/search.json", {
        "firms": [[f["t"], f["name"]] for f in listing],
        "ids": docs.id.tolist(), "firm": [where[t] for t in docs.ticker], "text": docs.text.tolist(),
    })  # fmt: skip
    v = np.load(BUILT / "vectors.npy")
    scale = 127 / np.abs(v).max()
    (PUBLIC / "d/vectors.bin").write_bytes(np.round(v * scale).astype(np.int8).tobytes())

    final, first = read("backtest.json"), read("first_run/backtest.json")
    signals = {k: slim(final[k]) for k in final if isinstance(final[k], dict)}
    runs = []
    for r in read("agent_runs.json"):
        used = {
            q["id"]
            for s in r["steps"]
            if s["type"] == "check"
            for c in s["draft"]["claims"]
            for q in c.get("quotes") or []
        }
        runs.append(r | {"passages": {k: p["company"] for k, p in r["passages"].items() if k in used}})
    hero = next(p for p in docs[docs.ticker == HERO].itertuples() if HERO_WORDS in p.text)
    dump(DATA / "site.json", {
        "hero": {"company": firms.set_index("ticker").loc[HERO, "name"], "before": hero.before, "text": hero.text},
        "firms": listing,
        "counts": {
            "companies": len(firms), "passages": len(docs), "words": int(firms.words.sum()),
            "median_share": float(firms.redline.median()), "history_pairs": len(pd.read_parquet(BUILT / "signals_v2.parquet")),
        },
        "backtest": {"holds_up": final["holds_up"], "signals": signals, "curve": curve(RES / "monthly_returns.csv"),
                     "coverage": final["coverage"], "min_firms": MIN_FIRMS},
        "first_run": {"after": slim(first["redline_after"]), "holds_up": first["holds_up"], "agreement": read("source_agreement.json")},
        "rag": read("rag.json"), "agents": read("agents.json"),
        "checker": {k: {"tested": v["tested"], "stopped": v["stopped"]} for k, v in read("checker.json").items()},
        "runs": runs,
    })  # fmt: skip
    size = sum(f.stat().st_size for f in PUBLIC.rglob("*") if f.is_file())
    print("site.json", (DATA / "site.json").stat().st_size, "public MB", round(size / 1e6, 1))


if __name__ == "__main__":
    main()
