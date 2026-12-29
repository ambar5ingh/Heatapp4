import test from 'node:test';
import assert from 'node:assert';
import { buildDataset, parseTime, readingsFromCSV, demoReadings, DAY } from '../docs/js/data.js';
import * as C from '../docs/js/calc.js';
import { ehi } from '../docs/js/ehi.js';
import unit from '../docs/config/unit.js';

const cfg = { sensors: [{ id: 'A1', process: 'P' }, { id: 'A2', process: 'P' }], tempRange: [0, 70], slug: 't' };
const t0 = Date.UTC(2026, 5, 1), H = 3600000;
const mk = (id, f, n = 96) => Array.from({ length: n }, (_, i) => { const x = f(i); return x && { id, t: t0 + i * H, T: x[0], R: x[1] }; }).filter(Boolean);

test('timestamps: IST by default, zones converted, bad dates rejected', () => {
  const want = Date.UTC(2026, 7, 27, 23, 30);
  for (const s of ['27-08-2026 23:30', '2026-08-27 23:30', '2026-08-27T18:00:00Z', '2026-08-27T23:30:00+05:30', String((want - 19800000) / 1000)]) assert.equal(parseTime(s), want, s);
  assert.ok(Number.isNaN(parseTime('31-02-2026 10:00'))); assert.ok(Number.isNaN(parseTime('soon')));
});
test('invalid, duplicate and unknown readings are flagged, gaps stay missing', () => {
  const r = mk('A1', (i) => (i === 5 ? null : [30, 50]));
  r.push({ id: 'A1', t: t0, T: 30, R: 50 }, { id: 'A1', t: t0 + 5 * H, T: 30, R: 104 }, { id: 'A1', t: t0 + 5 * H, T: 99, R: 50 }, { id: 'ZZ', t: t0, T: 30, R: 50 }, { id: 'A1', t: t0 + 5 * H, T: NaN, R: 50 });
  const ds = buildDataset(cfg, r, null, {});
  assert.equal(ds.dt, 60);
  assert.deepEqual([ds.quality.duplicate, ds.quality.rhRange, ds.quality.tempRange, ds.quality.unknownId, ds.quality.missing], [1, 1, 1, 1, 1]);
  assert.ok(Number.isNaN(ds.grids.get('A1').E[5]));
});
test('EHI is computed per reading and then averaged', () => {
  const ds = buildDataset(cfg, mk('A1', (i) => (i % 2 ? [42, 60] : [28, 60])), null, {}), r = C.makeRange(ds, 0, 3, null);
  const m = C.stat(C.values(ds.grids.get('A1').E, r), 'mean');
  assert.ok(Math.abs(m - (ehi(42, 60) + ehi(28, 60)) / 2) < 1e-3); assert.ok(Math.abs(m - ehi(35, 60)) > 1);
});
test('group mean weights sensors equally in each slot', () => {
  const ds = buildDataset(cfg, [...mk('A1', () => [30, 50]), ...mk('A2', (i) => (i < 48 ? [40, 50] : null))], null, {});
  const g = C.group(ds, ['A1', 'A2']); assert.equal(g.T[0], 35); assert.equal(g.T[60], 30);
});
test('longest run breaks at gaps and hidden hours', () => {
  const hot = [45, 60], cool = [25, 40];
  const ds = buildDataset(cfg, mk('A1', (i) => (i >= 10 && i < 30 ? (i === 18 ? null : hot) : cool)), null, {}), a = ds.grids.get('A1').E;
  assert.equal(C.longestRun(ds, a, C.makeRange(ds, 0, 3, null), 50).hours, 11);
  assert.equal(C.longestRun(ds, a, C.makeRange(ds, 0, 3, [8, 24]), 50).hours, 8);
});
test('hours window can wrap past midnight', () => {
  assert.ok(C.hourOk([22, 6], 23) && C.hourOk([22, 6], 2) && !C.hourOk([22, 6], 12) && !C.hourOk([8, 20], 20));
});
test('increase uses the preceding equal-length period, or nothing', () => {
  const ds = buildDataset(cfg, mk('A1', (i) => (i < 48 ? [28, 50] : [38, 50])), null, {});
  const o = C.observations(ds, C.makeRange(ds, 2, 3, null), cfg.sensors, null, 40, 0.5);
  assert.ok(Math.abs(o.rise.d - (ehi(38, 50) - ehi(28, 50))) < 1e-3); assert.equal(o.gap, null);
  assert.equal(C.observations(ds, C.makeRange(ds, 0, 3, null), cfg.sensors, null, 40, 0.5).rise, null);
});
test('statistics', () => {
  const s = C.stats([1, 2, 3, 4]); assert.deepEqual([s.min, s.q1, s.median, s.q3, s.max, s.mean], [1, 1.75, 2.5, 3.25, 4, 2.5]);
  assert.deepEqual(C.bandCounts([10, 35, 44.9, 45, 60], [35, 45, 55]), [1, 2, 1, 1]);
  assert.deepEqual([1, 2, 3, 31, 32, 120, 121].map(C.autoRes), ['hour', 'hour', 'day', 'day', 'day', 'day', 'week']);
});
test('time bins', () => {
  const ds = buildDataset(cfg, mk('A1', () => [30, 50], 24 * 40), null, {}), r = C.makeRange(ds, 0, 39, null);
  assert.deepEqual(['hour', 'day', 'week', 'month'].map((x) => C.bins(ds, r, x).length), [960, 40, 6, 2]); // 1 Jun 2026 is a Monday
});
test('CSV reader handles quotes, comments and loose headers', () => {
  const r = readingsFromCSV('# note\n"Airowl ID","Last Data Received","Temp (°C)","Humidity (%)"\nAIROWL_2ba61c,27-08-2026 23:30,41.2,54.8\nAIROWL_2BA61C,28-08-2026 00:30,,');
  assert.equal(r[0].id, '2BA61C'); assert.equal(r[0].R, 54.8); assert.ok(Number.isNaN(r[1].T));
  assert.throws(() => readingsFromCSV('a,b\n1,2'), /Column not found/);
});
test('unit register and demo data', () => {
  const ids = unit.sensors.map((s) => s.id).filter(Boolean); assert.equal(new Set(ids).size, ids.length);
  const d = demoReadings(unit), ds = buildDataset(unit, d.readings, d.ref, {});
  assert.equal(ds.dt, 30); assert.equal(ds.grids.size, ids.length); assert.ok(ds.days >= 91);
});
