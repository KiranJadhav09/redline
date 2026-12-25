import type { Run } from "./site";

/** The finished note as a text file, with every quote's passage id so a reader can trace it. */
export function noteText(r: Run, day: string): string {
  const out = [`# ${r.answer?.title || r.question}`, "", `Question: ${r.question}`, `Drafted by an AI analyst on ${day}. A person has not reviewed it.`, ""];
  for (const c of r.answer?.claims ?? []) {
    out.push(c.text, "");
    for (const q of c.quotes ?? []) out.push(`> "${q.quote}"`, `> ${r.passages[q.id]}, report covering 2020, passage ${q.id}`, "");
  }
  if (r.answer?.to_check?.length) out.push("## Check by hand", "", ...r.answer.to_check.map((x) => `- [ ] ${x}`), "");
  out.push("Quotes and numbers were matched to their sources by code. This is research, not investment advice.", "");
  return out.join("\n");
}
