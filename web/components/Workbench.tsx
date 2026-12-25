"use client";
import { useEffect, useRef, useState } from "react";
import { Growth, Luck } from "@/components/Charts";
import { lookUp, run, TooFew, type Era, type Idea, type Panel, type Result, type Words } from "@/lib/engine";
import { bar, COSTS, csv, describe, fromLink, loadIdeas, note, passes, same, saveIdeas, START, tidy, toLink, YEARS, type Tried } from "@/lib/ideas";
import { month, num, pct, signed } from "@/lib/site";

const EXAMPLES: [string, Idea][] = [
  ["The published idea", START],
  ["Cyber attacks", { ...START, signal: "words", words: "cyber attack, hacker, data breach" }],
  ["Tariffs", { ...START, signal: "words", words: "tariff, trade war" }],
  ["Longer reports", { ...START, signal: "longer" }],
];
const SIGNALS: [Idea["signal"], string][] = [
  ["redline", "How much was rewritten"],
  ["longer", "How much longer it got"],
  ["words", "Words that were added"],
];
const MOST = { redline: "Companies that rewrote the most", longer: "Companies whose reports grew the most", words: "Companies that added these words" };
const VALUE = { redline: "New words", longer: "Longer by", words: "Added mentions" };
const MIN_INDUSTRY = 50;

const get = async (f: string): Promise<never> => {
  const r = await fetch(`../d/${f}`);
  if (!r.ok) throw new Error(`${f} did not load`);
  return (await r.json()) as never;
};
let panel: Promise<Panel> | null = null;
const loadPanel = () =>
  (panel ??= (get("panel.json") as Promise<Panel>).catch((e) => {
    panel = null;
    throw e;
  }));

function save(name: string, text: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function Workbench() {
  const [idea, setIdea] = useState<Idea>(START);
  const [industries, setIndustries] = useState<string[]>([]);
  const [shown, setShown] = useState<{ idea: Idea; result: Result } | null>(null);
  const [found, setFound] = useState<Words>([]);
  const [log, setLog] = useState<Tried[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [problem, setProblem] = useState("");
  const [recent, setRecent] = useState<Idea | null>(null); // words too new for the first years
  const [copied, setCopied] = useState(false);
  const outcome = useRef<HTMLElement>(null);

  useEffect(() => {
    // Saved ideas and links exist only in the browser, so they are read after the page appears
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLog(loadIdeas());
    const linked = fromLink(location.hash.slice(1));
    if (linked) setIdea(linked);
    loadPanel().then(
      (p) => {
        const count = p.industries.map((_, i) => p.firms.filter((f) => f[1] === i).length);
        setIndustries(p.industries.filter((_, i) => count[i] >= MIN_INDUSTRY));
      },
      () => {},
    );
  }, []);

  const set = (change: Partial<Idea>) => setIdea({ ...idea, ...change });

  async function test(asked: Idea, era: Era) {
    const clean = tidy(asked);
    setProblem("");
    setRecent(null);
    setCopied(false);
    if (clean.signal === "words" && !clean.words) {
      setFound([]);
      setProblem("Type at least one word to look for.");
      return;
    }
    setBusy(0);
    try {
      const p = await loadPanel();
      if (clean.industry && !p.industries.includes(clean.industry)) clean.industry = "";
      let added: Float64Array | null = null;
      if (clean.signal === "words") {
        const w = await lookUp(p, clean.words, (i) => get(`words/${i}.json`));
        setFound(w.found);
        if (!w.found.some((x) => x.reports)) {
          setProblem("None of these words were added by enough reports. Try a more common word.");
          return;
        }
        added = w.added;
      } else setFound([]);
      const result = await run(p, clean, era, added, setBusy, () => new Promise((r) => setTimeout(r)));
      setShown({ idea: clean, result });
      const mine = { net: result.net, alphaT: result.alphaT, luck: result.luck };
      const next = log.some((x) => same(x.idea, clean)) ? log.map((x) => (same(x.idea, clean) ? { ...x, [era]: mine } : x)) : [...log, { idea: clean, [era]: mine }];
      setLog(next);
      saveIdeas(next);
      history.replaceState(null, "", `#${toLink(clean)}`);
      requestAnimationFrame(() => outcome.current?.focus({ preventScroll: true }));
      requestAnimationFrame(() => outcome.current?.scrollIntoView());
    } catch (e) {
      if (e instanceof TooFew) {
        const words = clean.signal === "words";
        if (words && era === "explore") setRecent(clean);
        setProblem(
          words
            ? `Too few companies added these words in ${YEARS[era]}. Add more words${era === "explore" ? `, or if the topic is newer, go straight to ${YEARS.confirm}` : ""}.`
            : `Too few companies to test this in ${YEARS[era]}. Compare halves, or choose all companies.`,
        );
      } else {
        console.error(e);
        setProblem("The data did not load. Check your connection and test again.");
      }
    } finally {
      setBusy(null);
    }
  }

  const tries = (era: Era) => log.filter((x) => x[era]).length;
  const r = shown?.result;
  const n = r ? tries(r.era) : 0;
  const ok = r ? passes(r, n) : false;
  const verdict = !r ? "" : r.era === "explore" ? (ok ? "Promising." : "No.") : ok ? "It held up." : "It didn’t hold up.";
  const value = (v: number) => (shown?.idea.signal === "words" ? v.toLocaleString("en") : pct(v, 0));
  const file = shown ? `redline-${shown.idea.signal}-${shown.result.era}` : "";

  return (
    <div className="bench">
      <div className="chips">
        <span className="quiet">Start from</span>
        {EXAMPLES.map(([name, x]) => (
          <button key={name} onClick={() => setIdea(x)}>
            {name}
          </button>
        ))}
      </div>
      <form
        className="idea"
        onSubmit={(e) => {
          e.preventDefault();
          test(idea, "explore");
        }}
      >
        <fieldset>
          <legend>What changed in the report?</legend>
          <div className="choices">
            {SIGNALS.map(([k, label]) => (
              <label key={k} className={idea.signal === k ? "on" : ""}>
                <input type="radio" name="signal" className="sr" checked={idea.signal === k} onChange={() => set({ signal: k })} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        {idea.signal === "words" && (
          <div>
            <label htmlFor="words" className="label">
              Words or two-word phrases, separated by commas
            </label>
            <input id="words" type="text" value={idea.words} maxLength={300} onChange={(e) => set({ words: e.target.value })} placeholder="cyber attack, hacker" autoComplete="off" />
            {found.length > 0 && (
              <p className="quiet found">
                {found.map((f) => (
                  <span key={f.asked} className={f.problem ? "none" : ""}>
                    {f.asked}: {f.problem === "long" ? "use one or two words" : f.problem ? "too rare to test" : `added in ${f.reports.toLocaleString("en")} reports`}
                  </span>
                ))}
              </p>
            )}
          </div>
        )}
        <fieldset>
          <legend>{MOST[idea.signal]} will do</legend>
          <div className="choices">
            {(["worse", "better"] as const).map((k) => (
              <label key={k} className={idea.expect === k ? "on" : ""}>
                <input type="radio" name="expect" className="sr" checked={idea.expect === k} onChange={() => set({ expect: k })} />
                {k === "worse" ? "Worse than the others" : "Better than the others"}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="fields">
          <div>
            <label htmlFor="industry" className="label">
              Companies
            </label>
            <select id="industry" value={idea.industry} onChange={(e) => set({ industry: e.target.value })}>
              <option value="">All companies</option>
              {industries.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          {idea.signal !== "words" && (
            <div>
              <label htmlFor="groups" className="label">
                Compare
              </label>
              <select id="groups" value={idea.groups} onChange={(e) => set({ groups: Number(e.target.value) as Idea["groups"] })}>
                <option value={5}>Top and bottom fifth</option>
                <option value={3}>Top and bottom third</option>
                <option value={2}>Top and bottom half</option>
              </select>
            </div>
          )}
          <div>
            <label htmlFor="cost" className="label">
              Cost of each trade
            </label>
            <select id="cost" value={idea.cost} onChange={(e) => set({ cost: Number(e.target.value) })}>
              {COSTS.map((c) => (
                <option key={c} value={c}>
                  {c ? `${(c / 100).toFixed(2)}%` : "Free"}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button className="solid" disabled={busy !== null}>
          Test on {YEARS.explore}
        </button>
        {recent && busy === null && (
          <button type="button" className="link" onClick={() => test(recent, "confirm")}>
            Test on {YEARS.confirm} instead
          </button>
        )}
        <p className="quiet" role="status">
          {busy !== null ? `Testing. ${Math.round(busy * 100)}% done.` : problem || "The test runs in your browser and takes a second or two."}
        </p>
      </form>

      {shown && r && (
        <section id="outcome" className="dark" ref={outcome} tabIndex={-1} aria-label="Result">
          <div>
            <p className="quiet">
              {month(r.from)} to {month(r.to)}
              {r.era === "confirm" && ", the years kept aside"}
            </p>
            <h2>{verdict}</h2>
            <p className="lead">{describe(shown.idea)}</p>
            <dl className="facts">
              <div>
                <dt>Return a year, after costs. Needs to be above 0</dt>
                <dd>{signed(r.net)}</dd>
              </div>
              <div>
                <dt>Alpha t-statistic. Needs to be above 2</dt>
                <dd>{num(r.alphaT)}</dd>
              </div>
              <div>
                <dt>Chance of doing this well by luck. Needs to be below {pct(bar(n))}</dt>
                <dd>{pct(r.luck)}</dd>
              </div>
            </dl>
            {n > 1 && (
              <p className="quiet">
                You have tested {n} ideas on these years. The more you test, the likelier one looks good by luck, so the last limit gets
                stricter: 5% divided by {n}.
              </p>
            )}
            {r.invested < r.months && (
              <p className="quiet">
                In {r.months - r.invested} of {r.months} months one side had fewer than 10 companies, so nothing was held.
              </p>
            )}
            <div className="charts">
              <Growth curve={r.curve} />
              <Luck era={{ histogram: r.histogram, actual_gross: r.gross }} />
            </div>
            <div className="confirm">
              {r.era === "explore" ? (
                <>
                  <p className="quiet">
                    The years {YEARS.confirm} are kept aside. An idea that only works on the years you tried it on is not worth much, so use
                    these once, when you have settled on it.
                  </p>
                  <button className="light" disabled={busy !== null} onClick={() => test(shown.idea, "confirm")}>
                    Check it on {YEARS.confirm}
                  </button>
                </>
              ) : (
                <p className="quiet">
                  This was the real check. Changing the idea now and checking again would make these years less trustworthy, so each extra check
                  raises the bar.
                </p>
              )}
            </div>
            <div className="pair">
              <div className="scroll">
                <table>
                  <caption>Each group</caption>
                  <thead>
                    <tr>
                      <th scope="col">Group</th>
                      <th scope="col">Companies</th>
                      <th scope="col">Return a year</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.averages.map((g) => (
                      <tr key={g.name}>
                        <th scope="row">{g.name}</th>
                        <td>{Math.round(g.size)}</td>
                        <td>{signed(g.year)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="scroll">
                <table>
                  <caption>What else explains it</caption>
                  <thead>
                    <tr>
                      <th scope="col">Factor</th>
                      <th scope="col">Exposure</th>
                      <th scope="col">t</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.betas.map((b) => (
                      <tr key={b.name}>
                        <th scope="row">{b.name}</th>
                        <td>{num(b.beta)}</td>
                        <td>{num(b.t)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="scroll">
                <table>
                  <caption>More numbers</caption>
                  <tbody>
                    {[
                      ["Alpha a year", signed(r.alpha)],
                      ["Smallest alpha this test would reliably notice", pct(r.detectable)],
                      ["Sharpe ratio", num(r.sharpe)],
                      ["Worst fall", pct(r.worst)],
                      ["Traded each month, both sides", pct(r.turnover, 0)],
                    ].map(([k, v]) => (
                      <tr key={k}>
                        <th scope="row">{k}</th>
                        <td>{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="scroll">
                <table>
                  <caption>Reports that changed most</caption>
                  <thead>
                    <tr>
                      <th scope="col">Company</th>
                      <th scope="col">Filed</th>
                      <th scope="col">{VALUE[shown.idea.signal]}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.examples.map((x) => (
                      <tr key={x.company + x.filed}>
                        <th scope="row">{x.company}</th>
                        <td>{month(x.filed)}</td>
                        <td>{value(x.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="tools">
              <button className="link" onClick={() => save(`${file}.md`, note(shown.idea, r, n), "text/markdown")}>
                Download a research note
              </button>
              <button className="link" onClick={() => save(`${file}.csv`, csv(r), "text/csv")}>
                Download monthly returns
              </button>
              <button className="link" onClick={() => navigator.clipboard.writeText(location.href).then(() => setCopied(true), () => setProblem("The link could not be copied. Copy it from the address bar."))}>
                {copied ? "Link copied" : "Copy a link to this idea"}
              </button>
            </div>
          </div>
        </section>
      )}

      <div id="ideas" className="log">
        <h2>Your ideas.</h2>
        {log.length === 0 ? (
          <p className="lead">Every idea you test is listed here, including the ones that fail. The list stays in this browser.</p>
        ) : (
          <>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Idea</th>
                    <th scope="col">{YEARS.explore}</th>
                    <th scope="col">Luck</th>
                    <th scope="col">{YEARS.confirm}</th>
                    <th scope="col">Luck</th>
                  </tr>
                </thead>
                <tbody>
                  {log.map((x) => (
                    <tr key={toLink(x.idea)}>
                      <th scope="row">
                        <button className="link" onClick={() => { setIdea(x.idea); scrollTo({ top: 0 }); }}>
                          {describe(x.idea)}
                        </button>
                      </th>
                      {(["explore", "confirm"] as const).flatMap((e) => [
                        <td key={e}>{x[e] ? signed(x[e].net) : "–"}</td>,
                        <td key={`${e}-luck`}>{x[e] ? pct(x[e].luck) : "–"}</td>,
                      ])}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              className="link"
              onClick={() => {
                setLog([]);
                saveIdeas([]);
              }}
            >
              Clear the list
            </button>
          </>
        )}
      </div>
    </div>
  );
}
