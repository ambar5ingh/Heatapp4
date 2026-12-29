import cfg from '../config/unit.js';
import { loadDataset, refreshDataset, buildDataset, readingsFromCSV, DAY, HOUR, nowIST } from './data.js';
import * as C from './calc.js';
import * as G from './charts.js';
import * as X from './export.js';
import { INFO, methodHTML } from './info.js';

const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const { esc, f1, fDate, fTime, fDT } = G, { METRICS, STATS } = C;
const FLOORS = ['Ground', 'First', 'Second', 'Third', 'Fourth'], nInt = (n) => Math.round(n).toLocaleString('en-IN');
const S = cfg.sensors.map((s, i) => ({ ...s, key: s.id || 'no-' + s.no, i, floorName: `${s.floor} floor`, place: `${s.floor} floor${s.building ? ' · ' + s.building : ''}` }));
const indoor = S.filter((s) => !s.outdoor), outdoor = S.filter((s) => s.outdoor), byKey = new Map(S.map((s) => [s.key, s]));
indoor.forEach((s, i) => Object.assign(s, G.sensorStyle(i)));
const uniq = (a) => [...new Set(a)];
const places = uniq(S.filter((s) => !s.outdoor).sort((a, b) => FLOORS.indexOf(b.floor) - FLOORS.indexOf(a.floor) || (a.building || '').localeCompare(b.building || '')).map((s) => s.place));
const processes = uniq(indoor.map((s) => s.process)).sort();
const multiBuilding = uniq(indoor.map((s) => s.building)).length > 1;

const PAGES = {
  overview: ['Overview', 'Where are the hotspots?', 'Average conditions indoors and outdoors, every sensor by floor, and what stands out in the selected period.'],
  temporal: ['Temporal Analysis', 'When does heat intensify?', 'Temperature, humidity and EHI over time, and the hours of the day when heat comes back.'],
  severity: ['Heat Distribution & Severity', 'How severe and persistent is heat?', 'The spread of conditions at each location and how long each one spends in every EHI band.'],
  sensors: ['Sensors, Methodology & Export', 'What is measured, and how?', 'The sensor register, how the figures are calculated, and downloads.'],
};
const DEF = { tab: 'overview', preset: '7d', from: '', to: '', hours: '', ref: 'surat', sel: [], mstat: 'mean', bld: '', thr: cfg.threshold, res: 'auto', stat: 'mean', view: 'time', mean: 1, showRef: 1, hloc: 'indoor', hmet: 'E', hopen: 1, grp: 'process', met: 'E', bsort: 'median', ssort: 'band', smode: 'pct', topen: 0 };
const st = { ...DEF }, hidden = new Set();
let ds, R, zoom = null, dragMode = 'zoom', cols = false, sortT = { k: 'mean', d: -1 }, sortR = { k: 'i', d: 1 }, qT = '', qR = '', fR = '', sR = '';
const ex = { from: '', to: '', locs: [], type: 'raw', res: 'day', stat: 'mean', fmt: 'csv' };
const charts = {}; // id -> function returning {title, svg, table} for the export menus

// ---------------------------------------------------------------- small helpers
const info = (k) => `<button class="info" type="button" data-info="${k}" aria-label="About: ${esc(INFO[k][0])}">i</button>`;
const opts = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${esc(k)}"${k === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('');
const sel = (id, label, o, v, inf = '', dis = false) => `<label class="dd"><span class="dd-l">${label} ${inf ? info(inf) : ''}</span><select data-set="${id}"${dis ? ' disabled' : ''}>${opts(o, v)}</select></label>`;
const seg = (id, o, v, label) => `<div class="seg" role="group" aria-label="${label}">${Object.entries(o).map(([k, l]) => `<button type="button" data-seg="${id}" data-v="${k}" class="${k === String(v) ? 'on' : ''}" aria-pressed="${k === String(v)}">${l}</button>`).join('')}</div>`;
const menu = (id, img = true) => `<details class="menu"><summary>Export</summary><div class="menu-list">${img ? `<button data-ex="${id}:png">Chart as PNG</button><button data-ex="${id}:svg">Chart as SVG</button>` : ''}<button data-ex="${id}:csv">Data as CSV</button><button data-ex="${id}:xlsx">Data as Excel (XLSX)</button></div></details>`;
const u = (m) => (m === 'R' ? '%' : ' °C'), val = (v, m) => (v === v && v != null ? f1(v) + u(m) : 'N/A');
const iso = (t) => new Date(t).toISOString().slice(0, 10), isoT = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
const dayIx = (s) => Math.round((Date.parse(s + 'T00:00:00Z') - ds.t0) / DAY);
const toast = (m) => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2600); };
const pct = (a, b) => (b ? a / b * 100 : NaN), covTxt = (a, b) => (b ? Math.round(pct(a, b)) + '%' : 'N/A');
const durTxt = (h) => (h >= 48 ? `${Math.floor(h / 24)} d ${f1(h % 24).replace('.0', '')} h` : `${f1(h).replace('.0', '')} h`);

// ---------------------------------------------------------------- period, reference, groups
function computeRange() {
  const last = ds.days - 1, now = new Date(ds.lastT), y = now.getUTCFullYear(), m = now.getUTCMonth(), ix = (t) => Math.round((t - ds.t0) / DAY);
  let a, b = last;
  if (st.preset === 'today') a = last; else if (st.preset === '7d') a = last - 6; else if (st.preset === '30d') a = last - 29;
  else if (st.preset === 'month') a = ix(Date.UTC(y, m, 1)); else if (st.preset === 'prev') { a = ix(Date.UTC(y, m - 1, 1)); b = ix(Date.UTC(y, m, 1)) - 1; }
  else if (st.preset === 'custom') { a = dayIx(st.from); b = dayIx(st.to); } else a = 0;
  if (a !== a) a = last - 6; if (b !== b) b = last;
  b = Math.min(last, Math.max(0, b)); a = Math.min(b, Math.max(0, a));
  R = C.makeRange(ds, a, b, st.hours ? st.hours.split('-').map(Number) : null);
  st.from = iso(ds.t0 + a * DAY); st.to = iso(ds.t0 + b * DAY);
}
const periodTxt = () => `${fDate(ds.t0 + R.d0 * DAY)} to ${fDate(ds.t0 + R.d1 * DAY)}`;
const hoursTxt = () => (st.hours ? st.hours.split('-').map((h) => String(h).padStart(2, '0') + ':00').join(' to ') : 'All hours');
const onsite = () => outdoor.filter((s) => ds.grids.has(s.id));
function reference() {
  if (st.ref === 'onsite') { const o = onsite(); return { grid: C.group(ds, o.map((s) => s.id)), name: o.length ? `On-site outdoor sensor ${o.map((s) => s.id).join(', ')}` : 'On-site outdoor sensor' }; }
  return { grid: ds.surat, name: ds.surat ? ds.meta.refName : `${cfg.city} weather station (not connected)` };
}
const refShort = () => (st.ref === 'onsite' ? 'On-site outdoor' : cfg.city);
const refLine = () => (st.ref === 'onsite' ? 'Outdoor: on-site sensor' : `Outdoor: ${cfg.city}`);
const chosen = () => { const x = indoor.filter((s) => st.sel.includes(s.key)); return x.length ? x : indoor; };
const ids = (l) => l.map((s) => s.id).filter(Boolean);
const indoorMean = () => C.group(ds, ids(indoor));

function groups() {
  const l = chosen(), mk = (k, f) => uniq(l.map(f)).map((n) => { const m = l.filter((s) => f(s) === n); return { key: k + n, name: n, sub: `${ids(m).length} sensor${ids(m).length === 1 ? '' : 's'}${k === 'p:' ? ' · ' + uniq(m.map((s) => s.floor)).join(', ') + ' floor' : ''}`, count: ids(m).length, grid: C.group(ds, ids(m)) }; });
  const g = st.grp === 'process' ? mk('p:', (s) => s.process) : st.grp === 'floor' ? mk('f:', (s) => s.place)
    : l.map((s) => ({ key: s.key, name: s.label, sub: `${s.id || 'No device ID'} · ${s.place}`, count: s.id ? 1 : 0, grid: C.group(ds, s.id ? [s.id] : []) }));
  if (st.showRef) { const r = reference(); g.push({ key: 'ref', name: refLine(), sub: ds.meta.demo && st.ref !== 'onsite' ? 'Demo reference' : r.name, count: st.ref === 'onsite' ? onsite().length : 1, grid: r.grid, ref: true }); }
  return g;
}

function meta(extra = []) {
  const r = reference(), live = indoor.filter((s) => ds.grids.has(s.id)), e = C.expected(R), v = live.reduce((n, s) => n + C.values(ds.grids.get(s.id).E, R).length, 0);
  return [
    ...(ds.meta.demo ? [['WARNING', 'DEMO DATA. Invented values, not measurements.']] : []),
    ['Dashboard', `Indoor Heat Monitoring, ${cfg.unit}`], ['Period (inclusive)', periodTxt()], ['Hours', hoursTxt()], ['Time zone', 'India Standard Time (UTC+05:30)'],
    ['Units', 'Temperature °C; relative humidity %; EHI °C'], ['Sampling grid', `${ds.dt} minutes`], ['Indoor coverage', covTxt(v, e * ids(indoor).length)],
    ['Data source', ds.meta.source], ['Outdoor reference', r.grid ? r.name : 'N/A'], ['EHI method', 'Extended Heat Index of Lu and Romps, calculated per reading and then aggregated'],
    ...(cfg.bandsApproved ? [] : [['EHI bands and threshold', 'Proposed values, pending approval. Not a safety limit']]), ...extra, ['Exported', fDT(nowIST()) + ' IST'],
  ];
}
const bandNames = () => { const e = cfg.bandEdges; return [`Band 1: below ${e[0]} °C`, ...e.slice(1).map((x, i) => `Band ${i + 2}: ${e[i]} to under ${x} °C`), `Band ${e.length + 1}: ${e[e.length - 1]} °C and above`]; };
const bandOf = (v) => { let k = 0; while (k < cfg.bandEdges.length && v >= cfg.bandEdges[k]) k++; return k; };
const bandLegend = (nd) => `<div class="legend">${bandNames().map((n, i) => `<span><i style="background:${G.BAND_COLORS[i]}"></i>${n}</span>`).join('')}${nd ? `<span><i style="background:${G.NODATA}"></i>No or too little data</span>` : ''}${cfg.bandsApproved ? '' : '<span class="badge dl">Proposed bands</span>'}</div>`;
const slug = (s) => `${cfg.slug}_${s}_${st.from}_${st.to}${ds.meta.demo ? '_DEMO' : ''}`;
const fr = (title, parts, w, legend = [], extra = []) => G.framed({ title: `${cfg.unit}: ${title}`, w, parts, legend, demo: ds.meta.demo, lines: [`${periodTxt()} · ${hoursTxt()} · IST${extra.length ? ' · ' + extra.join(' · ') : ''}`, `Source: ${ds.meta.source}. Outdoor reference: ${reference().grid ? reference().name : 'N/A'}. EHI: Lu and Romps.`] });

// ---------------------------------------------------------------- filter bar
function renderFilters() {
  const max = iso(ds.t0 + (ds.days - 1) * DAY), min = iso(ds.t0), h = st.hours ? st.hours.split('-') : ['', ''];
  const hrs = (v, n) => Array.from({ length: 24 }, (_, i) => i + n).map((i) => `<option value="${i}"${String(i) === v ? ' selected' : ''}>${String(i).padStart(2, '0')}:00</option>`).join('');
  $('#filters').innerHTML = `<div class="fl-in">
    ${sel('preset', 'Date range', { today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days', month: 'Current month', prev: 'Previous month', all: 'All available data', custom: 'Custom dates' }, st.preset, 'dates')}
    <label class="dd"><span class="dd-l">From</span><input class="in" type="date" data-date="from" min="${min}" max="${max}" value="${st.from}"></label>
    <label class="dd"><span class="dd-l">To</span><input class="in" type="date" data-date="to" min="${min}" max="${max}" value="${st.to}"></label>
    <label class="dd"><span class="dd-l">Hours ${info('hours')}</span><select data-hours="mode"><option value="">All hours</option><option value="c"${st.hours ? ' selected' : ''}>Custom window</option></select></label>
    ${st.hours ? `<label class="dd"><span class="dd-l">Start</span><select data-hours="a">${hrs(h[0], 0)}</select></label><label class="dd"><span class="dd-l">End</span><select data-hours="b">${hrs(h[1], 1)}</select></label>` : ''}
    ${sel('ref', 'Outdoor reference', { surat: `${cfg.city} weather station`, ...(outdoor.length ? { onsite: 'On-site outdoor sensor' } : {}) }, st.ref, 'ref')}
    <div class="fl-end"><button class="btn-line" data-go="exp">Export</button><button class="btn-line" data-go="method">Methodology</button></div></div>
    <div class="fl-stat" id="fl-stat"></div>`;
  const live = ids(indoor).length, v = indoor.reduce((n, s) => n + (ds.grids.has(s.id) ? C.values(ds.grids.get(s.id).E, R).length : 0), 0);
  $('#fl-stat').innerHTML = `<span>Showing <b>${periodTxt()}</b>, ${hoursTxt().toLowerCase()}, IST</span><span>Latest reading <b>${fDT(ds.meta.latest || ds.lastT)}</b></span><span>Page data refreshed <b>${ds.meta.refreshed ? fDT(ds.meta.refreshed) : 'N/A'}</b></span><span>Valid coverage <b>${covTxt(v, C.expected(R) * live)}</b> ${info('coverage')}</span>`;
}

// ---------------------------------------------------------------- tab 1: overview
function renderOverview() {
  const el = $('#page-overview'), ref = reference(), IN = indoorMean(), exp = C.expected(R), minC = cfg.minCoverage;
  const tile = (m, out) => {
    let v = NaN, n = 0;
    if (!out && IN) { const a = C.values(IN[m], R); n = a.length; v = n / exp >= minC ? C.stat(a, 'mean') : NaN; }
    if (out && ref.grid && IN) { const [a] = C.matched(ref.grid[m], IN[m], R); n = a.length; v = n / exp >= minC ? C.stat(a, 'mean') : NaN; }
    const name = `${out ? refShort() : 'Indoor'} ${m === 'T' ? 'temperature' : m === 'R' ? 'RH' : 'EHI'}`;
    const tip = `${name}\n${periodTxt()}, ${hoursTxt().toLowerCase()} IST\n${out ? 'Mean of the reference, over intervals where the indoor mean is also valid' : 'Equal-weight mean of indoor sensors per interval, then averaged over time'}\n${nInt(n)} of ${nInt(exp)} intervals of ${ds.dt} min valid (${covTxt(n, exp)})\nSource: ${out ? ref.name : ds.meta.source}`;
    return `<div class="kpi${out ? ' out' : ''}" tabindex="0" data-tip="${esc(tip)}"><div class="k">${name} ${m === 'T' ? info(out ? 'outdoor' : 'indoor') : ''}</div><div class="v">${f1(v)}<small>${v === v ? u(m).trim() : ''}</small></div><div class="c">Average · ${covTxt(n, exp)} coverage</div></div>`;
  };
  const blds = uniq(indoor.map((s) => s.building)).sort();
  el.innerHTML = `<div class="kpi-row">${['T', 'R', 'E'].map((m) => tile(m, false)).join('')}${['T', 'R', 'E'].map((m) => tile(m, true)).join('')}</div>
  <p class="sub">Outdoor reference: <b>${esc(ref.name)}</b>${ref.grid ? '' : '. Shown as N/A until station data is connected'}.</p>
  <div class="two"><section class="card" id="matrix"><div class="card-head"><h2>Floor-wise heat matrix ${info('matrix')}</h2><div class="tools">
    ${sel('mstat', 'Value shown', { mean: 'Mean', min: 'Minimum', max: 'Maximum', p95: 'P95', latest: 'Latest in period' }, st.mstat, 'matstat')}
    ${multiBuilding ? sel('bld', 'Building', { '': 'All buildings', ...Object.fromEntries(blds.map((b) => [b, b])) }, st.bld) : ''}${menu('matrix')}</div></div>
    ${st.mstat === 'mean' ? '' : '<p class="sub">Temperature, RH and EHI are each summarised separately, so they may come from different times.</p>'}
    <div id="floors"></div>${bandLegend(true)}</section>
  <section class="card"><div class="card-head"><h2>Key observations ${info('obs')}</h2>${menu('obs', false)}</div>
    <label class="dd" style="max-width:220px;margin-bottom:12px"><span class="dd-l">EHI threshold, °C ${info('thr')}</span><input class="in" type="number" min="20" max="90" step="0.5" data-thr value="${st.thr}"></label>
    <div id="obs"></div></section></div>`;
  const rows = tileRows();
  $('#floors').innerHTML = rows.map((f) => `<div class="floor"><div class="floor-t">${esc(f.floor)} <span>${esc(f.building || '')}</span></div><div class="tiles">${f.tiles.map((t) => {
    const s = t.s, k = t.ok ? bandOf(t.E) : 0;
    return `<button class="tile${t.ok ? '' : ' none'}" data-sensor="${s.key}" style="background:${G.BAND_COLORS[k]};color:${G.BAND_TEXT[k]}"><b>${esc(s.label)}</b><span class="id">${s.id || 'No device ID'}</span>${t.ok ? `<span class="tr">T ${val(t.T, 'T')}<br>RH ${val(t.R, 'R')}</span><span class="e">EHI ${val(t.E, 'E')}</span>` : `<span class="st">${t.why}</span>`}</button>`;
  }).join('')}</div></div>`).join('');
  $('#obs').innerHTML = obsRows().map((o, i) => `<div class="obs${i === 5 ? ' teal' : ''}"><div class="t">${o.t}</div><div class="v">${o.v}</div><div class="d">${o.d}</div></div>`).join('');
  charts.matrix = () => {
    const w = 1000, cw = 158, pad = 8, per = Math.floor(w / (cw + pad)); let y = 0, b = '';
    const T = (x, yy, s, z, f, bold) => `<text x="${x}" y="${yy}" font-family="${G.FONT}" font-size="${z}" fill="${f}"${bold ? ' font-weight="700"' : ''}>${esc(s)}</text>`, cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
    for (const f of rows) { b += T(0, (y += 18), `${f.floor} ${f.building || ''}`, 12, G.INK, 1); y += 8; f.tiles.forEach((t, i) => { const x = (i % per) * (cw + pad), yy = y + Math.floor(i / per) * 92, k = t.ok ? bandOf(t.E) : 0, c = t.ok ? G.BAND_TEXT[k] : G.INK; b += `<rect x="${x}" y="${yy}" width="${cw}" height="84" rx="5" fill="${t.ok ? G.BAND_COLORS[k] : G.NODATA}"/>` + T(x + 9, yy + 18, cut(t.s.label, 23), 11.5, c, 1) + T(x + 9, yy + 32, t.s.id || 'No device ID', 10, c) + (t.ok ? T(x + 9, yy + 52, `T ${val(t.T, 'T')}  RH ${val(t.R, 'R')}`, 10.5, c) + T(x + 9, yy + 72, `EHI ${val(t.E, 'E')}`, 15, c, 1) : T(x + 9, yy + 62, t.why, 11, c, 1)); }); y += Math.ceil(f.tiles.length / per) * 92 + 6; }
    const lab = { ...STATS, latest: 'Latest' }[st.mstat];
    return { name: 'heat-matrix', svg: () => fr(`Floor-wise heat matrix (${lab})`, [{ body: b, h: y }], w, [...bandNames().map((n, i) => ({ name: n, color: G.BAND_COLORS[i] })), { name: 'No or too little data', color: G.NODATA }]), meta: [['Statistic', lab + ', each metric summarised independently']],
      table: { head: ['Sensor ID', 'Location', 'Process', 'Building', 'Floor', 'Temperature (°C)', 'RH (%)', 'EHI (°C)', 'Coverage (%)', 'Note'], rows: rows.flatMap((f) => f.tiles.map((t) => [t.s.id || 'N/A', t.s.label, t.s.process, t.s.building, t.s.floor, ...(t.ok ? ['T', 'R', 'E'].map((m) => +t[m].toFixed(2)) : [null, null, null]), t.cov === t.cov ? +(t.cov * 100).toFixed(1) : null, t.ok ? '' : t.why])) } };
  };
  charts.obs = () => ({ name: 'key-observations', meta: [['EHI threshold', st.thr + ' °C']], table: { head: ['Observation', 'Value', 'Details'], rows: obsRows().map((o) => [o.t, o.v, o.d.replace(/<br>/g, '; ').replace(/<[^>]+>/g, '')].map((x) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&'))) } });
}
function tileInfo(s, name = st.mstat) {
  const g = ds.grids.get(s.id), e = C.expected(R);
  if (!s.id) return { s, ok: false, why: 'No device ID', cov: NaN };
  if (!g) return { s, ok: false, why: 'No data received', cov: 0 };
  const v = C.values(g.E, R), cov = e ? v.length / e : NaN;
  if (!v.length) return { s, ok: false, why: 'No data in period', cov: 0 };
  if (cov < cfg.minCoverage) return { s, ok: false, why: `Too little data (${Math.round(cov * 100)}%)`, cov };
  return { s, ok: true, cov, E: C.stat(v, name), T: C.stat(C.values(g.T, R), name), R: C.stat(C.values(g.R, R), name) };
}
function tileRows() {
  const l = indoor.filter((s) => !st.bld || s.building === st.bld);
  return places.map((p) => { const m = l.filter((s) => s.place === p); return m.length && { floor: m[0].floorName, building: multiBuilding ? m[0].building : '', tiles: m.map((s) => tileInfo(s)) }; }).filter(Boolean);
}
function obsRows() {
  const ref = reference(), o = C.observations(ds, R, indoor, ref.grid, st.thr, cfg.minCoverage), where = (s) => `${esc(s.label)} (${s.id}), ${esc(s.place)}`;
  const mx = (t, k) => { const x = o['max' + k]; return x ? { t, v: val(x.v, k), d: `${where(x.s)}<br>${fDT(x.t)}` } : { t, v: 'N/A', d: 'No valid readings in this period.' }; };
  return [mx('Highest temperature', 'T'), mx('Highest relative humidity', 'R'), mx('Highest EHI', 'E'),
    o.run ? { t: `Longest time at or above ${st.thr} °C EHI`, v: durTxt(o.run.hours), d: `${where(o.run.s)}<br>${fDT(o.run.from)} to ${fDT(o.run.to)}` } : { t: `Longest time at or above ${st.thr} °C EHI`, v: 'None', d: 'No valid reading reached this value.' },
    { t: 'Largest increase in mean EHI from the previous period', ...(!o.rise ? { v: 'N/A', d: 'Not enough data in the equal-length period before this one.' } : { v: o.rise.d > 0 ? `+${f1(o.rise.d)} °C` : 'None', d: `${o.rise.d > 0 ? '' : 'Mean EHI did not rise at any location. Smallest fall:<br>'}${where(o.rise.s)}<br>${f1(o.rise.now)} °C now, ${f1(o.rise.was)} °C in ${fDate(o.prior.from)} to ${fDate(o.prior.to - 1)}` }) },
    o.gap ? { t: 'Largest indoor–outdoor EHI difference', v: `${o.gap.d >= 0 ? '+' : '−'}${f1(Math.abs(o.gap.d))} °C`, d: `${where(o.gap.s)}<br>${f1(o.gap.in)} °C indoors, ${f1(o.gap.out)} °C outdoors at matching times<br>Reference: ${esc(ref.name)}` } : { t: 'Largest indoor–outdoor EHI difference', v: 'N/A', d: `Reference data is missing or too sparse. Reference: ${esc(ref.name)}` }];
}
function openDrawer(key) {
  const s = byKey.get(key), g = ds.grids.get(s.id), d = $('#drawer'), t = tileInfo(s, 'mean'), rows = g ? ['T', 'R', 'E'].map((m) => [m, C.stats(C.values(g[m], R))]) : [];
  const obs = ds.obs.get(s.id), x = g && C.exceedance(ds, g.E, R, st.thr);
  d.innerHTML = `<button class="x" aria-label="Close">×</button><h2>${esc(s.label)}</h2><p class="sub">${s.id ? 'Sensor ' + s.id : 'No device ID in the sensor list'} · ${esc(s.process)}<br>${esc(s.place)}${s.note ? '<br>' + esc(s.note) : ''}</p>
  <p class="sub"><b>${periodTxt()}</b>, ${hoursTxt().toLowerCase()} · coverage ${covTxt(t.cov * 100, 100)}</p>
  ${rows.length && rows[0][1] ? `<table class="tbl"><thead><tr><th></th><th class="num">Temp. °C</th><th class="num">RH %</th><th class="num">EHI °C</th></tr></thead><tbody>${[['Minimum', 'min'], ['Mean', 'mean'], ['Median', 'median'], ['P95', 'p95'], ['Maximum', 'max']].map(([l, k]) => `<tr><td>${l}</td>${rows.map(([, v]) => `<td class="num">${f1(v[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>
  <p class="sub" style="margin-top:12px">At or above ${st.thr} °C EHI: <b>${f1(x.hours)} h</b> on ${x.days} day${x.days === 1 ? '' : 's'}${x.longest ? `, longest run ${durTxt(x.longest.hours)}` : ''}.<br>Latest valid reading: ${obs ? fDT(obs[obs.length - 1].t) : 'N/A'}</p>` : `<div class="empty">${t.why || 'No valid data'}</div>`}
  <div class="acts"><button class="btn-primary" data-open="temporal">See over time</button><button class="btn-ghost" data-open="severity">See distribution and severity</button></div>`;
  d.dataset.key = key; d.classList.add('open'); d.setAttribute('aria-hidden', 'false'); $('.x', d).focus();
}
const closeDrawer = () => { const d = $('#drawer'); d.classList.remove('open'); d.setAttribute('aria-hidden', 'true'); };

// ---------------------------------------------------------------- location picker (tabs 2, 3 and export)
function picker(id, list, empty) {
  const n = list.length, names = indoor.filter((s) => list.includes(s.key)).map((s) => s.label), sum = n === 0 ? empty : n === indoor.length ? `All indoor (${n})` : `${n} selected: ${names.join(', ')}`;
  const grp = (label, m) => `<label class="g"><input type="checkbox" data-pg="${m.map((s) => s.key).join()}"> ${esc(label)} <small>(${m.length})</small></label>`;
  return `<div class="dd"><span class="dd-l">Monitoring locations ${info('loc')}</span><details class="multi" data-pick="${id}"><summary title="${esc(names.join(', '))}">${esc(sum)}</summary><div class="multi-list">
    <input class="in" type="search" placeholder="Search location, process or sensor ID" aria-label="Search locations"><div class="row"><button class="btn-line" data-pall>Select all indoor</button><button class="btn-line" data-pnone>Clear all</button></div>
    <div class="grp">By process</div>${processes.map((p) => grp(p, indoor.filter((s) => s.process === p))).join('')}
    ${places.map((p) => { const m = indoor.filter((s) => s.place === p); return `<div class="grp">${esc(p)}</div>${grp('Whole floor area', m)}${m.map((s) => `<label class="s" data-q="${esc(`${s.label} ${s.process} ${s.id || ''} ${s.place}`.toLowerCase())}"><input type="checkbox" data-pk="${s.key}"${list.includes(s.key) ? ' checked' : ''}> <span>${esc(s.label)} <small>${s.id || 'no device ID'}</small></span></label>`).join('')}`; }).join('')}</div></details></div>`;
}
const pickList = (id) => (id === 'ex' ? ex.locs : st.sel);
function syncPicker(d) {
  const l = pickList(d.dataset.pick);
  $$('[data-pk]', d).forEach((c) => { c.checked = l.includes(c.dataset.pk); });
  $$('[data-pg]', d).forEach((c) => { const k = c.dataset.pg.split(','), n = k.filter((x) => l.includes(x)).length; c.checked = n === k.length; c.indeterminate = n > 0 && n < k.length; });
}
function setPick(d, list) {
  const id = d.dataset.pick; list = uniq(list);
  if (id === 'ex') ex.locs = list; else st.sel = list;
  syncPicker(d);
  const names = indoor.filter((s) => list.includes(s.key)).map((s) => s.label);
  $('summary', d).textContent = !list.length ? (id === 't' ? 'None: indoor mean and reference only' : 'All indoor') : list.length === indoor.length ? `All indoor (${list.length})` : `${list.length} selected: ${names.join(', ')}`;
  if (id === 't') drawLines(); if (id === 's') drawSeverity();
  if (id !== 'ex') writeHash();
}

// ---------------------------------------------------------------- tab 2: temporal
const RES = { auto: 'Auto', raw: 'Raw readings', hour: 'Hourly', day: 'Daily', week: 'Weekly', month: 'Monthly' };
const resOpts = () => ({ ...RES, ...(ds.meta.averaged ? { raw: `${ds.meta.averaged}-minute averages` } : {}) });
const resNow = () => (st.res === 'auto' ? C.autoRes(R.d1 - R.d0 + 1) : st.res);
function renderTemporal() {
  const prof = st.view === 'day';
  $('#page-temporal').innerHTML = `<section class="card"><div class="card-head"><h2>Conditions over time ${info('lines')}</h2>${seg('view', { time: 'Timeline', day: 'Typical 24-hour day' }, st.view, 'View')}</div>
    <div class="tools" style="margin-bottom:12px">${picker('t', st.sel, 'None: indoor mean and reference only')}${sel('res', 'Time interval', resOpts(), st.res, 'res', prof)}${sel('stat', 'Value type', STATS, st.stat, 'stat', !prof && resNow() === 'raw')}
    <label class="chk"><input type="checkbox" data-chk="mean"${st.mean ? ' checked' : ''}> Indoor mean</label><label class="chk"><input type="checkbox" data-chk="showRef"${st.showRef ? ' checked' : ''}> Outdoor reference</label>
    ${prof ? info('view') : `<div class="seg" role="group" aria-label="Drag action"><button data-drag="zoom">Zoom</button><button data-drag="pan">Pan</button></div><button class="btn-line" data-zoom="in" aria-label="Zoom in">+</button><button class="btn-line" data-zoom="out" aria-label="Zoom out">−</button><button class="btn-line" data-zoom="reset">Reset zoom</button>`}</div>
    <div class="legend" id="ln-leg"></div><p class="sub" id="ln-sub" style="margin:8px 0 0"></p>
    ${['T', 'R', 'E'].map((m) => `<div class="card-head" style="margin:14px 0 0"><h3 id="ln-t-${m}" style="margin:0"></h3>${menu('line' + m)}</div><div class="chart ln-c" id="ln-${m}"></div>`).join('')}</section>
  <section class="card"><details id="heat-d"${st.hopen ? ' open' : ''}><summary class="sum">Date and hour heat map</summary>
    <div class="card-head" style="margin-top:12px"><div class="tools">${sel('hloc', 'Location', { indoor: 'Indoor mean', ...Object.fromEntries(processes.map((p) => ['p:' + p, 'Process: ' + p])), ...Object.fromEntries(indoor.filter((s) => s.id).map((s) => [s.key, `${s.label} (${s.id})`])) }, st.hloc)}${sel('hmet', 'Metric', { E: 'EHI', T: 'Temperature', R: 'Relative humidity' }, st.hmet)}</div><div class="tools">${info('heat')}${menu('heat')}</div></div>
    <div id="heat"></div></details></section>`;
  $('#heat-d').addEventListener('toggle', (e) => { st.hopen = e.target.open ? 1 : 0; writeHash(); if (e.target.open) drawHeat(); });
  drawLines(); drawHeat();
}
function lineData() {
  const list = indoor.filter((s) => st.sel.includes(s.key)), out = [], ref = reference(), IN = indoorMean();
  if (st.mean && IN) out.push({ key: 'mean', name: 'Indoor mean', color: G.MEAN_COLOR, dash: '', width: 3, grid: IN });
  if (st.showRef) out.push({ key: 'ref', name: `${refLine()}${ref.grid ? '' : ' (N/A)'}`, color: G.REF_COLOR, dash: '9 5', width: 2.5, grid: ref.grid });
  for (const s of list) out.push({ key: s.key, name: `${s.label} (${s.id || 'no ID'})`, color: s.color, dash: s.dash, width: 1.8, grid: ds.grids.get(s.id) });
  const res = resNow(), prof = st.view === 'day', bs = prof ? null : C.bins(ds, R, res), xs = prof ? Array.from({ length: 24 }, (_, i) => i) : bs.map((b) => b.t);
  const nan = xs.map(() => NaN), stn = res === 'raw' && !prof ? 'mean' : st.stat;
  for (const s of out) { s.y = {}; s.band = {}; for (const m of 'TRE') { if (!s.grid) { s.y[m] = nan; continue; } if (prof) { const p = C.dayProfile(ds, s.grid[m], R, st.stat, cfg.minCoverage); s.y[m] = p.map((x) => x.y); s.band[m] = { lo: p.map((x) => x.lo), hi: p.map((x) => x.hi), color: '#F9C77D' }; } else s.y[m] = C.binSeries(s.grid[m], R, bs, stn, cfg.minCoverage); } }
  const step = { raw: ds.step, hour: HOUR, day: DAY, week: 7 * DAY, month: 28 * DAY }[res], x0 = xs[0], x1 = xs[xs.length - 1];
  return { series: out, xs, bs, res, prof, full: x0 === x1 ? [x0 - step / 2, x1 + step / 2] : [x0, x1] };
}
let L = null;
function drawLines(keep) {
  if (!keep) L = lineData();
  if (L.prof) zoom = null;
  const [x0, x1] = zoom || L.full, vis = L.series.filter((s) => !hidden.has(s.key)), stat = STATS[st.stat], rn = { raw: 'Raw', hour: 'Hourly', day: 'Daily', week: 'Weekly', month: 'Monthly' }[L.res];
  const lead = L.prof ? (vis.length ? vis[0] : null) : null;
  $('#ln-leg').innerHTML = L.series.map((s) => `<button class="ln${hidden.has(s.key) ? ' off' : ''}" data-ln="${s.key}" aria-pressed="${!hidden.has(s.key)}"><svg width="26" height="8"><line x1="0" x2="26" y1="4" y2="4" stroke="${s.color}" stroke-width="3" stroke-dasharray="${s.dash}"/></svg>${esc(s.name)}</button>`).join('') || 'Nothing selected. Pick a location, the indoor mean or the reference.';
  const head = (m) => (L.prof ? `Typical day, ${stat.toLowerCase()} ${METRICS[m].name === 'Extended Heat Index' ? 'EHI' : METRICS[m].name.toLowerCase()}` : L.res === 'raw' ? (ds.meta.averaged ? `${METRICS[m].short}, ${ds.meta.averaged}-minute averages` : `Raw ${m === 'E' ? 'EHI' : METRICS[m].name.toLowerCase()} readings`) : `${rn} ${stat.toLowerCase()} ${m === 'E' ? 'Extended Heat Index (EHI)' : METRICS[m].name.toLowerCase()}`) + ` (${METRICS[m].unit})`;
  $('#ln-sub').textContent = L.prof ? `Hours 00 to 23 across ${R.d1 - R.d0 + 1} day${R.d1 > R.d0 ? 's' : ''}.${lead ? ` Shaded area: lowest to highest reading, ${lead.name}.` : ''}` : zoom ? `Zoomed to ${fDT(x0)} to ${fDT(x1)}.` : L.res === 'raw' ? `Each point covers ${ds.dt} minutes.` : '';
  for (const m of 'TRE') {
    const box = $('#ln-' + m), mk = (w, id) => G.lineChart({ series: vis.map((s) => ({ ...s, y: s.y[m] })), xs: L.xs, x0, x1, metric: m, w, profile: L.prof, band: lead && lead.band[m], id });
    const c = mk(Math.max(300, box.clientWidth), 'clip' + m); box._c = c; box.innerHTML = G.svg(c.w, c.h, c.body, head(m)); box.classList.toggle('pan', dragMode === 'pan'); $('#ln-t-' + m).textContent = head(m);
    charts['line' + m] = () => ({ name: `${m === 'E' ? 'ehi' : m === 'T' ? 'temperature' : 'rh'}-${L.prof ? 'typical-day' : 'timeline'}`, svg: () => { const k = mk(1000, 'c'); return fr(head(m), [{ body: k.body, h: k.h }], 1000, vis.map((s) => ({ name: s.name, color: s.color, dash: s.dash, line: true })), zoom ? [`zoomed to ${fDT(x0)} – ${fDT(x1)}`] : []); },
      meta: [['Metric', `${METRICS[m].name} (${METRICS[m].unit})`], ['Time interval', L.prof ? 'Hour of day' : rn], ['Value type', L.res === 'raw' && !L.prof ? 'Reading' : stat], ['Locations', vis.map((s) => s.name).join('; ')]],
      table: { head: [L.prof ? 'Hour (IST)' : 'Interval start (IST)', ...vis.map((s) => `${s.name} (${METRICS[m].unit})`)], rows: L.xs.map((x, i) => [L.prof ? String(x).padStart(2, '0') + ':00' : isoT(x), ...vis.map((s) => (s.y[m][i] === s.y[m][i] ? +s.y[m][i].toFixed(2) : null))]) } });
  }
  $$('[data-drag]').forEach((b) => b.classList.toggle('on', b.dataset.drag === dragMode));
}
function setZoom(a, b) {
  const [f0, f1x] = L.full, min = Math.max(2 * (L.xs[1] - L.xs[0] || DAY), HOUR); let w = Math.max(min, b - a);
  if (w >= f1x - f0) zoom = null; else { const s = Math.min(Math.max(a, f0), f1x - w); zoom = [s, s + w]; }
  drawLines(true);
}
function lineHover(e) {
  const box = e.target.closest?.('.ln-c'); $$('.cross').forEach((c) => c.remove());
  if (!box || !L) return false;
  const c = box._c, r = box.getBoundingClientRect(), k = c.w / r.width, px = (e.clientX - r.left) * k, P = G.LINE_PAD;
  if (px < P.l - 6 || px > c.w - P.r + 6) { hideTip(); return true; }
  const [x0, x1] = zoom || L.full; let best = -1, bd = 1e9;
  L.xs.forEach((x, i) => { if (x < x0 || x > x1) return; const d = Math.abs(c.sx(x) - px); if (d < bd) { bd = d; best = i; } });
  if (best < 0) return true;
  $$('.ln-c').forEach((b) => { const l = document.createElement('div'); l.className = 'cross'; l.style.left = b._c.sx(L.xs[best]) * b.clientWidth / b._c.w + 'px'; b.append(l); });
  const m = box.id.slice(3), x = L.xs[best], when = L.prof ? `${String(x).padStart(2, '0')}:00 to ${String(x + 1).padStart(2, '0')}:00` : L.res === 'raw' || L.res === 'hour' ? fDT(x) : L.res === 'day' ? fDate(x) : L.res === 'week' ? `Week from ${fDate(x)}` : `Month from ${fDate(x)}`;
  showTip(`<b>${when}</b>${L.series.filter((s) => !hidden.has(s.key)).map((s) => `<div class="r"><span><i class="swatch" style="border-color:${s.color === G.INK ? '#fff' : s.color}"></i>${esc(s.name)}</span><em>${s.y[m][best] === s.y[m][best] ? val(s.y[m][best], m) : 'No data'}</em></div>`).join('')}`, e.clientX, e.clientY);
  return true;
}
function heatGrid() { return st.hloc === 'indoor' ? indoorMean() : st.hloc.startsWith('p:') ? C.group(ds, ids(indoor.filter((s) => s.process === st.hloc.slice(2)))) : ds.grids.get(st.hloc); }
const heatName = () => (st.hloc === 'indoor' ? 'Indoor mean' : st.hloc.startsWith('p:') ? st.hloc.slice(2) + ' (process mean)' : byKey.get(st.hloc)?.label + ` (${st.hloc})`);
function drawHeat() {
  const box = $('#heat'); if (!box || !st.hopen) return;
  const g = heatGrid(), m = st.hmet;
  if (!g) { box.innerHTML = '<div class="empty">No data for this location.</div>'; delete charts.heat; return; }
  const cells = C.dateHour(ds, g[m], R), tip = (c, h, v) => `${fDate(c.t)}, ${String(h).padStart(2, '0')}:00 to ${String(h + 1).padStart(2, '0')}:00\n${heatName()}\n${m === 'E' ? 'EHI' : METRICS[m].name}: ${v.v === v.v ? val(v.v, m) : v.e ? 'No valid data' : 'Outside the selected period or hours'}\nCoverage: ${covTxt(v.n, v.e)}`;
  const c = G.heatChart({ cells, metric: m, w: Math.max(280, box.clientWidth), tip }), H = G.HEAT[m];
  box.innerHTML = `<div class="heat-box"><div class="heat-scroll" tabindex="0" aria-label="Heat map, scroll sideways for more dates">${G.svg(c.w, c.h, c.body, `Hourly mean ${METRICS[m].short}, ${heatName()}`)}</div><div class="heat-axis">${G.svg(c.axisW - 2, c.h, c.axis)}</div></div>
    <div class="scale" aria-label="Colour scale">${H.colors.map((k, i) => `<div><i style="background:${k}"></i>${i ? H.stops[i - 1] : '&lt;' + H.stops[0]}</div>`).join('')}<div class="nd"><i style="background:${G.NODATA}"></i>No data</div></div><p class="sub" style="margin-top:6px">Hourly mean ${METRICS[m].short} in ${METRICS[m].unit}. Each number is the start of its colour step. The scale is the same for all dates and locations.${c.w > box.clientWidth + 4 ? ' Scroll sideways for more dates.' : ''}</p>`;
  charts.heat = () => ({ name: `heatmap-${m === 'E' ? 'ehi' : m === 'T' ? 'temperature' : 'rh'}`, svg: () => { const k = G.heatChart({ cells, metric: m, w: 1000, tip }); return fr(`Hourly mean ${METRICS[m].short} by date and hour: ${heatName()}`, [{ body: k.body, h: k.h }], Math.max(1000, k.w), [...H.colors.map((x, i) => ({ name: i ? (i < H.stops.length ? `${H.stops[i - 1]}–${H.stops[i]}` : `≥${H.stops[i - 1]}`) : `<${H.stops[0]}`, color: x })), { name: 'No data', color: G.NODATA }]); },
    meta: [['Location', heatName()], ['Metric', `Hourly mean ${METRICS[m].name} (${METRICS[m].unit})`]], table: { head: ['Date (IST)', 'Hour (IST)', `${METRICS[m].short} (${METRICS[m].unit})`, 'Coverage (%)'], rows: cells.flatMap((d) => d.col.map((v, h) => v.e && [iso(d.t), String(h).padStart(2, '0') + ':00', v.v === v.v ? +v.v.toFixed(2) : null, +pct(v.n, v.e).toFixed(1)]).filter(Boolean)) } });
}

// ---------------------------------------------------------------- tab 3: distribution and severity
function renderSeverity() {
  $('#page-severity').innerHTML = `<section class="card" style="padding-bottom:14px"><div class="tools">${picker('s', st.sel, 'All indoor')}${sel('grp', 'Group by', { process: 'Process', sensor: 'Sensor', floor: 'Floor and building' }, st.grp, 'group')}${sel('met', 'Metric', { E: 'EHI', T: 'Temperature', R: 'Relative humidity' }, st.met)}
    <label class="chk"><input type="checkbox" data-chk="showRef"${st.showRef ? ' checked' : ''}> Outdoor reference</label></div></section>
  <section class="card"><div class="card-head"><h2>Spread of values ${info('box')}</h2><div class="tools">${sel('bsort', 'Sort by', { median: 'Highest median', name: 'Name' }, st.bsort)}${menu('box')}</div></div><p class="sub" id="box-sub"></p><div class="chart" id="box"></div></section>
  <section class="card"><div class="card-head"><h2>Time in each EHI band ${info('bands')}</h2><div class="tools">${seg('smode', { pct: '% of valid time', hours: 'Hours' }, st.smode, 'Show')}${sel('ssort', 'Sort by', { band: 'Most time in top band', name: 'Name' }, st.ssort)}${menu('stack')}</div></div>${bandLegend()}<div class="chart" id="stack" style="margin-top:10px"></div></section>
  <section class="card"><details id="tbl-d"${st.topen ? ' open' : ''}><summary class="sum">Statistical summary table</summary><div class="card-head" style="margin-top:14px"><div class="tools"><label class="dd"><span class="dd-l">Search</span><input class="in" type="search" data-qt value="${esc(qT)}" placeholder="Location"></label><label class="chk"><input type="checkbox" data-cols${cols ? ' checked' : ''}> Show threshold columns (${st.thr} °C)</label></div><div class="tools">${info('table')}${menu('table', false)}</div></div><div id="tbl"></div></details></section>`;
  $('#tbl-d').addEventListener('toggle', (e) => { st.topen = e.target.open ? 1 : 0; writeHash(); });
  drawSeverity();
}
function drawSeverity() {
  const m = st.met, g = groups(), exp = C.expected(R), hrs = ds.dt / 60, name = m === 'E' ? 'EHI' : METRICS[m].name;
  const data = g.map((x) => { const v = x.grid ? C.values(x.grid[m], R) : [], s = C.stats(v); return { ...x, s, n: v.length }; });
  const by = (f) => (a, b) => (a.ref ? 1 : 0) - (b.ref ? 1 : 0) || f(a, b), nm = (a, b) => a.name.localeCompare(b.name);
  const box = [...data].sort(by(st.bsort === 'name' ? nm : (a, b) => (b.s?.median ?? -1e9) - (a.s?.median ?? -1e9)));
  const bRows = box.map((x) => ({ name: x.name, sub: x.sub, s: x.s, color: x.ref ? '#A6CAD0' : '#F9C77D', tip: x.s && `${x.name}\nMaximum ${val(x.s.max, m)}\nP95 ${val(x.s.p95, m)}\nQ3 ${val(x.s.q3, m)}\nMedian ${val(x.s.median, m)}\nQ1 ${val(x.s.q1, m)}\nMinimum ${val(x.s.min, m)}\n${nInt(x.n)} valid intervals, ${covTxt(x.n, exp)} coverage` }));
  $('#box-sub').textContent = `${name} (${METRICS[m].unit}). Box: Q1 to Q3. Dark line: median. Whiskers: minimum and maximum.`;
  const el = $('#box'), bc = G.boxChart({ rows: bRows, metric: m, w: Math.max(300, el.clientWidth) }); el.innerHTML = G.svg(bc.w, bc.h, bc.body, `Box plot of ${name}`);
  const grpName = { process: 'process', sensor: 'sensor', floor: 'floor and building' }[st.grp], locMeta = [['Grouping', grpName], ['Locations', st.sel.length && st.sel.length < indoor.length ? chosen().map((s) => `${s.label} (${s.id || 'no ID'})`).join('; ') : 'All indoor'], ['Group rule', 'Equal-weight mean of sensors in each interval, then statistics over time']];
  const statCols = [['Minimum', 'min'], ['Mean', 'mean'], ['Q1', 'q1'], ['Median', 'median'], ['Q3', 'q3'], ['P95', 'p95'], ['Maximum', 'max'], ['Std. dev.', 'sd']];
  charts.box = () => ({ name: `boxplot-${m}`, svg: () => { const k = G.boxChart({ rows: bRows, metric: m, w: 1000 }); return fr(`${name} by ${grpName}`, [{ body: k.body, h: k.h }], 1000, [], ['whiskers show minimum and maximum']); }, meta: [['Metric', `${name} (${METRICS[m].unit})`], ...locMeta], table: { head: ['Location', ...statCols.map((c) => c[0]), 'Valid intervals', 'Coverage (%)'], rows: box.map((x) => [x.name, ...statCols.map(([, k]) => (x.s ? +x.s[k].toFixed(2) : null)), x.n, +pct(x.n, exp).toFixed(1)]) } });

  const names = bandNames(), bands = g.map((x) => { const v = x.grid ? C.values(x.grid.E, R) : [], c = C.bandCounts(v, cfg.bandEdges).map((n) => n * hrs), total = v.length * hrs; return { ...x, parts: c, total, tips: c.map((h, k) => `${x.name}\n${names[k]}\n${f1(h)} h, ${f1(pct(h, total))}% of valid time\n${f1(total)} valid monitored hours, ${covTxt(v.length, exp)} coverage`), cov: pct(v.length, exp) }; });
  const share = (x) => (x.total ? x.parts.reduceRight((s, h) => s * 1000 + Math.round(h / x.total * 999), 0) : -1);
  bands.sort(by(st.ssort === 'name' ? nm : (a, b) => share(b) - share(a)));
  const sEl = $('#stack'), sc = G.stackChart({ rows: bands, mode: st.smode, w: Math.max(300, sEl.clientWidth) }); sEl.innerHTML = G.svg(sc.w, sc.h, sc.body, 'Time in EHI bands');
  charts.stack = () => ({ name: 'ehi-bands', svg: () => { const k = G.stackChart({ rows: bands, mode: st.smode, w: 1000 }); return fr(`Time in each EHI band by ${grpName}`, [{ body: k.body, h: k.h }], 1000, names.map((n, i) => ({ name: n, color: G.BAND_COLORS[i] })), [st.smode === 'pct' ? '% of valid monitored time' : 'valid monitored hours', 'not worker exposure']); }, meta: locMeta, table: { head: ['Location', ...names.flatMap((n) => [`${n} (hours)`, `${n} (%)`]), 'Valid monitored hours', 'Coverage (%)'], rows: bands.map((x) => [x.name, ...x.parts.flatMap((h) => [+h.toFixed(2), x.total ? +pct(h, x.total).toFixed(2) : null]), +x.total.toFixed(2), +x.cov.toFixed(1)]) } });
  drawTable(data, m, exp, hrs, statCols, locMeta);
}
let tableArgs;
function drawTable(...a) {
  if (a.length) tableArgs = a;
  const [data, m, exp, hrs, statCols, locMeta] = tableArgs, unit = METRICS[m].unit;
  const C0 = [['Location', 'name', (x) => x.name], ['Sensors', 'count', (x) => x.count], ...statCols.map(([l, k]) => [`${l} (${unit})`, k, (x) => (x.s ? x.s[k] : NaN), 1]), ['Valid hours', 'hrs', (x) => x.n * hrs, 1], ['Coverage %', 'cov', (x) => pct(x.n, exp), 1]];
  if (cols) { for (const x of data) x.ex = x.grid && x.n ? C.exceedance(ds, x.grid.E, R, st.thr) : null; C0.push([`Hours ≥ ${st.thr} °C EHI`, 'xh', (x) => (x.ex ? x.ex.hours : NaN), 1], ['Longest episode (h)', 'xl', (x) => (x.ex ? x.ex.longest?.hours ?? 0 : NaN), 1], [`Days ≥ ${st.thr} °C EHI`, 'xd', (x) => (x.ex ? x.ex.days : NaN), 0]); }
  const c = C0.find((k) => k[1] === sortT.k) || C0[3], key = (v) => (typeof v === 'number' && v !== v ? -1e12 : v);
  const rows = data.filter((x) => `${x.name} ${x.sub}`.toLowerCase().includes(qT.toLowerCase())).sort((x, y) => { const p = key(c[2](x)), q = key(c[2](y)); return (typeof p === 'string' ? p.localeCompare(q) : p - q) * sortT.d; });
  const cell = (k, v) => (typeof v === 'number' ? (v === v ? (k[3] ? v.toFixed(1) : v) : 'N/A') : esc(v));
  $('#tbl').innerHTML = `<div class="tbl-wrap"><table class="tbl"><thead><tr>${C0.map((k, i) => `<th class="${i ? 'num' : ''}" aria-sort="${k[1] === sortT.k ? (sortT.d > 0 ? 'ascending' : 'descending') : 'none'}"><button data-sortt="${k[1]}">${esc(k[0])}${k[1] === sortT.k ? (sortT.d > 0 ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}</tr></thead><tbody>${rows.map((x) => `<tr>${C0.map((k, i) => `<td class="${i ? 'num' : ''}">${cell(k, k[2](x))}${i ? '' : `<small>${esc(x.sub)}</small>`}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${C0.length}">No location matches.</td></tr>`}</tbody></table></div>`;
  charts.table = () => ({ name: `summary-${m}`, meta: [['Metric', `${METRICS[m].name} (${unit})`], ...locMeta], table: { head: C0.map((k) => k[0]), rows: rows.map((x) => C0.map((k) => { const v = k[2](x); return typeof v === 'number' && v === v ? +v.toFixed(2) : v; })) } });
}

// ---------------------------------------------------------------- tab 4: sensors, methodology, export
function statusOf(s) {
  if (ds.meta.demo || !s.id) return 'Unknown';
  const fed = ds.status.get(s.id); if (fed) return fed;
  const o = ds.obs.get(s.id);
  if (!cfg.offlineAfterHours || !o) return 'Unknown';
  return nowIST() - o[o.length - 1].t > cfg.offlineAfterHours * HOUR ? 'Offline' : 'Online';
}
const regRows = () => S.map((s) => { const o = ds.meta.demo ? null : ds.obs.get(s.id); return { ...s, start: s.installed ? Date.parse(s.installed + 'T00:00:00Z') : o ? o[0].t : NaN, last: o ? o[o.length - 1].t : NaN, status: statusOf(s) }; });
function renderSensors() {
  const max = iso(ds.t0 + (ds.days - 1) * DAY), min = iso(ds.t0);
  $('#page-sensors').innerHTML = `<section class="card"><div class="card-head"><h2>Sensor register ${info('register')}</h2><div class="tools"><label class="dd"><span class="dd-l">Search</span><input class="in" type="search" data-qr placeholder="Sensor ID, serial no. or location" value="${esc(qR)}"></label>
    <label class="dd"><span class="dd-l">Floor</span><select data-fr>${opts({ '': 'All floors', ...Object.fromEntries(uniq(S.map((s) => s.place)).map((p) => [p, p])) }, fR)}</select></label><label class="dd"><span class="dd-l">Status</span><select data-sr>${opts({ '': 'All', ...Object.fromEntries(uniq(regRows().map((r) => r.status)).map((p) => [p, p])) }, sR)}</select></label>${menu('register', false)}</div></div>
    ${ds.meta.demo ? '<p class="sub">Start date and latest reading stay blank until the real sensor feed is connected.</p>' : ''}<div id="reg"></div></section>
  <section class="card" id="method"><h2 style="margin-bottom:12px">Methodology</h2>${methodHTML(cfg, ds, bandLegend())}</section>
  <section class="card" id="exp"><div class="card-head"><h2>Export data ${info('export')}</h2></div><div class="form">
    <label class="dd"><span class="dd-l">From</span><input class="in" type="date" data-ef="from" min="${min}" max="${max}" value="${ex.from}"></label><label class="dd"><span class="dd-l">To</span><input class="in" type="date" data-ef="to" min="${min}" max="${max}" value="${ex.to}"></label>
    ${picker('ex', ex.locs, 'All indoor')}
    <label class="dd"><span class="dd-l">Data type</span><select data-ef="type">${opts({ raw: ds.meta.averaged ? `T, RH and EHI, ${ds.meta.averaged}-minute averages` : 'Raw T, RH and EHI', agg: 'Aggregated by time interval', sum: 'Summary statistics', reg: 'Sensor register' }, ex.type)}</select></label>
    ${ex.type === 'agg' ? `<label class="dd"><span class="dd-l">Time interval</span><select data-ef="res">${opts({ hour: 'Hourly', day: 'Daily', week: 'Weekly', month: 'Monthly' }, ex.res)}</select></label><label class="dd"><span class="dd-l">Value type</span><select data-ef="stat">${opts(STATS, ex.stat)}</select></label>` : ''}
    <label class="dd"><span class="dd-l">Format</span><select data-ef="fmt">${opts({ csv: 'CSV', xlsx: 'Excel (XLSX)' }, ex.fmt)}</select></label><button class="btn-primary" data-download style="min-height:37px">Download</button></div><p class="sub" style="margin-top:10px">The hours filter (${hoursTxt().toLowerCase()}) also applies to downloads. The on-site outdoor sensor is added when all indoor locations are selected.</p></section>
  <section class="card"><div class="card-head"><h2>Load your own readings ${info('import')}</h2></div><div class="drop"><p style="margin-top:0">Try the dashboard with a sensor export. The file stays in this browser and is forgotten when you reload the page.</p>
    <div class="form"><label class="dd"><span class="dd-l">Sensor readings (CSV)</span><input type="file" accept=".csv,text/csv" id="f-in"></label><label class="dd"><span class="dd-l">${cfg.city} weather station (CSV, optional)</span><input type="file" accept=".csv,text/csv" id="f-ref"></label><button class="btn-primary" data-load style="min-height:37px">Load files</button></div><p id="f-msg" class="err" role="alert"></p></div></section>`;
  drawReg();
}
function drawReg() {
  const H = [['Serial no.', 'i'], ['Sensor ID', 'id'], ['Location', 'label'], ['Process', 'process'], ['Building', 'building'], ['Floor', 'floor'], ['Type', 'outdoor'], ['Start date', 'start'], ['Latest valid reading', 'last'], ['Status', 'status']], k = sortR.k;
  const v = (r) => (k === 'floor' ? FLOORS.indexOf(r.floor) : typeof r[k] === 'number' ? (r[k] === r[k] ? r[k] : -1) : String(r[k] || ''));
  const rows = regRows().filter((r) => (!fR || r.place === fR) && (!sR || r.status === sR) && `${r.id || ''} ${r.no} ${r.label} ${r.process} ${r.place}`.toLowerCase().includes(qR.toLowerCase())).sort((a, b) => { const p = v(a), q = v(b); return (typeof p === 'string' ? p.localeCompare(q) : p - q) * sortR.d; });
  $('#reg').innerHTML = `<div class="tbl-wrap"><table class="tbl"><thead><tr>${H.map(([l, c]) => `<th aria-sort="${c === k ? (sortR.d > 0 ? 'ascending' : 'descending') : 'none'}"><button data-sortr="${c}">${l}${c === k ? (sortR.d > 0 ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.no)}</td><td><b>${r.id || 'Not listed'}</b></td><td>${esc(r.label)}${r.note ? `<small>${esc(r.note)}</small>` : ''}</td><td>${esc(r.process)}</td><td>${esc(r.building || '–')}</td><td>${r.floor}</td><td>${r.outdoor ? 'Outdoor' : 'Indoor'}</td><td>${r.start === r.start ? fDate(r.start) : '–'}</td><td>${r.last === r.last ? fDT(r.last) : '–'}</td><td><span class="badge ${/^(online|ok)$/i.test(r.status) ? 'on' : /off/i.test(r.status) ? 'off' : ''}">${esc(r.status)}</span></td></tr>`).join('') || '<tr><td colspan="10">No sensor matches.</td></tr>'}</tbody></table></div><p class="sub" style="margin:10px 0 0">${rows.length} of ${S.length} sensors</p>`;
  charts.register = () => ({ name: 'sensor-register', meta: [], table: regTable(rows) });
}
const regTable = (rows) => ({ head: ['Serial no.', 'Sensor ID', 'Location', 'Process', 'Building', 'Floor', 'Type', 'Start date (IST)', 'Latest valid reading (IST)', 'Status', 'Note'], rows: rows.map((r) => [r.no, r.id || 'N/A', r.label, r.process, r.building || 'N/A', r.floor, r.outdoor ? 'Outdoor' : 'Indoor', r.start === r.start ? iso(r.start) : null, r.last === r.last ? isoT(r.last) : null, r.status, r.note || '']) });
function download() {
  const a = Math.max(0, dayIx(ex.from)), b = Math.min(ds.days - 1, dayIx(ex.to));
  if (!(a <= b)) return toast('Pick a start date before the end date');
  const keep = [R, st.from, st.to]; R = C.makeRange(ds, a, b, R.hours); st.from = ex.from; st.to = ex.to;
  const all = !ex.locs.length || ex.locs.length === indoor.length, list = (all ? S : indoor.filter((s) => ex.locs.includes(s.key))).filter((s) => ds.grids.has(s.id)), exp = C.expected(R), r2 = (v) => (v === v ? +v.toFixed(2) : null);
  let t, name, extra = [['Locations', all ? 'All' : list.map((s) => `${s.label} (${s.id})`).join('; ')]];
  const who = (s) => [s.id, s.label, s.process, s.building || 'N/A', s.floor, s.outdoor ? 'Outdoor' : 'Indoor'], wh = ['Sensor ID', 'Location', 'Process', 'Building', 'Floor', 'Type'];
  if (ex.type === 'reg') { t = regTable(regRows()); name = 'sensor-register'; extra = []; }
  else if (ex.type === 'raw') {
    const t0 = C.slotTime(ds, R.a), t1 = C.slotTime(ds, R.b); name = 'raw';
    t = { head: ['Timestamp (IST)', ...wh, 'Temperature (°C)', 'RH (%)', 'EHI (°C)'], rows: list.flatMap((s) => ds.obs.get(s.id).filter((o) => o.t >= t0 && o.t < t1 && C.hourOk(R.hours, new Date(o.t).getUTCHours())).map((o) => [isoT(o.t), ...who(s), o.T, o.R, r2(o.E)])) };
  } else if (ex.type === 'agg') {
    const bs = C.bins(ds, R, ex.res); name = `${ex.res}-${ex.stat}`; extra.push(['Time interval', ex.res], ['Value type', STATS[ex.stat]], ['Minimum coverage for a value', cfg.minCoverage * 100 + '%']);
    t = { head: ['Interval start (IST)', ...wh, 'Temperature (°C)', 'RH (%)', 'EHI (°C)', 'Coverage (%)'], rows: list.flatMap((s) => { const g = ds.grids.get(s.id), y = ['T', 'R', 'E'].map((m) => C.binSeries(g[m], R, bs, ex.stat, cfg.minCoverage)); return bs.map((k, i) => [k, i]).filter(([k]) => C.expected(R, k.a, k.b)).map(([k, i]) => [isoT(k.t), ...who(s), ...y.map((z) => r2(z[i])), +pct(C.values(g.E, R, k.a, k.b).length, C.expected(R, k.a, k.b)).toFixed(1)]); }) };
  } else {
    const K = ['min', 'mean', 'q1', 'median', 'q3', 'p95', 'max', 'sd']; name = 'summary';
    t = { head: [...wh, 'Metric', 'Unit', 'Minimum', 'Mean', 'Q1', 'Median', 'Q3', 'P95', 'Maximum', 'Std. dev.', 'Valid hours', 'Coverage (%)'], rows: list.flatMap((s) => ['T', 'R', 'E'].map((m) => { const v = C.values(ds.grids.get(s.id)[m], R), z = C.stats(v); return [...who(s), METRICS[m].short, METRICS[m].unit, ...K.map((k) => (z ? r2(z[k]) : null)), v.length * ds.dt / 60, +pct(v.length, exp).toFixed(1)]; })) };
  }
  if (!t.rows.length) toast('No data for this selection');
  else (ex.fmt === 'csv' ? X.saveCSV : X.saveXLSX)(t, meta(extra), slug(name));
  [R, st.from, st.to] = keep;
}
async function loadFiles() {
  const f = $('#f-in').files[0], g = $('#f-ref').files[0], msg = $('#f-msg'); msg.textContent = '';
  if (!f) { msg.textContent = 'Choose a sensor readings file first.'; return; }
  try {
    const next = buildDataset(cfg, readingsFromCSV(await f.text()), g ? readingsFromCSV(await g.text(), { needId: false }) : null, { demo: false, local: true, source: `Local file: ${f.name}`, refName: g ? `Local file: ${g.name}` : '', refreshed: nowIST() });
    ds = next; zoom = null; st.preset = '7d'; banner(); update(); toast(`Loaded ${nInt(ds.quality.valid)} valid readings`);
  } catch (e) { msg.textContent = `The files could not be loaded. ${e.message}`; }
}

// ---------------------------------------------------------------- tooltip, popover, events
const tipEl = $('#tip');
function showTip(html, x, y) { tipEl.innerHTML = html; tipEl.hidden = false; const r = tipEl.getBoundingClientRect(); tipEl.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, x + 14)) + 'px'; tipEl.style.top = Math.max(8, y + 16 + r.height > innerHeight ? y - r.height - 12 : y + 16) + 'px'; }
const hideTip = () => { tipEl.hidden = true; };
const tipHTML = (t) => { const [a, ...b] = t.split('\n'); return `<b>${esc(a)}</b>\n${esc(b.join('\n'))}`; };
function popover(btn) {
  const p = $('#popover'), [t, b] = INFO[btn.dataset.info], r = btn.getBoundingClientRect();
  p.innerHTML = `<button class="x" aria-label="Close">×</button><b>${esc(t)}</b><p>${esc(b)}</p>`; p.hidden = false;
  const q = p.getBoundingClientRect(); p.style.left = Math.max(12, Math.min(innerWidth - q.width - 12, r.left - 20)) + 'px'; p.style.top = (r.bottom + 8 + q.height > innerHeight ? Math.max(8, r.top - q.height - 8) : r.bottom + 8) + 'px';
}
async function exportChart(spec) {
  const [id, kind] = spec.split(':'), c = charts[id]?.(); if (!c) return toast('Nothing to export');
  if (kind === 'png') await X.savePNG(c.svg(), slug(c.name)); else if (kind === 'svg') X.saveSVG(c.svg(), slug(c.name));
  else (kind === 'csv' ? X.saveCSV : X.saveXLSX)(c.table, meta(c.meta), slug(c.name));
}
document.addEventListener('click', (e) => {
  const t = e.target, on = (s) => t.closest?.(s); let b;
  if ((b = on('[data-info]'))) { e.preventDefault(); popover(b); return; }
  if (!on('#popover') || on('#popover .x')) $('#popover').hidden = true;
  $$('details.menu[open], details.multi[open]').forEach((d) => { if (!d.contains(t) || on('[data-ex]')) d.open = false; });
  if ((b = on('[data-ex]'))) exportChart(b.dataset.ex);
  else if ((b = on('[data-sensor]'))) openDrawer(b.dataset.sensor);
  else if (on('.drawer .x')) closeDrawer();
  else if ((b = on('[data-open]'))) { st.sel = [$('#drawer').dataset.key]; st.grp = 'sensor'; if (ds.grids.has(st.sel[0])) st.hloc = st.sel[0]; closeDrawer(); go(b.dataset.open); }
  else if ((b = on('[data-seg]'))) { st[b.dataset.seg] = b.dataset.v; if (b.dataset.seg === 'view') zoom = null; renderTab(); writeHash(); }
  else if ((b = on('[data-ln]'))) { const k = b.dataset.ln; if (hidden.has(k)) hidden.delete(k); else hidden.add(k); drawLines(true); }
  else if ((b = on('[data-drag]'))) { dragMode = b.dataset.drag; drawLines(true); }
  else if ((b = on('[data-zoom]'))) { const [a, z] = zoom || L.full, w = z - a; if (b.dataset.zoom === 'reset') { zoom = null; drawLines(true); } else if (b.dataset.zoom === 'in') setZoom(a + w / 4, z - w / 4); else setZoom(a - w / 2, z + w / 2); }
  else if ((b = on('rect[data-day]'))) { const a = ds.t0 + b.dataset.day * DAY; st.view = 'time'; st.res = 'hour'; hidden.clear(); if (byKey.has(st.hloc) && !st.sel.includes(st.hloc)) st.sel = [...st.sel, st.hloc]; if (st.hloc.startsWith('p:')) st.sel = uniq([...st.sel, ...indoor.filter((s) => s.process === st.hloc.slice(2)).map((s) => s.key)]); zoom = [a, a + DAY]; renderTemporal(); writeHash(); hideTip(); $('#page-temporal').scrollIntoView({ behavior: 'smooth' }); toast(`Line charts now show ${fDate(a)}`); }
  else if ((b = on('[data-pall]'))) setPick(b.closest('.multi'), indoor.map((s) => s.key));
  else if ((b = on('[data-pnone]'))) setPick(b.closest('.multi'), []);
  else if ((b = on('[data-sortt]'))) { const k = b.dataset.sortt; sortT = { k, d: sortT.k === k ? -sortT.d : k === 'name' ? 1 : -1 }; drawTable(); }
  else if ((b = on('[data-sortr]'))) { const k = b.dataset.sortr; sortR = { k, d: sortR.k === k ? -sortR.d : 1 }; drawReg(); }
  else if ((b = on('[data-go]'))) { go('sensors'); $('#' + b.dataset.go).scrollIntoView({ behavior: 'smooth' }); }
  else if (on('[data-download]')) download(); else if (on('[data-load]')) loadFiles();
  else if (on('#btn-link')) { writeHash(); navigator.clipboard?.writeText(location.href).then(() => toast('Link copied'), () => toast('Copy the address from the address bar')); }
  else if ((b = on('.main-nav a, .brand'))) { e.preventDefault(); go(b.dataset.page || 'overview'); }
});
document.addEventListener('change', (e) => {
  const t = e.target, d = t.dataset; let p;
  if (d.set) { st[d.set] = t.value; if (d.set === 'preset' || d.set === 'ref') { zoom = null; update(); } else { if (d.set === 'res') zoom = null; if (d.set === 'hloc' || d.set === 'hmet') drawHeat(); else renderTab(); writeHash(); } }
  else if (d.date) { if (!t.value) return; st[d.date] = t.value; if (st.from > st.to) { if (d.date === 'from') st.to = t.value; else st.from = t.value; } st.preset = 'custom'; zoom = null; update(); }
  else if (d.hours) { const h = (st.hours || '8-20').split('-'); if (d.hours === 'mode') st.hours = t.value ? '8-20' : ''; else { h[d.hours === 'a' ? 0 : 1] = t.value; if (h[0] === h[1]) { toast('Start and end must differ'); renderFilters(); return; } st.hours = h.join('-'); } zoom = null; update(); }
  else if (d.chk) { st[d.chk] = t.checked ? 1 : 0; hidden.clear(); if (st.tab === 'temporal') drawLines(); else drawSeverity(); writeHash(); }
  else if ('thr' in d) { const v = parseFloat(t.value); if (v >= 20 && v <= 90) { st.thr = v; renderOverview(); writeHash(); } else { t.value = st.thr; toast('Use a threshold between 20 and 90 °C'); } }
  else if (d.pk) { p = t.closest('.multi'); const l = pickList(p.dataset.pick); setPick(p, t.checked ? [...l, d.pk] : l.filter((k) => k !== d.pk)); }
  else if (d.pg) { p = t.closest('.multi'); const k = d.pg.split(','), l = pickList(p.dataset.pick); setPick(p, t.checked ? [...l, ...k] : l.filter((x) => !k.includes(x))); }
  else if ('cols' in d) { cols = t.checked; drawTable(); } else if ('fr' in d) { fR = t.value; drawReg(); } else if ('sr' in d) { sR = t.value; drawReg(); }
  else if (d.ef) { ex[d.ef] = t.value; if (d.ef === 'type') { const y = $('#scroller').scrollTop; renderSensors(); $('#scroller').scrollTop = y; } }
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if ('qt' in t.dataset) { qT = t.value; drawTable(); } else if ('qr' in t.dataset) { qR = t.value; drawReg(); }
  else if (t.type === 'search' && t.closest('.multi')) { const q = t.value.trim().toLowerCase(), d = t.closest('.multi-list'); $$('[data-q]', d).forEach((l) => { l.hidden = !l.dataset.q.includes(q); }); $$('.g, .grp', d).forEach((l) => { l.hidden = !!q; }); }
});
document.addEventListener('toggle', (e) => { if (e.target.matches?.('.multi') && e.target.open) syncPicker(e.target); }, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('#popover').hidden = true; closeDrawer(); hideTip(); $$('details.menu[open], details.multi[open]').forEach((d) => { d.open = false; }); } });
document.addEventListener('focusin', (e) => { const t = e.target.closest?.('[data-tip]'); if (t && t.matches(':focus-visible')) { const r = t.getBoundingClientRect(); showTip(tipHTML(t.dataset.tip), r.left + r.width / 2, r.bottom - 10); } });
document.addEventListener('focusout', hideTip);

let drag = null;
document.addEventListener('pointerdown', (e) => {
  const box = e.target.closest?.('.ln-c'); if (!box || !L || L.prof || e.button || e.pointerType === 'touch') return;
  drag = { box, x: e.clientX, view: zoom || L.full }; e.preventDefault();
});
const pxToT = (box, cx, [a, b]) => { const c = box._c, r = box.getBoundingClientRect(), P = G.LINE_PAD, f = ((cx - r.left) * c.w / r.width - P.l) / (c.w - P.l - P.r); return a + Math.min(1, Math.max(0, f)) * (b - a); };
document.addEventListener('pointermove', (e) => {
  if (drag && Math.abs(e.clientX - drag.x) > 4) {
    drag.on = true; hideTip();
    if (dragMode === 'pan') { const [a, b] = drag.view, P = G.LINE_PAD, k = (b - a) / (drag.box.clientWidth - P.l - P.r), d = (drag.x - e.clientX) * k; if (zoom) setZoom(a + d, b + d); return; }
    $$('.brush').forEach((x) => x.remove());
    $$('.ln-c').forEach((c) => { const r = drag.box.getBoundingClientRect(), v = document.createElement('div'); v.className = 'brush'; v.style.left = Math.min(drag.x, e.clientX) - r.left + 'px'; v.style.width = Math.abs(e.clientX - drag.x) + 'px'; c.append(v); });
    return;
  }
  if (lineHover(e)) return;
  const t = e.target.closest?.('[data-tip]'); if (t && !e.target.closest('.info')) showTip(tipHTML(t.dataset.tip), e.clientX, e.clientY); else hideTip();
});
document.addEventListener('pointerup', (e) => {
  if (!drag) return; const d = drag; drag = null; $$('.brush').forEach((x) => x.remove());
  if (d.on && dragMode === 'zoom') { const a = pxToT(d.box, d.x, d.view), b = pxToT(d.box, e.clientX, d.view); setZoom(Math.min(a, b), Math.max(a, b)); }
});
document.addEventListener('wheel', (e) => { const box = e.target.closest?.('.ln-c'); if (!box || !L || L.prof || !(e.ctrlKey || e.metaKey)) return; e.preventDefault(); const v = zoom || L.full, m = pxToT(box, e.clientX, v), k = e.deltaY < 0 ? 0.8 : 1.25; setZoom(m - (m - v[0]) * k, m + (v[1] - m) * k); }, { passive: false });
let rs; addEventListener('resize', () => { clearTimeout(rs); rs = setTimeout(() => { if (!ds) return; if (st.tab === 'temporal') { drawLines(true); drawHeat(); } if (st.tab === 'severity') drawSeverity(); }, 150); });

// ---------------------------------------------------------------- routing and start
function writeHash() {
  const p = new URLSearchParams();
  for (const k in DEF) { if (k === 'tab' || ((k === 'from' || k === 'to') && st.preset !== 'custom')) continue; const v = Array.isArray(st[k]) ? st[k].join('.') : String(st[k]); if (v !== (Array.isArray(DEF[k]) ? '' : String(DEF[k]))) p.set(k, v); }
  const q = p.toString(); history.replaceState(null, '', `#${st.tab}${q ? '?' + q : ''}`);
}
function readHash() {
  Object.assign(st, DEF, { sel: [], tab: st.tab });
  const [tab, q] = location.hash.slice(1).split('?'), p = new URLSearchParams(q || ''); if (PAGES[tab]) st.tab = tab;
  const pick = { preset: ['today', '7d', '30d', 'month', 'prev', 'all', 'custom'], ref: ['surat', ...(outdoor.length ? ['onsite'] : [])], mstat: ['mean', 'min', 'max', 'p95', 'latest'], res: Object.keys(RES), stat: Object.keys(STATS), view: ['time', 'day'], hmet: ['E', 'T', 'R'], met: ['E', 'T', 'R'], grp: ['process', 'sensor', 'floor'], bsort: ['median', 'name'], ssort: ['band', 'name'], smode: ['pct', 'hours'], bld: ['', ...indoor.map((s) => s.building)], hloc: ['indoor', ...processes.map((x) => 'p:' + x), ...indoor.map((s) => s.key)] };
  for (const [k, v] of p) {
    if (pick[k]) { if (pick[k].includes(v)) st[k] = v; } else if (k === 'sel') st.sel = v.split('.').filter((x) => byKey.has(x) && !byKey.get(x).outdoor);
    else if (['mean', 'showRef', 'hopen', 'topen'].includes(k)) st[k] = v === '1' ? 1 : 0; else if (k === 'thr' && +v >= 20 && +v <= 90) st.thr = +v;
    else if (k === 'hours' && /^([01]?\d|2[0-3])-(\d|1\d|2[0-4])$/.test(v)) st.hours = v; else if ((k === 'from' || k === 'to') && /^\d{4}-\d\d-\d\d$/.test(v)) st[k] = v;
  }
}
const RENDER = { overview: renderOverview, temporal: renderTemporal, severity: renderSeverity, sensors: renderSensors };
function renderTab() {
  const [k, t, s] = PAGES[st.tab]; $('#hero-kicker').textContent = `${cfg.unit} · ${k}`; $('#hero-title').textContent = t; $('#hero-sub').textContent = s;
  $$('.main-nav a').forEach((a) => { a.classList.toggle('active', a.dataset.page === st.tab); if (a.dataset.page === st.tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $$('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + st.tab)); hideTip(); RENDER[st.tab]();
}
function update() { computeRange(); ex.from = st.from; ex.to = st.to; renderFilters(); renderTab(); writeHash(); }
function go(tab) { if (!ds) return; st.tab = tab; $('#scroller').scrollTop = 0; $('#popover').hidden = true; closeDrawer(); renderTab(); writeHash(); }
addEventListener('hashchange', () => { if (!ds) return; readHash(); update(); });
function banner() {
  const b = $('#demo-bar'); b.hidden = !(ds.meta.demo || ds.meta.local);
  b.innerHTML = ds.meta.demo ? '<b>Demo data.</b> Every reading on this page is invented to show how the dashboard works. Nothing here is a measurement from the factory.' : `<b>Local file.</b> You are viewing ${esc(ds.meta.source.replace('Local file: ', ''))}. Reload the page to go back.`;
}
async function start() {
  document.title = `Indoor Heat Monitoring | ${cfg.unit}`; $('#unit-pill').textContent = cfg.unit; $('#brand-sub').textContent = `${cfg.unit}, ${cfg.city}`;
  $('#footer').innerHTML = `<b>Indoor Heat Monitoring, ${cfg.unit}</b><br>Times are India Standard Time. EHI describes conditions at the sensor. It is not worker exposure and not a safety limit.`;
  try { ds = await loadDataset(cfg); } catch (e) { $('.load-track').hidden = true; $('#load-text').textContent = `The readings could not be loaded. ${e.message} Check the connection and reload the page.`; return; }
  readHash(); banner(); update(); $('#loading').hidden = true;
  tick(); setInterval(tick, 60000); document.addEventListener('visibilitychange', tick);
}
// Every minute: fetch new readings and redraw, but never while someone is in the middle of using a control.
const busy = () => drag || $('details.menu[open], details.multi[open]') || !$('#popover').hidden || document.activeElement?.matches?.('input, select, textarea');
let pending = null, ticking = false;
async function tick() {
  if (document.hidden || ticking || ds.meta.demo || ds.meta.local) return;
  ticking = true;
  try { pending = (await refreshDataset(cfg)) || pending; } catch (e) { console.warn('Refresh failed', e); } finally { ticking = false; }
  if (pending && !ds.meta.local) apply();
}
function apply() {
  if (!pending || busy()) return;
  const y = $('#scroller').scrollTop, z = zoom; ds = pending; pending = null; update();
  if (z && st.tab === 'temporal' && st.view === 'time') { zoom = z; drawLines(true); }
  $('#scroller').scrollTop = y;
}
document.addEventListener('focusout', () => setTimeout(apply, 400));
start();
