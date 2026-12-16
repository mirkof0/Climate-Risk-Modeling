# Climate Risk Model for a Fictional City

**Project page:** https://mirkof0.github.io/Climate-Risk-Modeling/

A model of flood risk in a made-up city over the next 50 years, and what that risk means for an investor choosing where to buy. The city, its map layers and the climate scenarios are all synthetic. Each layer stands in for a dataset that could be obtained for a real city, so real data could replace it without changing the model.

The work lives in three places: the notebooks build the model step by step, the Python package keeps the final version of each step for reuse, and the homepage presents the results.

## Finding a topic

| Topic | Notebook | Module in `src/climate_risk_modeling/` | Homepage script in `site/` |
|---|---|---|---|
| The city and its input layers | `phase1.ipynb` | `layers.py` | `city.js`, `stack.js`, `intro.js` |
| Climate scenarios and rainfall | `phase2.ipynb` | `scenarios.py` | `flood.js` |
| Flood probability | `phase3.ipynb` | `flood.py` | `flood.js` |
| Market price | `phase4.ipynb` | `price.py` | `city.js` (area cards) |
| Risk-adjusted price, expected flood loss, yearly flood cost, expected growth, rental yield, investment score | `phase5.ipynb` | `investor.py` | `investor.js` |
| The prior over the scenarios, the median, the 95% interval and the expected shortfall | `phase6.ipynb` | `prior.py` | `investor.js` |
| The causal graph of the model | | | `graph.js` |

## Notebooks

`notebooks/` holds one notebook per phase, to be read in order. Each keeps every version of its formulas: a short explanation of why the formula changed, then the code and a plot of its effect. The last version in each notebook is the one the model uses.

- `phase1.ipynb`: the city grid (300 × 300 cells of 100 m) and its layers: elevation, curvature, relative elevation, distance from water, green score, amenities and expected growth. Its last section saves them to `data/phase1_layers.nc`.
- `phase2.ipynb`: the time axis, today's rainfall and the three climate scenarios.
- `phase3.ipynb`: the chance of a flood in every cell, from the rain and three terrain layers.
- `phase4.ipynb`: the market price per m².
- `phase5.ipynb`: the investor's numbers, from the risk-adjusted price to the investment score.
- `phase6.ipynb`: how likely each scenario is (the prior), and how the results are summed up over the possible futures.

## Python package

`src/climate_risk_modeling/` copies the final formulas and parameters of each notebook so later phases and the homepage can reuse them. Each notebook imports the modules of the earlier phases but keeps its own copy of its own phase. The one exception is `phase6.ipynb`, which also imports the prior chart from `prior.py`. When you change a formula or a parameter in a notebook, change it in its module too. The docstring at the top of each module says which notebook and which version it follows.

- `layers.py`, `scenarios.py`, `flood.py`, `price.py`, `investor.py`, `prior.py`: phases 1 to 6.
- `prior_widget.html`: the chart with three draggable circles that sets the prior in `phase6.ipynb`.
- `homepage.py`: runs the whole model and writes `site/data.js`.

## Data

`data/phase1_layers.nc` holds the input layers as an xarray dataset. `phase1.ipynb` writes it, and `layers.py` reads it.

## Homepage

`index.html` is the project page, published with GitHub Pages from the root of `master` at https://mirkof0.github.io/Climate-Risk-Modeling/. Its scripts and styles are in `site/`:

- `data.js`: every number the page shows. `homepage.py` writes it, so don't edit it by hand.
- `common.js`: shared helpers for maps, colours, contour lines and water.
- `intro.js`: the drawings on the summary cards. `cards.js` turns the cards.
- `graph.js`: the causal graph and the description of each box.
- `parts.js`: the tabs of the three parts.
- `city.js`: Part 1, the 3D city and the card of each area.
- `stack.js`: Part 1, the pile of input layers.
- `ground.js`: the 3D ground under the maps of Parts 2 and 3.
- `flood.js`: Part 2, the scenarios and the flood map.
- `investor.js`: Part 3, the investors, the prior, the hub poll, the score map and the rankings.
- `style.css`: the look of the page.

## Running it

The project uses [uv](https://docs.astral.sh/uv/). Install the dependencies with:

```
uv sync
```

Open the notebooks with the project's `.venv` as the kernel.

After you change a layer, a scenario or a parameter, rebuild the homepage data:

```
uv run python -m climate_risk_modeling.homepage
```

To view the homepage, serve the project folder and open http://localhost:8000:

```
uv run python -m http.server 8000
```

The page loads three.js and its font from the internet, so the 3D views need a connection.
