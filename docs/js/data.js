// Loading, validation and alignment of readings. Times are handled as "IST ms":
// epoch ms + 5 h 30 min, read back with the UTC getters, so results never depend on the viewer's time zone.
import { ehiCached } from './ehi.js';

export const IST = 19800000, DAY = 86400000, HOUR = 3600000;
export const nowIST = () => Date.now() + IST;
export const cleanId = (s) => String(s ?? '').trim().toUpperCase().replace(/^AIROWL[_-]?/, '');

/** Accepts ISO strings, "YYYY-MM-DD HH:mm", "DD-MM-YYYY HH:mm" and epoch s/ms. Times without a zone are IST. */
export function parseTime(s) {
  s = String(s ?? '').trim();
  if (!s) return NaN;
  if (/^\d{9,13}(\.\d+)?$/.test(s)) { const n = +s; return (n < 1e11 ? n * 1000 : n) + IST; }
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i), y, mo, d;
  if (m) [, y, mo, d] = m;
  else if ((m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[T ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/))) [, d, mo, y] = m;
  else return NaN;
  const h = +(m[4] || 0), mi = +(m[5] || 0), se = +(m[6] || 0);
  const t = Date.UTC(+y, mo - 1, +d, h, mi, se), back = new Date(t);
  if (back.getUTCDate() !== +d || back.getUTCMonth() !== mo - 1 || h > 23 || mi > 59) return NaN;
  const z = m[7];
  if (!z) return t;
  if (/z/i.test(z)) return t + IST;
  const off = (z[0] === '-' ? -1 : 1) * (+z.slice(1, 3) * 60 + +z.slice(-2)) * 60000;
  return t - off + IST;
}

export function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = text.replace(/^\uFEFF/, '').replace(/^#.*(\r?\n|$)/gm, '');
  const first = text.slice(0, text.search(/[\r\n]|$/)), sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else if (c === undefined) q = false; else cell += c; if (c !== undefined) continue; }
    if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === undefined) { row.push(cell.replace(/\r$/, '')); if (row.some((x) => x.trim())) rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  return rows;
}

/** CSV with columns for sensor ID, timestamp, temperature and RH (names matched loosely). */
export function readingsFromCSV(text, { needId = true } = {}) {
  const [head, ...rows] = parseCSV(text);
  if (!head) throw new Error('The file is empty.');
  const find = (re) => head.findIndex((h) => re.test(h.trim().toLowerCase()));
  const c = { id: find(/sensor|device|airowl|^id$/), t: find(/time|date|received|^ts$/), T: find(/temp|^t( |$|\()/), R: find(/hum|^rh/), s: find(/status/), E: find(/^ehi/) };
  const miss = [needId && c.id < 0 && 'sensor ID', c.t < 0 && 'timestamp', c.T < 0 && 'temperature', c.R < 0 && 'humidity'].filter(Boolean);
  if (miss.length) throw new Error(`Column not found: ${miss.join(', ')}.`);
  const num = (v) => (v === undefined || v.trim() === '' ? NaN : +v);
  return rows.map((r) => ({ id: needId ? cleanId(r[c.id]) : 'REF', t: parseTime(r[c.t]), T: num(r[c.T]), R: num(r[c.R]), s: c.s >= 0 ? r[c.s] : undefined, E: c.E >= 0 ? num(r[c.E]) : undefined }));
}

const median = (a) => { a.sort((x, y) => x - y); return a[a.length >> 1]; };

/**
 * readings: [{id,t,T,R,s}]  ref: same shape or null.
 * Validates every paired observation, computes EHI for it, then places it on a shared time grid.
 */
export function buildDataset(cfg, readings, ref, meta) {
  const known = new Map(cfg.sensors.filter((s) => s.id).map((s) => [s.id, s]));
  const quality = { total: readings.length, valid: 0, unknownId: 0, badTime: 0, missing: 0, rhRange: 0, tempRange: 0, duplicate: 0, future: 0 };
  const now = nowIST() + HOUR, obs = new Map(), status = new Map();
  const check = (list, q, dest, ids) => {
    const seen = new Set();
    for (const r of list) {
      if (ids && !ids.has(r.id)) { q.unknownId++; continue; }
      if (r.s && ids) status.set(r.id, r.s);
      if (!Number.isFinite(r.t)) { q.badTime++; continue; }
      if (r.t > now) { q.future++; continue; }
      if (!Number.isFinite(r.T) || !Number.isFinite(r.R)) { q.missing++; continue; }
      if (r.R < 0 || r.R > 100) { q.rhRange++; continue; }
      if (r.T < cfg.tempRange[0] || r.T > cfg.tempRange[1]) { q.tempRange++; continue; }
      const k = r.id + r.t;
      if (seen.has(k)) { q.duplicate++; continue; }
      seen.add(k);
      // Averaged files carry an EHI that was calculated per raw reading and then averaged.
      const E = Number.isFinite(r.E) ? r.E : ehiCached(r.T, r.R);
      if (!Number.isFinite(E)) { q.missing++; continue; }
      q.valid++;
      if (!dest.has(r.id)) dest.set(r.id, []);
      dest.get(r.id).push({ t: r.t, T: r.T, R: r.R, E });
    }
    for (const l of dest.values()) l.sort((a, b) => a.t - b.t);
  };
  check(readings, quality, obs, known);
  if (!obs.size) throw new Error('No valid readings for the sensors in this unit.');
  const refObs = new Map(), refQ = { ...quality, valid: 0 };
  if (ref) check(ref, refQ, refObs, null);

  // Shared interval: the typical sampling gap, snapped to a whole number of minutes that divides an hour.
  const gaps = [...obs.values()].filter((l) => l.length > 2).map((l) => median(l.slice(1).map((o, i) => (o.t - l[i].t) / 60000)));
  const g = gaps.length ? median(gaps) : 60;
  const dt = [5, 10, 15, 30, 60].reduce((best, x) => (Math.abs(x - g) < Math.abs(best - g) ? x : best), 5);
  let lo = Infinity, hi = -Infinity;
  for (const l of obs.values()) { lo = Math.min(lo, l[0].t); hi = Math.max(hi, l[l.length - 1].t); }
  const t0 = Math.floor(lo / DAY) * DAY, step = dt * 60000, n = Math.floor((hi - t0) / step) + 1;
  const grid = (list) => {
    const T = new Float32Array(n), R = new Float32Array(n), E = new Float32Array(n), c = new Uint16Array(n);
    for (const o of list || []) {
      const i = Math.floor((o.t - t0) / step);
      if (i < 0 || i >= n) continue;
      T[i] += o.T; R[i] += o.R; E[i] += o.E; c[i]++;
    }
    for (let i = 0; i < n; i++) if (c[i]) { T[i] /= c[i]; R[i] /= c[i]; E[i] /= c[i]; } else T[i] = R[i] = E[i] = NaN;
    return { T, R, E };
  };
  // A reference station usually reports hourly or half-hourly: hold a report for at most one hour, never longer.
  const holdRef = (list) => {
    const s = grid(list), hold = Math.max(1, Math.round(60 / dt)); let last = -1e9;
    const raw = Float32Array.from(s.E);
    for (let i = 0; i < n; i++) if (!Number.isNaN(raw[i])) last = i; else if (i - last < hold) for (const k of 'TRE') s[k][i] = s[k][last];
    return s;
  };
  return {
    cfg, meta, t0, dt, step, n, perDay: 1440 / dt, obs, status, quality,
    firstT: lo, lastT: hi, days: Math.floor((hi - t0) / DAY) + 1,
    grids: new Map([...obs].map(([id, l]) => [id, grid(l)])),
    surat: refObs.size ? holdRef(refObs.get('REF')) : null,
    cache: new Map(),
  };
}

// ---------------------------------------------------------------- demo data
const HEAT = { // °C above outdoor, day-to-night swing kept, RH shift: chosen only to make the demo look varied
  Boiler: [11, 0.6, -6], Stenter: [9, 0.6, -8], 'Jet dyeing': [7, 0.55, 14], Washing: [5, 0.6, 20], Jigger: [6, 0.6, 12],
  'Colour kitchen': [4, 0.6, 5], 'Rotary printing': [5.5, 0.6, 3], Printing: [4, 0.65, 1], Loop: [6, 0.6, -3], Decatising: [7, 0.6, 9],
  Folding: [2.5, 0.7, -2], Greige: [2, 0.75, 0], Charkha: [2.5, 0.7, 0], Outdoor: [0.6, 1.05, 0],
};
function rng(seed) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);

/** Invented readings so the dashboard can be reviewed before the real feed is connected. */
export function demoReadings(cfg) {
  const step = 30 * 60000, end = Math.floor((nowIST() - 5 * 60000) / step) * step, start = Math.floor(end / DAY) * DAY - 91 * DAY;
  const dayNoise = (d, k) => rng(hash(k + d))() - 0.5;
  const outdoor = (t) => {
    const d = Math.floor(t / DAY), h = (t % DAY) / HOUR, doy = (d % 365.25) / 365.25 * 2 * Math.PI;
    const T = 27.5 - 3.6 * Math.cos(doy - 0.2) + 5.6 * Math.cos((h - 14.5) / 24 * 2 * Math.PI) + 2.4 * dayNoise(d, 'w');
    return [T, Math.min(96, Math.max(22, 62 - 9 * Math.cos(doy - 0.4) - 3 * (T - 27) + 12 * dayNoise(d, 'h')))];
  };
  const out = [], ref = [], list = cfg.sensors.filter((s) => s.id);
  const dead = list[list.length - 2], patchy = list[Math.floor(list.length / 2)];
  for (const s of list) {
    const r = rng(hash(s.id + cfg.slug)), [add, swing, dRH] = HEAT[s.process] || [3, 0.7, 0], bias = (r() - 0.5) * 3;
    const gapAt = start + (20 + r() * 60) * DAY, gapLen = (4 + r() * 30) * HOUR; let drift = 0;
    for (let t = start; t <= end; t += step) {
      const [oT, oR] = outdoor(t), d = Math.floor(t / DAY), h = (t % DAY) / HOUR, off = new Date(t).getUTCDay() === 0;
      drift = drift * 0.92 + (r() - 0.5) * 0.9;
      const n1 = r(), n2 = r();
      if (t > gapAt && t < gapAt + gapLen) continue;
      if (s === dead && t > end - 11 * DAY) continue;
      if (s === patchy && n1 < 0.62 && t > end - 9 * DAY) continue;
      if (n1 > 0.995) continue;
      const load = s.outdoor ? 1 : off ? 0.25 : h >= 8 && h < 20 ? 1 : 0.72;
      const T = 27 + (oT - 27) * swing + (add + bias) * load + drift + 1.5 * dayNoise(d, s.id);
      let R = oR * 0.8 + 12 + dRH * load - (s.outdoor ? 0 : 1.1 * add * load) + (n2 - 0.5) * 4;
      R = Math.min(98, Math.max(18, R));
      if (n2 > 0.9996) R = 104; // a few impossible values, to exercise the checks
      out.push({ id: s.id, t, T: Math.round(T * 10) / 10, R: Math.round(R * 10) / 10 });
    }
  }
  for (let t = start; t <= end; t += HOUR) { const [T, R] = outdoor(t); ref.push({ id: 'REF', t, T: Math.round(T * 10) / 10, R: Math.round(R) }); }
  return { readings: out, ref };
}

/** Reads docs/data/manifest.json and the files it names. Falls back to demo data only when the manifest says so. */
let man = null, base = [], ref = null, live = new Map(), latest = NaN, liveAt = 0; // times never step back when an older published file arrives
export async function loadDataset(cfg) {
  const get = async (f) => { const r = await fetch('data/' + f, { cache: 'no-cache' }); if (!r.ok) throw new Error(`data/${f} could not be loaded (${r.status}).`); return r; };
  const m = await (await get('manifest.json')).json();
  if (m.mode === 'demo') {
    const d = demoReadings(cfg);
    return buildDataset(cfg, d.readings, d.ref, { demo: true, source: 'Demo data (invented, not measured)', refName: 'Demo outdoor reference (invented)', refreshed: Date.now() + IST });
  }
  const parts = await Promise.all(m.readings.map(async (f) => readingsFromCSV(await (await get(f)).text())));
  ref = m.surat ? readingsFromCSV(await (await get(m.surat.file)).text(), { needId: false }) : null;
  base = parts.flat(); man = m; latest = Math.max(parseTime(m.latest) || 0, latest || 0) || NaN;
  return assemble(cfg, Math.max(parseTime(m.refreshed), liveAt));
}
function assemble(cfg, refreshed) {
  let rows = base;
  if (live.size) { // average the raw live readings over the same interval and let them replace the published averages
    const step = man.averagedMinutes * 60000, bins = new Map();
    for (const o of live.values()) { const t = Math.floor(o.t / step) * step, k = o.id + t, b = bins.get(k) || { id: o.id, t, T: 0, R: 0, E: 0, n: 0 }; b.T += o.T; b.R += o.R; b.E += ehiCached(o.T, o.R); b.n++; bins.set(k, b); }
    rows = base.filter((r) => !bins.has(r.id + r.t)).concat([...bins.values()].map((b) => ({ id: b.id, t: b.t, T: b.T / b.n, R: b.R / b.n, E: b.E / b.n })));
  }
  const ds = buildDataset(cfg, rows, ref, { demo: false, averaged: man.averagedMinutes, source: man.source || 'Sensor feed', refName: man.surat?.station || '', refreshed, latest });
  if (man.quality) ds.quality = { ...ds.quality, ...man.quality, total: man.quality.received, unknownId: 0, future: 0 }; // counts of the raw readings
  return ds;
}

/** Called every minute: returns a new dataset when there is something new, otherwise null. */
export async function refreshDataset(cfg) {
  if (!man) return null;
  const now = Date.now(); let changed = null;
  const m = await fetch('data/manifest.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (m && m.mode !== 'demo' && parseTime(m.refreshed) > parseTime(man.refreshed)) changed = await loadDataset(cfg);
  if (!cfg.liveUrl || !man.averagedMinutes) return changed;
  const step = man.averagedMinutes * 60000, since = Math.floor(Math.max(now - 2 * HOUR, Math.min(now - step, (latest || 0) - IST)) / step) * step;
  const r = await fetch(`${cfg.liveUrl}?unit=${cfg.slug.replace(/\D/g, '')}&since=${since}`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  if (!r?.readings) return changed;
  let fresh = false;
  for (const [id, utc, T, R] of r.readings) {
    const t = utc + IST, k = id + t;
    if (live.has(k) || !Number.isFinite(T) || !Number.isFinite(R) || R < 0 || R > 100 || T < cfg.tempRange[0] || T > cfg.tempRange[1]) continue;
    live.set(k, { id, t, T, R }); latest = Math.max(latest || 0, t); fresh = true;
  }
  if (fresh) liveAt = now + IST;
  return fresh ? assemble(cfg, liveAt) : changed;
}
