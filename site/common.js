// Shared by every drawing on the page: reading the maps, colours, contour lines and water.
// Positions are in cells, x from the west edge (0 to 300) and y from the north edge (0 to 300).

const City = (() => {
  const D = CITY_DATA;
  const N = D.nodes, SIZE = D.cells, STEP = SIZE / (N - 1);

  // ---- Maps ----

  const bytes = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
  const cache = {};

  // A map as real values on the N x N points, with its lowest and highest value on land
  function map(name) {
    return cache[name] ??= (() => {
      const { lo, hi, bits, data } = D.maps[name];
      const raw = bits === 16 ? new Uint16Array(bytes(data).buffer) : bytes(data);
      const top = 2 ** bits - 1;
      return { lo, hi, values: Float32Array.from(raw, v => lo + (hi - lo) * v / top) };
    })();
  }

  // The value of N x N points at any position, with straight lines between the points
  function readGrid(values, x, y) {
    const c = Math.min(Math.max(x / STEP, 0), N - 1.001), r = Math.min(Math.max(y / STEP, 0), N - 1.001);
    const c0 = Math.floor(c), r0 = Math.floor(r), fc = c - c0, fr = r - r0, i = r0 * N + c0;
    return (values[i] * (1 - fc) + values[i + 1] * fc) * (1 - fr) + (values[i + N] * (1 - fc) + values[i + N + 1] * fc) * fr;
  }

  const read = (name, x, y) => readGrid(map(name).values, x, y);

  // The rental yield of notebooks/phase5.ipynb, as a share of the value per year: an S curve of the market price, from
  // rental_yield[0] on the cheapest land to rental_yield[1] on the most expensive (the lo and hi of the price map)
  function rentAt(price) {
    const { rental_yield: [cheap, dear], price_mid: mid, price_width: width } = D.investor, { lo, hi } = map("market_price");
    const curve = p => 1 / (1 + Math.exp(-(p - mid) / width));
    const share = (curve(Math.min(Math.max(price, lo), hi)) - curve(lo)) / (curve(hi) - curve(lo));
    return cheap + (dear - cheap) * share;
  }

  // ---- The input layers, from the top of the pile to the elevation at the bottom ----
  // zero: the value drawn in the neutral colour, for layers that go both ways
  // landOnly: the layer means nothing on the river and the lake, so they are left out of it

  // One scale for every value, from low to high, and one for the layers that go both ways from zero
  const RAMP = ["#1d4a75", "#35618c", "#626998", "#936c95", "#c46c88", "#dd838a", "#eda38f", "#ffc49d"];
  const BELOW = "#5a9ccf", ZERO = "#34454f", ABOVE = "#e58f8f";
  const LAYERS = [
    { id: "growth", name: "Expected growth", ramp: RAMP, landOnly: true, format: v => `${v.toFixed(1)}% a year`,
      holds: "How much the value of a building is expected to rise every year, from the trend of past prices in each area.",
      real: "House price indices by neighbourhood." },
    { id: "amenities", name: "Amenities", ramp: RAMP, landOnly: true, format: v => v.toFixed(2),
      holds: "Measures the shops, public transport and facilities nearby.",
      real: "OpenStreetMap points of interest." },
    { id: "green", name: "Green score", ramp: RAMP, landOnly: true, format: v => v.toFixed(2),
      holds: "Measures the vegetation and green space in the surrounding area.",
      real: "Satellite vegetation index." },
    { id: "dist_water", name: "Distance from water", ramp: RAMP, format: v => v < 1000 ? `${Math.round(v / 10) * 10} m` : `${(v / 1000).toFixed(1)} km`,
      holds: "Measures the distance to the nearest water cell.",
      real: "Water bodies from OpenStreetMap or ESA WorldCover." },
    { id: "height_above_water", name: "Relative elevation", ramp: [BELOW, ZERO, ABOVE], zero: 0, format: v => `${signed(Math.round(v))} m`,
      holds: "Measures a cell's elevation minus the level of the surrounding water. It is negative where the land lies below the nearby water.",
      real: "Computed from an elevation model; also called Height Above Nearest Drainage." },
    { id: "curvature", name: "Curvature", ramp: [ABOVE, ZERO, BELOW], zero: 0, format: v => Math.abs(v) < 0.004 ? "flat" : v > 0 ? "bowl" : "ridge",
      holds: "Quantifies the local bending of the terrain. Water pools in concave bowls, in blue, and runs off convex ridges, in pink.",
      real: "Computed from an elevation model." },
    { id: "altitude", name: "Elevation", ramp: RAMP, format: v => `${Math.round(v)} m`,
      holds: "Height above sea level, the base input for the other terrain layers.",
      real: "Copernicus DEM or a national lidar model." },
  ];

  // The market price is computed from the layers, so it is shown on the area cards and not in the pile
  const PRICE = { id: "market_price", name: "Market price", format: v => `€${Math.round(v / 10) * 10}`.replace(/(\d)(\d{3})$/, "$1,$2") + "/m²" };

  // ---- Numbers as text ----

  const signed = v => v < 0 ? `−${Math.abs(v)}` : `${v}`;

  // ---- Colour ----

  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

  // The colour at t (0 to 1) along a list of colours, as [r, g, b]
  function mixRamp(ramp, t) {
    const s = Math.min(Math.max(t, 0), 1) * (ramp.length - 1), i = Math.min(Math.floor(s), ramp.length - 2);
    const a = rgb(ramp[i]), b = rgb(ramp[i + 1]);
    return a.map((v, k) => v + (b[k] - v) * (s - i));
  }

  // Where a value sits on the colour scale of its layer, from 0 to 1.
  // Layers with a zero keep the neutral colour exactly there.
  function scaleAt(layer, value) {
    const { lo, hi } = map(layer.id);
    if (layer.zero === undefined) return (value - lo) / (hi - lo);
    return value < layer.zero ? 0.5 * (value - lo) / (layer.zero - lo) : 0.5 + 0.5 * (value - layer.zero) / (hi - layer.zero);
  }

  // 256 colours of a ramp, so drawing a whole map doesn't mix colours cell by cell
  function rampTable(ramp) {
    return Array.from({ length: 256 }, (_, i) => mixRamp(ramp, i / 255));
  }

  // ---- Water ----

  // Draws the river and the lake on a 2D canvas where one cell is `scale` pixels
  function drawWater(ctx, scale, colour, width = D.river.width) {
    ctx.save();
    ctx.scale(scale, scale);
    ctx.fillStyle = ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.beginPath();
    D.river.path.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(D.lake.col, D.lake.row, D.lake.radius, 0, 2 * Math.PI);
    ctx.fill();
    ctx.restore();
  }

  const toLake = (x, y) => Math.hypot(x - D.lake.col, y - D.lake.row) - D.lake.radius;
  const toRiver = (x, y) => {
    let best = Infinity;
    for (const [px, py] of D.river.path) best = Math.min(best, (px - x) ** 2 + (py - y) ** 2);
    return Math.sqrt(best) - D.river.width / 2;
  };
  // Distance to the nearest water in cells, below 0 on the water
  const toWater = (x, y) => Math.min(toLake(x, y), toRiver(x, y));

  // ---- Rain and floods, as in notebooks/phase2.ipynb and phase3.ipynb ----

  const SEASONS = ["summer", "winter"];
  const SCENARIO_COLOURS = ["#5a9ccf", "#c46c88", "#ffc49d"];

  // The rain of each season in a year of scenario k (0, 1 or 2), in mm: a straight line from today to the horizon
  const rainAt = (k, year) => Object.fromEntries(SEASONS.map(season =>
    [season, D.rain_today[season] * (1 + D.rain_change[k][season] * year / D.horizon)]));

  // How much each input multiplies the risk
  const F = D.flood;
  const heightFactor = h => F.f_min + (F.f_max - F.f_min) / (1 + (F.f_max - 1) / (1 - F.f_min) * Math.exp(h / F.w));
  const distanceFactor = d => 1 + (F.g_max - 1) * Math.exp(-(((Math.max(d, 1) - 1) / F.l) ** 2));
  const curvatureFactor = c => F.k_max ** (c / map("curvature").hi);
  const seasonFlood = (rain, factor = 1) => 1 / (1 + Math.exp(-(rain - F.r50) / F.s) / factor);

  // The three factors together on every point of the maps, worked out once
  let factors;
  function floodFactors() {
    if (factors) return factors;
    const h = map("height_above_water").values, d = map("dist_water").values, c = map("curvature").values;
    return factors = Float32Array.from(h, (_, i) => heightFactor(h[i]) * distanceFactor(d[i]) * curvatureFactor(c[i]));
  }

  // The chance of at least one flood in the year on every point, for scenario k in a given year
  function floodYear(k, year, into = new Float32Array(N * N)) {
    const rain = rainAt(k, year), all = floodFactors();
    for (let i = 0; i < all.length; i++) into[i] = 1 - SEASONS.reduce((dry, season) => dry * (1 - seasonFlood(rain[season], all[i])), 1);
    return into;
  }

  // ---- Contour lines ----

  // SVG path of the line where N x N values cross a level (marching squares)
  function contour(values, level) {
    let path = "";
    const cut = (a, b) => (level - a) / (b - a);
    for (let r = 0; r < N - 1; r++) {
      for (let c = 0; c < N - 1; c++) {
        const i = r * N + c, nw = values[i], ne = values[i + 1], sw = values[i + N], se = values[i + N + 1];
        const points = [];
        if ((nw > level) !== (ne > level)) points.push([c + cut(nw, ne), r]);
        if ((ne > level) !== (se > level)) points.push([c + 1, r + cut(ne, se)]);
        if ((sw > level) !== (se > level)) points.push([c + cut(sw, se), r + 1]);
        if ((nw > level) !== (sw > level)) points.push([c, r + cut(nw, sw)]);
        for (let k = 0; k + 1 < points.length; k += 2) {
          const [[x1, y1], [x2, y2]] = [points[k], points[k + 1]];
          path += `M${(x1 * STEP).toFixed(1)} ${(y1 * STEP).toFixed(1)}L${(x2 * STEP).toFixed(1)} ${(y2 * STEP).toFixed(1)}`;
        }
      }
    }
    return path;
  }

  // ---- Small helpers ----

  const smooth = (from, to, v) => { const t = Math.min(Math.max((v - from) / (to - from), 0), 1); return t * t * (3 - 2 * t); };
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  // A repeatable random number generator, so the city is the same on every visit
  function dice(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Builds an SVG element
  function svg(tag, attrs = {}, parent, text) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (text !== undefined) el.textContent = text;
    parent?.append(el);
    return el;
  }

  return { D, N, SIZE, STEP, LAYERS, PRICE, RAMP, SEASONS, SCENARIO_COLOURS, rentAt, rainAt, heightFactor, distanceFactor, curvatureFactor, seasonFlood, floodFactors, floodYear, map, read, readGrid, mixRamp, rampTable, scaleAt, drawWater, toLake, toRiver, toWater, contour, signed, smooth, calm, dice, svg };
})();
