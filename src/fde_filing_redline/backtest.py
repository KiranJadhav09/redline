"""Run docs/research_plan.md. Every figure on the website's results section comes from here."""

import io
import json
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd
import statsmodels.api as sm

RAW, OUT, RES = Path("data/raw"), Path("data/built"), Path("results")
COST = 0.0010  # per unit of turnover, each side
MIN_FIRMS, GROUPS, LAGS = 100, 5, 6
SPLIT, START, END = "2015-01", "2007-01", "2024-12"
SIGNALS = ["redline", "cosine", "jaccard"]


def month_end_prices(px: pd.DataFrame) -> pd.DataFrame:
    """Last price in each month. A share that stops trading keeps its last price for that month."""
    wide = px.pivot_table(index="date", columns="ticker", values="adj", aggfunc="last")
    return wide.resample("ME").last()


def panel(signals: pd.DataFrame, members: pd.DataFrame, px: pd.DataFrame) -> pd.DataFrame:
    """One row per company and month: the latest public filing, and the NEXT month's return."""
    monthly = month_end_prices(px)
    last_day = px.groupby(px.date.dt.to_period("M")).date.max()
    nxt = monthly.shift(-1) / monthly - 1
    signals = signals.assign(filed=pd.to_datetime(signals.filed)).sort_values("filed")
    signals["pair"] = np.arange(len(signals))
    rows = []
    for me in monthly.index:
        close = last_day[me.to_period("M")]
        live = members[
            members.has_prices & (members.start_date <= close)
            & ~(members.end_date <= close)
        ].drop_duplicates("cik")  # fmt: skip
        known = signals[(signals.filed < close) & (signals.filed >= close - pd.Timedelta(days=365))]
        known = known.drop_duplicates("cik", keep="last")
        m = live[["cik", "now"]].merge(known, on="cik")
        m["ret"] = m.now.map(nxt.loc[me]).astype(float)
        m["month"] = (me + pd.offsets.MonthEnd(1)).to_period("M")  # month in which it is earned
        m["ranked_on"] = close
        m = m.dropna(subset=["ret"])
        if len(m):
            rows.append(m)
    p = pd.concat(rows, ignore_index=True)
    size = p.groupby("month").cik.transform("size")
    return p[(size >= MIN_FIRMS) & (p.month >= START) & (p.month <= END)]


def groups(values: pd.Series) -> pd.Series:
    return (values.rank(method="first", pct=True) * GROUPS).apply(np.ceil).astype(int)


def leg(g: pd.DataFrame, k: int) -> pd.Series:
    names = g[g.q == k]
    return pd.Series(1 / len(names), index=names.cik)


def long_short(p: pd.DataFrame, signal: str) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Long the least changed fifth, short the most changed fifth. Returns months and groups."""
    p = p.assign(q=p.groupby("month")[signal].transform(groups))
    held = {1: pd.Series(dtype=float), GROUPS: pd.Series(dtype=float)}
    rows = []
    for month, g in p.groupby("month"):
        r = g.set_index("cik").ret
        out = {"month": month, "firms": len(g)}
        turnover = 0.0
        for k in held:
            w = leg(g, k)
            turnover += w.sub(held[k], fill_value=0).abs().sum()
            grown = w * (1 + r.reindex(w.index))
            held[k] = grown / grown.sum()
            out[k] = (w * r.reindex(w.index)).sum()
        out |= {"gross": out[1] - out[GROUPS], "turnover": turnover}
        out["net"] = out["gross"] - COST * turnover
        rows.append(out)
    return pd.DataFrame(rows).set_index("month"), p.groupby(["month", "q"]).ret.mean().unstack()


def factors() -> pd.DataFrame:
    def read(name):
        raw = zipfile.ZipFile(RAW / f"{name}.zip")
        text = raw.read(raw.namelist()[0]).decode("latin1").splitlines()
        head = next(i for i, x in enumerate(text) if x.startswith(",") and len(x) > 3)
        rows = [x for x in text[head + 1 :] if x[:8].strip().isdigit()]
        d = pd.read_csv(io.StringIO("\n".join([text[head], *rows])), index_col=0)
        d.columns = [c.strip() for c in d.columns]
        d.index = pd.to_datetime(d.index.astype(str))
        return d / 100

    d = read("F-F_Research_Data_5_Factors_2x3_daily_CSV").join(read("F-F_Momentum_Factor_daily_CSV"))
    return (1 + d).groupby(d.index.to_period("M")).prod() - 1


def newey_west(y: pd.Series, x: pd.DataFrame | None = None) -> tuple[float, float, dict]:
    X = np.ones((len(y), 1)) if x is None else sm.add_constant(x.reindex(y.index)).to_numpy()
    fit = sm.OLS(y.to_numpy(), X).fit(cov_type="HAC", cov_kwds={"maxlags": LAGS})
    names = [] if x is None else list(x.columns)
    betas = {n: [float(b), float(t)] for n, b, t in zip(names, fit.params[1:], fit.tvalues[1:], strict=True)}
    return float(fit.params[0]), float(fit.tvalues[0]), betas


def sharpe(r: np.ndarray) -> float:
    return float(np.mean(r) / np.std(r, ddof=1) * 12**0.5)


def bootstrap_sharpe(r: np.ndarray, n: int = 5000, block: int = 12) -> list[float]:
    rng = np.random.default_rng(7)
    starts = rng.integers(0, len(r), (n, -(-len(r) // block)))
    idx = (starts[:, :, None] + np.arange(block)).reshape(n, -1)[:, : len(r)] % len(r)
    s = r[idx]
    return np.quantile(s.mean(1) / s.std(1, ddof=1) * 12**0.5, [0.025, 0.975]).round(3).tolist()


def permutation(p: pd.DataFrame, signal: str, n: int = 1000) -> tuple[float, np.ndarray]:
    """Shuffle the signal between companies that filed in the same year. Before costs."""
    pairs = p.drop_duplicates("pair").sort_values("pair")
    pos = pd.Series(np.arange(len(pairs)), index=pairs.pair)
    values, year = pairs[signal].to_numpy(), pd.to_datetime(pairs.filed).dt.year.to_numpy()
    rng = np.random.default_rng(11)
    draws = np.tile(values, (n + 1, 1))
    for y in np.unique(year):
        at = np.flatnonzero(year == y)
        order = rng.random((n, len(at))).argsort(1)
        draws[1:, at] = values[at][order]
    total = np.zeros(n + 1)
    months = 0
    for _, g in p.groupby("month"):
        s, r = draws[:, pos[g.pair].to_numpy()], g.ret.to_numpy()
        q = np.ceil((s.argsort(1, kind="stable").argsort(1) + 1) / len(r) * GROUPS)
        low, high = q == 1, q == GROUPS
        total += (low * r).sum(1) / low.sum(1) - (high * r).sum(1) / high.sum(1)
        months += 1
    total /= months
    return float((1 + (total[1:] >= total[0]).sum()) / (n + 1)), total


def summarise(ls: pd.DataFrame, q: pd.DataFrame, p: pd.DataFrame, signal: str, fac) -> dict:
    net, x = ls.net, fac[["Mkt-RF", "SMB", "HML", "RMW", "CMA", "Mom"]]
    mean, t, _ = newey_west(net)
    alpha, alpha_t, betas = newey_west(net, x)
    pval, dist = permutation(p, signal)
    se = abs(alpha / alpha_t)
    wealth = (1 + net).cumprod()
    return {
        "months": len(net), "from": str(net.index[0]), "to": str(net.index[-1]),
        "avg_firms": float(ls.firms.mean()),
        "gross_year": float(ls.gross.mean() * 12), "net_year": mean * 12, "net_t": t,
        "alpha_year": alpha * 12, "alpha_t": alpha_t, "betas": betas,
        "smallest_detectable_alpha_year": 2.8 * se * 12,  # 80% power at 5%
        "sharpe": sharpe(net.to_numpy()), "sharpe_95": bootstrap_sharpe(net.to_numpy()),
        "worst_drop": float((wealth / wealth.cummax().clip(lower=1) - 1).min()),
        "turnover_month": float(ls.turnover[1:].mean()),
        "permutation_p": pval, "permutation": (dist * 12).round(5).tolist(),
        "groups_year": (q.mean() * 12).tolist(),
    }  # fmt: skip


def main() -> None:
    RES.mkdir(exist_ok=True)
    signals = pd.read_parquet(OUT / "signals_v2.parquet")  # second run, see the plan
    members, px = pd.read_parquet(OUT / "members.parquet"), pd.read_parquet(OUT / "prices.parquet")
    p, fac = panel(signals, members, px), factors()
    assert (pd.to_datetime(p.filed) < p.ranked_on).all(), "a filing was used before it was public"
    p.to_parquet(OUT / "panel.parquet")

    out, curves = {}, {}
    for s in SIGNALS:
        ls, q = long_short(p, s)
        curves[s] = ls.net
        for era, a, b in (("paper", START, "2014-12"), ("after", SPLIT, END)):
            part = p[(p.month >= a) & (p.month <= b)]
            out[f"{s}_{era}"] = summarise(ls.loc[a:b], q.loc[a:b], part, s, fac)
    main_test = out["redline_after"]
    out["holds_up"] = bool(
        main_test["net_year"] > 0 and main_test["alpha_t"] > 2 and main_test["permutation_p"] < 0.05
    )
    coverage = []
    for y in range(2007, 2025):
        d = pd.Timestamp(y, 6, 30)
        live = members[(members.start_date <= d) & ~(members.end_date <= d)]
        coverage.append({
            "year": y, "members": len(live), "priced": int(live.has_prices.sum()),
            "ranked": int((p.month == f"{y}-07").sum()),
        })  # fmt: skip
    out["coverage"] = coverage
    (RES / "backtest.json").write_text(json.dumps(out, indent=1))
    pd.DataFrame(curves).to_csv(RES / "monthly_returns.csv")
    p.assign(big=p.ret.abs()).nlargest(30, "big")[["month", "now", "ret"]].to_csv(
        RES / "largest_monthly_moves.csv", index=False
    )
    keep = ["months", "avg_firms", "gross_year", "net_year", "net_t", "alpha_year", "alpha_t",
            "sharpe", "sharpe_95", "permutation_p", "turnover_month", "groups_year"]  # fmt: skip
    for k, v in out.items():
        if isinstance(v, dict):
            print(k, {x: np.round(v[x], 3).tolist() for x in keep})
    print("HOLDS UP:", out["holds_up"])
    print(pd.DataFrame(coverage).T.to_string())


if __name__ == "__main__":
    main()
