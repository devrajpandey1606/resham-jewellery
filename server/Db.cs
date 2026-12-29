// The database: SQLite, the copy that is part of Windows. One connection, one user of it at a time.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace Resham
{
    public class Row : Dictionary<string, object>
    {
        public string S(string k) { object v; return TryGetValue(k, out v) && v != null ? Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture) : null; }
        public long N(string k) { object v; return TryGetValue(k, out v) && v != null ? Convert.ToInt64(v) : 0; }
        public double D(string k) { object v; return TryGetValue(k, out v) && v != null ? Convert.ToDouble(v) : 0; }
    }

    public class Db : IDisposable
    {
        const string L = "winsqlite3.dll";
        [DllImport(L)] static extern int sqlite3_open_v2(byte[] file, out IntPtr db, int flags, IntPtr vfs);
        [DllImport(L)] static extern int sqlite3_close_v2(IntPtr db);
        [DllImport(L)] static extern int sqlite3_busy_timeout(IntPtr db, int ms);
        [DllImport(L)] static extern int sqlite3_prepare_v2(IntPtr db, byte[] sql, int n, out IntPtr st, out IntPtr tail);
        [DllImport(L)] static extern int sqlite3_step(IntPtr st);
        [DllImport(L)] static extern int sqlite3_finalize(IntPtr st);
        [DllImport(L)] static extern int sqlite3_bind_text(IntPtr st, int i, byte[] v, int n, IntPtr free);
        [DllImport(L)] static extern int sqlite3_bind_int64(IntPtr st, int i, long v);
        [DllImport(L)] static extern int sqlite3_bind_double(IntPtr st, int i, double v);
        [DllImport(L)] static extern int sqlite3_bind_null(IntPtr st, int i);
        [DllImport(L)] static extern int sqlite3_column_count(IntPtr st);
        [DllImport(L)] static extern IntPtr sqlite3_column_name(IntPtr st, int i);
        [DllImport(L)] static extern int sqlite3_column_type(IntPtr st, int i);
        [DllImport(L)] static extern long sqlite3_column_int64(IntPtr st, int i);
        [DllImport(L)] static extern double sqlite3_column_double(IntPtr st, int i);
        [DllImport(L)] static extern IntPtr sqlite3_column_text(IntPtr st, int i);
        [DllImport(L)] static extern int sqlite3_column_bytes(IntPtr st, int i);
        [DllImport(L)] static extern IntPtr sqlite3_errmsg(IntPtr db);
        [DllImport(L)] static extern int sqlite3_changes(IntPtr db);

        public class DbError : Exception { public int Code; public DbError(int c, string m) : base(m) { Code = c; } public bool Duplicate { get { return Code == 19; } } }

        IntPtr db;
        readonly object gate = new object();
        int depth;

        public Db(string file)
        {
            if (sqlite3_open_v2(U(file), out db, 2 | 4 | 0x10000, IntPtr.Zero) != 0) throw new Exception("The database could not be opened: " + Msg());
            sqlite3_busy_timeout(db, 5000);
            Q("PRAGMA journal_mode=WAL"); Q("PRAGMA foreign_keys=ON"); Q("PRAGMA synchronous=FULL");
        }

        static byte[] U(string s) { return Encoding.UTF8.GetBytes(s + "\0"); }
        static string Text(IntPtr p, int n) { if (p == IntPtr.Zero) return ""; var b = new byte[n]; Marshal.Copy(p, b, 0, n); return Encoding.UTF8.GetString(b); }
        static string Text(IntPtr p) { int n = 0; while (p != IntPtr.Zero && Marshal.ReadByte(p, n) != 0) n++; return Text(p, n); }
        string Msg() { return Text(sqlite3_errmsg(db)); }

        // Every value goes in through a ? and never as part of the SQL itself
        public List<Row> Q(string sql, params object[] args)
        {
            lock (gate)
            {
                IntPtr st, tail; int rc = sqlite3_prepare_v2(db, U(sql), -1, out st, out tail);
                if (rc != 0) throw new DbError(rc & 255, Msg());
                try
                {
                    for (int i = 0; i < args.Length; i++)
                    {
                        object v = args[i]; int n = i + 1;
                        if (v == null) sqlite3_bind_null(st, n);
                        else if (v is string) { var b = Encoding.UTF8.GetBytes((string)v); sqlite3_bind_text(st, n, b.Length == 0 ? new byte[1] : b, b.Length, new IntPtr(-1)); }
                        else if (v is bool) sqlite3_bind_int64(st, n, (bool)v ? 1 : 0);
                        else if (v is double || v is decimal || v is float) sqlite3_bind_double(st, n, Convert.ToDouble(v));
                        else sqlite3_bind_int64(st, n, Convert.ToInt64(v));
                    }
                    var rows = new List<Row>();
                    while ((rc = sqlite3_step(st)) == 100)
                    {
                        var r = new Row(); int c = sqlite3_column_count(st);
                        for (int i = 0; i < c; i++)
                        {
                            object v = null;
                            switch (sqlite3_column_type(st, i)) { case 1: v = sqlite3_column_int64(st, i); break; case 2: v = sqlite3_column_double(st, i); break; case 5: break; default: var p = sqlite3_column_text(st, i); v = Text(p, sqlite3_column_bytes(st, i)); break; }
                            r[Text(sqlite3_column_name(st, i))] = v;
                        }
                        rows.Add(r);
                    }
                    if (rc != 101) throw new DbError(rc & 255, Msg());
                    return rows;
                }
                finally { sqlite3_finalize(st); }
            }
        }
        public Row One(string sql, params object[] args) { var r = Q(sql, args); return r.Count > 0 ? r[0] : null; }
        public int Do(string sql, params object[] args) { lock (gate) { Q(sql, args); return sqlite3_changes(db); } }

        // All of it happens, or none of it
        public T All<T>(Func<T> work)
        {
            lock (gate)
            {
                if (depth > 0) return work();
                Q("BEGIN IMMEDIATE"); depth++;
                try { T r = work(); Q("COMMIT"); return r; }
                catch { try { Q("ROLLBACK"); } catch { } throw; }
                finally { depth--; }
            }
        }
        public void Dispose() { lock (gate) { if (db != IntPtr.Zero) { sqlite3_close_v2(db); db = IntPtr.Zero; } } }
    }
}
