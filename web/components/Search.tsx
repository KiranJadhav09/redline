"use client";
import { useRef, useState } from "react";
import { loadText, search, type Hit, type Mode } from "@/lib/search";

const TRY = ["employees working from home", "theaters and parks closing", "tariffs on goods from China", "attacks on computer systems"];
const MODES: [Mode, string][] = [
  ["keyword", "Words"],
  ["meaning", "Meaning"],
  ["both", "Both"],
];

export function Search({ best }: { best: Mode }) {
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<Mode>(best);
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  const [took, setTook] = useState(0);
  const [note, setNote] = useState("");
  const turn = useRef(0);

  async function go(text: string, m: Mode) {
    if (!text.trim()) return;
    const mine = ++turn.current;
    setState("busy");
    try {
      await loadText();
      try {
        await search("warm up", m, 1);
        setNote("");
      } catch (e) {
        console.warn("Search by meaning is unavailable:", e);
        // The model needs WebAssembly. Without it, matching words still works.
        m = "keyword";
        setMode(m);
        setNote(" The meaning model could not load here, so this searched by words.");
      }
      const t0 = performance.now();
      const res = await search(text, m);
      if (mine !== turn.current) return;
      setTook(performance.now() - t0);
      setHits(res);
      setState("idle");
    } catch {
      if (mine === turn.current) setState("error");
    }
  }

  return (
    <div className="search">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go(q, mode);
        }}
      >
        <label htmlFor="q" className="sr">
          Search what changed
        </label>
        <input id="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search what changed" autoComplete="off" />
        <button className="solid">Search</button>
      </form>
      <div className="search-row">
        <div className="chips">
          {TRY.map((x) => (
            <button
              key={x}
              onClick={() => {
                setQ(x);
                go(x, mode);
              }}
            >
              {x}
            </button>
          ))}
        </div>
        <fieldset className="segment">
          <legend className="sr">Search by</legend>
          {MODES.map(([m, label]) => (
            <label key={m} className={m === mode ? "on" : ""}>
              <input
                type="radio"
                name="mode"
                className="sr"
                checked={m === mode}
                onChange={() => {
                  setMode(m);
                  go(q, m);
                }}
              />
              {label}
            </label>
          ))}
        </fieldset>
      </div>
      <p className="quiet status" role="status">
        {state === "busy" && "Loading the index into your browser. The first search takes a few seconds."}
        {state === "error" && "The search files did not load. Check your connection and search again."}
        {state === "idle" && hits && (hits.length ? `Found in ${Math.max(1, Math.round(took))} ms, on your device.${note}` : "Nothing matched. Try other words, or search by meaning.")}
      </p>
      {hits && hits.length > 0 && (
        <ol className={state === "busy" ? "hits dim" : "hits"}>
          {hits.map((h) => (
            <li key={h.id}>
              <h3>{h.company}</h3>
              <p>{h.text}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
