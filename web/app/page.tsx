import { Agent } from "@/components/Agent";
import { Growth, Luck } from "@/components/Charts";
import { Company } from "@/components/Company";
import { Live } from "@/components/Live";
import { Redline } from "@/components/Redline";
import { Search } from "@/components/Search";
import { month, num, pct, signed, site } from "@/lib/site";

const { hero, counts, backtest, first_run, rag, agents, checker, runs, firms } = site;
const after = backtest.signals.redline_after;
const paper = backtest.signals.redline_paper;
const people = (n: number) => n.toLocaleString("en");
const TESTS = [
  ["redline_paper", "Share of new words", paper],
  ["redline_after", "Share of new words", after],
  ["cosine_after", "Word-count distance", backtest.signals.cosine_after],
  ["jaccard_after", "Vocabulary distance", backtest.signals.jaccard_after],
] as const;
const MODE = { keyword: "Matching words", meaning: "Matching meaning", both: "Both together" };
const DAMAGE: [string, string][] = [
  ["changed number", "A number was changed"],
  ["altered quote", "A word in a quote was changed"],
  ["wrong source", "A quote was pinned on the wrong passage"],
  ["reversed meaning", "The claim was reversed"],
];
const SHOWN = [...runs].sort((a, b) => order(a.kind) - order(b.kind));
function order(kind: string) {
  return ["text", "trap", "number", "none"].indexOf(kind);
}
const picks = ["text", "text", "trap", "number", "none", "none"].reduce<typeof runs>((got, kind) => {
  const next = SHOWN.find((r) => r.kind === kind && r.correct && !got.includes(r));
  return next ? [...got, next] : got;
}, []);
const wrong = runs.findLast((r) => !r.correct && r.kind === "none");
if (wrong) picks.push(wrong);
const priced = backtest.coverage.filter((c) => c.ranked > 0);

export default function Page() {
  return (
    <>
      <header className="top">
        <a href="#main" className="mark">
          Redline
        </a>
        <nav aria-label="Sections">
          <a href="#read">Read</a>
          <a href="#ask">Ask</a>
          <a href="#result">Result</a>
          <a href="workbench/">Workbench</a>
        </nav>
      </header>
      <main id="main">
        <section className="hero">
          <h1>Read only what changed.</h1>
          <p className="lead">
            Every year, companies republish their risks and quietly rewrite a few lines. Redline finds those lines, answers
            questions about them, and tests whether they predict returns.
          </p>
          <div className="paper sheet">
            <Redline before={hero.before} after={hero.text} animate />
          </div>
          <p className="quiet">{hero.company}, annual report for 2020 compared with 2019.</p>
        </section>

        <section id="read">
          <h2>
            {people(counts.words)} words.
            <br />
            Skip the ones you&rsquo;ve read.
          </h2>
          <p className="lead">
            In the typical report for 2020, the year of the pandemic, only {pct(counts.median_share, 0)} of the risk section was new. Pick one of{" "}
            {counts.companies} large US companies to see its changes.
          </p>
          <Company firms={firms} start="DIS" />
        </section>

        <section id="search">
          <h2>Search every change at once.</h2>
          <p className="lead">
            {people(counts.passages)} new or edited passages. The search runs in your browser, so nothing you type leaves your device.
          </p>
          <Search best={rag.shipped} />
        </section>

        <section id="ask">
          <h2>Ask an analyst that has to prove it.</h2>
          <p className="lead">
            A language model plans the work and picks its tools. Then code checks every quote, word for word, and every number, and a
            second pass looks for claims that go too far. What fails is sent back or removed.
          </p>
          <Live />
          <Agent runs={picks} />
        </section>

        <section id="result" className="dark">
          <div>
            <h2>
              Does it make money?
              <span className="verdict">{backtest.holds_up ? "Yes." : "No."}</span>
            </h2>
            <p className="lead">
              A 2020 paper found that companies which rewrite their reports go on to do worse. We bought the fifth that changed least,
              shorted the fifth that changed most, and fixed the pass mark before looking.
            </p>
            <dl className="facts">
              <div>
                <dt>Return a year, after costs</dt>
                <dd>{signed(after.net_year)}</dd>
              </div>
              <div>
                <dt>Alpha t-statistic. The pass mark was 2</dt>
                <dd>{num(after.alpha_t)}</dd>
              </div>
              <div>
                <dt>Chance of doing this well by luck</dt>
                <dd>{pct(after.permutation_p, 0)}</dd>
              </div>
            </dl>
            <p className="quiet">
              {month(after.from)} to {month(after.to)}, the period after the paper&rsquo;s data ends.
            </p>
            {paper.net_year < 0 && (
              <p className="lead">
                It did not work here before 2015 either. From {paper.from.slice(0, 4)} to {paper.to.slice(0, 4)} the pattern ran backwards:
                companies that rewrote the most did better. Our price data misses many companies that failed, which may be part of the reason.
              </p>
            )}
            <div className="charts">
              <Growth curve={backtest.curve} split={after.from} />
              <Luck era={after} />
            </div>
            <div className="scroll">
              <table>
                <caption>Every version we ran</caption>
                <thead>
                  <tr>
                    <th scope="col">Measure of change</th>
                    <th scope="col">Period</th>
                    <th scope="col">Return a year</th>
                    <th scope="col">Alpha a year</th>
                    <th scope="col">t</th>
                    <th scope="col">Luck</th>
                  </tr>
                </thead>
                <tbody>
                  {TESTS.map(([key, name, e]) => (
                    <tr key={key}>
                      <th scope="row">{name}</th>
                      <td>
                        {e.from.slice(0, 4)}–{e.to.slice(0, 4)}
                      </td>
                      <td>{signed(e.net_year)}</td>
                      <td>{signed(e.alpha_year)}</td>
                      <td>{num(e.alpha_t)}</td>
                      <td>{pct(e.permutation_p, 0)}</td>
                    </tr>
                  ))}
                  <tr>
                    <th scope="row">First run, on faulty text</th>
                    <td>
                      {first_run.after.from.slice(0, 4)}–{first_run.after.to.slice(0, 4)}
                    </td>
                    <td>{signed(first_run.after.net_year)}</td>
                    <td>{signed(first_run.after.alpha_year)}</td>
                    <td>{num(first_run.after.alpha_t)}</td>
                    <td>{pct(first_run.after.permutation_p, 0)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section id="try">
          <h2>Now test your own idea.</h2>
          <p className="lead">
            Do companies that start warning about cyber attacks do worse? The workbench tests ideas like that on fifteen years of
            reports, in a second or so, and tells you when a result is probably luck.
          </p>
          <a className="solid go" href="workbench/">
            Open the workbench
          </a>
        </section>

        <section id="method">
          <h2>How we checked our own work.</h2>
          <div className="method">
            <article>
              <h3>The first result was thrown out</h3>
              <p>
                A second copy of the filings showed that the first dataset often held the wrong part of the report. We recorded the change of
                plan, switched to better text, and ran the same test once more. Both results are in the table above.
              </p>
            </article>
            <article>
              <h3>The search</h3>
              <p>
                {rag.questions} questions, each written from one passage among {people(rag.passages)}. How often that passage came back in the
                top five:
              </p>
              <ul className="scores">
                {(["keyword", "meaning", "both"] as const).map((m) => (
                  <li key={m}>
                    <span>{MODE[m]}</span>
                    <b>{pct(rag[m].recall_at_5, 0)}</b>
                  </li>
                ))}
              </ul>
            </article>
            <article>
              <h3>The analyst</h3>
              <p>
                {agents.correct} of {agents.questions} test questions were handled correctly, including {agents.by_kind.none[0]} of{" "}
                {agents.by_kind.none[1]} it should decline. The model is {agents.model}, an open model running on one laptop. A typical answer
                took {Math.round(agents.median_seconds)} seconds.
              </p>
            </article>
            <article>
              <h3>The checker</h3>
              <p>We damaged good answers on purpose. How many it stopped:</p>
              <ul className="scores">
                {DAMAGE.map(([k, label]) => (
                  <li key={k}>
                    <span>{label}</span>
                    <b>
                      {checker[k].stopped} of {checker[k].tested}
                    </b>
                  </li>
                ))}
                <li>
                  <span>Nothing was changed (false alarms)</span>
                  <b>
                    {checker.undamaged.stopped} of {checker.undamaged.tested}
                  </b>
                </li>
              </ul>
            </article>
          </div>
        </section>

        <section id="limits">
          <h2>What this can&rsquo;t tell you.</h2>
          <ul className="limits">
            <li>
              <b>Some companies are missing.</b> Free price data leaves out many that were bought or failed. In {priced[0].year} we could rank{" "}
              {priced[0].ranked} of {priced[0].members} index members, and in {priced[priced.length - 1].year},{" "}
              {priced[priced.length - 1].ranked} of {priced[priced.length - 1].members}.
            </li>
            <li>
              <b>Small effects could hide.</b> This test would reliably notice an alpha of about{" "}
              {pct(after.smallest_detectable_alpha_year, 0)} a year or more. Something smaller could be there.
            </li>
            <li>
              <b>It covers large US companies and yearly reports.</b> The paper also used smaller companies and quarterly reports.
            </li>
            <li>
              <b>The analyst&rsquo;s score comes from its recorded runs.</b> A small model answered those questions on one computer. Live questions,
              when they are switched on, go to a different model that has not been scored. The questions and grading rules were written by
              the same system that built the site, not by an outside reviewer.
            </li>
          </ul>
        </section>
      </main>
      <footer>
        <p>
          Sources: <a href="https://huggingface.co/datasets/eloukas/edgar-corpus">EDGAR-CORPUS</a>,{" "}
          <a href="https://www.sec.gov/search-filings/edgar-application-programming-interfaces">SEC filing index</a>,{" "}
          <a href="https://github.com/fja05680/sp500">S&amp;P 500 membership history</a>,{" "}
          <a href="https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html">Kenneth French data library</a>, Yahoo Finance prices.
          The idea is from Cohen, Malloy and Nguyen, <a href="https://www.nber.org/papers/w25084">Lazy Prices</a>.
        </p>
        <p>Research demonstration. Not investment advice, and not connected with any company shown.</p>
      </footer>
    </>
  );
}
