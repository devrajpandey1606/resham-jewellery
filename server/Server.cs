// The web server: hands out the site, checks who is asking, and passes requests to the shop.
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace Resham
{
    public class Server
    {
        readonly HttpListener web = new HttpListener(); readonly string site, photos; readonly Shop shop; readonly bool market; Timer timer; DateTime tidied = DateTime.UtcNow;
        readonly Dictionary<string, Queue<DateTime>> seen = new Dictionary<string, Queue<DateTime>>();
        static readonly Dictionary<string, string> Types = new Dictionary<string, string> { { ".html", "text/html; charset=utf-8" }, { ".css", "text/css; charset=utf-8" }, { ".js", "text/javascript; charset=utf-8" }, { ".webp", "image/webp" }, { ".jpg", "image/jpeg" }, { ".png", "image/png" }, { ".svg", "image/svg+xml" }, { ".woff2", "font/woff2" } };

        public Server(int port, string siteDir, string dataDir, string seed, bool followMarket)
        {
            market = followMarket;
            site = Path.GetFullPath(siteDir).TrimEnd('\\') + "\\"; photos = Path.GetFullPath(Path.Combine(dataDir, "photos")) + "\\"; shop = new Shop(dataDir, seed);
            web.Prefixes.Add("http://localhost:" + port + "/"); web.IgnoreWriteExceptions = true;
        }
        public void Start() { if (market) timer = new Timer(x => { try { shop.FollowMarket(null, false); } catch (Exception e) { Console.WriteLine(DateTime.Now.ToString("s") + " market " + e.Message); } }, null, 500, 3600000); web.Start(); for (int i = 0; i < 4; i++) web.BeginGetContext(Next, null); }
        public void Stop() { if (timer != null) timer.Dispose(); try { web.Close(); } catch { } Thread.Sleep(200); shop.Dispose(); }
        void Next(IAsyncResult r)
        {
            HttpListenerContext c = null; try { c = web.EndGetContext(r); } catch { }
            try { if (web.IsListening) web.BeginGetContext(Next, null); } catch { }
            if (c != null) Handle(c);
        }

        void Handle(HttpListenerContext c)
        {
            var q = c.Request; var a = c.Response;
            try
            {
                a.Headers["X-Content-Type-Options"] = "nosniff"; a.Headers["X-Frame-Options"] = "SAMEORIGIN"; a.Headers["Referrer-Policy"] = "same-origin"; a.Headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
                a.Headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";
                var path = Uri.UnescapeDataString(q.Url.AbsolutePath);
                if (path.StartsWith("/api/")) { a.Headers["Cache-Control"] = "no-store"; Json(c, 200, Api(c, q.HttpMethod, path.Substring(5))); } else Page(c, path);
            }
            catch (Fail f) { Json(c, f.Status, Shop.O("error", f.Message, "field", f.Field)); }
            catch (Exception e) { Console.WriteLine(DateTime.Now.ToString("s") + " " + q.HttpMethod + " " + q.Url.AbsolutePath + " " + e); Json(c, 500, Shop.O("error", "Something went wrong on our side. Please try again")); }
            finally { try { a.Close(); } catch { } }
        }
        static void Json(HttpListenerContext c, int status, object o)
        {
            try { var b = Encoding.UTF8.GetBytes(Shop.Js().Serialize(o)); c.Response.StatusCode = status; c.Response.ContentType = "application/json; charset=utf-8"; Send(c, b, true); } catch { }
        }
        static void Send(HttpListenerContext c, byte[] b, bool squeeze)
        {
            if (squeeze && b.Length > 900 && (c.Request.Headers["Accept-Encoding"] ?? "").Contains("gzip")) { var m = new MemoryStream(); using (var z = new GZipStream(m, CompressionLevel.Fastest, true)) z.Write(b, 0, b.Length); b = m.ToArray(); c.Response.Headers["Content-Encoding"] = "gzip"; c.Response.Headers["Vary"] = "Accept-Encoding"; }
            c.Response.ContentLength64 = b.Length; if (c.Request.HttpMethod != "HEAD") c.Response.OutputStream.Write(b, 0, b.Length);
        }

        void Page(HttpListenerContext c, string path)
        {
            if (c.Request.HttpMethod != "GET" && c.Request.HttpMethod != "HEAD") throw new Fail(405, "Not allowed");
            string root = site, name = path; if (path.StartsWith("/media/")) { root = photos; name = path.Substring(6); }
            if (name.EndsWith("/")) name += "index.html"; string type = null, file = null;
            if (name.IndexOfAny(new[] { ':', '\0', '*', '?' }) < 0 && Types.TryGetValue(Path.GetExtension(name).ToLowerInvariant(), out type)) file = Path.GetFullPath(root + name.TrimStart('/', '\\'));
            if (file == null || !file.StartsWith(root, StringComparison.OrdinalIgnoreCase) || !File.Exists(file)) { c.Response.StatusCode = 404; c.Response.ContentType = "text/html; charset=utf-8"; Send(c, Encoding.UTF8.GetBytes("<!DOCTYPE html><html lang=en><title>Not found</title><body style='font:18px Georgia,serif;background:#ffefcf;color:#3a0718;padding:3rem'><h1>This page is not here</h1><p><a style='color:inherit' href='/'>Go to the shop</a>"), false); return; }
            var tag = "\"" + File.GetLastWriteTimeUtc(file).Ticks.ToString("x") + "\""; c.Response.Headers["ETag"] = tag; bool pic = type.StartsWith("image/");
            c.Response.Headers["Cache-Control"] = pic ? "public, max-age=3600" : "no-cache"; if (c.Request.Headers["If-None-Match"] == tag) { c.Response.StatusCode = 304; return; }
            c.Response.ContentType = type; Send(c, File.ReadAllBytes(file), !pic);
        }

        // ---------- guards ----------
        void Limit(HttpListenerContext c, string what, int times, int minutes)
        {
            var k = what + "|" + c.Request.RemoteEndPoint.Address; var now = DateTime.UtcNow;
            lock (seen)
            {
                if (seen.Count > 5000) foreach (var old in seen.Where(x => x.Value.Count == 0 || x.Value.Last() < now.AddHours(-2)).Select(x => x.Key).ToList()) seen.Remove(old);
                Queue<DateTime> t; if (!seen.TryGetValue(k, out t)) seen[k] = t = new Queue<DateTime>(); while (t.Count > 0 && t.Peek() < now.AddMinutes(-minutes)) t.Dequeue();
                if (t.Count >= times) throw new Fail(429, "Too many tries. Wait a few minutes and try again"); t.Enqueue(now);
            }
        }
        static void OwnPage(HttpListenerRequest q) // changes are accepted only from this site's own pages
        {
            var o = q.Headers["Origin"]; if (q.Headers["X-Resham"] != "1" || (o != null && o != q.Url.GetLeftPart(UriPartial.Authority))) throw new Fail(403, "This request did not come from the shop");
        }
        static byte[] Body(HttpListenerRequest q, int max)
        {
            if (q.ContentLength64 > max) throw new Fail(413, "That is too large"); var m = new MemoryStream(); var b = new byte[16384]; int n; while ((n = q.InputStream.Read(b, 0, b.Length)) > 0) { m.Write(b, 0, n); if (m.Length > max) throw new Fail(413, "That is too large"); } return m.ToArray();
        }
        static Dictionary<string, object> Read(HttpListenerRequest q)
        {
            if (!(q.ContentType ?? "").StartsWith("application/json")) throw new Fail(415, "Send this as JSON");
            Dictionary<string, object> d = null; var raw = Body(q, 65536); try { d = Shop.Js().DeserializeObject(new UTF8Encoding(false, true).GetString(raw)) as Dictionary<string, object>; } catch (Fail) { throw; } catch { } if (d == null) throw new Fail(400, "That could not be read"); return d;
        }
        static string Cookie(HttpListenerRequest q, string n) { var k = q.Cookies[n]; return k == null ? null : k.Value; }
        static void Set(HttpListenerContext c, string n, string v, int hours) { c.Response.AppendHeader("Set-Cookie", n + "=" + v + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + hours * 3600 + (c.Request.IsSecureConnection ? "; Secure" : "")); }

        object Api(HttpListenerContext c, string method, string path)
        {
            var q = c.Request; bool get = method == "GET"; if (!get) OwnPage(q); if (tidied < DateTime.UtcNow.AddHours(-6)) { tidied = DateTime.UtcNow; shop.Tidy(); }
            var ok = Shop.O("ok", true); string sid = Cookie(q, "customer"), tid = Cookie(q, "staff"); Match m;
            if (path.StartsWith("staff/")) return Staff(c, method, path.Substring(6), tid);
            var me = shop.Who("customer", sid);
            switch (method + " " + path)
            {
                case "GET shop": return shop.Public();
                case "GET me": return shop.Me(me);
                case "GET visits": return shop.Taken(q.QueryString["date"]);
                case "POST signup": Limit(c, "signup", 10, 60); Set(c, "customer", shop.SignUp(Read(q)), Shop.CustomerHours); return ok;
                case "POST signin": { var b = Read(q); object e; b.TryGetValue("email", out e); Limit(c, "signin", 30, 15); Limit(c, "signin:" + (e as string ?? "").ToLowerInvariant(), 8, 15); Set(c, "customer", shop.SignIn(b), Shop.CustomerHours); shop.Close(sid); return ok; }
                case "POST reset": Limit(c, "reset", 8, 15); Set(c, "customer", shop.Reset(Read(q)), Shop.CustomerHours); return ok;
                case "POST signout": shop.Close(sid); Set(c, "customer", "", 0); return ok;
                case "POST orders": Limit(c, "orders", 30, 60); return shop.Order(me, Read(q));
                case "POST visits": Limit(c, "visits", 20, 60); return shop.Visit(me, Read(q));
                case "POST letters": Limit(c, "letters", 20, 60); return shop.Letter(Read(q));
                case "PUT saved": if (me == null) throw new Fail(401, "Sign in first"); return shop.Keep(me, Read(q));
                case "DELETE me": if (me == null) throw new Fail(401, "Sign in first"); Limit(c, "forget", 8, 15); shop.Forget(me, Read(q)); Set(c, "customer", "", 0); return ok;
            }
            throw new Fail(404, "Not found");
        }
        object Staff(HttpListenerContext c, string method, string path, string tid)
        {
            var q = c.Request; var ok = Shop.O("ok", true); Match m;
            // the first password can only be chosen on the computer the shop runs on
            if (method == "GET" && path == "ready") return Shop.O("setup", !shop.HasStaff && IPAddress.IsLoopback(q.RemoteEndPoint.Address), "signedin", shop.Who("staff", tid) != null);
            if (method == "POST" && path == "setup") { if (!IPAddress.IsLoopback(q.RemoteEndPoint.Address)) throw new Fail(403, "Do this on the shop's own computer"); Limit(c, "setup", 10, 15); Set(c, "staff", shop.FirstStaff(Read(q)), Shop.StaffHours); return ok; }
            if (method == "POST" && path == "signin") { Limit(c, "staffin", 10, 15); Set(c, "staff", shop.StaffIn(Read(q)), Shop.StaffHours); shop.Close(tid); return ok; }
            var me = shop.Who("staff", tid); if (me == null) throw new Fail(401, "Sign in first");
            if (me.N("fresh") == 1 && path != "all" && path != "password" && path != "signout") throw new Fail(403, "Choose your own password first");
            switch (method + " " + path)
            {
                case "POST signout": shop.Close(tid); Set(c, "staff", "", 0); return ok;
                case "GET all": return shop.Everything(me);
                case "PUT password": Limit(c, "staffpass", 8, 15); Set(c, "staff", shop.StaffPassword(me, Read(q)), Shop.StaffHours); return ok;
                case "POST people": Shop.Need(me, "owner"); return shop.AddStaff(me, Read(q));
                case "PUT prices": Shop.Need(me, "prices"); return shop.SavePrices(me, Read(q));
                case "POST market": { Shop.Need(me, "prices"); Limit(c, "market", 20, 15); object yes; Read(q).TryGetValue("approve", out yes); return shop.FollowMarket(me, yes is bool && (bool)yes); }
                case "PUT payments": Shop.Need(me, "payments"); return shop.SaveSlot(me, Read(q));
                case "PUT shop": Shop.Need(me, "shop"); return shop.SaveShop(me, Read(q));
                case "POST pieces": Shop.Need(me, "pieces"); return shop.SavePiece(me, null, Read(q));
                case "POST photo": Shop.Need(me, "pieces"); return shop.SavePhoto(q.QueryString["name"], q.QueryString["end"] ?? "", Body(q, 4000000));
            }
            if (method == "POST" && (m = Regex.Match(path, "^orders/(R-[A-Z0-9]{4,10})/paid$")).Success) { Shop.Need(me, "payments"); return shop.MarkPaid(me, m.Groups[1].Value, Read(q)); }
            if (method == "PATCH" && (m = Regex.Match(path, "^(orders|visits)/([RV]-[A-Z0-9]{4,10})$")).Success) { Shop.Need(me, m.Groups[1].Value); return shop.Step(me, m.Groups[1].Value, m.Groups[2].Value, Read(q)); }
            if (method == "PUT" && (m = Regex.Match(path, "^people/([0-9]{1,9})$")).Success) { Shop.Need(me, "owner"); return shop.ChangeStaff(me, long.Parse(m.Groups[1].Value), Read(q)); }
            if (method == "PUT" && (m = Regex.Match(path, "^pieces/([a-z0-9]{1,24})$")).Success) { Shop.Need(me, "pieces"); return shop.SavePiece(me, m.Groups[1].Value, Read(q)); }
            if (method == "POST" && (m = Regex.Match(path, "^customers/([0-9]{1,9})/code$")).Success) { Shop.Need(me, "customers"); return shop.ResetCode(me, long.Parse(m.Groups[1].Value)); }
            throw new Fail(404, "Not found");
        }
    }
}
