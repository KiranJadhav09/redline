/** The analyst's four tools, the same as Desk in src/fde_filing_redline/agents.py. They only read files the site already publishes. */
import { Tokenizer } from "@huggingface/tokenizers";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ort from "onnxruntime-web/wasm";
import site from "../data/site.json";

export type Passage = { id: string; company: string; text: string };
export type Result = { found: Passage[]; facts: unknown };
type Raw = { firms: [string, string][]; ids: string[]; firm: number[]; text: string[] };
type Pack = Record<string, { words: [number, number]; passages: { id: string; kind: string; text: string }[] }>;

const DIM = 384;
const PACKS = 12;
const round = (x: number, d: number) => Number(x.toFixed(d));

const text = { type: "string" as const };
const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[]) => ({
  name,
  description,
  strict: true,
  input_schema: { type: "object" as const, properties, required, additionalProperties: false },
});
export const TOOLS = [
  tool(
    "search_changes",
    "Search passages that are new or edited in the risk factors of the reports covering 2020. Finds passages by meaning. Returns up to 5 passages with ids.",
    { query: { ...text, description: "What to look for, in plain words" }, ticker: { ...text, description: "Limit to one company, for example AAPL" } },
    ["query"],
  ),
  tool(
    "company_change",
    "How much one company changed its risk factors between the reports covering 2019 and 2020, its rank, and its longest new passages.",
    { ticker: text },
    ["ticker"],
  ),
  tool("rank_companies", "List the 5 companies that changed their risk factors the most or the least.", { order: { ...text, enum: ["most", "least"] } }, ["order"]),
  tool(
    "backtest_result",
    "Result of buying the companies that changed least and shorting those that changed most.",
    { period: { ...text, enum: ["2007 to 2014", "2015 onwards"] } },
    ["period"],
  ),
];

export class Desk {
  private raw: Raw;
  private vectors: Int8Array;
  private tickers: Set<string>;
  private packs = new Map<number, Pack>();
  private model: Promise<(q: string) => Promise<Float32Array>> | null = null;

  constructor(private root: string) {
    this.raw = this.json("d/search.json");
    this.vectors = new Int8Array(readFileSync(join(root, "d/vectors.bin")));
    this.tickers = new Set(site.firms.map((f) => f.t));
  }

  private json<T>(path: string): T {
    return JSON.parse(readFileSync(join(this.root, path), "utf8"));
  }

  /** The same model as the browser search, run on the server. */
  private load() {
    this.model ??= (async () => {
      const at = "models/minilm";
      const tokenizer = new Tokenizer(this.json(`${at}/tokenizer.json`), this.json(`${at}/tokenizer_config.json`));
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmBinary = new Uint8Array(readFileSync(join(this.root, "ort/ort-wasm-simd-threaded.wasm"))).buffer;
      const session = await ort.InferenceSession.create(readFileSync(join(this.root, `${at}/onnx/model_quantized.onnx`)));
      return async (q: string) => {
        const ids = tokenizer.encode(q).ids.slice(0, 256);
        const row = (f: (id: number) => number) => new ort.Tensor("int64", BigInt64Array.from(ids.map((x) => BigInt(f(x)))), [1, ids.length]);
        const all = { input_ids: row((x) => x), attention_mask: row(() => 1), token_type_ids: row(() => 0) };
        const out = await session.run(Object.fromEntries(Object.entries(all).filter(([k]) => session.inputNames.includes(k))));
        const h = out[session.outputNames[0]].data as Float32Array;
        const v = new Float32Array(DIM);
        for (let i = 0; i < h.length; i++) v[i % DIM] += h[i];
        return v; // only the order of the scores matters, so the length is left as it is
      };
    })().catch((e) => {
      this.model = null;
      throw e;
    });
    return this.model;
  }

  async search(query: string, ticker?: string, k = 5): Promise<Passage[]> {
    const v = await (await this.load())(query);
    const { ids, firm, firms, text } = this.raw;
    const scores: [number, number][] = [];
    for (let i = 0; i < ids.length; i++) {
      if (ticker && firms[firm[i]][0] !== ticker) continue;
      let d = 0;
      for (let j = 0; j < DIM; j++) d += v[j] * this.vectors[i * DIM + j];
      scores.push([d, i]);
    }
    return scores
      .sort((a, b) => b[0] - a[0])
      .slice(0, k)
      .map(([, i]) => ({ id: ids[i], company: firms[firm[i]][1], text: text[i] }));
  }

  private company(ticker: string): Result {
    const f = site.firms.find((x) => x.t === ticker);
    if (!f) return { found: [], facts: { error: `${ticker} is not in the data` } };
    const at = (f.rank - 1) % PACKS;
    if (!this.packs.has(at)) this.packs.set(at, this.json(`d/firm/${at}.json`));
    const c = this.packs.get(at)![ticker];
    const found = c.passages
      .filter((p) => p.kind === "new")
      .sort((a, b) => b.text.length - a.text.length)
      .slice(0, 3)
      .map((p) => ({ id: p.id, company: f.name, text: p.text }));
    return {
      found,
      facts: {
        company: f.name, reports_compared: "covering 2019 and 2020", percent_of_words_new: round(100 * f.share, 1),
        rank_by_change: f.rank, companies_ranked: site.firms.length, words_2019: c.words[0], words_2020: c.words[1],
      },
    };
  }

  private backtest(period: string): Result {
    const s = site.backtest.signals;
    const r = period.startsWith("2007") ? s.redline_paper : s.redline_after;
    return {
      found: [],
      facts: {
        period: `${r.from} to ${r.to}`,
        return_per_year_after_costs_percent: round(100 * r.net_year, 1),
        six_factor_alpha_per_year_percent: round(100 * r.alpha_year, 1),
        alpha_t_statistic: round(r.alpha_t, 2),
        sharpe_ratio: round(r.sharpe, 2),
        chance_of_this_or_better_by_luck: round(r.permutation_p, 2),
        rule_fixed_in_advance: "holds up only if return > 0, alpha t > 2 and luck < 0.05",
        holds_up: r.net_year > 0 && r.alpha_t > 2 && r.permutation_p < 0.05,
      },
    };
  }

  async call(name: string, input: unknown): Promise<Result> {
    const a = (input ?? {}) as Record<string, unknown>;
    const s = (k: string) => (typeof a[k] === "string" ? (a[k] as string).trim().slice(0, 300) : "");
    const ticker = s("ticker").toUpperCase();
    if (name === "search_changes" && s("query")) {
      if (ticker && !this.tickers.has(ticker)) return { found: [], facts: { error: `${ticker} is not in the data` } };
      return { found: await this.search(s("query"), ticker || undefined), facts: null };
    }
    if (name === "company_change" && ticker) return this.company(ticker);
    if (name === "rank_companies" && ["most", "least"].includes(s("order"))) {
      const rows = s("order") === "most" ? site.firms.slice(0, 5) : site.firms.slice(-5).reverse();
      return { found: [], facts: rows.map((f) => ({ ticker: f.t, company: f.name, percent_of_words_new: round(100 * f.share, 1) })) };
    }
    if (name === "backtest_result" && ["2007 to 2014", "2015 onwards"].includes(s("period"))) return this.backtest(s("period"));
    return { found: [], facts: { error: "bad tool call" } };
  }
}
