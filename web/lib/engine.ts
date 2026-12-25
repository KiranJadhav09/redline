/** The portfolio test from src/fde_filing_redline/backtest.py, for ideas a visitor makes up.
 *  web/scripts/check_engine.mts compares the two. */

import { tokens } from "./tokens.ts";

export type Panel = {
  split: string; shards: number; industries: string[]; months: string[]; firms: [string, number][];
  reports: { firm: number[]; filed: string[]; redline: number[]; longer: number[]; words: number[] };
  size: number[]; report: number[]; ret: number[]; factors: number[][];
};
export type Era = "explore" | "confirm";
export type Idea = {
  signal: "redline" | "longer" | "words";
  words: string; // comma separated, used when signal is "words"
  expect: "worse" | "better"; // what the companies that changed most should do
  groups: 2 | 3 | 5; // not used when signal is "words"
  industry: string; // "" means all
  cost: number; // basis points per unit of turnover
};
export type Result = {
  era: Era; from: string; to: string; months: number; invested: number; topSize: number; restSize: number;
  gross: number; net: number; t: number; alpha: number; alphaT: number; detectable: number; sharpe: number; worst: number;
  turnover: number; betas: { name: string; beta: number; t: number }[]; luck: number;
  histogram: { from: number; to: number; n: number }[]; curve: { month: string; value: number }[];
  monthly: { month: string; gross: number; net: number }[]; averages: { name: string; size: number; year: number }[];
  examples: { company: string; filed: string; value: number }[];
};

export const FACTORS = ["Market", "Small companies", "Value", "Profitability", "Low investment", "Momentum"];
export const MIN_SIDE = 10; // companies needed on each side in a month
export const MIN_MONTHS = 24;
export const DRAWS = 1000;
const LAGS = 6;

export class TooFew extends Error {}

/** Least squares with Newey-West errors. The first column is the constant. */
export function regress(y: number[], x: number[][]): { b: number[]; t: number[] } {
  const X = y.map((_, i) => [1, ...(x[i] ?? [])]);
  const k = X[0].length;
  const xx = zeros(k);
  const xy = new Array(k).fill(0);
  X.forEach((r, i) => {
    for (let a = 0; a < k; a++) {
      xy[a] += r[a] * y[i];
      for (let c = 0; c < k; c++) xx[a][c] += r[a] * r[c];
    }
  });
  const inv = invert(xx);
  const b = inv.map((r) => r.reduce((s, v, c) => s + v * xy[c], 0));
  const u = X.map((r, i) => {
    const e = y[i] - r.reduce((s, v, c) => s + v * b[c], 0);
    return r.map((v) => v * e);
  });
  const meat = zeros(k);
  for (let lag = 0; lag <= LAGS; lag++) {
    const w = 1 - lag / (LAGS + 1);
    for (let i = lag; i < u.length; i++)
      for (let a = 0; a < k; a++)
        for (let c = 0; c < k; c++) meat[a][c] += lag ? w * (u[i][a] * u[i - lag][c] + u[i - lag][a] * u[i][c]) : u[i][a] * u[i][c];
  }
  const v = times(times(inv, meat), inv);
  return { b, t: b.map((z, a) => z / Math.sqrt(v[a][a])) };
}

const zeros = (k: number) => Array.from({ length: k }, () => new Array<number>(k).fill(0));
const times = (a: number[][], b: number[][]) => a.map((r) => b[0].map((_, c) => r.reduce((s, v, i) => s + v * b[i][c], 0)));

function invert(m: number[][]): number[][] {
  const k = m.length;
  const a = m.map((r, i) => [...r, ...r.map((_, c) => (c === i ? 1 : 0))]);
  for (let i = 0; i < k; i++) {
    let p = i;
    for (let r = i + 1; r < k; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
    [a[i], a[p]] = [a[p], a[i]];
    const d = a[i][i];
    for (let c = 0; c < 2 * k; c++) a[i][c] /= d;
    for (let r = 0; r < k; r++) {
      if (r === i) continue;
      const f = a[r][i];
      for (let c = 0; c < 2 * k; c++) a[r][c] -= f * a[i][c];
    }
  }
  return a.map((r) => r.slice(k));
}

/** A small seeded generator, so the same idea always gives the same answer. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Month = { m: number; rep: Int32Array; ret: Float64Array };

function select(p: Panel, era: Era, industry: number): Month[] {
  const out: Month[] = [];
  let at = 0;
  p.months.forEach((name, m) => {
    const rep: number[] = [];
    const ret: number[] = [];
    for (let i = at; i < at + p.size[m]; i++) {
      if (industry >= 0 && p.firms[p.reports.firm[p.report[i]]][1] !== industry) continue;
      rep.push(p.report[i]);
      ret.push(p.ret[i] / 1000);
    }
    at += p.size[m];
    if (name >= p.split === (era === "confirm")) out.push({ m, rep: Int32Array.from(rep), ret: Float64Array.from(ret) });
  });
  return out;
}

/** The group of each company: 1 is changed least. With words there are two groups: 2 added them, 1 did not. */
function group(rep: Int32Array, value: Float64Array, k: number, words: boolean): Uint8Array {
  if (words) return Uint8Array.from(rep, (r) => (value[r] > 0 ? 2 : 1));
  const order = Array.from(rep.keys()).sort((a, b) => value[rep[a]] - value[rep[b]] || a - b);
  const q = new Uint8Array(rep.length);
  order.forEach((i, rank) => (q[i] = Math.ceil(((rank + 1) / rep.length) * k)));
  return q;
}

const SHARD = (term: string, shards: number) => {
  let h = 0;
  for (const c of new TextEncoder().encode(term)) h = (Math.imul(h, 31) + c) >>> 0;
  return h % shards;
};
export type Words = { asked: string; reports: number; problem?: "long" | "none" }[];

/** Turn "cyber attack, hackers" into the number of added mentions in each report. */
export async function lookUp(p: Panel, text: string, load: (shard: number) => Promise<Record<string, [number[], number[]]>>) {
  const added = new Float64Array(p.reports.firm.length);
  const found: Words = [];
  const seen = new Set<string>();
  for (const asked of text.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean)) {
    const t = tokens(asked);
    const term = t.join(" ");
    if (seen.has(term)) continue;
    seen.add(term);
    if (t.length > 2) {
      found.push({ asked, reports: 0, problem: "long" });
      continue;
    }
    const pack = await load(SHARD(term, p.shards));
    const hit = Object.hasOwn(pack, term) ? pack[term] : null;
    found.push({ asked, reports: hit ? hit[0].length : 0, problem: hit ? undefined : "none" });
    let at = 0;
    const ids = hit ? hit[0].map((gap) => (at += gap)) : [];
    for (const i of ids) added[i] += 1;
    for (let k = 0; hit && k < hit[1].length; k += 2) added[ids[hit[1][k]]] += hit[1][k + 1] - 1;
  }
  return { added, found };
}

/** added: how many more times each report uses the chosen words than the year before. */
export async function run(
  p: Panel, idea: Idea, era: Era, added: Float64Array | null, onProgress?: (share: number) => void, pause = () => Promise.resolve(),
): Promise<Result> {
  const words = idea.signal === "words";
  const value = words ? added! : Float64Array.from(p.reports[idea.signal as "redline" | "longer"]);
  const k = words ? 2 : idea.groups;
  const sign = idea.expect === "worse" ? 1 : -1; // long the group that changed least
  const months = select(p, era, idea.industry ? p.industries.indexOf(idea.industry) : -1);

  let held = new Map<number, number>(); // signed weight by company
  const rows: { month: string; gross: number; net: number }[] = [];
  const sums = Array.from({ length: k }, () => ({ ret: 0, size: 0, months: 0 }));
  const live: boolean[] = [];
  let turnover = 0;
  let first = -1;
  for (const { m, rep, ret } of months) {
    const q = group(rep, value, k, words);
    const size = new Array(k + 1).fill(0);
    q.forEach((g) => size[g]++);
    const ok = size[1] >= MIN_SIDE && size[k] >= MIN_SIDE;
    live.push(ok);
    if (!ok && first < 0) continue; // the test starts when both sides can be filled
    if (first < 0) first = rows.length;
    const next = new Map<number, number>();
    const legs = [0, 0];
    const mean = new Array(k + 1).fill(0);
    q.forEach((g, i) => (mean[g] += ret[i] / size[g]));
    if (ok) {
      q.forEach((g, i) => {
        if (g === 1 || g === k) next.set(p.reports.firm[rep[i]], ((g === 1 ? 1 : -1) * sign) / size[g]);
      });
      legs[0] = mean[1];
      legs[1] = mean[k];
      sums.forEach((s, g) => ((s.ret += mean[g + 1]), (s.size += size[g + 1]), s.months++));
    }
    let traded = 0;
    for (const f of new Set([...held.keys(), ...next.keys()]))
      traded += Math.abs((next.get(f) ?? 0) - (held.get(f) ?? 0));
    if (rows.length) turnover += traded;
    const gross = ok ? sign * (legs[0] - legs[1]) : 0;
    rows.push({ month: p.months[m], gross, net: gross - (idea.cost / 10000) * traded });
    held = new Map();
    if (ok)
      q.forEach((g, i) => {
        const f = p.reports.firm[rep[i]];
        if (g === 1 || g === k) held.set(f, (next.get(f)! * (1 + ret[i])) / (1 + mean[g]));
      });
  }
  const invested = live.filter(Boolean).length;
  if (invested < MIN_MONTHS) throw new TooFew();

  const net = rows.map((r) => r.net);
  const at = rows.map((r) => p.months.indexOf(r.month));
  const plain = regress(net, []);
  const full = regress(net, at.map((m) => p.factors[m]));
  const avg = net.reduce((a, b) => a + b, 0) / net.length;
  const sd = Math.sqrt(net.reduce((a, b) => a + (b - avg) ** 2, 0) / (net.length - 1));
  let wealth = 1;
  let peak = 1;
  let worst = 0;
  const curve = rows.map((r) => {
    wealth *= 1 + r.net;
    peak = Math.max(peak, wealth);
    worst = Math.min(worst, wealth / peak - 1);
    return { month: r.month, value: wealth };
  });

  // Shuffle the values between companies that reported in the same year
  const used = months.filter((_, i) => live[i]);
  const reports = [...new Set(months.flatMap((x) => [...x.rep]))].sort((a, b) => a - b);
  const byYear = new Map<string, number[]>();
  for (const r of reports) {
    const y = p.reports.filed[r].slice(0, 4);
    byYear.set(y, [...(byYear.get(y) ?? []), r]);
  }
  // Whole-number ranks sort much faster than the values, and keep the same order
  const rank = new Int32Array(value.length);
  [...reports].sort((a, b) => value[a] - value[b] || a - b).forEach((r, i) => (rank[r] = i));
  const base = words ? Int32Array.from(value, (v) => (v > 0 ? 1 : 0)) : rank;
  const longest = Math.max(...used.map((x) => x.rep.length));
  const buf = new Int32Array(longest);
  const spread = (v: Int32Array) => {
    let total = 0;
    let n = 0;
    for (const { rep, ret } of used) {
      const c = rep.length;
      let low = 0, high = 0, nl = 0, nh = 0;
      if (words) {
        for (let i = 0; i < c; i++) {
          if (v[rep[i]]) {
            high += ret[i];
            nh++;
          } else {
            low += ret[i];
            nl++;
          }
        }
      } else {
        for (let i = 0; i < c; i++) buf[i] = v[rep[i]];
        const s = buf.subarray(0, c).sort();
        // Group 1 is every rank r with ceil(r / c * k) = 1, and group k every r above c * (k - 1) / k
        const a = s[Math.floor(c / k) - 1];
        const b = s[Math.floor((c * (k - 1)) / k)];
        for (let i = 0; i < c; i++) {
          const z = v[rep[i]];
          if (z <= a) {
            low += ret[i];
            nl++;
          } else if (z >= b) {
            high += ret[i];
            nh++;
          }
        }
      }
      if (!nl || !nh) continue;
      total += low / nl - high / nh;
      n++;
    }
    return (sign * total) / n;
  };
  const actual = spread(base);
  const rand = random(11);
  const draw = Int32Array.from(base);
  const luck: number[] = [];
  for (let d = 0; d < DRAWS; d++) {
    for (const ids of byYear.values())
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        const z = draw[ids[i]];
        draw[ids[i]] = draw[ids[j]];
        draw[ids[j]] = z;
      }
    luck.push(spread(draw));
    if (d % 25 === 24) {
      onProgress?.((d + 1) / DRAWS);
      await pause();
    }
  }
  const lo = Math.min(...luck) * 12;
  const wide = (Math.max(...luck) * 12 - lo) / 30;
  const histogram = Array.from({ length: 30 }, (_, i) => ({ from: lo + i * wide, to: lo + (i + 1) * wide, n: 0 }));
  for (const v of luck) histogram[Math.min(29, Math.floor((v * 12 - lo) / wide))].n++;

  const names = words ? ["Did not add the words", "Added the words"] : sums.map((_, i) => (i === 0 ? "Changed least" : i === k - 1 ? "Changed most" : `Group ${i + 1}`));
  const examples = reports
    .filter((r) => !words || value[r] > 0)
    .sort((a, b) => value[b] - value[a])
    .slice(0, 10)
    .map((r) => ({ company: p.firms[p.reports.firm[r]][0], filed: p.reports.filed[r], value: value[r] }));
  return {
    era, from: rows[0].month, to: rows[rows.length - 1].month, months: rows.length, invested,
    topSize: sums[k - 1].size / invested, restSize: sums[0].size / invested,
    gross: actual * 12, net: avg * 12, t: plain.t[0], alpha: full.b[0] * 12, alphaT: full.t[0],
    detectable: 2.8 * Math.abs(full.b[0] / full.t[0]) * 12, sharpe: (avg / sd) * Math.sqrt(12), worst, turnover: turnover / (rows.length - 1),
    betas: FACTORS.map((name, i) => ({ name, beta: full.b[i + 1], t: full.t[i + 1] })),
    luck: (1 + luck.filter((v) => v >= actual).length) / (DRAWS + 1), histogram, curve, monthly: rows,
    averages: sums.map((s, i) => ({ name: names[i], size: s.size / s.months, year: (s.ret / s.months) * 12 })), examples,
  };
}
