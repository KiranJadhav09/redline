"""Match S&P 500 members, as of each date, to SEC companies and daily prices."""

import csv
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher
from pathlib import Path

import pandas as pd
import requests

RAW = Path("data/raw")
OUT = Path("data/built")
# The SEC and Yahoo endpoints used here are public and need no key.
HEADERS = {"User-Agent": "Mozilla/5.0 filing-research-client/1.0"}

# Same company, new ticker. Each one is confirmed below by the SEC name history.
RENAMED = {
    "FB": "META", "ANTM": "ELV", "WLP": "ELV", "ADS": "BFH", "COG": "CTRA", "CDAY": "DAY",
    "FBHS": "FBIN", "FLT": "CPAY", "HCN": "WELL", "HFC": "DINO", "HRS": "LHX", "JEC": "J",
    "KORS": "CPRI", "LUK": "JEF", "MHFI": "SPGI", "MHP": "SPGI", "NLOK": "GEN", "SYMC": "GEN",
    "PCLN": "BKNG", "PKI": "RVTY", "RE": "EG", "TMK": "GL", "UTX": "RTX", "VIAC": "PSKY",
    "WYND": "TNL", "WYN": "TNL", "ABC": "COR", "BLL": "BALL", "COH": "TPR", "CBG": "CBRE",
    "DISCA": "WBD", "DPS": "KDP", "GMCR": "KDP", "ACE": "CB", "ARNC": "HWM", "BHGE": "BKR",
    "PEAK": "DOC", "HCP": "DOC", "CTL": "LUMN", "LTD": "BBWI",
    "LB": "BBWI", "TSO": "ANDV", "ESV": "VAL", "KFT": "MDLZ", "WAG": "WBA", 
    "ZMH": "ZBH", "JOYG": "JOY", "FISV": "FI", "CCE": "CCEP", "SQ": "XYZ",
    "GPS": "GAP", "MMC": "MRSH", "CMCSK": "CMCSA", 
}  # fmt: skip
# Read by hand: the same company, written differently by the SEC and the index file
CONFIRMED = {
    "AOS", "APA", "AVGO", "BK", "CASY", "DHI", "FOX", "FOXA", "GE", "GOOG", "GOOGL", "IBM",
    "PCG", "SCHW", "SMCI", "TROW", "WRB",
}  # fmt: skip
# A reorganisation gave these companies a new SEC number. Older filings sit under the old one.
OLD_NUMBERS = {
    "0001652044": ["0001288776"],  # Alphabet, from Google
    "0001841666": ["0000006769"],  # APA, from Apache
    "0001730168": ["0001649338", "0001441634"],  # Broadcom, from Broadcom Ltd and Avago
    "0001744489": ["0001001039"],  # Disney
    "0001739940": ["0000701221"],  # Cigna
    "0001613103": ["0000064670"],  # Medtronic
    "0001571949": ["0001174746"],  # Intercontinental Exchange
}
JUNK = re.compile(
    r"\b(inc|incorporated|corp|corporation|co|company|companies|plc|ltd|the|group|holdings?|"
    r"class [abc]|de|new|nv|sa|international|intl|trust|lp|llc)\b|[^a-z0-9 ]"
)


def clean(name: str) -> str:
    return " ".join(JUNK.sub(" ", name.lower().replace("&", " and ")).split())


def same_company(a: str, b: str) -> bool:
    a, b = clean(a), clean(b)
    if not a or not b:
        return False
    return a.split()[0] == b.split()[0] or SequenceMatcher(None, a, b).ratio() > 0.72


def get_json(url: str, path: Path) -> dict | None:
    if path.exists():
        return json.loads(path.read_text())
    for attempt in range(4):
        r = requests.get(url, headers=HEADERS, timeout=30)
        if r.status_code == 200:
            path.write_text(r.text)
            time.sleep(0.4)
            return r.json()
        if r.status_code in (403, 404):
            return None
        time.sleep(3 * (attempt + 1))
    return None


def sec_company(cik: str) -> dict | None:
    d = get_json(f"https://data.sec.gov/submissions/CIK{cik}.json", RAW / "sec" / f"{cik}.json")
    if d is None:
        return None
    return {
        "cik": cik,
        "sec_name": d["name"],
        "names": [d["name"], *[f["name"] for f in d.get("formerNames", [])]],
        "industry": d.get("sicDescription", ""),
    }


def prices(ticker: str) -> pd.DataFrame | None:
    url = (
        f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}"
        "?period1=1136073600&period2=1767225600&interval=1d&events=div%2Csplit"
    )
    d = get_json(url, RAW / "prices" / f"{ticker}.json")
    if not d or not d["chart"]["result"]:
        return None
    r = d["chart"]["result"][0]
    if "timestamp" not in r:
        return None
    return pd.DataFrame(
        {
            "ticker": ticker,
            "date": pd.to_datetime(r["timestamp"], unit="s").normalize(),
            "adj": r["indicators"]["adjclose"][0]["adjclose"],
        }
    ).dropna()


def main() -> None:
    for d in (RAW / "sec", RAW / "prices", OUT):
        d.mkdir(parents=True, exist_ok=True)
    to_cik = json.loads((RAW / "ticker_to_cik.json").read_text())
    for r in csv.DictReader(open(RAW / "sp500_now.csv")):
        to_cik[r["Symbol"].replace(".", "-")] = r["CIK"].zfill(10)

    members = pd.read_csv(RAW / "sp500_intervals.csv", parse_dates=["start_date", "end_date"])
    members = members[members.end_date.isna() | (members.end_date >= "2006-01-01")].copy()
    members["now"] = [RENAMED.get(t, t).replace(".", "-") for t in members.ticker]
    members["cik"] = members.now.map(to_cik)

    with ThreadPoolExecutor(4) as pool:
        found = list(pool.map(sec_company, sorted(members.cik.dropna().unique())))
    info = {c["cik"]: c for c in found if c}

    def check(row):
        c = info.get(row.cik)
        if c and row.ticker in CONFIRMED:
            return True
        return bool(c) and any(same_company(row.company, n) for n in c["names"])

    members["name_ok"] = members.apply(check, axis=1)
    members[members.cik.notna() & ~members.name_ok].assign(
        sec=lambda x: x.cik.map(lambda c: info.get(c, {}).get("sec_name"))
    ).to_csv(OUT / "name_mismatches.csv", index=False)

    ok = members[members.name_ok].copy()
    with ThreadPoolExecutor(4) as pool:
        frames = [f for f in pool.map(prices, sorted(ok.now.unique())) if f is not None]
    px = pd.concat(frames)
    px.to_parquet(OUT / "prices.parquet")
    members["has_prices"] = members.now.isin(px.ticker.unique()) & members.name_ok
    members["sec_name"] = members.cik.map(lambda c: info.get(c, {}).get("sec_name"))
    members["industry"] = members.cik.map(lambda c: info.get(c, {}).get("industry"))
    members.to_parquet(OUT / "members.parquet")

    old = [
        {"cik": new, "old_cik": o, "name": (sec_company(o) or {}).get("sec_name")}
        for new, olds in OLD_NUMBERS.items()
        for o in olds
    ]
    pd.DataFrame(old).to_parquet(OUT / "old_numbers.parquet")
    print(pd.DataFrame(old).to_string())
    print("spells", len(members), "matched", members.name_ok.sum(), "priced", members.has_prices.sum())
    for y in range(2007, 2025, 3):
        d = pd.Timestamp(y, 6, 30)
        live = members[(members.start_date <= d) & ~(members.end_date <= d)]
        print(y, "members", len(live), "priced", live.has_prices.sum())


if __name__ == "__main__":
    main()
