/** The same rule as tokens() in src/fde_filing_redline/rag.py. */
const STOP = new Set(
  ("a an and any are as at be been but by can could do does for from had has have how if in into is it its " +
    "may might more no not of on or our other said such than that the their them these they this to us was we " +
    "were what when where which who will with would you your about did new say company companies").split(" "),
);

export function tokens(text: string): string[] {
  const out: string[] = [];
  for (const m of text.toLowerCase().replaceAll("’", "'").matchAll(/[a-z0-9][a-z0-9'-]*/g)) {
    const t = m[0].replace(/'s$/, "").replace(/^['-]+|['-]+$/g, "");
    if (STOP.has(t) || t.length < 2) continue;
    out.push(t.length > 3 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t);
  }
  return out;
}
