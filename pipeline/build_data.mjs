// Turns raw sensor exports into the files the dashboard reads.
//   node pipeline/build_data.mjs --raw <folder of CSVs> [--station VASU.csv] [--from 2026-11-19] [--minutes 10] [--utc]
// Each raw CSV needs sensor ID, timestamp, temperature and humidity. --utc: times without a zone are UTC (default IST).
// EHI is calculated for every valid raw reading first, then T, RH and EHI are averaged over the interval.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readingsFromCSV, parseTime, IST } from '../docs/js/data.js';
import { ehiCached } from '../docs/js/ehi.js';
import cfg from '../docs/config/unit.js';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1] ?? true; };
const raw = arg('raw'), min = +arg('minutes', 10), utc = process.argv.includes('--utc') ? IST : 0, from = parseTime(arg('from', '2000-01-01'));
const out = fileURLToPath(new URL('../docs/data/', import.meta.url)), step = min * 60000, known = new Set(cfg.sensors.map((s) => s.id).filter(Boolean));
const q = { received: 0, valid: 0, missing: 0, rhRange: 0, tempRange: 0, duplicate: 0, badTime: 0 }, bins = new Map(), seen = new Set();
let last = -Infinity;
for (const f of readdirSync(raw).filter((x) => x.endsWith('.csv')).sort()) {
  const inFile = new Set(); // the same reading in two overlapping exports is not a duplicate, only a repeat inside one file is
  for (const r of readingsFromCSV(readFileSync(`${raw}/${f}`, 'utf8'))) {
    if (!known.has(r.id)) continue;
    const t = r.t + utc;
    if (t < from) continue;
    const k = r.id + t; if (seen.has(k) && !inFile.has(k)) continue;
    q.received++;
    if (!Number.isFinite(t)) { q.badTime++; continue; }
    if (!Number.isFinite(r.T) || !Number.isFinite(r.R)) { q.missing++; continue; }
    if (r.R < 0 || r.R > 100) { q.rhRange++; continue; }
    if (r.T < cfg.tempRange[0] || r.T > cfg.tempRange[1]) { q.tempRange++; continue; }
    if (seen.has(k)) { q.duplicate++; continue; } seen.add(k); inFile.add(k);
    q.valid++; last = Math.max(last, t);
    const b = Math.floor(t / step) * step, key = r.id + '|' + b, x = bins.get(key) || [r.id, b, 0, 0, 0, 0];
    x[2] += r.T; x[3] += r.R; x[4] += ehiCached(r.T, r.R); x[5]++; bins.set(key, x);
  }
}
const iso = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
const lines = [...bins.values()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1])).map(([id, t, T, R, E, n]) => `${id},${iso(t)},${(T / n).toFixed(2)},${(R / n).toFixed(2)},${(E / n).toFixed(2)}`);
writeFileSync(out + 'readings.csv', 'sensor_id,time_ist,temp_c,rh_pct,ehi_c\n' + lines.join('\n') + '\n');
const man = { mode: 'live', source: `Airowl sensors, Oizom viewer. ${min}-minute averages of raw readings`, refreshed: iso(Date.now() + IST), averagedMinutes: min, readings: ['readings.csv'], quality: q };
if (arg('station')) { // Iowa Environmental Mesonet METAR export, times in UTC
  const rows = readFileSync(arg('station'), 'utf8').trim().split('\n').slice(1).map((l) => l.split(',')).filter((r) => r[2] && r[4]).map((r) => [parseTime(r[1]) + IST, r[2], r[4]]).filter((r) => r[0] >= from - 864e5 && r[0] <= last + 36e5);
  writeFileSync(out + 'surat.csv', 'time_ist,temp_c,rh_pct\n' + rows.map(([t, T, R]) => `${iso(t)},${+T},${+R}`).join('\n') + '\n');
  man.surat = { file: 'surat.csv', station: 'Surat Airport (VASU) METAR, via Iowa Environmental Mesonet' };
}
writeFileSync(out + 'manifest.json', JSON.stringify(man, null, 2) + '\n');
console.log(q, lines.length, 'rows,', Math.round(lines.join('\n').length / 1024), 'KB');
