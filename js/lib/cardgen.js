// توليد الكروت (CR80 = 85.6×54 مم): الوجه والظهر يُرسمان على canvas ليظهر العربي مشكَّلًا بخط المنصة،
// ثم يُجمعان في PDF بحيث يبقى الملف صغيرًا حتى لآلاف الكروت:
//   • الخلفية (الاسم والشعار) والظهر صورة واحدة مشتركة بين كل الصفحات.
//   • الـQR مربعات متجهة حادة (تُقرأ بأي ماسح مهما كبّرتَ) ويحمل الكود فقط — لا اسم ولا بيانات.
//   • أرقام الكود صور حروف جاهزة (10 صور فقط تتكرر).
import { loadJsPDF, loadQRCode } from './loader.js';
import { phoneFmt } from './fmt.js';

export const CARD = { w: 85.6, h: 54 };
export const PPM_PRINT = 23.622; // نقطة/مم عند 600 dpi
const FONT = '"Plex", system-ui, sans-serif';
const C = { brand: '#27369b', ink: '#14182b', mute: '#586078', tint: '#dfe4fb', accent: '#f0b429', line: '#d5d9e8' };

// هندسة الوجهين بالمليمتر (مشتركة بين المعاينة وملف الطباعة)
export const G = {
  edge: 4,
  header: 15,
  logo: { size: 10.6, x: CARD.w - 4 - 10.6, y: 2.2 },
  qr: { x: 4, y: 19, size: 31 }, // المربع كاملًا مع الهامش الأبيض
  codeRight: CARD.w - 4,
  textLeft: 38,
  labelY: 24.2,
  digitsTop: 26.6,
  ruleY: 39.6,
  captionY: [43.4, 47.4],
  backHeader: 10,
};
export const QUIET = 4; // هامش QR بالوحدات (المعيار)

// ---------------------------------------------------------------- الخطوط والصور
let fontsP = null;
export function ensureFonts() {
  if (!fontsP) {
    fontsP = Promise.all(['500', '600', '700'].map((w) => document.fonts.load(`${w} 32px "Plex"`, 'كود الطالب ابتثجحخ 0123456789')))
      .then(() => document.fonts.ready).catch(() => {});
  }
  return fontsP;
}
export function loadLogo(url) {
  if (!url) return Promise.resolve(null);
  return new Promise((res) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => res(null); im.src = url; });
}
export async function makeQR(code) {
  const qrcode = await loadQRCode();
  const q = qrcode(0, 'Q');
  q.addData(String(code));
  q.make();
  return q;
}

// ---------------------------------------------------------------- أدوات رسم
const roundRect = (x, px, py, w, h, r) => { x.beginPath(); x.moveTo(px + r, py); x.arcTo(px + w, py, px + w, py + h, r); x.arcTo(px + w, py + h, px, py + h, r); x.arcTo(px, py + h, px, py, r); x.arcTo(px, py, px + w, py, r); x.closePath(); };
function drawContain(x, img, px, py, w, h) {
  const k = Math.min(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * k, dh = img.naturalHeight * k;
  x.drawImage(img, px + (w - dw) / 2, py + (h - dh) / 2, dw, dh);
}
function fitPx(x, text, maxW, startPx, minPx, weight) {
  let px = startPx;
  for (;;) {
    x.font = `${weight} ${px}px ${FONT}`;
    if (x.measureText(text).width <= maxW || px <= minPx) return px;
    px -= 1;
  }
}
function wrapLines(x, text, maxW) {
  const lines = []; let cur = '';
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    const t = cur ? `${cur} ${w}` : w;
    if (!cur || x.measureText(t).width <= maxW) cur = t; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}
function newCanvas(ppm) {
  const cv = document.createElement('canvas');
  cv.width = Math.round(CARD.w * ppm); cv.height = Math.round(CARD.h * ppm);
  const x = cv.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height);
  x.direction = 'rtl'; x.textAlign = 'right'; x.textBaseline = 'alphabetic';
  return { cv, x, mm: (v) => v * ppm };
}

// مقاييس أرقام الكود: تصغَّر تلقائيًا حتى تتسع n خانات في عرض الجانب الأيمن
export function digitMetrics(n, ppm = PPM_PRINT) {
  const p = document.createElement('canvas').getContext('2d');
  const room = G.codeRight - G.textLeft;
  let fontMm = 11.6;
  for (;;) {
    p.font = `700 ${fontMm * ppm}px ${FONT}`;
    let adv = 0;
    for (let d = 0; d < 10; d++) adv = Math.max(adv, p.measureText(String(d)).width);
    const cellMm = (adv / ppm) * 1.07;
    if (cellMm * n <= room || fontMm <= 7) return { fontMm, cellMm, asc: p.measureText('0').actualBoundingBoxAscent / ppm };
    fontMm -= 0.4;
  }
}

// ---------------------------------------------------------------- الوجه الأمامي (بلا QR وبلا الكود)
export function renderFront(org, { ppm = PPM_PRINT, logoImg = null } = {}) {
  const { cv, x, mm } = newCanvas(ppm);
  const W = cv.width;
  x.fillStyle = C.brand; x.fillRect(0, 0, W, mm(G.header));
  x.fillStyle = C.accent; x.fillRect(0, mm(G.header), W, mm(0.7));
  let textRight = CARD.w - G.edge;
  if (logoImg) {
    const { x: lx, y: ly, size } = G.logo;
    x.fillStyle = '#fff'; roundRect(x, mm(lx), mm(ly), mm(size), mm(size), mm(1.6)); x.fill();
    drawContain(x, logoImg, mm(lx + 0.8), mm(ly + 0.8), mm(size - 1.6), mm(size - 1.6));
    textRight = lx - 3;
  }
  const name = String(org.name || 'المعلم').trim();
  const subject = String(org.subject || '').trim();
  const maxW = mm(textRight - G.edge);
  const np = fitPx(x, name, maxW, mm(5.2), mm(3.2), 700);
  x.font = `700 ${np}px ${FONT}`; x.fillStyle = '#fff';
  x.fillText(name, mm(textRight), mm(subject ? 7.1 : 9.4));
  if (subject) {
    const sp = fitPx(x, subject, maxW, mm(3.4), mm(2.4), 500);
    x.font = `500 ${sp}px ${FONT}`; x.fillStyle = C.tint;
    x.fillText(subject, mm(textRight), mm(12));
  }
  x.fillStyle = C.mute; x.font = `600 ${mm(3.1)}px ${FONT}`;
  x.fillText('كود الطالب', mm(G.codeRight), mm(G.labelY));
  x.strokeStyle = C.line; x.lineWidth = mm(0.25);
  x.beginPath(); x.moveTo(mm(G.textLeft), mm(G.ruleY)); x.lineTo(mm(G.codeRight), mm(G.ruleY)); x.stroke();
  x.fillStyle = C.mute; x.font = `500 ${mm(2.9)}px ${FONT}`;
  wrapLines(x, 'امسح الكارت أو اكتب الكود عند الدخول', mm(G.codeRight - G.textLeft)).slice(0, 2).forEach((l, i) => x.fillText(l, mm(G.codeRight), mm(G.captionY[i])));
  return cv;
}

// ---------------------------------------------------------------- الظهر: أرقام التواصل + تعليمة الفقد
export const DEFAULT_CARD_NOTE = 'في حال فقد الكارت بلّغ المعلم.';
export function renderBack(org, { ppm = PPM_PRINT } = {}) {
  const { cv, x, mm } = newCanvas(ppm);
  const W = cv.width, H = cv.height;
  x.fillStyle = C.brand; x.fillRect(0, 0, W, mm(G.backHeader));
  const name = String(org.name || 'المعلم').trim();
  x.textAlign = 'center'; x.fillStyle = '#fff';
  x.font = `700 ${fitPx(x, name, mm(CARD.w - 2 * G.edge), mm(4.4), mm(3), 700)}px ${FONT}`;
  x.fillText(name, W / 2, mm(6.6));
  const phones = (Array.isArray(org.contact_phones) ? org.contact_phones : []).map((p) => String(p).trim()).filter(Boolean).slice(0, 3);
  if (phones.length) {
    x.fillStyle = C.mute; x.font = `600 ${mm(3)}px ${FONT}`;
    x.fillText('للتواصل', W / 2, mm(16));
    x.direction = 'ltr'; x.fillStyle = C.ink; x.font = `700 ${mm(5.2)}px ${FONT}`;
    const y0 = phones.length === 1 ? 24.5 : 23.2;
    phones.forEach((p, i) => x.fillText(phoneFmt(p), W / 2, mm(y0 + i * 6.6)));
    x.direction = 'rtl';
  }
  const note = String(org.card_note || '').trim() || DEFAULT_CARD_NOTE;
  x.fillStyle = C.ink; x.font = `700 ${mm(3.5)}px ${FONT}`;
  const lines = wrapLines(x, note, mm(CARD.w - 2 * G.edge - 4)).slice(0, 2);
  const yb = lines.length === 2 ? 43.8 : 46.2;
  lines.forEach((l, i) => x.fillText(l, W / 2, mm(yb + i * 4.8)));
  x.fillStyle = C.accent; x.fillRect(0, H - mm(1.2), W, mm(1.2));
  return cv;
}

// ---------------------------------------------------------------- معاينة كاملة على canvas (بالـQR والكود) لشاشة الكروت
export async function renderPreview(side, org, code = '12345', { ppm = 14 } = {}) {
  await ensureFonts();
  if (side === 'back') return renderBack(org, { ppm });
  const logo = await loadLogo(org.logo_url);
  const cv = renderFront(org, { ppm, logoImg: logo });
  const x = cv.getContext('2d');
  const mm = (v) => v * ppm;
  const qr = await makeQR(code);
  const n = qr.getModuleCount(), mod = G.qr.size / (n + QUIET * 2);
  x.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) x.fillRect(mm(G.qr.x + (QUIET + c) * mod), mm(G.qr.y + (QUIET + r) * mod), mm(mod) + 0.6, mm(mod) + 0.6);
  const m = digitMetrics(String(code).length, ppm);
  const x0 = G.codeRight - String(code).length * m.cellMm;
  x.direction = 'ltr'; x.textAlign = 'center'; x.fillStyle = C.ink; x.font = `700 ${m.fontMm * ppm}px ${FONT}`;
  [...String(code)].forEach((d, i) => x.fillText(d, mm(x0 + (i + 0.5) * m.cellMm), mm(G.digitsTop + m.asc + 0.1)));
  return cv;
}

// ---------------------------------------------------------------- PDF
function drawQRVector(doc, qr, ox, oy) {
  const n = qr.getModuleCount(), mod = G.qr.size / (n + QUIET * 2);
  doc.setFillColor(0, 0, 0);
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!qr.isDark(r, c)) { c++; continue; }
      let e = c; while (e < n && qr.isDark(r, e)) e++;
      doc.rect(ox + G.qr.x + (QUIET + c) * mod, oy + G.qr.y + (QUIET + r) * mod, (e - c) * mod, mod + 0.02, 'F'); // تداخل طفيف يمنع خطوط الفصل بين الصفوف
      c = e;
    }
  }
}
function digitGlyphs(n) {
  const m = digitMetrics(n, PPM_PRINT);
  const w = Math.ceil(m.cellMm * PPM_PRINT), h = Math.ceil((m.asc + 0.3) * PPM_PRINT);
  const out = {};
  for (let d = 0; d < 10; d++) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const x = cv.getContext('2d');
    x.direction = 'ltr'; x.textAlign = 'center'; x.fillStyle = C.ink; x.font = `700 ${m.fontMm * PPM_PRINT}px ${FONT}`;
    x.fillText(String(d), w / 2, Math.round(m.asc * PPM_PRINT) + 2);
    out[d] = cv.toDataURL('image/png');
  }
  return { ...m, w: w / PPM_PRINT, h: h / PPM_PRINT, img: out };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

// sides: both | front | back ؛ layout: card (صفحة لكل وجه بمقاس الكارت لطابعات PVC) | a4 (10 كروت بالصفحة مع خطوط قص)
export async function buildCardsPdf({ org, codes, sides = 'both', layout = 'card', onProgress } = {}) {
  const list = (codes || []).map(String);
  if (!list.length) throw new Error('لا توجد أكواد للطباعة.');
  const bad = list.find((c) => !/^\d{5,6}$/.test(c));
  if (bad) throw new Error(`الكود «${bad}» ليس من 5 أو 6 أرقام.`);
  await ensureFonts();
  const [jsPDF, qrcode, logo] = await Promise.all([loadJsPDF(), loadQRCode(), loadLogo(org.logo_url)]);
  const front = sides !== 'back' ? renderFront(org, { logoImg: logo }).toDataURL('image/png') : null;
  const back = sides !== 'front' ? renderBack(org).toDataURL('image/png') : null;
  const gl = sides !== 'back' ? digitGlyphs(list.some((c) => c.length === 6) ? 6 : 5) : null;

  const a4 = layout === 'a4';
  const doc = new jsPDF(a4 ? { unit: 'mm', format: 'a4', orientation: 'portrait', compress: true } : { unit: 'mm', format: [CARD.w, CARD.h], orientation: 'landscape', compress: true });
  doc.setProperties({ title: 'كروت الطلاب', subject: `${list[0]} – ${list[list.length - 1]}`, author: String(org.name || ''), creator: 'منصة المعلم' });
  let started = false;
  const page = () => { if (started) doc.addPage(a4 ? 'a4' : [CARD.w, CARD.h], a4 ? 'portrait' : 'landscape'); started = true; };
  const guide = (ox, oy) => { doc.setDrawColor(185); doc.setLineWidth(0.1); doc.rect(ox, oy, CARD.w, CARD.h, 'S'); };
  const drawFront = (ox, oy, code) => {
    doc.addImage(front, 'PNG', ox, oy, CARD.w, CARD.h, 'front', 'FAST');
    const q = qrcode(0, 'Q'); q.addData(code); q.make();
    drawQRVector(doc, q, ox, oy);
    const x0 = G.codeRight - code.length * gl.cellMm;
    [...code].forEach((d, i) => doc.addImage(gl.img[d], 'PNG', ox + x0 + i * gl.cellMm, oy + G.digitsTop, gl.w, gl.h, `g${d}`, 'FAST'));
  };
  const drawBack = (ox, oy) => doc.addImage(back, 'PNG', ox, oy, CARD.w, CARD.h, 'back', 'FAST');

  if (!a4) {
    if (sides === 'back') { page(); drawBack(0, 0); }
    else {
      for (let i = 0; i < list.length; i++) {
        page(); drawFront(0, 0, list[i]);
        if (sides === 'both') { page(); drawBack(0, 0); }
        if (i % 25 === 24) { if (onProgress) onProgress(i + 1, list.length); await tick(); }
      }
    }
  } else {
    const COLS = 2, ROWS = 5, GAP = 3, per = COLS * ROWS;
    const X0 = (210 - (COLS * CARD.w + (COLS - 1) * GAP)) / 2, Y0 = (297 - (ROWS * CARD.h + (ROWS - 1) * GAP)) / 2;
    const pos = (k, mirror) => { const r = Math.floor(k / COLS); const c0 = k % COLS; const c = mirror ? COLS - 1 - c0 : c0; return [X0 + c * (CARD.w + GAP), Y0 + r * (CARD.h + GAP)]; };
    if (sides === 'back') {
      page();
      for (let k = 0; k < Math.min(per, list.length); k++) { const [ox, oy] = pos(k, false); drawBack(ox, oy); guide(ox, oy); }
    } else {
      for (let p = 0; p * per < list.length; p++) {
        const chunk = list.slice(p * per, (p + 1) * per);
        page();
        chunk.forEach((code, k) => { const [ox, oy] = pos(k, false); drawFront(ox, oy, code); guide(ox, oy); });
        if (sides === 'both') { page(); chunk.forEach((_, k) => { const [ox, oy] = pos(k, true); drawBack(ox, oy); guide(ox, oy); }); } // أعمدة معكوسة ليطابق الطباعة على الوجهين
        if (onProgress) onProgress(Math.min((p + 1) * per, list.length), list.length);
        await tick();
      }
    }
  }
  return { doc, pages: doc.getNumberOfPages() };
}
