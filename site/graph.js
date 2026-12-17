// Section 3: the causal graph. It starts with the features gathered in groups, and every group can be opened.

(() => {
  const { svg, calm } = City;

  // yearly: recomputed every year. The other features are fixed at day 0
  const NODES = {
    scenario: { name: "Scenario", unit: "Seasonal projections", about: "The scenarios proposed by the scientists for the city. Each of them defines a seasonal increase or decrease of rainfall for the future." },
    rainfall: { name: "Rainfall", unit: "mm per season", yearly: true, about: "The rain that falls on the whole city in a summer or a winter, measured in mm/season. An increase in rain causes an increase in flood probability." },
    altitude: { name: "Elevation", unit: "", about: "Elevation (Height above sea level): This layer does not directly influence flood probability. Instead, it serves as the base input used to derive the remaining terrain layers, each capturing a distinct characteristic of the ground." },
    curvature: { name: "Curvature", unit: "m⁻¹", about: "Quantifies the local bending of the terrain surface. Concave features (bowls and depressions) promote water pooling, resulting in higher flood probabilities than convex features (ridges)." },
    height: { name: "Relative elevation", unit: "m", about: "Measures a cell's elevation minus the level of the surrounding water. Higher ground remains safer, while lower-lying areas sit directly in the path of incoming runoff and flooding." },
    distance: { name: "Distance from water", unit: "m", about: "Measures the distance to the nearest water cell." },
    green: { name: "Green score", unit: "from 0 to 1", about: "Measures the abundance of vegetation and green space in the surrounding area. Properties near parks and tree cover gain a modest price premium from buyers." },
    amenities: { name: "Amenities", unit: "score", about: "Measures the shops, public transport and facilities nearby. Places with more amenities have higher market prices." },
    flood: { name: "Flood probability", unit: "chance per year", yearly: true, code: true, about: "The chance of at least one flood in the year, accounting for the differences in rain between the seasons." },
    market: { name: "Market price", unit: "€ per m²", code: true, about: "Estimates the purchase price of buildings, determined by nearby amenities, distance from water, and the presence of surrounding green spaces." },
    adjusted: { name: "Risk-adjusted price", unit: "€ per m²", yearly: true, about: "Represents the market price of a building adjusted for its area’s flood risk. As the probability of flooding increases, the adjusted price decreases accordingly." },
    loss: { name: "Expected flood loss", unit: "€ per m² and %", yearly: true, about: "The market price minus the risk-adjusted price. It corresponds to the value the investor expects to lose to floods while owning the building." },
    cost: { name: "Yearly flood cost", unit: "% of the value per year", yearly: true, about: "The expected flood loss spread over the years of ownership of a building, as a share of its value per year." },
    rent: { name: "Rental yield", unit: "% of the price per year", about: "The rent the investor collects in a year, after the running costs, as a share of the price of the building. It falls as the market price rises, on an S curve from 4% on the cheapest land to 2% on the most expensive." },
    growth: { name: "Expected growth", unit: "% of the value per year", about: "How much the value of a building is expected to rise every year." },
    score: { name: "Investment score", unit: "up to 100", yearly: true, result: true, code: true, about: `The return the investor keeps after floods: the rent plus the expected growth, minus the yearly flood cost. It is the highest for areas with no floods, high expected growth and high rental yield.` },
  };

  // The features computed by a formula of their own (code: true) point to the repository for the details
  const REPO = "https://github.com/mirkof0/Climate-Risk-Modeling";
  const CODE_NOTE = `<p class="graph-code">Details on the implementation can be found on the <a href="${REPO}" target="_blank" rel="noopener">GitHub page</a>.</p>`;

  const GROUPS = {
    rain: { name: "Rainfall scenario", yearly: true, members: ["scenario", "rainfall"] },
    land: { name: "Land and water", members: ["altitude", "curvature", "height", "distance"] },
    place: { name: "Neighbourhood", members: ["green", "amenities"] },
  };

  // [from, to, sign]. "=" means the second is computed from the first, and "=+" or "=-" adds the direction
  const LINKS = [
    ["scenario", "rainfall", ""],
    ["rainfall", "flood", "+"], ["curvature", "flood", "+"], ["height", "flood", "-"], ["distance", "flood", "-"],
    ["altitude", "curvature", "="], ["altitude", "height", "="], ["distance", "height", "="],
    ["distance", "market", "-"], ["green", "market", "+"], ["amenities", "market", "+"],
    ["flood", "adjusted", "-"], ["market", "adjusted", "+"],
    ["adjusted", "loss", "=-"], ["market", "loss", "=+"], ["loss", "cost", "=+"],
    ["cost", "score", "-"], ["rent", "score", "+"], ["growth", "score", "+"],
    ["market", "rent", "-"],
  ];

  // The direction of a group's link, where it holds for the group as a whole.
  // Land and water has none, because its features push in different directions
  const GROUP_SIGNS = { "rain>flood": "+", "place>market": "+" };

  const groupOf = Object.fromEntries(Object.entries(GROUPS).flatMap(([id, g]) => g.members.map(m => [m, id])));
  const open = new Set();
  let picked = null;

  const W = 148, H = 50, WIDE = 1240;
  const root = document.getElementById("graph-svg"), note = document.getElementById("graph-note"), all = document.getElementById("graph-all");

  // The box that stands for a feature: its own, or its group while that is closed
  const shown = id => groupOf[id] && !open.has(groupOf[id]) ? groupOf[id] : id;

  // ---- Where everything goes ----

  function layout() {
    const at = {};
    const land = open.has("land"), place = open.has("place"), rain = open.has("rain");

    // Columns, left to right, stretched over the width of the drawing
    let x = 0;
    const column = { terrain: 0, inputs: land ? (x += 190) : 0 };
    column.middle = x += 250;
    column.adjusted = x += 215;
    column.loss = x += 190;
    column.cost = x += 188;
    const span = WIDE - W - 16, fit = v => 8 + W / 2 + v * span / x;
    for (const key in column) column[key] = fit(column[key]);

    // Rows. The first row of inputs sits under the rainfall, and the others follow it
    const top = 36, first = 136, landRows = land ? [first, first + 84, first + 168] : [first];
    let y = land ? first + 296 : first + 150;
    const placeRows = place ? [y, y + 84] : [y];
    const flood = land ? first + 42 : first, market = place ? y + 42 : y, middle = (flood + market) / 2;

    at.rain = { x: column.middle, y: top };
    at.rainfall = { x: column.middle, y: top };
    at.scenario = { x: column.middle - (rain ? 205 : 0), y: top };
    at.land = { x: column.inputs, y: land ? first + 84 : first };
    const [a, b, c] = land ? landRows : [first, first, first];
    at.altitude = { x: land ? column.terrain : column.inputs, y: land ? first + 42 : first };
    at.curvature = { x: column.inputs, y: a };
    at.height = { x: column.inputs, y: b };
    at.distance = { x: column.inputs, y: c };
    at.place = { x: column.inputs, y: market };
    at.green = { x: column.inputs, y: placeRows[0] };
    at.amenities = { x: column.inputs, y: placeRows.at(-1) };
    at.flood = { x: column.middle, y: flood };
    at.market = { x: column.middle, y: market };
    at.adjusted = { x: column.adjusted, y: middle };
    at.loss = { x: column.loss, y: middle };
    at.cost = { x: column.cost, y: middle };
    // What the building earns, the rental yield and the expected growth one above the other under the market price,
    // and the score beside them, under the yearly flood cost
    const earn = market + 92;
    at.rent = { x: column.loss, y: earn - 36 };
    at.growth = { x: column.loss, y: earn + 36 };
    at.score = { x: column.cost, y: earn };

    for (const id in at) at[id].o = id in GROUPS ? (open.has(id) ? 0 : 1) : shown(id) === id ? 1 : 0;
    at.page = { x: 0, y: Math.max(earn + 36, placeRows.at(-1)) + H / 2 + 14, o: 1 };          // the height of the drawing
    return at;
  }

  // ---- Arrows ----

  const bezier = (p, t) => [0, 1].map(k => (1 - t) ** 3 * p[0][k] + 3 * (1 - t) ** 2 * t * p[1][k] + 3 * (1 - t) * t * t * p[2][k] + t ** 3 * p[3][k]);

  // Where arrows that share a side of a box leave or land, so that they don't overlap
  const PORTS = {
    "curvature>flood": [0, -14], "height>flood": [0, 0], "distance>flood": [-8, 14], "land>flood": [0, 0],
    "distance>market": [8, -15], "land>market": [10, -13], "green>market": [0, 0], "amenities>market": [0, 14],
    "market>adjusted": [-14, 0], "market>loss": [14, 0],
    "altitude>curvature": [-6, 0], "altitude>height": [6, 0],
    "market>rent": [0, 0],
  };
  const UPWARDS = new Set(["market>adjusted", "market>loss"]);          // they land on the bottom of the box
  // They leave from the bottom of the box (shifted sideways by their port) and run under the market price
  const DOWNWARDS = new Set(["market>rent"]);

  function curve(from, to, a, b) {
    const [out, into] = PORTS[`${from}>${to}`] ?? [0, 0];
    if (Math.abs(a.x - b.x) < 30) {                             // one above the other
      const down = b.y > a.y ? 1 : -1, y0 = a.y + down * H / 2, y1 = b.y - down * H / 2;
      return [[a.x, y0], [a.x, y0 + (y1 - y0) / 3], [b.x, y1 - (y1 - y0) / 3], [b.x, y1]];
    }
    if (DOWNWARDS.has(`${from}>${to}`)) {
      const start = [a.x + out, a.y + H / 2], end = [b.x - W / 2, b.y + into];
      return [start, [start[0], end[1]], [start[0] + 40, end[1]], end];
    }
    const start = [a.x + W / 2, a.y + out];
    if (from === "flood" && to === "adjusted") return [start, [b.x - 30, start[1]], [b.x, start[1] + 10], [b.x, b.y - H / 2]];
    if (UPWARDS.has(`${from}>${to}`)) return [start, [b.x - 50, start[1]], [b.x, start[1] + 6], [b.x, b.y + H / 2]];
    const end = [b.x - W / 2, b.y + into], bend = (end[0] - start[0]) * 0.5;
    return [start, [start[0] + bend, start[1]], [end[0] - bend, end[1]], end];
  }

  // ---- Drawing ----

  const frames = svg("g", {}, root), edges = svg("g", {}, root), nodes = svg("g", {}, root);

  // Every link once per pair of boxes it can connect: the features, and the groups that stand for them
  const lines = new Map();
  for (const [from, to, sign] of LINKS) {
    const ends = id => groupOf[id] ? [id, groupOf[id]] : [id];
    for (const a of ends(from)) for (const b of ends(to)) {
      if (a === b || lines.has(`${a}>${b}`)) continue;
      const own = a === from && b === to;
      const kind = own ? sign : GROUP_SIGNS[`${a}>${b}`] ?? (sign.startsWith("=") ? "=" : "");
      const g = svg("g", {}, edges), direction = kind.replace("=", "");
      const path = svg("path", { class: `edge${kind.startsWith("=") ? " computed" : ""}` }, g), arrow = svg("path", { class: "arrow", d: "M0 0L-9 -4.5V4.5z" }, g);
      let badge = null;
      if (direction) {
        badge = svg("g", { class: direction === "-" ? "sign minus" : "sign" }, g);
        svg("circle", { r: 8 }, badge);
        svg("path", { d: direction === "-" ? "M-4 0H4" : "M-4 0H4M0 -4V4" }, badge);
      }
      lines.set(`${a}>${b}`, { from: a, to: b, g, path, arrow, badge });
    }
  }

  const boxes = {};
  for (const [id, node] of [...Object.entries(NODES), ...Object.entries(GROUPS)]) {
    const group = id in GROUPS;
    const g = svg("g", { class: `node${node.yearly ? " yearly" : ""}${node.result ? " result" : ""}`, role: "button", tabindex: 0, "data-node": id }, nodes);
    g.setAttribute("aria-label", group ? `${node.name}, a group of ${node.members.length} features. Open it` : `${node.name}. Read what it does`);
    if (group) for (const shift of [8, 4]) svg("rect", { x: -W / 2 + shift, y: -H / 2 - shift, width: W, height: H, rx: 4 }, g);
    svg("rect", { x: -W / 2, y: -H / 2, width: W, height: H, rx: 4, class: "face" }, g);
    const small = group ? `open ${node.members.length} features` : node.unit;
    svg("text", { y: small ? -2 : 5 }, g, node.name);
    if (small) svg("text", { y: 15, class: "unit" }, g, small);
    boxes[id] = g;
  }

  const hulls = {};
  for (const [id, group] of Object.entries(GROUPS)) {
    const g = svg("g", { class: "frame" }, frames);
    const rect = svg("rect", { rx: 8 }, g);
    const close = svg("g", { class: "frame-close", role: "button", tabindex: 0, "data-close": id, "aria-label": `Close ${group.name}` }, g);
    svg("text", {}, close, `Close ${group.name.toLowerCase()}`);
    hulls[id] = { g, rect, close };
  }

  function draw(at) {
    root.setAttribute("viewBox", `0 0 ${WIDE} ${at.page.y.toFixed(1)}`);
    for (const id in boxes) {
      const { x, y, o } = at[id];
      boxes[id].setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
      boxes[id].setAttribute("opacity", o.toFixed(3));
      boxes[id].style.display = o < 0.01 ? "none" : "";
    }
    for (const { from, to, g, path, arrow, badge } of lines.values()) {
      const a = at[from], b = at[to], o = Math.max(0, Math.min(a.o, b.o) * 2 - 1);
      g.style.display = o < 0.01 ? "none" : "";
      if (o < 0.01) continue;
      g.setAttribute("opacity", o.toFixed(3));
      const p = curve(from, to, a, b), tip = p[3], before = bezier(p, 0.94);
      path.setAttribute("d", `M${p[0]}C${p[1]} ${p[2]} ${tip}`);
      arrow.setAttribute("transform", `translate(${tip}) rotate(${Math.atan2(tip[1] - before[1], tip[0] - before[0]) * 180 / Math.PI})`);
      badge?.setAttribute("transform", `translate(${bezier(p, UPWARDS.has(`${from}>${to}`) ? 0.8 : 0.48)})`);
    }
    for (const [id, { g, rect, close }] of Object.entries(hulls)) {
      const o = 1 - at[id].o, spots = GROUPS[id].members.map(m => at[m]);
      g.style.display = o < 0.01 ? "none" : "";
      g.setAttribute("opacity", o.toFixed(3));
      const below = id === "rain";           // where the name of the frame has room
      const left = Math.min(...spots.map(s => s.x)) - W / 2 - 10, right = Math.max(...spots.map(s => s.x)) + W / 2 + 10;
      const up = Math.min(...spots.map(s => s.y)) - H / 2 - (below ? 8 : 28), down = Math.max(...spots.map(s => s.y)) + H / 2 + (below ? 28 : 10);
      for (const [key, v] of Object.entries({ x: left, y: up, width: right - left, height: down - up })) rect.setAttribute(key, v.toFixed(1));
      close.firstChild.setAttribute("x", (left + 10).toFixed(1));
      close.firstChild.setAttribute("y", (below ? down - 10 : up + 18).toFixed(1));
    }
  }

  // ---- Opening and closing ----

  let current = layout(), frame = 0;

  function move() {
    const from = current, to = layout(), begin = performance.now(), time = calm() ? 1 : 520;
    cancelAnimationFrame(frame);
    const step = now => {
      const t = Math.min((now - begin) / time, 1), s = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      current = Object.fromEntries(Object.keys(to).map(id => [id, Object.fromEntries(["x", "y", "o"].map(k => [k, from[id][k] + (to[id][k] - from[id][k]) * s]))]));
      draw(current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    const full = open.size === Object.keys(GROUPS).length;
    all.textContent = full ? "Show the simple graph" : "Show the full graph";
    all.setAttribute("aria-expanded", full);
  }

  function describe() {
    note.innerHTML = picked ? `<h3>${NODES[picked].name}</h3><p>${NODES[picked].about}</p>${NODES[picked].code ? CODE_NOTE : ""}` : "";
    for (const id in boxes) boxes[id].classList.toggle("picked", id === picked);
  }

  function act(target) {
    const closing = target.closest("[data-close]")?.dataset.close, id = target.closest("[data-node]")?.dataset.node;
    if (closing) {
      open.delete(closing);
      if (picked && groupOf[picked] === closing) picked = null;
      move();
      boxes[closing].style.display = "";
      boxes[closing].focus({ preventScroll: true });
    } else if (id in GROUPS) {
      open.add(id);
      move();
      const first = boxes[GROUPS[id].members[0]];
      first.style.display = "";
      first.focus({ preventScroll: true });
    } else if (id) {
      picked = picked === id ? null : id;
    } else return;
    describe();
  }

  root.addEventListener("click", event => act(event.target));
  root.addEventListener("keydown", event => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    act(event.target);
  });
  all.addEventListener("click", () => {
    if (open.size === Object.keys(GROUPS).length) { open.clear(); if (groupOf[picked]) picked = null; }
    else Object.keys(GROUPS).forEach(id => open.add(id));
    move();
    describe();
  });

  draw(current);
  describe();
})();
