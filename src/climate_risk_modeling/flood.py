"""Phase 3: the flood probability of every cell.

Final formula (v1.4) and parameters copied from notebooks/phase3.ipynb so later phases can reuse them.
The notebook keeps its own copy and does not import this module: if you change a flood
parameter or the formula there, change it here too.

The pipeline: phase 1 layers + phase 2 rainfall -> flood_probability (one value per season)
-> year_probability (at least one flood in the year). flood_layer() runs all the steps.
"""
import numpy as np
import xarray as xr

from climate_risk_modeling.layers import load_layers
from climate_risk_modeling.scenarios import TODAY, scenario

# Rainfall
R50 = 550          # mm/season, rain at which a flood event is 50/50
P_TODAY = 0.012    # flood probability of today's winter (the wetter season)
R_TODAY = TODAY["winter"]                        # mm/season, rain of today's winter
S = (R50 - R_TODAY) / np.log(1 / P_TODAY - 1)    # mm/season, softness of the threshold

# Height above water
F_MAX = 1.5        # the most that low ground can multiply the risk
F_MIN = 0.5        # the least that high ground can multiply the risk
W = 10             # m, how quickly height above water matters

# Distance from water
G_MAX = 2          # how much the risk is multiplied right next to the water
L = 800            # m, how far the effect of the water reaches

# Curvature
K_MAX = 1.3        # how much the risk is multiplied in the deepest bowl, the city centre


def height_factor(h):
    """How much the height above water h (m) multiplies the flood risk: 1 at 0, up to F_MAX below, down to F_MIN above."""
    return F_MIN + (F_MAX - F_MIN) / (1 + (F_MAX - 1) / (1 - F_MIN) * np.exp(h / W))


def distance_factor(d):
    """How much the distance from water d (m) multiplies the flood risk: G_MAX at 1 m, towards 1 far away."""
    d = np.maximum(d, 1)                         # the water itself (0 m) counts as 1 m
    return 1 + (G_MAX - 1) * np.exp(-((d - 1) / L)**2)


def curvature_factor(c, c_max):
    """How much the curvature c (m per cell²) multiplies the flood risk: 1 on flat ground, K_MAX at c_max, below 1 on hilltops."""
    return K_MAX ** (c / c_max)


def flood_probability(layers, rainfall):
    """Chance that each cell floods in a season, from 0 to 1.

    layers: the phase 1 layers, with dims (y, x).
    rainfall: DataArray in mm/season, with a season dimension and any others.

    Returns an xarray DataArray with the dims of rainfall, then (y, x).
    """
    # The curvature of the deepest bowl on land, measured on the layer
    c_max = float(layers["curvature"].where(layers["water"] == 0).max())
    factor = (height_factor(layers["height_above_water"])
              * distance_factor(layers["dist_water"])
              * curvature_factor(layers["curvature"], c_max))
    return 1 / (1 + np.exp(-(rainfall - R50) / S) / factor)


def year_probability(p):
    """Chance of a flood in at least one season of the year, from the probability p of each season."""
    return 1 - (1 - p).prod("season")


def flood_layer(position, year):
    """The flood layer at one or more slider positions and years.

    position: float or 1-D array between 0 and 1 (0 = scenario 1, 0.5 = scenario 2, 1 = scenario 3).
    year: integer or list of integers between 0 (today) and HORIZON (50). Every year adds a full map per
        position and season, so ask only for the years you need.

    Returns an xarray Dataset:
        flood_season: chance of a flood in each season, dims (position, [year], season, y, x)
        flood_year: chance of at least one flood in the year, dims (position, [year], y, x)
    Water cells have values too: mask them with layers["water"] == 0 before taking averages or drawing maps.
    """
    rainfall = scenario(position)["rainfall"].sel(year=year)
    season = flood_probability(load_layers(), rainfall)
    flood = xr.Dataset(dict(flood_season=season, flood_year=year_probability(season)))
    flood["flood_season"].attrs = dict(units="1", description="Chance of a flood in the season")
    flood["flood_year"].attrs = dict(units="1", description="Chance of at least one flood in the year")
    return flood
