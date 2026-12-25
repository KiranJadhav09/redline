"use client";
import { useState, type PointerEvent } from "react";
import { month, pct, type Era } from "@/lib/site";

const W = 500;
const H = 260;
const L = 44;
const R = 12;
const T = 14;
const BASE = H - 28;

export function Growth({ curve, split }: { curve: { month: string; value: number }[]; split?: string }) {
  const [at, setAt] = useState<number | null>(null);
  const values = curve.map((c) => c.value);
  const lo = Math.floor(Math.min(...values, 1) * 10) / 10;
  const hi = Math.ceil(Math.max(...values, 1) * 10) / 10;
  const x = (i: number) => L + ((W - L - R) * i) / (curve.length - 1);
  const y = (v: number) => BASE - ((BASE - T) * (v - lo)) / (hi - lo);
  const cut = split ? curve.findIndex((c) => c.month >= split) : -1;
  const ticks = [lo, 1, hi].filter((v, i, a) => a.indexOf(v) === i);
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((((e.clientX - b.left) / b.width) * W - L) / (W - L - R)) * (curve.length - 1));
    setAt(Math.min(curve.length - 1, Math.max(0, i)));
  };
  const shown = at ?? curve.length - 1;
  return (
    <figure>
      <figcaption>
        Growth of $1 in the strategy, after costs{" "}
        <span className="quiet">
          {month(curve[shown].month)}: ${curve[shown].value.toFixed(2)}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`$1 became $${values[values.length - 1].toFixed(2)}`} onPointerMove={move} onPointerLeave={() => setAt(null)}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v === 1 ? "axis" : "grid"} />
            <text x={L - 8} y={y(v) + 4} textAnchor="end">
              ${v.toFixed(1)}
            </text>
          </g>
        ))}
        {cut > 0 && (
          <>
            <line x1={x(cut)} x2={x(cut)} y1={T} y2={BASE} className="axis" strokeDasharray="2 4" />
            <text x={x(cut) + 8} y={T + 10}>
              After the paper&rsquo;s data
            </text>
          </>
        )}
        <path d={curve.map((c, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(c.value).toFixed(1)}`).join("")} className="line" />
        <circle cx={x(shown)} cy={y(curve[shown].value)} r="4.5" className="dot" />
        <text x={L} y={H - 6}>
          {month(curve[0].month)}
        </text>
        <text x={W - R} y={H - 6} textAnchor="end">
          {month(curve[curve.length - 1].month)}
        </text>
      </svg>
    </figure>
  );
}

export function Luck({ era }: { era: Pick<Era, "histogram" | "actual_gross"> }) {
  const [at, setAt] = useState<number | null>(null);
  const bins = era.histogram;
  const lo = Math.min(bins[0].from, era.actual_gross) - 0.005;
  const hi = Math.max(bins[bins.length - 1].to, era.actual_gross) + 0.005;
  const top = Math.max(...bins.map((b) => b.n));
  const x = (v: number) => L + ((W - L - R) * (v - lo)) / (hi - lo);
  const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5].find((v) => (hi - lo) / v <= 6) ?? 1;
  const marks = Array.from({ length: 13 }, (_, i) => (i - 6) * step);
  const right = x(era.actual_gross) > W * 0.6;
  return (
    <figure>
      <figcaption>
        1,000 tries with the filings shuffled{" "}
        <span className="quiet">
          {at === null ? "Yearly return before costs" : `${pct(bins[at].from)} to ${pct(bins[at].to)}: ${bins[at].n} tries`}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`The real result, ${pct(era.actual_gross)}, against 1,000 shuffled results`} onPointerLeave={() => setAt(null)}>
        {bins.map((b, i) => {
          const h = ((BASE - T - 26) * b.n) / top;
          return (
            <g key={i} onPointerEnter={() => setAt(i)}>
              <rect x={x(b.from)} width={x(b.to) - x(b.from)} y={T} height={BASE - T} fill="transparent" />
              <rect x={x(b.from) + 1} width={x(b.to) - x(b.from) - 2} y={BASE - h} height={h} rx={2} className={i === at ? "bar on" : "bar"} />
            </g>
          );
        })}
        <line x1={L} x2={W - R} y1={BASE} y2={BASE} className="axis" />
        <line x1={x(era.actual_gross)} x2={x(era.actual_gross)} y1={T} y2={BASE} className="real" />
        <text x={x(era.actual_gross) + (right ? -8 : 8)} y={T + 10} textAnchor={right ? "end" : "start"} className="strong">
          The real filings: {pct(era.actual_gross)}
        </text>
        {marks.filter((v) => v > lo + step / 4 && v < hi - step / 4).map((v) => (
          <text key={v} x={x(v)} y={H - 6} textAnchor="middle">
            {pct(v, 0)}
          </text>
        ))}
      </svg>
    </figure>
  );
}
