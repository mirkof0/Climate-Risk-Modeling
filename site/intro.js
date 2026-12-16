// Section 1: the drawings on the summary cards: the contour map of the city, the rainfall of the three scenarios and the investor's building.

(() => {
  const { D, SIZE, RAMP, map, mixRamp, contour, dice, svg } = City;

  // ---- The city: a survey map drawn from the altitude layer ----

  {
    const el = document.getElementById("survey");
    el.setAttribute("viewBox", `0 0 ${SIZE} ${SIZE}`);
    el.setAttribute("preserveAspectRatio", "xMidYMid meet");
    const clip = svg("clipPath", { id: "survey-edge" }, svg("defs", {}, el));
    svg("rect", { width: SIZE, height: SIZE }, clip);
    const land = svg("g", { "clip-path": "url(#survey-edge)" }, el);
    svg("rect", { width: SIZE, height: SIZE, class: "survey-land" }, land);

    const { values, lo, hi } = map("altitude");
    for (let level = 160; level < hi; level += 10) {
      const colour = mixRamp(RAMP, (level - lo) / (hi - lo)).map(Math.round);
      svg("path", { d: contour(values, level), stroke: `rgb(${colour})`, class: level % 50 === 0 ? "contour main" : "contour" }, land);
    }
    svg("path", { d: "M" + D.river.path.map(p => p.join(" ")).join("L"), class: "survey-river" }, land);
    svg("circle", { cx: D.lake.col, cy: D.lake.row, r: D.lake.radius, class: "survey-lake" }, land);

    for (const [name, { row, col }] of Object.entries(D.hubs)) {
      const atEdge = col > SIZE - 60;
      svg("circle", { cx: col, cy: row, r: 4, class: "survey-dot" }, el);
      svg("text", { x: col + (atEdge ? -9 : 9), y: row + 4.5, class: "survey-name", "text-anchor": atEdge ? "end" : "start" }, el, name);
    }
    svg("text", { x: 262, y: 268, class: "survey-water", "text-anchor": "middle" }, el, "Lake");
  }

  // ---- The scenarios: the rain of a whole year, from today to the horizon. The words are in the caption ----

  {
    const el = document.getElementById("rainfall");
    const NAMES = ["slightly drier summers and winters", "slightly wetter summers, wetter winters", "very wet summers, very wet winters"];
    const COLOURS = ["#5a9ccf", "#c46c88", "#ffc49d"];       // the same as the dots in the caption
    const X0 = 56, X1 = 300, BASE = 292, TOPY = 67;              // pixels: the bottom and the top of the rain axis
    el.setAttribute("viewBox", "6 40 314 280");
    el.setAttribute("preserveAspectRatio", "xMidYMid meet");

    const today = D.rain_today.summer + D.rain_today.winter;
    const ends = D.rain_change.map(c => D.rain_today.summer * (1 + c.summer) + D.rain_today.winter * (1 + c.winter));
    // The axis fits the scenarios, with some room below the driest and more above the wettest, for the drops
    const lowest = Math.min(today, ...ends), highest = Math.max(today, ...ends), span = highest - lowest;
    const LOW = lowest - 0.15 * span, TOP = highest + 0.2 * span;                  // mm of rain a year
    const y = mm => BASE - (mm - LOW) / (TOP - LOW) * (BASE - TOPY);
    const along = (k, t) => [X0 + (X1 - X0) * t, y(today + (ends[k] - today) * t)];

    svg("path", { d: `M${X0} ${y(TOP)}V${BASE}H${X1}`, class: "rain-axis" }, el);
    svg("text", { x: X0, y: BASE + 20, class: "rain-tick" }, el, "today");
    svg("text", { x: X1, y: BASE + 20, class: "rain-tick" }, el, `year ${D.horizon}`);
    svg("text", { x: 0, y: 0, transform: `translate(${X0 - 16} ${(BASE + y(TOP)) / 2}) rotate(-90)`, class: "rain-axis-name" }, el, "Rain in a year");

    // Every position between the scenarios is a scenario too
    for (let t = 0.1; t < 1.99; t += 0.2) {
      const k = Math.floor(t), end = ends[k] + (ends[k + 1] - ends[k]) * (t - k);
      svg("path", { d: `M${X0} ${y(today)}L${X1} ${y(end)}`, class: "rain-between" }, el);
    }
    ends.forEach((end, i) => {
      svg("path", { d: `M${X0} ${y(today)}L${X1} ${y(end)}`, stroke: COLOURS[i], class: "rain-line" }, el);
      svg("circle", { cx: X1, cy: y(end), r: 3.5, fill: COLOURS[i] }, el);
    });
    svg("circle", { cx: X0, cy: y(today), r: 3.5, class: "rain-start" }, el);

    // Rain icons in outline: a single drop rests on the driest scenario, a cluster of three drops on the wettest
    const ONE = { drops: [[256, 60, 360, 130]], shine: "M323 360a68 68 0 0 1 -64 62", foot: [256, 500] };
    const THREE = { drops: [[345, 18, 250, 112], [118, 178, 268, 62], [226, 342, 442, 54]], shine: "M412 250a68 68 0 0 1 -64 62", foot: [300, 505] };
    const icon = ({ drops, shine, foot }, [x, y], size) => {         // tip x, tip y, centre y and radius of each drop, in a 512 square
      const g = svg("g", { transform: `translate(${x} ${y - 3}) scale(${size / 512}) translate(${-foot[0]} ${-foot[1]})`, class: "rain-icon" }, el);
      for (const [cx, tip, cy, r] of drops) {
        const cos = r / (cy - tip), sin = Math.sqrt(1 - cos * cos);
        svg("path", { d: `M${cx} ${tip}L${cx + r * sin} ${cy - r * cos}A${r} ${r} 0 1 1 ${cx - r * sin} ${cy - r * cos}Z` }, g);
      }
      svg("path", { d: shine }, g);
    };
    icon(ONE, along(0, 0.72), 30);
    icon(THREE, along(2, 0.8), 52);

    el.setAttribute("aria-label", `Rain in a year, from ${today} mm today to year ${D.horizon}. ` +
      ends.map((end, i) => `Scenario ${i + 1}, ${NAMES[i]}: ${Math.round(end)} mm.`).join(" "));
  }

  // ---- The investor: one building, with the share of its value that a flood takes under water ----

  {
    const el = document.getElementById("building");
    const { loss_per_flood: loss, rental_yield: rent } = D.investor;
    const rents = rent.map(y => Math.round(y * 100)).sort((a, b) => a - b);      // lowest yield first
    el.setAttribute("viewBox", "14 0 312 282");
    el.setAttribute("preserveAspectRatio", "xMidYMid meet");

    const X = 78, FLOOR = 262, H = 196, W = 56, RISE = 28;       // the front edge, its foot, the height, and one side
    const wall = (side, from, to, kind) => svg("path", {
      d: `M${X} ${FLOOR - from * H}l${side * W} ${-RISE}v${-(to - from) * H}l${-side * W} ${RISE}z`, class: kind,
    }, el);
    wall(-1, loss, 1, "wall-shade");
    wall(1, loss, 1, "wall-light");
    wall(-1, 0, loss, "wall-shade wet");
    wall(1, 0, loss, "wall-light wet");
    svg("path", { d: `M${X} ${FLOOR - H}l${W} ${-RISE}l${-W} ${-RISE}l${-W} ${RISE}z`, class: "wall-roof" }, el);

    // Windows, some with the light on. Below the water line they stay dark
    const luck = dice(3), at = (side, u, v) => `${(X + side * W * u).toFixed(1)} ${(FLOOR - v * H - RISE * u).toFixed(1)}`;
    for (const side of [-1, 1]) for (let floor = 0; floor < 11; floor++) for (const u of [0.16, 0.42, 0.68]) {
      const v = 0.035 + floor * 0.085, lit = v > loss && luck() < 0.38, w = 0.16, h = 0.045;
      svg("path", { d: `M${at(side, u, v)}L${at(side, u + w, v)}L${at(side, u + w, v + h)}L${at(side, u, v + h)}z`, class: lit ? "window lit" : "window" }, el);
    }

    const facts = [
      [0.9, "?", "How much will floods cost each year, on average?"],
      [0.5, `${rents[0]}–${rents[1]}% a year`, "of its price comes back as rent"],
      [loss / 2, `${Math.round(loss * 100)}% of its value`, "is lost in every flood"],
    ];
    // Each fact points at its height on the building. The words keep a gap from the fact above,
    // so where the heights are close, the line bends down to reach them
    const GAP = 20, EDGE = X + W / 2, TEXT = X + W + 24;
    let below = -Infinity;                                     // the bottom of the fact above
    for (const [height, figure, text] of facts) {
      const y = FLOOR - height * H - RISE / 2;
      const lines = text.split(" ").reduce((all, word) => {     // lines of up to 22 letters
        if (all.length && (all.at(-1) + " " + word).length <= 22) all[all.length - 1] += " " + word;
        else all.push(word);
        return all;
      }, []);
      const at = Math.max(y, below + GAP + 10);
      svg("path", { d: `M${EDGE} ${y}H${X + W + 6}L${TEXT - 6} ${at}`, class: "fact-line" }, el);
      svg("circle", { cx: EDGE, cy: y, r: 2.5, class: "fact-dot" }, el);
      svg("text", { x: TEXT, y: at + 7, class: "fact-figure" }, el, figure);
      lines.forEach((line, k) => svg("text", { x: TEXT, y: at + 26 + 16 * k, class: "fact-text" }, el, line));
      below = at + 26 + 16 * (lines.length - 1) + 4;
    }
    el.setAttribute("aria-label", facts.map(([, figure, text]) => figure === "?" ? text : `${figure} ${text}.`).join(" "));
  }
})();
