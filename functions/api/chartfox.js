// ChartFox proxy (server-side token, never sent to the browser).
//   GET /api/chartfox?icao=EDDH        -> grouped chart list (cached 10 min)
//   GET /api/chartfox?chart=<uuid>     -> the chart file (PDF/image), streamed, not cached
//   GET /api/chartfox?chart=<uuid>&meta=1 -> {name, source, copyright}
// Needs env CHARTFOX_TOKEN (personal access token of the ChartFox organisation).
const API = "https://api.chartfox.org";
const TTL = 600;
const json = (o, status = 200, extra = {}) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", ...extra } });

async function cf(path, token) {
  return fetch(API + path, { headers: { Authorization: "Bearer " + token, Accept: "application/json" } });
}

export async function onRequestGet({ request, env }) {
  const token = env.CHARTFOX_TOKEN;
  if (!token) return json({ error: "no token" }, 503);
  const u = new URL(request.url);
  const icao = (u.searchParams.get("icao") || "").toUpperCase();
  const chart = u.searchParams.get("chart") || "";

  try {
    if (icao) {
      if (!/^[A-Z0-9]{3,4}$/.test(icao)) return json({ error: "bad icao" }, 400);
      const cache = caches.default, key = new Request(u.origin + "/api/_chartfox/" + icao);
      const hit = await cache.match(key);
      if (hit) return hit;
      const r = await cf(`/v2/airports/${icao}/charts/grouped`, token);
      if (r.status === 404) return json({ data: {} }, 200, { "Cache-Control": "public, max-age=" + TTL });
      if (!r.ok) return json({ error: "upstream " + r.status }, 502);
      const src = (await r.json()).data || {};
      const data = {};
      for (const [t, list] of Object.entries(src))
        data[t] = list.map((c) => ({ id: c.id, name: c.name, code: c.code, type: c.type, rwy: ((c.meta || []).find((m) => m.type === 0) || {}).value || [] }));
      const res = json({ data }, 200, { "Cache-Control": "public, max-age=" + TTL });
      await cache.put(key, res.clone());
      return res;
    }

    if (chart) {
      if (!/^[0-9a-fA-F-]{36}$/.test(chart)) return json({ error: "bad chart" }, 400);
      const r = await cf("/v2/charts/" + chart, token);
      if (!r.ok) return json({ error: "upstream " + r.status }, r.status === 404 ? 404 : 502);
      const c = await r.json();
      if (u.searchParams.get("meta"))
        return json({ name: c.name, source: c.source?.display_name || null, copyright: c.source?.copyright_statement_short || null }, 200, { "Cache-Control": "public, max-age=" + TTL });
      const files = Array.isArray(c.files) ? c.files : [];
      const f = files.find((x) => x.type === 0) || files.find((x) => x.type === 1);
      const target = f?.url || c.url;
      if (!target) return json({ error: "no file" }, 404);
      const host = new URL(target).hostname;
      const first = await fetch(target);
      const fr = first.status === 401 || first.status === 403
        ? (/(^|\.)chartfox\.org$/.test(host) ? await fetch(target, { headers: { Authorization: "Bearer " + token } }) : first)
        : first;
      if (!fr.ok) return json({ error: "file " + fr.status }, 502);
      return new Response(fr.body, { headers: { "Content-Type": fr.headers.get("Content-Type") || "application/pdf", "Content-Disposition": "inline", "Cache-Control": "private, no-store" } });
    }
    return json({ error: "icao or chart required" }, 400);
  } catch { return json({ error: "unavailable" }, 502); }
}
