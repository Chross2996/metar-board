// Cloudflare Pages Function: GET/PUT /api/config
// Shared settings for everyone who can log in: the areas (airports, Tactical Arrangements) and the Notes per area.
// Stored in a Cloudflare D1 database bound to the project as "DB". Without that binding this answers 503
// and the board simply keeps every user's settings in their own browser, as before.
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const MAX_CFG = 150000, MAX_NOTE = 20000, TTL = 15;
let ready = false;

// Notes are daily: they are deleted at 02:00 UTC. Returns the most recent 02:00 UTC as ms.
function lastReset() {
  const d = new Date(), b = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 2);
  return b <= Date.now() ? b : b - 864e5;
}

async function init(db) {
  if (ready) return;
  await db.exec("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1)");
  try { await db.exec("ALTER TABLE kv ADD COLUMN ts INTEGER"); } catch {}   // when a note was last written (ms); exists already after the first run
  await db.prepare("UPDATE kv SET ts = ? WHERE ts IS NULL").bind(Date.now()).run();
  ready = true;
}

export async function onRequestGet({ request, env }) {
  const db = env.DB;
  if (!db) return J({ ok: false, error: "not configured" }, 503);
  const cache = caches.default;
  const key = new Request(new URL("/api/_config", request.url).toString());
  const hit = await cache.match(key);
  if (hit) return hit;
  try {
    await init(db);
    await db.prepare("DELETE FROM kv WHERE k LIKE 'note:%' AND ts < ?").bind(lastReset()).run();
    const rows = (await db.prepare("SELECT k, v, rev FROM kv").all()).results || [];
    let cfg = null; const notes = {};
    for (const r of rows) {
      if (r.k === "cfg") { try { const o = JSON.parse(r.v); cfg = Array.isArray(o) ? { rev: r.rev, areas: o, firs: null } : { rev: r.rev, areas: o.areas, firs: o.firs || null }; } catch {} }
      else if (r.k.startsWith("note:")) notes[r.k.slice(5)] = r.v;
    }
    const res = new Response(JSON.stringify({ ok: true, cfg, notes }), { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${TTL}` } });
    await cache.put(key, res.clone());
    return res;
  } catch (e) {
    return J({ ok: false, error: "storage error" }, 500);
  }
}

export async function onRequestPut({ request, env }) {
  const db = env.DB;
  if (!db) return J({ ok: false, error: "not configured" }, 503);
  let body;
  try { const t = await request.text(); if (t.length > MAX_CFG + 1000) return J({ ok: false, error: "too large" }, 413); body = JSON.parse(t); }
  catch { return J({ ok: false, error: "bad json" }, 400); }

  try {
    await init(db);
    const cache = caches.default;
    const key = new Request(new URL("/api/_config", request.url).toString());

    if (body.type === "cfg") {
      const areas = body.areas;
      if (!Array.isArray(areas) || !areas.length || areas.length > 40 || !areas.every((a) => a && typeof a === "object" && ID.test(String(a.id || "")))) return J({ ok: false, error: "bad areas" }, 400);
      const firs = Array.isArray(body.firs) ? body.firs.slice(0, 20).filter((f) => f && ID.test(String(f.id || ""))).map((f) => ({ id: String(f.id), name: String(f.name || "").slice(0, 12), rules: (Array.isArray(f.rules) ? f.rules : []).slice(0, 30).map((r) => ({ p: String(r && r.p || "").toUpperCase().replace(/[^A-Z0-9_]/g, "").slice(0, 12), e: (Array.isArray(r && r.e) ? r.e : []).slice(0, 8).map((x) => String(x).toUpperCase().replace(/[^A-Z0-9_]/g, "").slice(0, 8)).filter(Boolean) })).filter((r) => r.p) })) : [];
      const v = JSON.stringify({ areas, firs });
      if (v.length > MAX_CFG) return J({ ok: false, error: "too large" }, 413);
      const rev = Number(body.rev) || 0;
      let changed;
      if (rev === 0) changed = (await db.prepare("INSERT OR IGNORE INTO kv (k, v, rev) VALUES ('cfg', ?, 1)").bind(v).run()).meta.changes;
      else changed = (await db.prepare("UPDATE kv SET v = ?, rev = rev + 1 WHERE k = 'cfg' AND rev = ?").bind(v, rev).run()).meta.changes;
      await cache.delete(key);
      if (!changed) return J({ ok: false, error: "changed by someone else" }, 409);
      return J({ ok: true, rev: rev + 1 });
    }

    if (body.type === "note") {
      const id = String(body.id || ""), text = String(body.text ?? "");
      if (!ID.test(id) || text.length > MAX_NOTE) return J({ ok: false, error: "bad note" }, 400);
      const row = await db.prepare("SELECT v FROM kv WHERE k = 'cfg'").first();
      let ids = []; try { const o = JSON.parse(row?.v || "[]"); ids = (Array.isArray(o) ? o : o.areas || []).map((a) => a.id); } catch {}
      if (!ids.includes(id)) return J({ ok: false, error: "unknown area" }, 400);   // notes only for existing areas
      await db.prepare("INSERT INTO kv (k, v, rev, ts) VALUES (?, ?, 1, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, rev = rev + 1, ts = excluded.ts").bind("note:" + id, text, Date.now()).run();
      await cache.delete(key);
      return J({ ok: true });
    }
    return J({ ok: false, error: "bad type" }, 400);
  } catch (e) {
    return J({ ok: false, error: "storage error" }, 500);
  }
}
