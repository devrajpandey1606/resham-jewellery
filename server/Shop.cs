// The shop itself: what is for sale, what it costs, who orders, who visits.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace Resham
{
    // Something the visitor can put right. Field names the box to show it under.
    public class Fail : Exception { public int Status; public string Field; public Fail(int s, string m, string f = null) : base(m) { Status = s; Field = f; } }

    public class Shop : IDisposable
    {
        public readonly Db Db;
        readonly string data;
        static readonly TimeZoneInfo India = TimeZoneInfo.FindSystemTimeZoneById("India Standard Time");
        public static readonly string[] OrderSteps = { "New", "Confirmed", "Ready", "Completed", "Cancelled" }, VisitSteps = { "New", "Confirmed", "Completed", "Cancelled" };
        static readonly string[] Tones = { "raspberry", "wine", "rani", "vermilion", "peacock", "iris", "plum", "vanilla", "saffron", "pistachio" };

        public static JavaScriptSerializer Js() { return new JavaScriptSerializer { MaxJsonLength = 4000000, RecursionLimit = 12 }; }
        public static Row O(params object[] kv) { var r = new Row(); for (int i = 0; i < kv.Length; i += 2) r[(string)kv[i]] = kv[i + 1]; return r; }
        static string Now() { return DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ"); }
        static long Unix() { return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds; }

        public Shop(string dataDir, string seedFile)
        {
            data = dataDir; Directory.CreateDirectory(Path.Combine(data, "photos"));
            Db = new Db(Path.Combine(data, "shop.db"));
            foreach (var q in new[] {
                "CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT NOT NULL)",
                "CREATE TABLE IF NOT EXISTS pieces(id TEXT PRIMARY KEY, pos INTEGER NOT NULL, name TEXT NOT NULL, means TEXT, type TEXT NOT NULL, kind TEXT NOT NULL, tone TEXT NOT NULL, big INTEGER NOT NULL, metal TEXT NOT NULL, weight REAL NOT NULL, making REAL NOT NULL, stones INTEGER NOT NULL, setwith TEXT, size TEXT, about TEXT, photo TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, stock INTEGER CHECK(stock IS NULL OR stock>=0))",
                "CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL, saved TEXT NOT NULL DEFAULT '[]', at TEXT NOT NULL, reset TEXT, resetuntil INTEGER)",
                "CREATE TABLE IF NOT EXISTS staff(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL, at TEXT NOT NULL)",
                "CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, kind TEXT NOT NULL, uid INTEGER NOT NULL, until INTEGER NOT NULL)",
                "CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, once TEXT NOT NULL UNIQUE, customer INTEGER REFERENCES customers(id) ON DELETE SET NULL, at TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, how TEXT NOT NULL, address TEXT NOT NULL, items TEXT NOT NULL, lines TEXT NOT NULL, total INTEGER NOT NULL, status TEXT NOT NULL)",
                "CREATE INDEX IF NOT EXISTS orders_customer ON orders(customer)", "CREATE INDEX IF NOT EXISTS orders_at ON orders(at)",
                "CREATE TABLE IF NOT EXISTS visits(id TEXT PRIMARY KEY, customer INTEGER REFERENCES customers(id) ON DELETE SET NULL, at TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL, note TEXT NOT NULL, status TEXT NOT NULL)",
                "CREATE UNIQUE INDEX IF NOT EXISTS visits_slot ON visits(date,time) WHERE status<>'Cancelled'",
                "CREATE TABLE IF NOT EXISTS letters(email TEXT PRIMARY KEY COLLATE NOCASE, at TEXT NOT NULL)",
                "CREATE TABLE IF NOT EXISTS history(at TEXT NOT NULL, staff TEXT NOT NULL, what TEXT NOT NULL)" }) Db.Q(q);
            // Shops made before staff roles existed: everyone already on the staff had full access, so they become owners
            if (!Db.Q("PRAGMA table_info(staff)").Any(r => r.S("name") == "perms")) Db.All(() =>
            {
                Db.Q("ALTER TABLE staff ADD COLUMN owner INTEGER NOT NULL DEFAULT 0"); Db.Q("ALTER TABLE staff ADD COLUMN perms TEXT NOT NULL DEFAULT ''"); Db.Q("ALTER TABLE staff ADD COLUMN active INTEGER NOT NULL DEFAULT 1"); Db.Q("ALTER TABLE staff ADD COLUMN fresh INTEGER NOT NULL DEFAULT 0");
                Db.Q("UPDATE staff SET owner=1"); return 0;
            });
            if (!Db.Q("PRAGMA table_info(orders)").Any(r => r.S("name") == "paid")) Db.All(() => { Db.Q("ALTER TABLE orders ADD COLUMN pay TEXT NOT NULL DEFAULT 'shop'"); Db.Q("ALTER TABLE orders ADD COLUMN paid INTEGER NOT NULL DEFAULT 0"); return 0; });
            if (Db.One("SELECT 1 FROM settings LIMIT 1") == null) Seed(seedFile);
            if (Db.One("SELECT 1 FROM settings WHERE k='market'") == null) Db.Q("INSERT INTO settings VALUES('market',?)", Js().Serialize(O("auto", true, "gold", 17.5, "platinum", 15.4)));
            Tidy();
        }
        public void Dispose() { Db.Dispose(); }

        void Seed(string file)
        {
            var s = (Dictionary<string, object>)Js().DeserializeObject(File.ReadAllText(file, Encoding.UTF8));
            Db.All(() =>
            {
                foreach (var k in new[] { "shop", "rates", "gst", "sizes", "design" }) Db.Q("INSERT INTO settings VALUES(?,?)", k, Js().Serialize(s[k]));
                int n = 0; foreach (Dictionary<string, object> p in (object[])s["pieces"])
                {
                    Func<string, object> g = k => { object v; return p.TryGetValue(k, out v) ? v : null; };
                    Db.Q("INSERT INTO pieces(id,pos,name,means,type,kind,tone,big,metal,weight,making,stones,setwith,size,about,photo) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", g("id"), n++, g("name"), g("means"), g("type"), g("kind"), g("tone"), g("big") ?? false, g("metal"), Convert.ToDouble(g("weight")), Convert.ToDouble(g("making")), g("stones"), g("set"), g("size"), g("about"), g("photo"));
                }
                return 0;
            });
        }
        // Clears old sign-ins and keeps a copy of the database for each of the last seven days it was used
        public void Tidy()
        {
            Db.Q("DELETE FROM sessions WHERE until<?", Unix());
            var dir = Path.Combine(data, "backups"); Directory.CreateDirectory(dir);
            var f = Path.Combine(dir, "shop-" + DateTime.Now.ToString("yyyy-MM-dd") + ".db");
            if (!File.Exists(f)) Db.Q("VACUUM INTO ?", f);
            foreach (var old in Directory.GetFiles(dir, "shop-????-??-??.db").OrderByDescending(x => x).Skip(7)) File.Delete(old);
        }

        // ---------- settings and prices ----------
        object Get(string k) { return Js().DeserializeObject(Db.One("SELECT v FROM settings WHERE k=?", k).S("v")); }
        Dictionary<string, object> Map(string k) { return (Dictionary<string, object>)Get(k); }
        static long Round(double x) { return (long)Math.Floor(x + .5); } // the same rounding the browser uses
        static double Num(object o) { return Convert.ToDouble(o, CultureInfo.InvariantCulture); }
        void Put(string k, object v) { Db.Q("UPDATE settings SET v=? WHERE k=?", Js().Serialize(v), k); }

        // ---------- following the market ----------
        // World price, plus what importing and selling in India adds, times how pure the metal is
        static readonly string[] Golds = { "22K gold", "18K gold" };
        const double Jump = .08; // a bigger move than this in one step waits for a person
        const int Grace = 1800;  // somebody already at the checkout may finish at the price they saw, for half an hour
        readonly object marketGate = new object();
        public object FollowMarket(Row me, bool approve)
        {
            lock (marketGate)
            {
                var set = Map("market"); if (!(bool)set["auto"]) return O("ok", false);
                double gold = 0, plat = 0; string from = null; var wrong = new List<string>();
                try { gold = Market.Gold(out from); } catch { wrong.Add("gold"); } try { plat = Market.Platinum(); } catch { wrong.Add("platinum"); }
                return Db.All(() =>
                {
                    var m = Map("market"); var rates = Map("rates"); var old = Map("rates"); var held = new Row(); if (!(bool)m["auto"]) return O("ok", false); bool first = !m.ContainsKey("at"), moved = false;
                    Action<string, double> take = (k, v) => { if (!rates.ContainsKey(k)) return; double was = Num(rates[k]), now = Round(v); if (!first && !approve && Math.Abs(now / was - 1) > Jump) { held[k] = now; return; } if (now != was) { rates[k] = now; moved = true; } };
                    if (gold > 0) { double g = gold * (1 + Num(m["gold"]) / 100); take("22K gold", g * 22 / 24); take("18K gold", g * 18 / 24); }
                    if (plat > 0) take("Platinum", plat * .95 * (1 + Num(m["platinum"]) / 100));
                    if (moved) { Put("rates", rates); m["prev"] = old; m["changed"] = Unix(); }
                    if (gold > 0) { m["at"] = Now(); m["from"] = from; } m["held"] = held.Count > 0 ? held : null; m["wrong"] = wrong.Count > 0 ? string.Join(" and ", wrong) : null; Put("market", m);
                    if (me != null) Note(me.S("name"), approve ? "Accepted the new market rates" : "Updated the market rates"); return O("ok", true, "moved", moved, "held", held.Count > 0, "wrong", m["wrong"]);
                });
            }
        }
        object MarketNow(bool staff)
        {
            var m = Map("market"); object at, held, wrong, from; m.TryGetValue("at", out at); if (!staff) return O("auto", m["auto"], "at", at); m.TryGetValue("held", out held); m.TryGetValue("wrong", out wrong); m.TryGetValue("from", out from);
            return O("auto", m["auto"], "at", at, "gold", m["gold"], "platinum", m["platinum"], "held", held, "wrong", wrong, "from", from);
        }
        Dictionary<string, object> JustBefore() { var m = Map("market"); object c, p; return m.TryGetValue("changed", out c) && m.TryGetValue("prev", out p) && Convert.ToInt64(c) > Unix() - Grace ? p as Dictionary<string, object> : null; }

        long PriceOf(Dictionary<string, object> rates, string metal, double weight, double making, long stones)
        {
            long m = Round(Num(rates[metal]) * weight), k = Round(m * making), t = Round((m + k + stones) * Num(Get("gst")));
            return m + k + stones + t;
        }

        static Row Show(Row r)
        {
            return O("id", r["id"], "photo", r["photo"], "name", r["name"], "means", r["means"], "type", r["type"], "kind", r["kind"], "tone", r["tone"], "big", r.N("big") == 1, "metal", r["metal"], "weight", r["weight"], "making", r["making"], "stones", r["stones"], "set", r["setwith"], "size", r["size"], "about", r["about"], "stock", r["stock"]);
        }
        public object Public()
        {
            return Db.All(() => O("shop", Get("shop"), "rates", Get("rates"), "market", MarketNow(false), "pay", Slot() == null ? null : O("name", Slot()["name"]), "gst", Get("gst"), "sizes", Get("sizes"), "design", Get("design"), "pieces", Db.Q("SELECT * FROM pieces WHERE hidden=0 ORDER BY pos,id").Select(Show).ToList()));
        }

        // ---------- reading what people send ----------
        public static string Text(Dictionary<string, object> b, string k, int min, int max, string say, bool lines = false)
        {
            object v; var s = b.TryGetValue(k, out v) && v is string ? ((string)v).Trim() : "";
            s = Regex.Replace(s, lines ? @"[\p{Cc}\p{Cf}\u2028\u2029-[\n\u200c\u200d]]" : @"[\p{Cc}\p{Cf}\u2028\u2029-[\u200c\u200d]]", "");
            if (s.Length < min) throw new Fail(400, say, k);
            if (s.Length > max) throw new Fail(400, "Keep this to " + max + " letters or fewer", k);
            return s;
        }
        static double Number(Dictionary<string, object> b, string k, double min, double max, string say)
        {
            object v; if (!b.TryGetValue(k, out v) || !(v is int || v is long || v is decimal || v is double)) throw new Fail(400, say, k);
            var d = Convert.ToDouble(v); if (double.IsNaN(d) || d < min || d > max) throw new Fail(400, say, k); return d;
        }
        static string Phone(Dictionary<string, object> b)
        {
            var p = Regex.Replace(Text(b, "phone", 0, 24, ""), @"[\s()-]", ""); var m = Regex.Match(p, @"^(?:\+?91|0)?([6-9][0-9]{9})$");
            if (!m.Success) throw new Fail(400, "Enter a 10-digit Indian mobile number", "phone"); return "+91 " + m.Groups[1].Value;
        }
        static string Email(Dictionary<string, object> b)
        {
            var e = Text(b, "email", 0, 200, "").ToLowerInvariant();
            if (!Regex.IsMatch(e, @"^[^\s@<>""',;]+@[^\s@<>""',;]+\.[^\s@<>""',;]{2,}$")) throw new Fail(400, "Enter an email address, like name@example.com", "email"); return e;
        }
        static string Choice(Dictionary<string, object> b, string k, IEnumerable<string> of, string say) { object v; b.TryGetValue(k, out v); if (!(v is string) || !of.Contains((string)v)) throw new Fail(400, say, k); return (string)v; }

        // ---------- secrets ----------
        static byte[] Rand(int n) { var b = new byte[n]; using (var r = RandomNumberGenerator.Create()) r.GetBytes(b); return b; }
        static string Hex(byte[] b) { return BitConverter.ToString(b).Replace("-", "").ToLowerInvariant(); }
        static string Sha(string s) { using (var h = SHA256.Create()) return Hex(h.ComputeHash(Encoding.UTF8.GetBytes(s))); }
        static string Code(string p, int n) { const string a = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; return p + new string(Rand(n).Select(x => a[x % 32]).ToArray()); }
        const int Rounds = 210000;
        static byte[] Stretch(string pass, byte[] salt, int rounds) { using (var k = new Rfc2898DeriveBytes(Encoding.UTF8.GetBytes(pass), salt, rounds, HashAlgorithmName.SHA512)) return k.GetBytes(32); }
        static string Hash(string pass) { var s = Rand(16); return Rounds + "$" + Convert.ToBase64String(s) + "$" + Convert.ToBase64String(Stretch(pass, s, Rounds)); }
        static readonly string Nobody = Rounds + "$" + Convert.ToBase64String(new byte[16]) + "$" + Convert.ToBase64String(new byte[32]);
        static bool Same(string pass, string kept) // takes as long for an unknown person as for a known one
        {
            var p = (kept ?? Nobody).Split('$'); byte[] want = Convert.FromBase64String(p[2]), got = Stretch(pass, Convert.FromBase64String(p[1]), int.Parse(p[0]));
            int d = want.Length ^ got.Length; for (int i = 0; i < Math.Min(want.Length, got.Length); i++) d |= want[i] ^ got[i]; return d == 0 && kept != null;
        }
        static string Password(Dictionary<string, object> b, string k, int min)
        {
            object v; var s = b.TryGetValue(k, out v) ? v as string : null;
            if (s == null || s.Length < min) throw new Fail(400, "Use at least " + min + " characters", k); if (s.Length > 200) throw new Fail(400, "Use 200 characters or fewer", k); return s;
        }
        string Open(string kind, long uid, int hours) { var t = Hex(Rand(32)); Db.Q("INSERT INTO sessions VALUES(?,?,?,?)", Sha(t), kind, uid, Unix() + hours * 3600L); return t; }
        public void Close(string token) { if (token != null) Db.Q("DELETE FROM sessions WHERE token=?", Sha(token)); }
        public Row Who(string kind, string token)
        {
            if (string.IsNullOrEmpty(token) || token.Length > 100) return null;
            return Db.One("SELECT p.* FROM sessions s JOIN " + (kind == "staff" ? "staff" : "customers") + " p ON p.id=s.uid WHERE s.token=? AND s.kind=? AND s.until>?" + (kind == "staff" ? " AND p.active=1" : ""), Sha(token), kind, Unix());
        }

        // ---------- customers ----------
        public const int CustomerHours = 24 * 30, StaffHours = 12;
        public string SignUp(Dictionary<string, object> b)
        {
            string n = Text(b, "name", 2, 80, "Enter your name"), p = Phone(b), e = Email(b), h = Hash(Password(b, "password", 10));
            return Db.All(() =>
            {
                try { Db.Q("INSERT INTO customers(name,phone,email,pass,at) VALUES(?,?,?,?,?)", n, p, e, h, Now()); }
                catch (Db.DbError x) { if (x.Duplicate) throw new Fail(409, "There is already an account with this email. Sign in instead", "email"); throw; }
                return Open("customer", Db.One("SELECT id FROM customers WHERE email=?", e).N("id"), CustomerHours);
            });
        }
        public string SignIn(Dictionary<string, object> b)
        {
            var e = Email(b); object v; b.TryGetValue("password", out v); var pass = v as string ?? ""; if (pass.Length > 200) pass = "";
            var c = Db.One("SELECT id,pass FROM customers WHERE email=?", e);
            if (!Same(pass, c == null ? null : c.S("pass"))) throw new Fail(401, "The email or password is not right", "password");
            return Open("customer", c.N("id"), CustomerHours);
        }
        public string Reset(Dictionary<string, object> b)
        {
            string e = Email(b), code = Text(b, "code", 0, 40, "").ToUpperInvariant(), h = Hash(Password(b, "password", 10));
            return Db.All(() =>
            {
                var c = Db.One("SELECT id FROM customers WHERE email=? AND reset=? AND resetuntil>?", e, Sha(code), Unix());
                if (c == null) throw new Fail(400, "This code is wrong or has run out. Ask the shop for a new one", "code");
                Db.Q("UPDATE customers SET pass=?,reset=NULL,resetuntil=NULL WHERE id=?", h, c.N("id")); Db.Q("DELETE FROM sessions WHERE kind='customer' AND uid=?", c.N("id"));
                return Open("customer", c.N("id"), CustomerHours);
            });
        }
        public object Me(Row c)
        {
            if (c == null) return O("customer", null);
            return O("customer", O("name", c["name"], "phone", c["phone"], "email", c["email"]), "saved", Js().DeserializeObject(c.S("saved")),
                "orders", Db.Q("SELECT id,at,how,items,total,status,pay,paid FROM orders WHERE customer=? ORDER BY at DESC LIMIT 100", c["id"]).Select(Items).ToList(),
                "visits", Db.Q("SELECT id,date,time,note,status FROM visits WHERE customer=? ORDER BY date DESC,time DESC LIMIT 100", c["id"]));
        }
        public object Keep(Row c, Dictionary<string, object> b)
        {
            object v; b.TryGetValue("saved", out v); var a = v as object[]; if (a == null || a.Length > 200) throw new Fail(400, "The saved list could not be read");
            var ids = a.OfType<string>().Where(x => Regex.IsMatch(x, "^[a-z0-9]{1,24}$")).Distinct().ToArray(); Db.Q("UPDATE customers SET saved=? WHERE id=?", Js().Serialize(ids), c["id"]); return O("ok", true);
        }
        public void Forget(Row c, Dictionary<string, object> b)
        {
            object v; b.TryGetValue("password", out v); if (!Same(v as string ?? "", c.S("pass"))) throw new Fail(401, "The password is not right", "password");
            Db.All(() => { Db.Q("DELETE FROM sessions WHERE kind='customer' AND uid=?", c["id"]); Db.Q("DELETE FROM customers WHERE id=?", c["id"]); return 0; });
        }
        static Row Items(Row r) { r["items"] = Js().DeserializeObject(r.S("items")); return r; }

        // ---------- orders ----------
        public object Order(Row customer, Dictionary<string, object> b)
        {
            string name = Text(b, "name", 2, 80, "Enter your name"), phone = Phone(b), how = Choice(b, "how", new[] { "Collect from the shop", "Deliver" }, "Choose how you would like it"), address = "", once = Text(b, "once", 16, 64, "Please try again");
            if (how == "Deliver")
            {
                address = Text(b, "address", 10, 400, "Enter the full address", true); var pin = Text(b, "pin", 0, 10, "");
                if (!Regex.IsMatch(pin, "^[1-9][0-9]{5}$")) throw new Fail(400, "Enter a 6-digit PIN code", "pin"); address += ", " + pin;
            }
            object v; b.TryGetValue("lines", out v); var lines = v as object[]; if (lines == null || lines.Length == 0) throw new Fail(400, "Your bag is empty"); if (lines.Length > 40) throw new Fail(400, "That is too many different pieces for one order");
            long said = (long)Number(b, "total", 0, 1e12, "Please try again"); var pay = b.ContainsKey("pay") ? Choice(b, "pay", new[] { "shop", "online" }, "Choose how to pay") : "shop";
            return Db.All(() =>
            {
                var before = Db.One("SELECT id,total,how,status,pay,paid FROM orders WHERE once=?", once); if (before != null) return WithLink(before); if (pay == "online" && Slot() == null) throw new Fail(409, "Online payment is not available. Choose to pay at the shop", "pay"); // the same press of the button, sent twice
                var items = new List<string>(); var kept = new List<Row>(); long total = 0, totalWas = 0; var rates = Map("rates"); var ratesWas = JustBefore() ?? rates; Func<string, double, double, long, long[]> price = (mt, w, mk2, st) => new[] { PriceOf(rates, mt, w, mk2, st), PriceOf(ratesWas, mt, w, mk2, st) }; var design = Map("design"); var sizes = Map("sizes");
                foreach (var x in lines)
                {
                    var l = x as Dictionary<string, object>; if (l == null) throw new Fail(400, "Your bag could not be read");
                    int qty = (int)Number(l, "qty", 1, 9, "Choose between 1 and 9 of each"); string text, title; long[] each; object ro;
                    if (l.TryGetValue("ring", out ro) && ro is Dictionary<string, object>)
                    {
                        var ring = (Dictionary<string, object>)ro; var metals = (Dictionary<string, object>)design["metals"]; var stones = (Dictionary<string, object>)design["stones"]; var carats = (Dictionary<string, object>)design["carats"];
                        string mk = Choice(ring, "metal", metals.Keys, "Choose a metal"), sk = Choice(ring, "stone", stones.Keys, "Choose a stone"), ck = Choice(ring, "carat", carats.Keys, "Choose a stone size");
                        var m = (Dictionary<string, object>)metals[mk]; var s = (Dictionary<string, object>)stones[sk]; string size = Size(l, sizes, "ring"), engraving = Text(l, "engraving", 0, 18, "");
                        each = price((string)m["metal"], Num(m["weight"]), Num(design["making"]), Round(Num(s["carat"]) * Num(carats[ck])));
                        title = "Your ring"; text = s["name"] + ", " + ck + " ct, " + ((string)m["name"]).ToLowerInvariant() + ". Size " + size + "." + (engraving == "" ? "" : " Engraved \u201c" + engraving + "\u201d.");
                        kept.Add(O("ring", ring, "size", size, "engraving", engraving, "qty", qty, "each", each[0], "was", each[1]));
                    }
                    else
                    {
                        object id; l.TryGetValue("id", out id); var p = Db.One("SELECT * FROM pieces WHERE id=? AND hidden=0", id as string); if (p == null) throw new Fail(409, "A piece in your bag is no longer for sale");
                        if (p["stock"] != null && Db.Do("UPDATE pieces SET stock=stock-? WHERE id=? AND stock>=?", qty, p["id"], qty) == 0) throw new Fail(409, p.N("stock") == 0 ? p.S("name") + " has just been sold" : "Only " + p.N("stock") + " of " + p.S("name") + " left");
                        string size = p.S("size") == null ? null : Size(l, sizes, p.S("size")); each = price(p.S("metal"), p.D("weight"), p.D("making"), p.N("stones"));
                        title = p.S("name"); text = p.S("kind") + (size == null ? "" : ". " + ((Dictionary<string, object>)sizes[p.S("size")])["label"] + " " + size + ".");
                        kept.Add(O("id", p["id"], "size", size, "qty", qty, "each", each[0], "was", each[1]));
                    }
                    items.Add(qty + " \u00d7 " + title + ": " + text); total += each[0] * qty; totalWas += each[1] * qty;
                }
                if (total != said && totalWas == said) { total = said; foreach (var x in kept) x["each"] = x["was"]; } foreach (var x in kept) x.Remove("was");
                if (total != said) throw new Fail(409, "Our prices changed while you were shopping. Check the new total and order again", "total");
                string oid; do oid = Code("R-", 6); while (Db.One("SELECT 1 FROM orders WHERE id=?", oid) != null);
                Db.Q("INSERT INTO orders(id,once,customer,at,name,phone,how,address,items,lines,total,status,pay) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", oid, once, customer == null ? null : customer["id"], Now(), name, phone, how, address, Js().Serialize(items), Js().Serialize(kept), total, "New", pay);
                return WithLink(O("id", oid, "total", total, "how", how, "status", "New", "pay", pay, "paid", 0));
            });
        }

        // ---------- the place for a payment gateway ----------
        // Empty until the shop's owner adds one. Every gateway gives its merchants a payment link or page, and that is all this needs:
        // the customer pays there, and staff mark the order as paid. No card or bank details ever reach this server.
        // To connect a gateway that confirms payments by itself, add its call in WithLink and set paid=1 only after
        // checking the payment with the gateway from here, never because the customer's browser says so.
        Dictionary<string, object> Slot() { var r = Db.One("SELECT v FROM settings WHERE k='payments'"); return r == null ? null : (Dictionary<string, object>)Js().DeserializeObject(r.S("v")); }
        static string Fill(string link, string order, long total) { return link.Replace("{amount}", total.ToString(CultureInfo.InvariantCulture)).Replace("{order}", order); }
        Row WithLink(Row o) { var g = Slot(); if (g != null && o.S("pay") == "online" && o.N("paid") == 0) o["link"] = O("name", g["name"], "url", Fill((string)g["link"], o.S("id"), o.N("total"))); return o; }
        public object SaveSlot(Row me, Dictionary<string, object> b)
        {
            if (Flag(b, "off")) { Db.Q("DELETE FROM settings WHERE k='payments'"); Note(me.S("name"), "Removed the payment gateway"); return O("ok", true); }
            string n = Text(b, "name", 2, 40, "Enter the gateway's name, as customers know it"), l = Text(b, "link", 1, 500, "Paste the payment link from the gateway"); Uri u;
            if (!Uri.TryCreate(Fill(l, "R-1", 1), UriKind.Absolute, out u) || u.Scheme != "https" || u.UserInfo != "" || !u.Host.Contains(".") || l.Any(x => x <= ' ' || x == '"' || x == '<' || x == '>')) throw new Fail(400, "Paste the full payment link, starting with https://", "link");
            Db.Q("INSERT OR REPLACE INTO settings VALUES('payments',?)", Js().Serialize(O("name", n, "link", l))); Note(me.S("name"), "Set the payment gateway to " + n + ", at " + u.Host); return O("ok", true);
        }
        public object MarkPaid(Row me, string id, Dictionary<string, object> b)
        {
            bool yes = Flag(b, "paid"); if (Db.Do("UPDATE orders SET paid=? WHERE id=?", yes, id) == 0) throw new Fail(404, "That order was not found"); Note(me.S("name"), id + (yes ? " marked as paid" : " marked as not paid")); return O("ok", true);
        }
        static string Size(Dictionary<string, object> l, Dictionary<string, object> sizes, string kind) { return Choice(l, "size", ((object[])((Dictionary<string, object>)sizes[kind])["options"]).Cast<string>(), "Choose a size"); }

        // ---------- visits and letters ----------
        public object Taken(string date) { return O("taken", Db.Q("SELECT time FROM visits WHERE date=? AND status<>'Cancelled'", date ?? "").Select(r => r.S("time")).ToArray()); }
        public object Visit(Row customer, Dictionary<string, object> b)
        {
            string name = Text(b, "name", 2, 80, "Enter your name"), phone = Phone(b), date = Text(b, "date", 0, 10, ""), note = Text(b, "note", 0, 300, "", true);
            var open = (Dictionary<string, object>)Map("shop")["open"]; DateTime d; var today = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, India).Date;
            if (!DateTime.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out d) || d <= today || d > today.AddDays(91)) throw new Fail(400, "Choose a day from tomorrow onwards, within three months", "date");
            if (!((object[])open["days"]).Select(x => Convert.ToInt32(x)).Contains((int)d.DayOfWeek)) throw new Fail(400, "We are closed that day. Choose another", "date");
            var time = Choice(b, "time", ((object[])open["slots"]).Cast<string>(), "Choose a time");
            string id = Code("V-", 6);
            try { Db.Q("INSERT INTO visits VALUES(?,?,?,?,?,?,?,?,?)", id, customer == null ? null : customer["id"], Now(), name, phone, date, time, note, "New"); }
            catch (Db.DbError x) { if (x.Duplicate) throw new Fail(409, "That time is taken. Choose another", "time"); throw; }
            return O("id", id, "date", date, "time", time);
        }
        public object Letter(Dictionary<string, object> b) { Db.Q("INSERT OR IGNORE INTO letters VALUES(?,?)", Email(b), Now()); return O("ok", true); }

        // ---------- staff ----------
        // What each person may do. The owner may do everything, and only the owner may manage staff.
        static readonly string[] Jobs = { "orders", "cancel", "visits", "pieces", "prices", "customers", "payments", "shop" };
        static string[] JobsOf(Row s) { return s.N("owner") == 1 ? Jobs : (s.S("perms") ?? "").Split(',').Where(Jobs.Contains).ToArray(); }
        public static bool Can(Row me, string job) { return JobsOf(me).Contains(job); }
        public static void Need(Row me, string job) { if (job == "owner" ? me.N("owner") != 1 : !Can(me, job)) throw new Fail(403, "Your sign-in does not include this. Ask the owner"); }
        public bool HasStaff { get { return Db.One("SELECT 1 FROM staff LIMIT 1") != null; } }
        public string FirstStaff(Dictionary<string, object> b)
        {
            string n = Text(b, "name", 2, 60, "Enter your name"), h = Hash(Password(b, "password", 12));
            return Db.All(() => { if (HasStaff) throw new Fail(403, "The staff sign-in is already set up"); Db.Q("INSERT INTO staff(name,pass,at,owner) VALUES(?,?,?,1)", n, h, Now()); Note(n, "Set up the staff sign-in"); return Open("staff", Db.One("SELECT id FROM staff").N("id"), StaffHours); });
        }
        public string StaffIn(Dictionary<string, object> b)
        {
            var n = Text(b, "name", 0, 60, ""); object v; b.TryGetValue("password", out v); var pass = v as string ?? ""; if (pass.Length > 200) pass = "";
            var s = Db.One("SELECT id,pass FROM staff WHERE name=? AND active=1", n);
            if (!Same(pass, s == null ? null : s.S("pass"))) throw new Fail(401, "The name or password is not right", "password"); return Open("staff", s.N("id"), StaffHours);
        }
        public string StaffPassword(Row me, Dictionary<string, object> b)
        {
            object v; b.TryGetValue("old", out v); if ((v as string) == Password(b, "password", 12)) throw new Fail(400, "Choose a different password from the old one", "password"); if (!Same(v as string ?? "", me.S("pass"))) throw new Fail(401, "The current password is not right", "old"); var h = Hash(Password(b, "password", 12));
            return Db.All(() => { Db.Q("UPDATE staff SET pass=?,fresh=0 WHERE id=?", h, me["id"]); Db.Q("DELETE FROM sessions WHERE kind='staff' AND uid=?", me["id"]); Note(me.S("name"), "Changed their password"); return Open("staff", me.N("id"), StaffHours); });
        }
        public object AddStaff(Row me, Dictionary<string, object> b)
        {
            string n = Text(b, "name", 2, 60, "Enter a username"), jobs = JobList(b), h = Hash(Password(b, "password", 12)); bool owner = Flag(b, "owner"); if (!owner && jobs == "") throw new Fail(400, "Tick at least one thing they may do", "owner");
            try { Db.Q("INSERT INTO staff(name,pass,at,owner,perms,fresh) VALUES(?,?,?,?,?,1)", n, h, Now(), owner, owner ? "" : jobs); } catch (Db.DbError x) { if (x.Duplicate) throw new Fail(409, "Somebody already has that username", "name"); throw; }
            Note(me.S("name"), "Added " + n + ": " + (owner ? "owner" : jobs.Replace(",", ", "))); return O("ok", true);
        }
        static bool Flag(Dictionary<string, object> b, string k) { object o; return b.TryGetValue(k, out o) && o is bool && (bool)o; }
        static string JobList(Dictionary<string, object> b)
        {
            object v; b.TryGetValue("perms", out v); var a = v as object[]; if (a == null || a.Length > 20 || a.Any(x => !Jobs.Contains(x as string))) throw new Fail(400, "The list of functions could not be read");
            var l = Jobs.Where(j => a.Contains(j)).ToList(); if (l.Contains("cancel") && !l.Contains("orders")) l.Insert(0, "orders"); return string.Join(",", l);
        }
        // Nobody can change their own access, so the shop always keeps at least one working owner
        public object ChangeStaff(Row me, long id, Dictionary<string, object> b)
        {
            if (id == me.N("id")) throw new Fail(409, "You cannot change your own access. Another owner can"); string jobs = JobList(b), h = b.ContainsKey("password") ? Hash(Password(b, "password", 12)) : null; bool owner = Flag(b, "owner"), active = Flag(b, "active"); if (active && !owner && jobs == "") throw new Fail(400, "Tick at least one thing they may do", "owner");
            return Db.All(() =>
            {
                var s = Db.One("SELECT * FROM staff WHERE id=?", id); if (s == null) throw new Fail(404, "That person was not found"); var n = s.S("name");
                Db.Q("UPDATE staff SET owner=?,perms=?,active=? WHERE id=?", owner, owner ? "" : jobs, active, id);
                if (h != null) Db.Q("UPDATE staff SET pass=?,fresh=1 WHERE id=?", h, id); if (h != null || !active) Db.Q("DELETE FROM sessions WHERE kind='staff' AND uid=?", id);
                if (!active && s.N("active") == 1) Note(me.S("name"), "Turned off " + n + "'s sign-in"); else if (active && s.N("active") == 0) Note(me.S("name"), "Turned " + n + "'s sign-in back on");
                if (h != null) Note(me.S("name"), "Gave " + n + " a new password"); if (owner != (s.N("owner") == 1) || (!owner && jobs != s.S("perms"))) Note(me.S("name"), n + " may now use: " + (owner ? "everything, as owner" : jobs.Replace(",", ", ")));
                return O("ok", true);
            });
        }
        static Row Person(Row s) { return O("id", s["id"], "name", s["name"], "at", s["at"], "owner", s.N("owner") == 1, "perms", JobsOf(s), "active", s.N("active") == 1, "fresh", s.N("fresh") == 1); }
        void Note(string who, string what) { Db.Q("INSERT INTO history VALUES(?,?,?)", Now(), who, what); }
        public object Everything(Row me)
        {
            if (me.N("fresh") == 1) return O("me", Person(me)); // a new person sees nothing until they choose their own password
            bool boss = me.N("owner") == 1; var none = new List<Row>(); string since = Can(me, "customers") ? "" : DateTime.UtcNow.AddDays(-60).ToString("yyyy-MM-dd"); // without the customers function, only open and recent orders
            return Db.All(() => O("me", Person(me),
                "orders", !Can(me, "orders") ? none : Db.Q("SELECT id,at,name,phone,how,address,items,total,status,pay,paid FROM orders WHERE at>=? OR status NOT IN ('Completed','Cancelled') ORDER BY at DESC LIMIT 1000", since).Select(Items).ToList(),
                "visits", !Can(me, "visits") ? none : Db.Q("SELECT id,at,name,phone,date,time,note,status FROM visits WHERE date>=? ORDER BY date DESC,time DESC LIMIT 1000", since),
                "customers", !Can(me, "customers") ? none : Db.Q("SELECT c.id,c.name,c.phone,c.email,c.at,COUNT(o.id) orders,COALESCE(SUM(CASE WHEN o.status<>'Cancelled' THEN o.total END),0) spent FROM customers c LEFT JOIN orders o ON o.customer=c.id GROUP BY c.id ORDER BY c.at DESC LIMIT 2000"),
                "letters", !Can(me, "customers") ? none : Db.Q("SELECT email,at FROM letters ORDER BY at DESC LIMIT 5000"),
                "pieces", !Can(me, "pieces") ? none : Db.Q("SELECT * FROM pieces ORDER BY pos,id").Select(r => { var p = Show(r); p["hidden"] = r.N("hidden") == 1; return p; }).ToList(),
                "staff", !boss ? none : Db.Q("SELECT * FROM staff ORDER BY id").Select(Person).ToList(), "history", !boss ? none : Db.Q("SELECT at,staff,what FROM history ORDER BY rowid DESC LIMIT 200"),
                "payments", Can(me, "payments") ? Slot() : null, "shop", Get("shop"), "rates", Get("rates"), "market", MarketNow(true), "gst", Get("gst"), "design", Get("design"), "sizes", Get("sizes"), "tones", Tones));
        }
        public object Step(Row me, string table, string id, Dictionary<string, object> b)
        {
            bool order = table == "orders"; var to = Choice(b, "status", order ? OrderSteps : VisitSteps, "Choose a status");
            return Db.All(() =>
            {
                var r = Db.One("SELECT * FROM " + (order ? "orders" : "visits") + " WHERE id=?", id); if (r == null) throw new Fail(404, "That was not found"); var was = r.S("status"); if (was == to) return O("ok", true); if (order && (was == "Cancelled" || to == "Cancelled")) Need(me, "cancel");
                if (order && (was == "Cancelled") != (to == "Cancelled")) foreach (Dictionary<string, object> l in (object[])Js().DeserializeObject(r.S("lines")))
                    { // cancelled pieces go back on sale, and come off again if the order is revived
                        object pid; if (!l.TryGetValue("id", out pid)) continue; int q = Convert.ToInt32(l["qty"]);
                        if (to == "Cancelled") Db.Q("UPDATE pieces SET stock=stock+? WHERE id=? AND stock IS NOT NULL", q, pid);
                        else if (Db.One("SELECT 1 FROM pieces WHERE id=? AND stock IS NOT NULL AND stock<?", pid, q) != null) throw new Fail(409, "A piece in this order has since been sold");
                        else Db.Q("UPDATE pieces SET stock=stock-? WHERE id=? AND stock IS NOT NULL", q, pid);
                    }
                try { Db.Q("UPDATE " + (order ? "orders" : "visits") + " SET status=? WHERE id=?", to, id); } catch (Db.DbError x) { if (x.Duplicate) throw new Fail(409, "Somebody else has booked that time since"); throw; }
                Note(me.S("name"), id + ": " + was + " to " + to); return O("ok", true);
            });
        }
        public object SavePiece(Row me, string id, Dictionary<string, object> b)
        {
            string name = Text(b, "name", 2, 40, "Enter a name"), means = Text(b, "means", 0, 60, ""), type = Text(b, "type", 2, 40, "Enter a type, such as Rings"), kind = Text(b, "kind", 2, 80, "Say what it is, such as Ruby ring"), set = Text(b, "set", 0, 160, ""), about = Text(b, "about", 0, 600, "", true),
                tone = Choice(b, "tone", Tones, "Choose a colour"), metal = Choice(b, "metal", Map("rates").Keys, "Choose a metal"), photo = Text(b, "photo", 1, 60, "Add a photo first"); object v;
            if (!Regex.IsMatch(photo, "^[a-z0-9-]+$") || photo.StartsWith("m-") && !File.Exists(Path.Combine(data, "photos", photo + ".webp"))) throw new Fail(400, "Add a photo first", "photo");
            double weight = Number(b, "weight", .1, 5000, "Enter the weight in grams"), making = Number(b, "making", 0, 2, "Enter the making charge, from 0 to 200%"); long stones = (long)Number(b, "stones", 0, 1e10, "Enter the price of the stones, or 0"), pos = (long)Number(b, "pos", 0, 9999, "Enter its place in the shop");
            b.TryGetValue("size", out v); var size = v as string; if (size == "") size = null; if (size != null && !Map("sizes").ContainsKey(size)) throw new Fail(400, "Choose the kind of size", "size");
            b.TryGetValue("stock", out v); object stock = v == null ? null : (object)(long)Number(b, "stock", 0, 9999, "Enter how many you have, or leave it empty");
            Func<string, bool> on = k => { object o; return b.TryGetValue(k, out o) && o is bool && (bool)o; };
            return Db.All(() =>
            {
                bool fresh = id == null; if (fresh) Need(me, "prices");
                if (!Can(me, "prices")) { var o = Db.One("SELECT * FROM pieces WHERE id=?", id); if (o == null) throw new Fail(404, "That piece was not found"); metal = o.S("metal"); weight = o.D("weight"); making = o.D("making"); stones = o.N("stones"); } // everything that sets the price stays as it was
                if (fresh) { var s = Regex.Replace(name.ToLowerInvariant(), "[^a-z0-9]", ""); if (s == "") s = "piece"; if (s.Length > 20) s = s.Substring(0, 20); id = s; for (int n = 2; Db.One("SELECT 1 FROM pieces WHERE id=?", id) != null; n++) id = s + n; Db.Q("INSERT INTO pieces(id,pos,name,type,kind,tone,big,metal,weight,making,stones,photo) VALUES(?,0,'','','','',0,'',0,0,0,'')", id); }
                if (Db.Do("UPDATE pieces SET pos=?,name=?,means=?,type=?,kind=?,tone=?,big=?,metal=?,weight=?,making=?,stones=?,setwith=?,size=?,about=?,photo=?,hidden=?,stock=? WHERE id=?", pos, name, means, type, kind, tone, on("big"), metal, weight, making, stones, set, size, about, photo, on("hidden"), stock, id) == 0) throw new Fail(404, "That piece was not found");
                Note(me.S("name"), (fresh ? "Added " : "Changed ") + name); return O("id", id);
            });
        }
        public object SavePrices(Row me, Dictionary<string, object> b)
        {
            return Db.All(() =>
            {
                var rates = Map("rates"); var design = Map("design"); var stones = (Dictionary<string, object>)design["stones"]; object rv, sv; b.TryGetValue("rates", out rv); b.TryGetValue("stones", out sv);
                var r = rv as Dictionary<string, object>; var s = sv as Dictionary<string, object>; if (r == null || s == null) throw new Fail(400, "The prices could not be read");
                var m = Map("market"); bool was = (bool)m["auto"], auto = b.ContainsKey("auto") ? Flag(b, "auto") : was;
                if (b.ContainsKey("gold")) m["gold"] = Number(b, "gold", 0, 60, "Enter a percentage from 0 to 60"); if (b.ContainsKey("platinum")) m["platinum"] = Number(b, "platinum", 0, 60, "Enter a percentage from 0 to 60");
                m["auto"] = auto; if (auto && !was) m.Remove("at"); if (!auto) { m.Remove("held"); m.Remove("wrong"); m.Remove("prev"); } Put("market", m);
                if (!auto) foreach (var k in rates.Keys.ToList()) rates[k] = Number(r, k, 1, 1e7, "Enter the price of a gram in rupees");
                foreach (var k in stones.Keys.ToList()) ((Dictionary<string, object>)stones[k])["carat"] = Number(s, k, 0, 1e9, "Enter the price of one carat in rupees");
                Db.Q("UPDATE settings SET v=? WHERE k='rates'", Js().Serialize(rates)); Db.Q("UPDATE settings SET v=? WHERE k='design'", Js().Serialize(design)); Note(me.S("name"), auto != was ? (auto ? "Set metal prices to follow the market" : "Set metal prices by hand") : "Changed the prices"); return O("ok", true);
            });
        }
        static object OpenTimes(Dictionary<string, object> b)
        {
            object d, t; b.TryGetValue("days", out d); b.TryGetValue("slots", out t); var days = (d as object[] ?? new object[0]).OfType<int>().Where(x => x >= 0 && x < 7).Distinct().OrderBy(x => x).ToArray(); var slots = (t as object[] ?? new object[0]).OfType<string>().Select(x => x.Trim()).Distinct().OrderBy(x => x).ToArray();
            if (days.Length == 0) throw new Fail(400, "Tick at least one day", "hours"); if (slots.Length == 0 || slots.Length > 40 || slots.Any(x => !Regex.IsMatch(x, "^([01][0-9]|2[0-3]):[0-5][0-9]$"))) throw new Fail(400, "Write times like 11:00, 12:30, 14:00", "slots"); return O("days", days, "slots", slots);
        }
        public object SaveShop(Row me, Dictionary<string, object> b)
        {
            return Db.All(() => { var s = Map("shop"); s["name"] = Text(b, "name", 2, 40, "Enter the shop's name"); s["phone"] = Text(b, "phone", 5, 30, "Enter the shop's phone number"); s["email"] = Email(b); s["address"] = Text(b, "address", 5, 200, "Enter the address"); s["hours"] = Text(b, "hours", 3, 120, "Enter the opening hours"); if (b.ContainsKey("days")) s["open"] = OpenTimes(b); Db.Q("UPDATE settings SET v=? WHERE k='shop'", Js().Serialize(s)); Note(me.S("name"), "Changed the shop's details"); return O("ok", true); });
        }
        public object ResetCode(Row me, long id)
        {
            var c = Db.One("SELECT id,name FROM customers WHERE id=?", id); if (c == null) throw new Fail(404, "That customer was not found"); var code = Code("", 10);
            Db.Q("UPDATE customers SET reset=?,resetuntil=? WHERE id=?", Sha(code), Unix() + 86400, id); Note(me.S("name"), "Made a password code for " + c.S("name")); return O("code", code);
        }
        // Each photo comes as three sizes: whole, small and close up. Only real WebP pictures are kept.
        public object SavePhoto(string name, string end, byte[] body)
        {
            if (end != "" && end != "-s" && end != "-close") throw new Fail(400, "Unknown picture size");
            if (body.Length < 32 || Encoding.ASCII.GetString(body, 0, 4) != "RIFF" || Encoding.ASCII.GetString(body, 8, 4) != "WEBP") throw new Fail(400, "That file is not a picture we can use");
            if (string.IsNullOrEmpty(name)) name = "m-" + Hex(Rand(8)); if (!Regex.IsMatch(name, "^m-[0-9a-f]{16}$")) throw new Fail(400, "Unknown picture name");
            File.WriteAllBytes(Path.Combine(data, "photos", name + end + ".webp"), body); return O("photo", name);
        }
    }
}
