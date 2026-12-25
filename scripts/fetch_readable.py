"""Stream EDGAR-CORPUS (Apache 2.0) and keep only the risk factors of our companies."""

import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import pandas as pd
import requests

URL = "https://huggingface.co/datasets/eloukas/edgar-corpus/resolve/main/{}/{}.jsonl"
OUT = Path("data/raw/readable")
MEMBERS = pd.read_parquet("data/built/members.parquet")
IDS = {str(int(c)) for c in MEMBERS[MEMBERS.has_prices].cik.unique()}
IDS |= {str(int(c)) for c in pd.read_parquet("data/built/old_numbers.parquet").old_cik}


def fetch(job: tuple[int, str]) -> str:
    year, split = job
    path = OUT / f"{year}_{split}.jsonl"
    if path.exists():
        return f"{path.name} already here"
    for _ in range(4):
        try:
            return stream(year, split, path)
        except (requests.RequestException, AssertionError, OSError) as e:
            print(f"retry {path.name}: {type(e).__name__}", flush=True)
    raise RuntimeError(f"{path.name} failed four times")


def stream(year: int, split: str, path: Path) -> str:
    kept = 0
    with requests.get(URL.format(year, split), stream=True, timeout=60) as r, open(f"{path}.tmp", "w") as f:
        r.raise_for_status()
        size, seen = int(r.headers["content-length"]), 0
        rest = b""
        for chunk in r.iter_content(1 << 22):
            seen += len(chunk)
            *lines, rest = (rest + chunk).split(b"\n")
            for line in lines:
                # The company number is near the start, so most lines need no parsing
                head = line[:200].decode("utf8", "ignore")
                if '"cik"' in head and head.split('"cik"')[1].split('"')[1] not in IDS:
                    continue
                if line.strip():
                    d = json.loads(line)
                    if d["cik"] in IDS:
                        keep = {k: d.get(k) for k in ("filename", "cik", "year", "section_1A")}
                        f.write(json.dumps(keep) + "\n")
                        kept += 1
        assert not rest.strip() and seen == size, f"{path.name}: incomplete download"
    Path(f"{path}.tmp").rename(path)
    return f"{path.name} kept {kept}"


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    jobs = [(y, s) for y in range(2020, 2004, -1) for s in ("train", "validate", "test")]
    with ProcessPoolExecutor(6) as pool:
        for msg in pool.map(fetch, jobs):
            print(msg, flush=True)
    sys.exit(0)
