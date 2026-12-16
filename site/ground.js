// The bare ground of the city in 3D, coloured by a value on every point of the maps: the base of the maps of Part 2
// (the chance of a flood) and Part 3 (the investment score).
// It lies straight on the page and turns with a drag sideways or the arrow keys. Pointing at it moves a small circle,
// the probe, over the ground; a click keeps the circle in place until the next click.
// Each part gives the colour of every point and reads the probe itself, with City.around().

(() => {
  const { D, N, SIZE, STEP, map, readGrid, drawWater, toLake, toRiver, toWater, smooth, calm } = City;

  // The points of the maps that are on land: the river and the lake have no value to show
  const LAND = Uint8Array.from({ length: N * N }, (_, i) => toWater((i % N) * STEP, Math.floor(i / N) * STEP) > 0 ? 1 : 0);

  const PROBE = 10;                                             // radius of the probe, in cells: 1 km

  // The average of values on land, inside the probe at (x, y), or null when the circle holds no land
  function around(values, x, y, radius = PROBE) {
    let sum = 0, count = 0;
    const c0 = Math.max(0, Math.floor((x - radius) / STEP)), c1 = Math.min(N - 1, Math.ceil((x + radius) / STEP));
    const r0 = Math.max(0, Math.floor((y - radius) / STEP)), r1 = Math.min(N - 1, Math.ceil((y + radius) / STEP));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const i = r * N + c;
      if (LAND[i] && (c * STEP - x) ** 2 + (r * STEP - y) ** 2 <= radius ** 2) { sum += values[i]; count++; }
    }
    return count ? sum / count : null;
  }

  const WATER = "#173550";

  // stage, note, tags: the elements of the map. colour(i): [r, g, b] of point i.
  // onProbe(at, fixed): called when the probe moves; at is [x, y] in cells, or null off the ground.
  // Returns paint(), to call when the colours change, and ring(at, fixed), to draw the probe once the part has read it.
  function groundMap({ stage, note, tags, colour, onProbe }) {
    const probe = { at: null, fixed: false };
    const api = { paint: () => {}, ring: () => {}, probe };
    const tell = () => onProbe(probe.at, probe.fixed);

    async function build() {
      const THREE = await loadThree();
      const HEIGHT = 32 / D.cell_size, FLOOR = -13, SHORE = 158;

      // The ground, as in the city model: the altitude layer, with a flat lake and a shallow river bed
      const altitude = map("altitude"), ground = new Float32Array(N * N);
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        const x = c * STEP, y = r * STEP, flat = 1 - smooth(0, 16, toLake(x, y));
        const metres = altitude.values[r * N + c] * (1 - flat) + SHORE * flat - 5 * (1 - smooth(0.5, 4, toRiver(x, y))) * smooth(0, 10, toLake(x, y));
        ground[r * N + c] = (metres - altitude.lo) * HEIGHT;
      }
      const level = (x, y) => readGrid(ground, x, y);

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, 1, 50, 4000);
      const city = new THREE.Group();
      city.position.set(-SIZE / 2, 0, -SIZE / 2);
      scene.add(city);
      scene.add(new THREE.HemisphereLight("#f2f6fb", "#93a4b8", 2.4));
      const sun = new THREE.DirectionalLight("#fff4ea", 1.5);
      sun.position.set(210, 250, -150);
      scene.add(sun);

      // The colours: one small picture with a pixel for every point of the maps, stretched over the ground, and the water on top
      const PX = 1024, small = document.createElement("canvas"), canvas = document.createElement("canvas");
      small.width = small.height = N;
      canvas.width = canvas.height = PX;
      const pixels = small.getContext("2d").createImageData(N, N), ctx = canvas.getContext("2d");
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();

      {
        const at = new Float32Array(N * N * 3), uv = new Float32Array(N * N * 2), faces = [];
        for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
          const i = r * N + c;
          at.set([c * STEP, ground[i], r * STEP], i * 3);
          uv.set([(c + 0.5) / N, 1 - (r + 0.5) / N], i * 2);
          if (r < N - 1 && c < N - 1) faces.push(i, i + N, i + 1, i + 1, i + N, i + N + 1);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(at, 3));
        g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
        g.setIndex(faces);
        g.computeVertexNormals();
        city.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: texture })));
      }

      // The cut edges of the ground, fading into the page
      {
        const at = [], colours = [], rim = new THREE.Color("#274252").toArray(), page = new THREE.Color("#10202a").toArray();
        const edge = ([x0, y0], [x1, y1]) => {
          const h0 = level(x0, y0), h1 = level(x1, y1);
          at.push(x0, FLOOR, y0, x1, FLOOR, y1, x1, h1, y1, x0, FLOOR, y0, x1, h1, y1, x0, h0, y0);
          colours.push(...page, ...page, ...rim, ...page, ...rim, ...rim);
        };
        for (let k = 0; k < N - 1; k++) {
          const a = k * STEP, b = a + STEP;
          edge([a, SIZE], [b, SIZE]); edge([b, 0], [a, 0]); edge([SIZE, b], [SIZE, a]); edge([0, a], [0, b]);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
        g.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
        city.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
      }

      // The names of the areas and of the lake, over the ground
      // The Industrial Area sits at the east edge, so its name is set a little inwards to stay in the frame
      const labels = [...Object.entries(D.hubs).map(([name, { row, col }]) => ({ name, x: Math.min(col, 245), y: row })), { name: "Lake", x: 268, y: 268 }]
        .map(label => {
          const el = document.createElement("div");
          el.className = "tag";
          el.innerHTML = `<span>${label.name}</span>`;
          tags.append(el);
          return { ...label, el };
        });

      // ---- Camera: it circles around the middle of the city ----

      const goal = { turn: Math.PI / 4 }, view = { turn: goal.turn }, TILT = 0.62;
      let width = 1, height = 1, waiting = false, last = 0;
      const point = new THREE.Vector3();

      function draw(time) {
        waiting = false;
        const step = calm() ? 1 : 1 - Math.exp(-Math.min(time - last, 50) / 130);
        last = time;
        const gap = goal.turn - view.turn;
        view.turn = Math.abs(gap) < 0.0006 ? goal.turn : view.turn + gap * step;
        const half = Math.tan(camera.fov * Math.PI / 360);
        const distance = Math.max(246 / (half * camera.aspect), 172 / half);
        camera.position.set(distance * Math.cos(TILT) * Math.sin(view.turn), 17 + distance * Math.sin(TILT), distance * Math.cos(TILT) * Math.cos(view.turn));
        camera.lookAt(0, 17, 0);
        camera.updateMatrixWorld();
        renderer.render(scene, camera);
        for (const { x, y, el } of labels) {
          point.set(x - SIZE / 2, level(x, y) + 2, y - SIZE / 2).project(camera);
          el.style.transform = `translate(${((point.x + 1) / 2 * width).toFixed(1)}px, ${((1 - point.y) / 2 * height).toFixed(1)}px)`;
        }
        if (view.turn !== goal.turn) redraw();
      }

      function redraw() {
        if (waiting) return;
        waiting = true;
        requestAnimationFrame(time => { if (time - last > 100) last = time - 16; draw(time); });
      }

      api.paint = () => {
        const data = pixels.data;
        for (let i = 0; i < N * N; i++) {
          const [r, g, b] = colour(i);
          data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = 255;
        }
        small.getContext("2d").putImageData(pixels, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(small, 0, 0, PX, PX);
        drawWater(ctx, PX / SIZE, WATER);
        texture.needsUpdate = true;
        redraw();
      };

      // The circle of the probe: a thin band that lies on the ground
      const STEPS = 72, band = new Float32Array(STEPS * 6 * 3);
      const bandGeometry = new THREE.BufferGeometry();
      bandGeometry.setAttribute("position", new THREE.BufferAttribute(band, 3));
      const bandMaterial = new THREE.MeshBasicMaterial({ color: "#e4ecf1", side: THREE.DoubleSide, depthTest: false, transparent: true });
      const circle = new THREE.Mesh(bandGeometry, bandMaterial);
      circle.renderOrder = 1;
      circle.visible = false;
      city.add(circle);
      api.ring = (at, fixed) => {
        circle.visible = !!at;
        if (at) {
          const [x, y] = at, edge = (r, k) => { const a = 2 * Math.PI * k / STEPS, px = x + r * Math.cos(a), py = y + r * Math.sin(a);
            return [px, level(Math.min(Math.max(px, 0), SIZE), Math.min(Math.max(py, 0), SIZE)) + 0.6, py]; };
          const w = fixed ? 1.4 : 0.9;
          for (let k = 0; k < STEPS; k++) {
            const a = edge(PROBE - w, k), b = edge(PROBE + w, k), c = edge(PROBE + w, k + 1), d = edge(PROBE - w, k + 1);
            band.set([...a, ...b, ...c, ...a, ...c, ...d], k * 18);
          }
          bandGeometry.attributes.position.needsUpdate = true;
          bandGeometry.computeBoundingSphere();
          bandMaterial.opacity = fixed ? 1 : 0.8;
        }
        redraw();
      };

      // The spot of the ground under the pointer, in cells, or null off the ground
      const ray = new THREE.Raycaster(), spot = new THREE.Vector2();
      const groundMesh = city.children[0];
      function under(event) {
        const box = stage.getBoundingClientRect();
        spot.set((event.clientX - box.left) / width * 2 - 1, 1 - (event.clientY - box.top) / height * 2);
        ray.setFromCamera(spot, camera);
        const hit = ray.intersectObject(groundMesh)[0];
        return hit ? [hit.point.x + SIZE / 2, hit.point.z + SIZE / 2] : null;
      }

      // Pointing moves the probe, a click keeps it in place or lets it go, a drag sideways turns the map
      let grip = null;
      stage.addEventListener("pointerdown", event => {
        if (event.button) return;
        grip = { x: event.clientX, y: event.clientY, turn: goal.turn, moved: false };
        stage.setPointerCapture(event.pointerId);
      });
      stage.addEventListener("pointermove", event => {
        if (grip) {
          if (Math.hypot(event.clientX - grip.x, event.clientY - grip.y) > 5) { grip.moved = true; stage.classList.add("turning"); }
          if (grip.moved) { goal.turn = grip.turn - (event.clientX - grip.x) * 0.0065; redraw(); return; }
        }
        if (probe.fixed || event.pointerType !== "mouse") return;
        probe.at = under(event);
        tell();
      });
      stage.addEventListener("pointerup", event => {
        if (grip && !grip.moved) {
          if (probe.fixed) { probe.fixed = false; probe.at = event.pointerType === "mouse" ? under(event) : null; }
          else { probe.at = under(event); probe.fixed = !!probe.at; }
          tell();
        }
        grip = null;
        stage.classList.remove("turning");
      });
      stage.addEventListener("pointercancel", () => { grip = null; stage.classList.remove("turning"); });
      stage.addEventListener("pointerleave", () => { if (!probe.fixed && probe.at) { probe.at = null; tell(); } });
      stage.addEventListener("keydown", event => {
        const step = { ArrowLeft: -0.2, ArrowRight: 0.2 }[event.key];
        if (!step) return;
        event.preventDefault();
        goal.turn += step;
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
      api.paint();
      tell();
    }

    // The map is built when the reader gets close to it
    new IntersectionObserver((entries, watcher) => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      watcher.disconnect();
      build().catch(error => {
        console.error(error);
        note.textContent = "The 3D map could not start. It needs an internet connection, to load the three.js library, and a browser with WebGL.";
      });
    }, { rootMargin: "400px" }).observe(stage);

    return api;
  }

  Object.assign(City, { LAND, PROBE, around, groundMap });
})();
