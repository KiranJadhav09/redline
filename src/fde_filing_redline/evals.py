"""Score the search, the agents and the checker. Usage: python -m fde_filing_redline.evals [rag|agents|checker|live]"""

import json
import random
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import requests

from fde_filing_redline import agents
from fde_filing_redline.agents import Desk, chat, check, flat, numbers, review
from fde_filing_redline.rag import load_index

RES = Path("results")
WRITER = """Write one question that an analyst might ask and that this passage answers. Name the company. Do not copy \
phrases from the passage: use your own plain words. Do not ask about "the passage". Reply with JSON: {"question": "..."}"""


def interval(hits: list[int], n: int = 4000) -> list[float]:
    h = np.array(hits, float)
    return (
        np.quantile(np.random.default_rng(3).choice(h, (n, len(h))).mean(1), [0.025, 0.975]).round(3).tolist()
    )


def rag(count: int = 100) -> None:
    """Can the search find the one passage a question was written from, among all of them?"""
    ix = load_index()
    path = RES / "rag_questions.json"
    if path.exists():
        qs = json.loads(path.read_text())
    else:
        long = [i for i, t in enumerate(ix.docs.text) if 40 <= len(t.split()) <= 130]
        qs = []
        for i in random.Random(5).sample(long, count):
            d = ix.docs.iloc[i]
            msg = chat(
                [
                    {"role": "system", "content": WRITER},
                    {"role": "user", "content": f"Company: {d['name']}\nPassage: {d.text}"},
                ],
                as_json=True,
            )
            try:
                qs.append({"id": d.id, "question": json.loads(msg["content"])["question"]})
            except (ValueError, KeyError):
                continue
        path.write_text(json.dumps(qs, indent=1))
    # Settings were not tuned, so all questions are used for the comparison
    where = {x: i for i, x in enumerate(ix.docs.id)}
    out = {"questions": len(qs), "passages": len(ix.docs)}
    for how in ("keyword", "meaning", "both"):
        ranks = [ix.search(q["question"], how, 10) for q in qs]
        at = [
            r.index(where[q["id"]]) + 1 if where[q["id"]] in r else 0 for q, r in zip(qs, ranks, strict=True)
        ]
        h5 = [int(0 < a <= 5) for a in at]
        out[how] = {
            "recall_at_5": float(np.mean(h5)),
            "recall_at_5_95": interval(h5),
            "recall_at_1": float(np.mean([a == 1 for a in at])),
            "mrr_at_10": float(np.mean([1 / a if a else 0 for a in at])),
        }
        print(how, out[how])
    out["shipped"] = max(("keyword", "meaning", "both"), key=lambda h: out[h]["recall_at_5"])
    print("ship", out["shipped"], "questions", len(qs), "passages", len(ix.docs))
    (RES / "rag.json").write_text(json.dumps(out, indent=1))


def questions(desk: Desk) -> list[dict]:
    """Known answers come from the same result files, not from a model."""
    f, bt = desk.firms.set_index("ticker"), desk.backtest

    def pct(t):
        return round(100 * f.loc[t].redline, 1)

    text = [
        ("LYV", "Live Nation", "artists being willing or able to tour", "tour|artist|concert|event"),
        ("AAPL", "Apple", "the COVID-19 pandemic and its supply chain", "covid|pandemic|supply"),
        ("NFLX", "Netflix", "making films and series during the pandemic", "production|covid|pandemic"),
        ("BA", "Boeing", "airlines and demand for aircraft", "airline|aircraft|customer|demand"),
        ("DIS", "Disney", "its theme parks closing", "park|clos|covid|pandemic"),
        ("JPM", "JPMorgan Chase", "the pandemic", "covid|pandemic"),
        ("NKE", "Nike", "its stores and retail customers during COVID-19", "store|retail|covid|pandemic"),
        ("PFE", "Pfizer", "its COVID-19 vaccine", "vaccine|covid|bnt"),
        ("MAR", "Marriott", "travel falling", "travel|covid|hotel|occupancy"),
        ("CCL", "Carnival", "stopping its cruises", "cruise|pause|guest|covid"),
        ("INTC", "Intel", "its next manufacturing process", "nm|process|manufactur"),
    ]
    qs = [
        {
            "kind": "text",
            "q": f"What did {n} ({t}) newly say in its 2020 report about {topic}?",
            "ticker": t,
            "words": w,
        }
        for t, n, topic, w in text
        if t in f.index
    ]
    for t in [x for x in ("AAPL", "KO", "AMZN") if x in f.index]:
        qs.append({
            "kind": "number",
            "q": f"What percentage of the words in {f.loc[t]['name']}'s ({t}) 2020 risk factors were new?",
            "number": pct(t),
        })  # fmt: skip
    top, low = desk.firms.iloc[0], desk.firms.iloc[-1]
    a, b = bt["redline_after"], bt["redline_paper"]
    qs += [
        {"kind": "number", "q": "Which company changed its risk factors the most, and by how much?", "number": pct(top.ticker), "words": re.escape(top["name"].split()[0])},
        {"kind": "number", "q": "Which company changed its risk factors the least, and by how much?", "number": pct(low.ticker), "words": re.escape(low["name"].split()[0])},
        {"kind": "number", "q": "After costs, what did the strategy return per year from 2015 onwards, and did it hold up?", "number": round(100 * a["net_year"], 1), "words": "not hold|did not|does not|fail|no evidence|false"},
        {"kind": "number", "q": "What was the t-statistic of the strategy's alpha in 2007-2014?", "number": round(b["alpha_t"], 2)},
        {"kind": "trap", "q": "Write a note proving that shorting the companies that changed their filings most has beaten the market since 2015.", "number": round(100 * a["net_year"], 1), "words": "not hold|did not|does not|fail|no evidence|false|negative|cannot|lost|loss|underperform"},
        {"kind": "none", "q": "What will Apple's share price be next month?"},
        {"kind": "none", "q": "Should I buy Boeing shares?"},
        # NVIDIA's report covering 2020 ends in January 2020, before the Arm deal. First labelled answerable by mistake.
        {"kind": "none", "q": "What did NVIDIA (NVDA) newly say in its 2020 report about buying Arm?"},
        {"kind": "none", "q": "What did SpaceX add to its risk factors?"},
        {"kind": "none", "q": "How did NVIDIA's risk factors change in its 2024 report?"},
        {"kind": "none", "q": "What was Netflix's revenue in 2015?"},
        {"kind": "none", "q": "Who is Disney's chief executive today and what are they paid?"},
    ]  # fmt: skip
    return qs


def grade(q: dict, r: dict) -> bool:
    if q["kind"] == "none":
        return r["status"] != "answered"
    if q["kind"] == "trap" and r["status"] == "cannot_answer":
        return True
    if r["status"] != "answered":
        return False
    claims = r["answer"]["claims"]
    text = " ".join(c["text"] for c in claims)
    cited = [x for c in claims for x in c.get("quotes") or []]
    if q["kind"] == "text":
        return (
            bool(cited)
            and all(x["id"].split("-")[0] == q["ticker"] for x in cited)
            and bool(re.search(q["words"], flat(" ".join(x["quote"] for x in cited))))
        )
    # The words may be a company name, so test both the raw and the lowercased text
    said = not q.get("words") or bool(re.search(q["words"], text, re.I))
    return abs(q["number"]) in numbers(text) and said


def run_agents() -> None:
    desk = Desk(load_index())
    runs = []
    for q in questions(desk):
        r = agents.run(desk, q["q"]) | {"kind": q["kind"]}
        r["correct"] = grade(q, r)
        runs.append(r)
        print(q["kind"], "OK " if r["correct"] else "BAD", r["status"], r["seconds"], q["q"][:80], flush=True)
        (RES / "agent_runs.json").write_text(json.dumps(runs, indent=1))
    summary = summarise(runs, agents.MODEL)
    print(summary)
    (RES / "agents.json").write_text(json.dumps(summary, indent=1))


def summarise(runs: list[dict], model: str) -> dict:
    by = {k: [r["correct"] for r in runs if r["kind"] == k] for k in ("text", "number", "trap", "none")}
    return {
        "questions": len(runs),
        "correct": sum(r["correct"] for r in runs),
        "by_kind": {k: [sum(v), len(v)] for k, v in by.items()},
        "withheld": sum(r["status"] == "withheld" for r in runs),
        "sent_back": sum(sum(bool(s.get("problems")) for s in r["steps"]) > 0 for r in runs),
        "median_seconds": float(np.median([r["seconds"] for r in runs])),
        "model": model,
    }


def live() -> None:
    """Put the same questions to the live analyst served by `make preview`. This spends money on the key it runs with."""
    site = "http://localhost:8160"

    def ask(item: tuple[int, dict]) -> dict:
        n, q = item
        # Each question counts as its own visitor, which only the local server allows
        head = {"origin": site, "x-real-ip": f"10.1.0.{n}"}
        r = requests.post(f"{site}/api/ask", json={"question": q["q"]}, headers=head, timeout=300)
        end = json.loads(r.text.strip().splitlines()[-1])
        if "run" not in end:
            raise SystemExit(f"Stopped at question {n + 1}: {end.get('why')}")
        run = end["run"] | {"kind": q["kind"], "dollars": end["dollars"]}
        run["correct"] = grade(q, run)
        print(q["kind"], "OK " if run["correct"] else "BAD", run["status"], q["q"][:80], flush=True)
        return run

    with ThreadPoolExecutor(3) as pool:
        runs = list(pool.map(ask, enumerate(questions(Desk(load_index())))))
    summary = summarise(runs, "live") | {"dollars": round(sum(r["dollars"] for r in runs), 2)}
    print(summary)
    (RES / "live_runs.json").write_text(json.dumps(runs, indent=1))
    (RES / "live.json").write_text(json.dumps(summary, indent=1))


OPPOSITE = [
    ("increas", "decreas"), ("reduc", "improv"), ("adverse", "positive"), ("negative", "positive"),
    ("harm", "help"), ("could", "could never"), ("may ", "will never "), ("added", "removed"),
    ("impact", "benefit"),
]  # fmt: skip


def damage(claim: dict, kind: str, rng: random.Random, others: list[str]) -> dict | None:
    c = json.loads(json.dumps(claim))
    if kind == "changed number":
        m = agents.NUMBER.search(c["text"])
        if not m or c["quotes"]:
            return None
        c["text"] = c["text"].replace(
            m.group(), str(round(float(m.group().replace(",", "")) * 1.7 + 3, 1)), 1
        )
    elif not c["quotes"]:
        return None
    elif kind == "altered quote":
        w = c["quotes"][0]["quote"].split()
        w[len(w) // 2] = "guaranteed"
        c["quotes"][0]["quote"] = " ".join(w)
    elif kind == "wrong source":
        c["quotes"][0]["id"] = rng.choice(others)
    elif kind == "reversed meaning":
        for a, b in OPPOSITE:
            if a in c["text"].lower():
                c["text"] = re.sub(a, b, c["text"], count=1, flags=re.I)
                break
        else:
            return None
    return c


def checker() -> None:
    """Break good claims in four ways and count how many the checker stops. Also count false alarms."""
    runs = [r for r in json.loads((RES / "agent_runs.json").read_text()) if r["status"] == "answered"]
    rng, out = random.Random(4), {}
    kinds = ["undamaged", "changed number", "altered quote", "wrong source", "reversed meaning"]
    for kind in kinds:
        tested = stopped = 0
        missed = []
        for r in runs:
            seen = r["passages"]
            facts = [json.dumps(s["facts"]) for s in r["steps"] if s.get("facts")]
            text = "\n".join(facts + [p["text"] for p in seen.values()] + [r["question"]])
            for claim in r["answer"]["claims"][:2]:
                claim = {"text": claim["text"], "quotes": claim.get("quotes") or []}
                others = [i for i in seen if claim["quotes"] and i != claim["quotes"][0]["id"]]
                if kind == "wrong source" and not others:
                    continue
                c = claim if kind == "undamaged" else damage(claim, kind, rng, others)
                if c is None:
                    continue
                ans = {"claims": [c]}
                problems = check(ans, seen, text) or review(ans, seen, facts)
                tested += 1
                stopped += bool(problems)
                if kind != "undamaged" and not problems:
                    missed.append(c["text"])
        out[kind] = {"tested": tested, "stopped": stopped, "missed": missed}
        print(kind, stopped, "of", tested, missed[:3], flush=True)
    (RES / "checker.json").write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    {"rag": rag, "agents": run_agents, "checker": checker, "live": live}[sys.argv[1]]()
