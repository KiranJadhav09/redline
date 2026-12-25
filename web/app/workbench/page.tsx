import type { Metadata } from "next";
import { Workbench } from "@/components/Workbench";

export const metadata: Metadata = {
  title: "Workbench: test an idea on fifteen years of company reports",
  description: "Pick a change in company risk reports, and see whether trading on it would have made money or was probably luck.",
};

export default function Page() {
  return (
    <>
      <header className="top">
        <a href="../" className="mark">
          Redline
        </a>
        <nav aria-label="Sections">
          <a href="#main">Test</a>
          <a href="#ideas">Your ideas</a>
          <a href="#limits">Limits</a>
        </nav>
      </header>
      <main id="main">
        <section className="bench-head">
          <h1>Test your own idea.</h1>
          <p className="lead">
            Choose a change in companies&rsquo; yearly risk reports and say what should happen next. The test buys one side, shorts the
            other, and charges you for every trade.
          </p>
          <Workbench />
        </section>
        <section id="limits">
          <h2>Before you trust a result.</h2>
          <ul className="limits">
            <li>
              <b>Some companies are missing.</b> The test covers 493 large US companies whose reports we could match. Many that failed or were
              bought are not among them, and that can flatter or hurt a result.
            </li>
            <li>
              <b>Costs are simplified.</b> The trading cost is one flat rate. The fee for borrowing shares to short is not included.
            </li>
            <li>
              <b>The data ends in February 2022.</b> It can test ideas about the past. It can&rsquo;t tell you what to buy today.
            </li>
            <li>
              <b>Words are counted, not understood.</b> &ldquo;We had no cyber attack&rdquo; counts as mentioning a cyber attack.
            </li>
          </ul>
        </section>
      </main>
      <footer>
        <p>
          Sources: <a href="https://huggingface.co/datasets/eloukas/edgar-corpus">EDGAR-CORPUS</a>,{" "}
          <a href="https://www.sec.gov/search-filings/edgar-application-programming-interfaces">SEC filing index</a>,{" "}
          <a href="https://github.com/fja05680/sp500">S&amp;P 500 membership history</a>, monthly returns worked out from{" "}
          <a href="https://huggingface.co/datasets/waylonli/FINSABER-data">FINSABER-data</a> (Apache-2.0),{" "}
          <a href="https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html">Kenneth French data library</a>. The main page uses
          Yahoo Finance prices, so its figures differ slightly.
        </p>
        <p>Research demonstration. Not investment advice, and not connected with any company shown.</p>
      </footer>
    </>
  );
}
