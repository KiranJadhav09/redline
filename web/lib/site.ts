import data from "@/data/site.json";

export type Era = {
  months: number; from: string; to: string; avg_firms: number; gross_year: number; net_year: number;
  net_t: number; alpha_year: number; alpha_t: number; smallest_detectable_alpha_year: number; sharpe: number;
  sharpe_95: number[]; worst_drop: number; turnover_month: number; permutation_p: number; groups_year: number[];
  actual_gross: number; histogram: { from: number; to: number; n: number }[];
};
export type Claim = { text: string; quotes?: { id: string; quote: string }[] };
export type Step =
  | { type: "tool"; name: string; args: Record<string, string>; found: { id: string; company: string }[]; facts: unknown }
  | { type: "check"; by: "code" | "model"; problems: string[]; draft: { cannot_answer?: boolean; claims: Claim[] } };
export type Run = {
  question: string; kind: string; status: "answered" | "cannot_answer" | "withheld"; correct: boolean; seconds: number;
  removed?: number; steps: Step[]; answer: { title?: string; claims: Claim[]; to_check?: string[] } | null; passages: Record<string, string>;
};
type Score = { recall_at_5: number; recall_at_5_95: number[]; recall_at_1: number; mrr_at_10: number };
export type Site = {
  hero: { company: string; before: string; text: string };
  firms: { t: string; name: string; share: number; rank: number }[];
  counts: { companies: number; passages: number; words: number; median_share: number; history_pairs: number };
  backtest: {
    holds_up: boolean; signals: Record<string, Era>; curve: { month: string; value: number }[]; min_firms: number;
    coverage: { year: number; members: number; priced: number; ranked: number }[];
  };
  first_run: { after: Era; holds_up: boolean; agreement: { companies: number; redline: number } };
  rag: { questions: number; passages: number; shipped: "keyword" | "meaning" | "both"; keyword: Score; meaning: Score; both: Score };
  agents: { questions: number; correct: number; by_kind: Record<string, number[]>; withheld: number; sent_back: number; median_seconds: number; model: string };
  checker: Record<string, { tested: number; stopped: number }>;
  runs: Run[];
};
export const site = data as unknown as Site;

const minus = (s: string) => s.replace("-", "−");
export const pct = (x: number, d = 1) => minus(`${(100 * x).toFixed(d)}%`);
export const signed = (x: number, d = 1) => (x > 0 ? "+" : "") + pct(x, d);
export const num = (x: number, d = 2) => minus(x.toFixed(d));
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
export const month = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
