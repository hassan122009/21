// تنسيقات: أرقام، مال، تواريخ، هواتف، روابط واتساب، تنزيل ملفات
import { app } from './store.js';

export const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

// الأرقام العربية-الهندية والفارسية → لاتينية (لحقول الكود والهاتف)
export function toLatin(s) {
  return String(s ?? '').replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6f0);
}
export function num(n, maxDigits = 2) {
  if (n === null || n === undefined || n === '' || Number.isNaN(Number(n))) return '—';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: maxDigits }).format(Number(n));
}
// المبلغ: "1,250 ج" — العملة من إعدادات المساحة
export function money(n, cur) {
  if (n === null || n === undefined || n === '') return '—';
  const c = cur ?? app.get().me?.org?.currency ?? 'ج';
  return `${num(n, 2)} ${c}`;
}
export const pct = (n) => (n === null || n === undefined ? '—' : `${num(n, 1)}%`);

// ---------- التواريخ (كلها نصوص YYYY-MM-DD لتفادي فروق التوقيت) ----------
const pad = (n) => String(n).padStart(2, '0');
export function toISO(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function parseISO(s) { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d, 12, 0, 0); }
export function todayISO() {
  const tz = app.get().me?.org?.timezone || 'Africa/Cairo';
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
}
export function addDays(iso, n) { const d = parseISO(iso); d.setDate(d.getDate() + n); return toISO(d); }
export function dayName(iso) { return AR_DAYS[parseISO(iso).getDay()]; }
export function dateLong(iso) { const d = parseISO(iso); return `${AR_DAYS[d.getDay()]} ${d.getDate()} ${AR_MONTHS[d.getMonth()]}`; }
export function dateFull(iso) { const d = parseISO(iso); return `${d.getDate()} ${AR_MONTHS[d.getMonth()]} ${d.getFullYear()}`; }
export function dateShort(iso) { const d = parseISO(iso); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; }
export function dateNum(iso) { const d = parseISO(iso); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; }
export function relDay(iso, today = todayISO()) {
  if (iso === today) return 'اليوم';
  if (iso === addDays(today, -1)) return 'أمس';
  if (iso === addDays(today, 1)) return 'غدًا';
  return dateLong(iso);
}
// '16:00:00' → '4:00 م'
export function timeAr(t) {
  if (!t) return '';
  const [h, m] = String(t).split(':').map(Number);
  const suffix = h >= 12 ? 'م' : 'ص';
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${suffix}`;
}
export const timeRange = (a, b) => (a && b ? `${timeAr(a)} – ${timeAr(b)}` : timeAr(a));
// منذ كذا (من timestamp)
export function ago(ts) {
  const s = Math.max(0, (Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 45) return 'الآن';
  if (s < 3600) return `منذ ${Math.round(s / 60)} د`;
  if (s < 86400) return `منذ ${Math.round(s / 3600)} س`;
  return `منذ ${Math.round(s / 86400)} يوم`;
}
export function timeOfTs(ts) {
  const tz = app.get().me?.org?.timezone || 'Africa/Cairo';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ts));
  return timeAr(parts);
}

// ---------- هواتف ----------
export function phoneFmt(p) {
  if (!p) return '';
  const s = String(p);
  if (/^01\d{9}$/.test(s)) return `${s.slice(0, 4)} ${s.slice(4, 7)} ${s.slice(7)}`;
  return s;
}
// رقم محلي مصري 01xxxxxxxxx → 201xxxxxxxxx ؛ الدولي +… → أرقام فقط
export function waNumber(p) {
  const s = String(p || '').trim();
  if (s.startsWith('+')) return s.replace(/\D/g, '');
  if (/^0\d+$/.test(s)) return '20' + s.slice(1);
  return s.replace(/\D/g, '');
}
export const waLink = (phone, text) => `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text || '')}`;
export const telLink = (phone) => `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;

// ---------- نصوص ----------
export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  const c = parts[0]?.[0] || '؟';
  return /[إآٱ]/.test(c) ? 'أ' : c; // «إ» بحجم كبير تشبه علامة التعجب، فنوحّد أشكال الألف
}
// أسماء بالعدد: plural(3, 'طالب', 'طالبان', 'طلاب') → "3 طلاب"
export function plural(n, one, two, many, withNum = true) {
  const k = Number(n);
  const w = k === 1 ? one : k === 2 ? two : many;
  return withNum ? (k === 1 ? w : k === 2 ? w : `${num(k, 0)} ${w}`) : w;
}
export function renderTemplate(body, vars) {
  return String(body || '').replace(/\{([^}]+)\}/g, (m, k) => (vars && vars[k] !== undefined && vars[k] !== null ? vars[k] : m));
}
export function normalizeText(s) { return String(s ?? '').trim().replace(/\s+/g, ' '); }
export function uuid() { return (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); })); }

// ---------- ملفات ----------
export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
// CSV يفتحه Excel بالعربية (BOM + CRLF)
export function toCSV(rows, columns) {
  const cols = columns || Object.keys(rows[0] || {}).map((k) => ({ key: k, label: k }));
  // حماية من حقن الصيغ: النص الذي يبدأ بـ = أو + أو - أو @ يُسبَق بعلامة ' كي لا ينفّذه Excel (الأرقام الصريحة وأرقام الهاتف لا تتأثر)
  const esc = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.map((c) => esc(c.label)).join(',')];
  for (const r of rows) lines.push(cols.map((c) => esc(typeof c.get === 'function' ? c.get(r) : r[c.key])).join(','));
  return '﻿' + lines.join('\r\n');
}
export const downloadCSV = (filename, rows, columns) => downloadBlob(filename, new Blob([toCSV(rows, columns)], { type: 'text/csv;charset=utf-8' }));
