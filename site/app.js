"use strict";
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const rupees = n => "₹" + Math.round(n).toLocaleString("en-IN");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- memory: kept in this browser only ----------
const memo = {};
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem("resham." + k)); return v ?? memo[k] ?? d; } catch { return memo[k] ?? d; } };
const save = (k, v) => { memo[k] = v; try { localStorage.setItem("resham." + k, JSON.stringify(v)); return true; } catch { return false; } };

// ---------- prices ----------
function sumOf(metal, weight, making, stones) {
  const m = Math.round(RATES[metal] * weight), k = Math.round(m * making), t = Math.round((m + k + stones) * GST);
  return { metal: m, making: k, stones, tax: t, total: m + k + stones + t };
}
const priceOf = p => sumOf(p.metal, p.weight, p.making, p.stones);
const ringPrice = d => { const m = DESIGN.metals[d.metal]; return sumOf(m.metal, m.weight, DESIGN.making, Math.round(DESIGN.stones[d.stone].carat * DESIGN.carats[d.carat])); };
const piece = id => PIECES.find(p => p.id === id);
const photo = (n, end = "") => `${n.startsWith("m-") ? "media" : "photos"}/${n}${end}.webp`; // photos added by staff are in media

// ---------- the shop's server ----------
// With the server running, everything is kept there. Opened as a plain file, the shop is a demonstration that keeps things in this browser.
let live = false, down = false, me = null, orderKey = null, market = null, payOn = null, latest = "";
// Prices and stock move while the page is open, so it looks again each minute, but never under somebody's hands
setInterval(async () => { if (!live || document.hidden || dlg.open || panel.open) return; try { const d = await api("GET", "shop", null, 8000); if (JSON.stringify(d) !== latest && !dlg.open && !panel.open) { await connect(); refresh(); } } catch {} }, 60000);
async function api(method, path, body, wait = 20000) {
  let r; try { r = await fetch("api/" + path, { method, headers: { "X-Resham": "1", ...(body ? { "Content-Type": "application/json" } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout?.(wait) }); }
  catch { throw { error: "The shop cannot be reached. Check your connection and try again" }; }
  const d = await r.json().catch(() => null); if (!r.ok) throw { status: r.status, error: d?.error || "Something went wrong. Please try again", field: d?.field }; return d;
}
// Online, the slow part of protecting a password happens on this device, and only the scrambled result is sent
let stretch = false;
async function secret(kind, who, pw) {
  if (!stretch) return pw; const e = new TextEncoder(), k = await crypto.subtle.importKey("raw", e.encode(pw), "PBKDF2", false, ["deriveBits"]);
  return [...new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-512", salt: e.encode(`resham:${kind}:${who.trim().toLowerCase()}`), iterations: 210000 }, k, 256))].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function connect() {
  if (!location.protocol.startsWith("http")) return;
  try {
    const d = await api("GET", "shop", null, 8000); Object.assign(SHOP, d.shop); Object.assign(RATES, d.rates); GST = d.gst; Object.assign(SIZES, d.sizes); Object.assign(DESIGN, d.design); PIECES.splice(0, PIECES.length, ...d.pieces); stretch = !!d.stretch; market = d.market; payOn = d.pay; latest = JSON.stringify(d);
    live = true; down = false; bag = bag.filter(known); await whoami();
  } catch (e) { down = e.status !== 404; } // 404 means these pages are hosted without the server
}
async function whoami() {
  try { me = await api("GET", "me"); } catch { return; } if (!me.customer) return void (me = null);
  const both = [...new Set([...me.saved, ...saved])].filter(piece), grew = both.length > me.saved.length; saved = both; save("saved", saved); if (grew) keepSaved(); counts();
  const f = $("#visitForm"); f.elements.name.value ||= me.customer.name; f.phone.value ||= me.customer.phone;
}
const keepSaved = () => { if (me) api("PUT", "saved", { saved }).catch(() => {}); };
async function send(f, work) { // one press, one request; anything wrong is shown beside its field
  const b = $("[type=submit]", f); if (b.disabled) return; b.disabled = true; toastBox.classList.remove("on");
  try { if (down) { await connect(); if (down) throw { error: "The shop cannot be reached. Nothing was sent. Try again in a moment" }; } await work(); }
  catch (e) { if (e.field && f.elements[e.field]) check(f, [[e.field, () => false, e.error]]); else toast(e.error || "Something went wrong. Please try again"); if (f.id === "orderForm" && e.status === 409) { await connect(); refresh(); openPanel("bag"); } }
  finally { b.disabled = false; }
}

// ---------- bag ----------
// a line is { id, size, qty } for a piece, or { ring: {metal, stone, carat}, size, engraving, qty } for a designed ring
const known = l => l && Number.isInteger(l.qty) && l.qty > 0 && (l.ring ? DESIGN.metals[l.ring.metal] && DESIGN.stones[l.ring.stone] && DESIGN.carats[l.ring.carat] : piece(l.id));
let bag = load("bag", []); bag = Array.isArray(bag) ? bag.filter(known) : []; // checked again once the server has answered
let saved = load("saved", []); saved = Array.isArray(saved) ? saved.filter(piece) : [];
const each = l => l.ring ? ringPrice(l.ring).total : priceOf(piece(l.id)).total;
const bagTotal = () => bag.reduce((s, l) => s + each(l) * l.qty, 0);
function describe(l) {
  if (l.ring) return { name: "Your ring", img: photo(`ring-${l.ring.metal}-${l.ring.stone}`), text: `${DESIGN.stones[l.ring.stone].name}, ${l.ring.carat} ct, ${DESIGN.metals[l.ring.metal].name.toLowerCase()}. Size ${l.size}.` + (l.engraving ? ` Engraved “${l.engraving}”.` : "") };
  const p = piece(l.id); return { name: p.name, img: photo(p.photo, "-s"), text: p.kind + (l.size ? `. ${SIZES[p.size].label} ${l.size}.` : "") };
}
function addToBag(l) {
  const shot = l.ring ? $(".stage img:not(.out)") : $(".shots > img:not(.out)"), from = shot?.getBoundingClientRect(), src = shot?.currentSrc || shot?.src;
  const key = x => JSON.stringify([x.id, x.ring && [x.ring.metal, x.ring.stone, x.ring.carat], x.size, x.engraving || ""]), old = bag.find(x => key(x) === key(l));
  if (old) old.qty = Math.min(9, old.qty + 1); else bag.push({ ...l, qty: 1 });
  keepBag(); openPanel("bag"); if (shot && from.width) Motion.fly(src, from, panel, $$("#panel .row img")[old ? bag.indexOf(old) : bag.length - 1]); $$("[data-count=bag]").forEach(Motion.pop);
}
function keepBag() { orderKey = null; save("bag", bag); counts(); }
function counts() {
  const b = bag.reduce((s, l) => s + l.qty, 0);
  $$("[data-count=bag]").forEach(e => e.textContent = b || ""); $$("[data-count=saved]").forEach(e => e.textContent = saved.length || "");
}
const toastBox = $("#toast"); // shown inside whatever is open, so it is never hidden behind it
let toastT; function toast(t) { const e = toastBox; (panel.open ? panel : dlg.open ? dlg : document.body).append(e); e.textContent = t; e.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove("on"), 4200); }

// ---------- the wall ----------
let TYPES = [];
// Large pictures take four places. If the pieces would leave a hole, the wall uses even rows instead.
function fits(list, across) {
  const g = []; for (const p of list) { const n = p.big ? 2 : 1; place: for (let y = 0; ; y++) for (let x = 0; x + n <= across; x++) { let free = true; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (g[y + j]?.[x + i]) free = false; if (free) { for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) (g[y + j] ||= [])[x + i] = 1; break place; } } }
  return g.every(r => { for (let i = 0; i < across; i++) if (!r[i]) return false; return true; });
}
const heart = id => `<button type="button" class="heart" data-save="${id}" aria-pressed="${saved.includes(id)}" aria-label="Save ${esc(piece(id).name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.500S3.500 15.500 3.500 9.200A4.700 4.700 0 0 1 12 6.500a4.700 4.700 0 0 1 8.500 2.700c0 6.300-8.500 11.300-8.500 11.300Z"/></svg></button>`;
let shown = "All";
function wall() {
  TYPES = [...new Set(PIECES.map(p => p.type))]; if (!TYPES.includes(shown)) shown = "All";
  const list = PIECES.filter(p => shown === "All" || p.type === shown);
  $("#filters").innerHTML = ["All", ...TYPES].map(t => `<button type="button" data-type="${esc(t)}" aria-pressed="${t === shown}">${esc(t)}</button>`).join("");
  $("#wall").classList.toggle("few", shown !== "All" || !fits(list, 4) || !fits(list, 2));
  $("#wall").innerHTML = list.map(p => `<article class="tile${p.big ? " big" : ""}" data-key="${p.id}" data-tone="${p.tone}"><a href="#piece/${p.id}">
    <img src="${photo(p.photo, "-s")}" srcset="${photo(p.photo, "-s")} 560w, ${photo(p.photo)} ${p.big && !p.photo.startsWith("m-") ? 1400 : 1100}w" sizes="${p.big ? "(max-width: 1000px) 100vw, 50vw" : "(max-width: 1000px) 50vw, 25vw"}" width="1100" height="1100" loading="lazy" decoding="async" alt="">
    <img data-src="${photo(p.photo, "-close")}" width="940" height="940" alt="" decoding="async">
    <span class="sum"><strong>${esc(p.name)}</strong><span class="kind">${esc(p.kind)}</span><span class="cost">${p.stock === 0 ? "Out of stock" : rupees(priceOf(p).total)}</span></span></a>${heart(p.id)}</article>`).join("");
  Motion.watch($$(".tile"));
}
// the second picture is fetched only when someone points at the tile
$("#wall").addEventListener("pointerover", e => {
  if (e.pointerType !== "mouse") return;
  const i = e.target.closest(".tile")?.querySelector("img[data-src]"); if (!i) return;
  i.onload = () => i.classList.add("ready"); i.src = i.dataset.src; i.removeAttribute("data-src");
});

// ---------- a piece up close ----------
const dlg = $("#piece"), panel = $("#panel");
const hold = () => document.body.classList.toggle("held", dlg.open || panel.open);
function showPiece(id) {
  const p = piece(id); if (!p) return;
  const s = priceOf(p), z = SIZES[p.size];
  dlg.dataset.tone = p.tone;
  dlg.innerHTML = `<button type="button" class="x" data-close>Close</button>
  <div class="shots"><img style="background:url(${photo(p.photo, "-s")}) center/cover" src="${photo(p.photo)}" alt="${esc(p.kind)}" width="1100" height="1100"><img class="out" src="${photo(p.photo, "-close")}" alt="${esc(p.kind)}, close up" width="940" height="940">
    <div class="swap" role="group" aria-label="Pictures"><button type="button" data-shot="0" aria-pressed="true" aria-label="Whole piece"><img src="${photo(p.photo, "-s")}" alt=""></button><button type="button" data-shot="1" aria-pressed="false" aria-label="Close up"><img src="${photo(p.photo, "-close")}" alt=""></button></div></div>
  <div class="facts"><div><h2 id="pieceName" tabindex="-1">${esc(p.name)}</h2><p class="mean">${p.means ? `Hindi for ${esc(p.means)}. ` : ""}${esc(p.kind)}.${p.stock > 0 ? ` ${p.stock} left.` : ""}</p></div>
    <p>${esc(p.about)}</p>
    <form class="buy" data-buy="${p.id}">${z ? `<label>${z.label}<select name="size">${z.options.map(o => `<option${o === z.start ? " selected" : ""}>${o}</option>`).join("")}</select></label>` : ""}${p.stock === 0 ? `<button class="btn pale" type="button" data-try="${p.id}">Out of stock. Ask us to make one</button>` : `<button class="btn pale" type="submit">Add to bag, ${rupees(s.total)}</button>`}</form>
    <table class="sumtable"><caption>How the price adds up</caption><tbody>
      <tr><th scope="row">${esc(p.metal)}, ${p.weight} g at ${rupees(RATES[p.metal])}</th><td>${rupees(s.metal)}</td></tr>
      <tr><th scope="row">Making, ${Math.round(p.making * 100)}%</th><td>${rupees(s.making)}</td></tr>
      ${p.stones ? `<tr><th scope="row">${esc(p.set)}</th><td>${rupees(s.stones)}</td></tr>` : ""}
      <tr><th scope="row">GST, ${GST * 100}%</th><td>${rupees(s.tax)}</td></tr>
      <tr><th scope="row">Total</th><td>${rupees(s.total)}</td></tr></tbody></table>
    <div class="keep"><button type="button" class="link" data-save="${p.id}" data-words aria-pressed="${saved.includes(p.id)}">${saved.includes(p.id) ? "Saved" : "Save for later"}</button>
      <button type="button" class="link" data-try="${p.id}">Try it on in person</button>${p.size === "ring" ? `<button type="button" class="link" data-open="sizes">Find your ring size</button>` : ""}</div></div>`;
  if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; $("#pieceName").focus({ preventScroll: true }); hold();
}
const base = () => location.pathname + location.search;
// the picture grows out of its tile, and goes back to it
let near = ""; const tileShot = id => $(`.tile a[href="#piece/${id}"] img`);
const closePiece = () => { if (dlg.open) Motion.morph(() => dlg.close(), $(".shots > img:not(.out)"), () => tileShot(near)); };
dlg.addEventListener("cancel", e => { if (e.target === dlg) { e.preventDefault(); closePiece(); } });
const readHash = () => { const m = location.hash.match(/^#piece\/([a-z0-9]+)$/); if (!m || !piece(m[1])) return closePiece(); const was = dlg.open; near = m[1]; if (was) showPiece(near); else Motion.morph(() => showPiece(near), tileShot(near), () => $(".shots > img")); };
addEventListener("hashchange", readHash);
dlg.addEventListener("close", () => { if (location.hash.startsWith("#piece/")) history.replaceState(null, "", base()); hold(); });
panel.addEventListener("close", hold);
for (const d of [dlg, panel]) d.addEventListener("click", e => { if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right) d === dlg ? closePiece() : d.close(); } });

let swipe = null; // slide sideways on the picture to change it
dlg.addEventListener("pointerdown", e => { swipe = e.target.closest(".shots") && !e.target.closest("button") ? e.clientX : null; });
dlg.addEventListener("pointerup", e => { if (swipe === null) return; const d = e.clientX - swipe; swipe = null; if (Math.abs(d) > 40) $(`[data-shot="${d < 0 ? 1 : 0}"]`).click(); });
// ---------- side panel ----------
const head = t => `<button type="button" class="x" data-close>Close</button><h2 id="panelHead" tabindex="-1">${t}</h2>`;
const VIEWS = {
  bag() {
    if (!bag.length) return head("Your bag") + `<p>Nothing here yet. Choose a piece from the collection, or design a ring of your own.</p><p><a class="btn" href="#collection" data-close>See the collection</a></p>`;
    return head("Your bag") + bag.map((l, i) => { const d = describe(l); return `<div class="row"><img src="${d.img}" alt="" width="96" height="96"><div><strong>${esc(d.name)}</strong><small>${esc(d.text)}</small>
      <span class="count"><button type="button" data-qty="${i},-1" aria-label="One fewer ${esc(d.name)}">−</button><span>${l.qty}</span><button type="button" data-qty="${i},1" aria-label="One more ${esc(d.name)}"${l.qty > 8 ? " disabled" : ""}>+</button></span></div>
      <div class="cost">${rupees(each(l) * l.qty)}</div></div>`; }).join("") + `<div class="sumup"><span>Total, with GST</span><span>${rupees(bagTotal())}</span></div><button type="button" class="btn" data-open="checkout">Go to checkout</button>`;
  },
  checkout() {
    if (!bag.length) return VIEWS.bag();
    return head("Checkout") + `<form id="orderForm" novalidate>
      <label>Your name <input name="name" autocomplete="name" value="${esc(me?.customer.name || "")}" required></label>
      <label>Phone <input name="phone" type="tel" inputmode="tel" autocomplete="tel" value="${esc(me?.customer.phone || "")}" required></label>
      <fieldset><legend>How would you like it?</legend><label><input type="radio" name="how" value="Collect from the shop" checked> Collect it from the shop</label><label><input type="radio" name="how" value="Deliver"> Deliver it, insured, at no charge</label></fieldset>
      <div id="addr" hidden><label>Address <textarea name="address" rows="3" autocomplete="street-address"></textarea></label><label>PIN code <input name="pin" inputmode="numeric" maxlength="6" autocomplete="postal-code"></label></div>
      ${payOn ? `<fieldset><legend>How would you like to pay?</legend><label><input type="radio" name="pay" value="online" checked> Now, online with ${esc(payOn.name)}</label><label><input type="radio" name="pay" value="shop"> When I collect or receive it</label></fieldset>` : ""}
      <div class="sumup"><span>To pay</span><span>${rupees(bagTotal())}</span></div>
      <p class="small">${payOn ? `Online payments are handled by ${esc(payOn.name)}. We never see your card or bank details.` : "Nothing is charged now. We call to confirm, and you pay when you collect or receive your order."}</p>
      <button class="btn" type="submit">Place the order</button><button type="button" class="link" data-open="bag">Back to your bag</button></form>`;
  },
  thanks(o) { return head("Thank you") + `<svg class="gem" viewBox="0 0 64 56" aria-hidden="true"><path pathLength="1" d="M14 3h36l12 16-30 34L2 19 14 3ZM2 19h60M14 3l9 16 9-16 9 16 9-16M23 19l9 34 9-34"/></svg><p>Order <strong>${esc(o.id)}</strong> is placed, for ${rupees(o.total)}.</p>${o.link ? `<p><a class="btn" href="${esc(o.link.url)}" target="_blank" rel="noopener noreferrer">Pay ${rupees(o.total)} with ${esc(o.link.name)}</a></p><p>The page opens in a new tab. If it asks for a note or reference, write <strong>${esc(o.id)}</strong>.</p>` : ""}<p>${o.how === "Deliver" ? "We will call to confirm before we send it." : "We will call when it is ready to collect."}</p>${live ? "" : `<p class="small">This is a demonstration: the order is kept in this browser only.</p>`}<p><button type="button" class="btn" data-close>Keep looking</button></p>`; },
  saved() {
    return head("Saved pieces") + (saved.length ? saved.map(id => { const p = piece(id); return `<div class="row"><a href="#piece/${id}" data-close><img src="${photo(p.photo, "-s")}" alt="" width="96" height="96"></a><div><strong>${esc(p.name)}</strong><small>${esc(p.kind)}</small><a class="link" href="#piece/${id}" data-close>See it</a> <button type="button" class="link" data-save="${id}" data-gone aria-pressed="true" aria-label="Remove ${esc(p.name)}">Remove</button></div><div class="cost">${rupees(priceOf(p).total)}</div></div>`; }).join("") : `<p>Press the heart on any picture to keep it here.</p>`);
  },
  account() {
    if (!live) return VIEWS.orders();
    if (!me) return head("Sign in") + `<form id="signin" novalidate><label>Email <input name="email" type="email" autocomplete="email"></label><label>Password <input name="password" type="password" autocomplete="current-password"></label><button class="btn" type="submit">Sign in</button></form><p><button type="button" class="link" data-open="join">Create an account</button></p><p><button type="button" class="link" data-open="reset">I have forgotten my password</button></p>`;
    return head(esc(me.customer.name)) + `<p>${esc(me.customer.email)}<br>${esc(me.customer.phone)}</p>` + VIEWS.orders().replace(/^.*?<\/h2>/s, "<h3>Orders</h3>") + `<p><button type="button" class="link" data-open="saved">Saved pieces</button></p><p><button type="button" class="link" data-signout>Sign out</button></p><details><summary>Delete my account</summary><form id="forget" novalidate><p class="small">This removes your sign-in and saved pieces. The shop keeps past orders for its records.</p><label>Password <input name="password" type="password" autocomplete="current-password"></label><button class="btn" type="submit">Delete my account</button></form></details>`;
  },
  join: () => head("Create an account") + `<form id="signup" novalidate><label>Your name <input name="name" autocomplete="name"></label><label>Phone <input name="phone" type="tel" inputmode="tel" autocomplete="tel"></label><label>Email <input name="email" type="email" autocomplete="email"></label><label>Password, 10 or more characters <input name="password" type="password" autocomplete="new-password"></label><button class="btn" type="submit">Create my account</button></form><p><button type="button" class="link" data-open="account">I already have an account</button></p>`,
  reset: () => head("Choose a new password") + `<p>Call or visit the shop and we will give you a code. It works for one day.</p><form id="reset" novalidate><label>Email <input name="email" type="email" autocomplete="email"></label><label>Code from the shop <input name="code" autocomplete="one-time-code" autocapitalize="characters"></label><label>New password, 10 or more characters <input name="password" type="password" autocomplete="new-password"></label><button class="btn" type="submit">Save and sign in</button></form>`,
  orders() {
    const o = me ? me.orders : load("orders", []), v = me ? me.visits : load("visits", []);
    return head("Your orders") + (o.length || v.length ? o.map(x => `<div class="row" style="grid-template-columns:1fr auto"><div><strong>${esc(x.id)}</strong><small>${esc(x.items.join(" "))}</small><small>${esc(x.status)}${x.paid ? ", paid" : ""}</small></div><div class="cost">${rupees(x.total)}</div></div>`).join("") + (v.length ? `<h3>Visits</h3>` + v.map(x => `<div class="row" style="grid-template-columns:1fr auto"><div>${esc(day(x.date))}, ${esc(clock(x.time))}<small>${esc(x.status)}</small></div></div>`).join("") : "") : `<p>${me ? "Orders and visits you book while signed in are listed here." : "Orders and visits you book in this browser are listed here."}</p>`);
  },
  care: () => head("Caring for jewellery") + `<p>Put jewellery on last, after perfume and cream, and take it off first.</p><h3>Gold and diamonds</h3><p>Soak in warm water with a drop of mild soap, brush gently with a soft toothbrush, rinse and pat dry.</p><h3>Pearls</h3><p>Wipe with a soft damp cloth after wearing. Never soak them, and lay them flat so the silk does not stretch.</p><h3>Emeralds</h3><p>Keep them away from hot water, steam and ultrasonic cleaners. A damp cloth is enough.</p><h3>Storing</h3><p>Give each piece its own soft pouch. Diamonds scratch everything, other diamonds included.</p>`,
  sizes: () => head("Find your ring size") + `<p>Wrap a thin strip of paper round your finger, mark where it meets, and measure that length in millimetres.</p><label>Length round the finger <input type="range" id="mm" min="46" max="64" step="0.5" value="52"></label><div class="ringsize"><i></i></div><p class="big-n" id="mmSay" aria-live="polite"></p><p class="small">Measure in the evening, when fingers are at their largest. Between two sizes, choose the larger. This is a guide: we check your size before making a ring.</p>`
};
function openPanel(name, arg) {
  panel.classList.toggle("fresh", !panel.open || panel.dataset.view !== name); panel.dataset.view = name;
  panel.innerHTML = VIEWS[name](arg); if (!panel.open) panel.showModal(); if (toastBox.classList.contains("on")) panel.append(toastBox); panel.scrollTop = 0; hold();
  if (name === "sizes") { const r = $("#mm"); r.oninput = sizeSay; sizeSay(); }
  $("#panelHead").focus({ preventScroll: true });
}
function sizeSay() { // Indian sizes count up one for each millimetre round the inside, from 40
  const mm = +$("#mm").value, n = Math.max(6, Math.min(24, Math.ceil(mm - 40))), d = mm / Math.PI;
  $(".ringsize i").style.cssText = `width:${d * 5}px;height:${d * 5}px`; $("#mmSay").textContent = `${mm} mm is about size ${n}`;
}

// ---------- clicks ----------
const shopBtn = $("#shopBtn"), shopMenu = $("#shopMenu");
const menu = on => { shopMenu.hidden = !on; shopBtn.setAttribute("aria-expanded", on); bar(); };
document.addEventListener("click", e => {
  const t = e.target.closest("button, a"); if (!e.target.closest(".drop")) menu(false); if (!t) return;
  const d = t.dataset;
  if (t === shopBtn) return menu(shopMenu.hidden);
  if (d.type) { const inMenu = shopMenu.contains(t); shown = d.type;
    const show = () => { wall(); $("#wallSay").textContent = `Showing ${$$(".tile").length} pieces`; if (inMenu) menu(false); else $(`#filters [data-type="${CSS.escape(d.type)}"]`).focus({ preventScroll: true }); }; if (inMenu) show(); else Motion.shuffle(() => $$(".tile"), show); return; }
  if (d.save) {
    const on = !saved.includes(d.save); saved = on ? [...saved, d.save] : saved.filter(x => x !== d.save); save("saved", saved); keepSaved(); counts();
    $$(`[data-save="${d.save}"]`).forEach(b => { b.setAttribute("aria-pressed", on); b.classList.toggle("just", on); if ("words" in b.dataset) b.textContent = on ? "Saved" : "Save for later"; });
    if ("gone" in d) Motion.leave(t.closest(".row"), () => openPanel("saved")); else toast(on ? `${piece(d.save).name} saved` : `${piece(d.save).name} removed`); return;
  }
  if (d.shot) { $$(".shots > img").forEach((im, i) => im.classList.toggle("out", i !== +d.shot)); $$("[data-shot]").forEach(b => b.setAttribute("aria-pressed", b === t)); return; }
  if (d.qty) { const [i, n] = d.qty.split(",").map(Number); if (!bag[i] || t.closest(".going")) return; const was = bagTotal(); if (bag[i].qty + n < 1) { const l = bag[i], row = t.closest(".row"); row.classList.add("going"); return Motion.leave(row, () => { bag = bag.filter(x => x !== l); keepBag(); openPanel("bag"); if (bag.length) Motion.count($(".sumup span:last-child"), bagTotal(), rupees, was); }); }
    bag[i].qty = Math.min(9, bag[i].qty + n); keepBag(); openPanel("bag"); Motion.count($(".sumup span:last-child"), bagTotal(), rupees, was); $$("#panel .row")[i]?.querySelector(".count span").classList.add("tap"); (n > 0 ? $(`[data-qty="${i},1"]:not(:disabled)`) : $(`[data-qty="${i},-1"]`))?.focus(); return; }
  if (d.try) { const p = piece(d.try); dlg.close(); const f = $("#visitForm"); f.note.value = `${p.name}, ${p.kind.toLowerCase()}`; $("#visit").scrollIntoView(); f.elements.name.focus({ preventScroll: true }); return; }
  if ("signout" in d) { api("POST", "signout").then(() => { me = null; saved = []; save("saved", saved); counts(); wall(); openPanel("account"); }).catch(x => toast(x.error)); return; }
  if (d.open) { menu(false); return openPanel(d.open); }
  if ("close" in d) t.closest("dialog") === dlg ? closePiece() : panel.close();
});
addEventListener("keydown", e => { if (e.key === "Escape" && !shopMenu.hidden) { menu(false); shopBtn.focus(); } });

// ---------- forms ----------
const phoneOk = v => /^(?:\+?91|0)?[6-9]\d{9}$/.test(v.replace(/[\s()-]/g, ""));
function check(form, rules) { // shows one plain message under each field that needs fixing
  $$(".bad", form).forEach(b => b.remove()); $$("[aria-invalid]", form).forEach(f => { f.removeAttribute("aria-invalid"); f.removeAttribute("aria-describedby"); });
  let first; for (const [name, ok, say] of rules) {
    const f = form.elements[name]; if (ok(f.value.trim())) continue;
    const id = form.id + "-" + name, b = Object.assign(document.createElement("span"), { className: "bad", id, textContent: say }); f.after(b);
    f.setAttribute("aria-invalid", "true"); f.setAttribute("aria-describedby", id); first ||= f;
  }
  first?.focus(); return !first;
}
const PERSON = [["name", v => v.length > 1, "Enter your name"], ["phone", phoneOk, "Enter a 10-digit Indian mobile number"]];
const code = p => p + "-" + Array.from(crypto.getRandomValues(new Uint8Array(5)), n => "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"[n % 32]).join("");
document.addEventListener("change", e => { if (e.target.name === "how") $("#addr").hidden = e.target.value !== "Deliver"; });
document.addEventListener("submit", e => {
  const f = e.target; e.preventDefault(); const val = n => f.elements[n].value.trim();
  if (f.dataset.buy) return addToBag({ id: f.dataset.buy, size: f.elements.size?.value });
  if (f.id === "ringForm") return addToBag({ ring: { ...ring }, size: $("#ringSize").value, engraving: $("#engrave").value.trim() });
  if (f.id === "orderForm") {
    const deliver = val("how") === "Deliver";
    if (!check(f, [...PERSON, ...(deliver ? [["address", v => v.length > 9, "Enter the full address"], ["pin", v => /^[1-9]\d{5}$/.test(v), "Enter a 6-digit PIN code"]] : [])])) return;
    if (live || down) return send(f, async () => {
      orderKey ||= code("K") + code("K") + code("K"); const o = await api("POST", "orders", { once: orderKey, lines: bag, name: val("name"), phone: val("phone"), how: val("how"), address: val("address"), pin: val("pin"), total: bagTotal(), ...(payOn ? { pay: val("pay") } : {}) });
      bag = []; keepBag(); openPanel("thanks", o); if (me) whoami();
    });
    const o = { id: code("R"), at: new Date().toISOString(), name: val("name"), phone: val("phone"), how: val("how"), address: deliver ? `${val("address")}, ${val("pin")}` : "", items: bag.map(l => { const d = describe(l); return `${l.qty} × ${d.name}: ${d.text}`; }), total: bagTotal(), status: "New" };
    if (!save("orders", [o, ...load("orders", [])])) return toast("This browser is blocking storage, so the order was not placed");
    bag = []; keepBag(); return openPanel("thanks", o);
  }
  if (f.id === "visitForm") {
    if (!check(f, [...PERSON, ["date", dateOk, `Choose a day from tomorrow onwards. We are closed on ${closed()}`], ["time", v => !!v, "Choose a time"]])) return;
    const booked = v => { f.reset(); if (me) { f.elements.name.value = me.customer.name; f.phone.value = me.customer.phone; } $(".done", f).textContent = `Booked for ${day(v.date)} at ${clock(v.time)}. See you then.`; };
    if (live || down) return send(f, async () => { booked(await api("POST", "visits", { name: val("name"), phone: val("phone"), date: val("date"), time: val("time"), note: val("note") })); if (me) whoami(); });
    const taken = load("visits", []); if (taken.some(v => v.date === val("date") && v.time === val("time") && v.status !== "Cancelled")) return void check(f, [["time", () => false, "That time is taken. Choose another"]]);
    if (!save("visits", [{ id: code("V"), at: new Date().toISOString(), name: val("name"), phone: val("phone"), date: val("date"), time: val("time"), note: val("note"), status: "New" }, ...taken])) return toast("This browser is blocking storage, so the visit was not booked");
    return booked({ date: val("date"), time: val("time") });
  }
  if (f.id === "letterForm") {
    if (!check(f, [["email", v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), "Enter an email address, like name@example.com"]])) return;
    if (live || down) return send(f, async () => { await api("POST", "letters", { email: val("email") }); f.reset(); $(".done", f).textContent = "You are on the list."; });
    const l = load("letters", []), m = val("email").toLowerCase(); if (!l.includes(m)) save("letters", [m, ...l]); f.reset(); $(".done", f).textContent = "You are on the list."; return;
  }
  const EMAIL = ["email", v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), "Enter an email address, like name@example.com"], NEW = ["password", () => f.elements.password.value.length > 9, "Use at least 10 characters"];
  const inside = async (path, body) => { await api("POST", path, { ...body, password: await secret("customer", body.email, f.elements.password.value) }); await whoami(); wall(); openPanel("account"); };
  if (f.id === "signin" && check(f, [EMAIL, ["password", v => !!v, "Enter your password"]])) send(f, () => inside("signin", { email: val("email") }));
  if (f.id === "signup" && check(f, [...PERSON, EMAIL, NEW])) send(f, () => inside("signup", { name: val("name"), phone: val("phone"), email: val("email") }));
  if (f.id === "reset" && check(f, [EMAIL, ["code", v => !!v, "Enter the code from the shop"], NEW])) send(f, () => inside("reset", { email: val("email"), code: val("code") }));
  if (f.id === "forget" && check(f, [["password", v => !!v, "Enter your password"]])) send(f, async () => { await api("DELETE", "me", { password: await secret("customer", me.customer.email, f.elements.password.value) }); me = null; panel.close(); toast("Your account is deleted"); });
});
// times that are already booked cannot be picked
$("#visitForm").date.addEventListener("change", async e => { if (!live || !e.target.value) return; try { const { taken } = await api("GET", "visits?date=" + encodeURIComponent(e.target.value)); for (const o of $("#visitForm").time.options) if (o.value) { o.disabled = taken.includes(o.value); o.textContent = clock(o.value) + (o.disabled ? ", taken" : ""); } } catch {} });

// ---------- days ----------
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const from = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const day = s => from(s).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
const clock = t => { const [h, m] = t.split(":"); return `${h % 12 || 12}${m === "00" ? "" : ":" + m} ${h < 12 ? "am" : "pm"}`; };
const ahead = n => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); };
const closed = () => ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].filter((_, i) => !SHOP.open.days.includes(i)).map(d => d + "s").join(" and ") || "no day";
const dateOk = v => /^\d{4}-\d\d-\d\d$/.test(v) && v >= iso(ahead(1)) && v <= iso(ahead(90)) && SHOP.open.days.includes(from(v).getDay());

// ---------- ring designer ----------
const ring = { metal: "yellow", stone: "diamond", carat: "1.00" };
const DOTS = { yellow: "#e8b04a", rose: "#e3a184", white: "#e4e2df", diamond: "#f2f6ff", ruby: "#b3082f", emerald: "#0d7a45", sapphire: "#1c3fae" };
function drawRing(first) {
  const s = DESIGN.stones[ring.stone], src = photo(`ring-${ring.metal}-${ring.stone}`), alt = `${s.name} ring in ${DESIGN.metals[ring.metal].name.toLowerCase()}`;
  Motion.count($("#ringPrice"), ringPrice(ring).total, rupees);
  const a = $("#ringA"), b = $("#ringB"), front = a.classList.contains("out") ? b : a, back = front === a ? b : a;
  if (first && a.getAttribute("src")) return;
  if (first) { a.src = src; a.alt = alt; b.classList.add("out"); $("#design").dataset.tone = s.tone; return; }
  back.onload = () => { if (!back.src.endsWith(`ring-${ring.metal}-${ring.stone}.webp`)) return; back.classList.remove("out"); front.classList.add("out"); back.alt = alt; back.removeAttribute("aria-hidden"); front.alt = ""; front.setAttribute("aria-hidden", "true"); Motion.wash($("#design"), s.tone, $("#stones input:checked").nextElementSibling); };
  if (front.src.endsWith(src)) return; back.loading = "eager"; back.removeAttribute("src"); back.src = src;
}

// ---------- the light in the opening picture ----------
// Wide screens have nine pictures lit from left to right, tall screens five. Mouse and finger both move the light.
function light() {
  const net = navigator.connection, hero = $(".hero"), c = $("#light"), hint = $("#hint"), x = c.getContext("2d"), tall = matchMedia("(max-aspect-ratio: 1/1)");
  if (calm || net?.saveData || /2g|3g/.test(net?.effectiveType || "") || navigator.deviceMemory <= 2) return; // the still picture stays
  let frames = [], N = 0, at = 0, to = 0, run = 0, mine = false, turn = 0, last = 0, late = 0, weak = false;
  const away = () => scrollY > hero.offsetHeight * .75;
  const draw = now => {
    run = 0; if (!frames.length) return;
    // a device that cannot keep up gets a still picture instead of a jerky one
    if (now && last && now - last < 1000 && now - last > 45) { if (++late > 3) { weak = true; to = at = up() ? 1 : 4; } } else if (late) late -= .5; last = now || 0;
    at += (to - at) * .16; if (Math.abs(to - at) < .004) at = to;
    const i = Math.min(N - 2, Math.floor(at)), k = at - i; x.globalAlpha = 1; x.drawImage(frames[i], 0, 0); if (k > .004) { x.globalAlpha = k; x.drawImage(frames[i + 1], 0, 0); }
    if (at !== to && !away()) run = requestAnimationFrame(draw);
  };
  const up = () => N === 5;
  const go = v => { if (weak || away()) return; to = Math.max(0, Math.min(N - 1, v)); if (!run) { last = 0; run = requestAnimationFrame(draw); } };
  const start = async () => {
    const my = ++turn, up = tall.matches, n = up ? 5 : 9; c.classList.remove("on"); frames = [];
    let got; try { got = await Promise.all(Array.from({ length: n }, async (_, i) => { const m = new Image(); m.src = photo((up ? "hero-tall-" : "hero-") + i); await m.decode(); return m; })); } catch { return; }
    if (my !== turn) return; // the screen was turned while loading
    frames = got; N = n; c.width = got[0].naturalWidth; c.height = got[0].naturalHeight; at = to = up ? 1 : 4; draw(); c.classList.add("on");
    if (mine) return; // one slow sweep shows what the light does, then it belongs to the visitor
    [[250, .9], [1500, .12], [2900, up ? .25 : .5]].forEach(([ms, v]) => setTimeout(() => { if (!mine && my === turn) go(v * (n - 1)); }, ms));
    hint.textContent = matchMedia("(hover: hover)").matches ? "Move across the picture to move the light" : "Slide across the picture to move the light";
    setTimeout(() => { if (!mine && !weak && my === turn) hint.hidden = false; }, 3400);
  };
  hero.addEventListener("pointermove", e => { if (!frames.length) return; mine = true; hint.classList.add("off"); go(e.clientX / innerWidth * (N - 1)); }, { passive: true });
  tall.addEventListener("change", start); if (document.readyState === "complete") start(); else addEventListener("load", start, { once: true });
}
// ---------- start ----------
const topBar = $(".bar"); function bar() { topBar.classList.toggle("on", scrollY > $(".hero").offsetHeight - 90 || !shopMenu.hidden); }
addEventListener("scroll", bar, { passive: true }); addEventListener("resize", bar);
// the shop's own details, as staff last saved them
function details() {
  $("#payNote").textContent = "A demonstration shop. The pieces are computer-made pictures" + (payOn ? "." : ", and no payment is taken.");
  document.title = `${SHOP.name} | Fine jewellery`; $$("[data-name]").forEach(e => e.textContent = SHOP.name);
  $("#address").innerHTML = `${esc(SHOP.address)}<br>${esc(SHOP.hours)}<br><a href="tel:${esc(SHOP.phone.replace(/\s/g, ""))}">${esc(SHOP.phone)}</a><br><a href="mailto:${esc(SHOP.email)}">${esc(SHOP.email)}</a>`;
  const t = $("#visitForm").time, was = t.value; t.innerHTML = `<option value="">Choose</option>` + SHOP.open.slots.map(s => `<option value="${s}">${clock(s)}</option>`).join(""); t.value = SHOP.open.slots.includes(was) ? was : "";
}
function refresh() { details(); wall(); drawRing(true); counts(); $("#rates").innerHTML = Object.entries(RATES).map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${rupees(v)}</td></tr>`).join("");
  $("#ratesAt").textContent = market?.auto && market.at ? "These follow the market. Updated " + new Date(market.at).toLocaleString("en-IN", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }) + "." : ""; }
function paint() {
wall();
{ const t = new Date(), q = QUOTES[Math.floor(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / 864e5) % QUOTES.length]; Motion.words($("#quoteText"), q[0]); $("#quoteBy").textContent = `${q[1]}, ${q[2]}`; }
shopMenu.innerHTML = TYPES.map(t => `<a href="#collection" data-type="${esc(t)}"><img src="${photo(PIECES.find(p => p.type === t && p.big)?.photo || PIECES.find(p => p.type === t).photo, "-s")}" alt="" width="560" height="560" loading="lazy"><span>${esc(t)}</span></a>`).join("") + `<div class="more"><a href="#design">Design a ring</a><a href="#visit">Visit the shop</a><button type="button" data-open="saved">Saved pieces</button><button type="button" data-open="account">Your account</button></div>`;
$$(".more a").forEach(a => a.addEventListener("click", () => menu(false)));
const radios = (name, list) => list.map(([v, label, dot]) => `<label><input type="radio" name="${name}" value="${v}"${ring[name] === v ? " checked" : ""}><span>${dot ? `<i style="--dot:${dot}"></i>` : ""}${esc(label)}</span></label>`).join("");
$("#stones").innerHTML = radios("stone", Object.entries(DESIGN.stones).map(([k, v]) => [k, v.name, DOTS[k]]));
$("#metals").innerHTML = radios("metal", Object.entries(DESIGN.metals).map(([k, v]) => [k, v.name, DOTS[k]]));
$("#carats").innerHTML = radios("carat", Object.keys(DESIGN.carats).map(k => [k, k]));
$("#ringForm").addEventListener("change", e => { if (e.target.name in ring) { ring[e.target.name] = e.target.value; drawRing(); } });
$("#ringSize").innerHTML = SIZES.ring.options.map(o => `<option${o === SIZES.ring.start ? " selected" : ""}>${o}</option>`).join("");
{ const f = $("#visitForm"); f.date.min = iso(ahead(1)); f.date.max = iso(ahead(90)); }
refresh(); Motion.watch([$("#quoteText"), $(".price table")]); readHash();
}
Motion.lift($$(".quote h2, .quote footer, .design form > *:not(h2), .price p, .where p, #address, .visit form > *:not(.done), .foot form, .foot li, .foot > p"));
for (const h of $$(".say h1, #colHead, #desHead, #priceHead, #visitHead")) { Motion.words(h); Motion.watch([h]); }
bar(); light(); connect().then(paint);
