// Brings docs/data/ up to date from Oizom's public viewer and Surat Airport. Run by .github/workflows/deploy.yml.
//   node pipeline/refresh.mjs [--site https://user.github.io/Repo]
// --site: start from the files already published there when they are newer than the ones in the repository.
// Only the last few hours are fetched again, so late readings are picked up; older averages are kept as they are.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseTime, IST, HOUR, DAY } from '../docs/js/data.js';
import { ehiCached } from '../docs/js/ehi.js';
import { oizomRaw } from '../docs/js/oizom.js';
import cfg from '../docs/config/unit.js';

const dir = fileURLToPath(new URL('../docs/data/', import.meta.url)), site = process.argv[process.argv.indexOf('--site') + 1];
const iso = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
const COUNTS = ['received', 'valid', 'missing', 'rhRange', 'tempRange', 'duplicate', 'badTime'];
let man = JSON.parse(readFileSync(dir + 'manifest.json', 'utf8')), csv = readFileSync(dir + 'readings.csv', 'utf8'), ref = readFileSync(dir + 'surat.csv', 'utf8');
if (process.argv.includes('--site')) try {
  const get = async (f) => { const r = await fetch(`${site.replace(/\/$/, '')}/data/${f}?${Date.now()}`); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.text(); };
  const m = JSON.parse(await get('manifest.json'));
  if (m.mode === 'live' && parseTime(m.refreshed) > parseTime(man.refreshed)) {
    const [c, s] = [await get('readings.csv'), await get('surat.csv')];
    if (!c.startsWith('sensor_id,') || !s.startsWith('time_ist,')) throw new Error('unexpected file');
    man = m; csv = c; ref = s;
  }
} catch (e) { console.log('Published files not used:', e.message); }

// ---- sensors
const step = man.averagedMinutes * 60000, ids = cfg.sensors.map((s) => s.id).filter(Boolean), now = Date.now();
const [head, ...old] = csv.trim().split('\n'), at = (l) => parseTime(l.split(',', 2)[1]);
const last = old.reduce((m, l) => Math.max(m, at(l)), -Infinity), W = Math.floor(last / HOUR) * HOUR - 3 * HOUR; // IST ms
const bins = new Map(), seen = new Set(), tail = {}; let newest = parseTime(man.latest) || last;
for (let a = W - IST; a < now; a += 6 * HOUR) for (let i = 0; i < ids.length; i += 6) {
  for (const [id, utc, T, R] of await oizomRaw(ids.slice(i, i + 6), a, Math.min(now, a + 6 * HOUR) - 1)) {
    const t = utc + IST, h = iso(Math.floor(t / HOUR) * HOUR), q = (tail[h] ??= Object.fromEntries(COUNTS.map((k) => [k, 0]))), k = id + utc;
    q.received++;
    if (!Number.isFinite(T) || !Number.isFinite(R)) { q.missing++; continue; }
    if (R < 0 || R > 100) { q.rhRange++; continue; }
    if (T < cfg.tempRange[0] || T > cfg.tempRange[1]) { q.tempRange++; continue; }
    if (seen.has(k)) { q.duplicate++; continue; } seen.add(k);
    q.valid++; newest = Math.max(newest, t);
    const b = Math.floor(t / step) * step, key = id + '|' + b, x = bins.get(key) || [id, b, 0, 0, 0, 0];
    x[2] += T; x[3] += R; x[4] += ehiCached(T, R); x[5]++; bins.set(key, x);
  }
}
if (!bins.size) throw new Error('Oizom returned no readings for this unit; the files were left as they were.');
const fresh = [...bins.values()].map(([id, t, T, R, E, n]) => `${id},${iso(t)},${(T / n).toFixed(2)},${(R / n).toFixed(2)},${(E / n).toFixed(2)}`);
const key = (l) => l.split(',', 2).join(), lines = [...old.filter((l) => at(l) < W), ...fresh].sort((a, b) => (key(a) < key(b) ? -1 : 1));
// Quality counts: take the re-fetched hours out of the old total, then add them back as counted now.
for (const k of COUNTS) {
  const again = Object.entries(man.tail || {}).filter(([h]) => parseTime(h) >= W).reduce((s, [, q]) => s + q[k], 0);
  man.quality[k] += Object.values(tail).reduce((s, q) => s + q[k], 0) - again;
}

// ---- Surat Airport (METAR, times in UTC); a failure here keeps the old file
try {
  const [rh, ...rl] = ref.trim().split('\n'), from = Math.floor(parseTime(rl.at(-1).split(',')[0]) / DAY) * DAY - DAY, d = (t) => new Date(t);
  const y = (n, t) => `year${n}=${d(t).getUTCFullYear()}&month${n}=${d(t).getUTCMonth() + 1}&day${n}=${d(t).getUTCDate()}`;
  const url = `https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=VASU&data=tmpc&data=relh&${y(1, from)}&${y(2, now + DAY)}&tz=Etc/UTC&format=onlycomma&latlon=no&missing=empty&trace=empty`;
  let r; for (let n = 1; !r?.ok && n <= 4; n++) { r = await fetch(url, { signal: AbortSignal.timeout(30000) }).catch((e) => { if (n === 4) throw e.cause || e; }); if (!r?.ok) await new Promise((d) => setTimeout(d, n * 5000)); }
  const rows = (await r.text()).trim().split('\n').slice(1).map((l) => l.split(',')).filter((x) => x[0] === 'VASU' && x[2] && x[3]).map((x) => [parseTime(x[1]) + IST, +x[2], +x[3]]);
  if (!r.ok || !rows.length) throw new Error(`no reports (${r.status})`);
  const a = rows[0][0];
  ref = [rh, ...rl.filter((l) => parseTime(l.split(',')[0]) < a), ...rows.map(([t, T, R]) => `${iso(t)},${T},${R}`)].join('\n') + '\n';
} catch (e) { console.log('Surat Airport not updated:', e.message); }

Object.assign(man, { refreshed: iso(now + IST), latest: iso(newest), tail });
writeFileSync(dir + 'readings.csv', [head, ...lines].join('\n') + '\n'); writeFileSync(dir + 'surat.csv', ref); writeFileSync(dir + 'manifest.json', JSON.stringify(man, null, 1) + '\n');
console.log(`${old.length} -> ${lines.length} rows, latest reading ${man.latest} IST`, man.quality);
