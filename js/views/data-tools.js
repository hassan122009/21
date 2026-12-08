// تصدير واستيراد وسجلات (للمعلم فقط):
//   تصدير: الطلاب / الحضور / الدرجات / المدفوعات إلى Excel أو CSV   |   استيراد: طلاب من Excel أو CSV مع ربط أكواد الكروت
//   المحذوفات: استعادة ما حُذف   |   السجل: آخر العمليات (من فعل ماذا ومتى وما الذي تغيّر)
import { html, useState, useMemo, useRef } from '../lib/kit.js';
import { PageHead, Tabs, Segmented, Chips, Select, Field, Check, Button, Badge, Item, Empty, ErrorBox, SkeletonList, Callout, Icon, confirmDialog, toast, showError, useAsync } from '../lib/ui.js';
import { exportTablePdf, PDF_MAX_ROWS } from '../lib/pdf.js';
import { rpc, refreshConfig } from '../lib/api.js';
import { app, useApp, isOwner } from '../lib/store.js';
import { href, navigate } from '../lib/router.js';
import { ATT, HW, STUDENT_STATUS, GUARDIAN, PAY_METHOD, label } from '../lib/labels.js';
import { buildXlsx, readTable } from '../lib/xlsx.js';
import { downloadBlob, toCSV, todayISO, addDays, ago, dateNum, timeOfTs, num, toLatin, normalizeText } from '../lib/fmt.js';

const yn = (v) => (v === null || v === undefined ? '' : v ? 'نعم' : 'لا');
const tsText = (v) => (v ? `${dateNum(String(v).slice(0, 10))} ${timeOfTs(v)}` : '');

// ================================================================== التصدير
const col = (key, title, width = 16, map) => ({ key, title, width, map });
const EXPORTS = {
  students: { label: 'الطلاب', time: false, cols: [
    col('name', 'الاسم', 28), col('code', 'الكود', 10), col('center', 'السنتر', 18), col('groups', 'المجموعات', 30),
    col('status', 'الحالة', 10, (v) => label(STUDENT_STATUS, v)), col('student_phone', 'هاتف الطالب', 15), col('father_phone', 'هاتف الأب', 15),
    col('mother_phone', 'هاتف الأم', 15), col('primary_guardian', 'ولي الأمر الأساسي', 16, (v) => label(GUARDIAN, v, '')), col('balance', 'الرصيد المستحق', 14), col('joined_on', 'تاريخ الالتحاق', 14)] },
  attendance: { label: 'الحضور', time: true, cols: [
    col('date', 'التاريخ', 13), col('start_time', 'الوقت', 9), col('group', 'المجموعة', 28), col('center', 'السنتر', 18), col('student', 'الطالب', 26), col('code', 'الكود', 10),
    col('status', 'الحالة', 10, (v) => label(ATT, v, '')), col('homework', 'الواجب', 12, (v) => label(HW, v, '')), col('is_guest', 'زائر', 8, yn), col('scanned_at', 'وقت التسجيل', 18, tsText)] },
  scores: { label: 'الدرجات', time: true, cols: [
    col('date', 'التاريخ', 13), col('assessment', 'الاختبار', 26), col('kind', 'النوع', 10), col('group', 'المجموعة', 28), col('student', 'الطالب', 26), col('code', 'الكود', 10),
    col('score', 'الدرجة', 10), col('total', 'من', 8), col('absent', 'غائب', 8, yn)] },
  payments: { label: 'المدفوعات', time: true, cols: [
    col('receipt_no', 'رقم الإيصال', 12), col('date', 'التاريخ', 13), col('student', 'الطالب', 26), col('code', 'الكود', 10), col('amount', 'المبلغ', 12),
    col('method', 'الطريقة', 12, (v) => label(PAY_METHOD, v, '')), col('center', 'السنتر', 18), col('collected_by', 'حصّلها', 18), col('note', 'ملاحظة', 24), col('voided', 'ملغى', 8, yn)] },
};
const SPANS = [{ value: 'month', label: 'هذا الشهر' }, { value: '3m', label: 'آخر 3 أشهر' }, { value: 'year', label: 'آخر سنة' }, { value: 'all', label: 'كل المدة' }, { value: 'custom', label: 'مخصص' }];
const PAGE = 2000; const MAX_ROWS = 200000;

function ExportTab() {
  const [kind, setKind] = useState('students');
  const [span, setSpan] = useState('month');
  const today = todayISO();
  const [custom, setCustom] = useState({ from: addDays(today, -29), to: today });
  const [format, setFormat] = useState('xlsx');
  const [busy, setBusy] = useState(false);
  const [got, setGot] = useState(0);
  const def = EXPORTS[kind];
  const range = !def.time || span === 'all' ? {} : span === 'month' ? { p_from: `${today.slice(0, 7)}-01`, p_to: today }
    : span === '3m' ? { p_from: addDays(today, -91), p_to: today } : span === 'year' ? { p_from: addDays(today, -365), p_to: today }
    : custom.from <= custom.to ? { p_from: custom.from, p_to: custom.to } : { p_from: custom.to, p_to: custom.from };

  const run = async () => {
    setBusy(true); setGot(0);
    try {
      const rows = [];
      for (let off = 0; off < MAX_ROWS; off += PAGE) {
        const page = await rpc('export_page', { p_kind: kind, ...range, p_limit: PAGE, p_offset: off });
        rows.push(...page); setGot(rows.length);
        if (page.length < PAGE) break;
      }
      if (rows.length === 0) { toast.warn('لا توجد بيانات في هذا النطاق.'); return; }
      const table = rows.map((r) => def.cols.map((c) => { const v = c.map ? c.map(r[c.key], r) : r[c.key]; return v === null || v === undefined ? '' : v; }));
      const stamp = today;
      if (format === 'pdf') {
        if (rows.length > PDF_MAX_ROWS) { toast.warn(`الملف كبير على PDF (${num(rows.length, 0)} صف). اختر فترة أقصر أو استخدم Excel (حتى ${num(PDF_MAX_ROWS, 0)} صف في PDF).`); return; }
        const org = app.get().me?.org?.name || '';
        const span = range.p_from ? `من ${dateNum(range.p_from)} إلى ${dateNum(range.p_to)}` : (def.time ? 'كل المدة' : '');
        await exportTablePdf(`${kind}-${stamp}.pdf`, {
          title: def.label, subtitle: [org, [span, `عدد الصفوف ${num(rows.length, 0)}`].filter(Boolean).join(' — ')], footer: org,
          columns: def.cols.map((c) => ({ title: c.title, maxMm: Math.max(14, c.width * 2.3) })),
          rows: table.map((r) => r.map((v) => String(v))),
        });
      } else if (format === 'xlsx') {
        downloadBlob(`${kind}-${stamp}.xlsx`, await buildXlsx([{ name: def.label, rows: [def.cols.map((c) => c.title), ...table], widths: def.cols.map((c) => c.width), rtl: true }]));
      } else {
        const cols = def.cols.map((c, i) => ({ label: c.title, get: (r) => r[i] }));
        downloadBlob(`${kind}-${stamp}.csv`, new Blob([toCSV(table, cols)], { type: 'text/csv;charset=utf-8' }));
      }
      toast.ok(`تم تجهيز الملف: ${num(rows.length, 0)} صف`);
    } catch (e) { showError(e); } finally { setBusy(false); }
  };

  return html`<div class="stack">
    <${Callout} kind="warn">الملف المُصدَّر يحتوي بيانات شخصية للطلاب وأولياء أمورهم. احفظه في مكان آمن ولا ترسله لأحد غير مسؤول عنه.<//>
    <${Field} label="ماذا تريد أن تصدّر؟"><${Chips} value=${kind} onValue=${setKind} options=${Object.entries(EXPORTS).map(([value, d]) => ({ value, label: d.label }))} /><//>
    ${def.time && html`<${Field} label="الفترة"><${Chips} scroll value=${span} onValue=${setSpan} options=${SPANS} /><//>`}
    ${def.time && span === 'custom' && html`<div class="grid-2">
      <${Field} label="من"><input class="input ltr" type="date" value=${custom.from} max=${today} onInput=${(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))} /><//>
      <${Field} label="إلى"><input class="input ltr" type="date" value=${custom.to} max=${today} onInput=${(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))} /><//>
    </div>`}
    <${Field} label="الصيغة" help="Excel مناسب للتعديل والحساب والفرز. PDF مناسب للطباعة والإرسال كما هو (حتى 3000 صف؛ صفحاته صور فلا يمكن نسخ نصها). CSV ملف نصي بسيط تفتحه برامج كثيرة."><${Segmented} value=${format} onValue=${setFormat} options=${[{ value: 'xlsx', label: 'Excel (xlsx)' }, { value: 'pdf', label: 'PDF' }, { value: 'csv', label: 'CSV' }]} /><//>
    <${Button} variant="primary" icon="download" busy=${busy} onClick=${run}>${busy ? `جارٍ التجهيز… ${num(got, 0)} صف` : 'تنزيل الملف'}<//>
  </div>`;
}

// ================================================================== الاستيراد
const normKey = (s) => toLatin(String(s ?? '')).toLowerCase().replace(/[ً-ٟـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^a-z0-9ء-ي]/g, '');
const FIELDS = [
  { key: 'name', label: 'الاسم', aliases: ['الاسم', 'اسم الطالب', 'اسم', 'الطالب', 'name', 'student name', 'student'] },
  { key: 'student_phone', label: 'رقم الطالب', aliases: ['رقم الطالب', 'هاتف الطالب', 'موبايل الطالب', 'تليفون الطالب', 'student phone', 'student mobile'] },
  { key: 'father_phone', label: 'رقم الأب', aliases: ['رقم الأب', 'هاتف الأب', 'موبايل الأب', 'تليفون الأب', 'رقم ولي الأمر', 'هاتف ولي الأمر', 'ولي الأمر', 'الهاتف', 'رقم الهاتف', 'الموبايل', 'موبايل', 'تليفون', 'phone', 'mobile', 'father phone'] },
  { key: 'mother_phone', label: 'رقم الأم', aliases: ['رقم الأم', 'هاتف الأم', 'موبايل الأم', 'تليفون الأم', 'mother phone'] },
  { key: 'code', label: 'كود الكارت', aliases: ['الكود', 'كود', 'كود الكارت', 'رقم الكارت', 'الكارت', 'code', 'card', 'card code'] },
  { key: 'center', label: 'السنتر', aliases: ['السنتر', 'سنتر', 'المركز', 'center'] },
  { key: 'group', label: 'المجموعة', aliases: ['المجموعة', 'مجموعة', 'group'] },
  { key: 'primary', label: 'ولي الأمر الأساسي', aliases: ['ولي الأمر الأساسي', 'الأساسي', 'primary'] },
];
const FIELD_OPTS = [{ value: '', label: 'تجاهل هذا العمود' }, ...FIELDS.map((f) => ({ value: f.key, label: f.label }))];
const detect = (header) => {
  const used = new Set(); const map = {};
  header.forEach((h, i) => {
    const k = normKey(h);
    if (!k) return;
    const f = FIELDS.find((x) => !used.has(x.key) && x.aliases.some((a) => normKey(a) === k));
    if (f) { map[i] = f.key; used.add(f.key); }
  });
  return map;
};
const cleanPhone = (v) => {
  let s = toLatin(String(v ?? '')).trim().replace(/[\s\-().‎‏]/g, '');
  if (/^\d{10}$/.test(s) && /^1[0125]/.test(s)) s = `0${s}`; // Excel يحذف الصفر البادئ من الأرقام
  return s;
};
const PHONE_OK = /^(\+?\d{8,15})$/;
const EXAMPLE = /^مثال/;

function buildRows(table, colMap, ctx) {
  const { centers, groups, defCenter, defGroup, autoCards } = ctx;
  const seen = new Set();
  const out = [];
  for (let i = 1; i < table.length; i++) {
    const r = table[i] || [];
    if (!r.some((c) => String(c ?? '').trim() !== '')) continue;
    const o = {};
    for (const [ci, f] of Object.entries(colMap)) if (f) o[f] = r[ci];
    const name = normalizeText(o.name);
    if (EXAMPLE.test(name)) continue;
    const row = { line: i + 1, name, student_phone: cleanPhone(o.student_phone), father_phone: cleanPhone(o.father_phone), mother_phone: cleanPhone(o.mother_phone),
      code: toLatin(String(o.code ?? '')).replace(/\D/g, ''), primary: /ام|mother/.test(normKey(o.primary)) ? 'mother' : 'father', problems: [] };
    if (name.length < 2) row.problems.push('الاسم ناقص');
    for (const k of ['student_phone', 'father_phone', 'mother_phone']) if (row[k] && !PHONE_OK.test(row[k])) row.problems.push(`${FIELDS.find((f) => f.key === k).label} غير صالح`);
    if (!row.student_phone && !row.father_phone && !row.mother_phone) row.problems.push('لا يوجد رقم هاتف');
    if (row.code) {
      if (!/^\d{5,6}$/.test(row.code)) row.problems.push('الكود يجب أن يكون 5 أو 6 أرقام');
      else if (seen.has(row.code)) row.problems.push('الكود مكرر في الملف');
      seen.add(row.code);
    } else if (!autoCards) row.problems.push('لا كود، وخيار الربط التلقائي مغلق');
    // السنتر والمجموعة: من الملف إن وُجدا (بالاسم) وإلا من الاختيار الافتراضي
    let center = defCenter ? centers.find((c) => c.id === defCenter) : null;
    const cn = normKey(o.center);
    if (cn) { center = centers.find((c) => normKey(c.name) === cn) || null; if (!center) row.problems.push(`سنتر غير معروف: ${normalizeText(o.center)}`); }
    else if (!center) row.problems.push('لم يُحدَّد السنتر');
    let group = null;
    const gn = normKey(o.group);
    if (gn && center) { group = groups.find((g) => g.center_id === center.id && normKey(g.name) === gn) || null; if (!group) row.problems.push(`مجموعة غير معروفة في هذا السنتر: ${normalizeText(o.group)}`); }
    else if (!gn && defGroup && center) group = groups.find((g) => g.id === defGroup && g.center_id === center.id) || null;
    row.center_id = center ? center.id : null; row.center_name = center ? center.name : '';
    row.group_id = group ? group.id : null; row.group_name = group ? group.name : '';
    out.push(row);
  }
  return out;
}

function ImportTab() {
  const config = useApp((s) => s.config);
  const centers = (config?.centers || []).filter((c) => c.active !== false);
  const groups = (config?.groups || []).filter((g) => g.active !== false && !g.archived_at);
  const [defCenter, setDefCenter] = useState(centers.length === 1 ? centers[0].id : '');
  const [defGroup, setDefGroup] = useState('');
  const [autoCards, setAutoCards] = useState(true);
  const [file, setFile] = useState(null);       // { name, sheets }
  const [sheetNo, setSheetNo] = useState(0);
  const [colMap, setColMap] = useState({});
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null);
  const fileRef = useRef(null);
  const cards = useAsync(() => rpc('list_card_batches', {}), []);
  const freeCards = (cards.data || []).reduce((s, b) => s + (Number(b.new) || 0), 0);

  const table = file ? file.sheets[sheetNo]?.rows || [] : [];
  const header = table[0] || [];
  const rows = useMemo(() => (file ? buildRows(table, colMap, { centers, groups, defCenter, defGroup, autoCards }) : []), [file, sheetNo, colMap, defCenter, defGroup, autoCards]);
  const good = rows.filter((r) => r.problems.length === 0);
  const badRows = rows.filter((r) => r.problems.length > 0);
  const needCodes = good.filter((r) => !r.code).length;
  const hasName = Object.values(colMap).includes('name');

  const pick = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) { toast.error('الملف كبير جدًا (الحد 8 ميجابايت).'); return; }
    try {
      const all = (await readTable(f)).filter((s) => s.rows.length > 0);
      if (!all.length) { toast.error('الملف فارغ.'); return; }
      const sheets = all.filter((s) => s.rows.length > 1);
      if (!sheets.length) { toast.error('الملف فيه رؤوس أعمدة فقط بلا صفوف بيانات. أضف الطلاب تحت الصف الأول.'); return; }
      setFile({ name: f.name, sheets }); setSheetNo(0); setResult(null); setColMap(detect(sheets[0].rows[0] || []));
    } catch (err) { toast.error(err.message || 'تعذّرت قراءة الملف.'); }
  };
  const changeSheet = (i) => { setSheetNo(i); setColMap(detect(file.sheets[i].rows[0] || [])); setResult(null); };
  const template = async () => downloadBlob('students-template.xlsx', await buildXlsx([{ name: 'الطلاب', widths: [26, 16, 16, 16, 12, 18, 26], rtl: true, rows: [
    ['الاسم', 'رقم الطالب', 'رقم الأب', 'رقم الأم', 'الكود', 'السنتر', 'المجموعة'],
    ['مثال — احذف هذا الصف', '01000000000', '01000000001', '', '', '', '']] }]));

  const run = async () => {
    const ok = await confirmDialog({ title: 'استيراد الطلاب', message: `سيُسجَّل ${num(good.length, 0)} طالب${badRows.length ? ` وسيُتجاهل ${num(badRows.length, 0)} صف به مشاكل` : ''}. هل تريد المتابعة؟`, confirmText: 'استيراد' });
    if (!ok) return;
    setBusy(true); setProgress(0); setResult(null);
    const outcome = []; let done = 0;
    try {
      const buckets = new Map();
      for (const r of good) { const k = `${r.center_id}|${r.group_id || ''}`; if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(r); }
      for (const [k, list] of buckets) {
        const [center, group] = k.split('|');
        for (let i = 0; i < list.length; i += 100) {
          const chunk = list.slice(i, i + 100);
          const res = await rpc('import_students', {
            p_rows: chunk.map((r) => ({ name: r.name, student_phone: r.student_phone || null, father_phone: r.father_phone || null, mother_phone: r.mother_phone || null, code: r.code || null, primary: r.primary })),
            p_center_id: center, ...(group ? { p_group_id: group } : {}), p_auto_cards: autoCards,
          });
          for (const x of res.rows) { const src = chunk[x.row - 1]; outcome.push({ line: src.line, name: src.name, ok: x.ok, code: x.code || '', error: x.error || '', warnings: (x.warnings || []).length }); }
          done += chunk.length; setProgress(done);
        }
      }
      outcome.sort((a, b) => a.line - b.line);
      setResult({ ok: outcome.filter((x) => x.ok).length, failed: outcome.filter((x) => !x.ok), warnings: outcome.reduce((s, x) => s + x.warnings, 0), rows: outcome, skipped: badRows });
      cards.reload();
    } catch (e) { showError(e); if (outcome.length) setResult({ ok: outcome.filter((x) => x.ok).length, failed: outcome.filter((x) => !x.ok), warnings: 0, rows: outcome, skipped: badRows, interrupted: true }); } finally { setBusy(false); }
  };
  const downloadResult = () => {
    const all = [...result.rows.map((x) => ({ line: x.line, name: x.name, status: x.ok ? 'تم' : 'فشل', code: x.code, note: x.error })),
      ...result.skipped.map((x) => ({ line: x.line, name: x.name, status: 'تُجوهل', code: '', note: x.problems.join('، ') }))].sort((a, b) => a.line - b.line);
    downloadBlob(`import-result-${todayISO()}.csv`, new Blob([toCSV(all, [{ key: 'line', label: 'رقم الصف' }, { key: 'name', label: 'الاسم' }, { key: 'status', label: 'النتيجة' }, { key: 'code', label: 'الكود' }, { key: 'note', label: 'ملاحظة' }])], { type: 'text/csv;charset=utf-8' }));
  };

  if (centers.length === 0) return html`<${Empty} icon="building" title="أنشئ سنترًا أولًا" hint="يلزم سنتر واحد على الأقل قبل استيراد الطلاب." action=${html`<a class="btn primary" href=${href('/more/settings/centers')}>الإعدادات</a>`} />`;
  return html`<div class="stack">
    <div class="panel stack-sm">
      <div class="strong">1. أين يُسجَّل الطلاب؟</div>
      <div class="grid-2">
        <${Field} label="السنتر"><${Select} value=${defCenter} onValue=${(v) => { setDefCenter(v); setDefGroup(''); }} placeholder=${centers.length > 1 ? 'اختر السنتر' : undefined} options=${centers.map((c) => ({ value: c.id, label: c.name }))} /><//>
        <${Field} label="المجموعة (اختياري)"><${Select} value=${defGroup} onValue=${setDefGroup} placeholder="بدون مجموعة" options=${groups.filter((g) => !defCenter || g.center_id === defCenter).map((g) => ({ value: g.id, label: g.name }))} /><//>
      </div>
      <div class="tiny faint">إن وُجد في الملف عمود «السنتر» أو «المجموعة» فيُستخدم بدل هذا الاختيار لكل صف.</div>
      <${Check} checked=${autoCards} onChange=${setAutoCards} label="الطالب بلا كود في الملف يأخذ أول كارت جديد متاح" />
      <div class="tiny faint">الكروت الجاهزة المحجوزة: <b class="num">${cards.data ? num(freeCards, 0) : '…'}</b>. ضع كود الكارت في عمود «الكود» لتربط طالبًا بكارت مطبوع بعينه.</div>
    </div>

    <div class="panel stack-sm">
      <div class="strong">2. ارفع الملف</div>
      <div class="row wrap">
        <input ref=${fileRef} type="file" class="sr" accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange=${pick} aria-label="اختيار ملف الطلاب" />
        <${Button} variant="primary" icon="upload" onClick=${() => fileRef.current && fileRef.current.click()}>اختيار ملف Excel أو CSV<//>
        <${Button} variant="ghost" icon="file" onClick=${template}>تنزيل نموذج<//>
      </div>
      ${file && html`<div class="small"><${Icon} name="file" size=${16} /> <b>${file.name}</b> · <span class="num">${num(Math.max(0, table.length - 1), 0)}</span> صف
        ${file.sheets.length > 1 && html`<div style="margin-top:8px"><${Select} value=${String(sheetNo)} onValue=${(v) => changeSheet(Number(v))} options=${file.sheets.map((s, i) => ({ value: String(i), label: s.name }))} aria-label="الورقة" /></div>`}</div>`}
    </div>

    ${file && html`
      <div class="panel stack-sm">
        <div class="strong">3. طابِق الأعمدة</div>
        <div class="dt-map">${header.map((h, i) => html`<div class="dt-map-row" key=${i}>
          <span class="dt-map-h ellipsis" title=${String(h)}>${String(h ?? '').trim() || `عمود ${i + 1}`}</span>
          <${Select} value=${colMap[i] || ''} onValue=${(v) => setColMap((m) => { const n = { ...m }; for (const k of Object.keys(n)) if (v && n[k] === v) delete n[k]; if (v) n[i] = v; else delete n[i]; return n; })} options=${FIELD_OPTS} aria-label=${`حقل العمود ${i + 1}`} />
        </div>`)}</div>
        ${!hasName && html`<${Callout} kind="bad">لم أجد عمود الاسم. اختر العمود الذي يحوي أسماء الطلاب من القوائم أعلاه.<//>`}
      </div>

      ${hasName && html`<div class="stack-sm">
        <div class="row wrap"><${Badge} kind="ok">${num(good.length, 0)} جاهز<//>${badRows.length > 0 && html`<${Badge} kind="bad">${num(badRows.length, 0)} به مشكلة<//>`}</div>
        ${autoCards && needCodes > freeCards && html`<${Callout} kind="warn">تحتاج <b class="num">${num(needCodes, 0)}</b> كارتًا جديدًا ولديك <b class="num">${num(freeCards, 0)}</b> فقط. احجز دفعة من «كروت الطلاب» وإلا فشل تسجيل الباقين.<//>`}
        ${badRows.length > 0 && html`<div class="card"><div class="list">${badRows.slice(0, 30).map((r) => html`<${Item} key=${r.line} title=${r.name || '(بلا اسم)'} sub=${`الصف ${r.line}: ${r.problems.join('، ')}`} end=${html`<${Badge} kind="bad">يُتجاهل<//>`} />`)}
          ${badRows.length > 30 && html`<div class="item"><div class="item-main small muted">وغيرها ${num(badRows.length - 30, 0)} صف…</div></div>`}</div></div>`}
        ${good.length > 0 && html`<div class="tbl-wrap"><table class="tbl dt-prev"><thead><tr><th>الصف</th><th>الاسم</th><th>الهاتف</th><th>الكود</th><th>السنتر / المجموعة</th></tr></thead><tbody>
          ${good.slice(0, 8).map((r) => html`<tr key=${r.line}><td class="num">${r.line}</td><td>${r.name}</td><td class="num ltr">${r.father_phone || r.student_phone || r.mother_phone}</td><td class="num">${r.code || html`<span class="faint">تلقائي</span>`}</td><td class="small">${r.center_name}${r.group_name ? ` / ${r.group_name}` : ''}</td></tr>`)}
        </tbody></table></div>`}
        ${good.length > 8 && html`<div class="tiny faint">تظهر أول 8 صفوف فقط؛ بقية الصفوف الجاهزة ستُستورد أيضًا.</div>`}
        <${Button} variant="primary" icon="user-plus" busy=${busy} disabled=${good.length === 0} onClick=${run}>${busy ? `جارٍ الاستيراد… ${num(progress, 0)} من ${num(good.length, 0)}` : `استيراد ${num(good.length, 0)} طالب`}<//>
      </div>`}
    `}

    ${result && html`<div class="stack-sm" role="status">
      <${Callout} kind=${result.failed.length === 0 && !result.interrupted ? 'ok' : 'warn'}>تم تسجيل <b class="num">${num(result.ok, 0)}</b> طالب${result.failed.length ? ` وفشل ${num(result.failed.length, 0)}` : ''}${result.skipped.length ? ` وتُجوهل ${num(result.skipped.length, 0)} صف` : ''}.${result.warnings > 0 ? ` (${num(result.warnings, 0)} تنبيه تشابه أسماء أو أرقام)` : ''}${result.interrupted ? ' توقّف الاستيراد قبل اكتمال كل الصفوف.' : ''}<//>
      ${result.failed.length > 0 && html`<div class="card"><div class="list">${result.failed.slice(0, 40).map((x) => html`<${Item} key=${x.line} title=${x.name} sub=${`الصف ${x.line}: ${x.error}`} end=${html`<${Badge} kind="bad">فشل<//>`} />`)}</div></div>`}
      <div class="row wrap"><${Button} variant="ghost" icon="download" onClick=${downloadResult}>تنزيل نتيجة الاستيراد (CSV)<//><a class="btn primary" href=${href('/students')}>عرض الطلاب</a></div>
    </div>`}
  </div>`;
}

// ================================================================== المحذوفات
const ENT = { students: 'طالب', groups: 'مجموعة', centers: 'سنتر', assessments: 'امتحان أو واجب', expenses: 'مصروف' };
function TrashTab() {
  const r = useAsync(() => rpc('list_trash', {}), []);
  const [busyId, setBusyId] = useState('');
  const restore = async (it) => {
    if (!(await confirmDialog({ title: 'استعادة', message: `استعادة «${it.label}»؟`, confirmText: 'استعادة' }))) return;
    setBusyId(it.id);
    try {
      await rpc('restore_item', { p_entity: it.entity, p_id: it.id });
      toast.ok('تمت الاستعادة');
      if (it.entity === 'groups' || it.entity === 'centers') await refreshConfig().catch(() => {});
      await r.reload();
    } catch (e) { showError(e); } finally { setBusyId(''); }
  };
  if (r.error) return html`<${ErrorBox} error=${r.error} onRetry=${r.reload} />`;
  if (r.loading && !r.data) return html`<${SkeletonList} rows=${4} />`;
  const list = r.data || [];
  if (list.length === 0) return html`<${Empty} icon="trash" title="سلة المحذوفات فارغة" hint="ما تحذفه من طلاب ومجموعات وسناتر وامتحانات ومصروفات يظهر هنا لتستعيده." />`;
  return html`<div class="stack-sm"><div class="small muted">الحذف في المنصة ناعم: لا شيء يُمحى نهائيًا، ويمكنك استعادة أي عنصر من هنا.</div>
    <div class="card"><div class="list">${list.map((it) => html`<${Item} key=${`${it.entity}${it.id}`} title=${it.label} sub=${`${ENT[it.entity] || it.entity} · حُذف ${ago(it.deleted_at)}`}
      end=${html`<${Button} variant="ghost" size="sm" icon="undo" busy=${busyId === it.id} onClick=${() => restore(it)}>استعادة<//>`} />`)}</div></div></div>`;
}

// ================================================================== السجل
const ENTITY_AR = { students: 'طالب', scores: 'درجة', payments: 'دفعة', charges: 'مستحق', enrollments: 'تسجيل في مجموعة', groups: 'مجموعة', centers: 'سنتر', assessments: 'امتحان أو واجب', staff: 'موظف', cards: 'كارت', day_closings: 'إقفال يوم', orgs: 'إعدادات المساحة' };
const ACTION = { insert: { label: 'إضافة', kind: 'ok' }, update: { label: 'تعديل', kind: 'brand' }, delete: { label: 'حذف', kind: 'bad' } };
const FIELD_AR = { name: 'الاسم', status: 'الحالة', amount: 'المبلغ', score: 'الدرجة', absent: 'غائب', student_phone: 'هاتف الطالب', father_phone: 'هاتف الأب', mother_phone: 'هاتف الأم', notes: 'ملاحظات', title: 'العنوان',
  total: 'الدرجة العظمى', session_price: 'سعر الحصة', monthly_price: 'السعر الشهري', package_price: 'سعر الباقة', share_pct: 'نسبة السنتر', rent_monthly: 'الإيجار الشهري', role: 'الدور', can_collect: 'صلاحية التحصيل',
  deleted_at: 'الحذف', voided_at: 'الإلغاء', primary_guardian: 'ولي الأمر الأساسي', active: 'مفعّل', address: 'العنوان', currency: 'العملة', code: 'الكود', held_on: 'التاريخ', method: 'الطريقة', note: 'ملاحظة', cash_expected: 'النقد المتوقع' };
const SKIP = new Set(['updated_at', 'entered_at', 'entered_by', 'created_at', 'org_id', 'id', 'center_id', 'student_id', 'assessment_id', 'group_id', 'staff_id', 'user_id', 'collected_by']);
const showVal = (k, v) => (v === null || v === undefined ? '—' : typeof v === 'boolean' ? yn(v) : (k === 'deleted_at' || k === 'voided_at') ? 'تم' : typeof v === 'object' ? JSON.stringify(v).slice(0, 60) : String(v).slice(0, 60));
function changes(b, a) {
  if (!b || !a) return [];
  return Object.keys(a).filter((k) => !SKIP.has(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k])).slice(0, 6).map((k) => `${FIELD_AR[k] || k}: ${showVal(k, b[k])} ← ${showVal(k, a[k])}`);
}
function AuditTab() {
  const [entity, setEntity] = useState('');
  const r = useAsync(() => rpc('audit_recent', { ...(entity ? { p_entity: entity } : {}), p_limit: 150 }), [entity]);
  const opts = [{ value: '', label: 'الكل' }, ...Object.entries(ENTITY_AR).map(([value, l]) => ({ value, label: l }))];
  return html`<div class="stack">
    <${Chips} scroll value=${entity} onValue=${setEntity} options=${opts} />
    ${r.error && html`<${ErrorBox} error=${r.error} onRetry=${r.reload} />`}
    ${r.loading && !r.data && html`<${SkeletonList} rows=${6} />`}
    ${r.data && r.data.length === 0 && html`<${Empty} icon="history" title="لا عمليات مسجّلة" />`}
    ${r.data && r.data.length > 0 && html`<div class="card"><div class="list">${r.data.map((x) => {
      const ch = x.action === 'update' ? changes(x.before, x.after) : [];
      const what = x.label || (x.after && (x.after.name || x.after.title)) || (x.before && (x.before.name || x.before.title)) || '';
      return html`<div class="dt-log" key=${x.id}>
        <${Badge} kind=${(ACTION[x.action] || {}).kind || ''}>${(ACTION[x.action] || {}).label || x.action}<//>
        <div class="dt-log-main"><div><b>${ENTITY_AR[x.entity] || x.entity}</b>${what && html` — ${what}`}</div>
          ${ch.length > 0 && html`<ul class="dt-log-ch">${ch.map((c, i) => html`<li key=${i}>${c}</li>`)}</ul>`}
          <div class="tiny faint">${x.staff_name || 'النظام'} · ${tsText(x.at)}</div></div>
      </div>`;
    })}</div></div>`}
  </div>`;
}

// ================================================================== الشاشة
const TABS = [{ value: 'export', label: 'تصدير' }, { value: 'import', label: 'استيراد' }, { value: 'trash', label: 'المحذوفات' }, { value: 'log', label: 'السجل' }];
export default function DataTools({ query }) {
  if (!isOwner()) return html`<div class="page"><${Empty} icon="lock" title="هذه الشاشة للمعلم فقط" hint="التصدير والاستيراد والمحذوفات وسجل العمليات متاحة لصاحب المساحة." /></div>`;
  const tab = TABS.some((t) => t.value === query?.tab) ? query.tab : 'export';
  return html`<div class="page wide stack">
    <${PageHead} title="تصدير واستيراد" back backTo="/more" />
    <${Tabs} value=${tab} onValue=${(t) => navigate('/more/data', { replace: true, query: { tab: t } })} tabs=${TABS} />
    ${tab === 'export' ? html`<${ExportTab} />` : tab === 'import' ? html`<${ImportTab} />` : tab === 'trash' ? html`<${TrashTab} />` : html`<${AuditTab} />`}
  </div>`;
}
