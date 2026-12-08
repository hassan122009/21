// قراءة وكتابة ملفات Excel (xlsx) وCSV داخل المتصفح بلا مكتبات خارجية.
//   const blob = await buildXlsx([{ name: 'الطلاب', rows: [['الاسم', 'الكود'], ['أحمد', '10001']], widths: [28, 12], rtl: true }]);
//   const { sheets } = await readXlsx(fileOrArrayBuffer);        // sheets[i] = { name, rows: [[...], ...] }
//   const rows = parseCSV(text);                                   // مصفوفة صفوف (يكتشف الفاصل , ; tab ويدعم علامات الاقتباس)
// الكتابة: ملف zip بضغط deflate عبر CompressionStream إن توفّر (وإلا بلا ضغط). القراءة: DecompressionStream.
// النصوص تُكتب inlineStr فتبقى الأكواد وأرقام الهاتف نصوصًا بأصفارها (لا تتحول إلى أرقام).

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8');

// ---------------------------------------------------------------- zip
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

async function pipe(u8, stream) {
  const w = stream.writable.getWriter();
  w.write(u8).catch(() => {}); w.close().catch(() => {});
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}
const canDeflate = () => typeof CompressionStream === 'function';
const deflateRaw = (u8) => pipe(u8, new CompressionStream('deflate-raw'));
const inflateRaw = (u8) => {
  if (typeof DecompressionStream !== 'function') throw new Error('متصفحك لا يدعم قراءة ملفات Excel. احفظ الملف بصيغة CSV وأعد المحاولة.');
  return pipe(u8, new DecompressionStream('deflate-raw'));
};

async function zip(files) {
  const parts = []; const central = []; let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const f of files) {
    const name = enc.encode(f.name);
    const raw = f.data;
    const crc = crc32(raw);
    let body = raw; let method = 0;
    if (canDeflate() && raw.length > 64) { const d = await deflateRaw(raw); if (d.length < raw.length) { body = d; method = 8; } }
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, method, true);
    lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, body.length, true); lh.setUint32(22, raw.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, body);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, method, true);
    ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, body.length, true); ch.setUint32(24, raw.length, true); ch.setUint16(28, name.length, true);
    ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + body.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------------------------------------------------------------- كتابة xlsx
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');
export function colName(i) { let s = ''; let n = i + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
const sheetTitle = (t, i) => (String(t || `ورقة ${i + 1}`).replace(/[\[\]:*?/\\]/g, ' ').trim().slice(0, 31)) || `ورقة ${i + 1}`;
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function sheetXml(sh) {
  const rows = sh.rows || [];
  const widths = sh.widths || [];
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const view = `<sheetViews><sheetView workbookViewId="0"${sh.rtl ? ' rightToLeft="1"' : ''}>${sh.header === false ? '' : '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/>'}</sheetView></sheetViews>`;
  const body = rows.map((row, r) => {
    const cells = [];
    for (let c = 0; c < row.length; c++) {
      const v = row[c];
      if (v === null || v === undefined || v === '') continue;
      const ref = `${colName(c)}${r + 1}`;
      const st = r === 0 && sh.header !== false ? ' s="1"' : '';
      if (typeof v === 'number' && Number.isFinite(v)) cells.push(`<c r="${ref}"${st}><v>${v}</v></c>`);
      else if (typeof v === 'boolean') cells.push(`<c r="${ref}"${st} t="b"><v>${v ? 1 : 0}</v></c>`);
      else cells.push(`<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`);
    }
    return `<row r="${r + 1}">${cells.join('')}</row>`;
  }).join('');
  const maxC = rows.reduce((m, r) => Math.max(m, r.length), 1);
  return `${XML}<worksheet xmlns="${NS}"><dimension ref="A1:${colName(maxC - 1)}${Math.max(1, rows.length)}"/>${view}<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${body}</sheetData></worksheet>`;
}

const STYLES = `${XML}<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>`
  + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EBFC"/><bgColor indexed="64"/></patternFill></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf></cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

// sheets: [{ name, rows:[[…]], widths?:[…], rtl?:bool, header?:bool (الصف الأول عناوين؛ افتراضيًا true) }]
export async function buildXlsx(sheets) {
  const list = sheets.map((s, i) => ({ ...s, name: sheetTitle(s.name, i) }));
  const files = [
    { name: '[Content_Types].xml', text: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${list.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: '_rels/.rels', text: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', text: `${XML}<workbook xmlns="${NS}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${list.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', text: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${list.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', text: STYLES },
    ...list.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, text: sheetXml(s) })),
  ].map((f) => ({ name: f.name, data: enc.encode(f.text) }));
  return zip(files);
}

// ---------------------------------------------------------------- قراءة xlsx
const parseXml = (text, what) => {
  const d = new DOMParser().parseFromString(text, 'application/xml');
  if (d.getElementsByTagName('parsererror').length) throw new Error(`تعذّرت قراءة ${what} داخل الملف.`);
  return d;
};
const els = (node, name) => Array.from(node.getElementsByTagNameNS('*', name));
const colIndex = (letters) => { let n = 0; for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

export async function readXlsx(input) {
  const buf = input instanceof ArrayBuffer ? input : await input.arrayBuffer();
  const u8 = new Uint8Array(buf); const dv = new DataView(buf);
  const bad = () => new Error('الملف ليس بصيغة xlsx صالحة. إن كان بصيغة xls القديمة فاحفظه من Excel بصيغة xlsx أو CSV.');
  let e = u8.length - 22; const min = Math.max(0, u8.length - 22 - 65535);
  for (; e >= min; e--) if (dv.getUint32(e, true) === 0x06054b50) break;
  if (e < min) throw bad();
  const count = dv.getUint16(e + 10, true); let off = dv.getUint32(e + 16, true);
  const entries = {};
  for (let i = 0; i < count; i++) {
    if (off + 46 > u8.length || dv.getUint32(off, true) !== 0x02014b50) throw bad();
    const nlen = dv.getUint16(off + 28, true); const elen = dv.getUint16(off + 30, true); const clen = dv.getUint16(off + 32, true);
    entries[dec.decode(u8.subarray(off + 46, off + 46 + nlen))] = { method: dv.getUint16(off + 10, true), csize: dv.getUint32(off + 20, true), lo: dv.getUint32(off + 42, true) };
    off += 46 + nlen + elen + clen;
  }
  const get = async (name) => {
    const en = entries[name]; if (!en) return null;
    const start = en.lo + 30 + dv.getUint16(en.lo + 26, true) + dv.getUint16(en.lo + 28, true);
    const data = u8.subarray(start, start + en.csize);
    if (en.method === 0) return dec.decode(data);
    if (en.method === 8) return dec.decode(await inflateRaw(data));
    throw bad();
  };
  const wbText = await get('xl/workbook.xml');
  if (!wbText) throw bad();
  const wb = parseXml(wbText, 'قائمة الأوراق');
  const relText = await get('xl/_rels/workbook.xml.rels');
  const rels = {};
  if (relText) for (const r of els(parseXml(relText, 'علاقات الأوراق'), 'Relationship')) rels[r.getAttribute('Id')] = r.getAttribute('Target');
  const ssText = await get('xl/sharedStrings.xml');
  const shared = ssText ? els(parseXml(ssText, 'النصوص'), 'si').map((si) => els(si, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('')) : [];

  const sheets = [];
  for (const s of els(wb, 'sheet')) {
    const rid = s.getAttributeNS(REL, 'id') || s.getAttribute('r:id');
    let target = rels[rid] || `worksheets/sheet${sheets.length + 1}.xml`;
    target = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.?\//, '')}`;
    const text = await get(target);
    if (!text) continue;
    const doc = parseXml(text, `الورقة ${s.getAttribute('name')}`);
    const rows = [];
    let rowNo = 0;
    for (const row of els(doc, 'row')) {
      rowNo = Number(row.getAttribute('r')) || rowNo + 1;
      let seq = 0;
      for (const c of els(row, 'c')) {
        const m = /^([A-Z]+)(\d+)$/.exec(c.getAttribute('r') || '');
        const ci = m ? colIndex(m[1]) : seq;
        seq = ci + 1;
        const t = c.getAttribute('t');
        let v;
        if (t === 'inlineStr') v = els(c, 't').map((x) => x.textContent).join('');
        else {
          const ve = els(c, 'v')[0]; const raw = ve ? ve.textContent : '';
          v = t === 's' ? (shared[Number(raw)] ?? '') : t === 'b' ? raw === '1' : t === 'str' || t === 'e' ? raw : raw === '' ? '' : (Number.isFinite(Number(raw)) ? Number(raw) : raw);
        }
        if (v === '' || v === undefined) continue;
        (rows[rowNo - 1] = rows[rowNo - 1] || [])[ci] = v;
      }
    }
    const dense = Array.from(rows, (r) => Array.from(r || [], (x) => (x === undefined ? '' : x)));
    sheets.push({ name: s.getAttribute('name') || `ورقة ${sheets.length + 1}`, rows: dense });
  }
  if (!sheets.length) throw bad();
  return { sheets };
}

// ---------------------------------------------------------------- CSV
export function decodeText(buf) {
  const u8 = new Uint8Array(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch { /* ليس UTF-8 */ }
  try { return new TextDecoder('windows-1256').decode(u8); } catch { return dec.decode(u8); }
}
export function parseCSV(text) {
  const src = String(text).replace(/^﻿/, '');
  const first = src.split(/\r?\n/, 1)[0] || '';
  const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

// يقرأ ملفًا مرفوعًا (xlsx أو csv/txt) ويعيد { name, rows }[] ؛ CSV ورقة واحدة
export async function readTable(file) {
  const buf = await file.arrayBuffer();
  const lower = String(file.name || '').toLowerCase();
  if (/\.xls$/.test(lower)) throw new Error('صيغة xls القديمة غير مدعومة. افتح الملف في Excel واحفظه بصيغة xlsx أو CSV.');
  const isZip = new Uint8Array(buf, 0, 2).join() === '80,75'; // "PK"
  if (isZip || /\.xlsx$/.test(lower)) return (await readXlsx(buf)).sheets;
  return [{ name: 'CSV', rows: parseCSV(decodeText(buf)) }];
}
