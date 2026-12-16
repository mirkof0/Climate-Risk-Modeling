"""The data behind the project homepage (index.html).

Runs the model and writes site/data.js, the only place where the page gets its numbers from.
Run it again whenever a layer, a scenario or a parameter changes:

    uv run python -m climate_risk_modeling.homepage

The page is opened as a local file, where the browser can't fetch a .json, so the data is
a small script that sets one global variable, CITY_DATA.
"""
import base64
import json
from pathlib import Path

import numpy as np
from scipy.ndimage import map_coordinates

from climate_risk_modeling import flood
from climate_risk_modeling.investor import D, N, P_MID, P_WIDTH, Y_CHEAP, Y_DEAR, rental_yield, return_before_floods
from climate_risk_modeling.layers import load_layers, river_path
from climate_risk_modeling.price import price_layer
from climate_risk_modeling.scenarios import FOCUS, HORIZON, RAIN_PARAM, SEASON, TODAY

DATA_PATH = Path(__file__).resolve().parents[2] / "site" / "data.js"

# The four hubs, as in notebooks/phase6.ipynb: centre (row, col) and radius in cells
HUBS = {"Commercial District": (150, 150), "Old Town": (216, 66),
        "Uptown": (30, 30), "Industrial Area": (10, 280)}
R_HUB = 25

# The water, as in notebooks/phase1.ipynb: the page draws it as smooth shapes instead of cells
RIVER_ANCHORS = [(0, 80), (80, 130), (230, 120), (270, 270)]     # (row, col) points the river passes through
RIVER_WIDTH = 2                                                  # cells
LAKE_CENTER, LAKE_RADIUS = (270, 270), 50                        # (row, col) and cells

N_NODES = 151      # every map is sampled on 151 x 151 points, from edge to edge of the city


def encode(values, dtype, lo, hi):
    """Pack values between lo and hi into integers of the given type, as base64 text."""
    top = np.iinfo(dtype).max
    packed = np.round(np.clip((values - lo) / (hi - lo), 0, 1) * top).astype(dtype)
    return base64.b64encode(packed.tobytes()).decode()


def sample(layer):
    """The layer read on the N_NODES x N_NODES points, with straight lines between the cell centres."""
    at = np.linspace(0, layer.sizes["x"], N_NODES) - 0.5        # cell centres sit at 0, 1, 2...
    rows, cols = np.meshgrid(at, at, indexing="ij")
    return map_coordinates(layer.values.astype(float), [rows, cols], order=1, mode="nearest")


def homepage_data():
    """Everything the homepage shows, as one dictionary ready for JSON."""
    layers = load_layers()
    land = layers["water"] == 0

    maps = {
        "altitude": layers["altitude"],
        "curvature": layers["curvature"],
        "height_above_water": layers["height_above_water"],
        "dist_water": layers["dist_water"],
        "green": layers["green"],
        "amenities": layers["amenities"],
        "growth": layers["growth"],                              # % a year
        "market_price": price_layer(),
    }

    packed = {}
    for name, layer in maps.items():
        on_land = layer.where(land)                              # the scale is the range on land
        lo, hi = float(on_land.min()), float(on_land.max())
        if name in ("altitude", "dist_water"):
            lo = float(layer.min())                              # these two are lowest on the water itself
        dtype = np.uint16 if name == "altitude" else np.uint8    # altitude becomes a 3D surface, so it needs finer steps
        packed[name] = dict(lo=lo, hi=hi, bits=np.iinfo(dtype).bits, data=encode(sample(layer), dtype, lo, hi))

    rows, cols = np.indices(land.shape)
    hubs = {}
    for name, (row, col) in HUBS.items():
        inside = land & ((rows - row)**2 + (cols - col)**2 <= R_HUB**2)
        average = lambda layer: layer.where(inside).mean(("y", "x"))
        hubs[name] = dict(
            row=row, col=col,
            layers={key: float(average(layer)) for key, layer in maps.items()},
            rental_yield=float(average(rental_yield())),         # share of the value per year
        )

    return dict(
        cells=int(land.sizes["x"]), nodes=N_NODES, cell_size=int(layers.attrs["cell_size_m"]), hub_radius=R_HUB,
        maps=packed,
        river=dict(width=RIVER_WIDTH, path=[[round(float(col), 2), round(float(row), 2)] for row, col in river_path(RIVER_ANCHORS, 240)]),
        lake=dict(col=LAKE_CENTER[1], row=LAKE_CENTER[0], radius=LAKE_RADIUS),
        hubs=hubs,
        horizon=HORIZON,
        rain_today=TODAY,
        rain_change=[{season: float(row[RAIN_PARAM[season]]) for season in SEASON} for _, row in FOCUS.iterrows()],
        # Rental yield: [on the cheapest land, on the most expensive land], as shares of the value per year, with an
        # S curve of the market price in between: steepest at price_mid, turning over price_width (both in €/m²).
        # The cheapest and the most expensive land are the lo and hi of the market price map. The expected growth
        # is a map of its own, in % a year.
        # best_return is the highest return before floods in the city, the 100 of the investment score
        investor=dict(loss_per_flood=D, years=N, rental_yield=[Y_CHEAP, Y_DEAR], price_mid=P_MID, price_width=P_WIDTH,
                      best_return=float(return_before_floods().max())),
        # The flood probability of notebooks/phase3.ipynb: the page computes it from the maps above,
        # so any year can be shown. c_max is the highest curvature on land, the top of its map's scale
        flood=dict(r50=flood.R50, s=float(flood.S), f_max=flood.F_MAX, f_min=flood.F_MIN, w=flood.W,
                   g_max=flood.G_MAX, l=flood.L, k_max=flood.K_MAX),
    )


def write_homepage_data(path=DATA_PATH):
    """Write the data as a script the page can load."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("// Written by src/climate_risk_modeling/homepage.py. Don't edit by hand.\n"
                    f"const CITY_DATA = {json.dumps(homepage_data())};\n", encoding="utf-8")
    return path


if __name__ == "__main__":
    path = write_homepage_data()
    print(f"{path} ({path.stat().st_size / 1024:.0f} KB)")
