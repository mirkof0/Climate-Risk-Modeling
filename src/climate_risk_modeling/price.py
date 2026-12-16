"""Phase 4: the market price of every cell.

Final formula (v1.2) and parameters copied from notebooks/phase4.ipynb so later phases can reuse them.
The notebook keeps its own copy and does not import this module: if you change a price
parameter or the formula there, change it here too.

The price depends on the phase 1 layers only: it is the same in every year and every scenario,
and it ignores the flood probability. price_layer() loads the layers and runs the formula.
"""
import numpy as np

from climate_risk_modeling.layers import load_layers

# Amenities
P_BASE = 1500      # €/m², price with no amenities, no green and far from the water
A_MAX = 2.5        # how much the price is multiplied in the cell with the most amenities

# Green score
G_MAX = 1.3        # how much the price is multiplied in the greenest cell

# Distance from water
W_MAX = 1.3        # how much the price is multiplied in the first row of cells next to the water
L = 2000           # m, how quickly the value of being near the water fades


def amenities_factor(a, a_top):
    """How much the amenities score a multiplies the price: 1 with no amenities, A_MAX at the highest score a_top."""
    return A_MAX ** (a / a_top)


def green_factor(g, g_top):
    """How much the green score g multiplies the price: 1 with no green, G_MAX at the highest score g_top."""
    return G_MAX ** (g / g_top)


def water_factor(d, d_min):
    """How much the distance from water d (m) multiplies the price: W_MAX in the first row of cells, at d_min, towards 1 far away."""
    return 1 + (W_MAX - 1) * np.exp(-(d - d_min) / L)


def market_price(layers):
    """Market price of each cell in €/m².

    layers: the phase 1 layers, with dims (y, x).

    Returns an xarray DataArray with dims (y, x).
    """
    # The highest scores and the first row of cells next to the water, measured on land
    on_land = layers.where(layers["water"] == 0)
    a_top = float(on_land["amenities"].max())
    g_top = float(on_land["green"].max())
    d_min = float(on_land["dist_water"].min())
    return (P_BASE
            * amenities_factor(layers["amenities"], a_top)
            * green_factor(layers["green"], g_top)
            * water_factor(layers["dist_water"], d_min))


def price_layer():
    """The market price layer in €/m², as an xarray DataArray with dims (y, x).

    Water cells have values too: mask them with layers["water"] == 0 before taking averages or drawing maps.
    """
    price = market_price(load_layers()).rename("market_price")
    price.attrs = dict(units="EUR/m2", description="Market price per m², without flood risk")
    return price
