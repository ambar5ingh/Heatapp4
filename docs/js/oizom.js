// Reads recent readings the way Oizom's public viewer (opendata.oizom.com/device/AIROWL_<ID>) does.
// Oizom refuses calls from other websites, so this runs on a server: the GitHub update job or worker/oizom-live.js.
const SITE = 'https://opendata.oizom.com';
let action = '61bf571377e7b1deebabef96f693f9f296cfda42'; // changes when Oizom updates its viewer; findAction() looks it up again

async function findAction(id) {
  const html = await (await fetch(`${SITE}/device/AIROWL_${id}`)).text(), page = html.match(/static\/chunks\/app\/device\/[^"\\]*?\/page-[\w]+\.js/);
  const js = page && await (await fetch(`${SITE}/_next/${page[0]}`)).text(), m = js && js.match(/\("([0-9a-f]{40,42})"\)/);
  if (!m) throw new Error('Oizom changed its viewer: the readings call was not found.');
  return m[1];
}
const call = (ids, from, to) => fetch(`${SITE}/device/AIROWL_${ids[0]}`, {
  method: 'POST', headers: { 'next-action': action, accept: 'text/x-component', 'content-type': 'text/plain;charset=UTF-8' },
  body: JSON.stringify([ids.map((i) => 'AIROWL_' + i), new Date(from).toISOString(), new Date(to).toISOString(), 'Raw']),
});
const parse = (txt) => { const l = txt.split('\n').find((x) => x.startsWith('1:[')); return l ? JSON.parse(l.slice(2)) : null; };

/** Raw readings of these device IDs between two epoch times (ms): [id, epoch ms, °C, % RH], oldest first. */
export async function oizomRaw(ids, from, to = Date.now()) {
  let r = await call(ids, from, to), rows = r.ok ? parse(await r.text()) : null;
  if (!rows) { action = await findAction(ids[0]); r = await call(ids, from, to); rows = r.ok ? parse(await r.text()) : null; }
  if (!rows) throw new Error(`Oizom did not return readings (${r.status}).`);
  const m = new Map();
  for (const x of rows) {
    if (x._field !== 'temp' && x._field !== 'hum') continue;
    const id = x.deviceId.replace('AIROWL_', ''), t = Date.parse(x._time), k = id + t;
    if (t < from || t > to) continue;
    if (!m.has(k)) m.set(k, [id, t, null, null]);
    m.get(k)[x._field === 'temp' ? 2 : 3] = x._value;
  }
  return [...m.values()].sort((a, b) => a[1] - b[1]);
}
