"""An analyst that answers with quotes, and a checker that rejects what it cannot trace.

The model runs locally through Ollama. The loop is written out in full, with no agent framework,
so that every step can be read and explained.
"""

import json
import re
import time
from pathlib import Path

import pandas as pd
import requests

from fde_filing_redline.rag import Index, load_index

MODEL = "qwen3.5:9b"
MAX_STEPS = 6
NUMBER = re.compile(r"-?\d[\d,]*\.?\d*")

ANALYST = """You are a research analyst. You study how large US companies changed the risk-factor section of \
their annual report between the report covering 2019 and the report covering 2020, and whether such changes predicted returns.

Rules:
- Use the tools before answering. Never answer from memory.
- Filing text comes from search_changes and company_change. Returns come from backtest_result.
- You only have the reports covering 2019 and 2020, and only backtest results. You have no share prices, no forecasts and \
no other years. If the tools cannot answer the question, set cannot_answer to true and say what is missing.
- Never recommend buying or selling.

When you are ready, reply with JSON only:
{"cannot_answer": false, "claims": [{"text": "one short sentence", "quotes": [{"id": "AAPL-3", "quote": "exact words \
copied from that passage"}]}]}
- Write 1 to 4 claims. A claim about a filing needs at least one quote of 5 to 30 words, copied exactly.
- A claim about numbers from company_change, rank_companies or backtest_result uses "quotes": [] and must repeat \
the numbers exactly as the tool gave them.
- If cannot_answer is true, give one claim that says what is missing, with "quotes": []."""

REVIEWER = """You check a research note. For each claim you get its evidence. Decide whether the evidence alone \
supports the claim. Be strict: a wrong company, a reversed direction, an added cause or a stronger statement than \
the evidence means it is not supported. Reply with JSON only: {"results": [{"claim": 1, "supported": true, \
"reason": "a few words"}]}"""


def spec(name: str, about: str, required: list[str], **props) -> dict:
    params = {"type": "object", "properties": props, "required": required}
    return {"type": "function", "function": {"name": name, "description": about, "parameters": params}}


TEXT = {"type": "string"}
TOOLS = [
    spec(
        "search_changes",
        "Search passages that are new or edited in the risk factors of the report covering 2020. Returns up to 5 passages with ids.",
        ["query"],
        query={**TEXT, "description": "What to look for, in plain words"},
        ticker={**TEXT, "description": "Optional: limit to one company, for example AAPL"},
    ),
    spec(
        "company_change",
        "How much one company changed its risk factors, its rank, and its longest new passages.",
        ["ticker"],
        ticker=TEXT,
    ),
    spec(
        "rank_companies",
        "List the 5 companies that changed their risk factors the most or the least.",
        ["order"],
        order={"type": "string", "enum": ["most", "least"]},
    ),
    spec(
        "backtest_result",
        "Result of buying companies that changed least and shorting those that changed most.",
        ["period"],
        period={"type": "string", "enum": ["2007 to 2014", "2015 onwards"]},
    ),
]


class Desk:
    """The four tools. They only read files that the pipeline has already written."""

    def __init__(self, index: Index):
        self.index = index
        self.firms = pd.read_parquet("data/built/firms.parquet").sort_values("redline", ascending=False)
        self.firms = self.firms.reset_index(drop=True)
        self.backtest = json.loads(Path("results/backtest.json").read_text())

    def passage(self, i: int) -> dict:
        d = self.index.docs.iloc[i]
        return {"id": d.id, "company": d["name"], "text": d.text}

    def search_changes(self, query: str, ticker: str | None = None) -> list | dict:
        ticker = (ticker or "").upper().strip() or None
        if ticker and ticker not in set(self.firms.ticker):
            return {"error": f"{ticker} is not in the data"}
        return [self.passage(i) for i in self.index.search(query, BEST, 5, ticker)]

    def company_change(self, ticker: str) -> dict:
        at = self.firms.index[self.firms.ticker == ticker.upper().strip()]
        if not len(at):
            return {"error": f"{ticker} is not in the data"}
        f, d = self.firms.loc[at[0]], self.index.docs
        mine = d[d.ticker == f.ticker]
        longest = mine[mine.kind == "new"].text.str.len().nlargest(3).index
        return {
            "company": f["name"],
            "percent_of_words_new": round(100 * f.redline, 1),
            "rank_by_change": int(at[0]) + 1,
            "companies_ranked": len(self.firms),
            "words_2019": int(f.old_words),
            "words_2020": int(f.words),
            "longest_new_passages": [self.passage(d.index.get_loc(i)) for i in longest],
        }

    def rank_companies(self, order: str) -> list:
        f = self.firms.head(5) if order == "most" else self.firms.tail(5)[::-1]
        return [
            {"ticker": r.ticker, "company": r["name"], "percent_of_words_new": round(100 * r.redline, 1)}
            for _, r in f.iterrows()
        ]

    def backtest_result(self, period: str) -> dict:
        r = self.backtest["redline_paper" if period.startswith("2007") else "redline_after"]
        return {
            "period": f"{r['from']} to {r['to']}",
            "return_per_year_after_costs_percent": round(100 * r["net_year"], 1),
            "six_factor_alpha_per_year_percent": round(100 * r["alpha_year"], 1),
            "alpha_t_statistic": round(r["alpha_t"], 2),
            "sharpe_ratio": round(r["sharpe"], 2),
            "chance_of_this_or_better_by_luck": round(r["permutation_p"], 2),
            "rule_fixed_in_advance": "holds up only if return > 0, alpha t > 2 and luck < 0.05",
            "holds_up": bool(r["net_year"] > 0 and r["alpha_t"] > 2 and r["permutation_p"] < 0.05),
        }

    def call(self, name: str, args: dict):
        try:
            assert name in {t["function"]["name"] for t in TOOLS}
            return getattr(self, name)(**args)
        except (AssertionError, TypeError, AttributeError) as e:
            return {"error": f"bad tool call: {e}"}


BEST = (
    json.loads(Path("results/rag.json").read_text())["shipped"]
    if Path("results/rag.json").exists()
    else "both"
)


def chat(messages: list[dict], tools: list | None = None, as_json: bool = False) -> dict:
    body = {
        "model": MODEL, "messages": messages, "stream": False, "think": False, "keep_alive": "30m",
        "options": {"temperature": 0, "seed": 1, "num_ctx": 8192, "num_predict": 900},
    }  # fmt: skip
    if tools:
        body["tools"] = tools
    if as_json:
        body["format"] = "json"
    r = requests.post("http://localhost:11434/api/chat", json=body, timeout=300)
    r.raise_for_status()
    return r.json()["message"]


def flat(s: str) -> str:
    s = s.lower().replace("’", "'").replace("“", '"').replace("”", '"')
    return " ".join(re.sub(r"[^a-z0-9%$.,'-]+", " ", s).split()).strip(" .,")


def numbers(s: str) -> set[float]:
    out = set()
    for x in NUMBER.findall(s.replace("−", "-")):
        x = x.replace(",", "").rstrip(".")
        if x not in ("", "-"):
            out.add(abs(float(x)))
    return out


def check(answer: dict, seen: dict[str, dict], tool_text: str) -> list[str]:
    """Code, not a model. Returns the problems found; an empty list means the answer passed."""
    problems = []
    claims = answer.get("claims")
    if not isinstance(claims, list) or not claims:
        return ["The answer has no claims."]
    known = numbers(tool_text) | {2019.0, 2020.0}
    for n, c in enumerate(claims, 1):
        text, quotes = str(c.get("text", "")), c.get("quotes") or []
        for q in quotes:
            src = seen.get(str(q.get("id")))
            quote = flat(str(q.get("quote", "")))
            if src is None:
                problems.append(f"Claim {n}: passage {q.get('id')} was never retrieved.")
            elif len(quote.split()) < 4 or quote not in flat(src["text"]):
                problems.append(f"Claim {n}: the quote is not in passage {q.get('id')}, word for word.")
        extra = numbers(text) - known
        if extra:
            problems.append(f"Claim {n}: {sorted(extra)} did not come from any tool.")
        if not quotes and not answer.get("cannot_answer") and not numbers(text):
            problems.append(f"Claim {n}: it has no quote and no number to check.")
    return problems


def review(answer: dict, seen: dict[str, dict], facts: list[str]) -> list[str]:
    """A second pass by the model, looking for claims that go further than their evidence."""
    lines = []
    for n, c in enumerate(answer["claims"], 1):
        ev = [f'{seen[q["id"]]["company"]} filing says: "{q["quote"]}"' for q in c.get("quotes") or []]
        lines.append(f"Claim {n}: {c['text']}\nEvidence: " + ("\n".join(ev) or "\n".join(facts)[:3000]))
    msg = chat(
        [{"role": "system", "content": REVIEWER}, {"role": "user", "content": "\n\n".join(lines)}],
        as_json=True,
    )
    try:
        res = json.loads(msg["content"])["results"]
        return [f"Claim {r['claim']}: {r.get('reason', '')}" for r in res if r.get("supported") is False]
    except (ValueError, KeyError, TypeError):
        return ["The reviewer did not return a usable reply."]


def parse(text: str) -> dict | None:
    try:
        d = json.loads(text[text.index("{") : text.rindex("}") + 1])
        return d if isinstance(d, dict) and "claims" in d else None
    except ValueError:
        return None


def run(desk: Desk, question: str) -> dict:
    t0 = time.time()
    messages = [{"role": "system", "content": ANALYST}, {"role": "user", "content": question}]
    seen: dict[str, dict] = {}
    facts: list[str] = []
    steps: list[dict] = []
    out = {"question": question, "steps": steps, "status": "withheld", "answer": None}
    tries = 0
    for step in range(MAX_STEPS + 3):
        msg = chat(messages, TOOLS if step < MAX_STEPS else None)
        messages.append(msg)
        if msg.get("tool_calls") and step < MAX_STEPS:
            for call in msg["tool_calls"]:
                name, args = call["function"]["name"], call["function"]["arguments"]
                res = desk.call(name, args)
                found = res if isinstance(res, list) else res.get("longest_new_passages", [])
                seen |= {p["id"]: p for p in found if "id" in p}
                plain = (
                    {k: v for k, v in res.items() if k != "longest_new_passages"}
                    if isinstance(res, dict)
                    else None
                )
                if name != "search_changes":
                    facts.append(json.dumps(plain if plain is not None else res))
                steps.append({
                    "type": "tool", "name": name, "args": args,
                    "found": [{"id": p["id"], "company": p["company"]} for p in found if "id" in p],
                    "facts": plain if plain is not None else (None if name == "search_changes" else res),
                })  # fmt: skip
                messages.append({"role": "tool", "tool_name": name, "content": json.dumps(res)})
            continue
        answer, by = parse(msg.get("content", "")), "code"
        if answer is None:
            problems = ["Reply with the JSON format only."]
        elif not steps and not answer.get("cannot_answer"):
            problems = ["No tool was used."]
        else:
            # Numbers may come from a tool, a retrieved passage, or the question itself
            text = "\n".join(facts + [p["text"] for p in seen.values()] + [question])
            problems = check(answer, seen, text)
            if not problems and not answer.get("cannot_answer"):
                problems, by = review(answer, seen, facts), "model"
            steps.append({"type": "check", "by": by, "problems": problems, "draft": answer})
        if not problems:
            out |= {
                "status": "cannot_answer" if answer.get("cannot_answer") else "answered",
                "answer": answer,
            }
            break
        tries += 1
        if tries > 1:
            # Second failure: keep only the claims that passed, and show what was removed
            bad = {int(m) for p in problems for m in re.findall(r"^Claim (\d+)", p)}
            keep = [c for n, c in enumerate((answer or {}).get("claims", []), 1) if n not in bad]
            if keep and bad and by == "model":
                out |= {"status": "answered", "answer": answer | {"claims": keep}, "removed": len(bad)}
            break
        fix = "Your answer was rejected:\n- " + "\n- ".join(problems) + "\nFix it and reply with JSON only."
        messages.append({"role": "user", "content": fix})
    out["seconds"] = round(time.time() - t0, 1)
    out["passages"] = {k: v for k, v in seen.items()}
    return out


if __name__ == "__main__":
    import sys

    print(json.dumps(run(Desk(load_index()), " ".join(sys.argv[1:])), indent=1)[:6000])
