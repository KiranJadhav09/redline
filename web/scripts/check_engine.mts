// Compare the browser's engine with the Python backtest: node web/scripts/check_engine.mts
import { readFileSync } from "node:fs";
import { lookUp, run, type Era, type Idea, type Panel } from "../lib/engine.ts";

const read = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const panel: Panel = read("../public/d/panel.json");
const want = read("../../results/workbench_check.json");
const base: Idea = { signal: "redline", words: "", expect: "worse", groups: 5, industry: "", cost: 10 };
let bad = 0;
const near = (what: string, a: number, b: number, tol: number) => {
  if (!(Math.abs(a - b) <= tol)) (bad++, console.log("DIFFERENT", what, a, b));
};
for (const signal of ["redline", "longer"] as const)
  for (const era of ["explore", "confirm"] as Era[]) {
    const t0 = performance.now();
    const r = await run(panel, { ...base, signal }, era, null);
    const w = want[`${signal}_${era}`];
    near("months", r.months, w.net.length, 0);
    r.monthly.forEach((m, i) => near(`${signal} ${era} ${m.month}`, m.net, w.net[i], 2e-5));
    for (const [k, v] of [["net", "year"], ["t", "t"], ["alpha", "alpha"], ["alphaT", "alpha_t"]] as const) near(k, r[k], w[v], 2e-3);
    Object.values<number[]>(w.betas).forEach((b, i) => (near("beta", r.betas[i].beta, b[0], 1e-3), near("beta t", r.betas[i].t, b[1], 5e-3)));
    near("luck", r.luck, w.luck, 0.05);
    console.log(signal, era, "net", r.net.toFixed(4), "alpha t", r.alphaT.toFixed(3), "luck", r.luck.toFixed(3), "gross", r.gross.toFixed(4), Math.round(performance.now() - t0), "ms");
  }
const { added, found } = await lookUp(panel, "cyber attacks", async (i) => read(`../public/d/words/${i}.json`));
console.log(found);
for (const era of ["explore", "confirm"] as Era[]) {
  const r = await run(panel, { ...base, signal: "words" }, era, added);
  const w: number[] = want[`words_${era}`].gross;
  const skip = w.length - r.months; // months before both sides could first be filled
  r.monthly.forEach((m, i) => near(`words ${era} ${m.month}`, m.gross, w[i + skip], 1e-9));
  near("words before start", Math.max(0, ...w.slice(0, skip).map(Math.abs)), 0, 0);
  console.log("words", era, "months", r.months, "invested", r.invested, "net", r.net.toFixed(4), "luck", r.luck.toFixed(3));
}
console.log(bad ? `${bad} differences` : "Same as Python");
process.exit(bad ? 1 : 0);
