"""Phase 6: the prior over the scenarios, and the median, interval and worst futures of every result.

Functions and parameters copied from notebooks/phase6.ipynb so later phases can reuse them. The notebook keeps its
own copy of them: if you change the heights, the interval, the tail or a formula there, change it here too.
It imports only prior_widget(), the chart with the three draggable circles (its page is prior_widget.html).

The pipeline: three heights -> prior (a density over the slider) -> position_at (the positions of the median and of
the interval limits) -> quantiles (a phase 5 result at those positions)
and shortfall (its average over the worst futures).
"""
import json
from pathlib import Path
from uuid import uuid4

import numpy as np
import xarray as xr
from scipy.integrate import cumulative_trapezoid
from scipy.interpolate import CubicSpline

from climate_risk_modeling.investor import N
from climate_risk_modeling.scenarios import FOCUS_POSITION

HEIGHTS = (0.5, 0.5, 0.5)                        # heights of the prior at scenarios 1, 2 and 3, from 0 to 1
INTERVAL = 0.95                                  # share of the futures inside the interval
WORST = 0.05                                     # share of the futures counted as the tail
POSITION = np.linspace(0, 1, 101)                # slider positions used to describe the prior


def prior(heights=HEIGHTS):
    """Probability density of every slider position, from the heights at the three focus scenarios."""
    curve = np.maximum(CubicSpline(FOCUS_POSITION, heights, bc_type="natural")(POSITION), 0)
    return xr.DataArray(curve / np.trapezoid(curve, POSITION), coords={"position": POSITION})


def position_at(share, heights=HEIGHTS):
    """The slider position with the given share of the futures before it."""
    before = cumulative_trapezoid(prior(heights), POSITION, initial=0)
    return np.interp(share, before, POSITION)


def quantiles(result, year, heights=HEIGHTS):
    """Lower limit, median and upper limit of a phase 5 result in every cell, with dims (value, y, x)."""
    shares = [(1 - INTERVAL) / 2, 0.5, (1 + INTERVAL) / 2]
    runs = result(position_at(shares, heights), year)
    # Scores fall along the slider and costs rise: sorting puts the lower limit first in both cases
    return xr.DataArray(np.sort(runs, axis=0), dims=("value", "y", "x"), coords={"value": ["lower", "median", "upper"]})


def shortfall(result, year, heights=HEIGHTS):
    """Average of a phase 5 result over the worst futures, in every cell."""
    shares = 1 - WORST * (np.arange(20) + 0.5) / 20             # the middle of 20 equal shares of the worst futures
    return result(position_at(shares, heights), year).mean("position", skipna=False)


def prior_widget(scores, position, heights=HEIGHTS, interval=INTERVAL, worst=WORST, hold=N,
                 title="Investment score", unit="", digits=1, best=100, span=5):
    """HTML of the chart with the three draggable circles.

    scores: one row per place, {name: array with dims (position,)}, of the score or of another phase 5 result,
    for a purchase today.
    position: the slider positions of the rows.
    hold: the holding period the scores were computed with, in years. The chart only displays it.
    title, unit, digits: how the result is written.
    best: the value where floods cost nothing. The scale starts there and covers at least `span`.
    """
    data = dict(position=[round(float(x), 6) for x in position],
                scores={name: np.round(np.asarray(table, dtype=float), digits + 2).tolist() for name, table in scores.items()},
                heights=list(heights), interval=interval, worst=worst, hold=hold,
                title=title, unit=unit, digits=digits, best=best, span=span,
                names=["Scenario 1", "Scenario 2", "Scenario 3"])
    page = Path(__file__).with_name("prior_widget.html").read_text(encoding="utf-8")
    return page.replace("__ID__", f"prior-{uuid4().hex[:8]}").replace("__DATA__", json.dumps(data))
