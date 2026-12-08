// أوراق للطباعة: كشف حضور (مع اختيار عدد الصفوف والأعمدة، وتواريخ الحصص فوق الأعمدة، أو علامات الحضور الفعلي)،
// كشف درجات (خانات فارغة)، كشف تحصيل (الرصيد الحالي + خانة المبلغ والتوقيع). يُطبع من المتصفح على A4 أو يُنزَّل PDF.
import { html, useState, useMemo } from '../lib/kit.js';
import { PageHead, Segmented, Chips, Select, Field, Input, Check, Button, Empty, ErrorBox, SkeletonList, Callout, Help, toast, showError, useAsync } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp } from '../lib/store.js';
import { money, num, dateNum, dateShort, todayISO, addDays, AR_MONTHS, parseISO, toLatin } from '../lib/fmt.js';
import { exportTablePdf } from '../lib/pdf.js';

const TYPES = [{ value: 'attendance', label: 'كشف حضور' }, { value: 'grades', label: 'كشف درجات' }, { value: 'collect', label: 'كشف تحصيل' }];
const PRESETS = { attendance: [8, 12, 16, 20], grades: [4, 6, 8, 10] };
const MARK = { present: { t: '✓', cls: 'ok', pdf: '#0a7a3d' }, absent: { t: '✗', cls: 'bad', pdf: '#c0262d' }, late: { t: 'ت', cls: 'warn', pdf: '#b45309' }, excused: { t: 'ع', cls: 'ex', pdf: '#4338ca' } };
const clampInt = (v, a, b, d) => { const n = parseInt(toLatin(String(v ?? '')), 10); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };

async function loadStudents(groupId, owesOnly) {
  const out = [];
  for (let off = 0; off < 1000; off += 200) {
    const r = await rpc('list_students', { p_group_id: groupId, p_status: 'active', p_order: 'name', p_limit: 200, p_offset: off, ...(owesOnly ? { p_owes: true } : {}) });
    const rows = Array.isArray(r) ? r : (r && r.rows) || [];
    out.push(...rows);
    if (rows.length < 200) break;
  }
  return out;
}

// تواريخ الحصص القادمة لمجموعة بحسب جدولها الأسبوعي والإجازات وتغييرات المواعيد
function upcomingDates(group, exceptions, from, n) {
  const days = new Set((group.schedule || []).map((x) => Number(x.weekday)));
  const skip = new Set(); const add = new Set();
  for (const e of exceptions || []) {
    if (e.group_id && e.group_id !== group.id) continue;
    if (!e.group_id && e.center_id && e.center_id !== group.center_id) continue;
    const d = String(e.date).slice(0, 10);
    if (e.kind === 'cancel' || e.kind === 'holiday') skip.add(d);
    else if (e.kind === 'move') { skip.add(d); if (e.new_date) add.add(String(e.new_date).slice(0, 10)); }
    else if (e.kind === 'extra' || e.kind === 'makeup') add.add(d);
  }
  const out = [];
  if (days.size === 0 && add.size === 0) return out;
  for (let i = 0; i < 500 && out.length < n; i++) {
    const d = addDays(from, i);
    if ((days.has(parseISO(d).getDay()) && !skip.has(d)) || add.has(d)) out.push(d);
  }
  return out;
}

export default function PrintSheets() {
  const config = useApp((s) => s.config);
  const centerId = useApp((s) => s.centerId);
  const org = useApp((s) => s.me?.org) || {};
  const groups = useMemo(() => (config?.groups || []).filter((g) => g.active !== false && !g.archived_at && (!centerId || g.center_id === centerId)), [config, centerId]);
  const today = todayISO();
  const [type, setType] = useState('attendance');
  const [gid, setGid] = useState('');
  const [cols, setCols] = useState({ attendance: '12', grades: '6' });
  const [orient, setOrient] = useState('portrait');
  const [title, setTitle] = useState('');
  const [owesOnly, setOwesOnly] = useState(false);
  const [rowsMode, setRowsMode] = useState('all');
  const [rowsN, setRowsN] = useState('30');
  const [showDates, setShowDates] = useState(false);
  const [from, setFrom] = useState(today);
  const [marks, setMarks] = useState(false);
  const [mFrom, setMFrom] = useState(addDays(today, -90));
  const [pdfBusy, setPdfBusy] = useState(false);
  const group = groups.find((g) => g.id === gid) || groups[0];
  const d0 = parseISO(today);
  const monthTitle = `${AR_MONTHS[d0.getMonth()]} ${d0.getFullYear()}`;
  const isAtt = type === 'attendance';
  const useMarks = isAtt && marks;

  const r = useAsync(() => (group ? loadStudents(group.id, type === 'collect' && owesOnly) : Promise.resolve([])), [group?.id, type === 'collect' && owesOnly]);
  const nCols = type === 'collect' ? 0 : clampInt(cols[type], 1, 30, type === 'attendance' ? 12 : 6);
  const mk = useAsync(() => (useMarks && group ? rpc('print_attendance_marks', { p_group_id: group.id, p_from: mFrom, p_limit: nCols }) : Promise.resolve(null)), [useMarks, group?.id, mFrom, nCols]);

  // الصفوف: كل الطلاب، أو عدد محدد (الزيادة صفوف فارغة لتكتب بخط اليد، والنقص يقصّ القائمة)
  const students = r.data || [];
  const wantRows = rowsMode === 'count' ? clampInt(rowsN, 1, 300, 30) : 0;
  const list = useMemo(() => {
    if (!wantRows) return students;
    const cut = students.slice(0, wantRows);
    return cut.concat(Array.from({ length: Math.max(0, wantRows - cut.length) }, (_, i) => ({ id: `blank-${i}`, name: '', code: '', blank: true })));
  }, [students, wantRows]);
  const hidden = wantRows && students.length > wantRows ? students.length - wantRows : 0;

  // أعمدة الحضور: علامات فعلية، أو تواريخ قادمة من الجدول، أو خانات فارغة
  const sessions = useMarks ? ((mk.data && mk.data.sessions) || []) : [];
  const markMap = useMemo(() => {
    const m = new Map();
    for (const x of (mk.data && mk.data.marks) || []) m.set(`${x.student_id}:${x.session_id}`, x.status);
    return m;
  }, [mk.data]);
  const dates = useMemo(() => {
    if (!isAtt) return [];
    if (useMarks) return sessions.map((s) => s.date);
    if (!showDates || !group) return Array.from({ length: nCols }, () => '');
    const d = upcomingDates(group, config?.exceptions, from, nCols);
    return d.concat(Array.from({ length: Math.max(0, nCols - d.length) }, () => ''));
  }, [isAtt, useMarks, sessions, showDates, group, config, from, nCols]);
  const nX = isAtt ? dates.length : nCols;
  const hasDates = isAtt && dates.some(Boolean);
  const rotate = hasDates && (nX >= 14 || (orient === 'portrait' && nX > 10));
  const noDatesInSchedule = isAtt && !useMarks && showDates && group && dates.every((d) => !d);
  const markOf = (s, j) => (useMarks && !s.blank && sessions[j] ? markMap.get(`${s.id}:${sessions[j].id}`) : null);

  const heading = title.trim() || (isAtt ? (useMarks ? 'كشف حضور فعلي' : `كشف حضور — ${monthTitle}`) : type === 'grades' ? 'كشف درجات' : `كشف تحصيل — ${dateNum(today)}`);
  const owed = students.reduce((s, x) => s + Math.max(0, Number(x.balance) || 0), 0);
  const waiting = r.loading || (useMarks && mk.loading);

  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      const landscape = orient === 'landscape';
      const tableW = (landscape ? 297 : 210) - 20;
      const base = [{ title: '#', fixedMm: 8, align: 'center' }, { title: 'الطالب', minMm: 36, maxMm: 90 }, { title: 'الكود', fixedMm: 16, ltr: true }];
      let columns; let rows; let cellStyle; let extra = {};
      if (type === 'collect') {
        columns = [...base, { title: 'المتأخر', fixedMm: 22, align: 'center' }, { title: 'المبلغ المحصَّل', fixedMm: 32 }, { title: 'التوقيع', fixedMm: 32 }];
        rows = list.map((s, i) => [String(i + 1), s.name, s.code, Number(s.balance) > 0 ? num(s.balance, 2) : '—', '', '']);
      } else {
        const xw = Math.max(5, Math.min(14, (tableW - 8 - 16 - 50) / Math.max(1, nX)));
        const vertical = rotate;
        columns = [...base, ...Array.from({ length: nX }, (_, j) => ({ title: hasDates ? (dates[j] ? dateShort(dates[j]) : '') : (isAtt ? '/' : ''), fixedMm: xw, align: 'center', vertical }))];
        rows = list.map((s, i) => [s.blank ? '' : String(i + 1), s.name, s.code, ...Array.from({ length: nX }, (_, j) => { const m = markOf(s, j); return m && MARK[m] ? MARK[m].t : ''; })]);
        cellStyle = (ri, ci, t) => { const m = Object.values(MARK).find((x) => x.t === t); return ci >= 3 && m ? { color: m.pdf, bold: true, size: 4.2 } : {}; };
        extra = { headMm: vertical ? 14 : 8, headFontMm: vertical ? 2.8 : 3 };
      }
      const sub = [org.name, `${group.name}${group.center_name ? ` — ${group.center_name}` : ''}`].filter(Boolean);
      if (useMarks) sub.push('✓ حاضر   ت متأخر   ✗ غائب   ع بعذر');
      await exportTablePdf(`${type}-${today}.pdf`, { title: heading, subtitle: sub, footer: `عدد الطلاب: ${num(students.length, 0)}`, landscape, grid: true, rowMm: 7.6, columns, rows, cellStyle, ...extra });
      toast.ok('تم تجهيز ملف PDF');
    } catch (e) { showError(e); } finally { setPdfBusy(false); }
  };

  if (groups.length === 0) return html`<div class="page stack"><${PageHead} title="أوراق للطباعة" back backTo="/more" /><${Empty} icon="print" title="لا توجد مجموعات" hint="أنشئ مجموعة وسجّل طلابها لتطبع كشوفها." /></div>`;

  return html`<div class="page wide stack">
    <style>${`@page { size: A4 ${orient}; margin: 10mm; }`}</style>
    <div class="no-print stack">
      <${PageHead} title="أوراق للطباعة" sub="كشوف جاهزة لتتابع بها الحصة على الورق" back backTo="/more" />
      <${Segmented} value=${type} onValue=${setType} options=${TYPES} />
      <div class="ps-opts">
        <${Field} label="المجموعة"><${Select} value=${group.id} onValue=${setGid} options=${groups.map((g) => ({ value: g.id, label: g.name }))} /><//>
        <${Field} label="اتجاه الورقة"><${Segmented} value=${orient} onValue=${setOrient} options=${[{ value: 'portrait', label: 'طولي' }, { value: 'landscape', label: 'عرضي' }]} /><//>
        ${type !== 'collect' && html`<${Field} label=${isAtt ? 'عدد الأعمدة (الحصص)' : 'عدد خانات الدرجات'} help=${isAtt ? 'كم حصة تريد في الورقة الواحدة. اختر رقمًا جاهزًا أو اكتب أي عدد من 1 إلى 30.' : 'كم خانة درجة تريد بجانب كل طالب. اختر رقمًا جاهزًا أو اكتب أي عدد من 1 إلى 30.'}>
          <${Input} digits value=${cols[type]} onValue=${(v) => setCols({ ...cols, [type]: v })} />
          <${Chips} scroll value=${String(nCols)} onValue=${(v) => setCols({ ...cols, [type]: v })} options=${PRESETS[type].map((c) => ({ value: String(c), label: String(c) }))} /><//>`}
        <${Field} label="عدد الصفوف" help="«كل الطلاب»: صف لكل طالب في المجموعة. «عدد محدد»: تطبع هذا العدد بالضبط؛ إن كان أكبر من عدد الطلاب أُضيفت صفوف فارغة تكتب فيها بخط اليد، وإن كان أصغر طُبع أول الأسماء فقط.">
          <${Segmented} value=${rowsMode} onValue=${setRowsMode} options=${[{ value: 'all', label: 'كل الطلاب' }, { value: 'count', label: 'عدد محدد' }]} />
          ${rowsMode === 'count' && html`<${Input} digits value=${rowsN} onValue=${setRowsN} placeholder="30" />`}<//>
        <${Field} label="العنوان (اختياري)"><${Input} value=${title} onValue=${setTitle} placeholder=${heading} maxlength="80" /><//>
        ${type === 'collect' && html`<${Check} checked=${owesOnly} onChange=${setOwesOnly} label="المتأخرون فقط" />`}
      </div>

      ${isAtt && html`<div class="card pad stack-sm ps-att">
        <${Check} checked=${marks} onChange=${(v) => { setMarks(v); if (v) setShowDates(false); }} label=${html`<span>طباعة بعلامات الحضور الفعلي <b class="ps-sym">✓ ✗</b><${Help} text="تُملأ الخانات من سجل الحضور الحقيقي لآخر الحصص: ✓ حاضر، ت متأخر، ✗ غائب، ع بعذر، والخانة الفارغة تعني لا يوجد تسجيل. تظهر تواريخ الحصص فوق الأعمدة تلقائيًا." /></span>`} />
        ${marks ? html`<div class="ps-opts"><${Field} label="من تاريخ (اختياري)"><input class="input ltr" type="date" value=${mFrom} max=${today} onInput=${(e) => e.target.value && setMFrom(e.target.value)} /><//></div>`
          : html`<${Check} checked=${showDates} onChange=${setShowDates} label=${html`<span>إظهار تواريخ الحصص فوق الأعمدة<${Help} text="تُكتب التواريخ بخط صغير فوق كل عمود حضور، محسوبة من الجدول الأسبوعي للمجموعة بعد استبعاد الإجازات وتغييرات المواعيد، بدءًا من التاريخ الذي تختاره." /></span>`} />
            ${showDates && html`<div class="ps-opts"><${Field} label="ابدأ من تاريخ"><input class="input ltr" type="date" value=${from} onInput=${(e) => e.target.value && setFrom(e.target.value)} /><//></div>`}`}
        ${noDatesInSchedule && html`<${Callout} kind="warn">لا توجد مواعيد أسبوعية لهذه المجموعة، فتُركت خانات التواريخ فارغة. أضف المواعيد من «المزيد ← الإعدادات ← المجموعات والمواعيد».<//>`}
        ${useMarks && !mk.loading && !mk.error && sessions.length === 0 && html`<${Callout} kind="warn">لا توجد حصص مسجّلة لهذه المجموعة منذ هذا التاريخ.<//>`}
      </div>`}

      <div class="row between wrap">
        <span class="small muted"><span class="num">${num(students.length, 0)}</span> طالب${hidden ? ` (يُطبع أول ${num(wantRows, 0)})` : ''}${type === 'collect' && owed > 0 ? ` · المتأخرات ${money(owed)}` : ''}</span>
        <span class="row" style="gap:8px">
          <${Button} variant="ghost" icon="download" busy=${pdfBusy} disabled=${waiting || list.length === 0 || (useMarks && sessions.length === 0)} onClick=${downloadPdf}>تنزيل PDF<//>
          <${Button} variant="primary" icon="print" disabled=${waiting || list.length === 0 || (useMarks && sessions.length === 0)} onClick=${() => window.print()}>${useMarks ? 'طباعة بعلامات الحالة' : 'طباعة'}<//>
        </span>
      </div>
      ${r.error && html`<${ErrorBox} error=${r.error} onRetry=${r.reload} />`}
      ${mk.error && html`<${ErrorBox} error=${mk.error} onRetry=${mk.reload} />`}
      ${waiting && html`<${SkeletonList} rows=${4} />`}
      ${!r.loading && !r.error && students.length === 0 && html`<${Empty} icon="students" title="لا طلاب في هذا الكشف" hint=${owesOnly ? 'لا يوجد متأخرون في هذه المجموعة.' : 'سجّل طلابًا في المجموعة أولًا.'} />`}
    </div>

    ${!waiting && list.length > 0 && !(useMarks && sessions.length === 0) && html`<div class=${`ps-paper ${orient}`}>
      <header class="ps-head">
        ${org.logo_url && html`<img class="ps-logo" src=${org.logo_url} alt="" />`}
        <div class="ps-org"><b>${org.name || ''}</b>${org.subject && html`<span>${org.subject}</span>`}</div>
        <div class="ps-meta"><b>${heading}</b><span>${group.name}${group.center_name ? ` — ${group.center_name}` : ''}</span></div>
      </header>
      <table class="ps-tbl">
        <thead><tr>
          <th class="c-i">#</th><th class="c-n">الطالب</th><th class="c-k">الكود</th>
          ${type === 'collect' && html`<th class="c-b">المتأخر</th><th class="c-a">المبلغ المحصَّل</th><th class="c-s">التوقيع</th>`}
          ${isAtt && dates.map((d, i) => html`<th key=${i} class=${`c-x ${hasDates ? 'has-date' : ''}`}>${d ? html`<span class=${`ps-date ${rotate ? 'rot' : ''}`}>${dateShort(d)}</span>` : html`<span class="ps-slash">/</span>`}</th>`)}
          ${type === 'grades' && Array.from({ length: nX }, (_, i) => html`<th key=${i} class="c-x"></th>`)}
        </tr></thead>
        <tbody>${list.map((s, i) => html`<tr key=${s.id}>
          <td class="c-i num">${s.blank ? '' : i + 1}</td><td class="c-n">${s.name}</td><td class="c-k num">${s.code}</td>
          ${type === 'collect' && html`<td class="c-b num">${Number(s.balance) > 0 ? num(s.balance, 2) : '—'}</td><td class="c-a"></td><td class="c-s"></td>`}
          ${type !== 'collect' && Array.from({ length: nX }, (_, j) => { const m = markOf(s, j); return html`<td key=${j} class=${`c-x ${m && MARK[m] ? `mk ${MARK[m].cls}` : ''}`}>${m && MARK[m] ? MARK[m].t : ''}</td>`; })}
        </tr>`)}</tbody>
      </table>
      ${useMarks && html`<div class="ps-legend"><span class="mk ok">✓</span> حاضر <span class="mk warn">ت</span> متأخر <span class="mk bad">✗</span> غائب <span class="mk ex">ع</span> بعذر <span class="faint">— الخانة الفارغة: لا تسجيل</span></div>`}
      <footer class="ps-foot"><span>عدد الطلاب: <b class="num">${num(students.length, 0)}</b></span><span>طُبع في ${dateNum(today)}</span></footer>
    </div>`}
  </div>`;
}
