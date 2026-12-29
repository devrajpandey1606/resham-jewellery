// Live metal prices. Only the price is asked for; nothing about the shop or its customers is sent.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;

namespace Resham
{
    public static class Market
    {
        public static string Main = "https://api.gold-api.com", Backup = "https://xaus.com"; // both free, with no key, and open to commercial use
        const double Ounce = 31.1034768;

        static Dictionary<string, object> Ask(string url)
        {
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12; var q = (HttpWebRequest)WebRequest.Create(url);
            q.Timeout = q.ReadWriteTimeout = 12000; q.AllowAutoRedirect = false; q.UserAgent = "jewellery-shop"; q.Accept = "application/json"; q.AutomaticDecompression = DecompressionMethods.GZip;
            using (var a = (HttpWebResponse)q.GetResponse()) using (var s = a.GetResponseStream())
            {
                if (a.StatusCode != HttpStatusCode.OK) throw new Exception("answered " + (int)a.StatusCode); var m = new MemoryStream(); var b = new byte[8192]; int n; while ((n = s.Read(b, 0, b.Length)) > 0) { m.Write(b, 0, n); if (m.Length > 200000) throw new Exception("answered too much"); }
                return (Dictionary<string, object>)Shop.Js().DeserializeObject(Encoding.UTF8.GetString(m.ToArray()));
            }
        }
        static double Good(object price, object at, double low, double high)
        {
            double p = Convert.ToDouble(price, CultureInfo.InvariantCulture); if (double.IsNaN(p) || p < low || p > high) throw new Exception("gave a price that cannot be right");
            DateTime t; if (!DateTime.TryParse(at as string, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out t) || t < DateTime.UtcNow.AddDays(-5) || t > DateTime.UtcNow.AddHours(2)) throw new Exception("gave an old price"); return p; // markets close at weekends
        }
        static double FromMain(string symbol, double low, double high) { var d = Ask(Main + "/price/" + symbol + "/INR"); if ((d["currency"] as string) != "INR" || (d["symbol"] as string) != symbol) throw new Exception("gave the wrong currency or metal"); return Good(Convert.ToDouble(d["price"], CultureInfo.InvariantCulture) / Ounce, d["updatedAt"], low, high); }

        // Rupees for one pure gram on the world market
        public static double Gold(out string from)
        {
            try { from = "gold-api.com"; return FromMain("XAU", 3000, 100000); }
            catch { from = "xaus.com"; var d = Ask(Backup + "/api/v1/spot?currency=INR&unit=gram"); var x = (Dictionary<string, object>)d["xau"]; if ((x["currency"] as string) != "INR" || (x["unit"] as string) != "gram") throw new Exception("gave the wrong currency or unit"); return Good(x["price"], d["price_as_of"], 3000, 100000); }
        }
        public static double Platinum() { return FromMain("XPT", 1000, 60000); }
    }
}
