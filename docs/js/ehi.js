// Extended Heat Index of Lu & Romps. JavaScript port of the authors' own C++ implementation
// (PyPI package `heatindex` 0.0.2, https://heatindex.org, MIT licence, Y.-C. Lu and D. M. Romps).
// It gives the values of Lu & Romps (2022), "Extending the heat index", above 27 °C, with minor
// differences below. tests/ checks this port against the published package.
const Ttrip = 273.16, ptrip = 611.65, E0v = 2.3740e6, E0s = 0.3337e6;
const rgasa = 287.04, rgasv = 461, cva = 719, cvv = 1418, cvl = 4119, cvs = 1861;
const cpa = cva + rgasa, cpv = cvv + rgasv;

function pvstar(T) {
  if (T <= 0) return 0;
  if (T < Ttrip) return ptrip * (T / Ttrip) ** ((cpv - cvs) / rgasv) * Math.exp((E0v + E0s - (cvv - cvs) * Ttrip) / rgasv * (1 / Ttrip - 1 / T));
  return ptrip * (T / Ttrip) ** ((cpv - cvl) / rgasv) * Math.exp((E0v - (cvv - cvl) * Ttrip) / rgasv * (1 / Ttrip - 1 / T));
}

const Q = 180, salt = 0.9, Tc = 310, Pc = salt * pvstar(Tc), Pa0 = 1600, hc = 12.3, Za = 60.6 / hc;
const Qv = (Ta, Pa) => 1.43e-6 * Q * (cpa * (Tc - Ta) + 2417405.2 * rgasa / (1.013e5 * rgasv) * (Pc - Pa));
const Zs = (Rs) => 6e8 * Rs ** 5;
const Ra = (a, b) => 1 / (hc + 0.97 * 0.8 * 5.67e-8 * (a * a + b * b) * (a + b));

function solve(f, a, b, tol) { // Brent's method
  let fa = f(a), fb = f(b);
  if (fa * fb >= 0) return NaN;
  if (Math.abs(fa) < Math.abs(fb)) { [a, b] = [b, a]; [fa, fb] = [fb, fa]; }
  let c = a, fc = fa, s, d = b - a, flag = true;
  for (let i = 0; i < 100; i++) {
    if (fa !== fc && fb !== fc) s = a * fb * fc / ((fa - fb) * (fa - fc)) + b * fa * fc / ((fb - fa) * (fb - fc)) + c * fa * fb / ((fc - fa) * (fc - fb));
    else s = b - fb * (b - a) / (fb - fa);
    const m = (3 * a + b) / 4;
    if (!((s > m && s < b) || (s < m && s > b)) || (flag && Math.abs(s - b) >= Math.abs(b - c) / 2) || (!flag && Math.abs(s - b) >= Math.abs(c - d) / 2)) { s = (a + b) / 2; flag = true; } else flag = false;
    const fs = f(s);
    d = c; c = b; fc = fb;
    if (fa * fs < 0) { b = s; fb = fs; } else { a = s; fa = fs; }
    if (Math.abs(fa) < Math.abs(fb)) { [a, b] = [b, a]; [fa, fb] = [fb, fa]; }
    if (Math.abs(b - a) < tol) return b;
  }
  return NaN;
}

/** Air temperature in °C and relative humidity in % -> Extended Heat Index in °C (NaN if invalid). */
export function ehi(tC, rhPct) {
  const Ta = tC + 273.15, rh = rhPct / 100;
  if (!(Ta > 0) || !(rh >= 0 && rh <= 1)) return NaN;
  const Pa = rh * pvstar(Ta), net = Q - Qv(Ta, Pa);
  const surplus = net - (Tc - Ta) / Ra(Tc, Ta) - (Pc - Pa) / Za;
  let K;
  if (surplus < 0) {
    const Ts = solve((x) => (x - Ta) / Ra(x, Ta) + Math.min((Pc - Pa) / (Zs((Tc - x) / net) + Za), (salt * pvstar(x) - Pa) / Za) - net, 0, Tc, 1e-9);
    const Rs = (Tc - Ts) / net;
    if (Rs > 0) {
      K = solve((x) => {
        const p = Math.min(Pa0, pvstar(x)), q = Q - Qv(x, p), ts = Tc - Rs * q;
        const ps = Math.min((Zs(Rs) * p + Za * Pc) / (Zs(Rs) + Za), salt * pvstar(ts));
        return q - (ts - x) / Ra(ts, x) - (ps - p) / Za;
      }, 0, 345, 1e-7);
      return K - 273.15;
    }
  }
  const dT = Math.max(0, surplus);
  K = solve((x) => { const p = Math.min(Pa0, pvstar(x)); return Q - Qv(x, p) - (Tc - x) / Ra(Tc, x) - (Pc - p) / Za - dT; }, 340, Ta + 3500, 1e-7);
  return K - 273.15;
}

const memo = new Map();
/** Same as ehi(), remembering results for readings that repeat at sensor precision (0.01). */
export function ehiCached(tC, rh) {
  const k = Math.round(tC * 100) * 20001 + Math.round(rh * 100);
  let v = memo.get(k);
  if (v === undefined) { v = ehi(tC, rh); if (memo.size > 400000) memo.clear(); memo.set(k, v); }
  return v;
}
