"use client";
import { useEffect, useRef, useState } from "react";
import { Answer, removed, Steps } from "@/components/Agent";
import { noteText } from "@/lib/note";
import type { Run, Step } from "@/lib/site";

type Mode = "answer" | "note";
const MODES: [Mode, string][] = [
  ["answer", "Short answer"],
  ["note", "Research note"],
];
const TRY = ["What did airlines newly say about travel demand?", "How did banks describe new credit losses?", "Did the strategy work after 2015?"];
const LOST = "The connection dropped before the answer was finished. Try again.";

/** Shown only when the server says live questions are switched on. Otherwise the recordings stand alone. */
export function Live() {
  const [live, setLive] = useState(false);
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<Mode>("answer");
  const [now, setNow] = useState("");
  const [steps, setSteps] = useState<Step[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const stop = useRef<AbortController | null>(null);

  useEffect(() => {
    fetch("/api/ask")
      .then((r) => (r.ok ? r.json() : { live: false }))
      .then((d) => setLive(d.live === true))
      .catch(() => {});
    return () => stop.current?.abort();
  }, []);

  async function ask(question: string) {
    if (!question.trim() || now) return;
    const mine = new AbortController();
    stop.current = mine;
    setSteps([]);
    setRun(null);
    setError("");
    setNow("Starting");
    try {
      const r = await fetch("/api/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question, mode }), signal: mine.signal });
      if (!r.ok || !r.body) throw new Error((await r.json().catch(() => null))?.why ?? "The analyst did not respond. Try again in a minute.");
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let text = "";
      let ended = false;
      for (let x = await reader.read(); !x.done; x = await reader.read()) {
        text += x.value;
        const lines = text.split("\n");
        text = lines.pop()!;
        for (const e of lines.filter(Boolean).map((l) => JSON.parse(l))) {
          if (e.type === "now") setNow(e.text);
          if (e.type === "step") setSteps((s) => [...s, e.step]);
          if (e.type === "done") setRun(e.run);
          if (e.type === "error") setError(e.why);
          ended ||= e.type === "done" || e.type === "error";
        }
      }
      if (!ended) setError(LOST);
    } catch (e) {
      if (!mine.signal.aborted) setError(e instanceof TypeError || e instanceof SyntaxError ? LOST : (e as Error).message);
    }
    if (stop.current === mine) setNow("");
  }

  function save(r: Run) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([noteText(r, new Date().toISOString().slice(0, 10))], { type: "text/markdown" }));
    a.download = "redline-note.md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  if (!live) return null;
  return (
    <div className="search live">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
        }}
      >
        <label htmlFor="live-q" className="sr">
          Ask about the 2020 reports or the strategy
        </label>
        <input id="live-q" value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="Ask about the 2020 reports or the strategy" autoComplete="off" />
        {now ? (
          <button
            type="button"
            className="solid"
            onClick={() => {
              stop.current?.abort();
              setNow("");
            }}
          >
            Stop
          </button>
        ) : (
          <button className="solid">Ask</button>
        )}
      </form>
      <div className="search-row">
        <div className="chips">
          {TRY.map((x) => (
            <button
              key={x}
              disabled={!!now}
              onClick={() => {
                setQ(x);
                ask(x);
              }}
            >
              {x}
            </button>
          ))}
        </div>
        <fieldset className="segment" disabled={!!now}>
          <legend className="sr">What to write</legend>
          {MODES.map(([m, label]) => (
            <label key={m} className={m === mode ? "on" : ""}>
              <input type="radio" name="live-mode" className="sr" checked={m === mode} onChange={() => setMode(m)} />
              {label}
            </label>
          ))}
        </fieldset>
      </div>
      <p className="quiet status">
        Your question goes to Claude, an AI model made by Anthropic. Don&rsquo;t include anything private. An answer can take a minute or two.
      </p>
      {(now || steps.length > 0) && (
        <div className="run" role="status">
          <Steps steps={steps} now={now} />
        </div>
      )}
      {error && (
        <p className="fail" role="alert">
          {error}
        </p>
      )}
      {run && (
        <Answer run={run}>
          <p className="quiet">
            Live run, {Math.round(run.seconds)} seconds.
            {removed(run)}
            {run.status === "answered" && " Quotes and numbers match their sources, but the wording can still mislead. Read the quotes. Not investment advice."}
          </p>
          {run.status === "answered" && (
            <button className="solid save" onClick={() => save(run)}>
              Download the note
            </button>
          )}
        </Answer>
      )}
      <h3 className="recorded">Recorded runs</h3>
    </div>
  );
}
