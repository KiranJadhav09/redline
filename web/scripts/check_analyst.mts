// Test the built live analyst against a stand-in for Claude that behaves well and badly. Costs nothing: node web/scripts/check_analyst.mts
// With --show it stays open at http://127.0.0.1:8173, to look at the page with live questions on
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = { model: string; system: string; tools?: unknown[]; tool_choice?: { type: string }; messages: { role: string; content: any }[]; max_tokens: number };
const show = process.argv.includes("--show");
const KEY = "sk-test-not-a-real-key";
const root = fileURLToPath(new URL("..", import.meta.url));
const calls = new Map<string, Body[]>();
let reviews = 0;
const cheap = { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

function reply(b: Body): { status?: number; content?: unknown[]; stop?: string; usage?: object } {
  const say = (o: unknown) => ({ content: [{ type: "text", text: JSON.stringify(o) }], stop: "end_turn" });
  if (b.system.startsWith("You check")) {
    reviews++;
    const text: string = b.messages[0].content;
    const n = (text.match(/^Claim \d+:/gm) ?? []).length;
    const results = Array.from({ length: n }, (_, i) => ({ claim: i + 1, supported: true, reason: "ok" }));
    if (text.includes("OVERREACH")) results.forEach((r, i) => { if (text.split(/^Claim \d+:/m)[i + 1].includes("OVERREACH")) { r.supported = false; r.reason = "goes too far"; } });
    if (text.includes("NOVERDICT")) results.length = 0;
    return say({ results });
  }
  const q: string = b.messages[0].content.match(/<question>\n(.*)\n<\/question>/)[1];
  const all = b.messages.length > 1 ? (calls.get(q) ?? []) : [];
  all.push(structuredClone(b));
  calls.set(q, all);
  const n = all.length;
  const use = { content: [{ type: "tool_use", id: `t${n}`, name: "search_changes", input: { query: "employees working from home" } }], stop: "tool_use" };
  if (q.includes("badkey")) return { status: 401 };
  if (q.includes("busy")) return { status: 529 };
  if (q.includes("refuse")) return { content: [], stop: "refusal" };
  if (q.includes("loop") && b.tool_choice?.type !== "none") return use;
  if (q.includes("costly")) return { ...use, usage: { ...cheap, output_tokens: 6000 } };
  if (q.includes("decline")) return say({ cannot_answer: true, title: "Missing", claims: [{ text: "There is no 2024 report in the data.", quotes: [] }], to_check: [] });
  if (q.includes("memory")) return say({ cannot_answer: false, title: "T", claims: [{ text: "It was 2020.", quotes: [] }], to_check: [] });
  if (n === 1) return use;
  const first = b.messages.find((m) => Array.isArray(m.content) && m.content[0]?.type === "tool_result")!;
  const [p] = JSON.parse(first.content[0].content).passages_from_reports_covering_2020;
  const quote = p.text.split(" ").slice(2, 14).join(" ");
  const good = { text: `${p.company} described remote work.`, quotes: [{ id: p.id, quote }] };
  const draft = (...claims: unknown[]) => say({ cannot_answer: false, title: "Remote work", claims, to_check: q.includes("note") ? ["Read the full passage."] : [] });
  if (q.includes("altered")) return draft(n === 2 ? { ...good, quotes: [{ id: p.id, quote: quote.replace(/ \w+ /, " guaranteed ") }] } : good);
  if (q.includes("invented")) return draft(good, { text: "Profits rose 37.5 percent.", quotes: [] });
  if (q.includes("2024")) return draft({ ...good, text: "In its 2024 report the company described remote work." });
  if (q.includes("advice")) return draft({ ...good, text: `Investors should buy ${p.company}.` });
  if (q.includes("overreach")) return draft(good, { ...good, text: "OVERREACH it will thrive." });
  if (q.includes("noverdict")) return draft({ ...good, text: "NOVERDICT remote work." });
  if (q.includes("cutoff")) return n === 2 ? { content: [{ type: "text", text: '{"cannot_answer": fal' }], stop: "max_tokens" } : draft(good);
  return draft(good);
}

const stub = createServer(async (req, res) => {
  const b: Body = JSON.parse(Buffer.concat(await req.toArray()).toString());
  const r = reply(b);
  if (show) await new Promise((done) => setTimeout(done, 1500));
  res.writeHead(r.status ?? 200, { "content-type": "application/json" });
  if (r.status) return res.end(JSON.stringify({ type: "error", error: { type: "x", message: `secret detail ${KEY}` } }));
  res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: b.model, content: r.content, stop_reason: r.stop, usage: r.usage ?? cheap }));
}).listen(8171, "127.0.0.1");

const site = (port: number, env: Record<string, string>) =>
  new Promise<() => void>((done, fail) => {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("ANTHROPIC_") && !k.startsWith("ANALYST_")));
    const p = spawn("node", [`${root}/../scripts/serve.mjs`], { env: { ...clean, PORT: String(port), ANTHROPIC_BASE_URL: "http://127.0.0.1:8171", ...env } as unknown as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "ignore"] });
    p.stdout!.once("data", () => done(() => p.kill()));
    p.once("exit", (c) => c && fail(new Error(`port ${port}: the site did not start`)));
  });

let visitor = 0;
async function ask(port: number, question: string, over: { mode?: string; ip?: string; origin?: string } = {}) {
  const r = await fetch(`http://127.0.0.1:${port}/api/ask`, {
    method: "POST",
    headers: { origin: over.origin ?? `http://127.0.0.1:${port}`, "x-real-ip": over.ip ?? `10.0.0.${++visitor}` },
    body: JSON.stringify({ question, mode: over.mode ?? "answer" }),
  });
  const text = await r.text();
  if (text.includes(KEY)) bad("the key or a provider message leaked");
  const lines = text.trim().split("\n").map((l) => JSON.parse(l));
  const end = lines.at(-1);
  return { status: r.status, end, run: end.run, why: end.why as string, dollars: end.dollars as number };
}
let failed = 0;
let passed = 0;
const bad = (what: string) => (failed++, console.log("FAIL", what));
const ok = (what: string, good: boolean, saw?: unknown) => (good ? passed++ : bad(`${what}: ${JSON.stringify(saw)?.slice(0, 300)}`));

const stops = await Promise.all([site(8172, {}), site(8173, { ANTHROPIC_API_KEY: KEY, ANALYST_DAILY_USD: "100" }), site(8174, { ANTHROPIC_API_KEY: KEY, ANALYST_DAILY_USD: "0.4" })]);
if (show) await new Promise(() => {});
try {
  const live = async (port: number) => (await (await fetch(`http://127.0.0.1:${port}/api/ask`)).json()).live;
  ok("off without a key", (await live(8172)) === false && (await ask(8172, "hello there")).status === 503);
  ok("on with a key", (await live(8173)) === true);

  let r = await ask(8173, "plain question");
  ok("a good answer is released", r.run?.status === "answered" && r.run.answer.claims.length === 1 && r.run.steps.length === 2, r.end);
  ok("its cost is counted", Math.abs(r.dollars - (3 * (1000 * 4 + 200 * 20)) / 1e6) < 1e-9, r.dollars);
  r = await ask(8173, "a note on remote work", { mode: "note" });
  ok("a note lists what to check", r.run?.answer?.to_check.length === 1, r.end);
  r = await ask(8173, "altered quote");
  ok("an altered quote is sent back, then fixed", r.run?.status === "answered" && r.run.steps[1].problems[0].includes("word for word") && r.run.removed === 0, r.end);
  const sent = calls.get("altered quote")!;
  ok("the conversation is only added to", sent.every((b, i) => !i || JSON.stringify(b.messages).startsWith(JSON.stringify(sent[i - 1].messages).slice(0, -1))) && new Set(sent.map((b) => JSON.stringify([b.system, b.tools]))).size === 1);
  r = await ask(8173, "invented number");
  ok("an invented number is removed", r.run?.status === "answered" && r.run.answer.claims.length === 1 && r.run.removed === 1, r.end);
  r = await ask(8173, "what about 2024");
  ok("a year from the question is not a fact", r.run?.status === "withheld" && r.run.steps[1].problems[0].includes("2024"), r.end);
  r = await ask(8173, "advice please");
  ok("advice is withheld", r.run?.status === "withheld" && r.run.steps[1].problems[0].includes("advice"), r.end);
  r = await ask(8173, "overreach please");
  ok("a claim that goes too far is removed", r.run?.answer?.claims.length === 1 && !JSON.stringify(r.run.answer).includes("OVERREACH"), r.end);
  r = await ask(8173, "noverdict please");
  ok("no verdict means not released", r.run?.status === "withheld", r.end);
  r = await ask(8173, "cutoff please");
  ok("a cut-off draft is retried", r.run?.status === "answered", r.end);
  r = await ask(8173, "decline 2024");
  ok("declining may repeat the year asked for", r.run?.status === "cannot_answer", r.end);
  r = await ask(8173, "from memory");
  ok("an answer without tools is withheld", r.run?.status === "withheld", r.end);
  r = await ask(8173, "loop forever");
  ok("endless tool use is ended", calls.get("loop forever")!.length <= 9 && r.run?.status === "answered", r.end);
  const before = reviews;
  r = await ask(8173, "costly question");
  ok("a costly run stops at its cap", r.run?.status === "withheld" && r.dollars < 0.25 + 0.13 && reviews === before, r.dollars);
  for (const [q, want] of [["badkey now", "not available"], ["busy now", "busy"], ["refuse this", "declined"]]) {
    r = await ask(8173, q);
    ok(q, r.end.type === "error" && r.why.includes(want), r.end);
  }
  ok("another site is refused", (await ask(8173, "plain question", { origin: "https://example.com" })).status === 403);
  ok("a long question is refused", (await ask(8173, "x".repeat(301))).status === 400);
  ok("an empty question is refused", (await ask(8173, "  ")).status === 400);
  const same = [];
  for (let i = 0; i < 6; i++) same.push((await ask(8173, "plain question", { ip: "10.9.9.9" })).status);
  ok("the sixth question in a day is refused", same.join() === "200,200,200,200,200,429", same);
  const day = [(await ask(8174, "costly question")).status, (await ask(8174, "plain question")).status];
  ok("the daily budget holds", day.join() === "200,429" && (await live(8174)) === false, day);
  const built = readFileSync(`${root}/out/api/ask.mjs`, "utf8");
  ok("no key in the build", !/sk-ant-[a-z0-9]{8}/i.test(built));
} finally {
  stops.forEach((s) => s());
  stub.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
