"use client";
import { useEffect, useState } from "react";
import { pct, type Site } from "@/lib/site";
import { Redline } from "./Redline";

type Firm = { words: number[]; removed: number; passages: { id: string; kind: string; text: string; before: string }[] };
const SHOW = 6;
const PACKS = 12;

export function Company({ firms, start }: { firms: Site["firms"]; start: string }) {
  const [t, setT] = useState(start);
  const [got, setGot] = useState<{ t: string; data?: Firm; error?: boolean }>({ t: "" });
  const [all, setAll] = useState(false);
  const f = firms.find((x) => x.t === t)!;

  useEffect(() => {
    let live = true;
    fetch(`d/firm/${(f.rank - 1) % PACKS}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((pack) => live && setGot({ t, data: pack[t] }))
      .catch(() => live && setGot({ t, error: true }));
    return () => {
      live = false;
    };
  }, [t, f.rank]);

  const d = got.t === t ? got.data : undefined;
  const byName = [...firms].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="company">
      <div className="company-side">
        <label htmlFor="firm">Company</label>
        <select
          id="firm"
          value={t}
          onChange={(e) => {
            setT(e.target.value);
            setAll(false);
          }}
        >
          {byName.map((x) => (
            <option key={x.t} value={x.t}>
              {x.name}
            </option>
          ))}
        </select>
        <p className="big">{pct(f.share, 0)}</p>
        <p>of the words in its 2020 risk section are new.</p>
        <p className="quiet">
          Rank {f.rank} of {firms.length} by amount of change.
          {d && ` The section went from ${d.words[0].toLocaleString("en")} to ${d.words[1].toLocaleString("en")} words, and ${d.removed} old sentences are gone.`}
        </p>
      </div>
      <div className="paper" aria-live="polite" aria-busy={!d}>
        <p className="key">
          A red bar marks a passage that is new. <del>Struck out</del> is last year&rsquo;s wording and <ins>underlined</ins> is this year&rsquo;s.
        </p>
        {got.t === t && got.error && <p>This company&rsquo;s text did not load. Choose it again to retry.</p>}
        {!d && !got.error && <p className="quiet">Loading…</p>}
        {d?.passages.slice(0, all ? undefined : SHOW).map((p) => (
          <p key={p.id} className={p.kind === "edited" ? undefined : "bar-new"}>
            {p.kind === "edited" ? <Redline before={p.before} after={p.text} /> : p.text}
          </p>
        ))}
        {d && d.passages.length > SHOW && (
          <button className="link" onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${d.passages.length} changed passages`}
          </button>
        )}
      </div>
    </div>
  );
}
