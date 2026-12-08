// Cloudflare Pages Function: GET /api/notam?loc=EDDH,EDHL
// Same NOTAM source as ATCISS (notams.blip-radar.org). Returns only the critical ones
// (keyword rules: RWY closed, ILS/LOC/GP U/S, RNP/RNAV/GPS/IAP not available, VOR/DME OTS), cached 10 min per airport set.
const SRC = "https://notams.blip-radar.org/api/query?loc=";
const TTL = 600;
const J = (o, s = 200, extra = {}) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", ...extra } });

// Keyword rules: a subject word followed (same sentence, within 60 chars) by a condition word.
const GAP = "(?:(?!\\.\\s).){0,60}?";
const RULES = [
  ["RWY", "\\b(?:RWY|RUNWAY)\\b", "\\b(?:CLSD|CLOSED)\\b"],
  ["ILS", "\\b(?:ILS|LOC|LOCALIZER|GP|GS|GLIDE ?SLOPE|GLIDE ?PATH)\\b", "(?:U\\/S|\\bUNSVC\\b|\\bUNSERVICEABLE\\b|\\bOTS\\b|OUT OF SERVICE)"],
  ["RNAV", "\\b(?:RNP|RNAV|GPS|IAP)\\b", "(?:\\bNA\\b|NOT AVBL|\\bUNAVAILABLE\\b|\\bSUSPENDED\\b)"],
  ["VOR", "\\b(?:VOR|VORTAC|VOR\\/DME|DME)\\b", "(?:\\bOTS\\b|U\\/S|\\bUNSVC\\b|NOT MNT|\\bUNMONITORED\\b)"],
].map(([cat, subj, cond]) => [cat, new RegExp(subj + GAP + cond)]);

function category(n) {
  const t = String(n.text || "").toUpperCase().replace(/\s+/g, " ");
  for (const [cat, re] of RULES) if (re.test(t)) return cat;
  return null;
}

export async function onRequestGet({ request }) {
  const u = new URL(request.url);
  const ids = [...new Set((u.searchParams.get("loc") || "").toUpperCase().split(",").filter((s) => /^[A-Z0-9]{4}$/.test(s)))].sort().slice(0, 40);
  if (!ids.length) return J({ ok: false, error: "no airports" }, 400);
  const cache = caches.default;
  const key = new Request(new URL("/api/_notam_" + ids.join("-"), request.url).toString());
  const hit = await cache.match(key);
  if (hit) return hit;
  try {
    const r = await fetch(SRC + ids.join(","), { headers: { Accept: "application/json" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const src = await r.json();
    if (!Array.isArray(src)) throw new Error("bad feed");
    const now = Date.now(), out = [];
    for (const n of src) {
      if (n.canceled || n.type === "C" || n.supersededBy) continue;
      const end = n.effectiveEnd ? Date.parse(n.effectiveEnd) : null;
      if (end && end < now) continue;
      const cat = category(n); if (!cat) continue;
      for (const loc of n.locations || []) if (ids.includes(loc))
        out.push({ id: n.id, loc, cat, text: String(n.text || "").replace(/\s+/g, " ").trim().slice(0, 300), start: Date.parse(n.effectiveStart), end, schedule: n.schedule || null });
    }
    const res = J({ ok: true, at: now, notams: out }, 200, { "Cache-Control": `public, max-age=${TTL}` });
    await cache.put(key, res.clone());
    return res;
  } catch (e) {
    return J({ ok: false, error: "source unavailable" }, 502);
  }
}
