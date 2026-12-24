"""Compare each annual report's risk factors with the year before, sentence by sentence."""

import re
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import duckdb
import pandas as pd

OUT = Path("data/built")
SAME, CLOSE = 0.8, 0.4  # word-set overlap: at or above SAME is unchanged, above CLOSE is edited
RUN = 8
WORD = re.compile(r"[a-z][a-z'&-]*")
SPLIT = re.compile(r"(?<=[.!?;])[\"”’)]*\s+(?=[\"“(A-Z•])")


def sentences(text: str) -> list[str]:
    text = re.sub(r"\s+", " ", text)
    parts = [s.strip() for s in SPLIT.split(text)]
    out: list[str] = []
    for p in parts:
        # Join fragments such as "U.S." or "No." to the sentence before
        if out and (len(p) < 15 or re.search(r"\b(U\.S|No|Inc|Corp|Co|Ltd|vs|e\.g|i\.e)\.$", out[-1])):
            out[-1] += " " + p
        elif p:
            out.append(p)
    return out


def words(s: str) -> list[str]:
    return WORD.findall(s.lower())


def jaccard(a: set, b: set) -> float:
    return len(a & b) / len(a | b) if a or b else 1.0


def compare(old: str, new: str) -> dict:
    """Label every new sentence: same, edited or new. Position does not matter, only content."""
    o, n = sentences(old), sentences(new)
    o_sets, n_sets = [set(words(s)) for s in o], [set(words(s)) for s in n]
    index: dict[str, list[int]] = defaultdict(list)
    for i, ws in enumerate(o_sets):
        for w in ws:
            index[w].append(i)

    labels, used = [], set()
    changed = total = 0
    for s, ws in zip(n, n_sets, strict=True):
        size = len(words(s))
        if not size:
            continue
        total += size
        # The rarest words are enough to find any close match cheaply
        shared: Counter = Counter()
        for w in ws:
            if len(index[w]) <= max(60, len(o) // 4):
                shared.update(index[w])
        best, score = -1, 0.0
        for i, _ in shared.most_common(8):
            j = jaccard(ws, o_sets[i])
            if j > score:
                best, score = i, j
        kind = "same" if score >= SAME else "edited" if score >= CLOSE else "new"
        if score >= CLOSE:
            used.add(best)
        if kind != "same":
            changed += size
        labels.append((kind, s, o[best] if kind == "edited" else None))
    removed = [s for i, s in enumerate(o) if i not in used and len(o_sets[i]) >= 6]

    return {"share": changed / total if total else 0.0, "labels": labels, "removed": removed}


def change_scores(old: str, new: str) -> dict:
    """The three backtest signals. They use words only, because the long history has no punctuation."""
    o, n = words(old), words(new)
    # A word is unchanged if it sits in any run of 8 words that also appeared last year
    runs = {tuple(o[i : i + RUN]) for i in range(len(o) - RUN + 1)}
    kept = bytearray(len(n))
    for i in range(len(n) - RUN + 1):
        if tuple(n[i : i + RUN]) in runs:
            kept[i : i + RUN] = b"\x01" * RUN
    ow, nw = Counter(o), Counter(n)
    dot = sum(c * nw[w] for w, c in ow.items())
    norm = (sum(c * c for c in ow.values()) * sum(c * c for c in nw.values())) ** 0.5
    return {
        "redline": 1 - sum(kept) / len(n) if n else 1.0,
        "cosine": 1 - dot / norm if norm else 1.0,
        "jaccard": 1 - jaccard(set(ow), set(nw)),
        "words": len(n),
        "old_words": len(o),
    }


def score(row: tuple) -> dict:
    cik, date, prev, old, new = row
    return {"cik": cik, "filed": date, "prev_filed": prev} | change_scores(old, new)


def pairs() -> pd.DataFrame:
    """Consecutive annual reports for companies that were ever index members with prices."""
    db = duckdb.connect()
    db.execute("set memory_limit='5GB'; set threads=4")
    return db.sql(f"""
        with ids as (select distinct cik from '{OUT}/members.parquet' where has_prices),
        ids2 as (select cik, cik raw from ids union all
                 select o.cik, o.old_cik from '{OUT}/old_numbers.parquet' o join ids using (cik)),
        f as (
          select ids2.cik, strptime(FILE_DATE, '%Y%m%d')::date filed, RISK_FACTOR txt
          from 'data/raw/filings.parquet' join ids2 on lpad(CSI, 10, '0') = ids2.raw
          where FORM_TYPE in ('10k', '10k405')
            and FILE_DATE >= '20050101' and length(RISK_FACTOR) >= 2000
          qualify row_number() over (
            partition by ids2.cik, substr(FILE_DATE, 1, 4) order by FILE_DATE, length(RISK_FACTOR) desc) = 1),
        p as (select *, lag(filed) over w prev, lag(txt) over w old from f
              window w as (partition by cik order by filed))
        select cik, filed, prev, old, txt from p
        where prev is not null and filed - prev between 250 and 500 and filed >= '2006-01-01'
        order by cik, filed""").df()


def main() -> None:
    df = pairs()
    df.to_parquet(OUT / "pairs.parquet")
    with ProcessPoolExecutor(8) as pool:
        rows = list(pool.map(score, df.itertuples(index=False, name=None), chunksize=20))
    res = pd.DataFrame(rows)
    # Outside these limits the extraction has failed, not the company changed its mind
    size_ok = res.words.between(500, 50_000) & res.old_words.between(500, 50_000)
    ratio_ok = (res.words / res.old_words.clip(lower=1)).between(1 / 3, 3)
    print("dropped for size", (~size_ok).sum(), "for length jump", (size_ok & ~ratio_ok).sum())
    res = res[size_ok & ratio_ok].reset_index(drop=True)
    res.to_parquet(OUT / "signals.parquet")
    print(len(res), "filing pairs,", res.cik.nunique(), "companies")
    print(res[["redline", "cosine", "jaccard", "words"]].describe().round(3))
    print(res[["redline", "cosine", "jaccard"]].corr("spearman").round(2))


if __name__ == "__main__":
    main()
