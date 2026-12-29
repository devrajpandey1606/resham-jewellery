"use strict";
// Everything that moves. One idea throughout: light passing over silk.
// Only transform and opacity are animated, which phones can do without redrawing the page.
// People who ask their device for less motion get none of it, and the shop works the same without this file's effects.
const Motion = (() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches, root = document.documentElement, EASE = "cubic-bezier(.2,.7,.2,1)";
  if (!still) root.classList.add("moves");
  const onScreen = r => r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;

  // ---------- things that unveil as they come into view, once ----------
  const seen = new Set();
  const eye = still || !("IntersectionObserver" in window) ? null : new IntersectionObserver(list => {
    list.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left).forEach((e, i) => {
      const t = e.target; t.style.setProperty("--wait", Math.min(i, 5) * 90 + "ms"); t.classList.add("in"); if (t.dataset.key) seen.add(t.dataset.key); eye.unobserve(t);
    });
  }, { rootMargin: "0px 0px -2% 0px", threshold: .02 });
  // the last lines of the page can never rise past the edge, so reaching the end shows whatever is left
  if (eye) addEventListener("scroll", () => { if (scrollY + innerHeight > root.scrollHeight - 60) for (const e of document.querySelectorAll(".lift:not(.in)")) { e.classList.add("in"); eye.unobserve(e); } }, { passive: true });
  const watch = els => { for (const el of els) if (!eye || seen.has(el.dataset.key)) el.classList.add("in", "seen"); else eye.observe(el); };

  // ---------- lettering that rises word by word ----------
  function words(el, text = el.textContent) {
    el.textContent = ""; text.trim().split(/\s+/).forEach((w, i) => { const a = document.createElement("span"), b = document.createElement("span"); a.className = "word"; b.textContent = w; b.style.setProperty("--n", i); a.append(b); el.append(i ? " " : "", a); });
    el.classList.add("split");
  }

  // ---------- one picture becoming another ----------
  async function ready(img) { if (img && !img.complete) await Promise.race([img.decode().catch(() => {}), new Promise(r => setTimeout(r, 260))]); }
  function morph(change, from, to) {
    if (still || !document.startViewTransition || document.hidden) return change();
    const a = from && onScreen(from.getBoundingClientRect()) ? from : null; let b; if (a) a.style.viewTransitionName = "piece"; root.dataset.morph = "piece";
    const t = document.startViewTransition(async () => { if (a) a.style.viewTransitionName = ""; change(); b = to(); await ready(b); if (a && b && onScreen(b.getBoundingClientRect())) b.style.viewTransitionName = "piece"; });
    t.ready.catch(() => {}); t.finished.catch(() => {}).then(() => { if (b) b.style.viewTransitionName = ""; delete root.dataset.morph; });
  }
  // tiles glide to their new places when the collection is filtered
  function shuffle(tiles, change) {
    if (still || !document.startViewTransition || document.hidden) return change();
    const name = on => { for (const t of tiles()) t.style.viewTransitionName = on && onScreen(t.getBoundingClientRect()) ? "tile-" + t.dataset.key : ""; };
    name(true); root.dataset.morph = "wall"; const t = document.startViewTransition(() => { change(); name(true); }); t.ready.catch(() => {}); t.finished.catch(() => {}).then(() => { name(false); delete root.dataset.morph; });
  }

  // ---------- a new colour spreading out from what was touched ----------
  let washing = null;
  function wash(section, tone, at) {
    const form = section.querySelector("form"), done = () => { section.dataset.tone = tone; delete form.dataset.tone; };
    if (washing) { washing.end(); washing = null; } if (still || section.dataset.tone === tone || !at) return done();
    const s = section.getBoundingClientRect(), r = at.getBoundingClientRect(), x = r.left + r.width / 2 - s.left, y = r.top + r.height / 2 - s.top, far = Math.hypot(Math.max(x, s.width - x), Math.max(y, s.height - y));
    const d = document.createElement("div"); d.className = "wash"; d.dataset.tone = tone; d.style.left = x + "px"; d.style.top = y + "px"; section.prepend(d);
    const a = d.animate([{ transform: "scale(0)" }, { transform: `scale(${far / 90})` }], { duration: 820, easing: "cubic-bezier(.45,.05,.25,1)", fill: "forwards" }), late = setTimeout(() => form.dataset.tone = tone, 170);
    let over = false; const end = () => { if (over) return; over = true; clearTimeout(late); section.classList.add("now"); done(); d.remove(); requestAnimationFrame(() => requestAnimationFrame(() => section.classList.remove("now"))); }; washing = { end }; a.finished.then(end, () => {});
  }

  // ---------- numbers that roll to their new value ----------
  const rolls = new WeakMap();
  function count(el, to, show, start) {
    const from = rolls.get(el)?.value ?? start ?? to; cancelAnimationFrame(rolls.get(el)?.frame); if (still || from === to || document.hidden) { el.textContent = show(to); rolls.set(el, { value: to }); return; }
    const t0 = performance.now(), s = { value: from, frame: 0 }; rolls.set(el, s); el.setAttribute("aria-busy", "true");
    const step = t => { const k = Math.min(1, (t - t0) / 620), e = 1 - (1 - k) ** 4; s.value = k === 1 ? to : from + (to - from) * e; el.textContent = show(s.value); if (k < 1) s.frame = requestAnimationFrame(step); else el.removeAttribute("aria-busy"); }; s.frame = requestAnimationFrame(step);
  }

  // ---------- a piece on its way into the bag ----------
  function fly(src, from, panel, row) {
    if (still || !row || !HTMLElement.prototype.showPopover || !from.width) return;
    const p = panel.getBoundingClientRect(), r = row.getBoundingClientRect(), left = innerWidth - panel.offsetWidth + (r.left - p.left), side = Math.min(from.width, from.height), cx = from.left + from.width / 2, cy = Math.min(Math.max(from.top + from.height / 2, 0), innerHeight);
    const i = new Image(); i.src = src; i.alt = ""; i.className = "fly"; i.popover = "manual"; Object.assign(i.style, { left: left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" }); document.body.append(i); i.showPopover(); row.style.opacity = 0;
    const dx = cx - (left + r.width / 2), dy = cy - (r.top + r.height / 2), k = side / r.width, end = () => { row.style.opacity = ""; i.remove(); };
    i.animate([{ transform: `translate(${dx}px,${dy}px) scale(${k})` }, { transform: `translate(${dx * .38}px,${dy * .38 - 46}px) scale(${1 + (k - 1) * .25})`, offset: .55 }, { transform: "none" }], { duration: 720, easing: "cubic-bezier(.35,.05,.2,1)" }).finished.then(end, end);
  }
  const pop = el => { if (!still) el.animate([{ transform: "scale(1)" }, { transform: "scale(1.45)", offset: .35 }, { transform: "scale(1)" }], { duration: 460, delay: 420, easing: EASE }); };

  // ---------- something leaving a list ----------
  function leave(el, then) {
    if (still || !el) return then(); const h = el.offsetHeight; el.style.overflow = "hidden"; let once = false; const end = () => { if (!once) { once = true; then(); } };
    el.animate([{ opacity: 1, transform: "none", height: h + "px" }, { opacity: 0, transform: "translateX(2.5rem)", height: h + "px", offset: .55 }, { opacity: 0, transform: "translateX(2.5rem)", height: "0px", paddingTop: 0, paddingBottom: 0 }], { duration: 340, easing: EASE, fill: "forwards" }).finished.then(end, end); setTimeout(end, 600);
  }
  const lift = els => { for (const e of els) e.classList.add("lift"); watch(els); };

  return { still, leave, lift, watch, words, morph, shuffle, wash, count, fly, pop };
})();
