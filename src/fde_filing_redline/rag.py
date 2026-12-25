"""Turn changed passages into a searchable index: keywords (BM25), meaning (MiniLM), or both."""

import json
import re
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import onnxruntime as ort
import pandas as pd
from tokenizers import Tokenizer

from fde_filing_redline.redline import change_scores, compare, words

OUT, MODEL = Path("data/built"), Path("data/models/minilm")
MAX_WORDS = 110
K1, B = 1.2, 0.75
TOKEN = re.compile(r"[a-z0-9][a-z0-9'-]*")
STOP = set(
    "a an and any are as at be been but by can could do does for from had has have how if in into is it its "
    "may might more no not of on or our other said such than that the their them these they this to us was we "
    "were what when where which who will with would you your about did new say company companies".split()
)


def tokens(text: str) -> list[str]:
    """Lowercase words without common ones, with a plain plural trimmed. The website copies this rule."""
    out = []
    for t in TOKEN.findall(text.lower().replace("’", "'")):
        t = t.removesuffix("'s").strip("'-")
        if t in STOP or len(t) < 2:
            continue
        out.append(t[:-1] if len(t) > 3 and t.endswith("s") and not t.endswith("ss") else t)
    return out


def load_readable() -> pd.DataFrame:
    rows = [json.loads(x) for f in Path("data/raw/readable").glob("*.jsonl") for x in open(f)]
    d = pd.DataFrame(rows).rename(columns={"section_1A": "text"})
    old = pd.read_parquet(OUT / "old_numbers.parquet")
    current = dict(zip(old.old_cik, old.cik, strict=True))
    d["cik"] = d.cik.str.zfill(10).map(lambda c: current.get(c, c))
    d["text"] = d.text.fillna("")
    d = d[d.text.str.len() >= 2000].sort_values("text", key=lambda s: s.str.len())
    return d.drop_duplicates(["cik", "year"], keep="last")


def passages(row: tuple) -> dict:
    """Group neighbouring changed sentences into passages of up to about 110 words."""
    cik, old, new = row
    r = compare(old, new)
    out, cur = [], []

    def flush():
        text = " ".join(s for _, s, _ in cur)
        if len(words(text)) >= 12:
            before = " ".join(b for _, _, b in cur if b)
            kinds = {k for k, _, _ in cur}
            out.append({"kind": "edited" if kinds == {"edited"} else "new", "text": text, "before": before})
        cur.clear()

    for kind, s, before in r["labels"]:
        if kind == "same":
            flush()
            continue
        if cur and sum(len(words(x)) for _, x, _ in cur) + len(words(s)) > MAX_WORDS:
            flush()
        cur.append((kind, s, before))
    flush()
    s = change_scores(old, new)
    return {"cik": cik, "passages": out, "removed": len(r["removed"]), "share": r["share"], **s}


class Embedder:
    def __init__(self):
        self.tok = Tokenizer.from_file(str(MODEL / "tokenizer.json"))
        self.tok.enable_truncation(256)
        self.tok.enable_padding()
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 6
        self.net = ort.InferenceSession(str(MODEL / "onnx/model_quantized.onnx"), opts)

    def __call__(self, texts: list[str], batch: int = 32) -> np.ndarray:
        order = np.argsort([len(t) for t in texts])
        out = np.zeros((len(texts), 384), np.float32)
        for i in range(0, len(texts), batch):
            at = order[i : i + batch]
            enc = self.tok.encode_batch([texts[j] for j in at])
            ids = np.array([e.ids for e in enc], np.int64)
            mask = np.array([e.attention_mask for e in enc], np.int64)
            h = self.net.run(
                None, {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)}
            )[0]
            v = (h * mask[..., None]).sum(1) / mask.sum(1, keepdims=True)
            out[at] = v / np.linalg.norm(v, axis=1, keepdims=True)
        return out


class Index:
    def __init__(self, docs: pd.DataFrame, vectors: np.ndarray, embed: Embedder):
        self.docs, self.vectors, self.embed = docs, vectors, embed
        self.post: dict[str, list[tuple[int, int]]] = defaultdict(list)
        self.length = np.zeros(len(docs))
        # The company name is part of the text, so "Apple tariffs" can match on both words
        for i, (name, text) in enumerate(zip(docs.name, docs.text, strict=True)):
            t = tokens(f"{name} {text}")
            self.length[i] = len(t)
            for w, c in Counter(t).items():
                self.post[w].append((i, c))
        self.mean = self.length.mean()

    def bm25(self, query: str) -> np.ndarray:
        s, n = np.zeros(len(self.docs)), len(self.docs)
        for w in set(tokens(query)):
            hits = self.post.get(w, [])
            idf = np.log(1 + (n - len(hits) + 0.5) / (len(hits) + 0.5))
            for i, c in hits:
                s[i] += idf * c * (K1 + 1) / (c + K1 * (1 - B + B * self.length[i] / self.mean))
        return s

    def dense(self, query: str) -> np.ndarray:
        return self.vectors @ self.embed([query])[0]

    def search(self, query: str, how: str = "both", k: int = 5, only: str | None = None) -> list[int]:
        parts = {"keyword": [self.bm25], "meaning": [self.dense], "both": [self.bm25, self.dense]}[how]
        mask = np.ones(len(self.docs), bool) if only is None else (self.docs.ticker == only).to_numpy()
        fused = np.zeros(len(self.docs))
        for f in parts:
            s = np.where(mask, f(query), -np.inf)
            top = np.argsort(-s)[:50]
            fused[top] += 1 / (60 + np.arange(len(top))) * np.isfinite(s[top])
        order = np.argsort(-fused)[:k]
        return [int(i) for i in order if fused[i] > 0]


def load_index() -> Index:
    return Index(pd.read_parquet(OUT / "passages.parquet"), np.load(OUT / "vectors.npy"), Embedder())


def build() -> None:
    d = load_readable()
    pair = d[d.year == "2020"].merge(d[d.year == "2019"], on="cik", suffixes=("", "_old"))
    m = pd.read_parquet(OUT / "members.parquet")
    day = pd.Timestamp("2020-12-31")
    m = m[m.has_prices & (m.start_date <= day) & ~(m.end_date <= day)].drop_duplicates("cik")
    # Today's plain name where the company is still in the index, otherwise the name from the index history
    today = pd.read_csv("data/raw/sp500_now.csv").set_index("Symbol").Security
    today.index = today.index.str.replace(".", "-")
    m["company"] = m.now.map(today).fillna(m.company).str.replace(r" \((Class \w|The)\)", "", regex=True)
    pair = pair.merge(m[["cik", "now", "company", "industry"]], on="cik")
    with ProcessPoolExecutor(8) as pool:
        res = list(pool.map(passages, zip(pair.cik, pair.text_old, pair.text, strict=True), chunksize=4))
    info = pair.set_index("cik")
    firms = pd.DataFrame([{k: v for k, v in r.items() if k != "passages"} for r in res])
    firms["ticker"], firms["name"] = firms.cik.map(info.now), firms.cik.map(info.company)
    firms["industry"] = firms.cik.map(info.industry)
    ok = firms.words.between(500, 50_000) & firms.old_words.between(500, 50_000)
    ok &= (firms.words / firms.old_words).between(1 / 3, 3)
    print("companies", len(firms), "kept", ok.sum())
    good = set(firms[ok].cik)
    firms[ok].to_parquet(OUT / "firms.parquet")
    docs = pd.DataFrame(
        [{"cik": r["cik"], "n": i, **p} for r in res if r["cik"] in good for i, p in enumerate(r["passages"])]
    )
    docs["ticker"], docs["name"] = docs.cik.map(info.now), docs.cik.map(info.company)
    docs["id"] = docs.ticker + "-" + docs.n.astype(str)
    docs.to_parquet(OUT / "passages.parquet")
    print("passages", len(docs), docs.kind.value_counts().to_dict(), "characters", docs.text.str.len().sum())
    np.save(OUT / "vectors.npy", Embedder()((docs.name + ". " + docs.text).tolist()))

    # The same signal from two separate extractions of the same filings
    s = pd.read_parquet(OUT / "signals.parquet")
    # The readable set labels a report by the year it covers, so "2020" was mostly filed in early 2021
    s = s[pd.to_datetime(s.filed).between("2020-07-01", "2021-06-30")].merge(
        firms[ok], on="cik", suffixes=("_long", "")
    )
    agree = {k: round(s[f"{k}_long"].corr(s[k], "spearman"), 3) for k in ("redline", "cosine", "jaccard")}
    print("two sources agree (rank correlation)", len(s), agree)
    Path("results").mkdir(exist_ok=True)
    Path("results/source_agreement.json").write_text(json.dumps({"companies": len(s), **agree}))


if __name__ == "__main__":
    build()
    sys.exit(0)
