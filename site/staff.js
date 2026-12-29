"use strict";
const $ = (s, r = document) => r.querySelector(s), out = $("#out");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const rupees = n => "₹" + Math.round(n).toLocaleString("en-IN");
const when = s => new Date(s).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const STEPS = { orders: ["New", "Confirmed", "Ready", "Completed", "Cancelled"], visits: ["New", "Confirmed", "Completed", "Cancelled"] };
const TABS = { orders: ["Orders", "orders"], visits: ["Visits", "visits"], pieces: ["Pieces", "pieces"], prices: ["Prices", "prices"], people: ["Customers", "customers"], shop: ["Shop details", "shop"], payments: ["Payments", "payments"], staff: ["Staff", "owner"], mine: ["My password", ""] };
// Each function an employee can be given, and ready-made sets of them. The server checks every one of these too.
const JOBS = { orders: "See orders and move them along", cancel: "Cancel orders", visits: "Manage visits", pieces: "Edit stock, photos and descriptions", prices: "Set prices and add new pieces", customers: "See customers, their history and the mailing list", payments: "Add the payment gateway and mark orders as paid", shop: "Change the shop's details" };
const ROLES = { Manager: ["orders", "cancel", "visits", "pieces", "prices", "customers", "payments"], Supervisor: ["orders", "cancel", "visits", "pieces", "payments"], Sales: ["orders", "visits"], "Stock keeper": ["pieces"] };
const roleOf = s => s.owner ? "Owner" : Object.keys(ROLES).find(r => ROLES[r].length === s.perms.length && ROLES[r].every(j => s.perms.includes(j))) || "Custom";
const can = j => !j || (j === "owner" ? all.me.owner : all.me.perms.includes(j));
let all = null, tab = "orders", editing = null;

async function api(method, path, body) {
  const raw = body instanceof Blob; let r;
  try { r = await fetch("api/staff/" + path, { method, headers: { "X-Resham": "1", ...(body && !raw ? { "Content-Type": "application/json" } : {}) }, body: raw ? body : body && JSON.stringify(body) }); }
  catch { throw { error: "The shop's server cannot be reached. Is its window still open?" }; }
  const d = await r.json().catch(() => null); if (!r.ok) throw { status: r.status, error: d?.error || "This page needs the shop's server", field: d?.field }; return d;
}
// Online, the slow part of protecting a password happens on this device, and only the scrambled result is sent
let stretch = false;
async function secret(kind, who, pw) {
  if (!stretch) return pw; const e = new TextEncoder(), k = await crypto.subtle.importKey("raw", e.encode(pw), "PBKDF2", false, ["deriveBits"]);
  return [...new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-512", salt: e.encode(`resham:${kind}:${who.trim().toLowerCase()}`), iterations: 210000 }, k, 256))].map(x => x.toString(16).padStart(2, "0")).join("");
}
const long = (pw, field = "password") => { if (pw.length < 12) throw { error: "Use at least 12 characters", field }; return pw; };
let sayT; function say(t) { const e = $("#say"); e.textContent = t; e.classList.add("on"); clearTimeout(sayT); sayT = setTimeout(() => e.classList.remove("on"), 4000); }

const field = (label, name, value = "", more = "") => `<label>${label}<input name="${name}" value="${esc(value)}" ${more}></label>`;
const choose = (label, name, list, value) => `<label>${label}<select name="${name}">${list.map(([v, t]) => `<option value="${esc(v)}"${v === value ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
const pic = (n, end = "") => `${n.startsWith("m-") ? "media" : "photos"}/${n}${end}.webp`;
const table = (heads, rows) => rows.length ? `<div class="wrap"><table><thead><tr>${heads.map(h => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>` : `<p>None yet.</p>`;
const step = (k, x) => `<select data-k="${k}" data-id="${esc(x.id)}" aria-label="Status of ${esc(x.id)}">${STEPS[k].filter(s => k !== "orders" || can("cancel") || (s === "Cancelled") === (x.status === "Cancelled")).map(s => `<option${s === x.status ? " selected" : ""}>${s}</option>`).join("")}</select>`;
const price = p => { const m = Math.round(all.rates[p.metal] * p.weight), k = Math.round(m * p.making); return m + k + p.stones + Math.round((m + k + p.stones) * all.gst); };

const VIEWS = {
  orders: () => `<h2>Orders</h2>` + table(["Order", "Customer", "Pieces", "Delivery", "Total", "Status"], all.orders.map(x => `<tr class="${x.status}"><td><b>${esc(x.id)}</b>\n${when(x.at)}</td><td>${esc(x.name)}\n<a href="tel:${esc(x.phone.replace(/\s/g, ""))}">${esc(x.phone)}</a></td><td>${x.items.map(esc).join("\n")}</td><td>${esc(x.how)}${x.address ? "\n" + esc(x.address) : ""}</td><td>${rupees(x.total)}\n${x.paid ? "<b>Paid</b>" + (x.status === "Cancelled" ? ", refund it" : "") : x.pay === "online" ? "Paying online, not paid yet" : "Pays at the shop"}${can("payments") ? `\n<button data-paid="${esc(x.id)}" data-to="${x.paid ? "" : "yes"}">${x.paid ? "Mark not paid" : "Mark as paid"}</button>` : ""}</td><td>${step("orders", x)}</td></tr>`)) + csv("orders"),
  visits: () => `<h2>Visits</h2>` + table(["When", "Customer", "Wants to see", "Status"], all.visits.map(x => `<tr class="${x.status}"><td><b>${new Date(x.date + "T" + x.time).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</b>\n${esc(x.id)}</td><td>${esc(x.name)}\n<a href="tel:${esc(x.phone.replace(/\s/g, ""))}">${esc(x.phone)}</a></td><td>${esc(x.note)}</td><td>${step("visits", x)}</td></tr>`)) + csv("visits"),
  pieces: () => editing ? form(editing) : `<h2>Pieces</h2>${can("prices") ? `<p><button data-edit="">Add a piece</button></p>` : ""}` + table(["", "Piece", "Price", "In stock", "Shown", ""], all.pieces.map(p => `<tr><td><img src="${pic(p.photo, "-s")}" alt="" width="72" height="72"></td><td><b>${esc(p.name)}</b>\n${esc(p.kind)}</td><td>${rupees(price(p))}</td><td>${p.stock === null ? "Made to order" : p.stock === 0 ? "<b>Out of stock</b>" : p.stock === 1 ? "<b>1 left</b>" : p.stock + " left"}</td><td>${p.hidden ? "Hidden" : "Yes"}</td><td><button data-edit="${p.id}">Change</button></td></tr>`)),
  prices: () => `<h2>Prices</h2>${marketSays()}<form id="prices"><label class="tick"><input type="checkbox" name="auto"${all.market.auto ? " checked" : ""}> Follow the market by itself, every hour</label><h3>Metal, rupees per gram</h3><div class="grid">${Object.entries(all.rates).map(([k, v]) => field(esc(k), "r:" + k, v, `type="number" min="1" step="any" required${all.market.auto ? " disabled" : ""}`)).join("")}</div>
    <h3>What India adds to the world price</h3><p>Import duty and the usual market premium. Compare your 22K rate with other jewellers now and then, and adjust this if it drifts.</p><div class="grid">${field("Gold, %", "m:gold", all.market.gold, 'type="number" min="0" max="60" step="any" required')}${field("Platinum, %", "m:platinum", all.market.platinum, 'type="number" min="0" max="60" step="any" required')}</div><h3>Ring designer stones, rupees for one carat</h3><div class="grid">${Object.entries(all.design.stones).map(([k, v]) => field(esc(v.name), "s:" + k, v.carat, 'type="number" min="0" step="any" required')).join("")}</div><button>Save prices</button></form>`,
  people: () => `<h2>Customers</h2>` + table(["Customer", "Contact", "Joined", "Orders", "Spent", "Forgotten password"], all.customers.map(c => `<tr><td><b>${esc(c.name)}</b></td><td>${esc(c.phone)}\n${esc(c.email)}</td><td>${when(c.at)}</td><td>${c.orders}</td><td>${rupees(c.spent)}</td><td><button data-code="${c.id}">Make a code</button></td></tr>`)) + `<h2>Mailing list</h2>` + (all.letters.length ? `<p class="lines">${all.letters.map(l => esc(l.email)).join("\n")}</p>` : `<p>Nobody yet.</p>`),
  shop: () => `<h2>Shop details</h2><form id="details" class="grid">${field("Name", "name", all.shop.name)}${field("Phone", "phone", all.shop.phone)}${field("Email", "email", all.shop.email)}${field("Address", "address", all.shop.address)}${field("Opening hours, as customers read them", "hours", all.shop.hours)}${field("Times that can be booked", "slots", all.shop.open.slots.join(", "))}<fieldset><legend>Days that can be booked</legend>${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => `<label class="tick"><input type="checkbox" name="day" value="${i}"${all.shop.open.days.includes(i) ? " checked" : ""}> ${d}</label>`).join("")}</fieldset><button>Save details</button></form>`,
  payments: () => { const p = all.payments; return `<h2>Payment gateway</h2><p>${p ? `Customers can pay online with <b>${esc(p.name)}</b>. Mark each order as paid once the money arrives.` : "None added yet, so customers pay at the shop. Add any gateway here when you are ready."}</p>
    <form id="gateway"><p>Every gateway gives you a payment link or payment page in its own dashboard. Paste it here. Where the gateway allows it, write {amount} and {order} in the link and the shop fills them in.</p><div class="grid">${field("Gateway name, as customers see it", "name", p?.name)}${field("Payment link", "link", p?.link, 'inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://..."')}</div><button>${p ? "Save" : "Add gateway"}</button>${p ? ` <button type="button" data-payoff>Remove gateway</button>` : ""}</form>`; },
  mine: () => `<h2>${all.me.fresh ? "Choose your own password" : "Change my password"}</h2>${all.me.fresh ? `<p>Welcome, ${esc(all.me.name)}. Swap the password you were given for one only you know.</p>` : ""}<form id="pass" class="grid">${field("Current password", "old", "", 'type="password" autocomplete="current-password"')}${field("New password, 12 or more characters", "password", "", 'type="password" autocomplete="new-password"')}<button>Change password</button></form>`,
  staff: () => person ? personForm(person) : `<h2>Staff</h2><p>Everyone signs in with their own username and password, and sees only what you allow.</p><p><button data-person="">Add an employee</button></p>` + table(["Username", "Role", "May do", "Sign-in", ""], all.staff.map(s => `<tr class="${s.active ? "" : "Cancelled"}"><td><b>${esc(s.name)}</b></td><td>${roleOf(s)}</td><td>${s.owner ? "Everything, and manage staff" : s.perms.map(j => JOBS[j]).join("\n")}</td><td>${s.active ? s.fresh ? "Has not chosen a password yet" : "On" : "Turned off"}</td><td>${s.name === all.me.name ? "You" : `<button data-person="${s.id}">Change</button>`}</td></tr>`)) + `<h2>What was changed</h2>` + table(["When", "Who", "What"], all.history.map(h => `<tr><td>${when(h.at)}</td><td>${esc(h.staff)}</td><td>${esc(h.what)}</td></tr>`))
};
// how the market link is doing, in plain words
function marketSays() {
  const m = all.market; if (!m.auto) return `<p>Metal prices are set by hand.</p>`;
  const old = m.at && Date.now() - new Date(m.at) > 6 * 36e5;
  return (m.held ? `<div class="warn"><p><b>A big jump is waiting for you.</b> ${Object.entries(m.held).map(([k, v]) => `${esc(k)}: ${rupees(all.rates[k])} to ${rupees(v)}`).join(", ")}. The shop keeps the old price until you accept this. Check it against the news first.</p><button data-market="yes">Accept these rates</button></div>` : "") + (m.wrong || old || !m.at ? `<div class="warn"><p>${m.at ? `The latest price for ${esc(m.wrong || "gold")} could not be fetched. The last good one is still in use.` : "Waiting for the first market price."}</p></div>` : "")
    + `<p>${m.at ? `Metal prices follow the market. Last updated ${when(m.at)}, from ${esc(m.from)}.` : ""} <button data-market="">Update now</button></p>`;
}
let person = null;
function personForm(s) {
  const r = roleOf(s);
  return `<h2>${s.id ? "Change " + esc(s.name) : "Add an employee"}</h2><form id="personForm">${s.id ? "" : `<div class="grid">${field("Username", "name", "", 'autocomplete="off" autocapitalize="none"')}${field("First password, 12 or more characters", "password", "", 'type="password" autocomplete="new-password"')}</div><p>They choose their own password the first time they sign in.</p>`}
    <fieldset><legend>Role</legend>${["Owner", ...Object.keys(ROLES), "Custom"].map(x => `<label class="tick"><input type="radio" name="role" value="${x}"${x === r ? " checked" : ""}> ${x}</label>`).join("")}</fieldset>
    <fieldset id="jobs"><legend>What they may do</legend>${Object.entries(JOBS).map(([j, t]) => `<label class="tick"><input type="checkbox" name="job" value="${j}"${s.owner || s.perms.includes(j) ? " checked" : ""}${s.owner ? " disabled" : ""}> ${t}</label>`).join("")}</fieldset>
    ${s.id ? `<fieldset><legend>Sign-in</legend><label class="tick"><input type="checkbox" name="active"${s.active ? " checked" : ""}> Can sign in. Untick this when somebody leaves</label></fieldset><div class="grid">${field("New password, only if they have forgotten theirs", "password", "", 'type="password" autocomplete="new-password"')}</div>` : ""}
    <p><button>${s.id ? "Save" : "Add employee"}</button> <button type="button" data-back>Back without saving</button></p></form>`;
}
const csv = k => can("customers") && all[k].length ? `<p><button data-csv="${k}">Download ${k} as a spreadsheet</button></p>` : "";
function form(p) {
  const types = [...new Set(all.pieces.map(x => x.type))], lock = can("prices") ? "" : " disabled";
  return `<h2>${p.id ? "Change " + esc(p.name) : "Add a piece"}</h2><form id="pieceForm"><div class="photo">${p.photo ? `<img id="shot" src="${pic(p.photo, "-s")}" alt="" width="180" height="180">` : `<img id="shot" alt="" width="180" height="180" hidden>`}<label>Photo, square looks best<input type="file" name="file" accept="image/*"></label></div><input type="hidden" name="photo" value="${esc(p.photo)}">
    <div class="grid">${field("Name", "name", p.name)}${field("What the name means", "means", p.means)}${field("What it is", "kind", p.kind)}${field("Type", "type", p.type, 'list="types"')}<datalist id="types">${types.map(t => `<option value="${esc(t)}">`).join("")}</datalist>
    ${choose("Metal", "metal", Object.keys(all.rates).map(m => [m, m]), p.metal).replace("<select", "<select" + lock)}${field("Weight in grams", "weight", p.weight, 'type="number" step="any"' + lock)}${field("Making charge, %", "making", Math.round(p.making * 1000) / 10, 'type="number" step="any"' + lock)}${field("Price of the stones, rupees", "stones", p.stones, 'type="number"' + lock)}${field("Stones, in words", "set", p.set)}
    ${choose("Size to ask for", "size", [["", "None"], ...Object.entries(all.sizes).map(([k, v]) => [k, v.label + " (" + k + ")"])], p.size || "")}${choose("Page colour", "tone", all.tones.map(t => [t, t[0].toUpperCase() + t.slice(1)]), p.tone)}${field("How many you have (empty: made to order)", "stock", p.stock, 'type="number" min="0"')}${field("Place in the shop", "pos", p.pos, 'type="number" min="0"')}</div>
    <label>Description<textarea name="about" rows="3">${esc(p.about)}</textarea></label><label class="tick"><input type="checkbox" name="big"${p.big ? " checked" : ""}> Large picture</label><label class="tick"><input type="checkbox" name="hidden"${p.hidden ? " checked" : ""}> Hide from the shop</label><p><button>Save piece</button> <button type="button" data-back>Back without saving</button></p></form>`;
}
function draw() {
  if (!all) return;
  if (all.me.fresh) { $("#tabs").innerHTML = `<button data-out>Sign out</button>`; out.innerHTML = VIEWS.mine(); return; }
  if (!can(TABS[tab][1])) tab = Object.keys(TABS).find(k => can(TABS[k][1]));
  const low = () => all.pieces.filter(p => !p.hidden && p.stock !== null && p.stock < 2).length, n = k => all[k].filter(x => x.status === "New").length;
  $("#tabs").innerHTML = Object.entries(TABS).filter(([, t]) => can(t[1])).map(([k, [t]]) => `<button data-tab="${k}" aria-pressed="${k === tab}">${t}${k === "pieces" && low() ? ` (${low()} low)` : ""}${k === "prices" && all.market.held ? " (check)" : ""}${STEPS[k] && n(k) ? ` (${n(k)} new)` : ""}</button>`).join("") + `<button data-out>Sign out, ${esc(all.me.name)}</button>`;
  out.innerHTML = VIEWS[tab](); enter(tab + (editing ? "/" + (editing.id || "new") : "") + (person ? "/" + (person.id || "new") : ""));
  for (const id of arrived) out.querySelector(`[data-id="${CSS.escape(id)}"]`)?.closest("tr").classList.add("arrived");
}
// moves only when a different page is shown, so the quiet refresh every 20 seconds never flickers
let last = "", arrived = []; function enter(view) { if (view === last) return out.classList.remove("enter"); last = view; out.classList.remove("enter"); void out.offsetWidth; out.classList.add("enter"); }
async function fetchAll(quiet) { try { const d = await api("GET", "all"); if (d.me.fresh) { all = d; return draw(); } d.pieces.forEach((p, i) => p.pos = i); if (all?.orders) { const had = new Set([...all.orders, ...all.visits].map(x => x.id)); arrived = [...d.orders, ...d.visits].filter(x => !had.has(x.id)).map(x => x.id); } const news = all?.orders && d.orders.length + d.visits.length > all.orders.length + all.visits.length; all = d; if (!quiet || (["orders", "visits"].includes(tab) && document.activeElement?.tagName !== "SELECT")) draw(); if (news) say("Something new has arrived"); } catch (e) { if (e.status === 401) { all = null; door(); } else if (!quiet) say(e.error); } }
async function door() {
  $("#tabs").innerHTML = ""; let r; try { r = await api("GET", "ready"); } catch { out.innerHTML = `<h2>Start the shop first</h2><p>Staff tools need the shop's server. Double-click “Start the shop” in the jewellery folder, then open this page from there.</p>`; return; }
  stretch = !!r.stretch; if (r.signedin) return fetchAll();
  out.innerHTML = r.setup ? `<h2>Choose your staff sign-in</h2><p>You do this once. Pick a password you use nowhere else, and keep it somewhere safe.</p><form id="setup" class="door">${field("Username", "name", "", 'autocomplete="username"')}${field("Password, 12 or more characters", "password", "", 'type="password" autocomplete="new-password"')}${r.needcode ? field("Setup code, from the file on your computer", "code", "", 'autocomplete="off" autocapitalize="characters"') : ""}<button>Set up and sign in</button></form>`
    : `<h2>Staff sign-in</h2><form id="signin" class="door">${field("Username", "name", "", 'autocomplete="username"')}${field("Password", "password", "", 'type="password" autocomplete="current-password"')}<button>Sign in</button></form>`; enter("door");
}

// ---------- photos: made square in three sizes here, so uploads stay small ----------
async function upload(file) {
  let im; try { im = await createImageBitmap(file); } catch { throw { error: "That file could not be opened as a picture" }; }
  const side = Math.min(im.width, im.height); let name = "";
  for (const [end, size, zoom] of [["", 1100, 1], ["-s", 560, 1], ["-close", 940, 1.9]]) {
    const c = document.createElement("canvas"), s = side / zoom; c.width = c.height = Math.min(size, Math.round(s)); const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, "image/webp", .86)); if (b?.type !== "image/webp") throw { error: "This browser cannot prepare photos. Use Chrome, Edge or Firefox" };
    name = (await api("POST", `photo?name=${name}&end=${end}`, b)).photo;
  }
  return name;
}

document.addEventListener("click", async e => {
  const t = e.target.closest("button"); if (!t) return; const d = t.dataset;
  if (d.tab) { tab = d.tab; editing = person = null; return draw(); }
  if ("market" in d) { t.disabled = true; try { const r = await api("POST", "market", { approve: d.market === "yes" }); say(r.held ? "A big jump needs your OK" : r.wrong ? "Some prices could not be fetched" : r.moved ? "Prices updated" : "Prices are already up to date"); } catch (x) { say(x.error); } return fetchAll(); }
  if (d.paid) { try { await api("POST", `orders/${d.paid}/paid`, { paid: !!d.to }); say(d.to ? "Marked as paid" : "Marked as not paid"); } catch (x) { say(x.error); } return fetchAll(); }
  if ("payoff" in d) { try { await api("PUT", "payments", { off: true }); say("Gateway removed"); } catch (x) { say(x.error); } return fetchAll(); }
  if ("back" in d) { editing = person = null; return draw(); }
  if ("edit" in d) { editing = d.edit ? all.pieces.find(p => p.id === d.edit) : { name: "", means: "", kind: "", type: "Rings", metal: Object.keys(all.rates)[1], weight: "", making: .16, stones: 0, set: "", size: "ring", tone: "raspberry", stock: null, pos: all.pieces.length, about: "", photo: "", big: false, hidden: false }; draw(); return scrollTo(0, 0); }
  if ("person" in d) { person = d.person ? all.staff.find(s => s.id === +d.person) : { name: "", owner: false, perms: ROLES.Sales, active: true }; draw(); return scrollTo(0, 0); }
  if ("out" in d) { await api("POST", "signout").catch(() => {}); all = null; return door(); }
  if (d.code) { try { const r = await api("POST", `customers/${d.code}/code`); t.replaceWith(Object.assign(document.createElement("b"), { textContent: r.code })); say("Give this code to the customer. It works for one day"); } catch (x) { say(x.error); } return; }
  if (d.csv) {
    // a leading quote mark stops a spreadsheet from running text that looks like a formula
    const cell = v => { v = String(v ?? ""); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
    const keys = Object.keys(all[d.csv][0]), rows = [keys, ...all[d.csv].map(x => keys.map(k => Array.isArray(x[k]) ? x[k].join("; ") : x[k]))];
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob(["\ufeff" + rows.map(r => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" })), download: d.csv + ".csv" }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
});
document.addEventListener("change", async e => {
  const pf = e.target.form;
  if (pf?.id === "prices" && e.target.name === "auto") { for (const i of pf.elements) if (i.name?.startsWith("r:")) i.disabled = e.target.checked; return; }
  if (pf?.id === "personForm") { // a role ticks its functions; changing one tick makes it a custom role
    const boxes = [...pf.querySelectorAll("[name=job]")];
    if (e.target.name === "role") { const r = e.target.value; boxes.forEach(b => { b.disabled = r === "Owner"; if (r === "Owner") b.checked = true; else if (ROLES[r]) b.checked = ROLES[r].includes(b.value); }); }
    if (e.target.name === "job") { if (e.target.value === "cancel" && e.target.checked) boxes[0].checked = true; if (e.target.value === "orders" && !e.target.checked) boxes[1].checked = false; pf.elements.role.value = roleOf({ perms: boxes.filter(b => b.checked).map(b => b.value) }); }
    return;
  }
  const { k, id } = e.target.dataset; if (!k) return;
  try { await api("PATCH", `${k}/${id}`, { status: e.target.value }); say(`${id} is now ${e.target.value.toLowerCase()}`); } catch (x) { say(x.error); }
  e.target.blur(); fetchAll();
});
document.addEventListener("submit", async e => {
  e.preventDefault(); const f = e.target, b = $("button:not([type])", f), v = n => f.elements[n].value.trim(), pw = n => f.elements[n].value; f.querySelectorAll(".bad").forEach(x => x.remove()); b.disabled = true;
  try {
    if (f.id === "setup" || f.id === "signin") { if (f.id === "setup") long(pw("password")); await api("POST", f.id, { name: v("name"), password: await secret("staff", v("name"), pw("password")), ...(f.elements.code ? { code: v("code") } : {}) }); await fetchAll(); }
    if (f.id === "prices") { const o = { rates: {}, stones: {}, auto: f.elements.auto.checked }; for (const i of f.elements) { const k = i.name?.slice(2); if (i.name?.[1] !== ":") continue; if (i.name[0] === "m") o[k] = +i.value; else o[i.name[0] === "r" ? "rates" : "stones"][k] = +i.value; }
      await api("PUT", "prices", o); if (o.auto) await api("POST", "market", { approve: false }); say("Prices saved"); await fetchAll(); }
    if (f.id === "gateway") { await api("PUT", "payments", { name: v("name"), link: v("link") }); say("Gateway saved"); await fetchAll(); }
    if (f.id === "details") { await api("PUT", "shop", { ...Object.fromEntries(["name", "phone", "email", "address", "hours"].map(n => [n, v(n)])), days: [...f.querySelectorAll("[name=day]:checked")].map(i => +i.value), slots: v("slots").split(",").map(s => s.trim()).filter(Boolean).map(s => /^\d:/.test(s) ? "0" + s : s) }); say("Details saved"); await fetchAll(); }
    if (f.id === "pass") { await api("PUT", "password", { old: await secret("staff", all.me.name, pw("old")), password: await secret("staff", all.me.name, long(pw("password"))) }); say("Password changed"); f.reset(); tab = "orders"; await fetchAll(); }
    if (f.id === "personForm") {
      const o = { owner: v("role") === "Owner", perms: [...f.querySelectorAll("[name=job]:checked")].map(b => b.value) }; if (!person.id || pw("password")) o.password = await secret("staff", person.id ? person.name : v("name"), long(pw("password")));
      if (person.id) await api("PUT", "people/" + person.id, { ...o, active: f.elements.active.checked }); else await api("POST", "people", { ...o, name: v("name") });
      say(person.id ? "Saved" : "Employee added. Give them their username and first password"); person = null; await fetchAll();
    }
    if (f.id === "pieceForm") {
      const num = n => v(n) === "" ? null : +v(n), file = f.elements.file.files[0]; let photo = v("photo"); if (file) { say("Preparing the photo"); photo = await upload(file); f.elements.photo.value = photo; }
      await api(editing.id ? "PUT" : "POST", "pieces" + (editing.id ? "/" + editing.id : ""), { name: v("name"), means: v("means"), kind: v("kind"), type: v("type"), metal: v("metal"), weight: num("weight"), making: num("making") === null ? null : num("making") / 100, stones: num("stones"), set: v("set"), size: v("size"), tone: v("tone"), stock: num("stock"), pos: num("pos"), about: v("about"), photo, big: f.elements.big.checked, hidden: f.elements.hidden.checked });
      say("Piece saved"); editing = null; await fetchAll();
    }
  } catch (x) { const i = x.field && f.elements[x.field]; if (i?.after && i.type !== "hidden") { i.after(Object.assign(document.createElement("span"), { className: "bad", textContent: x.error })); i.focus(); } else say(x.error || "Something went wrong"); if (x.status === 401 && all) { all = null; door(); } }
  b.disabled = false;
});
setInterval(() => { if (all && !document.hidden && !editing && !person) fetchAll(true); }, 20000);
door();
