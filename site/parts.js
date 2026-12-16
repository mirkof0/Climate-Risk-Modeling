// The three parts of the project, one tab each. Every tab is a button: a click or Enter opens its part,
// and the arrow keys move between the tabs. A part that is closed can still be found by the
// browser's find-in-page, and a link to anything inside a part opens it.

(() => {
  const list = document.querySelector(".part-tabs");
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  const panelOf = tab => document.querySelector(`[aria-labelledby="${tab.id}"]`);

  function open(chosen) {
    for (const tab of tabs) {
      const on = tab === chosen;
      tab.setAttribute("aria-selected", on);
      tab.tabIndex = on ? 0 : -1;
      if (on) panelOf(tab).removeAttribute("hidden");
      else panelOf(tab).hidden = "until-found";     // a browser without find-in-page for it hides the part fully
    }
  }

  for (const tab of tabs) tab.addEventListener("click", () => open(tab));

  // The parts are of very different heights, so the arrows only move the focus; Enter or a click opens the part
  list.addEventListener("keydown", event => {
    const at = tabs.indexOf(document.activeElement);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (at < 0 || to === undefined) return;
    event.preventDefault();
    tabs[(to + tabs.length) % tabs.length].focus();
  });
  list.addEventListener("focusout", event => {      // coming back to the tabs lands on the open one
    if (!list.contains(event.relatedTarget)) tabs.forEach(tab => tab.tabIndex = tab.getAttribute("aria-selected") === "true" ? 0 : -1);
  });
  list.addEventListener("focusin", event => {
    tabs.forEach(tab => tab.tabIndex = tab === event.target ? 0 : -1);
  });

  // Find-in-page or a link reveals a closed part: open its tab with it
  document.addEventListener("beforematch", event => {
    const panel = event.target.closest('[role="tabpanel"]');
    if (panel) open(document.getElementById(panel.getAttribute("aria-labelledby")));
  });

  // Links in the top bar, and links into a part, also in browsers that don't reveal hidden parts themselves
  function follow() {
    const target = location.hash ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
    const panel = target?.closest('[role="tabpanel"]');
    if (!panel) return;
    open(document.getElementById(panel.getAttribute("aria-labelledby")));
    (target === panel ? list : target).scrollIntoView();
  }
  window.addEventListener("hashchange", follow);
  document.addEventListener("click", event => {      // the same link twice changes no hash, so follow it here too
    if (event.target.closest('a[href^="#"]')) setTimeout(follow);
  });
  follow();
  window.addEventListener("load", follow, { once: true });  // again once fonts and pictures have settled the layout
})();
