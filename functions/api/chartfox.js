// ChartFox data proxy — uses the visitor's OWN ChartFox connection (cookies set by /api/chartfox/login).
//   GET /api/chartfox?icao=EDDH           -> grouped chart list
//   GET /api/chartfox?chart=<uuid>        -> the chart file (streamed, never stored)
//   GET /api/chartfox?chart=<uuid>&meta=1 -> {name, source, copyright}
//   GET /api/chartfox?status=1            -> {connected:true|false}
// 401 {error:"chartfox"} = visitor has not connected (or revoked) -> the page shows a CONNECT button.
import { API, getToken } from "../_lib/chartfox.js";

const json = (o, status = 200, set = []) => {
  const r = new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", "Cache-Control": "private, max-age=" + (status === 200 ? 300 : 0) } });
  for (const s of set) r.headers.append("Set-Cookie", s);
  return r;
};
const noAuth = (set) => json({ error: "chartfox" }, 401, set);

export async function onRequestGet({ request, env }) {
  const u = new URL(request.url);
  const icao = (u.searchParams.get("icao") || "").toUpperCase();
  const chart = u.searchParams.get("chart") || "";
  let auth = await getToken(request, env);
  if (u.searchParams.get("status")) return json({ connected: !!auth }, 200, auth ? auth.set : []);
  if (!auth) return noAuth();
  const set = [...auth.set];

  const api = async (path) => {
    let r = await fetch(API + path, { headers: { Authorization: "Bearer " + auth.token, Accept: "application/json" } });
    if (r.status === 401) {                       // token revoked/expired early -> one refresh attempt
      const a2 = await getToken(request, env, true);
      if (!a2) return null;
      auth = a2; set.push(...a2.set);
      r = await fetch(API + path, { headers: { Authorization: "Bearer " + auth.token, Accept: "application/json" } });
    }
    return r;
  };

  try {
    if (icao) {
      if (!/^[A-Z0-9]{3,4}$/.test(icao)) return json({ error: "bad icao" }, 400);
      const r = await api(`/v2/airports/${icao}/charts/grouped`);
      if (!r) return noAuth();
      if (r.status === 401) return noAuth();
      if (r.status === 404) return json({ data: {} }, 200, set);
      if (!r.ok) return json({ error: "upstream " + r.status }, 502, set);
      const src = (await r.json()).data || {};
      const data = {};
      for (const [t, list] of Object.entries(src))
        data[t] = list.map((c) => ({ id: c.id, name: c.name, code: c.code, type: c.type, rwy: ((c.meta || []).find((m) => m.type === 0) || {}).value || [] }));
      return json({ data }, 200, set);
    }
    if (chart) {
      if (!/^[0-9a-fA-F-]{36}$/.test(chart)) return json({ error: "bad chart" }, 400);
      const r = await api("/v2/charts/" + chart);
      if (!r || r.status === 401) return noAuth();
      if (!r.ok) return json({ error: "upstream " + r.status }, r.status === 404 ? 404 : 502, set);
      const c = await r.json();
      if (u.searchParams.get("meta")) return json({ name: c.name, source: c.source?.display_name || null, copyright: c.source?.copyright_statement_short || null }, 200, set);
      const files = Array.isArray(c.files) ? c.files : [];
      const f = files.find((x) => x.type === 0) || files.find((x) => x.type === 1);
      const target = f?.url || c.url;
      if (!target) return json({ error: "no file" }, 404, set);
      let fr = await fetch(target);
      if ((fr.status === 401 || fr.status === 403) && /(^|\.)chartfox\.org$/.test(new URL(target).hostname))
        fr = await fetch(target, { headers: { Authorization: "Bearer " + auth.token } });
      if (!fr.ok) return json({ error: "file " + fr.status }, 502, set);
      const ct = fr.headers.get("Content-Type") || "";
      if (!/^(application\/pdf|image\/)/i.test(ct)) {            // never show an HTML page (e.g. the ChartFox website) inside the viewer
        const link = /^https:\/\/chartfox\.org\//.test(c.view_url || "") ? c.view_url : null;
        return new Response('<body style="font:14px sans-serif;padding:24px;color:#08233a">This chart has no file available through the ChartFox API.' + (link ? '<br><br><a target="_blank" rel="noopener" href="' + link + '">Open it on ChartFox</a>' : "") + "</body>", { headers: { "Content-Type": "text/html;charset=utf-8", "Cache-Control": "private, no-store" } });
      }
      const res = new Response(fr.body, { headers: { "Content-Type": ct, "Content-Disposition": "inline", "Cache-Control": "private, no-store" } });
      for (const s of set) res.headers.append("Set-Cookie", s);
      return res;
    }
    return json({ error: "icao or chart required" }, 400);
  } catch { return json({ error: "unavailable" }, 502, set); }
}
