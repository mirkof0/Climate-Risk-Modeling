// The summary cards: one card for each part of the project, on the corners of a triangle. The open card
// stands in front and the other two wait behind it. A turn moves every card along one side of the triangle:
// the next card comes forward from the right, the open one steps back to the left, and the one on the left
// passes behind to the right. The cards go round and round, so the arrows never run out.
// On their own the cards drift slowly round the triangle. They wait while the pointer or the keyboard focus is
// on them, or while they are out of sight, and stop for good once the reader turns them by hand.

(() => {
  const root = document.querySelector(".cards");
  const stage = root.querySelector(".card-stage");
  const cards = [...stage.children];
  const [back, forward] = ["previous", "next"].map(way => root.querySelector(`[data-direction="${way}"]`));
  const status = root.querySelector('[role="status"]');
  const SLOTS = ["front", "right", "left"];          // where a card sits, counted from the open one
  let open = 0;

  const dots = cards.map((card, i) => {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.setAttribute("aria-label", `Show ${card.dataset.markerName}`);
    dot.style.setProperty("--part", card.style.getPropertyValue("--part"));
    dot.addEventListener("click", () => turn(i, true));
    root.querySelector(".card-markers").append(dot);
    return dot;
  });

  function place() {
    cards.forEach((card, i) => {
      const slot = SLOTS[(i - open + cards.length) % cards.length];
      card.dataset.slot = slot;
      card.setAttribute("aria-hidden", slot !== "front");       // only the open card is read out
    });
    dots.forEach((dot, i) => dot.setAttribute("aria-current", i === open));
  }

  // The drift: one slow turn every few seconds, while nobody is looking at the cards closely
  const DRIFT = 6500;                                              // ms between two turns
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let stopped = false, hovering = false, focused = false, inView = true, timer = 0;
  const free = () => !stopped && !hovering && !focused && inView && !document.hidden && !calm.matches;
  function drift() {
    clearTimeout(timer);
    if (free()) timer = setTimeout(() => { stage.classList.add("is-drifting"); turn(open + 1, false); drift(); }, DRIFT);
  }
  function stop() { stopped = true; clearTimeout(timer); stage.classList.remove("is-drifting"); }

  // The pointer counts only on a card or on the arrows and dots, not on the empty room beside them
  const spots = [...cards, root.querySelector(".card-controls")];
  const sense = event => {
    if (event.pointerType && event.pointerType !== "mouse") return;
    const now = spots.some(spot => spot.matches(":hover"));
    if (now !== hovering) { hovering = now; drift(); }
  };
  root.addEventListener("pointerover", sense);
  root.addEventListener("pointerout", () => requestAnimationFrame(() => sense({})));
  root.addEventListener("focusin", () => { focused = true; drift(); });
  root.addEventListener("focusout", () => setTimeout(() => { focused = root.contains(document.activeElement); drift(); }));
  document.addEventListener("visibilitychange", drift);
  calm.addEventListener("change", drift);
  new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; drift(); }).observe(root);

  function turn(i, speak) {
    if (speak) stop();                                             // a turn by hand ends the drift
    i = (i + cards.length) % cards.length;
    if (i === open) return;
    open = i;
    place();
    if (speak) status.textContent = `Card ${i + 1} of ${cards.length}: ${cards[i].dataset.markerName}`;
  }

  back.addEventListener("click", () => turn(open - 1, true));
  forward.addEventListener("click", () => turn(open + 1, true));

  // A card at the back comes forward when clicked
  // and any click or tap on a card ends the drift, the front card included
  cards.forEach((card, i) => card.addEventListener("click", () => { stop(); turn(i, true); }));

  // The arrow keys turn the cards while the stage has the focus
  stage.addEventListener("keydown", event => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    turn(open + step, true);
  });

  // A sideways swipe or drag: to the left brings the next card, to the right the one before
  let start = null;
  stage.addEventListener("pointerdown", event => { start = { x: event.clientX, y: event.clientY }; });
  stage.addEventListener("pointercancel", () => { start = null; });
  stage.addEventListener("pointerup", event => {
    if (!start) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    start = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      turn(open + (dx < 0 ? 1 : -1), true);
      stage.addEventListener("click", stop => stop.stopPropagation(), { capture: true, once: true });   // a swipe is not a click on a card
    }
  });

  place();
  drift();
})();
