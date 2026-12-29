// The shop's server for Cloudflare Pages, with a D1 database bound as DB. build.ps1 packs it with the pages.
// It keeps the same rules as the C# server in ../server: this side works out every price and checks every permission.

const SEED = {}; // the starting shop, put here by build.ps1

const JOBS = ["orders", "cancel", "visits", "pieces", "prices", "customers", "payments", "shop"];
const TONES = ["raspberry", "wine", "rani", "vermilion", "peacock", "iris", "plum", "vanilla", "saffron", "pistachio"];
const ORDER_STEPS = ["New", "Confirmed", "Ready", "Completed", "Cancelled"], VISIT_STEPS = ["New", "Confirmed", "Completed", "Cancelled"];
const HOUR = 3600, JUMP = .08, GRACE = 1800;

class Fail extends Error { constructor(status, message, field = null) { super(message); this.status = status; this.field = field; } }
const now = () => new Date().toISOString().replace(/\.\d+Z$/, "Z"), unix = () => Math.floor(Date.now() / 1000);

// ---------- database ----------
const st = (db, sql, ...a) => db.prepare(sql).bind(...a.map(v => v === undefined ? null : typeof v === "boolean" ? +v : v));
const all = async (db, sql, ...a) => (await st(db, sql, ...a).all()).results;
const one = (db, sql, ...a) => st(db, sql, ...a).first();
const run = async (db, sql, ...a) => (await st(db, sql, ...a).run()).meta.changes;
const note = (db, who, what) => st(db, "INSERT INTO history VALUES(?,?,?)", now(), who, what);
const put = (db, k, v) => st(db, "INSERT OR REPLACE INTO settings VALUES(?,?)", k, JSON.stringify(v));
async function settings(db) { const s = {}; for (const r of await all(db, "SELECT k,v FROM settings")) s[r.k] = JSON.parse(r.v); return s; }

let ready = false;
async function prepare(db) {
  if (ready) return;
  const made = await one(db, "SELECT 1 x FROM sqlite_master WHERE type='table' AND name='settings'");
  if (!made || !await one(db, "SELECT 1 x FROM settings WHERE k='ready'")) await db.batch([
    "CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS pieces(id TEXT PRIMARY KEY, pos INTEGER NOT NULL, name TEXT NOT NULL, means TEXT, type TEXT NOT NULL, kind TEXT NOT NULL, tone TEXT NOT NULL, big INTEGER NOT NULL, metal TEXT NOT NULL, weight REAL NOT NULL, making REAL NOT NULL, stones INTEGER NOT NULL, setwith TEXT, size TEXT, about TEXT, photo TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, stock INTEGER CHECK(stock IS NULL OR stock>=0))",
    "CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL, saved TEXT NOT NULL DEFAULT '[]', at TEXT NOT NULL, reset TEXT, resetuntil INTEGER)",
    "CREATE TABLE IF NOT EXISTS staff(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL, at TEXT NOT NULL, owner INTEGER NOT NULL DEFAULT 0, perms TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, fresh INTEGER NOT NULL DEFAULT 0)",
    "CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, kind TEXT NOT NULL, uid INTEGER NOT NULL, until INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, once TEXT NOT NULL UNIQUE, customer INTEGER, at TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, how TEXT NOT NULL, address TEXT NOT NULL, items TEXT NOT NULL, lines TEXT NOT NULL, total INTEGER NOT NULL, status TEXT NOT NULL, pay TEXT NOT NULL DEFAULT 'shop', paid INTEGER NOT NULL DEFAULT 0)",
    "CREATE INDEX IF NOT EXISTS orders_customer ON orders(customer)", "CREATE INDEX IF NOT EXISTS orders_at ON orders(at)",
    "CREATE TABLE IF NOT EXISTS visits(id TEXT PRIMARY KEY, customer INTEGER, at TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL, note TEXT NOT NULL, status TEXT NOT NULL)",
    "CREATE UNIQUE INDEX IF NOT EXISTS visits_slot ON visits(date,time) WHERE status<>'Cancelled'",
    "CREATE TABLE IF NOT EXISTS letters(email TEXT PRIMARY KEY COLLATE NOCASE, at TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS history(at TEXT NOT NULL, staff TEXT NOT NULL, what TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS photos(name TEXT PRIMARY KEY, body TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS tries(k TEXT NOT NULL, at INTEGER NOT NULL)", "CREATE INDEX IF NOT EXISTS tries_k ON tries(k,at)"
  ].map(q => db.prepare(q)).concat(
    Object.entries({ shop: SEED.shop, rates: SEED.rates, gst: SEED.gst, sizes: SEED.sizes, design: SEED.design, market: { auto: true, gold: 17.5, platinum: 15.4 }, looked: 0 }).map(([k, v]) => st(db, "INSERT OR IGNORE INTO settings VALUES(?,?)", k, JSON.stringify(v))),
    SEED.pieces.map((p, i) => st(db, "INSERT OR IGNORE INTO pieces(id,pos,name,means,type,kind,tone,big,metal,weight,making,stones,setwith,size,about,photo,hidden,stock) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", p.id, i, p.name, p.means, p.type, p.kind, p.tone, !!p.big, p.metal, p.weight, p.making, p.stones, p.set, p.size, p.about, p.photo, !!p.hidden, p.stock)),
    st(db, "INSERT OR IGNORE INTO settings VALUES('ready','1')")));
  ready = true;
}

// ---------- secrets ----------
const enc = new TextEncoder(), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const rand = n => crypto.getRandomValues(new Uint8Array(n)), sha = async s => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const code = (p, n) => p + [...rand(n)].map(x => "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"[x % 32]).join("");
const same = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1)); return d === 0; };
// The visitor's own device does the slow part of hashing (PBKDF2, SHA-512, 210,000 rounds) and sends the result, never the password.
// That result is salted and hashed again here, so a copy of the database could not be used to sign in.
const seal = async key => { const s = hex(rand(16)); return s + "$" + await sha(s + key); };
async function opens(key, kept) { const [s, h] = (kept || "0".repeat(32) + "$" + "0".repeat(64)).split("$"); return same(await sha(s + (typeof key === "string" ? key.slice(0, 200) : "")), h) && !!kept; }
function key(b, k = "password") { if (typeof b[k] !== "string" || !/^[0-9a-f]{64}$/.test(b[k])) throw new Fail(400, "Choose a longer password, then try again", k); return b[k]; }

// ---------- reading what people send ----------
function text(b, k, min, max, say, lines) {
  const s = (typeof b[k] === "string" ? b[k].trim() : "").replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, c => c === "\u200c" || c === "\u200d" || lines && c === "\n" ? c : "");
  if (s.length < min) throw new Fail(400, say, k); if (s.length > max) throw new Fail(400, `Keep this to ${max} letters or fewer`, k); return s;
}
function number(b, k, min, max, say) { const v = b[k]; if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new Fail(400, say, k); return v; }
function phone(b) { const m = text(b, "phone", 0, 24, "").replace(/[\s()-]/g, "").match(/^(?:\+?91|0)?([6-9]\d{9})$/); if (!m) throw new Fail(400, "Enter a 10-digit Indian mobile number", "phone"); return "+91 " + m[1]; }
function email(b) { const e = text(b, "email", 0, 200, "").toLowerCase(); if (!/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/.test(e)) throw new Fail(400, "Enter an email address, like name@example.com", "email"); return e; }
function choice(b, k, of, say) { if (typeof b[k] !== "string" || !of.includes(b[k])) throw new Fail(400, say, k); return b[k]; }
const object = v => v && typeof v === "object" && !Array.isArray(v) ? v : null, flag = (b, k) => b[k] === true;
const taken = (e, what) => String(e?.message || e).includes(what);

// ---------- prices ----------
function priceOf(s, rates, metal, weight, making, stones) { const m = Math.round(rates[metal] * weight), k = Math.round(m * making); return m + k + stones + Math.round((m + k + stones) * s.gst); }
const show = r => ({ id: r.id, photo: r.photo, name: r.name, means: r.means, type: r.type, kind: r.kind, tone: r.tone, big: r.big === 1, metal: r.metal, weight: r.weight, making: r.making, stones: r.stones, set: r.setwith, size: r.size, about: r.about, stock: r.stock });

// World price, plus what importing and selling in India adds, times how pure the metal is
async function ask(url) { const r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "jewellery-shop" }, signal: AbortSignal.timeout(5000), redirect: "manual" }); if (!r.ok) throw new Error("answered " + r.status); return r.json(); }
function good(price, at, low, high) { const t = Date.parse(at); if (typeof price !== "number" || !(price >= low && price <= high)) throw new Error("price cannot be right"); if (!(t > Date.now() - 5 * 864e5 && t < Date.now() + 2 * 36e5)) throw new Error("old price"); return price; }
async function world(symbol, low, high) { const d = await ask(`https://api.gold-api.com/price/${symbol}/INR`); if (d.currency !== "INR" || d.symbol !== symbol) throw new Error("wrong metal"); return good(d.price / 31.1034768, d.updatedAt, low, high); }
// a busy price service often answers on the second or third go
async function again(f) { for (let i = 0; ; i++) try { return await f(); } catch (e) { if (i === 2) throw e; await new Promise(r => setTimeout(r, 400 * (i + 1))); } }
async function gold() {
  try { return [await again(() => world("XAU", 3000, 100000)), "gold-api.com"]; }
  catch { const d = await ask("https://xaus.com/api/v1/spot?currency=INR&unit=gram"); if (d.xau.currency !== "INR" || d.xau.unit !== "gram") throw new Error("wrong unit"); return [good(d.xau.price, d.price_as_of, 3000, 100000), "xaus.com"]; }
}
async function followMarket(db, me, approve) {
  if (!(await settings(db)).market.auto) return { ok: false };
  const [g, p] = await Promise.allSettled([gold(), again(() => world("XPT", 1000, 60000))]), why = [g, p].map(x => x.reason && String(x.reason.message)).filter(Boolean).join("; ") || null, wrong = [g.status === "rejected" && "gold", p.status === "rejected" && "platinum"].filter(Boolean).join(" and ") || null;
  const s = await settings(db), m = s.market, rates = { ...s.rates }, held = {}, first = !m.at; let moved = false; if (!m.auto) return { ok: false };
  const take = (k, v) => { if (!(k in rates)) return; const was = rates[k], next = Math.round(v); if (!first && !approve && Math.abs(next / was - 1) > JUMP) { held[k] = next; return; } if (next !== was) { rates[k] = next; moved = true; } };
  if (g.value) { const x = g.value[0] * (1 + m.gold / 100); take("22K gold", x * 22 / 24); take("18K gold", x * 18 / 24); m.at = now(); m.from = g.value[1]; }
  if (p.value) take("Platinum", p.value * .95 * (1 + m.platinum / 100));
  if (moved) { m.prev = s.rates; m.changed = unix(); } m.held = Object.keys(held).length ? held : null; m.wrong = wrong;
  await db.batch([...(moved ? [put(db, "rates", rates)] : []), put(db, "market", m), ...(me ? [note(db, me.name, approve ? "Accepted the new market rates" : "Updated the market rates")] : [])]);
  if (why) console.log("market", why); return { ok: true, moved, held: !!m.held, wrong, why, from: m.from };
}
async function hourly(db) { // at most once an hour, however many people are looking
  if (await run(db, "UPDATE settings SET v=? WHERE k='looked' AND CAST(v AS INTEGER)<?", String(unix()), unix() - HOUR) !== 1) return;
  await db.batch([st(db, "DELETE FROM sessions WHERE until<?", unix()), st(db, "DELETE FROM tries WHERE at<?", unix() - 2 * HOUR)]); await followMarket(db, null, false);
}
const marketNow = (m, staff) => staff ? { auto: m.auto, at: m.at, gold: m.gold, platinum: m.platinum, held: m.held, wrong: m.wrong, from: m.from } : { auto: m.auto, at: m.at };

// ---------- who is asking ----------
const cookie = (q, n) => (q.headers.get("Cookie") || "").match(new RegExp(`(?:^|;\\s*)${n}=([0-9a-f]{64})(?:;|$)`))?.[1];
async function who(db, kind, token) { if (!token) return null; return one(db, `SELECT p.* FROM sessions s JOIN ${kind === "staff" ? "staff" : "customers"} p ON p.id=s.uid WHERE s.token=? AND s.kind=? AND s.until>?${kind === "staff" ? " AND p.active=1" : ""}`, await sha(token), kind, unix()); }
async function open(db, kind, uid, hours) { const t = hex(rand(32)); await run(db, "INSERT INTO sessions VALUES(?,?,?,?)", await sha(t), kind, uid, unix() + hours * HOUR); return `${kind}=${t}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${hours * HOUR}`; }
const gone = kind => `${kind}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`, close = async (db, t) => { if (t) await run(db, "DELETE FROM sessions WHERE token=?", await sha(t)); };
const CUSTOMER = 24 * 30, STAFF = 12;
async function limit(c, what, times, minutes) {
  const k = what + "|" + (c.q.headers.get("CF-Connecting-IP") || ""), r = await c.db.batch([st(c.db, "INSERT INTO tries VALUES(?,?)", k, unix()), st(c.db, "SELECT COUNT(*) n FROM tries WHERE k=? AND at>?", k, unix() - minutes * 60)]);
  if (r[1].results[0].n > times) throw new Fail(429, "Too many tries. Wait a few minutes and try again");
}
const jobsOf = s => s.owner === 1 ? JOBS : s.perms.split(",").filter(j => JOBS.includes(j)), can = (s, j) => jobsOf(s).includes(j);
function need(s, j) { if (j === "owner" ? s.owner !== 1 : !can(s, j)) throw new Fail(403, "Your sign-in does not include this. Ask the owner"); }

// ---------- orders ----------
const fill = (link, id, total) => link.replaceAll("{amount}", String(total)).replaceAll("{order}", id);
const withLink = (s, o) => { if (s.payments && o.pay === "online" && !o.paid) o.link = { name: s.payments.name, url: fill(s.payments.link, o.id, o.total) }; return o; };
const sizeOf = (l, s, kind) => choice(l, "size", s.sizes[kind].options, "Choose a size");
async function order(db, me, b) {
  const name = text(b, "name", 2, 80, "Enter your name"), tel = phone(b), how = choice(b, "how", ["Collect from the shop", "Deliver"], "Choose how you would like it"), once = text(b, "once", 16, 64, "Please try again"); let address = "";
  if (how === "Deliver") { address = text(b, "address", 10, 400, "Enter the full address", true); const pin = text(b, "pin", 0, 10, ""); if (!/^[1-9]\d{5}$/.test(pin)) throw new Fail(400, "Enter a 6-digit PIN code", "pin"); address += ", " + pin; }
  const lines = b.lines; if (!Array.isArray(lines) || !lines.length) throw new Fail(400, "Your bag is empty"); if (lines.length > 40) throw new Fail(400, "That is too many different pieces for one order");
  const said = number(b, "total", 0, 1e12, "Please try again"), pay = "pay" in b ? choice(b, "pay", ["shop", "online"], "Choose how to pay") : "shop", s = await settings(db);
  const before = () => one(db, "SELECT id,total,how,status,pay,paid FROM orders WHERE once=?", once), was = await before(); if (was) return withLink(s, was); // the same press of the button, sent twice
  if (pay === "online" && !s.payments) throw new Fail(409, "Online payment is not available. Choose to pay at the shop", "pay");
  const old = s.market.changed > unix() - GRACE && s.market.prev || s.rates, both = (...a) => [priceOf(s, s.rates, ...a), priceOf(s, old, ...a)], items = [], kept = [], work = [], pieces = {}; let total = 0, totalWas = 0;
  for (const r of await all(db, "SELECT * FROM pieces WHERE hidden=0")) pieces[r.id] = r;
  for (const l of lines) {
    if (!object(l)) throw new Fail(400, "Your bag could not be read"); const qty = number(l, "qty", 1, 9, "Choose between 1 and 9 of each"); if (!Number.isInteger(qty)) throw new Fail(400, "Choose between 1 and 9 of each"); let each, title, words;
    if (object(l.ring)) {
      const d = s.design, mk = choice(l.ring, "metal", Object.keys(d.metals), "Choose a metal"), sk = choice(l.ring, "stone", Object.keys(d.stones), "Choose a stone"), ck = choice(l.ring, "carat", Object.keys(d.carats), "Choose a stone size"), size = sizeOf(l, s, "ring"), engraving = text(l, "engraving", 0, 18, "");
      each = both(d.metals[mk].metal, d.metals[mk].weight, d.making, Math.round(d.stones[sk].carat * d.carats[ck])); title = "Your ring"; words = `${d.stones[sk].name}, ${ck} ct, ${d.metals[mk].name.toLowerCase()}. Size ${size}.` + (engraving ? ` Engraved “${engraving}”.` : ""); kept.push({ ring: { metal: mk, stone: sk, carat: ck }, size, engraving, qty, each });
    } else {
      const p = typeof l.id === "string" && Object.hasOwn(pieces, l.id) ? pieces[l.id] : null; if (!p) throw new Fail(409, "A piece in your bag is no longer for sale"); const size = p.size ? sizeOf(l, s, p.size) : null;
      if (p.stock !== null) { if (p.stock < qty) throw new Fail(409, p.stock === 0 ? p.name + " is out of stock" : `Only ${p.stock} of ${p.name} left`); work.push(st(db, "UPDATE pieces SET stock=stock-? WHERE id=? AND stock IS NOT NULL", qty, p.id)); }
      each = both(p.metal, p.weight, p.making, p.stones); title = p.name; words = p.kind + (size ? `. ${s.sizes[p.size].label} ${size}.` : ""); kept.push({ id: p.id, size, qty, each });
    }
    items.push(`${qty} × ${title}: ${words}`); total += each[0] * qty; totalWas += each[1] * qty;
  }
  const grace = total !== said && totalWas === said; if (grace) total = said; if (total !== said) throw new Fail(409, "Our prices changed while you were shopping. Check the new total and order again", "total");
  for (const k of kept) k.each = k.each[grace ? 1 : 0]; const id = code("R-", 6);
  // stock and order are saved together or not at all; the database refuses to let stock go below zero
  try { await db.batch([...work, st(db, "INSERT INTO orders(id,once,customer,at,name,phone,how,address,items,lines,total,status,pay) VALUES(?,?,?,?,?,?,?,?,?,?,?,'New',?)", id, once, me?.id, now(), name, tel, how, address, JSON.stringify(items), JSON.stringify(kept), total, pay)]); }
  catch (e) { if (taken(e, "CHECK")) throw new Fail(409, "A piece in your bag has just been sold"); const w = await before(); if (w) return withLink(s, w); throw e; }
  return withLink(s, { id, total, how, status: "New", pay, paid: 0 });
}

// ---------- visits ----------
async function visit(db, me, b) {
  const name = text(b, "name", 2, 80, "Enter your name"), tel = phone(b), date = text(b, "date", 0, 10, ""), words = text(b, "note", 0, 300, "", true), { open: o } = (await settings(db)).shop;
  const day = Date.parse(date + "T00:00:00Z"), today = Date.parse(new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10) + "T00:00:00Z"); // India's date
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== date || day <= today || day > today + 91 * 864e5) throw new Fail(400, "Choose a day from tomorrow onwards, within three months", "date");
  if (!o.days.includes(new Date(day).getUTCDay())) throw new Fail(400, "We are closed that day. Choose another", "date"); const time = choice(b, "time", o.slots, "Choose a time"), id = code("V-", 6);
  try { await run(db, "INSERT INTO visits VALUES(?,?,?,?,?,?,?,?,'New')", id, me?.id, now(), name, tel, date, time, words); } catch (e) { if (taken(e, "UNIQUE")) throw new Fail(409, "That time is taken. Choose another", "time"); throw e; }
  return { id, date, time };
}

// ---------- customers ----------
async function signUp(db, b) {
  const n = text(b, "name", 2, 80, "Enter your name"), p = phone(b), e = email(b), k = await seal(key(b));
  try { await run(db, "INSERT INTO customers(name,phone,email,pass,at) VALUES(?,?,?,?,?)", n, p, e, k, now()); } catch (x) { if (taken(x, "UNIQUE")) throw new Fail(409, "There is already an account with this email. Sign in instead", "email"); throw x; }
  return open(db, "customer", (await one(db, "SELECT id FROM customers WHERE email=?", e)).id, CUSTOMER);
}
async function signIn(db, b) { const c = await one(db, "SELECT id,pass FROM customers WHERE email=?", email(b)); if (!await opens(b.password, c?.pass)) throw new Fail(401, "The email or password is not right", "password"); return open(db, "customer", c.id, CUSTOMER); }
async function reset(db, b) {
  const e = email(b), h = await sha(text(b, "code", 0, 40, "").toUpperCase()), k = await seal(key(b)), c = await one(db, "SELECT id FROM customers WHERE email=? AND reset=? AND resetuntil>?", e, h, unix());
  if (!c || await run(db, "UPDATE customers SET pass=?,reset=NULL,resetuntil=NULL WHERE id=? AND reset=?", k, c.id, h) !== 1) throw new Fail(400, "This code is wrong or has run out. Ask the shop for a new one", "code");
  await run(db, "DELETE FROM sessions WHERE kind='customer' AND uid=?", c.id); return open(db, "customer", c.id, CUSTOMER);
}
const withItems = r => ({ ...r, items: JSON.parse(r.items) });
async function mine(db, c) {
  if (!c) return { customer: null }; const [o, v] = await db.batch([st(db, "SELECT id,at,how,items,total,status,pay,paid FROM orders WHERE customer=? ORDER BY at DESC LIMIT 100", c.id), st(db, "SELECT id,date,time,note,status FROM visits WHERE customer=? ORDER BY date DESC,time DESC LIMIT 100", c.id)]);
  return { customer: { name: c.name, phone: c.phone, email: c.email }, saved: JSON.parse(c.saved), orders: o.results.map(withItems), visits: v.results };
}

// ---------- staff ----------
const person = s => ({ id: s.id, name: s.name, at: s.at, owner: s.owner === 1, perms: jobsOf(s), active: s.active === 1, fresh: s.fresh === 1 });
async function everything(db, me) {
  if (me.fresh) return { me: person(me) }; const s = await settings(db), boss = me.owner === 1, since = can(me, "customers") ? "" : new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10), if_ = (ok, sql, ...a) => st(db, ok ? sql : "SELECT 1 WHERE 0", ...(ok ? a : []));
  const r = (await db.batch([
    if_(can(me, "orders"), "SELECT id,at,name,phone,how,address,items,total,status,pay,paid FROM orders WHERE at>=? OR status NOT IN ('Completed','Cancelled') ORDER BY at DESC LIMIT 1000", since),
    if_(can(me, "visits"), "SELECT id,at,name,phone,date,time,note,status FROM visits WHERE date>=? ORDER BY date DESC,time DESC LIMIT 1000", since),
    if_(can(me, "customers"), "SELECT c.id,c.name,c.phone,c.email,c.at,COUNT(o.id) orders,COALESCE(SUM(CASE WHEN o.status<>'Cancelled' THEN o.total END),0) spent FROM customers c LEFT JOIN orders o ON o.customer=c.id GROUP BY c.id ORDER BY c.at DESC LIMIT 2000"),
    if_(can(me, "customers"), "SELECT email,at FROM letters ORDER BY at DESC LIMIT 5000"), if_(can(me, "pieces"), "SELECT * FROM pieces ORDER BY pos,id"),
    if_(boss, "SELECT * FROM staff ORDER BY id"), if_(boss, "SELECT at,staff,what FROM history ORDER BY rowid DESC LIMIT 200")])).map(x => x.results);
  return { me: person(me), orders: r[0].map(withItems), visits: r[1], customers: r[2], letters: r[3], pieces: r[4].map(p => ({ ...show(p), hidden: p.hidden === 1 })), staff: r[5].map(person), history: r[6], payments: can(me, "payments") ? s.payments || null : null, shop: s.shop, rates: s.rates, market: marketNow(s.market, true), gst: s.gst, design: s.design, sizes: s.sizes, tones: TONES };
}
async function step(db, me, table, id, b) {
  const isOrder = table === "orders", to = choice(b, "status", isOrder ? ORDER_STEPS : VISIT_STEPS, "Choose a status"), r = await one(db, `SELECT * FROM ${isOrder ? "orders" : "visits"} WHERE id=?`, id); if (!r) throw new Fail(404, "That was not found"); const was = r.status; if (was === to) return { ok: true };
  const work = []; if (isOrder && (was === "Cancelled" || to === "Cancelled")) { need(me, "cancel"); // cancelled pieces go back on sale, and come off again if the order is revived
    for (const l of JSON.parse(r.lines)) if (l.id) work.push(st(db, "UPDATE pieces SET stock=stock+? WHERE id=? AND stock IS NOT NULL AND EXISTS(SELECT 1 FROM orders WHERE id=? AND status=?)", to === "Cancelled" ? l.qty : -l.qty, l.id, id, was)); }
  try { const x = await db.batch([...work, st(db, `UPDATE ${isOrder ? "orders" : "visits"} SET status=? WHERE id=? AND status=?`, to, id, was)]); if (x.at(-1).meta.changes !== 1) throw new Fail(409, "Somebody else has just changed this. Look again"); }
  catch (e) { if (taken(e, "CHECK")) throw new Fail(409, "A piece in this order has since been sold"); if (taken(e, "UNIQUE")) throw new Fail(409, "Somebody else has booked that time since"); throw e; }
  await note(db, me.name, `${id}: ${was} to ${to}`).run(); return { ok: true };
}
async function savePiece(db, me, id, b) {
  const s = await settings(db), name = text(b, "name", 2, 40, "Enter a name"), means = text(b, "means", 0, 60, ""), type = text(b, "type", 2, 40, "Enter a type, such as Rings"), kind = text(b, "kind", 2, 80, "Say what it is, such as Ruby ring"), set = text(b, "set", 0, 160, ""), about = text(b, "about", 0, 600, "", true), tone = choice(b, "tone", TONES, "Choose a colour"), photo = text(b, "photo", 1, 60, "Add a photo first");
  let metal = choice(b, "metal", Object.keys(s.rates), "Choose a metal"), weight = number(b, "weight", .1, 5000, "Enter the weight in grams"), making = number(b, "making", 0, 2, "Enter the making charge, from 0 to 200%"), stones = Math.trunc(number(b, "stones", 0, 1e10, "Enter the price of the stones, or 0")); const pos = Math.trunc(number(b, "pos", 0, 9999, "Enter its place in the shop"));
  if (!/^[a-z0-9-]+$/.test(photo) || photo.startsWith("m-") && !await one(db, "SELECT 1 x FROM photos WHERE name=?", photo)) throw new Fail(400, "Add a photo first", "photo");
  const size = b.size || null; if (size && !Object.hasOwn(s.sizes, size)) throw new Fail(400, "Choose the kind of size", "size"); const stock = b.stock == null ? null : Math.trunc(number(b, "stock", 0, 9999, "Enter how many you have, or leave it empty")), fresh = !id;
  if (fresh) need(me, "prices"); else { const o = await one(db, "SELECT * FROM pieces WHERE id=?", id); if (!o) throw new Fail(404, "That piece was not found"); if (!can(me, "prices")) ({ metal, weight, making, stones } = o); } // everything that sets the price stays as it was
  if (fresh) { const base = name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20) || "piece", used = new Set((await all(db, "SELECT id FROM pieces")).map(x => x.id)); id = base; for (let n = 2; used.has(id); n++) id = base + n; }
  const v = [pos, name, means, type, kind, tone, flag(b, "big"), metal, weight, making, stones, set, size, about, photo, flag(b, "hidden"), stock, id], cols = "pos,name,means,type,kind,tone,big,metal,weight,making,stones,setwith,size,about,photo,hidden,stock";
  await db.batch([st(db, fresh ? `INSERT INTO pieces(${cols},id) VALUES(${v.map(() => "?")})` : `UPDATE pieces SET ${cols.split(",").map(c => c + "=?")} WHERE id=?`, ...v), note(db, me.name, (fresh ? "Added " : "Changed ") + name)]); return { id };
}
async function savePrices(db, me, b) {
  const s = await settings(db), m = s.market, was = m.auto, auto = "auto" in b ? flag(b, "auto") : was, r = object(b.rates), x = object(b.stones); if (!r || !x) throw new Fail(400, "The prices could not be read");
  if ("gold" in b) m.gold = number(b, "gold", 0, 60, "Enter a percentage from 0 to 60"); if ("platinum" in b) m.platinum = number(b, "platinum", 0, 60, "Enter a percentage from 0 to 60"); m.auto = auto; if (auto && !was) delete m.at; if (!auto) { delete m.held; delete m.wrong; delete m.prev; for (const k in s.rates) s.rates[k] = number(r, k, 1, 1e7, "Enter the price of a gram in rupees"); }
  for (const k in s.design.stones) s.design.stones[k].carat = number(x, k, 0, 1e9, "Enter the price of one carat in rupees");
  await db.batch([put(db, "market", m), put(db, "rates", s.rates), put(db, "design", s.design), note(db, me.name, auto !== was ? auto ? "Set metal prices to follow the market" : "Set metal prices by hand" : "Changed the prices")]); return { ok: true };
}
async function saveShop(db, me, b) {
  const s = (await settings(db)).shop; s.name = text(b, "name", 2, 40, "Enter the shop's name"); s.phone = text(b, "phone", 5, 30, "Enter the shop's phone number"); s.email = email(b); s.address = text(b, "address", 5, 200, "Enter the address"); s.hours = text(b, "hours", 3, 120, "Enter the opening hours");
  if ("days" in b) { const days = [...new Set((Array.isArray(b.days) ? b.days : []).filter(d => Number.isInteger(d) && d >= 0 && d < 7))].sort(), slots = [...new Set((Array.isArray(b.slots) ? b.slots : []).filter(t => typeof t === "string").map(t => t.trim()))].sort(); if (!days.length) throw new Fail(400, "Tick at least one day", "hours"); if (!slots.length || slots.length > 40 || slots.some(t => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))) throw new Fail(400, "Write times like 11:00, 12:30, 14:00", "slots"); s.open = { days, slots }; }
  await db.batch([put(db, "shop", s), note(db, me.name, "Changed the shop's details")]); return { ok: true };
}
async function savePayments(db, me, b) {
  if (flag(b, "off")) { await db.batch([st(db, "DELETE FROM settings WHERE k='payments'"), note(db, me.name, "Removed the payment gateway")]); return { ok: true }; }
  const name = text(b, "name", 2, 40, "Enter the gateway's name, as customers know it"), link = text(b, "link", 1, 500, "Paste the payment link from the gateway"); let u; try { u = new URL(fill(link, "R-1", 1)); } catch { }
  if (!u || u.protocol !== "https:" || u.username || u.password || !u.hostname.includes(".") || /[\s"<>]/.test(link)) throw new Fail(400, "Paste the full payment link, starting with https://", "link"); await db.batch([put(db, "payments", { name, link }), note(db, me.name, `Set the payment gateway to ${name}, at ${u.hostname}`)]); return { ok: true };
}
function jobList(b) { if (!Array.isArray(b.perms) || b.perms.length > 20 || b.perms.some(j => !JOBS.includes(j))) throw new Fail(400, "The list of functions could not be read"); const l = JOBS.filter(j => b.perms.includes(j)); if (l.includes("cancel") && !l.includes("orders")) l.unshift("orders"); return l.join(","); }
async function addStaff(db, me, b) {
  const n = text(b, "name", 2, 60, "Enter a username"), jobs = jobList(b), k = await seal(key(b)), owner = flag(b, "owner"); if (!owner && !jobs) throw new Fail(400, "Tick at least one thing they may do", "owner");
  try { await db.batch([st(db, "INSERT INTO staff(name,pass,at,owner,perms,fresh) VALUES(?,?,?,?,?,1)", n, k, now(), owner, owner ? "" : jobs), note(db, me.name, `Added ${n}: ${owner ? "owner" : jobs.replaceAll(",", ", ")}`)]); } catch (e) { if (taken(e, "UNIQUE")) throw new Fail(409, "Somebody already has that username", "name"); throw e; } return { ok: true };
}
async function changeStaff(db, me, id, b) { // nobody can change their own access, so the shop always keeps at least one working owner
  if (id === me.id) throw new Fail(409, "You cannot change your own access. Another owner can"); const jobs = jobList(b), k = "password" in b ? await seal(key(b)) : null, owner = flag(b, "owner"), active = flag(b, "active"); if (active && !owner && !jobs) throw new Fail(400, "Tick at least one thing they may do", "owner");
  const s = await one(db, "SELECT * FROM staff WHERE id=?", id); if (!s) throw new Fail(404, "That person was not found"); const w = [st(db, "UPDATE staff SET owner=?,perms=?,active=? WHERE id=?", owner, owner ? "" : jobs, active, id)];
  if (k) w.push(st(db, "UPDATE staff SET pass=?,fresh=1 WHERE id=?", k, id), note(db, me.name, `Gave ${s.name} a new password`)); if (k || !active) w.push(st(db, "DELETE FROM sessions WHERE kind='staff' AND uid=?", id)); if (active !== (s.active === 1)) w.push(note(db, me.name, active ? `Turned ${s.name}'s sign-in back on` : `Turned off ${s.name}'s sign-in`));
  if (owner !== (s.owner === 1) || !owner && jobs !== s.perms) w.push(note(db, me.name, `${s.name} may now use: ${owner ? "everything, as owner" : jobs.replaceAll(",", ", ")}`)); await db.batch(w); return { ok: true };
}
async function savePhoto(db, name, end, body) { // three sizes of each photo: whole, small and close up. Only real WebP pictures are kept
  const b = new Uint8Array(body), a = (i, n) => String.fromCharCode(...b.subarray(i, i + n)); if (!["", "-s", "-close"].includes(end)) throw new Fail(400, "Unknown picture size"); if (b.length < 32 || a(0, 4) !== "RIFF" || a(8, 4) !== "WEBP") throw new Fail(400, "That file is not a picture we can use");
  name ||= "m-" + hex(rand(8)); if (!/^m-[0-9a-f]{16}$/.test(name)) throw new Fail(400, "Unknown picture name"); let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); await run(db, "INSERT OR REPLACE INTO photos VALUES(?,?)", name + end, btoa(s)); return { photo: name };
}

// ---------- requests ----------
async function body(q, max) { if (+q.headers.get("Content-Length") > max) throw new Fail(413, "That is too large"); const b = await q.arrayBuffer(); if (b.byteLength > max) throw new Fail(413, "That is too large"); return b; }
async function read(q) { if (!(q.headers.get("Content-Type") || "").startsWith("application/json")) throw new Fail(415, "Send this as JSON"); const raw = await body(q, 65536); let d; try { d = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)); } catch { } if (!object(d)) throw new Fail(400, "That could not be read"); return d; }

async function api(c, path) {
  const { q, db, url } = c, ok = { ok: true }, what = q.method + " " + path; let m;
  // changes are accepted only from this site's own pages
  if (q.method !== "GET") { const o = q.headers.get("Origin"); if (q.headers.get("X-Resham") !== "1" || o && o !== url.origin) throw new Fail(403, "This request did not come from the shop"); }
  if (path.startsWith("staff/")) return staff(c, path.slice(6)); const sid = cookie(q, "customer"), me = what === "GET shop" ? null : await who(db, "customer", sid);
  switch (what) {
    case "GET shop": { const s = await settings(db); if (s.market.auto && s.looked < unix() - HOUR) c.ctx.waitUntil(hourly(db).catch(e => console.log("market", e.message))); return { stretch: true, shop: s.shop, rates: s.rates, market: marketNow(s.market), pay: s.payments ? { name: s.payments.name } : null, gst: s.gst, sizes: s.sizes, design: s.design, pieces: (await all(db, "SELECT * FROM pieces WHERE hidden=0 ORDER BY pos,id")).map(show) }; }
    case "GET me": return mine(db, me);
    case "GET visits": return { taken: (await all(db, "SELECT time FROM visits WHERE date=? AND status<>'Cancelled'", url.searchParams.get("date") || "")).map(r => r.time) };
    case "POST signup": await limit(c, "signup", 20, 60); c.set.push(await signUp(db, await read(q))); return ok;
    case "POST signin": { const b = await read(q); await limit(c, "signin", 40, 15); await limit(c, "signin:" + String(b.email).toLowerCase().slice(0, 200), 8, 15); c.set.push(await signIn(db, b)); await close(db, sid); return ok; }
    case "POST reset": await limit(c, "reset", 8, 15); c.set.push(await reset(db, await read(q))); return ok;
    case "POST signout": await close(db, sid); c.set.push(gone("customer")); return ok;
    case "POST orders": await limit(c, "orders", 40, 60); return order(db, me, await read(q));
    case "POST visits": await limit(c, "visits", 30, 60); return visit(db, me, await read(q));
    case "POST letters": await limit(c, "letters", 30, 60); await run(db, "INSERT OR IGNORE INTO letters VALUES(?,?)", email(await read(q)), now()); return ok;
    case "PUT saved": { if (!me) throw new Fail(401, "Sign in first"); const { saved } = await read(q); if (!Array.isArray(saved) || saved.length > 200) throw new Fail(400, "The saved list could not be read"); await run(db, "UPDATE customers SET saved=? WHERE id=?", JSON.stringify([...new Set(saved.filter(x => typeof x === "string" && /^[a-z0-9]{1,24}$/.test(x)))]), me.id); return ok; }
    case "DELETE me": { if (!me) throw new Fail(401, "Sign in first"); await limit(c, "forget", 8, 15); if (!await opens((await read(q)).password, me.pass)) throw new Fail(401, "The password is not right", "password"); await db.batch([st(db, "UPDATE orders SET customer=NULL WHERE customer=?", me.id), st(db, "UPDATE visits SET customer=NULL WHERE customer=?", me.id), st(db, "DELETE FROM sessions WHERE kind='customer' AND uid=?", me.id), st(db, "DELETE FROM customers WHERE id=?", me.id)]); c.set.push(gone("customer")); return ok; }
  }
  throw new Fail(404, "Not found");
}
async function staff(c, path) {
  const { q, db, url } = c, ok = { ok: true }, what = q.method + " " + path, tid = cookie(q, "staff"), has = () => one(db, "SELECT 1 x FROM staff LIMIT 1"); let m;
  if (what === "GET ready") return { stretch: true, setup: !await has(), needcode: true, signedin: !!await who(db, "staff", tid) };
  if (what === "POST setup") { // the first owner needs the code that was made when the shop went online, so a stranger cannot get there first
    await limit(c, "setup", 10, 15); const b = await read(q), n = text(b, "name", 2, 60, "Enter your name"), h = await sha(text(b, "code", 0, 60, "").toUpperCase()), k = await seal(key(b)), s = await settings(db); if (await has()) throw new Fail(403, "The staff sign-in is already set up"); if (!s.setup || !same(h, s.setup)) throw new Fail(403, "This setup code is not right", "code");
    const r = await db.batch([st(db, "INSERT INTO staff(name,pass,at,owner) SELECT ?,?,?,1 WHERE NOT EXISTS(SELECT 1 FROM staff)", n, k, now()), st(db, "DELETE FROM settings WHERE k='setup'"), note(db, n, "Set up the staff sign-in")]); if (r[0].meta.changes !== 1) throw new Fail(403, "The staff sign-in is already set up"); c.set.push(await open(db, "staff", (await one(db, "SELECT id FROM staff")).id, STAFF)); return ok;
  }
  if (what === "POST signin") { const b = await read(q); await limit(c, "staffin", 10, 15); const s = await one(db, "SELECT id,pass FROM staff WHERE name=? AND active=1", text(b, "name", 0, 60, "")); if (!await opens(b.password, s?.pass)) throw new Fail(401, "The name or password is not right", "password"); c.set.push(await open(db, "staff", s.id, STAFF)); await close(db, tid); return ok; }
  const me = await who(db, "staff", tid); if (!me) throw new Fail(401, "Sign in first"); if (me.fresh && !["all", "password", "signout"].includes(path)) throw new Fail(403, "Choose your own password first");
  switch (what) {
    case "POST signout": await close(db, tid); c.set.push(gone("staff")); return ok;
    case "GET all": return everything(db, me);
    case "PUT password": { await limit(c, "staffpass", 8, 15); const b = await read(q), k = key(b); if (b.old === k) throw new Fail(400, "Choose a different password from the old one", "password"); if (!await opens(b.old, me.pass)) throw new Fail(401, "The current password is not right", "old"); await db.batch([st(db, "UPDATE staff SET pass=?,fresh=0 WHERE id=?", await seal(k), me.id), st(db, "DELETE FROM sessions WHERE kind='staff' AND uid=?", me.id), note(db, me.name, "Changed their password")]); c.set.push(await open(db, "staff", me.id, STAFF)); return ok; }
    case "POST people": need(me, "owner"); return addStaff(db, me, await read(q));
    case "PUT prices": need(me, "prices"); return savePrices(db, me, await read(q));
    case "POST market": need(me, "prices"); await limit(c, "market", 20, 15); return followMarket(db, me, flag(await read(q), "approve"));
    case "PUT payments": need(me, "payments"); return savePayments(db, me, await read(q));
    case "PUT shop": need(me, "shop"); return saveShop(db, me, await read(q));
    case "POST pieces": need(me, "pieces"); return savePiece(db, me, null, await read(q));
    case "POST photo": need(me, "pieces"); return savePhoto(db, url.searchParams.get("name"), url.searchParams.get("end") || "", await body(q, 1200000));
  }
  if (q.method === "PUT" && (m = path.match(/^people\/(\d{1,9})$/))) { need(me, "owner"); return changeStaff(db, me, +m[1], await read(q)); }
  if (q.method === "POST" && (m = path.match(/^orders\/(R-[A-Z0-9]{4,10})\/paid$/))) { need(me, "payments"); const yes = flag(await read(q), "paid"); if (!await run(db, "UPDATE orders SET paid=? WHERE id=?", yes, m[1])) throw new Fail(404, "That order was not found"); await note(db, me.name, m[1] + (yes ? " marked as paid" : " marked as not paid")).run(); return ok; }
  if (q.method === "PATCH" && (m = path.match(/^(orders|visits)\/([RV]-[A-Z0-9]{4,10})$/))) { need(me, m[1]); return step(db, me, m[1], m[2], await read(q)); }
  if (q.method === "PUT" && (m = path.match(/^pieces\/([a-z0-9]{1,24})$/))) { need(me, "pieces"); return savePiece(db, me, m[1], await read(q)); }
  if (q.method === "POST" && (m = path.match(/^customers\/(\d{1,9})\/code$/))) { need(me, "customers"); const s = await one(db, "SELECT id,name FROM customers WHERE id=?", +m[1]); if (!s) throw new Fail(404, "That customer was not found"); const x = code("", 10); await db.batch([st(db, "UPDATE customers SET reset=?,resetuntil=? WHERE id=?", await sha(x), unix() + 86400, s.id), note(db, me.name, "Made a password code for " + s.name)]); return { code: x }; }
  throw new Fail(404, "Not found");
}

// ---------- pages and pictures ----------
const TYPES = { html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", webp: "image/webp" };
const SAFE = { "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN", "Referrer-Policy": "same-origin", "Permissions-Policy": "camera=(), microphone=(), geolocation=()", "Strict-Transport-Security": "max-age=31536000", "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'" };
const LOST = "<!DOCTYPE html><html lang=en><title>Not found</title><body style='font:18px Georgia,serif;background:#ffefcf;color:#3a0718;padding:3rem'><h1>This page is not here</h1><p><a style='color:inherit' href='/'>Go to the shop</a>";
async function page(c) {
  const { q, db, url } = c; if (q.method !== "GET" && q.method !== "HEAD") throw new Fail(405, "Not allowed"); const path = url.pathname === "/" ? "/index.html" : url.pathname, type = TYPES[path.match(/^(?:\/[a-z0-9-]+)+\.([a-z]+)$/)?.[1]], lost = () => new Response(LOST, { status: 404, headers: { ...SAFE, "Content-Type": TYPES.html } });
  if (!type) return lost();
  if (path.startsWith("/media/")) { const r = await one(db, "SELECT body FROM photos WHERE name=?", path.slice(7, -5)); if (!r) return lost(); const s = atob(r.body), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return new Response(b, { headers: { ...SAFE, "Content-Type": type, "Cache-Control": "public, max-age=31536000, immutable" } }); }
  return lost();
}

export default {
  async fetch(q, env, ctx) {
    const url = new URL(q.url), c = { q, url, ctx, db: env.DB, set: [] }, isApi = url.pathname.startsWith("/api/"); let status = 200, out;
    if (!isApi && !url.pathname.startsWith("/media/")) return env.ASSETS.fetch(q); // the pages themselves
    try { await prepare(c.db); if (!isApi) return await page(c); out = await api(c, url.pathname.slice(5)); }
    catch (e) { if (e instanceof Fail) { status = e.status; out = { error: e.message, field: e.field }; } else { console.log(q.method, url.pathname, e.stack || e); status = 500; out = { error: "Something went wrong on our side. Please try again" }; } }
    const h = new Headers({ ...SAFE, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); for (const s of c.set) h.append("Set-Cookie", s); return new Response(JSON.stringify(out), { status, headers: h });
  }
};
