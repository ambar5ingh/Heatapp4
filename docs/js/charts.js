// SVG chart builders. Each returns an SVG string with inline attributes only, so the same markup
// is used on screen and in PNG/SVG downloads.
import { DAY, HOUR } from './data.js';

export const INK = '#24364A', MUTED = '#5d6d7a', GRID = '#E5E9EC', NODATA = '#D3D9DE';
export const BAND_COLORS = ['#FCEAB3', '#F9C77D', '#F39A51', '#C95042'];       // guide palette
export const BAND_TEXT = [INK, INK, INK, '#ffffff'];
export const FONT = "Inter, 'Segoe UI', Roboto, Arial, sans-serif";
export const REF_COLOR = '#287C8E', MEAN_COLOR = INK;

// Colour-blind-checked categorical order. After eight sensors the hue repeats with a different dash.
const HUES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const DASH = ['', '7 4', '2 3'];
export const sensorStyle = (i) => ({ color: HUES[i % 8], dash: DASH[Math.floor(i / 8) % 3] });

// Fixed colour scales for the heat map: same number = same colour, whatever the dates or location.
const WARM = ['#FFF8E1', '#FCEAB3', '#FBD996', '#F9C77D', '#F6B067', '#F39A51', '#E4744A', '#C95042', '#9E3733', '#6E2226'];
const TEAL = ['#F2F8F9', '#DCE9EB', '#C3DBDF', '#A6CAD0', '#87B7C0', '#68A4B0', '#48909F', '#287C8E', '#1E6271', '#154854'];
export const HEAT = {
  E: { stops: [20, 25, 30, 35, 40, 45, 50, 55, 60], colors: WARM },
  T: { stops: [18, 21, 24, 27, 30, 33, 36, 39, 42], colors: WARM },
  R: { stops: [10, 20, 30, 40, 50, 60, 70, 80, 90], colors: TEAL },
};
export const heatColor = (m, v) => { if (v !== v) return NODATA; const { stops, colors } = HEAT[m]; let k = 0; while (k < stops.length && v >= stops[k]) k++; return colors[k]; };

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const f1 = (v) => (v === v && v != null ? v.toFixed(1) : 'N/A');
const M3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], p2 = (n) => String(n).padStart(2, '0');
export const fDate = (t, y = true) => { const d = new Date(t); return `${d.getUTCDate()} ${M3[d.getUTCMonth()]}${y ? ' ' + d.getUTCFullYear() : ''}`; };
export const fTime = (t) => { const d = new Date(t); return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; };
export const fDT = (t) => `${fDate(t)}, ${fTime(t)}`;

const text = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${o.size || 11}" fill="${o.fill || MUTED}" text-anchor="${o.anchor || 'start'}"${o.bold ? ' font-weight="700"' : ''}>${esc(s)}</text>`;
const clip = (s, w, size = 12) => { const n = Math.floor(w / (size * 0.56)); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
export const svg = (w, h, body, label = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${body}</svg>`;

export function niceTicks(lo, hi, n = 5) {
  const raw = (hi - lo) / n || 1, mag = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw * 0.999);
  const a = Math.floor(lo / st) * st, out = [];
  for (let v = a; v < hi + st * 0.999; v += st) out.push(+v.toFixed(6));
  return out;
}

function timeTicks(x0, x1, w) {
  const span = x1 - x0, max = Math.max(2, Math.floor(w / 78)), out = [];
  if (span <= 3.2 * DAY) {
    const st = [1, 2, 3, 6, 12, 24].map((h) => h * HOUR).find((s) => span / s <= max) || DAY;
    for (let t = Math.ceil(x0 / st) * st; t <= x1; t += st) out.push([t, t % DAY === 0 ? fDate(t, false) : fTime(t)]);
  } else if (span <= 200 * DAY) {
    const st = [1, 2, 3, 7, 14, 28].map((d) => d * DAY).find((s) => span / s <= max) || 28 * DAY;
    for (let t = Math.ceil(x0 / DAY) * DAY; t <= x1; t += st) out.push([t, fDate(t, false)]);
  } else {
    const d = new Date(x0); let y = d.getUTCFullYear(), m = d.getUTCMonth() + (d.getUTCDate() > 1 ? 1 : 0); const st = Math.ceil(span / (30 * DAY) / max);
    for (let t = Date.UTC(y, m, 1); t <= x1; m += st, t = Date.UTC(y, m, 1)) out.push([t, `${M3[new Date(t).getUTCMonth()]} ${new Date(t).getUTCFullYear()}`]);
  }
  return out;
}

export const LINE_PAD = { l: 46, r: 26, t: 10, b: 26 };
/**
 * series: [{name,color,dash,width,y:[]}]; xs: ms (or hours 0–23 when profile). band: {lo,hi,color}.
 * Returns {svg, sx, y, h} so the caller can place the hover layer.
 */
export function lineChart({ series, xs, x0, x1, metric, w, h = 210, profile = false, band = null, id }) {
  const P = LINE_PAD, iw = w - P.l - P.r, ih = h - P.t - P.b;
  let lo = Infinity, hi = -Infinity;
  const eat = (a) => { for (const v of a) if (v === v) { if (v < lo) lo = v; if (v > hi) hi = v; } };
  series.forEach((s) => eat(s.y)); if (band) { eat(band.lo); eat(band.hi); }
  const empty = lo === Infinity;
  const ticks = metric === 'R' ? [0, 25, 50, 75, 100] : empty ? [] : niceTicks(lo, hi === lo ? lo + 1 : hi, 4);
  const ya = ticks[0] ?? 0, yb = ticks[ticks.length - 1] ?? 1;
  const sx = (x) => P.l + (x1 === x0 ? iw / 2 : (x - x0) / (x1 - x0) * iw), sy = (v) => P.t + ih - (v - ya) / (yb - ya) * ih;
  let b = `<defs><clipPath id="${id}"><rect x="${P.l - 5}" y="0" width="${iw + 10}" height="${h}"/></clipPath></defs>`;
  for (const t of ticks) b += `<line x1="${P.l}" x2="${w - P.r}" y1="${sy(t)}" y2="${sy(t)}" stroke="${GRID}"/>` + text(P.l - 8, sy(t) + 4, metric === 'R' ? t + '%' : t + '°', { anchor: 'end' });
  const xt = profile ? xs.filter((x) => x % (iw < 500 ? 4 : 2) === 0).map((x) => [x, p2(x) + ':00']) : timeTicks(x0, x1, iw);
  for (const [t, l] of xt) if (sx(t) >= P.l - 1 && sx(t) <= w - P.r + 1) b += text(sx(t), h - 8, l, { anchor: 'middle' });
  b += `<g clip-path="url(#${id})">`;
  const path = (y) => { let d = '', pen = false; for (let i = 0; i < xs.length; i++) { if (y[i] !== y[i]) { pen = false; continue; } d += `${pen ? 'L' : 'M'}${sx(xs[i]).toFixed(1)} ${sy(y[i]).toFixed(1)}`; pen = true; } return d; };
  if (band) {
    let run = [];
    const flush = () => { if (run.length > 1) b += `<path d="M${run.map((i) => `${sx(xs[i])} ${sy(band.hi[i])}`).join('L')}L${run.reverse().map((i) => `${sx(xs[i])} ${sy(band.lo[i])}`).join('L')}Z" fill="${band.color}" fill-opacity=".45"/>`; run = []; };
    for (let i = 0; i < xs.length; i++) if (band.lo[i] === band.lo[i]) run.push(i); else flush();
    flush();
  }
  const seen = xs.filter((x) => x >= x0 && x <= x1).length;
  for (const s of series) {
    b += `<path d="${path(s.y)}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2}" stroke-linejoin="round" stroke-linecap="round"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>`;
    for (let i = 0; i < xs.length; i++) if (s.y[i] === s.y[i] && xs[i] >= x0 && xs[i] <= x1 && (seen <= 34 || (s.y[i - 1] !== s.y[i - 1] && s.y[i + 1] !== s.y[i + 1]))) b += `<circle cx="${sx(xs[i]).toFixed(1)}" cy="${sy(s.y[i]).toFixed(1)}" r="${seen <= 34 ? 3 : 2}" fill="${s.color}" stroke="#fff" stroke-width="1"/>`;
  }
  b += '</g>';
  if (empty) b += text(P.l + iw / 2, P.t + ih / 2, 'No valid data for this selection', { anchor: 'middle', size: 13 });
  return { body: b, w, h, sx, sy };
}

const rowLabel = (r, w) => text(0, 0, clip(r.name, w), { size: 12, fill: INK, bold: true }) + (r.sub ? `<g transform="translate(0 14)">${text(0, 0, clip(r.sub, w, 10), { size: 10 })}</g>` : '');

/** rows: [{name, sub, s: stats|null, tip}] */
export function boxChart({ rows, metric, w, band }) {
  const lw = Math.min(230, w * 0.34), P = { l: lw + 14, r: 24, t: 8, b: 30 }, rh = 46, h = P.t + P.b + rows.length * rh, iw = w - P.l - P.r;
  let lo = Infinity, hi = -Infinity;
  rows.forEach((r) => { if (r.s) { lo = Math.min(lo, r.s.min); hi = Math.max(hi, r.s.max); } });
  const tk = metric === 'R' ? [0, 20, 40, 60, 80, 100] : lo === Infinity ? [0, 1] : niceTicks(lo, hi === lo ? lo + 1 : hi, Math.max(3, Math.floor(iw / 90)));
  const a = tk[0], z = tk[tk.length - 1], sx = (v) => P.l + (v - a) / (z - a) * iw;
  let b = '';
  if (lo !== Infinity || metric === 'R') for (const t of tk) b += `<line x1="${sx(t)}" x2="${sx(t)}" y1="${P.t}" y2="${h - P.b}" stroke="${GRID}"/>` + text(sx(t), h - 10, metric === 'R' ? t + '%' : t + '°', { anchor: 'middle' });
  rows.forEach((r, i) => {
    const y = P.t + i * rh + rh / 2, s = r.s, c = '#B75B32';
    b += `<g transform="translate(0 ${r.sub ? y - 2 : y + 4})">${rowLabel(r, lw)}</g>`;
    if (!s) { b += text(P.l + 6, y + 4, 'N/A: no valid data'); return; }
    b += `<line x1="${sx(s.min)}" x2="${sx(s.q1)}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="2"/><line x1="${sx(s.q3)}" x2="${sx(s.max)}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="2"/>`;
    for (const v of [s.min, s.max]) b += `<line x1="${sx(v)}" x2="${sx(v)}" y1="${y - 7}" y2="${y + 7}" stroke="${c}" stroke-width="2"/>`;
    b += `<rect x="${sx(s.q1)}" y="${y - 12}" width="${Math.max(2, sx(s.q3) - sx(s.q1))}" height="24" rx="3" fill="${r.color || '#F9C77D'}" stroke="${c}"/><line x1="${sx(s.median)}" x2="${sx(s.median)}" y1="${y - 12}" y2="${y + 12}" stroke="#87401F" stroke-width="3"/>`;
    b += `<rect data-tip="${esc(r.tip)}" tabindex="0" x="${P.l}" y="${y - rh / 2}" width="${iw + 10}" height="${rh}" fill="transparent"/>`;
  });
  return { body: b, w, h };
}

/** rows: [{name, sub, parts:[hours], total, tips:[]}] */
export function stackChart({ rows, mode, w }) {
  const lw = Math.min(230, w * 0.34), P = { l: lw + 14, r: 24, t: 8, b: 30 }, rh = 46, h = P.t + P.b + rows.length * rh, iw = w - P.l - P.r;
  const max = mode === 'pct' ? 100 : Math.max(1, ...rows.map((r) => r.total)), tk = mode === 'pct' ? [0, 25, 50, 75, 100] : niceTicks(0, max, Math.max(3, Math.floor(iw / 100)));
  const z = tk[tk.length - 1], sx = (v) => P.l + v / z * iw; let b = '';
  for (const t of tk) b += `<line x1="${sx(t)}" x2="${sx(t)}" y1="${P.t}" y2="${h - P.b}" stroke="${GRID}"/>` + text(sx(t), h - 10, mode === 'pct' ? t + '%' : t + ' h', { anchor: 'middle' });
  rows.forEach((r, i) => {
    const y = P.t + i * rh + rh / 2; let x = 0;
    b += `<g transform="translate(0 ${r.sub ? y - 2 : y + 4})">${rowLabel(r, lw)}</g>`;
    if (!r.total) { b += text(P.l + 6, y + 4, 'N/A: no valid data'); return; }
    r.parts.forEach((hrs, k) => {
      if (!hrs) return;
      const v = mode === 'pct' ? hrs / r.total * 100 : hrs, x0 = sx(x), pw = sx(x + v) - x0; x += v;
      b += `<rect x="${x0}" y="${y - 13}" width="${Math.max(0.5, pw - 2)}" height="26" rx="${pw > 8 ? 3 : 0}" fill="${BAND_COLORS[k]}"/>`;
      const lab = mode === 'pct' ? `${Math.round(v)}%` : `${Math.round(v)} h`;
      if (pw > lab.length * 7 + 8) b += text(x0 + pw / 2 - 1, y + 4, lab, { anchor: 'middle', fill: BAND_TEXT[k], bold: true });
      b += `<rect data-tip="${esc(r.tips[k])}" tabindex="0" x="${x0}" y="${y - 18}" width="${Math.max(4, pw)}" height="36" fill="transparent"/>`;
    });
  });
  return { body: b, w, h };
}

/** cells from calc.dateHour(). Columns are dates, rows are hours. */
export function heatChart({ cells, metric, w, tip }) {
  const P = { l: 44, t: 4, b: 40 }, cw = Math.max(16, Math.min(64, (w - P.l) / cells.length)), ch = 15, W = P.l + cw * cells.length + 2, h = P.t + 24 * ch + P.b;
  let axis = '', b = '';
  for (let r = 0; r < 24; r += 3) axis += text(P.l - 8, P.t + r * ch + 11, p2(r) + ':00', { anchor: 'end' });
  const every = Math.ceil(48 / cw);
  cells.forEach((c, i) => {
    const x = P.l + i * cw;
    c.col.forEach((v, r) => { b += `<rect x="${x}" y="${P.t + r * ch}" width="${cw - 1}" height="${ch - 1}" rx="1.5" fill="${heatColor(metric, v.v)}" data-tip="${esc(tip(c, r, v))}" data-day="${c.d}"/>`; });
    if (i % every === 0) b += text(Math.max(x, x + cw / 2 - 14), h - 22, fDate(c.t, false), {});
  });
  return { axis, body: axis + b, cells: b, w: W, h, axisW: P.l };
}

/** Header, legend and footer around a chart body for downloads. */
export function framed({ title, lines = [], legend = [], parts, w, demo }) {
  const pad = 24; let y = 34, b = text(pad, y, title, { size: 18, fill: INK, bold: true });
  for (const l of lines) for (const row of wrap(l, w, 11)) b += text(pad, (y += 17), row, { size: 11 });
  let x = pad; if (legend.length) y += 24;
  for (const l of legend) {
    const tw = l.name.length * 6.4 + 34; if (x + tw > w + pad) { x = pad; y += 18; }
    b += l.line ? `<line x1="${x}" x2="${x + 18}" y1="${y - 4}" y2="${y - 4}" stroke="${l.color}" stroke-width="3"${l.dash ? ` stroke-dasharray="${l.dash}"` : ''}/>` : `<rect x="${x}" y="${y - 11}" width="14" height="12" rx="2" fill="${l.color}"/>`;
    b += text(x + 23, y, l.name, { size: 11, fill: INK }); x += tw;
  }
  y += 14;
  for (const p of parts) { if (p.title) { b += text(pad, (y += 16), p.title, { size: 13, fill: INK, bold: true }); y += 6; } b += `<g transform="translate(${pad} ${y})">${p.body}</g>`; y += p.h; }
  const W = w + pad * 2, H = y + 16;
  if (demo) b += `<text x="${W / 2}" y="${H / 2}" transform="rotate(-18 ${W / 2} ${H / 2})" text-anchor="middle" font-family="${FONT}" font-size="${Math.min(110, W / 8)}" font-weight="800" fill="#C95042" fill-opacity=".13">DEMO DATA</text>`;
  return svg(W, H, `<rect width="${W}" height="${H}" fill="#fff"/>` + b.replace(/ data-tip="[^"]*"/g, '').replace(/ tabindex="0"/g, ''), title);
}
function wrap(s, w, size) { const n = Math.floor(w / (size * 0.52)), out = []; let cur = ''; for (const x of s.split(' ')) { if ((cur + ' ' + x).length > n) { out.push(cur); cur = x; } else cur = cur ? cur + ' ' + x : x; } out.push(cur); return out; }
