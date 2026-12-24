import numpy as np
import pandas as pd
import pytest

from fde_filing_redline.backtest import long_short, panel, permutation


@pytest.fixture(scope="module")
def world():
    """150 invented companies with random prices and one filing a year."""
    rng = np.random.default_rng(0)
    days = pd.bdate_range("2008-01-01", "2012-12-31")
    n = 150
    paths = 100 * np.exp(np.cumsum(rng.normal(0.0003, 0.015, (len(days), n)), axis=0))
    names = [f"T{i}" for i in range(n)]
    px = pd.DataFrame(paths, index=days, columns=names).rename_axis("date").reset_index()
    px = px.melt("date", var_name="ticker", value_name="adj")
    members = pd.DataFrame(
        {
            "cik": names,
            "now": names,
            "start_date": pd.Timestamp("2000-01-01"),
            "end_date": pd.NaT,
            "has_prices": True,
        }  # fmt: skip
    )
    filed = [
        (c, pd.Timestamp(y, 2, 1) + pd.Timedelta(days=int(d)))
        for y in range(2008, 2013)
        for c, d in zip(names, rng.integers(0, 50, n), strict=True)
    ]
    sig = pd.DataFrame(filed, columns=["cik", "filed"])
    sig["redline"] = rng.random(len(sig))
    return sig, members, px


@pytest.fixture(scope="module")
def base(world):
    return panel(*world)


def test_no_filing_is_used_before_it_is_public(base):
    p = base
    assert (p.filed < p.ranked_on).all()
    assert (p.ranked_on < p.month.dt.start_time).all()


def test_future_prices_do_not_change_past_rankings(world, base):
    sig, members, px = world
    cut = pd.Timestamp("2010-06-30")
    changed = px.assign(adj=np.where(px.date > cut, px.adj * 3, px.adj))
    a, b = base, panel(sig, members, changed)
    early = lambda d: d[d.month <= "2010-06"][["cik", "month", "redline", "ret"]].reset_index(drop=True)  # noqa: E731
    pd.testing.assert_frame_equal(early(a), early(b))


def test_cheating_signal_wins_and_random_signal_does_not(base):
    p = base
    cheat, _ = long_short(p.assign(cheat=-p.ret), "cheat")
    fair, _ = long_short(p, "redline")
    assert cheat.net.mean() * 12 > 1
    assert abs(fair.gross.mean() * 12) < 0.08


def test_permutation_is_calm_for_noise_and_loud_for_an_effect(base):
    p = base
    assert permutation(p, "redline", 200)[0] > 0.02
    planted = p.assign(ret=p.ret - 0.03 * (p.redline - 0.5))
    assert permutation(planted, "redline", 200)[0] < 0.01


def test_costs_reduce_returns(base):
    ls, _ = long_short(base, "redline")
    assert (ls.net <= ls.gross).all() and ls.turnover.iloc[0] == pytest.approx(2)
