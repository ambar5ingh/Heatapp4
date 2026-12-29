// Statistics on the aligned grid. Each grid slot is one sampling interval of elapsed time,
// so counts of valid slots are durations and irregular sampling cannot skew the results.
import { DAY, HOUR } from './data.js';

export const METRICS = {
  E: { key: 'E', name: 'Extended Heat Index', short: 'EHI', unit: '°C' },
  T: { key: 'T', name: 'Temperature', short: 'Temperature', unit: '°C' },
  R: { key: 'R', name: 'Relative humidity', short: 'RH', unit: '%' },
};
export const STATS = { mean: 'Mean', min: 'Minimum', max: 'Maximum', median: 'Median', p95: 'P95' };

/** hours: null (all) or [from, to) in local hours; from > to wraps past midnight. */
export const hourOk = (hours, h) => !hours || (hours[0] < hours[1] ? h >= hours[0] && h < hours[1] : h >= hours[0] || h < hours[1]);

/** Selected period as slot indices. d0 and d1 are inclusive day numbers from the start of the data. */
export function makeRange(ds, d0, d1, hours) {
  const p = ds.perDay, ok = new Uint8Array(p);
  for (let i = 0; i < p; i++) ok[i] = hourOk(hours, Math.floor(i * ds.dt / 60)) ? 1 : 0;
  return { a: d0 * p, b: Math.min(ds.n, (d1 + 1) * p), d0, d1, hours, ok, p };
}
const inHours = (r, i) => r.ok[((i % r.p) + r.p) % r.p];
export function expected(r, a = r.a, b = r.b) { let n = 0; for (let i = a; i < b; i++) n += inHours(r, i); return n; }

export function values(arr, r, a = r.a, b = r.b) {
  const out = new Float64Array(Math.max(0, b - a)); let n = 0;
  for (let i = Math.max(0, a); i < b; i++) if (inHours(r, i) && arr[i] === arr[i]) out[n++] = arr[i];
  return out.subarray(0, n);
}
export function quantile(sorted, q) { // linear interpolation between order statistics (type 7)
  const p = (sorted.length - 1) * q, i = Math.floor(p);
  return i + 1 < sorted.length ? sorted[i] + (p - i) * (sorted[i + 1] - sorted[i]) : sorted[i];
}
export function stats(v) {
  const n = v.length;
  if (!n) return null;
  const s = Float64Array.from(v).sort(); let sum = 0, sq = 0;
  for (const x of s) sum += x;
  const mean = sum / n;
  for (const x of s) sq += (x - mean) ** 2;
  return { n, mean, sd: n > 1 ? Math.sqrt(sq / (n - 1)) : NaN, min: s[0], q1: quantile(s, 0.25), median: quantile(s, 0.5), q3: quantile(s, 0.75), p95: quantile(s, 0.95), max: s[n - 1] };
}
export function stat(v, name) {
  if (!v.length) return NaN;
  if (name === 'mean') { let s = 0; for (const x of v) s += x; return s / v.length; }
  if (name === 'latest') return v[v.length - 1];
  const s = Float64Array.from(v).sort();
  return name === 'min' ? s[0] : name === 'max' ? s[s.length - 1] : quantile(s, name === 'p95' ? 0.95 : 0.5);
}

/** Equal-weight mean across sensors in each slot. One sensor returns its own grid. */
export function group(ds, ids) {
  const g = ids.map((id) => ds.grids.get(id)).filter(Boolean);
  if (!g.length) return null;
  if (g.length === 1) return g[0];
  const key = [...ids].sort().join();
  if (!ds.cache.has(key)) {
    const out = {};
    for (const k of 'TRE') {
      const o = out[k] = new Float32Array(ds.n);
      for (let i = 0; i < ds.n; i++) { let s = 0, c = 0; for (const x of g) if (x[k][i] === x[k][i]) { s += x[k][i]; c++; } o[i] = c ? s / c : NaN; }
    }
    ds.cache.set(key, out);
  }
  return ds.cache.get(key);
}

export const slotTime = (ds, i) => ds.t0 + i * ds.step;

/** The slots of `x` kept only where `y` is also valid. */
export function matched(x, y, r) {
  const a = [], b = [];
  for (let i = r.a; i < r.b; i++) if (inHours(r, i) && x[i] === x[i] && y[i] === y[i]) { a.push(x[i]); b.push(y[i]); }
  return [a, b];
}

/** Longest run of consecutive valid slots at or above the threshold. Gaps and hidden hours end a run. */
export function longestRun(ds, arr, r, thr) {
  let best = null, s = -1;
  for (let i = r.a; i <= r.b; i++) {
    const on = i < r.b && inHours(r, i) && arr[i] >= thr;
    if (on && s < 0) s = i;
    if (!on && s >= 0) { if (!best || i - s > best.len) best = { a: s, b: i, len: i - s }; s = -1; }
  }
  return best && { ...best, hours: best.len * ds.dt / 60, from: slotTime(ds, best.a), to: slotTime(ds, best.b) };
}
export function exceedance(ds, arr, r, thr) {
  let n = 0; const days = new Set();
  for (let i = r.a; i < r.b; i++) if (inHours(r, i) && arr[i] >= thr) { n++; days.add(Math.floor(i / r.p)); }
  return { hours: n * ds.dt / 60, days: days.size, longest: longestRun(ds, arr, r, thr) };
}
export function bandCounts(v, edges) {
  const c = new Array(edges.length + 1).fill(0);
  for (const x of v) { let k = 0; while (k < edges.length && x >= edges[k]) k++; c[k]++; }
  return c;
}

/** Resolution that "Auto" picks for a period of `days` days (guide, slide 11). */
export const autoRes = (days) => (days <= 2 ? 'hour' : days <= 120 ? 'day' : 'week');

/** Time bins for the line charts: [{t, a, b}] */
export function bins(ds, r, res) {
  const out = [];
  if (res === 'raw' || res === 'hour') {
    const w = res === 'raw' ? 1 : 60 / ds.dt;
    for (let i = r.a; i < r.b; i += w) out.push({ t: slotTime(ds, i), a: i, b: Math.min(r.b, i + w) });
    return out;
  }
  for (let i = r.a; i < r.b;) {
    const d = new Date(slotTime(ds, i)); let next;
    if (res === 'day') next = +d + DAY;
    else if (res === 'week') next = +d + (7 - ((d.getUTCDay() + 6) % 7)) * DAY;
    else next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    const b = Math.min(r.b, Math.round((next - ds.t0) / ds.step));
    out.push({ t: +d, a: i, b }); i = b;
  }
  return out;
}
export function binSeries(arr, r, bs, name, minCov) {
  return bs.map((b) => { const e = expected(r, b.a, b.b); if (!e) return NaN; const v = values(arr, r, b.a, b.b); return v.length / e < minCov ? NaN : stat(v, name); });
}
/** Typical day: statistic, minimum and maximum by hour of day over the period. */
export function dayProfile(ds, arr, r, name, minCov) {
  const w = 60 / ds.dt, out = [];
  for (let h = 0; h < 24; h++) {
    const v = []; let e = 0;
    if (r.ok[h * w]) for (let d = r.d0; d <= r.d1; d++) for (let k = 0; k < w; k++) { const i = d * r.p + h * w + k; if (i < r.b) { e++; if (arr[i] === arr[i]) v.push(arr[i]); } }
    const good = v.length && v.length / e >= minCov;
    out.push(good ? { y: stat(v, name), lo: stat(v, 'min'), hi: stat(v, 'max'), n: v.length } : { y: NaN, lo: NaN, hi: NaN, n: v.length });
  }
  return out;
}
/** Hourly means by date for the heat map: cells[day][hour] = {v, n, e} */
export function dateHour(ds, arr, r) {
  const w = 60 / ds.dt, out = [];
  for (let d = r.d0; d <= r.d1; d++) {
    const col = [];
    for (let h = 0; h < 24; h++) {
      let s = 0, n = 0, e = 0;
      for (let k = 0; k < w; k++) { const i = d * r.p + h * w + k; if (i < r.b && r.ok[h * w]) { e++; if (arr[i] === arr[i]) { s += arr[i]; n++; } } }
      col.push({ v: n ? s / n : NaN, n, e });
    }
    out.push({ d, t: ds.t0 + d * DAY, col });
  }
  return out;
}

/** The six key observations (guide, slide 7). Each is null when coverage does not support it. */
export function observations(ds, r, sensors, ref, thr, minCov) {
  const live = sensors.filter((s) => ds.grids.has(s.id)), exp = expected(r), out = {};
  for (const k of 'TRE') {
    let best = null;
    for (const s of live) { const a = ds.grids.get(s.id)[k]; for (let i = r.a; i < r.b; i++) if (inHours(r, i) && a[i] === a[i] && (!best || a[i] > best.v)) best = { v: a[i], s, t: slotTime(ds, i) }; }
    out['max' + k] = best;
  }
  out.run = null; out.rise = null; out.gap = null;
  for (const s of live) { const x = longestRun(ds, ds.grids.get(s.id).E, r, thr); if (x && (!out.run || x.len > out.run.len)) out.run = { ...x, s }; }
  // Prior period: the same number of days immediately before, cut at the same time of day as the current one.
  const shift = (r.d1 - r.d0 + 1) * r.p, pa = r.a - shift, pb = r.b - shift;
  out.prior = { from: slotTime(ds, pa), to: slotTime(ds, pb), ok: pa >= 0 };
  if (pa >= 0) for (const s of live) {
    const E = ds.grids.get(s.id).E, now = values(E, r), was = values(E, r, pa, pb);
    if (!exp || now.length / exp < minCov || was.length / exp < minCov) continue;
    const c = stat(now, 'mean'), p = stat(was, 'mean');
    if (!out.rise || c - p > out.rise.d) out.rise = { s, now: c, was: p, d: c - p };
  }
  if (ref) for (const s of live) {
    const [x, y] = matched(ds.grids.get(s.id).E, ref.E, r);
    if (!exp || x.length / exp < minCov) continue;
    const c = stat(x, 'mean'), o = stat(y, 'mean');
    if (!out.gap || c - o > out.gap.d) out.gap = { s, in: c, out: o, d: c - o, cov: x.length / exp };
  }
  return out;
}
export { HOUR, DAY };
