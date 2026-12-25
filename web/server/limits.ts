/** How much the analyst may spend and how often one visitor may ask, per day (UTC).
 *
 * The counts live in Vercel's shared cache for one region, plus this process's memory. The cache can drop an entry and two
 * requests can read it at the same moment, so this is a brake, not a guarantee. The guarantee is the monthly spend limit set on
 * the key's workspace in the Claude Console. */
import { getCache } from "@vercel/functions";
import { createHash } from "node:crypto";

const positive = (v: string | undefined, or: number) => (v !== undefined && Number(v) >= 0 && v.trim() ? Number(v) : or);
export const DAILY = positive(process.env.ANALYST_DAILY_USD, 2);
export const EACH = positive(process.env.ANALYST_RUNS_PER_VISITOR, 5);
const DAY = 86_400;
const memory = new Map<string, number>();
const today = () => new Date().toISOString().slice(0, 10);

type Store = { get(key: string): Promise<unknown>; set(key: string, value: unknown, options?: { ttl?: number; name?: string }): Promise<void> };
const cache = (): Store => getCache({ namespace: "redline-analyst" });

async function read(key: string): Promise<number> {
  const stored = Number((await cache().get(key)) ?? 0);
  return Math.max(Number.isFinite(stored) ? stored : 0, memory.get(key) ?? 0);
}

async function write(key: string, value: number) {
  memory.set(key, value);
  if (memory.size > 5000) memory.delete(memory.keys().next().value!);
  await cache().set(key, value, { ttl: DAY });
}

const add = async (key: string, by: number) => write(key, Math.max(0, (await read(key)) + by));

export type Pass = { ok: true; settle: (dollars: number) => Promise<void> } | { ok: false; status: 429 | 503; why: string };

/** Sets the most a run can cost aside first, then gives back what it did not use. */
export async function enter(visitor: string, most: number): Promise<Pass> {
  const spend = `spend:${today()}`;
  // Only a one-way code for the address is kept, for a day
  const who = `who:${createHash("sha256").update(`${today()}:${visitor}`).digest("hex").slice(0, 24)}`;
  try {
    const [spent, runs] = await Promise.all([read(spend), read(who)]);
    if (runs >= EACH) return { ok: false, status: 429, why: `You have used your ${EACH} questions for today. The recorded runs are still here.` };
    if (spent + most > DAILY) return { ok: false, status: 429, why: "The analyst has reached its budget for today. The recorded runs are still here." };
    await Promise.all([write(spend, spent + most), write(who, runs + 1)]);
    // If the shared cache is not keeping counts, there is no brake, so stop here
    if (!((Number(await cache().get(spend)) || 0) > 0)) throw new Error("the shared cache did not keep the count");
  } catch (e) {
    console.error("limits:", e);
    return { ok: false, status: 503, why: "The analyst is not available right now." };
  }
  return { ok: true, settle: (dollars) => add(spend, dollars - most).catch((e) => console.error("limits:", e)) };
}

export const room = async (most: number) => (await read(`spend:${today()}`)) + most <= DAILY;
