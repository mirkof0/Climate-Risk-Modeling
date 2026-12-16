"""Phase 2: the climate scenarios over time.

Functions and inputs copied from notebooks/phase2.ipynb so later phases can reuse them.
The notebook keeps its own copy and does not import this module: if you change today's
rainfall or the focus scenarios there, change TODAY and FOCUS here too.

The pipeline: slider position -> params_at -> horizon changes -> climate_series ->
city-wide rainfall for every year and season. scenario() runs both steps.
"""
import numpy as np
import pandas as pd
import xarray as xr

HORIZON = 50                           # years: a window that matters to someone who buys today
YEAR = np.arange(HORIZON + 1)          # 0 = today, 50 = end of the horizon
SEASON = ["summer", "winter"]

PARAM = ["rsum", "rwin"]
RAIN_PARAM = {"summer": "rsum", "winter": "rwin"}   # the parameter that changes each season's rainfall

FOCUS_POSITION = [0.0, 0.5, 1.0]       # where scenarios 1, 2, 3 sit on the slider

# Today's rainfall: year 0 of every scenario, in mm/season.
TODAY = {"summer": 150, "winter": 250}

# The three focus scenarios: one row per scenario, one column per change at the horizon.
# Rainfall changes as a fraction of today's rainfall (-0.20 = 20% less).
FOCUS = pd.DataFrame(
    [
        [-0.10, -0.10],   # scenario 1: slightly drier summers and winters
        [ 0.10,  0.30],   # scenario 2: slightly wetter summers, wetter winters
        [ 0.30,  0.50],   # scenario 3: very wet summers, very wet winters
    ],
    index=pd.Index([1, 2, 3], name="scenario"),
    columns=pd.Index(PARAM, name="param"),
    dtype=float,
)


def params_at(position, focus=FOCUS):
    """Returns the parameters at one or more slider positions, interpolating between the focus scenarios.
    Returns an xarray DataArray with dims (position, param).
    """
    position = np.atleast_1d(np.asarray(position, dtype=float))   # one position or many

    # Each parameter moves evenly between the two focus scenarios on either side of the position
    values = np.column_stack([
        np.interp(position, FOCUS_POSITION, focus[p].to_numpy())
        for p in focus.columns
    ])
    return xr.DataArray(
        values,
        dims=("position", "param"),
        coords={"position": position, "param": list(focus.columns)},
    )


def climate_series(params, today=TODAY):
    """City-wide rainfall for each parameter set, year and season.

    params: one or more parameter sets with a `param` dimension (rsum, rwin):
        a row of FOCUS (pandas Series), the whole FOCUS table (DataFrame),
        or an xarray DataArray with any other dimensions.
    today: today's rainfall, like TODAY: today["summer" or "winter"].

    Returns an xarray Dataset with the other dimensions of params, then (year, season):
        rainfall (mm/season).
    """
    if not isinstance(params, xr.DataArray):
        params = xr.DataArray(params)

    # Today's rainfall, one value per season
    rain_today = xr.DataArray([today[s] for s in SEASON], coords={"season": SEASON})

    # Changes at the horizon, one per season
    rain_change = (params.sel(param=[RAIN_PARAM[s] for s in SEASON])
                   .rename(param="season").assign_coords(season=SEASON))

    # How far along the straight line each year is: 0 today, 1 at the horizon
    progress = xr.DataArray(YEAR / HORIZON, dims="year", coords={"year": YEAR})

    series = xr.Dataset(dict(rainfall=rain_today * (1 + progress * rain_change)))
    series["rainfall"].attrs = dict(units="mm/season", description="City-wide rainfall over the season")
    return series.transpose(..., "year", "season")


def scenario(position, focus=FOCUS, today=TODAY):
    """Rainfall series at one or more slider positions.

    position: float or 1-D array between 0 and 1 (0 = scenario 1, 0.5 = scenario 2, 1 = scenario 3).
    focus: the focus-scenario table, like FOCUS.
    today: today's rainfall, like TODAY.

    Returns an xarray Dataset with dims (position, year, season)
    and the variable rainfall (mm/season).
    """
    return climate_series(params_at(position, focus), today)
