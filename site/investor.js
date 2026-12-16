// Part 3: the investor's view. On the left, three circles say how likely each scenario is (the prior of
// notebooks/phase6.ipynb); on the right, the ground of the city in 3D, coloured by the investment score of a building
// bought today and kept for the holding period: the median of the futures, or their average over the worst 5%.
// The score is worked out here, with the closed formula of notebooks/phase5.ipynb and the flood formula in common.js.

(() => {
  const { D, N, RAMP, SEASONS, SCENARIO_COLOURS, rentAt, seasonFlood, floodFactors, map, rampTable, svg, calm, LAND: land, around, groundMap } = City;
  const { loss_per_flood: LOSS, best_return: BEST } = D.investor;
  const HOLDS = [1, 50];                                        // the shortest and the longest holding period on the slider

  const INTERVAL = 0.95, WORST = 0.05;                          // as in notebooks/phase6.ipynb
  const START = [0.5, 0.5, 0.5];                                // equal heights: every position on the slider is equally likely
  const FOCUS = [0, 0.5, 1];                                    // where scenarios 1, 2 and 3 sit on the slider
  const state = { heights: [...START], view: "median", hold: D.investor.years };

  // ---- The investment score of every point, for one position on the scenario slider ----

  // Rent plus growth before floods: the rent is an S curve of the market price, the growth is its own map in % a year
  const price = map("market_price"), growth = map("growth");
  const before = Float32Array.from(price.values, (p, i) => rentAt(p) + growth.values[i] / 100);

  // The change of each season's rain at the horizon, at any position: it moves evenly between neighbouring scenarios
  const changeAt = (x, season) => {
    const k = Math.min(Math.floor(x * 2), 1), t = (x - FOCUS[k]) / 0.5;
    return D.rain_change[k][season] * (1 - t) + D.rain_change[k + 1][season] * t;
  };

  // hold: the years the investor keeps the building. cells: only these points, when the whole map is not needed
  function scoreMap(x, into = new Float32Array(N * N), hold = state.hold, cells = null) {
    const factor = floodFactors();
    const seasons = SEASONS.map(season => {
      const today = D.rain_today[season], slope = today * changeAt(x, season) / D.horizon;   // mm a season, and mm more every year
      return { start: today, end: today + slope * hold, slope, flat: Math.abs(slope) < 1e-11 };
    });
    const count = cells ? cells.length : into.length;
    for (let n = 0; n < count; n++) {
      const i = cells ? cells[n] : n;
      if (!land[i]) { into[i] = NaN; continue; }
      let kept = 1;                                             // share of the price left after the floods of the holding period
      for (const { start, end, slope, flat } of seasons) {
        const p0 = seasonFlood(start, factor[i]), p1 = seasonFlood(end, factor[i]);
        kept *= flat ? Math.exp(-LOSS * hold * p0) : ((1 - p1) / (1 - p0)) ** (LOSS * D.flood.s / slope);
      }
      const cost = 1 - kept ** (1 / hold);                      // yearly flood cost
      into[i] = 100 * (before[i] - cost) / BEST;
    }
    return into;
  }

  const average = values => { let sum = 0, count = 0; for (let i = 0; i < values.length; i++) if (land[i]) { sum += values[i]; count++; } return sum / count; };

  // ---- The prior: the same steps as prior() and position_at() in notebooks/phase6.ipynb ----

  const POSITION = Array.from({ length: 101 }, (_, i) => i / 100);
  const spline = (x, heights = state.heights) => {             // natural cubic spline through the three circles
    const [a, b, c] = heights, t = x <= 0.5 ? x * 2 : (1 - x) * 2, end = x <= 0.5 ? a : c;
    return end * (1 - t) + b * t + 0.25 * (a - 2 * b + c) * (t ** 3 - t);
  };
  const interpolate = (v, xs, ys) => {
    let i = 1;
    while (i < xs.length - 1 && xs[i] < v) i++;
    const step = xs[i] - xs[i - 1];
    return step ? ys[i - 1] + Math.min(Math.max((v - xs[i - 1]) / step, 0), 1) * (ys[i] - ys[i - 1]) : ys[i];
  };
  function positions(heights = state.heights) {
    const curve = POSITION.map(x => Math.max(spline(x, heights), 0)), share = [0];
    for (let i = 1; i < POSITION.length; i++) share.push(share[i - 1] + (curve[i] + curve[i - 1]) / 2 * 0.01);
    const total = share.at(-1), at = q => interpolate(q, share.map(v => v / total), POSITION);
    return {
      curve,
      // Scores fall along the slider, so the lowest scores sit at the far end: the 97.5% point is the lower limit
      lower: at((1 + INTERVAL) / 2), median: at(0.5), upper: at((1 - INTERVAL) / 2),
      tail: Array.from({ length: 20 }, (_, k) => at(1 - WORST * (k + 0.5) / 20)),
    };
  }

  // ---- The circles ----

  const plot = document.getElementById("prior-chooser");
  const W = 400, H = 268, X0 = 46, X1 = 346, TOPY = 30, BASE = 214;
  const X = x => X0 + x * (X1 - X0), Y = h => BASE - h * (BASE - TOPY);
  plot.setAttribute("viewBox", `0 0 ${W} ${H}`);

  svg("path", { d: `M${X0 - 14} ${BASE}H${X1 + 14}`, class: "plot-axis" }, plot);
  svg("text", { x: 0, y: 0, transform: `translate(16 ${(BASE + TOPY) / 2}) rotate(-90)`, class: "plot-name", "text-anchor": "middle" }, plot, "How likely");
  const outside = svg("path", { class: "prior-area" }, plot);
  const inside = svg("path", { class: "prior-area is-inside" }, plot);
  const line = svg("path", { class: "prior-line" }, plot);
  const medianLine = svg("path", { class: "plot-now-line" }, plot);
  const medianText = svg("text", { y: TOPY - 12, class: "plot-tick", "text-anchor": "middle" }, plot, "median");

  const height = event => {
    const box = plot.getBoundingClientRect();
    return (BASE - (event.clientY - box.top) * H / box.height) / (BASE - TOPY);
  };
  function set(i, h) {
    const others = state.heights.reduce((sum, v, j) => j === i ? sum : sum + v, 0);
    state.heights[i] = Math.min(Math.max(Math.round(h * 100) / 100, others > 0 ? 0 : 0.05), 1);   // at least one circle stays above zero
    update();
  }
  const handles = FOCUS.map((x, i) => {
    svg("text", { x: X(x), y: BASE + 26, class: "plot-tick", "text-anchor": "middle" }, plot, `Scenario ${i + 1}`);
    svg("path", { d: `M${X(x)} ${Y(1)}V${BASE}`, class: "prior-guide" }, plot);
    const track = svg("path", { d: `M${X(x)} ${Y(1) - 10}V${BASE}`, class: "prior-track" }, plot);   // a wide, unseen strip to click on
    const g = svg("g", { class: "prior-handle", tabindex: 0, role: "slider", "aria-orientation": "vertical", "aria-valuemin": 0, "aria-valuemax": 1,
                         "aria-label": `How likely scenario ${i + 1} is. Use the arrow keys.` }, plot);
    svg("circle", { r: 20, fill: "transparent" }, g);
    svg("circle", { r: 9, fill: SCENARIO_COLOURS[i], class: "prior-dot" }, g);

    let grab = 0;
    g.addEventListener("pointerdown", event => {
      if (event.button) return;
      grab = state.heights[i] - height(event);                  // keeps the circle from jumping when it is grabbed off centre
      g.setPointerCapture(event.pointerId);
      g.classList.add("is-dragging");
    });
    g.addEventListener("pointermove", event => { if (g.hasPointerCapture(event.pointerId)) set(i, height(event) + grab); });
    g.addEventListener("lostpointercapture", () => g.classList.remove("is-dragging"));
    g.addEventListener("keydown", event => {
      const step = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05, PageUp: 0.2, PageDown: -0.2, Home: -1, End: 1 }[event.key];
      if (step) { event.preventDefault(); set(i, state.heights[i] + step); }
    });
    track.addEventListener("click", event => { set(i, height(event)); g.focus({ preventScroll: true }); });
    return g;
  });
  document.getElementById("prior-reset").addEventListener("click", () => { state.heights = [...START]; update(); });

  // ---- The holding period: the years the investor keeps the building ----

  const holdSlider = document.getElementById("hold-years"), holdOut = document.getElementById("hold-years-out");
  Object.assign(holdSlider, { min: HOLDS[0], max: HOLDS[1], value: state.hold });
  holdSlider.addEventListener("input", () => { state.hold = +holdSlider.value; update(); });

  // ---- The type of investor, from the shape of the circles, with its motto under it ----

  // From the share of the weight on each scenario, the first rule that fits: nearly equal shares, scenario 2 nearly
  // ruled out, scenario 1 nearly ruled out, scenario 3 nearly ruled out, or anything else.
  // The box takes the colour of the scenario with the most weight, and stays grey for the balanced investor
  const TYPES = {
    balanced: ["Balanced", "Make a choice? In this economy?"],
    extreme: ["Extreme", "There are no mid seasons anymore"],
    safe: ["Safe", "Better safe than sorry"],
    optimist: ["Optimist", "My glass is half full"],
    overthinker: ["Overthinker", "Just a nudge to the right..."],
  };
  const LOW_SHARE = 0.15;                                       // below this share a scenario counts as nearly ruled out
  const typeBox = document.getElementById("investor-type"), mottoText = document.getElementById("investor-motto");
  function investorType() {
    const total = state.heights.reduce((a, b) => a + b, 0), share = state.heights.map(h => h / total);
    const top = share.indexOf(Math.max(...share)), [one, two, three] = share.map(v => v < LOW_SHARE);
    const type = Math.max(...share) - Math.min(...share) < 0.08 ? "balanced"
      : two && !one && !three ? "extreme"
      : one && !three ? "safe"
      : three && !one ? "optimist"
      : "overthinker";
    const [name, motto] = TYPES[type];
    typeBox.textContent = name;
    mottoText.textContent = `\u201c${motto}\u201d`;
    typeBox.style.setProperty("--tint", type === "balanced" ? "var(--edge)" : SCENARIO_COLOURS[top]);
  }

  // ---- Play: the results of one investor, from the shortest to the longest holding period ----

  // Each investor: their circles, and the holding periods where the story of their bullets turns. The play rests there
  // and the hubs it is about glow in the poll
  const CASES = {
    balanced: { name: "the Balanced Investor", heights: START, keys: { 17: ["Commercial District", "Uptown"], 40: ["Commercial District", "Uptown", "Industrial Area"] } },
    safe: { name: "the Safe Investor", heights: [0, 0, 1], keys: { 19: ["Commercial District", "Uptown"], 27: ["Commercial District", "Industrial Area"] } },
    optimist: { name: "the Optimist Investor", heights: [1, 0, 0], keys: { 37: ["Commercial District", "Uptown"] } },
  };
  const plays = [...document.querySelectorAll("#investor .play")], plots = document.querySelector("#investor .poll-plot");          // the play keeps the poll in view
  const STEP = 180, REST = 2000;                                // ms per year, and ms of rest on a key holding period
  let playing = null, current = null;
  const label = (button, verb) => button.setAttribute("aria-label", `${verb} the results of ${CASES[button.dataset.case].name}`);
  function stopPlay() {
    clearTimeout(playing);
    playing = null;
    glowHubs([]);
    if (current) { current.setAttribute("aria-pressed", "false"); label(current, "Play"); }
    current = null;
  }
  function step() {
    glowHubs([]);
    if (state.hold >= HOLDS[1]) return stopPlay();
    state.hold++;
    holdSlider.value = state.hold;
    update();
    const key = CASES[current.dataset.case].keys[state.hold];
    if (key) glowHubs(key);
    playing = setTimeout(step, key ? REST : STEP);
  }
  plays.forEach(button => {
    label(button, "Play");
    button.addEventListener("click", () => {
      const again = button === current;
      stopPlay();
      if (again) return;                                        // the same button pauses
      current = button;
      state.heights = [...CASES[button.dataset.case].heights];
      state.hold = HOLDS[0];
      holdSlider.value = state.hold;
      update();
      plots.scrollIntoView({ behavior: calm() ? "auto" : "smooth", block: "center" });
      button.setAttribute("aria-pressed", "true");
      label(button, "Pause");
      playing = setTimeout(step, STEP);
    });
  });
  // Moving the circles or the slider by hand stops it
  plot.addEventListener("pointerdown", stopPlay);
  plot.addEventListener("keydown", stopPlay);
  holdSlider.addEventListener("input", stopPlay);
  document.getElementById("prior-reset").addEventListener("click", stopPlay);

  // ---- The map: what it shows, its legend and the sentence under it ----

  const views = [...document.querySelectorAll(".view-pick button")];
  views.forEach(button => button.addEventListener("click", () => { state.view = button.dataset.view; update(); }));

  const shown = new Float32Array(N * N), scratch = new Float32Array(N * N);

  // The map is coloured by score, on one scale for every prior and every holding period, so that a place that loses
  // score gets darker: from the lowest 5% point of the land to the highest 95% point, over the two ends of the scenario
  // slider and of the holding period, rounded out to tens. The few places beyond the two ends take the colour of the end
  const SCALE = (() => {
    let lo = Infinity, hi = -Infinity;
    for (const x of [0, 1]) for (const hold of HOLDS) {
      const values = Float32Array.from(scoreMap(x, scratch, hold).filter((_, i) => land[i])).sort();
      lo = Math.min(lo, values[Math.floor(values.length * 0.05)]);
      hi = Math.max(hi, values[Math.floor(values.length * 0.95)]);
    }
    return [Math.floor(lo / 10) * 10, Math.ceil(hi / 10) * 10];
  })();
  const scaleAt = v => v > SCALE[0] ? Math.min((v - SCALE[0]) / (SCALE[1] - SCALE[0]), 1) : 0;    // the water (no score) at 0
  const ticks = document.getElementById("score-ticks");
  for (let v = SCALE[0]; v <= SCALE[1]; v += 10) {             // evenly spaced, like the ticks
    const tick = document.createElement("span");
    tick.textContent = v;
    ticks.append(tick);
  }

  let sorted = new Float32Array(0);                             // the scores on land, from the lowest to the highest
  // How many scores on land are below v, and how many are not above it
  const below = (v, strict) => {
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (strict ? sorted[mid] < v : sorted[mid] <= v) lo = mid + 1; else hi = mid; }
    return lo;
  };
  // Share of the land that scores lower, from 0 (the last) to 1 (the first), for the "top x%" of the probe
  const rankOf = v => (below(v, true) + below(v, false)) / 2 / sorted.length;
  const ranks = () => { sorted = Float32Array.from(shown.filter((_, i) => land[i])).sort(); };

  // The colour scale of the layers: blue for low scores, through pink, to peach for high ones
  const TABLE = rampTable(RAMP);
  const colour = i => TABLE[Math.round(scaleAt(shown[i]) * 255)];   // the water is drawn over it

  const mark = document.getElementById("score-probe"), markValue = document.getElementById("score-probe-value");
  function showProbe() {
    const { at, fixed } = ground.probe, value = at && around(shown, ...at);
    mark.hidden = value === null || value === undefined;
    if (!mark.hidden) {
      const share = rankOf(value);                              // where the average score inside the circle would rank
      mark.style.left = `${scaleAt(value) * 100}%`;
      markValue.textContent = `${value.toFixed(1)} · top ${Math.max(1, Math.round((1 - share) * 100))}%`;
    }
    ground.ring(mark.hidden ? null : at, fixed);
  }
  const ground = groundMap({ stage: document.getElementById("score-stage"), note: document.getElementById("score-note"),
                             tags: document.getElementById("score-tags"), colour, onProbe: showProbe });

  // ---- The poll: the hubs beside the map, higher up the better their average score. For each hub, a filled dot at its
  // median score and a ring at its average in the worst 5% of futures, joined by a line ----

  const poll = document.getElementById("hub-poll"), pollPlot = document.getElementById("hub-poll-plot");
  const HUB_COLOURS = { "Commercial District": "#e8807c", "Old Town": "#e3c26b", "Uptown": "#a48dc8", "Industrial Area": "#5cc8b0" };
  const HUBS = Object.entries(D.hubs).map(([name, { row, col }]) => ({ name, row, col, colour: HUB_COLOURS[name] ?? "#a2b4bf" }));
  const hubAverages = values => HUBS.map(({ row, col }) => around(values, col, row, D.hub_radius));
  // The scale stays the same for every prior and every holding period, so that moving up or down the poll is a change
  // of score: from the lowest to the highest hub average anywhere on the slider, for the shortest and the longest
  // holding period, with a little room at both ends. The worst futures are an average of positions on the slider, so
  // they fall inside it too
  const RANGE = (() => {
    let lo = Infinity, hi = -Infinity;
    for (const hold of HOLDS) for (let x = 0; x <= 1.0001; x += 0.05)
      for (const v of hubAverages(scoreMap(x, scratch, hold))) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const room = (hi - lo) * 0.04;
    return [lo - room, hi + room];
  })();
  const axes = [0, 1].map(() => svg("path", { class: "hub-axis" }, pollPlot));
  // The glow: the hub's shape filled with its colour, blurred twice, a tight halo and a wide one, under the marks.
  // The halo blinks twice, smoothly, over the rest of the play on a key holding period
  const defs = svg("defs", {}, pollPlot);
  function glowFilter(colour) {
    const id = `hub-glow-${colour.slice(1)}`;
    const filter = svg("filter", { id, x: "-50%", y: "-50%", width: "200%", height: "200%" }, defs);
    svg("feFlood", { "flood-color": colour }, filter);
    svg("feComposite", { in2: "SourceAlpha", operator: "in", result: "shape" }, filter);
    svg("feGaussianBlur", { in: "shape", stdDeviation: 2.5, result: "tight" }, filter);
    svg("feGaussianBlur", { in: "shape", stdDeviation: 7, result: "wide" }, filter);
    const halo = svg("feMerge", { result: "halo" }, filter);
    for (const layer of ["wide", "wide", "tight", "tight"]) svg("feMergeNode", { in: layer }, halo);
    const fade = svg("feComponentTransfer", { in: "halo", result: "shown" }, filter);
    const alpha = svg("feFuncA", { type: "linear", slope: 1 }, fade);
    const merge = svg("feMerge", {}, filter);
    for (const layer of ["shown", "SourceGraphic"]) svg("feMergeNode", { in: layer }, merge);
    return { url: `url(#${id})`, alpha };
  }
  const marks = HUBS.map(({ name, colour }) => {
    // The dot, the ring and their line sit in one group, so that the play can make the whole hub glow
    const group = svg("g", { class: "hub-marks" }, pollPlot);
    const glow = glowFilter(colour);
    const link = svg("path", { class: "hub-link", stroke: colour }, group);
    const median = svg("circle", { r: 6.5, class: "hub-median", fill: colour }, group);
    const worst = svg("circle", { r: 5.5, class: "hub-worst", stroke: colour }, group);
    const left = svg("text", { class: "hub-label", "text-anchor": "end" }, pollPlot);
    svg("tspan", { class: "hub-name", fill: colour }, left, name);
    const medianValue = svg("tspan", { class: "hub-score", dx: 6 }, left);
    const right = svg("text", { class: "hub-label hub-score" }, pollPlot);
    return { group, glow, link, median, worst, left, medianValue, right };
  });
  // Makes the named hubs glow in the poll, and only those. The glow rises and fades twice, smoothly, over the rest
  let blinking = 0;
  function glowHubs(names) {
    cancelAnimationFrame(blinking);
    const lit = marks.filter((m, i) => {
      const on = names.includes(HUBS[i].name);
      m.group.classList.toggle("glow", on);
      if (on) m.group.setAttribute("filter", m.glow.url); else m.group.removeAttribute("filter");
      return on;
    });
    const show = a => lit.forEach(m => m.glow.alpha.setAttribute("slope", a.toFixed(3)));
    if (!lit.length) return;
    if (calm()) return show(1);                                 // a steady glow for those who ask for less motion
    const start = performance.now();
    (function frame(now) {
      const t = Math.min((now - start) / REST, 1);
      show((1 - Math.cos(4 * Math.PI * t)) / 2);                // 0 → 1 → 0 → 1 → 0
      if (t < 1) blinking = requestAnimationFrame(frame);
    })(start);
  }
  const GAP = 22;                                               // px: the least distance between two labels
  // The y of each label: at its value, but pushed apart where two would overlap, down from the top and back up from the bottom
  function spread(ys, top, bottom) {
    const order = ys.map((_, i) => i).sort((a, b) => ys[a] - ys[b]), out = [];
    order.forEach((i, k) => { out[i] = k ? Math.max(ys[i], out[order[k - 1]] + GAP) : Math.max(ys[i], top); });
    for (let k = order.length - 1; k >= 0; k--) {
      const i = order[k];
      out[i] = Math.min(out[i], k === order.length - 1 ? bottom : out[order[k + 1]] - GAP);
    }
    return out;
  }
  let pollValues = null;
  function updatePoll(medians = pollValues?.medians, worsts = pollValues?.worsts) {
    if (!medians) return;
    pollValues = { medians, worsts };
    const w = pollPlot.clientWidth, h = pollPlot.clientHeight;
    if (!w || !h) return;                                       // the poll has no size while its part is hidden
    pollPlot.setAttribute("viewBox", `0 0 ${w} ${h}`);
    // The numbers first, so that the labels can be measured: the chart, from the longest name on the left to the widest
    // worst-5% score on the right, is centred in the poll. The slope between the two axes takes what room is left, so
    // that crossing lines read clearly
    marks.forEach((m, i) => { m.medianValue.textContent = medians[i].toFixed(1); m.right.textContent = worsts[i].toFixed(1); });
    const PAD = 13, leftWidth = Math.max(...marks.map(m => m.left.getComputedTextLength())) + PAD,
          rightWidth = Math.max(...marks.map(m => m.right.getComputedTextLength())) + PAD;
    const slope = Math.min(Math.max(w - leftWidth - rightWidth - 24, 50), 170);
    const [lo, hi] = RANGE, top = 10, bottom = h - 10, A = (w - leftWidth - slope - rightWidth) / 2 + leftWidth, B = A + slope;
    const at = v => top + (hi - v) / (hi - lo) * (bottom - top);
    axes[0].setAttribute("d", `M${A} 0V${h}`);
    axes[1].setAttribute("d", `M${B} 0V${h}`);
    const leftY = spread(medians.map(at), top, bottom), rightY = spread(worsts.map(at), top, bottom);
    marks.forEach((m, i) => {
      const ym = at(medians[i]), yw = at(worsts[i]);
      m.link.setAttribute("d", `M${A} ${ym.toFixed(1)}L${B} ${yw.toFixed(1)}`);
      m.median.setAttribute("cx", A); m.median.setAttribute("cy", ym.toFixed(1));
      m.worst.setAttribute("cx", B); m.worst.setAttribute("cy", yw.toFixed(1));
      m.left.setAttribute("x", A - PAD);
      m.left.style.transform = `translate(0, ${leftY[i].toFixed(1)}px)`;
      m.right.setAttribute("x", B + PAD);
      m.right.style.transform = `translate(0, ${rightY[i].toFixed(1)}px)`;
    });
    const order = medians.map((_, i) => i).sort((a, b) => medians[b] - medians[a]);
    poll.setAttribute("aria-label", "Average investment score of each hub, best median first: "
      + order.map(i => `${HUBS[i].name}, median ${medians[i].toFixed(1)}, worst 5% of futures ${worsts[i].toFixed(1)}`).join("; ") + ".");
  }
  new ResizeObserver(() => updatePoll()).observe(pollPlot);

  // ---- How the three investors rank the hubs: two bump charts, the median and the worst 5% of futures, one column
  // per investor, one line per hub, for the holding period on the slider ----

  const rankHold = document.getElementById("rank-hold");
  const RANKERS = ["balanced", "safe", "optimist"].map(id => ({ id, heights: CASES[id].heights, name: CASES[id].name.replace(/^the | Investor$/g, "") }));
  const RANK_TINTS = { balanced: "var(--ink-soft)", safe: SCENARIO_COLOURS[2], optimist: SCENARIO_COLOURS[0] };
  // The points of each hub, as City.around() takes them, so that only those are scored
  const hubCells = HUBS.map(({ row, col }) => {
    const r = D.hub_radius, cells = [];
    for (let i = 0; i < N * N; i++) {
      const x = (i % N) * City.STEP, y = Math.floor(i / N) * City.STEP;
      if (land[i] && (x - col) ** 2 + (y - row) ** 2 <= r ** 2) cells.push(i);
    }
    return cells;
  });
  const allHubCells = hubCells.flat();
  const hubMean = values => hubCells.map(cells => cells.reduce((sum, i) => sum + values[i], 0) / cells.length);
  const COLS = [150, 245, 340], rowY = r => 44 + r * 36;
  const bumps = ["rank-median", "rank-worst"].map(id => {
    const plot = document.getElementById(id);
    plot.setAttribute("viewBox", "0 0 490 176");
    RANKERS.forEach(({ id: who, name }, k) => svg("text", { x: COLS[k], y: 16, "text-anchor": "middle", class: "rank-head", style: `fill: ${RANK_TINTS[who]}` }, plot, name));
    for (let r = 0; r < HUBS.length; r++) svg("text", { x: 8, y: rowY(r) + 4, class: "rank-num" }, plot, r + 1);
    const parts = HUBS.map(({ name, colour }) => ({
      line: svg("path", { class: "rank-line", stroke: colour }, plot),
      dots: COLS.map(() => svg("circle", { r: 6, fill: colour, class: "rank-dot" }, plot)),
      scores: COLS.map(x => svg("text", { x, "text-anchor": "middle", class: "rank-score" }, plot)),
      left: svg("text", { x: COLS[0] - 14, "text-anchor": "end", class: "rank-name", fill: colour }, plot, name),
      right: svg("text", { x: COLS[2] + 14, class: "rank-name", fill: colour }, plot, name),
    }));
    return { plot, parts };
  });
  function drawBump({ plot, parts }, scores, what) {
    const rank = scores.map(s => { const order = s.map((_, i) => i).sort((a, b) => s[b] - s[a]), r = []; order.forEach((i, pos) => r[i] = pos); return r; });
    parts.forEach((part, i) => {
      const ys = rank.map(r => rowY(r[i]));
      part.line.setAttribute("d", "M" + COLS.map((x, k) => `${x} ${ys[k]}`).join("L"));
      part.dots.forEach((dot, k) => { dot.setAttribute("cx", COLS[k]); dot.setAttribute("cy", ys[k]); });
      part.scores.forEach((text, k) => { text.setAttribute("y", ys[k] - 11); text.textContent = scores[k][i].toFixed(1); });
      part.left.setAttribute("y", ys[0] + 5);
      part.right.setAttribute("y", ys.at(-1) + 5);
    });
    plot.setAttribute("aria-label", `Ranking of the hubs by ${what}, for each investor. ` + RANKERS.map(({ name }, k) => `${name}: `
      + rank[k].map((r, i) => [r, i]).sort((a, b) => a[0] - b[0]).map(([, i]) => `${HUBS[i].name} ${scores[k][i].toFixed(1)}`).join(", ")).join(". ") + ".");
  }
  const rankScratch = new Float32Array(N * N), rankSum = new Float32Array(N * N);
  let rankedHold = null;
  function updateRanks() {
    if (rankedHold === state.hold) return;
    rankedHold = state.hold;
    rankHold.textContent = state.hold;
    const medians = [], worsts = [];
    for (const { heights } of RANKERS) {
      const { median, tail } = positions(heights);
      medians.push(hubMean(scoreMap(median, rankScratch, state.hold, allHubCells)));
      for (const i of allHubCells) rankSum[i] = 0;
      for (const x of tail) { scoreMap(x, rankScratch, state.hold, allHubCells); for (const i of allHubCells) rankSum[i] += rankScratch[i] / tail.length; }
      worsts.push(hubMean(rankSum));
    }
    drawBump(bumps[0], medians, "median score");
    drawBump(bumps[1], worsts, "average score in the worst 5% of futures");
  }

  const read = document.getElementById("score-read");
  const area = (curve, from, to) => {
    const points = POSITION.map((x, i) => [x, curve[i]]).filter(([x]) => x > from && x < to);
    const edge = x => [x, interpolate(x, POSITION, curve)];
    return "M" + [[from, 0], edge(from), ...points, edge(to), [to, 0]].map(([x, h]) => `${X(x).toFixed(1)} ${Y(h).toFixed(1)}`).join("L") + "Z";
  };

  function update() {
    const { curve, lower, median, upper, tail } = positions();

    line.setAttribute("d", "M" + POSITION.map((x, i) => `${X(x).toFixed(1)} ${Y(curve[i]).toFixed(1)}`).join("L"));
    inside.setAttribute("d", area(curve, upper, lower));
    outside.setAttribute("d", area(curve, 0, upper) + area(curve, lower, 1));
    medianLine.setAttribute("d", `M${X(median)} ${TOPY - 4}V${BASE}`);
    medianText.setAttribute("x", X(median));
    handles.forEach((g, i) => {
      g.setAttribute("transform", `translate(${X(FOCUS[i])} ${Y(state.heights[i])})`);
      g.setAttribute("aria-valuenow", state.heights[i]);
      g.setAttribute("aria-valuetext", `${Math.round(state.heights[i] * 100)}%`);
    });
    const total = state.heights.reduce((a, b) => a + b, 0);
    plot.setAttribute("aria-label", `How likely each scenario is: ${state.heights.map((h, i) => `scenario ${i + 1}, ${Math.round(h / total * 100)}% of the weight`).join(", ")}.`);
    views.forEach(button => button.setAttribute("aria-pressed", button.dataset.view === state.view));
    holdOut.textContent = state.hold;
    investorType();

    // The city average of the median, of the two limits of the interval and of the worst futures
    const city = {
      median: average(scoreMap(median, scratch)),
      lower: average(scoreMap(lower, scratch)),
      upper: average(scoreMap(upper, scratch)),
    };
    shown.fill(0);
    for (const x of tail) { scoreMap(x, scratch); for (let i = 0; i < shown.length; i++) shown[i] += scratch[i] / tail.length; }
    city.worst = average(shown);
    const hubWorst = hubAverages(shown);
    scoreMap(median, scratch);
    const hubMedian = hubAverages(scratch);
    if (state.view === "median") shown.set(scratch);
    ranks();

    read.textContent = `Average over the city: a median score of ${city.median.toFixed(1)}, with a ${INTERVAL * 100}% interval from `
      + `${city.lower.toFixed(1)} to ${city.upper.toFixed(1)}, and ${city.worst.toFixed(1)} on average in the worst ${WORST * 100}% of futures.`;
    ground.paint();
    showProbe();
    updatePoll(hubMedian, hubWorst);
    updateRanks();
  }

  update();
  City.scoreMap = scoreMap;                                     // so the numbers can be checked against the notebooks
})();
