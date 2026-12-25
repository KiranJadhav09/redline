/** The same search as src/fde_filing_redline/rag.py, running in the visitor's browser. */
export type Mode = "keyword" | "meaning" | "both";
export type Hit = { id: string; company: string; ticker: string; text: string };
type Raw = { firms: [string, string][]; ids: string[]; firm: number[]; text: string[] };

const K1 = 1.2;
const B = 0.75;
const DIM = 384;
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

let raw: Raw;
let post: Map<string, number[]>;
let lengths: Float32Array;
let mean = 0;
let vectors: Int8Array | null = null;
let embed: ((q: string) => Promise<Float32Array>) | null = null;
let textReady: Promise<void> | null = null;
let meaningReady: Promise<void> | null = null;

export function loadText(): Promise<void> {
  textReady ??= (async () => {
    const r = await fetch("d/search.json");
    if (!r.ok) throw new Error("The passages did not load.");
    raw = await r.json();
    post = new Map();
    lengths = new Float32Array(raw.text.length);
    raw.text.forEach((text, i) => {
      const t = tokens(`${raw.firms[raw.firm[i]][1]} ${text}`);
      lengths[i] = t.length;
      const count = new Map<string, number>();
      for (const w of t) count.set(w, (count.get(w) ?? 0) + 1);
      for (const [w, c] of count) {
        const list = post.get(w);
        if (list) list.push(i, c);
        else post.set(w, [i, c]);
      }
    });
    mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
  })().catch((e) => {
    textReady = null;
    throw e;
  });
  return textReady;
}

export function loadMeaning(): Promise<void> {
  meaningReady ??= (async () => {
    const [{ pipeline, env }, buf] = await Promise.all([
      import("@huggingface/transformers"),
      fetch("d/vectors.bin").then((r) => {
        if (!r.ok) throw new Error("The meaning index did not load.");
        return r.arrayBuffer();
      }),
    ]);
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    // A path, not a full address: the library skips the tokenizer for addresses. Relative, so the site also works when it is hosted under a folder
    env.localModelPath = new URL("models/", document.baseURI).pathname;
    if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = new URL("ort/", document.baseURI).href;
    const pipe = await pipeline("feature-extraction", "minilm", { dtype: "q8", device: "wasm" });
    vectors = new Int8Array(buf);
    embed = async (q) => (await pipe(q, { pooling: "mean", normalize: true })).data as Float32Array;
  })().catch((e) => {
    meaningReady = null;
    throw e;
  });
  return meaningReady;
}

function keyword(q: string): Float64Array {
  const n = raw.text.length;
  const s = new Float64Array(n);
  for (const w of new Set(tokens(q))) {
    const list = post.get(w) ?? [];
    const df = list.length / 2;
    const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
    for (let k = 0; k < list.length; k += 2) {
      const i = list[k];
      const c = list[k + 1];
      s[i] += (idf * c * (K1 + 1)) / (c + K1 * (1 - B + (B * lengths[i]) / mean));
    }
  }
  return s;
}

async function meaning(q: string): Promise<Float64Array> {
  const v = await embed!(q);
  const n = raw.text.length;
  const s = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let d = 0;
    for (let k = 0; k < DIM; k++) d += v[k] * vectors![i * DIM + k];
    s[i] = d;
  }
  return s;
}

export async function search(q: string, mode: Mode, k = 5): Promise<Hit[]> {
  await loadText();
  if (mode !== "keyword") await loadMeaning();
  const lists: Float64Array[] = [];
  if (mode !== "meaning") lists.push(keyword(q));
  if (mode !== "keyword") lists.push(await meaning(q));
  const fused = new Map<number, number>();
  for (const s of lists) {
    const top = Array.from(s.keys())
      .filter((i) => s[i] > 0)
      .sort((a, b) => s[b] - s[a])
      .slice(0, 50);
    top.forEach((i, r) => fused.set(i, (fused.get(i) ?? 0) + 1 / (60 + r)));
  }
  return [...fused]
    .sort((a, b) => b[1] - a[1])
    .slice(0, k)
    .map(([i]) => ({
      id: raw.ids[i],
      ticker: raw.firms[raw.firm[i]][0],
      company: raw.firms[raw.firm[i]][1],
      text: raw.text[i],
    }));
}
