// Downloads: SVG, PNG, CSV and a small XLSX writer (stored ZIP, inline strings), no dependencies.
export function save(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export const saveSVG = (svg, name) => save(new Blob([svg], { type: 'image/svg+xml' }), name + '.svg');
export async function savePNG(svg, name) {
  const [, w, h] = svg.match(/width="([\d.]+)" height="([\d.]+)"/).map(Number), img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await img.decode();
  const k = Math.min(2, 16000 / Math.max(w, h)), c = document.createElement('canvas'); c.width = w * k; c.height = h * k;
  const g = c.getContext('2d'); g.scale(k, k); g.drawImage(img, 0, 0);
  save(await new Promise((r) => c.toBlob(r, 'image/png')), name + '.png');
}

// Text that a spreadsheet could read as a formula is prefixed with an apostrophe.
const safe = (v) => (typeof v === 'string' && /^[=+\-@\t]/.test(v) ? "'" + v : v);
const blank = (v) => v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v));
const q = (v) => { v = blank(v) ? 'N/A' : String(safe(v)); return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };

/** table: {head:[...], rows:[[...]]}; meta: [[label, value]] */
export const toCSV = (t, meta) => '\uFEFF' + [...meta.map(([k, v]) => `# ${k}: ${String(v).replace(/[\r\n]+/g, ' ')}`), t.head.map(q).join(','), ...t.rows.map((r) => r.map(q).join(','))].join('\r\n') + '\r\n';
export const saveCSV = (t, meta, name) => save(new Blob([toCSV(t, meta)], { type: 'text/csv;charset=utf-8' }), name + '.csv');

const X = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const col = (i) => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
const sheet = (rows, boldRow) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => {
  const ref = `${col(j)}${i + 1}`, st = i === boldRow ? ' s="1"' : '';
  return typeof v === 'number' && Number.isFinite(v) ? `<c r="${ref}"${st}><v>${v}</v></c>` : `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${X(blank(v) ? 'N/A' : v)}</t></is></c>`;
}).join('')}</row>`).join('')}</sheetData></worksheet>`;

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = (b) => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function zip(files) {
  const enc = new TextEncoder(), out = [], dir = []; let off = 0;
  for (const [name, body] of files) {
    const n = enc.encode(name), d = enc.encode(body), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46)), k = crc(d);
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 33, true); h.setUint32(14, k, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true); c.setUint16(14, 33, true); c.setUint32(16, k, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, off, true);
    out.push(h, n, d); dir.push(c, n); off += 30 + n.length + d.length;
  }
  const size = dir.reduce((s, x) => s + x.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...out, ...dir, e], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
export function toXLSX(t, meta) {
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006', S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', D = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', O = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', `${D}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${O}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${O}.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${O}.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="${O}.worksheet+xml"/></Types>`],
    ['_rels/.rels', `${D}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${D}<workbook xmlns="${S}" xmlns:r="${R}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="About" sheetId="2" r:id="rId2"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${D}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${D}<styleSheet xmlns="${S}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', sheet([t.head, ...t.rows], 0)],
    ['xl/worksheets/sheet2.xml', sheet(meta, -1)],
  ]);
}
export const saveXLSX = (t, meta, name) => save(toXLSX(t, meta), name + '.xlsx');
