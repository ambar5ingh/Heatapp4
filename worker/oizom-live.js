// Cloudflare Worker: gives the dashboards the newest Oizom readings, fetched from Oizom at most once a minute per unit.
//   GET /?unit=3&since=<epoch ms>  ->  { now, readings: [[device ID, epoch ms, °C, % RH], ...] }
// Set its address as liveUrl in docs/config/unit.js. dist/oizom-live.js is the same Worker as one file, for pasting.
import { oizomRaw } from '../docs/js/oizom.js';
const UNITS = {
  3: 'A003F4 700638 A003D4 A003AC 575494 575478 5754C0 575484 A003CC 57547C 70064C 700628 700648 700654 700634 57549C 5761A0 576174'.split(' '),
  4: '6EA980 6EA98C 6EA964 6EA96C 6EA990 6EA99C 6EA9B8 6EA960 6EA920 6EA9A0 6EA97C 6EA9A8 6EA928 6EA994'.split(' '),
};
const TEN = 600000, MAX = 2 * 3600000;
const json = (o, status, age) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': `public, max-age=${age}` } });
export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url), unit = u.searchParams.get('unit'), ids = Object.hasOwn(UNITS, unit) && UNITS[unit], now = Date.now();
    if (req.method !== 'GET' || !ids) return json({ error: 'Use GET /?unit=3 or /?unit=4' }, 400, 60);
    // Whole 10-minute steps, so every viewer shares one cached answer
    const since = Math.floor(Math.max(now - MAX, Math.min(now - TEN, +u.searchParams.get('since') || 0)) / TEN) * TEN;
    const key = new Request(`${u.origin}/?unit=${unit}&since=${since}`), hit = await caches.default.match(key);
    if (hit) return hit;
    try {
      const res = json({ now, readings: await oizomRaw(ids, since, now) }, 200, 55);
      ctx.waitUntil(caches.default.put(key, res.clone())); return res;
    } catch (e) { return json({ error: e.message }, 502, 20); }
  },
};
