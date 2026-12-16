"""Phase 5: the risk-adjusted price, the expected flood loss, the yearly flood cost, the expected growth,
the rental yield and the investment score.

Final formulas (v1.1 for the risk-adjusted price and for the investment score, v1.2 for the growth and the rental yield) and parameters copied from notebooks/phase5.ipynb so later
phases can reuse them. The notebook keeps its own copy and does not import this module: if you change an
investor parameter or a formula there, change it here too.

Every flood result takes one or more slider positions, the year of the purchase and the years the building is kept,
and returns an xarray DataArray with dims (position, y, x). The expected growth comes from its own phase 1 layer and
the rental yield from the market price, so they take no arguments and have dims (y, x). Water cells are empty (NaN).
"""
from functools import lru_cache

import numpy as np
import xarray as xr

from climate_risk_modeling.flood import S, flood_probability
from climate_risk_modeling.layers import load_layers
from climate_risk_modeling.price import price_layer
from climate_risk_modeling.scenarios import HORIZON, scenario

D = 0.25           # share of the building's value lost in one flood
N = 30             # years the investor keeps the building

# Net rental yield (one year of rent, after the running costs), as a share of the value per year: an S curve of the
# market price. The expected growth has no parameters here: it is the growth layer of phase 1
Y_CHEAP = 0.04     # rental yield on the cheapest land
Y_DEAR = 0.02      # rental yield on the most expensive land
P_MID = 2200       # €/m², where the S curve is steepest: about the median price on land
P_WIDTH = 500      # €/m², how gently the S curve turns


@lru_cache(maxsize=1)
def city():
    """The phase 1 layers and the market price on land, loaded once."""
    layers = load_layers()
    return layers, price_layer().where(layers["water"] == 0)


def rain_slope(position):
    """Yearly change of each season's rainfall (mm/season per year), with dims (position, season)."""
    rain = scenario(position)["rainfall"]
    return (rain.sel(year=HORIZON, drop=True) - rain.sel(year=0, drop=True)) / HORIZON


def rain_in(position, year):
    """Rainfall of each season (mm/season) in any year, also after the horizon of the scenarios."""
    return scenario(position)["rainfall"].sel(year=0, drop=True) + rain_slope(position) * year


def adjusted_price(position, year, hold=N):
    """Risk-adjusted price (€/m²) for an investor who buys in the given year and keeps the building for `hold` years:
    closed formula, one factor per season."""
    layers, price = city()
    p_start = flood_probability(layers, rain_in(position, year))
    p_end = flood_probability(layers, rain_in(position, year + hold))
    k = rain_slope(position)

    flat = abs(k) < 1e-11      # zero, or so close to it that rounding errors would spoil the closed formula

    # flat: every year has the same probability
    constant_rain = np.exp(-D * hold * p_start)
    # not flat: the closed formula. Flat seasons divide by 1 to avoid an error, and xr.where drops the result
    changing_rain = ((1 - p_end) / (1 - p_start)) ** (D * S / k.where(~flat, 1))

    kept = xr.where(flat, constant_rain, changing_rain)      # chosen for each season and scenario
    return kept.prod("season") * price


def flood_loss(position, year, hold=N):
    """Expected flood loss (€/m²) for an investor who buys in the given year and keeps the building for `hold` years."""
    price = city()[1]
    return (price - adjusted_price(position, year, hold)).transpose(..., "y", "x")


def flood_cost(position, year, hold=N):
    """Yearly flood cost, as a share of the building's value, for an investor who keeps the building for `hold` years (at least 1)."""
    price = city()[1]
    return 1 - (adjusted_price(position, year, hold) / price) ** (1 / hold)


def growth():
    """Expected growth of the value, as a share of the value per year: the growth layer of phase 1, stored in % a year."""
    layers = city()[0]
    return layers["growth"].where(layers["water"] == 0) / 100


def price_share(price, lo, hi):
    """Where a market price sits on the S curve, from 0 at the price lo to 1 at the price hi."""
    curve = lambda p: 1 / (1 + np.exp(-(p - P_MID) / P_WIDTH))
    return (curve(price) - curve(lo)) / (curve(hi) - curve(lo))


def rental_yield():
    """Net rental yield, as a share of the value per year: Y_CHEAP on the cheapest land, Y_DEAR on the most expensive,
    with an S curve of the market price in between."""
    price = city()[1]
    return Y_CHEAP + (Y_DEAR - Y_CHEAP) * price_share(price, float(price.min()), float(price.max()))


def return_before_floods():
    """Rental yield plus expected growth, as a share of the value per year."""
    return rental_yield() + growth()


def investment_score(position, year, hold=N):
    """Investment score: the return left after the yearly flood cost, as a share of the best return before floods
    in the city, in points (100 = that best return)."""
    best = float(return_before_floods().max())
    return (100 * (return_before_floods() - flood_cost(position, year, hold)) / best).transpose(..., "y", "x")
