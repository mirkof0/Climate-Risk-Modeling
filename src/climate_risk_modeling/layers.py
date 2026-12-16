"""Phase 1: the city's spatial layers.

Functions copied from notebooks/phase1.ipynb so later phases can reuse them.
The notebook keeps its own copy and does not import this module.

Arrays are indexed [row, col] = [y, x]: row 0 is the north edge, col 0 the west edge.
"""
from pathlib import Path

import numpy as np
import xarray as xr
from scipy.interpolate import CubicSpline
from scipy.ndimage import binary_erosion, distance_transform_edt, map_coordinates
from scipy.spatial import cKDTree

# Where phase 1 saves its layers: data/phase1_layers.nc in the project folder
LAYERS_PATH = Path(__file__).resolve().parents[2] / "data" / "phase1_layers.nc"


def minmax(arr, lo=0.0, hi=1.0):
    """Rescale arr linearly so its min maps to lo and its max to hi."""
    a_min, a_max = np.nanmin(arr), np.nanmax(arr)
    return lo + (hi - lo) * (arr - a_min) / (a_max - a_min)


def add_gaussian(arr, center, sigma, amplitude=1.0):
    """Return arr plus a 2D Gaussian centred at (row, col).

    center can be one (row, col) tuple or a list of them. With several centres,
    one Gaussian is built at each and their average is added, not their sum,
    so the peak height stays about `amplitude` however many centres you give.
    """
    rows, cols = np.indices(arr.shape)
    centers = np.atleast_2d(np.asarray(center, dtype=float))     # shape (n, 2), also for a single tuple
    g = np.zeros(arr.shape)
    for r0, c0 in centers:
        g += np.exp(-((rows - r0)**2 + (cols - c0)**2) / (2 * sigma**2))
    return arr + amplitude * g / len(centers)


def curvature(alt):
    """Laplacian of altitude (m per cell²): positive in bowls and dips, negative on ridges and hilltops."""
    return sum(np.gradient(np.gradient(alt, axis=i), axis=i) for i in (0, 1))


def disc_mask(shape, center, radius):
    """True on the cells within `radius` cells of `center` (row, col), e.g. a round lake."""
    rows, cols = np.indices(shape)
    return (rows - center[0])**2 + (cols - center[1])**2 <= radius**2


def river_path(anchors, n=2000):
    """Smooth river centre line through the anchor points, as an (n, 2) array of (row, col).

    anchors: the (row, col) points the river passes through, in order.
    """
    pts = np.array(anchors, dtype=float)
    # t = distance travelled along the anchors, so the curve's speed is even
    t = np.r_[0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]
    spline = CubicSpline(t, pts, bc_type="natural")
    return spline(np.linspace(0, t[-1], n))


def river_mask(shape, path, width):
    """True on the cells within width/2 cells of the river centre line `path`."""
    rows, cols = np.indices(shape)
    d, _ = cKDTree(path).query(np.c_[rows.ravel(), cols.ravel()])
    return d.reshape(shape) <= width / 2


def distance_to_water(water, cell_size):
    """Horizontal distance (m) from each cell to the nearest water cell, 0 on water."""
    return distance_transform_edt(~water) * cell_size


def height_above_water(alt, path, river_width, lake, water, p=2, river_step=10, shore_step=3):
    """Height above the surrounding water (m), 0 on the water itself. Stands in for HAND (Height Above Nearest Drainage).

    The water level is an average of the water around the cell, where nearer water counts more.
    Using only the nearest water cell would make the height jump wherever the nearest cell changes.
    Water sources: points along the river centre line (outside the lake) and points on the lake shore,
    each at the terrain altitude where it sits.

    alt: altitude (m). path: river centre line from river_path. river_width: in cells.
    lake, water: boolean masks. p: higher p = the nearest water counts more.
    river_step, shore_step: keep every n-th river or shore point as a source.
    """
    rows, cols = np.indices(alt.shape)
    in_lake = lake[path[:, 0].round().astype(int), path[:, 1].round().astype(int)]
    river_src = path[~in_lake][::river_step]
    shore = lake & ~binary_erosion(lake)                         # lake cells on the edge
    shore_src = np.argwhere(shore)[::shore_step].astype(float)
    src = np.vstack([river_src, shore_src])
    src_level = map_coordinates(alt, src.T, order=1)             # altitude of each source point
    src_halfwidth = np.r_[np.full(len(river_src), river_width / 2), np.zeros(len(shore_src))]

    cells = np.c_[rows.ravel(), cols.ravel()]
    d_src = np.hypot(cells[:, None, 0] - src[None, :, 0], cells[:, None, 1] - src[None, :, 1])
    d_src = np.maximum(d_src - src_halfwidth, 0)                 # distance to the river bank, not its centre line
    weights = 1 / (d_src + 1e-6)**p
    ref_level = ((weights * src_level).sum(1) / weights.sum(1)).reshape(alt.shape)

    hand = alt - ref_level                                       # metres above the surrounding water
    hand[water] = 0                                              # on the water itself
    return hand


def layers_dataset(*, altitude, curvature, lake, river, water, dist_water, height_above_water,
                   green, amenities, cell_size):
    """All phase 1 layers as one xarray Dataset, with units, descriptions and coordinates in metres."""
    n_rows, n_cols = altitude.shape
    # Cell centres in metres: x from the west edge, y from the north edge (the same order as cols and rows)
    x_m = (np.arange(n_cols) + 0.5) * cell_size
    y_m = (np.arange(n_rows) + 0.5) * cell_size

    def layer(arr, units, description):
        return (("y", "x"), arr, dict(units=units, description=description))

    def mask(arr, description):
        # netCDF3 has no boolean type: masks are stored as 0/1 bytes
        return (("y", "x"), arr.astype(np.int8),
                dict(units="1", flag_values=[0, 1], flag_meanings="no yes", description=description))

    return xr.Dataset(
        data_vars=dict(
            altitude=layer(altitude, "m", "Height above sea level"),
            curvature=layer(curvature, "m per cell^2", "Laplacian of altitude: positive in bowls and dips, negative on ridges and hilltops"),
            lake=mask(lake, "Lake cells"),
            river=mask(river, "River cells"),
            water=mask(water, "River or lake cells"),
            dist_water=layer(dist_water, "m", "Horizontal distance to the nearest water cell, 0 on water"),
            height_above_water=layer(height_above_water, "m", "Altitude minus the distance-weighted level of the nearby water (HAND stand-in), 0 on water"),
            green=layer(green, "1", "Green score"),
            amenities=layer(amenities, "1", "Amenities score"),
        ),
        coords=dict(
            x=("x", x_m, dict(units="m", description="Distance of the cell centre from the west edge")),
            y=("y", y_m, dict(units="m", description="Distance of the cell centre from the north edge")),
            col=("x", np.arange(n_cols)),
            row=("y", np.arange(n_rows)),
        ),
        attrs=dict(
            title="Phase 1 input layers of the fictional city",
            cell_size_m=cell_size,
            note="Synthetic data. Arrays are indexed [row, col] = [y, x]; row 0 is the north edge, col 0 the west edge.",
        ),
    )


def save_layers(layers, path=LAYERS_PATH):
    """Save the layers as netCDF3 through scipy, so no extra dependency is needed."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    layers.to_netcdf(path, engine="scipy")
    return path


def load_layers(path=LAYERS_PATH):
    """Load the phase 1 layers into memory. Masks come back as 0/1 bytes, as they were saved."""
    return xr.load_dataset(path, engine="scipy")
