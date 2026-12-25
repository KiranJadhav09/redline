import type { Era, Idea, Result } from "./engine";
import { month, num, pct, signed } from "./site";

export type Outcome = { net: number; alphaT: number; luck: number };
export type Tried = { idea: Idea } & Partial<Record<Era, Outcome>>;

export const START: Idea = { signal: "redline", words: "", expect: "worse", groups: 5, industry: "", cost: 10 };
export const YEARS: Record<Era, string> = { explore: "2007 to 2014", confirm: "2015 to 2022" };
const PART = { 2: "half", 3: "third", 5: "fifth" };
const STORE = "redline-ideas";

/** Settings that do not affect the test are blanked, so the same idea is never counted twice. */
export function tidy(i: Idea): Idea {
  return i.signal === "words"
    ? { ...i, groups: 5, words: i.words.split(/[,;\n]/).map((w) => w.trim().toLowerCase()).filter(Boolean).join(", ") }
    : { ...i, words: "" };
}

export const same = (a: Idea, b: Idea) => toLink(a) === toLink(b);

export function describe(i: Idea): string {
  const where = i.industry ? ` in ${i.industry.toLowerCase()}` : "";
  const [most, least] =
    i.signal === "words"
      ? [`the companies${where} that added “${i.words}”`, "those that did not"]
      : i.signal === "redline"
        ? [`the ${PART[i.groups]} of companies${where} that rewrote the most`, `the ${PART[i.groups]} that rewrote the least`]
        : [`the ${PART[i.groups]} of companies${where} whose reports grew the most`, `the ${PART[i.groups]} whose reports grew the least`];
  return i.expect === "worse" ? `Short ${most}, and buy ${least}.` : `Buy ${most}, and short ${least}.`;
}

/** The more ideas you try, the smaller the chance of luck has to be (a Bonferroni correction). */
export const bar = (tries: number) => 0.05 / Math.max(1, tries);
export const passes = (r: Outcome, tries: number) => r.net > 0 && r.alphaT > 2 && r.luck < bar(tries);

export function toLink(i: Idea): string {
  return new URLSearchParams({ signal: i.signal, words: i.words, expect: i.expect, groups: String(i.groups), industry: i.industry, cost: String(i.cost) }).toString();
}

export function fromLink(text: string): Idea | null {
  const q = new URLSearchParams(text);
  const signal = q.get("signal");
  if (signal !== "redline" && signal !== "longer" && signal !== "words") return null;
  const groups = Number(q.get("groups"));
  const cost = Number(q.get("cost"));
  return {
    signal, words: (q.get("words") ?? "").slice(0, 300), expect: q.get("expect") === "better" ? "better" : "worse",
    groups: groups === 2 || groups === 3 ? groups : 5, industry: q.get("industry") ?? "", cost: COSTS.includes(cost) ? cost : 10,
  };
}
export const COSTS = [0, 5, 10, 25, 50];

export function loadIdeas(): Tried[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export function saveIdeas(v: Tried[]) {
  try {
    localStorage.setItem(STORE, JSON.stringify(v));
  } catch {
    // Private windows can refuse storage. The list then lasts until the page closes
  }
}

export function csv(r: Result): string {
  return ["month,return_before_costs,return_after_costs", ...r.monthly.map((m) => `${m.month},${m.gross.toFixed(6)},${m.net.toFixed(6)}`)].join("\n");
}

export function note(i: Idea, r: Result, tries: number): string {
  const ok = passes(r, tries);
  return `# Research note

**Idea.** ${describe(i)}

**Answer.** ${ok ? "Passed" : "Did not pass"} on ${month(r.from)} to ${month(r.to)}${r.era === "explore" ? ", the years for trying ideas out" : ", the years kept aside for checking"}.

| Check | Result | Needed |
|---|---|---|
| Return a year, after costs | ${signed(r.net)} | above 0% |
| Alpha t-statistic | ${num(r.alphaT)} | above 2 |
| Chance of doing this well by luck | ${pct(r.luck)} | below ${pct(bar(tries))} (${tries} ${tries === 1 ? "idea" : "ideas"} tried) |

## Detail
- Alpha a year: ${signed(r.alpha)}. The test would reliably notice about ${pct(r.detectable)} or more.
- Return a year before costs: ${signed(r.gross)}. Cost: ${i.cost} basis points on each unit traded.
- Sharpe ratio: ${num(r.sharpe)}. Worst fall: ${pct(r.worst)}. Traded each month: ${pct(r.turnover, 0)} of the capital, both sides together.
- Months: ${r.months}, with positions in ${r.invested}. Companies on each side: about ${Math.round(r.restSize)} and ${Math.round(r.topSize)}.

| Factor | Exposure | t |
|---|---|---|
${r.betas.map((b) => `| ${b.name} | ${num(b.beta)} | ${num(b.t)} |`).join("\n")}

## Method
Each month, companies are ranked by their latest risk report, using only reports already public. Both sides are equally weighted and reset monthly. Alpha is measured against five Fama-French factors plus momentum, with Newey-West errors (6 lags). Luck is measured by shuffling reports between companies that filed in the same year, 1,000 times.

## Limits
Large US companies only. Many that failed or were bought are missing. Borrowing fees are not included. This is research, not investment advice.
`;
}
