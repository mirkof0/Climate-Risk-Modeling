// Section 4: the ribbon, and the pile of layers inside it.
// The three terrain sheets have a shape: hills for the elevation and the relative elevation, ridges and bowls for the
// curvature. The other sheets are flat and show their values by colour alone. The elevation sits at the bottom.
// The sheet under the pointer stays solid and the others turn see-through, so nothing hides it.

(() => {
  const { D, N, SIZE, STEP, LAYERS, map, read, readGrid, rampTable, scaleAt, drawWater, calm } = City;

  const ribbon = document.getElementById("ribbon"), stack = document.getElementById("stack");
  const canvas = document.getElementById("stack-canvas"), names = document.getElementById("stack-names"), rows = document.getElementById("stack-rows");

  // ---- The closed ribbon: one line per layer, cut from west to east through the Commercial District ----

  {
    const strips = document.getElementById("ribbon-strips"), ctx = strips.getContext("2d"), across = D.hubs["Commercial District"].row;
    strips.width = SIZE;
    strips.height = LAYERS.length * 12;
    LAYERS.forEach((layer, i) => {
      const colours = rampTable(layer.ramp);
      for (let x = 0; x < SIZE; x++) {
        ctx.fillStyle = `rgb(${colours[Math.round(255 * Math.min(Math.max(scaleAt(layer, read(layer.id, x + 0.5, across)), 0), 1))]})`;
        ctx.fillRect(x, i * 12, 1, 11);
      }
    });
  }

  // ---- The rows of text, one per sheet ----

  rows.innerHTML = LAYERS.map(layer => `
    <li>
      <div class="row-text">
        <h3>${layer.name}</h3>
        <div class="scale"><div class="ramp" style="background:linear-gradient(to right, ${layer.ramp.join(", ")})"></div><output data-value="${layer.id}"></output></div>
        <p>${layer.holds}</p>
        <p class="real">With real data: ${layer.real}</p>
      </div>
      <div class="row-sheet"></div>
    </li>`).join("");

  const readouts = LAYERS.map((layer, i) => ({ layer, output: rows.children[i].querySelector("output"), ramp: rows.children[i].querySelector(".ramp") }));

  let spot = { x: D.hubs["Commercial District"].col, y: D.hubs["Commercial District"].row, name: "Commercial District" }, redraw = () => {};
  let fixed = false;                                            // a click holds the spot in place until the mouse leaves the pile and comes back

  function showSpot() {
    for (const { layer, output, ramp } of readouts) {
      const value = read(layer.id, spot.x, spot.y), empty = layer.landOnly && City.toWater(spot.x, spot.y) < 0;
      output.textContent = empty ? "water" : layer.format(value);
      ramp.style.setProperty("--at", empty ? -9 : Math.min(Math.max(scaleAt(layer, value), 0), 1).toFixed(3));
    }
    for (const button of names.children) button.setAttribute("aria-pressed", button.textContent === spot.name);
  }

  names.innerHTML = Object.keys(D.hubs).map(name => `<button type="button">${name}</button>`).join("");
  names.addEventListener("click", event => {
    const hub = D.hubs[event.target.textContent];
    if (!hub) return;
    spot = { x: hub.col, y: hub.row, name: event.target.textContent };
    fixed = true;
    showSpot();
    redraw();
  });
  showSpot();

  // ---- The sheets ----

  async function build() {
    const THREE = await loadThree();
    const TURN = 0.5, TILT = 0.46;                              // the direction the pile is seen from, in radians
    const METRE = 0.2;                                          // the height of one metre of ground, in cells
    const BEND = 420;                                           // the height of one unit of curvature, in cells
    const FAINT = 0.24, FADE = 180;                             // how solid the other sheets stay, and how long they take to fade, in ms

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 9000);
    scene.add(new THREE.HemisphereLight("#ffffff", "#c9d4d8", 2.3));
    const sun = new THREE.DirectionalLight("#ffffff", 1.15);
    sun.position.set(1.1, 1.3, -0.5);
    scene.add(sun);

    // How high the surface of a sheet stands above its own floor. Straight ground is the floor of the curvature,
    // whose values are positive in bowls, so they are turned over to make the bowls go down and the ridges up
    const SHAPES = {
      altitude: (v, lo) => (v - lo) * METRE,
      height_above_water: (v, lo) => (v - lo) * METRE,
      curvature: v => -v * BEND,
    };
    const lift = LAYERS.map(layer => {
      const { lo, values } = map(layer.id), shape = SHAPES[layer.id] ?? (() => 0);
      return Float32Array.from(values, v => shape(v, lo));
    });

    function picture(layer) {                                   // the map as an image, coloured by its scale
      const small = document.createElement("canvas");
      small.width = small.height = N;
      const ctx = small.getContext("2d"), image = ctx.createImageData(N, N), colours = rampTable(layer.ramp);
      map(layer.id).values.forEach((v, i) => {
        const c = colours[Math.round(255 * Math.min(Math.max(scaleAt(layer, v), 0), 1))];
        image.data.set([c[0], c[1], c[2], 255], i * 4);
      });
      ctx.putImageData(image, 0, 0);
      const large = document.createElement("canvas");
      large.width = large.height = 1024;
      const out = large.getContext("2d");
      out.imageSmoothingQuality = "high";
      out.drawImage(small, 0, 0, 1024, 1024);
      if (layer.landOnly || layer.id === "altitude") drawWater(out, 1024 / SIZE, "#10202a", 2.6);
      const texture = new THREE.CanvasTexture(large);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      return texture;
    }

    const uv = new Float32Array(N * N * 2), faces = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const i = r * N + c;
      uv.set([c / (N - 1), 1 - r / (N - 1)], i * 2);
      if (r < N - 1 && c < N - 1) faces.push(i, i + N, i + 1, i + 1, i + N, i + N + 1);
    }

    const sheets = LAYERS.map((layer, k) => {
      const at = new Float32Array(N * N * 3), g = new THREE.BufferGeometry();
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) at.set([c * STEP - SIZE / 2, lift[k][r * N + c], r * STEP - SIZE / 2], (r * N + c) * 3);
      g.setAttribute("position", new THREE.BufferAttribute(at, 3));
      g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      g.setIndex(faces);
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: picture(layer), side: THREE.DoubleSide, transparent: true }));
      // Drawn from the bottom sheet up. Each one first marks its nearest surface, so a see-through hill does not show its own back
      const front = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, transparent: true }));
      front.renderOrder = 2 * (LAYERS.length - k);
      mesh.renderOrder = front.renderOrder + 1;
      mesh.add(front);
      scene.add(mesh);
      return mesh;
    });

    // A thread through every area, and a thicker one through the chosen spot with a bead on each sheet
    const rod = (radius, colour) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 8), new THREE.MeshBasicMaterial({ color: colour }));
      scene.add(m);
      return m;
    };
    const threads = Object.values(D.hubs).map(hub => ({ hub, rod: rod(0.45, "#8ba2b0") }));
    const probe = rod(0.9, "#5cc8d7");
    const beads = LAYERS.map(() => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(3.4, 20, 14), new THREE.MeshBasicMaterial({ color: "#5cc8d7" }));
      scene.add(m);
      return m;
    });

    // ---- Placing: every sheet is centred on its own row of text ----

    let width = 1, height = 1, unit = 1, homes = [], apart = false, spread = calm() ? 1 : 0, started = 0, waiting = false;
    const UP = Math.cos(TILT);                                  // how much of a height is seen from this tilt

    function measure() {
      const box = stack.getBoundingClientRect(), spots = [...rows.querySelectorAll(".row-sheet")].map(el => el.getBoundingClientRect());
      if (!box.width || !spots[0].width) return;
      const left = Math.max(spots[0].left - box.left - 40, 0);
      width = box.width - left;
      height = box.height;
      canvas.style.left = `${left}px`;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      renderer.setSize(width, height, false);
      const reach = SIZE / 2 * (Math.cos(TURN) + Math.sin(TURN)), room = Math.min(spots[0].width, 900);
      unit = 2 * reach / (room - 8);                            // cells per pixel
      const middle = spots[0].left - box.left - left + spots[0].width / 2;
      Object.assign(camera, { left: -middle * unit, right: (width - middle) * unit, top: height / 2 * unit, bottom: -height / 2 * unit });
      camera.position.set(Math.sin(TURN) * Math.cos(TILT), Math.sin(TILT), Math.cos(TURN) * Math.cos(TILT)).multiplyScalar(4000);
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      homes = spots.map(s => (height / 2 - (s.top + s.height / 2 - box.top)) * unit / UP);
      apart = (homes[0] - homes[1]) * UP > 2 * reach * Math.sin(TILT);      // on a narrow screen no sheet covers another
      draw();
    }

    const floors = () => homes.map((home, k) => {               // the pile opens from the bottom sheet upwards
      const from = homes.at(-1) + (homes.length - 1 - k) * 5, delay = (homes.length - 1 - k) * 0.05;
      const t = Math.min(Math.max((spread - delay) / (1 - 0.05 * homes.length), 0), 1), s = 1 - (1 - t) ** 3;
      return from + (home - from) * s;
    });

    // ---- The sheet in focus: the others fade ----

    let focus = null, solid = LAYERS.map(() => 1), before = solid, since = -Infinity;

    function focusOn(k) {                                       // null when the pointer is on no sheet
      if (apart) k = null;
      if (k === focus) return;
      focus = k;
      [...rows.children].forEach((row, i) => row.classList.toggle("in-focus", i === k));       // its title lights up
      before = solid;
      since = performance.now();
      redraw();
    }

    function fade() {
      const t = calm() ? 1 : Math.min((performance.now() - since) / FADE, 1);
      solid = before.map((v, k) => v + ((focus === null || focus === k ? 1 : FAINT) - v) * t);
      sheets.forEach((mesh, k) => { mesh.material.opacity = solid[k]; });
      if (t < 1) redraw();
    }

    function draw() {
      waiting = false;
      fade();
      const at = floors(), roof = at[0] + 30, base = at.at(-1);
      sheets.forEach((mesh, k) => { mesh.position.y = at[k]; });
      const stretch = (m, x, y) => {
        const low = base + readGrid(lift.at(-1), x, y);
        m.position.set(x - SIZE / 2, (low + roof) / 2, y - SIZE / 2);
        m.scale.y = Math.max(roof - low, 0.1);
      };
      threads.forEach(({ hub, rod }) => stretch(rod, hub.col, hub.row));
      stretch(probe, spot.x, spot.y);
      beads.forEach((bead, k) => bead.position.set(spot.x - SIZE / 2, at[k] + readGrid(lift[k], spot.x, spot.y), spot.y - SIZE / 2));
      renderer.render(scene, camera);

      const p = new THREE.Vector3();
      Object.values(D.hubs).forEach((hub, i) => {
        p.set(hub.col - SIZE / 2, roof, hub.row - SIZE / 2).project(camera);
        const left = parseFloat(canvas.style.left), half = names.children[i].offsetWidth / 2 + 6;
        const x = Math.min(left + (p.x + 1) / 2 * width, left + width - half), y = (1 - p.y) / 2 * height;
        names.children[i].style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      });
    }
    redraw = () => { if (!waiting) { waiting = true; requestAnimationFrame(draw); } };

    function rise(now) {
      started ||= now;
      spread = Math.min((now - started) / 1500, 1);
      draw();
      if (spread < 1) requestAnimationFrame(rise);
    }

    // ---- Reading a spot: which sheet is under the pointer, and where on it ----
    // The sheet in focus keeps the pointer until it leaves that sheet, so the part under the sheet above can be read too.

    function find(event) {
      const box = canvas.getBoundingClientRect();
      const sx = camera.left + (event.clientX - box.left) * unit, sy = camera.top - (event.clientY - box.top) * unit;
      const at = floors();
      const order = [...at.keys()].sort((a, b) => (b === focus) - (a === focus));
      for (const k of order) {
        let h = lift[k][Math.floor(N * N / 2)], x, y;
        for (let pass = 0; pass < 8; pass++) {                  // the surface is uneven, so each pass corrects the height of the last one
          const depth = (UP * (at[k] + h) - sy) / Math.sin(TILT);                                    // towards the viewer, along the ground
          x = sx * Math.cos(TURN) + depth * Math.sin(TURN) + SIZE / 2;
          y = -sx * Math.sin(TURN) + depth * Math.cos(TURN) + SIZE / 2;
          h += (readGrid(lift[k], x, y) - h) * 0.7;
        }
        if (x >= 0 && y >= 0 && x <= SIZE && y <= SIZE) return { k, x, y };
      }
      return null;
    }
    for (const kind of ["pointermove", "pointerdown"]) canvas.addEventListener(kind, event => {
      const found = find(event), click = kind === "pointerdown" && event.button === 0;
      focusOn(found?.k ?? null);
      if (!found || fixed && !click) return;
      if (click) fixed = event.pointerType !== "touch";         // a finger drags the spot along instead
      spot = { x: found.x, y: found.y };
      showSpot();
      redraw();
    });
    canvas.addEventListener("pointerleave", () => focusOn(null));
    for (const part of [canvas, names]) part.addEventListener("pointerenter", event => {
      const from = event.relatedTarget;
      if (from !== canvas && !names.contains(from)) fixed = false;
    });
    [...rows.children].forEach((row, k) => {                    // the text of a layer brings out its sheet as well
      const text = row.querySelector(".row-text");
      text.addEventListener("pointerenter", () => focusOn(k));
      text.addEventListener("pointerleave", () => focusOn(null));
    });

    canvas.style.visibility = names.style.visibility = "visible";
    measure();
    new ResizeObserver(measure).observe(stack);
    if (spread < 1) requestAnimationFrame(rise);
  }

  canvas.style.visibility = names.style.visibility = "hidden";
  // Opening the ribbon scrolls down a little, until the title of the layers reaches the top of the screen,
  // so the layers below come into view. It waits for the ribbon to finish unfolding, since until then the
  // page may be too short to get there, and it never scrolls back up. The pile keeps a screen of room while it is built.
  const title = document.getElementById("layers-h");
  async function reveal() {
    await Promise.allSettled(ribbon.getAnimations({ subtree: true }).map(unfold => unfold.finished));
    const room = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const down = title.getBoundingClientRect().top - room;
    if (ribbon.open && down > 1) window.scrollTo({ top: window.scrollY + down, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }
  ribbon.addEventListener("toggle", () => {
    if (!ribbon.open) return;
    requestAnimationFrame(reveal);                 // one frame later, once the unfolding has started
    if (ribbon.dataset.built) return;
    ribbon.dataset.built = "yes";
    build().catch(error => {
      console.error(error);
      stack.querySelector(".stack-hint").textContent = "The sheets could not be drawn. They need an internet connection, to load the three.js library, and a browser with WebGL. The layers are described below.";
    });
  });
})();
