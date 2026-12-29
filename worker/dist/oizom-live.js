// Built from worker/oizom-live.js. Paste this whole file into a Cloudflare Worker.

// docs/js/oizom.js
var SITE = "https://opendata.oizom.com";
var action = "61bf571377e7b1deebabef96f693f9f296cfda42";
async function findAction(id) {
  const html = await (await fetch(`${SITE}/device/AIROWL_${id}`)).text(), page = html.match(/static\/chunks\/app\/device\/[^"\\]*?\/page-[\w]+\.js/);
  const js = page && await (await fetch(`${SITE}/_next/${page[0]}`)).text(), m = js && js.match(/\("([0-9a-f]{40,42})"\)/);
  if (!m) throw new Error("Oizom changed its viewer: the readings call was not found.");
  return m[1];
}
var call = (ids, from, to) => fetch(`${SITE}/device/AIROWL_${ids[0]}`, {
  method: "POST",
  headers: { "next-action": action, accept: "text/x-component", "content-type": "text/plain;charset=UTF-8" },
  body: JSON.stringify([ids.map((i) => "AIROWL_" + i), new Date(from).toISOString(), new Date(to).toISOString(), "Raw"])
});
var parse = (txt) => {
  const l = txt.split("\n").find((x) => x.startsWith("1:["));
  return l ? JSON.parse(l.slice(2)) : null;
};
async function oizomRaw(ids, from, to = Date.now()) {
  let r = await call(ids, from, to), rows = r.ok ? parse(await r.text()) : null;
  if (!rows) {
    action = await findAction(ids[0]);
    r = await call(ids, from, to);
    rows = r.ok ? parse(await r.text()) : null;
  }
  if (!rows) throw new Error(`Oizom did not return readings (${r.status}).`);
  const m = /* @__PURE__ */ new Map();
  for (const x of rows) {
    if (x._field !== "temp" && x._field !== "hum") continue;
    const id = x.deviceId.replace("AIROWL_", ""), t = Date.parse(x._time), k = id + t;
    if (t < from || t > to) continue;
    if (!m.has(k)) m.set(k, [id, t, null, null]);
    m.get(k)[x._field === "temp" ? 2 : 3] = x._value;
  }
  return [...m.values()].sort((a, b) => a[1] - b[1]);
}

// worker/oizom-live.js
var UNITS = {
  3: "A003F4 700638 A003D4 A003AC 575494 575478 5754C0 575484 A003CC 57547C 70064C 700628 700648 700654 700634 57549C 5761A0 576174".split(" "),
  4: "6EA980 6EA98C 6EA964 6EA96C 6EA990 6EA99C 6EA9B8 6EA960 6EA920 6EA9A0 6EA97C 6EA9A8 6EA928 6EA994".split(" ")
};
var TEN = 6e5;
var MAX = 2 * 36e5;
var json = (o, status, age) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": `public, max-age=${age}` } });
var oizom_live_default = {
  async fetch(req, env, ctx) {
    const u = new URL(req.url), unit = u.searchParams.get("unit"), ids = Object.hasOwn(UNITS, unit) && UNITS[unit], now = Date.now();
    if (req.method !== "GET" || !ids) return json({ error: "Use GET /?unit=3 or /?unit=4" }, 400, 60);
    const since = Math.floor(Math.max(now - MAX, Math.min(now - TEN, +u.searchParams.get("since") || 0)) / TEN) * TEN;
    const key = new Request(`${u.origin}/?unit=${unit}&since=${since}`), hit = await caches.default.match(key);
    if (hit) return hit;
    try {
      const res = json({ now, readings: await oizomRaw(ids, since, now) }, 200, 55);
      ctx.waitUntil(caches.default.put(key, res.clone()));
      return res;
    } catch (e) {
      return json({ error: e.message }, 502, 20);
    }
  }
};
export {
  oizom_live_default as default
};
