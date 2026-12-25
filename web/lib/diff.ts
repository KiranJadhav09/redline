export type Part = { kind: "same" | "gone" | "added"; text: string };

/** Word-by-word difference between two sentences (longest common subsequence). */
export function diffWords(before: string, after: string): Part[] {
  const a = before.split(/\s+/).filter(Boolean);
  const b = after.split(/\s+/).filter(Boolean);
  const len = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const out: Part[] = [];
  const push = (kind: Part["kind"], w: string) => {
    const last = out[out.length - 1];
    if (last?.kind === kind) last.text += " " + w;
    else out.push({ kind, text: w });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push("same", a[i]);
      i++;
      j++;
    } else if (i < a.length && (j === b.length || len[i + 1][j] >= len[i][j + 1])) push("gone", a[i++]);
    else push("added", b[j++]);
  }
  return out;
}
