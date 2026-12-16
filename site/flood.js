// Part 2: the climate scenarios and the chance of a flood they bring to every part of the city.
// On the left, the rain of a whole year in each scenario; a click on a line chooses the scenario.
// A slider under the lines chooses the year for both. On the right, the ground of the city in 3D, tinted blue where a
// flood is likely in the chosen year. Pointing at the map reads the chance of a flood in a small circle around that spot,
// shown as a mark on the legend; a click keeps the circle in place until the next click.
// Under them, the curves of the flood formula, in the order notebooks/phase3.ipynb adds them.
// The chance of a flood is worked out here, from the maps and the formula in common.js.

(() => {
  const { D, N, SCENARIO_COLOURS, rainAt, heightFactor, distanceFactor, curvatureFactor, seasonFlood, floodYear,
          map, svg, LAND: land, around, groundMap } = City;

  const state = { k: 1, year: D.horizon };                     // scenario 2, at the horizon
  const percent = v => `${(v * 100).toFixed(1)}%`;
  const yearText = year => year === 0 ? "today" : `year ${year}`;

  const values = new Float32Array(N * N);

  // The top of the colour scale: the highest chance on land, in the wettest scenario at the horizon, to the next whole percent.
  // The scale stays the same for every scenario and year, so the maps can be compared
  const TOP = (() => {
    const wettest = floodYear(2, D.horizon);
    let top = 0;
    for (let i = 0; i < wettest.length; i++) if (land[i]) top = Math.max(top, wettest[i]);
    return Math.ceil(top * 100) / 100;
  })();

  // ---- The numbers of the formula, written into the text ----

  for (const el of document.querySelectorAll("[data-flood]")) el.textContent = String(D.flood[el.dataset.flood]);

  // ---- The year ----

  const slider = document.getElementById("flood-year");
  slider.max = D.horizon;
  slider.value = state.year;
  slider.addEventListener("input", () => { state.year = Number(slider.value); update(); });

  // ---- The scenarios: rain in a year, from today to the horizon ----

  const plot = document.getElementById("scenario-lines");
  const W = 400, H = 268, X0 = 58, X1 = 300, TOPY = 18, BASE = 240;   // pixels
  const yearly = (k, year) => { const rain = rainAt(k, year); return rain.summer + rain.winter; };
  // The rain axis fits the scenarios: from a little below the driest year to a little above the wettest, in steps of 50 mm
  const STEP = 50, ends = D.rain_change.flatMap((_, k) => [yearly(k, 0), yearly(k, D.horizon)]);
  const LOW = Math.floor(Math.min(...ends) / STEP) * STEP - 0.4 * STEP, HIGH = Math.ceil(Math.max(...ends) / STEP) * STEP + 0.2 * STEP;
  const px = year => X0 + (X1 - X0) * year / D.horizon;
  const py = mm => BASE - (mm - LOW) / (HIGH - LOW) * (BASE - TOPY);
  plot.setAttribute("viewBox", `0 0 ${W} ${H}`);

  for (let mm = Math.ceil(LOW / STEP) * STEP; mm <= HIGH; mm += STEP) {
    svg("path", { d: `M${X0} ${py(mm)}H${X1}`, class: "plot-grid" }, plot);
    svg("text", { x: X0 - 10, y: py(mm) + 5, class: "plot-tick", "text-anchor": "end" }, plot, mm);
  }
  svg("path", { d: `M${X0} ${BASE}H${X1}`, class: "plot-axis" }, plot);
  for (let year = 0; year <= D.horizon; year += 10) {
    svg("path", { d: `M${px(year)} ${BASE}v6`, class: "plot-axis" }, plot);
    svg("text", { x: px(year), y: BASE + 24, class: "plot-tick", "text-anchor": "middle" }, plot, year === 0 ? "Today" : year);
  }
  // The slider sits under the plot and spans exactly its years axis
  const pick = document.getElementById("year-pick");
  pick.style.setProperty("--from", `${X0 / W * 100}%`);
  pick.style.setProperty("--to", `${(W - X1) / W * 100}%`);
  svg("text", { x: 0, y: 0, transform: `translate(16 ${(BASE + TOPY) / 2}) rotate(-90)`, class: "plot-name", "text-anchor": "middle" }, plot, "Average rain in a year (mm)");

  const lines = D.rain_change.map((_, k) => {
    const group = svg("g", { class: "plot-scenario" }, plot);
    const d = `M${px(0)} ${py(yearly(k, 0))}L${px(D.horizon)} ${py(yearly(k, D.horizon))}`;
    svg("path", { d, stroke: SCENARIO_COLOURS[k], class: "plot-line" }, group);
    svg("circle", { cx: px(D.horizon), cy: py(yearly(k, D.horizon)), r: 4, fill: SCENARIO_COLOURS[k] }, group);
    svg("text", { x: X1 + 12, y: py(yearly(k, D.horizon)) + 5, class: "plot-label" }, group, `Scenario ${k + 1}`);
    svg("path", { d, class: "plot-hit" }, group);             // a wide, unseen line, easier to click than the thin one
    group.addEventListener("click", () => choose(k));
    return group;
  });

  const now = svg("g", { class: "plot-now" }, plot);
  const nowLine = svg("path", { class: "plot-now-line" }, now);
  const nowDot = svg("circle", { r: 5.5, class: "plot-now-dot" }, now);
  const nowValue = svg("text", { class: "plot-now-value" }, now);

  const buttons = [...document.querySelectorAll("#climate .scenario-pick button")];
  buttons.forEach(button => button.addEventListener("click", () => choose(Number(button.dataset.scenario))));

  function choose(k) { state.k = k; update(); }

  // ---- The chance of a flood: the map in 3D, its legend and the sentence under it ----

  const read = document.getElementById("flood-read");
  const ticks = document.getElementById("flood-ticks");
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const tick = document.createElement("span");
    tick.textContent = `${Math.round(TOP * t * 100 * 10) / 10}%`;
    ticks.append(tick);
  }

  // ---- The probe: the average chance of a flood in a small circle on the map, marked on the legend ----

  const mark = document.getElementById("flood-probe"), markValue = document.getElementById("flood-probe-value");

  function showProbe() {
    const { at, fixed } = ground.probe, value = at && around(values, ...at);
    mark.hidden = value === null || value === undefined;
    if (!mark.hidden) {
      mark.style.left = `${Math.min(value / TOP, 1) * 100}%`;
      markValue.textContent = percent(value);
    }
    ground.ring(mark.hidden ? null : at, fixed);
  }

  // ---- The map in 3D: the ground goes from the colour of the panels to the palette blue where floods are most likely ----

  const GROUND = [26, 46, 58], BLUE = [90, 156, 207];
  const colour = i => { const t = Math.min(values[i] / TOP, 1); return GROUND.map((g, k) => g + (BLUE[k] - g) * t); };
  const ground = groundMap({ stage: document.getElementById("flood-stage"), note: document.getElementById("flood-note"),
                             tags: document.getElementById("flood-tags"), colour, onProbe: showProbe });

  function update() {
    const { k, year } = state, mm = yearly(k, year);
    lines.forEach((line, i) => line.classList.toggle("is-faded", i !== k));
    buttons.forEach((button, i) => button.setAttribute("aria-pressed", i === k));
    nowLine.setAttribute("d", `M${px(year)} ${TOPY}V${BASE}`);
    nowDot.setAttribute("cx", px(year));
    nowDot.setAttribute("cy", py(mm));
    nowDot.setAttribute("fill", SCENARIO_COLOURS[k]);
    nowValue.setAttribute("x", px(year) + (year > 0.7 * D.horizon ? -10 : 10));
    nowValue.setAttribute("y", py(mm) - 12);
    nowValue.setAttribute("text-anchor", year > 0.7 * D.horizon ? "end" : "start");
    nowValue.textContent = `${Math.round(mm)} mm`;
    plot.setAttribute("aria-label", `Rain in a year in the three scenarios, from ${Math.round(yearly(0, 0))} mm today to `
      + `${D.rain_change.map((_, i) => Math.round(yearly(i, D.horizon))).join(", ").replace(/, (?=[^,]*$)/, " and ")} mm in year ${D.horizon}. `
      + `Scenario ${k + 1} is chosen: ${Math.round(mm)} mm in ${yearText(year)}.`);

    floodYear(k, year, values);
    let top = 0, sum = 0, count = 0;
    for (let i = 0; i < values.length; i++) if (land[i]) { top = Math.max(top, values[i]); sum += values[i]; count++; }
    slider.setAttribute("aria-valuetext", yearText(year));
    read.textContent = `Scenario ${k + 1}, ${yearText(year)}: up to ${percent(top)} in the most exposed places, ${percent(sum / count)} on average over the city.`;
    ground.paint();
    showProbe();
  }

  // ---- The curves of the formula ----

  // A small line plot. ref: a dotted line, { y } across or { x } up
  function curve(id, { from, to, f, xTicks, yTicks, xFormat = String, yFormat = String, xName, yName, ref, corners }) {
    const el = document.getElementById(id);
    const PW = 320, PH = 210, L = 56, R = 304, T = 12, B = 160;
    const ys = Array.from({ length: 161 }, (_, i) => f(from + (to - from) * i / 160));
    const [lo, hi] = [yTicks[0], yTicks.at(-1)];
    const x = v => L + (R - L) * (v - from) / (to - from), y = v => B - (B - T) * (v - lo) / (hi - lo);
    el.setAttribute("viewBox", `0 0 ${PW} ${PH}`);
    for (const v of yTicks) {
      svg("path", { d: `M${L} ${y(v)}H${R}`, class: "plot-grid" }, el);
      svg("text", { x: L - 8, y: y(v) + 4.5, class: "plot-tick", "text-anchor": "end" }, el, yFormat(v));
    }
    for (const v of xTicks) svg("text", { x: x(v), y: B + 20, class: "plot-tick", "text-anchor": "middle" }, el, xFormat(v));
    svg("path", { d: `M${L} ${B}H${R}`, class: "plot-axis" }, el);
    if (ref?.y !== undefined) svg("path", { d: `M${L} ${y(ref.y)}H${R}`, class: "plot-ref" }, el);
    if (ref?.x !== undefined) {
      svg("path", { d: `M${x(ref.x)} ${T}V${B}`, class: "plot-ref" }, el);
      svg("text", { x: x(ref.x) + 6, y: T + 12, class: "plot-tick" }, el, ref.label);
    }
    if (corners) {                                              // words in the empty top-left and bottom-right corners
      svg("text", { x: L + 8, y: T + 14, class: "plot-corner" }, el, corners[0]);
      svg("text", { x: R - 8, y: B - 10, class: "plot-corner", "text-anchor": "end" }, el, corners[1]);
    }
    svg("path", { d: "M" + ys.map((v, i) => `${x(from + (to - from) * i / 160).toFixed(1)} ${y(v).toFixed(1)}`).join("L"), class: "plot-curve" }, el);
    svg("text", { x: (L + R) / 2, y: B + 42, class: "plot-name", "text-anchor": "middle" }, el, xName);
    svg("text", { x: 0, y: 0, transform: `translate(13 ${(B + T) / 2}) rotate(-90)`, class: "plot-name", "text-anchor": "middle" }, el, yName);
  }

  const times = v => v.toFixed(1).replace(/\.0$/, "");
  curve("factor-rain", { from: 50, to: 1000, f: rain => seasonFlood(rain), xTicks: [200, 400, 600, 800, 1000], yTicks: [0, 0.25, 0.5, 0.75, 1],
    yFormat: v => `${v * 100}%`, xName: "Rain in a season (mm)", yName: "Chance of a flood", ref: { x: D.flood.r50, label: "R50" } });
  curve("factor-height", { from: -40, to: 60, f: heightFactor, xTicks: [-40, -20, 0, 20, 40, 60], yTicks: [0, 0.5, 1, 1.5],
    xFormat: City.signed, yFormat: times, xName: "Relative elevation (m)", yName: "Risk multiplied by", ref: { y: 1 } });
  curve("factor-distance", { from: 1, to: 2000, f: distanceFactor, xTicks: [0, 500, 1000, 1500, 2000], yTicks: [0, 0.5, 1, 1.5, 2],
    xFormat: v => v ? `${v / 1000} km` : "0", yFormat: times, xName: "Distance from water", yName: "Risk multiplied by", ref: { y: 1 } });
  const { lo: cLo, hi: cHi } = map("curvature");
  curve("factor-curvature", { from: cLo, to: cHi, f: curvatureFactor, xTicks: [-0.06, -0.04, -0.02, 0, 0.02], yTicks: [0, 0.5, 1, 1.5],
    xFormat: v => City.signed(+v.toFixed(2)), yFormat: times, xName: "Curvature", yName: "Risk multiplied by", ref: { y: 1 }, corners: ["ridge", "bowl"] });

  update();
})();
