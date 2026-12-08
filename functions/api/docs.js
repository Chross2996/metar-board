// GET /api/docs            -> list of LoA/LoP documents (from VATGER-Nav/loa docs.toml)
// GET /api/docs?f=NAME.pdf -> that PDF, fetched from the same repo. Both cached for 1 hour per data center,
// so the board always follows the repository without storing the files itself.
const BASE = "https://raw.githubusercontent.com/VATGER-Nav/loa/main/data/_docs/";
const TTL = 3600;

function parseToml(t) {
  const out = []; let cur = null;
  for (const line of t.split(/\r?\n/)) {
    const l = line.trim();
    if (l === "[[docs]]") { cur = {}; out.push(cur); continue; }
    const m = cur && l.match(/^(\w+)\s*=\s*(.+)$/);
    if (m) { const v = m[2].trim(); cur[m[1]] = /^".*"$/.test(v) ? v.slice(1, -1) : /^\d+$/.test(v) ? Number(v) : v; }
  }
  return out;
}

export async function onRequestGet({ request }) {
  const u = new URL(request.url), f = u.searchParams.get("f");
  const cache = caches.default, key = new Request(u.toString());
  const hit = await cache.match(key);
  if (hit) return hit;
  try {
    let res;
    if (f) {
      if (!/^[A-Za-z0-9_.-]{1,80}\.pdf$/.test(f)) return new Response("bad name", { status: 400 });
      const r = await fetch(BASE + encodeURIComponent(f));
      if (!r.ok) return new Response("not found", { status: 404 });
      res = new Response(r.body, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${f}"`, "Cache-Control": `public, max-age=${TTL}` } });
    } else {
      const r = await fetch(BASE + "docs.toml");
      if (!r.ok) throw new Error("HTTP " + r.status);
      const list = parseToml(await r.text()).filter((d) => d.filename && /\.pdf$/.test(d.filename))
        .map((d) => ({ f: d.filename, n: d.name || d.filename, a: d.airac || null, e: d.effective_date || null }));
      res = new Response(JSON.stringify(list), { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${TTL}` } });
    }
    await cache.put(key, res.clone());
    return res;
  } catch { return new Response("source unavailable", { status: 502 }); }
}
