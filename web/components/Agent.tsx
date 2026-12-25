"use client";
import { useState } from "react";
import type { Run, Step } from "@/lib/site";

const NAMES: Record<string, string> = {
  search_changes: "Searched the changes",
  company_change: "Measured one company",
  rank_companies: "Ranked the companies",
  backtest_result: "Read the backtest",
};
const END = {
  answered: "Answer released",
  cannot_answer: "Declined",
  withheld: "Answer withheld: it did not pass the checks",
};

function detail(s: Extract<Step, { type: "tool" }>) {
  const asked = Object.values(s.args).filter(Boolean).join(", ");
  const found = s.found.length ? `${s.found.length} passages` : "figures";
  return `${asked ? `“${asked}”` : "No input"} → ${found}`;
}

/** The steps of one run, then its answer. Used for recordings and for live questions. */
export function Steps({ steps, now }: { steps: Step[]; now?: string }) {
  return (
    <ol className="steps">
      {steps.map((s, i) =>
        s.type === "tool" ? (
          <li key={i}>
            <strong>{NAMES[s.name] ?? s.name}</strong>
            <span>{detail(s)}</span>
          </li>
        ) : (
          <li key={i} className={s.problems.length ? "bad" : "good"}>
            <strong>{s.problems.length ? "Checker rejected the draft" : "Checker passed the draft"}</strong>
            {s.problems.map((p) => (
              <span key={p}>{p}</span>
            ))}
          </li>
        ),
      )}
      {now && (
        <li className="now">
          <strong>{now}</strong>
        </li>
      )}
    </ol>
  );
}

export function Answer({ run: r, children }: { run: Run; children?: React.ReactNode }) {
  return (
    <div className="answer">
      <h3>{(r.status === "answered" && r.answer?.title) || END[r.status]}</h3>
      {r.answer?.claims.map((c, i) => (
        <div key={i} className="claim">
          <p>{c.text}</p>
          {c.quotes?.map((q) => (
            <blockquote key={q.id + q.quote}>
              “{q.quote}” <cite>{r.passages[q.id]}, 2020 report</cite>
            </blockquote>
          ))}
        </div>
      ))}
      {!!r.answer?.to_check?.length && (
        <div className="claim">
          <h4>Check by hand</h4>
          <ul>
            {r.answer.to_check.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      )}
      {children}
    </div>
  );
}

export const removed = (r: Run) => (r.removed ? ` ${r.removed} unsupported ${r.removed === 1 ? "claim was" : "claims were"} removed.` : "");

export function Agent({ runs }: { runs: Run[] }) {
  const [at, setAt] = useState(0);
  const r = runs[at];
  return (
    <div className="agent">
      <div className="questions" role="group" aria-label="Recorded questions">
        {runs.map((x, i) => (
          <button key={x.question} aria-pressed={i === at} onClick={() => setAt(i)}>
            {x.question}
          </button>
        ))}
      </div>
      <div className="run" aria-live="polite">
        <Steps steps={r.steps} />
        <Answer run={r}>
          {!r.correct && <p className="fail">We count this run as a failure. The analyst should have said that its data cannot answer the question.</p>}
          <p className="quiet">
            Recorded run, {Math.round(r.seconds)} seconds.
            {removed(r)}
          </p>
        </Answer>
      </div>
    </div>
  );
}
