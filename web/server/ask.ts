/** The site's only server code. GET says whether live questions are on; POST answers one, a line of JSON per event. */
import Anthropic from "@anthropic-ai/sdk";
import { analyse, LIMITS, Stopped, type Event, type Mode } from "./analyst";
import { Desk } from "./desk";
import { DAILY, enter, room } from "./limits";

export const config = { maxDuration: 300 };
const MAX = 300;
const HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
const refuse = (status: number, why: string) => Response.json({ why }, { status, headers: HEADERS });
const on = () => !!process.env.ANTHROPIC_API_KEY && DAILY > 0;
let desk: Desk | null = null;

export async function GET() {
  let live = on();
  try {
    live &&= await room(LIMITS.answer.most);
  } catch (e) {
    console.error("limits:", e);
    live = false;
  }
  return Response.json({ live }, { headers: HEADERS });
}

export async function POST(request: Request) {
  if (!on()) return refuse(503, "Live questions are switched off.");
  // Only this site's own page may ask. A script can fake this, which is why the limits below exist
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) return refuse(403, "Ask from the website.");
  const raw = await request.text();
  if (raw.length > 4000) return refuse(413, "That is too long.");
  let question: string, mode: Mode;
  try {
    const b = JSON.parse(raw);
    question = typeof b.question === "string" ? b.question.replace(/\s+/g, " ").trim() : "";
    mode = b.mode === "note" ? "note" : "answer";
  } catch {
    return refuse(400, "That request could not be read.");
  }
  if (question.length < 5) return refuse(400, "Write a question first.");
  if (question.length > MAX) return refuse(400, `Keep the question under ${MAX} characters.`);

  const visitor = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  const pass = await enter(visitor, LIMITS[mode].most);
  if (!pass.ok) return refuse(pass.status, pass.why);

  const stop = new AbortController();
  let dollars = 0;
  const body = new ReadableStream<Uint8Array>({
    async start(out) {
      const send = (e: Event | { type: "error"; why: string } | { type: "wait" }) => {
        if (!stop.signal.aborted) out.enqueue(new TextEncoder().encode(`${JSON.stringify(e)}\n`));
      };
      const beat = setInterval(() => send({ type: "wait" }), 10_000); // keeps a quiet connection open
      try {
        desk ??= new Desk(process.cwd());
        const client = new Anthropic();
        const run = await analyse(client, desk, question, mode, send, stop.signal, (d) => (dollars = d));
        send({ type: "done", run, dollars });
      } catch (e) {
        // Never the question, and never the provider's message, which could describe the account
        console.error("analyst:", e instanceof Anthropic.APIError ? `API ${e.status} ${e.type ?? ""}` : e);
        let why = "Something went wrong on our side. Try again in a minute.";
        if (e instanceof Stopped) why = e.message;
        else if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.InternalServerError) why = "The model is busy. Try again in a minute.";
        else if (e instanceof Anthropic.APIError && e.status && e.status < 500) why = "The analyst is not available right now.";
        send({ type: "error", why });
      } finally {
        clearInterval(beat);
        await pass.settle(dollars);
        if (!stop.signal.aborted) out.close();
      }
    },
    cancel: () => stop.abort(),
  });
  return new Response(body, { headers: { ...HEADERS, "content-type": "application/x-ndjson; charset=utf-8" } });
}
