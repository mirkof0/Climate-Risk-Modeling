// Section 2: the 3D model of the city and the card of each area.
// The ground comes from the altitude layer, and the buildings grow taller where the amenities are. Their shapes are
// drawn at random, with a pattern of streets for each area, and their colours mean nothing. Woods and meadows take
// over where the green score is high and the amenities are few, along the water, and in some patches at random.

(() => {
  const { D, N, SIZE, STEP, LAYERS, PRICE, RAMP, map, read, readGrid, drawWater, mixRamp, toLake, toRiver, toWater, smooth, calm, dice } = City;

  const AREAS = {
    "Commercial District": { line: "Busy, green and low-lying", lift: 48,
      about: "The busiest part of the city, packed with amenities and plenty of green space. It sits inside a low bowl, below the level of the surrounding water. Floods aren't common here today, but a few residents are already starting to grow uneasy." },
    "Old Town": { line: "The historic hub. A castle lies in the middle.", lift: 24,
      about: "Anchored by a castle on a low hill, ringed by historic walls and tightly packed houses. It offers plenty of amenities, though very little green space. Over time, some residents have moved away to live closer to the river or the lake, drawn by the prestige of a waterfront home." },
    "Uptown": { line: "Fast-growing area, away from the Commercial District and surrounded by green areas.", lift: 50,
      about: "Marked by two prominent towers and terraced houses climbing the city’s highest hill. It is the greenest district in town, offering quiet streets and sweeping valley views, and it is expanding quickly as demand grows." },
    "Industrial Area": { line: "Few green areas and amenities, and far from the water.", lift: 34, focus: { col: 240, row: 52, zoom: 0.58 }, reach: 72,
      about: "Filled with factories and sheds, lacking green space and basic amenities. A makeshift town grew here and managed to survive. Not very prestigious, yet practical, convenient, and affordable." },
  };

  const stage = document.getElementById("stage"), note = document.getElementById("stage-note");
  const tags = document.getElementById("tags"), sheet = document.getElementById("hub-sheet");
  let chosen = null, model = null;                              // the chosen area, and the 3D model once it is built

  // ---- The card next to the model ----

  // What a building earns before floods. The expected growth is a layer of its own, in % a year. The rental yield is an
  // S curve of the market price, from its value on the cheapest land to its value on the most expensive; the average of
  // the hub comes with the data. Each bar runs from the lowest to the highest value in the city
  function investorRows(hub) {
    const row = (name, percent, at) => `<dt>${name}</dt><dd>${percent.toFixed(1)}% a year</dd><div class="track" style="--at:${at.toFixed(3)}"></div>`;
    const growth = map("growth"), [cheap, dear] = D.investor.rental_yield;
    const rent = hub.rental_yield, lo = Math.min(cheap, dear), hi = Math.max(cheap, dear);
    return row("Expected growth", hub.layers.growth, (hub.layers.growth - growth.lo) / (growth.hi - growth.lo))
      + row("Rental yield", rent * 100, (rent - lo) / (hi - lo));
  }

  function showCard() {
    if (!chosen) {
      sheet.innerHTML = `<h3>Four areas</h3><ul class="areas">${Object.entries(AREAS).map(([name, area]) =>
        `<li><button type="button" data-area="${name}"><strong>${name}</strong><span>${area.line}</span></button></li>`).join("")}</ul>`;
      return;
    }
    const hub = D.hubs[chosen];
    const rows = ["altitude", "height_above_water", "dist_water", "green", "amenities", "market_price"].map(id => {
      const layer = [...LAYERS, PRICE].find(l => l.id === id), { lo, hi } = map(id), value = hub.layers[id];
      return `<dt>${layer.name}</dt><dd>${layer.format(value)}</dd><div class="track" style="--at:${((value - lo) / (hi - lo)).toFixed(3)}"></div>`;
    }).join("") + investorRows(hub);
    sheet.innerHTML = `
      <h3>${chosen}</h3>
      <p>${AREAS[chosen].about}</p>
      <dl class="reading">${rows}</dl>
      <p class="small">Averages within ${D.hub_radius * D.cell_size / 1000} km of the geographical centre of the hub.</p>
      <button type="button" class="textlink" data-area="">Back to the whole city</button>`;
  }

  function choose(name) {
    chosen = name || null;
    showCard();
    for (const button of tags.querySelectorAll("button")) button.setAttribute("aria-pressed", button.dataset.area === chosen);
    model?.look(chosen);
  }

  document.getElementById("city").addEventListener("click", event => {
    const button = event.target.closest("[data-area]");
    if (button) choose(button.dataset.area === chosen ? null : button.dataset.area);
  });
  showCard();

  // ---- Shapes ----

  // Collects triangles with their normals and colours
  class Shape {
    constructor() { this.at = []; this.normal = []; this.colour = []; }
    corner(p, n, c) { this.at.push(...p); this.normal.push(...n); this.colour.push(c[0], c[1], c[2]); }
    face(points, colours) {                                     // a flat polygon, its corners counter-clockwise from outside
      const [a, b, c] = points, u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const size = Math.hypot(...n) || 1, unit = n.map(v => v / size);
      for (let i = 1; i + 1 < points.length; i++) for (const k of [0, i, i + 1]) this.corner(points[k], unit, colours[k]);
    }
    geometry(THREE) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(this.at, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(this.normal, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(this.colour, 3));
      return g;
    }
  }

  const tint = (c, k) => c.map(v => v * k);

  // The same polygon with its corners counter-clockwise from above
  const turned = poly => poly.reduce((sum, [x, y], i) => {
    const [nx, ny] = poly[(i + 1) % poly.length];
    return sum + x * ny - nx * y;
  }, 0) > 0 ? [...poly].reverse() : poly;

  // A block with vertical walls. The walls darken towards the ground, where less light gets in
  function addBlock(shape, poly, foot, top, colour) {
    poly = turned(poly);
    const dark = tint(colour, 0.72), light = tint(colour, 1);
    poly.forEach(([x, y], i) => {
      const [nx, ny] = poly[(i + 1) % poly.length];
      shape.face([[x, foot, y], [nx, foot, ny], [nx, top, ny], [x, top, y]], [dark, dark, light, light]);
    });
    shape.face(poly.map(([x, y]) => [x, top, y]), poly.map(() => colour));
  }

  // A round body whose radius changes with the height: steps holds [radius, height] from the ground up
  function addTurned(shape, x, y, foot, steps, colour, sides = 20) {
    const at = (k, i) => { const a = -2 * Math.PI * i / sides; return [x + steps[k][0] * Math.cos(a), foot + steps[k][1], y + steps[k][0] * Math.sin(a)]; };
    const tone = k => tint(colour, 0.72 + 0.28 * k / (steps.length - 1));
    for (let k = 0; k + 1 < steps.length; k++) for (let i = 0; i < sides; i++) {
      shape.face([at(k, i), at(k, i + 1), at(k + 1, i + 1), at(k + 1, i)], [tone(k), tone(k), tone(k + 1), tone(k + 1)]);
    }
  }

  const circle = (x, y, r, sides = 14) => Array.from({ length: sides }, (_, i) => [x + r * Math.cos(2 * Math.PI * i / sides), y + r * Math.sin(2 * Math.PI * i / sides)]);
  const square = (x, y, w, h = w, turn = 0) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
    const p = a * w / 2, q = b * h / 2;
    return [x + p * Math.cos(turn) - q * Math.sin(turn), y + p * Math.sin(turn) + q * Math.cos(turn)];
  });
  const middle = poly => [0, 1].map(k => poly.reduce((sum, p) => sum + p[k], 0) / poly.length);

  // ---- The model ----

  async function build() {
    const THREE = await loadThree();
    const roll = dice(7);
    const HEIGHT = 32 / D.cell_size;                            // one metre of altitude, in cells, exaggerated 32 times
    const FLOOR = -13;                                          // the bottom of the slab

    // The ground: the altitude layer, with a flat lake and a shallow river bed
    const altitude = map("altitude"), SHORE = 158;              // m, the lowest point of the lake's shore
    const ground = new Float32Array(N * N);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const x = c * STEP, y = r * STEP, flat = 1 - smooth(0, 16, toLake(x, y));
      const metres = altitude.values[r * N + c] * (1 - flat) + SHORE * flat - 5 * (1 - smooth(0.5, 4, toRiver(x, y))) * smooth(0, 10, toLake(x, y));
      ground[r * N + c] = (metres - altitude.lo) * HEIGHT;
    }
    const level = (x, y) => readGrid(ground, x, y);
    const hubAt = (x, y, reach = D.hub_radius) => Object.entries(D.hubs).find(([, h]) => Math.hypot(x - h.col, y - h.row) <= reach)?.[0];
    const inside = poly => poly.every(([x, y]) => x > 0.4 && y > 0.4 && x < SIZE - 0.4 && y < SIZE - 0.4);
    const dry = (poly, margin = 1.2) => [...poly, middle(poly)].every(([x, y]) => toWater(x, y) > margin);

    const colourOf = hex => new THREE.Color(hex).toArray();
    const PALE = colourOf("#c9d6de"), STEEL = colourOf("#5b7585");

    // The colours are only for looks: the city is blue, and each area glows warmer towards its centre
    const GLOW = { "Commercial District": [1, 40], "Old Town": [0.78, 27], "Uptown": [0.9, 30], "Industrial Area": [0.62, 62] };     // how warm, and how far it spreads, in cells
    function colourAt(x, y, wander = 0) {
      const warm = Math.max(...Object.entries(GLOW).map(([name, [peak, reach]]) => peak * Math.exp(-((Math.hypot(x - D.hubs[name].col, y - D.hubs[name].row) / reach) ** 2))));
      const drift = 0.12 + 0.07 * Math.sin(x * 0.045 + 1.5 * Math.sin(y * 0.03)) * Math.cos(y * 0.05);
      const [r, g, b] = mixRamp(RAMP, drift + warm + wander);
      return new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace).toArray();
    }

    const shapes = { rest: new Shape(), ...Object.fromEntries(Object.keys(D.hubs).map(name => [name, new Shape()])) };
    // The highway between the Commercial District and the Industrial Area
    const route = new THREE.SplineCurve([[168, -12], [177, 22], [194, 62], [226, 98], [266, 118], [312, 132]].map(p => new THREE.Vector2(...p))).getSpacedPoints(150);
    const ROAD = 3.6;                                           // half of its width, in cells
    function toRoad(x, y) {                                     // distance from its middle line, above 0 on the industrial side
      let best = Infinity, side = 1;
      for (let i = 0; i + 1 < route.length; i++) {
        const dx = x - route[i].x, dy = y - route[i].y, d = dx * dx + dy * dy;
        if (d < best) { best = d; side = (route[i + 1].x - route[i].x) * dy - (route[i + 1].y - route[i].y) * dx > 0 ? -1 : 1; }
      }
      return side * Math.sqrt(best);
    }

    const footprints = [];

    // ---- Nature ----

    // Smooth random hills between 0 and 1, `size` cells wide
    function hills(size, seed) {
      const next = dice(seed), W = Math.ceil(SIZE / size) + 2, knots = Array.from({ length: W * W }, next);
      return (x, y) => {
        const c = Math.min(Math.max(x / size, 0), W - 1.01), r = Math.min(Math.max(y / size, 0), W - 1.01), i = Math.floor(r) * W + Math.floor(c);
        const fc = smooth(0, 1, c % 1), fr = smooth(0, 1, r % 1);
        return (knots[i] * (1 - fc) + knots[i + 1] * fc) * (1 - fr) + (knots[i + W] * (1 - fc) + knots[i + W + 1] * fc) * fr;
      };
    }
    const wide = hills(34, 3), fine = hills(11, 5), rough = (x, y) => 0.72 * wide(x, y) + 0.28 * fine(x, y);

    // How wild a spot is: houses stand below 0.5, woods and meadows above
    const most = map("amenities").hi;
    function wild(x, y) {
      const busy = read("amenities", x, y) / most, far = toRoad(x, y);
      if (far > 0 && Math.hypot(x - D.hubs["Industrial Area"].col, y - D.hubs["Industrial Area"].row) < 110) return 0;
      const park = 1 - smooth(9, 16, Math.hypot(x - 183, y - 186));
      const bank = 0.75 * (1 - smooth(2, 4 + 14 * rough(x, y), toWater(x, y)));
      const slope = 0.5 * smooth(0.26, 0.5, read("green", x, y)) * (1 - smooth(0.25, 0.5, busy));
      return park + bank + slope + 1.4 * rough(x, y) - 0.27 - 0.8 * busy;
    }

    // Puts a building on the ground, in the group of the area it stands in
    function raise(poly, height, { area = hubAt(...middle(poly)) ?? "rest" } = {}) {
      if (!inside(poly) || !dry(poly)) return false;
      const heights = poly.map(([x, y]) => level(x, y)), foot = Math.min(...heights) - 0.4, top = Math.max(...heights) + height;
      addBlock(shapes[area], poly, foot, top, colourAt(...middle(poly), 0.2 * (roll() - 0.5)));
      footprints.push(poly);
      return top;
    }

    const WORKS = 102;                                          // how far the industrial blocks spread from their centre

    // ---- Commercial District and the streets that spread out from it: blocks split into lots ----

    const TURN = -0.14;
    const corner = (u, v) => {                                  // the crossing of street u with street v
      const a = u * 8.4, b = v * 6.8, x = 150 + a * Math.cos(TURN) - b * Math.sin(TURN), y = 150 + a * Math.sin(TURN) + b * Math.cos(TURN);
      return [x + 3.2 * Math.sin(y * 0.043 + 1) + 1.4 * Math.sin(y * 0.11), y + 3 * Math.sin(x * 0.047 + 2) + 1.2 * Math.sin(x * 0.12)];
    };
    const patch = (u0, v0, u1, v1) => [corner(u0, v0), corner(u1, v0), corner(u1, v1), corner(u0, v1)];

    for (let i = -27; i < 27; i++) for (let j = -32; j < 32; j++) {
      const whole = patch(i, j, i + 1, j + 1), [x, y] = middle(whole);
      const luck = roll(), shape = roll();
      if (x < 0 || y < 0 || x > SIZE || y > SIZE) continue;
      const near = (name, reach) => Math.hypot(x - D.hubs[name].col, y - D.hubs[name].row) < reach;
      if (near("Old Town", 33) || near("Uptown", 34)) continue;
      const beyond = toRoad(x, y);
      if (beyond > -ROAD - 4.5 && beyond < ROAD + 4.5 || beyond > 0 && near("Industrial Area", WORKS + 8)) continue;
      const busy = read("amenities", x, y) / most;
      if (!dry(whole, 0.2)) continue;

      const left = i % 5 === 0 ? 0.17 : 0.09, up = j % 5 === 0 ? 0.2 : 0.1;      // every fifth street is an avenue
      const cols = busy > 0.5 ? (shape < 0.2 ? 1 : 2) : shape < 0.5 ? 4 : 3, rows = shape > 0.9 || (cols === 1 && shape < 0.1) ? 1 : busy > 0.5 ? 2 : 3;
      const u0 = i + left + 0.03, v0 = j + up + 0.04, du = (0.88 - left) / cols, dv = (0.86 - up) / rows;
      for (let a = 0; a < cols; a++) for (let b = 0; b < rows; b++) {
        if (roll() > 0.94) continue;
        const cut = 0.04 + 0.08 * roll();
        const lot = patch(u0 + a * du, v0 + b * dv, u0 + (a + 1) * du - 0.04, v0 + (b + 1) * dv - cut);
        if (wild(...middle(lot)) > 0.5) continue;
        const tall = busy > 0.62 ? 30 * roll() ** 3.6 * smooth(0.6, 0.95, busy) : 0;
        const height = 0.7 + 1.3 * roll() ** 2 + 4.6 * busy ** 1.6 * (0.6 + 0.8 * roll()) + tall;
        const top = raise(lot, height);
        if (top && height > 11) {                               // towers get a narrower crown
          const [mx, my] = middle(lot), crown = lot.map(([px, py]) => [mx + (px - mx) * 0.62, my + (py - my) * 0.62]);
          addBlock(shapes[hubAt(mx, my) ?? "rest"], crown, top, top + 2 + 3 * roll(), colourAt(mx, my));
        }
      }
    }

    // ---- Old Town: rings of houses around the castle, with a wall ----

    {
      const { col: cx, row: cy } = D.hubs["Old Town"];
      const at = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      const arc = (r0, r1, a0, a1) => [at(r0, a0), at(r1, a0), at(r1, a1), at(r0, a1)];
      for (let ring = 0; ring < 6; ring++) {
        const r = 9.5 + ring * 3.5 + (ring > 2 ? 2.2 : 0), count = Math.round(2 * Math.PI * r / 4.1), gate = 1.3 / r;
        for (let k = 0; k < count; k++) {
          const a0 = 2 * Math.PI * k / count, a1 = a0 + 2 * Math.PI / count * (0.8 + 0.12 * roll()), mid = (a0 + a1) / 2 % (Math.PI / 3);
          if (mid < gate || mid > Math.PI / 3 - gate || roll() > (ring > 2 ? 0.8 : 0.96)) continue;
          raise(arc(r, r + 2.3, a0, a1), 1.6 + 1.2 * roll());
        }
      }
      const WALL = 19.3;
      for (let k = 0; k < 48; k++) if (k % 8) raise(arc(WALL, WALL + 0.8, 2 * Math.PI * k / 48, 2 * Math.PI * (k + 1.02) / 48), 2.3);
      for (let k = 0; k < 6; k++) for (const s of [-1, 1]) raise(circle(...at(WALL + 0.4, Math.PI / 3 * k + s * 0.14), 1, 8), 4);
      const castle = (dx, dy) => at(Math.hypot(dx, dy), Math.atan2(dy, dx) + 0.3);
      for (const [dx, dy] of [[-4.5, -4.5], [4.5, -4.5], [4.5, 4.5], [-4.5, 4.5]]) raise(circle(...castle(dx, dy), 1.35, 10), 9);
      for (const [dx, dy, w, h] of [[0, -4.5, 9, 1], [0, 4.5, 9, 1], [-4.5, 0, 1, 9], [4.5, 0, 1, 9]]) raise(square(...castle(dx, dy), w, h, 0.3), 4.8);
      const keep = raise(square(...castle(-0.8, -0.8), 4.4, 4.4, 0.3), 10.5);
      addBlock(shapes["Old Town"], square(...castle(-0.8, -0.8), 2.6, 2.6, 0.3), keep, keep + 2.6, colourAt(cx, cy));
    }

    // ---- Uptown: two towers and terraces of houses that follow the hill ----

    {
      const first = footprints.length, area = "Uptown", shape = shapes[area];
      {                                                         // a slender tower that twists as it rises
        const [x, y] = [24, 33], floors = 13, storey = 2.7;
        const foot = raise(square(x, y, 4.6, 4.6, 0.5), 1.5, { area }), tone = colourAt(x, y);
        for (let k = 0; k < floors; k++) addBlock(shape, square(x, y, 4.3 - 0.07 * k, 4.3 - 0.07 * k, 0.5 + 0.11 * k), foot + k * storey, foot + (k + 1) * storey, tint(tone, 0.8 + 0.2 * k / floors));
      }
      for (const [k, h] of [[0, 20], [1, 14.5], [2, 9]]) raise(square(32.5 + 2.9 * k * Math.cos(0.5), 22.5 + 2.9 * k * Math.sin(0.5), 2.8, 6.4, 0.5), h, { area });      // a broad one in three steps
      for (const [x, y, h] of [[20, 26, 7], [27, 20, 9], [38, 34, 6], [31, 40, 8], [18, 38, 5]]) raise(square(x, y, 4.2, 3.2, 0.5 + roll()), h);
      const landmarks = footprints.slice(first).map(middle);
      for (let r = 4; r < 68; r += 3.1) {
        const step = 2.6 / r;
        for (let a = 0.01; a < Math.PI / 2; a += step) {
          const x = 8 + r * Math.cos(a), y = 8 + r * Math.sin(a), gap = Math.sin(a * 9 + r * 0.8);
          if (Math.hypot(x - 30, y - 30) > 34 || gap < -0.95 || roll() > 0.97 || Math.hypot(x - 30, y - 30) > 27 && wild(x, y) > 0.5) continue;
          if (landmarks.some(m => Math.hypot(m[0] - x, m[1] - y) < 4)) continue;
          raise(square(x, y, 1.9, 2.2, a), 1 + 1.8 * roll());
        }
      }
    }

    // ---- Industrial Area: big sheds, tanks and chimneys on a square plan, up to the highway ----

    {
      const { col: cx, row: cy } = D.hubs["Industrial Area"], area = "Industrial Area", shape = shapes[area];
      const shed = (x, y, w, h, height) => raise(square(x, y, w, h), height, { area });
      const chimney = (x, y, height) => raise(circle(x, y, 1, 12), height, { area });
      const PLANS = {
        tanks(x, y) { for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b += 2) raise(circle(x + a * 4.3, y + b * 2.4, 1.85), 2.8 + (a + 1) % 2, { area }); },
        depot(x, y) { for (const a of [-3.6, 3.6]) raise(circle(x + a, y, 3.2, 20), 4.2, { area }); },
        sawtooth(x, y) { for (let a = 0; a < 4; a++) shed(x - 4.95 + a * 3.3, y, 3.2, 9.2, 2 + 1.2 * (a % 2)); },
        hall(x, y) { shed(x - 1.6, y, 9.6, 9, 3.2 + 2.6 * roll()); shed(x + 5.2, y - 1.6, 2.8, 5.4, 1.8); },
        yard(x, y) { for (let a = 0; a < 5; a++) for (let b = 0; b < 3; b++) if (roll() < 0.8) shed(x - 5.2 + a * 2.6, y - 3.1 + b * 3.1, 2.1, 2.3, 0.9 + 1.5 * roll()); },
        plant(x, y) { shed(x + 1, y + 1.6, 10.6, 5.6, 6); shed(x - 2.6, y - 2.9, 4.4, 2.8, 3.4); for (let a = 0; a < 3; a++) chimney(x + 0.8 + a * 2.7, y - 3, 17); },
        cooling(x, y) {
          for (const a of [-3.7, 3.7]) {
            const foot = Math.min(...circle(x + a, y, 3.4).map(p => level(...p))) - 0.4;
            addTurned(shape, x + a, y, foot, [[3.5, 0], [2.9, 4], [2.35, 8.5], [2.25, 11], [2.5, 14]], colourAt(x + a, y));
          }
        },
      };
      const PLACED = { "1,1": "cooling", "2,1": "plant", "4,3": "plant", "1,4": "depot" };      // landmarks, by column from the east and row from the north
      for (let i = 0; i < 8; i++) for (let j = 0; j < 9; j++) {
        const x = 290.5 - i * 15.6, y = 9 + j * 12.6, block = square(x, y, 13.6, 10.6), far = Math.hypot(x - cx, y - cy);
        const luck = roll(), pick = roll();
        if (far > WORKS || !inside(block) || block.some(([bx, by]) => toRoad(bx, by) < ROAD + 3)) continue;
        if (!PLACED[`${i},${j}`] && luck < 0.12 * smooth(60, WORKS, far)) continue;
        PLANS[PLACED[`${i},${j}`] ?? (pick < 0.17 ? "tanks" : pick < 0.27 ? "depot" : pick < 0.55 ? "sawtooth" : pick < 0.85 ? "hall" : "yard")](x, y);
      }
    }

    // ---- Highway: two carriageways, with lane lines and a little traffic ----

    const road = new Shape();
    {
      const hold = v => Math.min(Math.max(v, 0), SIZE);
      const edge = colourOf("#5f7787"), asphalt = colourOf("#2c414d"), side = colourOf("#1d303a");
      // The spot on the deck `off` cells to the side of point i. The deck is level across, just above the ground
      const frame = route.map((p, i) => {
        const a = route[Math.max(i - 1, 0)], b = route[Math.min(i + 1, route.length - 1)], size = Math.hypot(b.x - a.x, b.y - a.y);
        const across = [-(b.y - a.y) / size, (b.x - a.x) / size];
        const high = Math.max(...[-ROAD, 0, ROAD].map(off => level(hold(p.x + across[0] * off), hold(p.y + across[1] * off))));
        return { p, across, high: high + 0.5 };
      });
      const spot = (i, off, up = 0) => [hold(frame[i].p.x + frame[i].across[0] * off), frame[i].high + up, hold(frame[i].p.y + frame[i].across[1] * off)];
      const strip = (i, from, to, colour, up = 0) => road.face([spot(i, from, up), spot(i, to, up), spot(i + 1, to, up), spot(i + 1, from, up)], Array(4).fill(colour));
      for (let i = 0; i + 1 < route.length; i++) {
        strip(i, -ROAD, -3.1, edge);
        strip(i, -3.1, -0.35, asphalt);
        strip(i, -0.35, 0.35, edge);
        strip(i, 0.35, 3.1, asphalt);
        strip(i, 3.1, ROAD, edge);
        if (i % 3 === 0) for (const off of [-1.72, 1.72]) strip(i, off - 0.13, off + 0.13, edge, 0.05);
        for (const off of [-ROAD, ROAD]) {                      // the sides, down to the ground
          const wall = [spot(i, off, -2.2), spot(i + 1, off, -2.2), spot(i + 1, off), spot(i, off)];
          road.face(off < 0 ? wall.reverse() : wall, Array(4).fill(side));
        }
        if (roll() < 0.22) {
          const lane = [-2.4, -1, 1, 2.4][Math.floor(roll() * 4)], [x, h, y] = spot(i, lane), long = roll() < 0.3 ? 2.1 : 1.1;
          const flow = Math.atan2(frame[i + 1].p.y - frame[i].p.y, frame[i + 1].p.x - frame[i].p.x);
          if (x > 2 && y > 2 && x < SIZE - 2 && y < SIZE - 2) addBlock(road, square(x, y, long, 0.7, flow), h, h + (long > 2 ? 0.95 : 0.55), PALE);
        }
      }
    }

    // ---- Bridges ----

    const bank = D.river.path.filter(([x, y]) => toLake(x, y) > 14);
    for (const share of [0.22, 0.4, 0.52, 0.62, 0.72, 0.84]) {
      const i = Math.floor(share * bank.length), [x, y] = bank[i], [nx, ny] = bank[i + 1], flow = Math.atan2(ny - y, nx - x);
      const y0 = level(x, y) + 1.5;
      addBlock(shapes[hubAt(x, y) ?? "rest"], square(x, y, 1.7, 6.4, flow), y0, y0 + 0.5, STEEL);
    }

    // ---- The ground as seen from above ----

    const PX = 2048, scale = PX / SIZE;
    const paper = (size = PX) => { const c = document.createElement("canvas"); c.width = c.height = size; return c; };
    const canvas = paper(), ctx = canvas.getContext("2d");

    ctx.fillStyle = "#13252f";
    ctx.fillRect(0, 0, PX, PX);
    {                                                           // the natural areas, painted small and then stretched, for soft edges
      const small = paper(SIZE), soft = small.getContext("2d"), image = soft.createImageData(SIZE, SIZE);
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
        const grass = smooth(0.44, 0.56, wild(x, y)), tone = 0.85 + 0.3 * fine(x, y);
        image.data.set([42 * tone, 70 * tone, 66 * tone, 255 * grass], (y * SIZE + x) * 4);
      }
      soft.putImageData(image, 0, 0);
      ctx.drawImage(small, 0, 0, PX, PX);
    }
    drawWater(ctx, scale, "#0b171f", D.river.width + 1.6);
    drawWater(ctx, scale, "#2b5a73");

    // ---- Scene ----

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;                      // nothing in the city moves, so the shadows are drawn once
    renderer.shadowMap.needsUpdate = true;
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, 1, 50, 4000);
    const city = new THREE.Group();
    city.position.set(-SIZE / 2, 0, -SIZE / 2);                 // the middle of the city is the middle of the scene
    scene.add(city);

    scene.add(new THREE.HemisphereLight("#f2f6fb", "#93a4b8", 2.2));
    const sun = new THREE.DirectionalLight("#fff4ea", 2.2);
    sun.position.set(210, 250, -150);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    Object.assign(sun.shadow.camera, { left: -225, right: 225, top: 190, bottom: -190, near: 20, far: 700 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.25;
    sun.shadow.radius = 2.5;
    scene.add(sun);

    const mesh = (geometry, material, shadow = true) => {
      const m = new THREE.Mesh(geometry, material);
      m.castShadow = m.receiveShadow = shadow;
      city.add(m);
      return m;
    };

    const materials = {};

    // Ground
    {
      const at = new Float32Array(N * N * 3), uv = new Float32Array(N * N * 2), faces = [];
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        const i = r * N + c;
        at.set([c * STEP, ground[i], r * STEP], i * 3);
        uv.set([c / (N - 1), 1 - r / (N - 1)], i * 2);
        if (r < N - 1 && c < N - 1) faces.push(i, i + N, i + 1, i + 1, i + N, i + N + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(at, 3));
      g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      g.setIndex(faces);
      g.computeVertexNormals();
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
      mesh(g, materials.ground = new THREE.MeshLambertMaterial({ map: texture }));
    }

    // The cut edges of the ground. They fade into the page, so the city has no plinth
    {
      const slab = new Shape(), rim = colourOf("#274252"), page = colourOf("#10202a");
      const edge = (from, to) => {
        const [x0, y0] = from, [x1, y1] = to, h0 = level(x0, y0), h1 = level(x1, y1);
        slab.face([[x0, FLOOR, y0], [x1, FLOOR, y1], [x1, h1, y1], [x0, h0, y0]], [page, page, rim, rim]);
      };
      for (let k = 0; k < N - 1; k++) {
        const a = k * STEP, b = a + STEP;
        edge([a, SIZE], [b, SIZE]);
        edge([b, 0], [a, 0]);
        edge([SIZE, b], [SIZE, a]);
        edge([0, a], [0, b]);
      }
      mesh(slab.geometry(THREE), new THREE.MeshBasicMaterial({ vertexColors: true }), false);
    }

    // Buildings: one mesh per area, so an area can be coloured on its own
    for (const [name, shape] of Object.entries(shapes)) {
      materials[name] = new THREE.MeshLambertMaterial({ vertexColors: true });
      mesh(shape.geometry(THREE), materials[name]);
    }

    mesh(road.geometry(THREE), materials.road = new THREE.MeshLambertMaterial({ vertexColors: true }));

    // Trees: thick in the woods, thin in the meadows
    {
      const spots = [], next = dice(11), near = new Set(footprints.map(poly => middle(poly).map(v => Math.floor(v / 2)).join()));
      for (let x = 1; x < SIZE - 1; x += 1.9) for (let y = 1; y < SIZE - 1; y += 1.9) {
        const px = x + 1.6 * next(), py = y + 1.6 * next(), luck = next(), size = 0.75 + 0.6 * next();
        if (px > SIZE - 1 || py > SIZE - 1 || toWater(px, py) < 1.6 || Math.abs(toRoad(px, py)) < ROAD + 1.5 || wild(px, py) < 0.53) continue;
        if (luck > 0.1 + 0.85 * smooth(0.42, 0.62, fine(px + 40, py)) || [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => near.has([px + a, py + b].map(v => Math.floor(v / 2)).join()))) continue;
        spots.push([px, py, size, next()]);
      }
      const crown = new THREE.IcosahedronGeometry(1, 0), place = new THREE.Object3D(), shade = new THREE.Color();
      materials.trees = new THREE.MeshLambertMaterial({ flatShading: true });
      const trees = new THREE.InstancedMesh(crown, materials.trees, spots.length);
      spots.forEach(([x, y, size, tone], i) => {
        place.position.set(x, level(x, y) + 0.9 * size, y);
        place.scale.set(0.85 * size, 1.25 * size, 0.85 * size);
        place.rotation.y = 6 * tone;
        place.updateMatrix();
        trees.setMatrixAt(i, place.matrix);
        trees.setColorAt(i, shade.set("#42695f").lerp(new THREE.Color("#7fa386"), tone));
      });
      trees.castShadow = trees.receiveShadow = true;
      city.add(trees);
    }

    // The outline of the chosen area, the circle its averages are taken in
    const outlines = {};
    for (const [name, { row, col }] of Object.entries(D.hubs)) {
      const line = new Shape(), white = Array(4).fill([1, 1, 1]), steps = 160;
      const at = (r, k) => { const a = 2 * Math.PI * k / steps; return [col + r * Math.cos(a), row + r * Math.sin(a)]; };
      for (let k = 0; k < steps; k++) {
        const quad = turned([at(D.hub_radius, k), at(D.hub_radius + 0.8, k), at(D.hub_radius + 0.8, k + 1), at(D.hub_radius, k + 1)]);
        if (quad.every(([x, y]) => x >= 0 && y >= 0 && x <= SIZE && y <= SIZE)) line.face(quad.map(([x, y]) => [x, level(x, y) + 0.5, y]), white);
      }
      outlines[name] = mesh(line.geometry(THREE), new THREE.MeshBasicMaterial({ color: "#5cc8d7" }), false);
      outlines[name].visible = false;
    }

    // ---- Camera: it circles around a point, and glides towards where it should be ----

    const REST = { turn: Math.PI / 4, tilt: 0.56, zoom: 1, x: 0, y: 17, z: 0 };
    const now = { ...REST }, goal = { ...REST };
    let width = 1, height = 1, waiting = false, last = 0;

    const plain = new THREE.Color(1, 1, 1), dim = new THREE.Color(0.2, 0.22, 0.25), lit = new THREE.Color(1.5, 1.5, 1.5), dusk = new THREE.Color(0.42, 0.45, 0.5);
    let hovered = null;

    function draw(time) {
      waiting = false;
      const step = calm() ? 1 : 1 - Math.exp(-Math.min(time - last, 50) / 130);
      last = time;
      let moving = false;
      for (const key in now) {
        const gap = goal[key] - now[key];
        now[key] += gap * step;
        if (Math.abs(gap) > 0.0006 * (key.length === 1 ? 100 : 1)) moving = true;
        else now[key] = goal[key];
      }
      for (const name in materials) {                           // the chosen area keeps its colours and the rest of the city goes dark
        const wanted = name === chosen ? plain : name === hovered ? lit : !chosen ? plain : name in D.hubs || name === "rest" ? dim : dusk, colour = materials[name].color;
        colour.lerp(wanted, step);
        if (Math.abs(colour.r - wanted.r) + Math.abs(colour.g - wanted.g) + Math.abs(colour.b - wanted.b) > 0.01) moving = true;
        else colour.copy(wanted);
      }
      for (const name in outlines) outlines[name].visible = name === chosen;
      stage.classList.toggle("close", goal.zoom < 0.85);

      // Far enough for the whole slab to fit in both directions
      const half = Math.tan(camera.fov * Math.PI / 360);
      const distance = Math.max(228 / (half * camera.aspect), 172 / half) * now.zoom;
      camera.position.set(
        now.x + distance * Math.cos(now.tilt) * Math.sin(now.turn),
        now.y + distance * Math.sin(now.tilt),
        now.z + distance * Math.cos(now.tilt) * Math.cos(now.turn));
      camera.lookAt(now.x, now.y, now.z);
      camera.updateMatrixWorld();
      renderer.render(scene, camera);
      placeTags();
      if (moving) redraw();
    }

    function redraw() {
      if (waiting) return;
      waiting = true;
      requestAnimationFrame(time => { if (time - last > 100) last = time - 16; draw(time); });
    }

    // ---- Names over the model ----

    const point = new THREE.Vector3();
    const onScreen = (x, h, y) => {
      point.set(x - SIZE / 2, h, y - SIZE / 2).project(camera);
      return [(point.x + 1) / 2 * width, (1 - point.y) / 2 * height];
    };
    const labels = [
      ...Object.entries(D.hubs).map(([name, { row, col }]) => ({ name, x: col, y: row, lift: AREAS[name].lift })),
      { name: "Lake", x: 268, y: 268, lift: 0 },
    ].map(label => {
      const el = document.createElement("div");
      el.className = "tag";
      el.innerHTML = label.lift ? `<i></i><button type="button" data-area="${label.name}" aria-pressed="false">${label.name}</button>` : `<span>${label.name}</span>`;
      tags.append(el);
      return { ...label, el, stem: el.querySelector("i"), name: el.lastElementChild };
    });

    function placeTags() {
      for (const { x, y, lift, el, stem, name } of labels) {
        const foot = level(x, y), [px, py] = onScreen(x, foot + lift, y);
        el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
        const half = name.offsetWidth / 2 + 6, off = px < 0 || px > width ? 0 : Math.min(Math.max(px, half), width - half) - px;
        name.style.marginLeft = `${off.toFixed(1)}px`;          // a name near the edge slides back into the frame
        if (stem) stem.style.height = `${Math.max(onScreen(x, foot, y)[1] - py, 0).toFixed(1)}px`;
      }
    }

    // ---- Pointer and keyboard ----

    // The area under the pointer: an invisible drum over each one catches the ray
    const drums = Object.entries(D.hubs).map(([name, { row, col }]) => {
      const reach = AREAS[name].reach ?? D.hub_radius + 2, drum = new THREE.Mesh(new THREE.CylinderGeometry(reach, reach, 14, 24));
      drum.position.set(col - SIZE / 2, level(col, row) + 3, row - SIZE / 2);
      drum.updateMatrixWorld();
      drum.name = name;
      return drum;
    });
    const ray = new THREE.Raycaster(), spot = new THREE.Vector2();
    function under(event) {
      const box = stage.getBoundingClientRect();
      spot.set((event.clientX - box.left) / width * 2 - 1, 1 - (event.clientY - box.top) / height * 2);
      ray.setFromCamera(spot, camera);
      return ray.intersectObjects(drums)[0]?.object.name ?? null;
    }

    const clampTilt = v => Math.min(Math.max(v, 0.22), 1.45), clampZoom = v => Math.min(Math.max(v, 0.28), 1.15);
    let grip = null;
    stage.addEventListener("pointerdown", event => {
      if (event.button || event.target.closest("button")) return;
      grip = { x: event.clientX, y: event.clientY, turn: goal.turn, tilt: goal.tilt, moved: false };
      stage.setPointerCapture(event.pointerId);
    });
    stage.addEventListener("pointermove", event => {
      if (grip) {
        const dx = event.clientX - grip.x, dy = event.clientY - grip.y;
        if (Math.hypot(dx, dy) > 5) { grip.moved = true; stage.classList.add("turning"); }
        if (!grip.moved) return;
        goal.turn = grip.turn - dx * 0.0065;
        if (event.pointerType === "mouse") goal.tilt = clampTilt(grip.tilt + dy * 0.005);
        redraw();
        return;
      }
      const found = event.target.closest("button") ? event.target.dataset.area ?? null : under(event);
      if (found !== hovered) { hovered = found; stage.classList.toggle("over-hub", !!found); redraw(); }
    });
    stage.addEventListener("pointerup", event => {
      if (grip && !grip.moved) choose(under(event));
      grip = null;
      stage.classList.remove("turning");
    });
    stage.addEventListener("pointercancel", () => { grip = null; stage.classList.remove("turning"); });
    stage.addEventListener("pointerleave", () => { if (hovered) { hovered = null; redraw(); } });

    const view = {
      in: () => { goal.zoom = clampZoom(goal.zoom * 0.78); },
      out: () => { goal.zoom = clampZoom(goal.zoom / 0.78); },
      reset: () => { choose(null); Object.assign(goal, REST, { turn: REST.turn + 2 * Math.PI * Math.round((goal.turn - REST.turn) / (2 * Math.PI)) }); },
    };
    stage.addEventListener("click", event => {
      const action = event.target.closest("[data-view]")?.dataset.view;
      if (action) { view[action](); redraw(); }
    });
    stage.addEventListener("keydown", event => {
      const keys = {
        ArrowLeft: () => { goal.turn -= 0.2; }, ArrowRight: () => { goal.turn += 0.2; },
        ArrowUp: () => { goal.tilt = clampTilt(goal.tilt + 0.1); }, ArrowDown: () => { goal.tilt = clampTilt(goal.tilt - 0.1); },
        "+": view.in, "=": view.in, "-": view.out,
        Escape: () => choose(null),
      };
      if (event.target !== stage && event.key !== "Escape") return;
      if (!keys[event.key]) return;
      event.preventDefault();
      keys[event.key]();
      redraw();
    });

    new ResizeObserver(() => {
      width = stage.clientWidth;
      height = stage.clientHeight;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      redraw();
    }).observe(stage);

    stage.prepend(renderer.domElement);
    stage.classList.add("ready");

    model = {
      look(name) {
        hovered = null;
        if (name) {
          const { col, row, zoom = 0.46 } = AREAS[name].focus ?? D.hubs[name];
          Object.assign(goal, { x: col - SIZE / 2, z: row - SIZE / 2, y: level(col, row) + 6, zoom: Math.min(goal.zoom, zoom) });
        } else {
          Object.assign(goal, { x: REST.x, y: REST.y, z: REST.z, zoom: REST.zoom });
        }
        redraw();
      },
    };
    if (chosen) choose(chosen);
  }

  // The model is heavy, so it is built when the reader gets close to it
  new IntersectionObserver((entries, watcher) => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    watcher.disconnect();
    build().catch(error => {
      console.error(error);
      note.textContent = "The 3D model could not start. It needs an internet connection, to load the three.js library, and a browser with WebGL. The four areas can still be read from the list.";
    });
  }, { rootMargin: "600px" }).observe(stage);
})();
