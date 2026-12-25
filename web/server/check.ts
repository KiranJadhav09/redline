/** Code, not a model: the same rules as check() in src/fde_filing_redline/agents.py, plus two the live analyst needs. */
import type { Passage } from "./desk";

export type Claim = { text: string; quotes: { id: string; quote: string }[] };
export type Draft = { cannot_answer: boolean; title: string; claims: Claim[]; to_check: string[] };
export type Problem = { claim: number | null; text: string };

export const flat = (s: string) =>
  s
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^a-z0-9%$.,'-]+/g, " ")
    .trim()
    .replace(/^[ .,]+|[ .,]+$/g, "");

export function numbers(s: string): Set<number> {
  const out = new Set<number>();
  for (const [m] of s.replace(/−/g, "-").matchAll(/-?\d[\d,]*\.?\d*/g)) {
    const n = Number(m.replace(/,/g, "").replace(/\.$/, ""));
    if (Number.isFinite(n)) out.add(Math.abs(n));
  }
  return out;
}

const ADVICE = /\b(you|investors|one|we) (should|ought to|could safely) (buy|sell|short|hold|avoid)\b|\brecommend(s|ed)? (buying|selling|shorting|holding|avoiding)\b/i;

/** `evidence` is what the tools returned. The question does not count: a number the visitor typed is not a fact. */
export function check(d: Draft, seen: Map<string, Passage>, evidence: string, question: string): Problem[] {
  const problems: Problem[] = [];
  const add = (claim: number | null, text: string) => problems.push({ claim, text });
  if (!d.claims.length) add(null, "The answer has no claims.");
  if (d.claims.length > 8) add(null, "The answer has more than 8 claims.");
  // Saying what is missing may repeat the visitor's own numbers
  const known = numbers(d.cannot_answer ? `${evidence}\n${question}` : evidence);
  known.add(2019).add(2020);
  const loose = (s: string) => [...numbers(s)].filter((n) => !known.has(n));
  d.claims.forEach((c, i) => {
    for (const q of c.quotes) {
      const src = seen.get(q.id);
      const quote = flat(q.quote);
      const words = quote.split(" ").length;
      if (!src) add(i, `passage ${q.id} was never retrieved.`);
      else if (words < 4 || !` ${flat(src.text)} `.includes(quote)) add(i, `the quote is not in passage ${q.id}, word for word.`);
      else if (words > 45) add(i, `the quote from ${q.id} is too long. Use 5 to 30 words.`);
    }
    const extra = loose(c.text);
    if (extra.length) add(i, `${extra.join(", ")} did not come from any tool.`);
    if (!c.quotes.length && !d.cannot_answer && !numbers(c.text).size) add(i, "it has no quote and no number to check.");
    if (ADVICE.test(c.text)) add(i, "it reads as investment advice.");
  });
  for (const [name, s] of [["title", d.title], ...d.to_check.map((x) => ["list of things to check", x])]) {
    const extra = loose(s);
    if (extra.length) add(null, `The ${name} uses ${extra.join(", ")}, which did not come from any tool.`);
    if (ADVICE.test(s)) add(null, `The ${name} reads as investment advice.`);
  }
  return problems;
}

export const say = (p: Problem) => (p.claim === null ? p.text : `Claim ${p.claim + 1}: ${p.text}`);
