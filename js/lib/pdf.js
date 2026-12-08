// تصدير جدول إلى PDF بخط عربي سليم.
// الفكرة: نرسم كل صفحة على canvas بالمتصفح (فيتولى هو تشكيل الحروف العربية واتجاه النص) ثم نضيفها كصورة إلى ملف PDF بمقاس A4.
// لذلك الصفحة صورة: تُطبع وتُرسل بجودة جيدة لكن نصّها غير قابل للتحديد أو النسخ (للتحرير استخدم Excel).
import { loadJsPDF } from './loader.js';
import { downloadBlob, toLatin } from './fmt.js';

const FONT = '"Plex", system-ui, sans-serif';
const PPM = 7; // بكسل لكل مليمتر (≈ 178 نقطة في البوصة)
const INK = '#1d2233'; const MUTE = '#5b6478'; const LINE = '#cfd4e2'; const HEAD = '#3730a3'; const STRIPE = '#f3f4fb';
export const PDF_MAX_ROWS = 3000;

let fontsP = null;
function ensureFonts() {
  if (!fontsP) {
    fontsP = Promise.all(['400', '500', '600', '700'].map((w) => document.fonts.load(`${w} 32px "Plex"`, 'الطالب ابتثجحخ المجموع 0123456789')))
      .then(() => document.fonts.ready).catch(() => {});
  }
  return fontsP;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// أرقام وتواريخ وهواتف: تُعرض من اليسار لليمين وفي منتصف الخانة
const LTRISH = /^[\s\d+\-:/.,%٠-٩()×*=<>]+$/;
function fit(x, text, maxW) {
  const t = String(text ?? '');
  if (!t || x.measureText(t).width <= maxW) return t;
  let lo = 0; let hi = t.length;
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (x.measureText(`${t.slice(0, mid)}…`).width <= maxW) lo = mid; else hi = mid - 1; }
  return `${t.slice(0, lo)}…`;
}

// o.columns: [{ title, minMm?, maxMm?, fixedMm?, align?: 'start'|'center', ltr?: boolean }]   (العمود الأول عند الحافة اليمنى)
// o.rows: مصفوفة صفوف، كل صف مصفوفة نصوص.
// o.cellStyle(r, c, text) => { bg?, color?, bold?, size? }  (اختياري: تلوين خانات معيّنة)
// o.grid: يرسم حدودًا على كل الخانات (لأوراق الطباعة). o.rowMm: ارتفاع الصف. o.fontMm: حجم الخط. o.headMm/o.headFontMm: ارتفاع رأس الجدول وخطّه (عمود vertical يُكتب نصّ رأسه رأسيًا).
export async function buildTablePdf(o) {
  const jsPDF = await loadJsPDF();
  await ensureFonts();
  const cols = o.columns;
  const landscape = o.landscape ?? cols.length > 7;
  const W = landscape ? 297 : 210; const H = landscape ? 210 : 297;
  const M = 10; const rowH = o.rowMm || 7; const fs = o.fontMm || 3.3;
  const headH2 = o.headMm || rowH; const headFs = o.headFontMm || fs;
  const tableW = W - 2 * M;
  const rows = o.rows || [];

  // عرض الأعمدة: بحسب أطول نص (حتى حدود معقولة) ثم يُقاس ليملأ عرض الصفحة
  const mc = document.createElement('canvas').getContext('2d');
  const widths = cols.map((c, i) => {
    if (c.fixedMm) return c.fixedMm;
    mc.font = `600 ${fs * PPM}px ${FONT}`;
    let m = mc.measureText(c.title || '').width;
    mc.font = `500 ${fs * PPM}px ${FONT}`;
    for (let r = 0; r < Math.min(rows.length, 400); r++) { const w = mc.measureText(String(rows[r][i] ?? '')).width; if (w > m) m = w; }
    return clamp(m / PPM + 4, c.minMm || 9, c.maxMm || 70);
  });
  const fixedSum = cols.reduce((s, c, i) => s + (c.fixedMm ? widths[i] : 0), 0);
  const flexSum = widths.reduce((s, w, i) => s + (cols[i].fixedMm ? 0 : w), 0);
  const k = flexSum > 0 ? (tableW - fixedSum) / flexSum : 1;
  const wmm = widths.map((w, i) => (cols[i].fixedMm ? w : w * k));
  const lefts = []; { let right = W - M; wmm.forEach((w, i) => { lefts[i] = right - w; right -= w; }); }

  const subLines = [].concat(o.subtitle || []).filter(Boolean);
  const headH = 10 + subLines.length * 5 + 3;
  const footH = 9;
  const firstCap = Math.max(1, Math.floor((H - M - footH - headH - headH2) / rowH));
  const nextCap = Math.max(1, Math.floor((H - M - footH - 8 - headH2) / rowH));
  const pages = rows.length <= firstCap ? 1 : 1 + Math.ceil((rows.length - firstCap) / nextCap);

  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4', compress: true });
  const now = new Date(); const p2 = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`; // بلا علامات اتجاه (تُفسد ترتيب الأرقام على canvas)

  const cell = (x, text, ci, y, { bold, color, size, align } = {}) => {
    const c = cols[ci];
    const t = String(text ?? '');
    const ltr = c.ltr || LTRISH.test(t);
    const pad = 1.6; const maxW = (wmm[ci] - 2 * pad) * PPM;
    x.font = `${bold ? 700 : 500} ${(size || fs) * PPM}px ${FONT}`;
    x.fillStyle = color || INK; x.direction = ltr ? 'ltr' : 'rtl';
    const shown = fit(x, t, maxW);
    const centered = (align || c.align) === 'center' || (ltr && (align || c.align) !== 'start');
    if (centered) { x.textAlign = 'center'; x.fillText(shown, (lefts[ci] + wmm[ci] / 2) * PPM, y * PPM); }
    else { x.textAlign = 'right'; x.fillText(shown, (lefts[ci] + wmm[ci] - pad) * PPM, y * PPM); }
  };

  let idx = 0;
  for (let p = 0; p < pages; p++) {
    const cv = document.createElement('canvas');
    cv.width = Math.round(W * PPM); cv.height = Math.round(H * PPM);
    const x = cv.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height);
    x.textBaseline = 'middle';
    let y = M;
    if (p === 0) {
      x.direction = 'rtl'; x.textAlign = 'right'; x.fillStyle = INK; x.font = `700 ${6 * PPM}px ${FONT}`;
      x.fillText(o.title || '', (W - M) * PPM, (y + 4) * PPM);
      x.font = `500 ${3.4 * PPM}px ${FONT}`; x.fillStyle = MUTE;
      subLines.forEach((l, i) => x.fillText(l, (W - M) * PPM, (y + 11 + i * 5) * PPM));
      y += headH - 3;
      x.strokeStyle = LINE; x.lineWidth = 0.3 * PPM; x.beginPath(); x.moveTo(M * PPM, (y - 1.5) * PPM); x.lineTo((W - M) * PPM, (y - 1.5) * PPM); x.stroke();
    } else {
      x.direction = 'rtl'; x.textAlign = 'right'; x.fillStyle = MUTE; x.font = `600 ${3.2 * PPM}px ${FONT}`;
      x.fillText(o.title || '', (W - M) * PPM, (y + 2) * PPM);
      y += 8;
    }
    // رأس الجدول (الأعمدة المعلَّمة vertical يُكتب نصها رأسيًا من أسفل لأعلى)
    x.fillStyle = HEAD; x.fillRect(M * PPM, y * PPM, tableW * PPM, headH2 * PPM);
    cols.forEach((c, ci) => {
      if (!c.vertical) return cell(x, c.title, ci, y + headH2 / 2, { bold: true, color: '#fff', align: 'center', size: headFs });
      x.save(); x.translate((lefts[ci] + wmm[ci] / 2) * PPM, (y + headH2 / 2) * PPM); x.rotate(-Math.PI / 2);
      x.font = `700 ${headFs * PPM}px ${FONT}`; x.fillStyle = '#fff'; x.direction = 'ltr'; x.textAlign = 'center';
      x.fillText(fit(x, c.title, (headH2 - 2) * PPM), 0, 0); x.restore();
    });
    if (o.grid) { x.strokeStyle = LINE; x.lineWidth = 0.2 * PPM; x.strokeRect(M * PPM, y * PPM, tableW * PPM, headH2 * PPM); }
    y += headH2;
    // الصفوف
    const cap = p === 0 ? firstCap : nextCap;
    for (let i = 0; i < cap && idx < rows.length; i++, idx++) {
      const r = rows[idx];
      if (!o.grid && idx % 2 === 1) { x.fillStyle = STRIPE; x.fillRect(M * PPM, y * PPM, tableW * PPM, rowH * PPM); }
      for (let ci = 0; ci < cols.length; ci++) {
        const st = (o.cellStyle && o.cellStyle(idx, ci, r[ci])) || {};
        if (st.bg) { x.fillStyle = st.bg; x.fillRect(lefts[ci] * PPM, y * PPM, wmm[ci] * PPM, rowH * PPM); }
        cell(x, r[ci], ci, y + rowH / 2, st);
      }
      if (o.grid) {
        x.strokeStyle = LINE; x.lineWidth = 0.2 * PPM;
        x.strokeRect(M * PPM, y * PPM, tableW * PPM, rowH * PPM);
        for (let ci = 1; ci < cols.length; ci++) { x.beginPath(); x.moveTo(lefts[ci - 1] * PPM, y * PPM); x.lineTo(lefts[ci - 1] * PPM, (y + rowH) * PPM); x.stroke(); }
      }
      y += rowH;
    }
    // التذييل
    x.fillStyle = MUTE; x.font = `500 ${2.9 * PPM}px ${FONT}`; x.textBaseline = 'middle';
    x.direction = 'rtl'; x.textAlign = 'right'; x.fillText(o.footer || '', (W - M) * PPM, (H - 6) * PPM);
    x.direction = 'ltr'; x.textAlign = 'left'; x.fillText(stamp, M * PPM, (H - 6) * PPM);
    x.direction = 'rtl'; x.textAlign = 'center'; x.fillText(`صفحة ${pages > 1 ? `${p + 1} من ${pages}` : '1'}`.replace(/\d+/g, (d) => toLatin(d)), (W / 2) * PPM, (H - 6) * PPM);

    if (p > 0) doc.addPage('a4', landscape ? 'landscape' : 'portrait');
    doc.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, W, H, undefined, 'FAST');
    cv.width = 0; cv.height = 0; // تحرير الذاكرة فورًا
    if (pages > 4) await new Promise((r) => setTimeout(r, 0)); // لا نجمّد الشاشة عند الملفات الكبيرة
  }
  return doc.output('blob');
}

export async function exportTablePdf(filename, o) {
  const blob = await buildTablePdf(o);
  downloadBlob(filename, blob);
  return blob;
}
