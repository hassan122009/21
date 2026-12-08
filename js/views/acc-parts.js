// أجزاء مشتركة لشاشات الحسابات: تنقّل الأيام، نطاقات التواريخ، اختيار طالب، «مستحق إضافي» و«خصم/تسوية»، وصافي الربح.
import { html, useState, useRef } from '../lib/kit.js';
import { Button, Field, Input, Select, Segmented, Chips, Item, Avatar, Badge, Empty, Icon, SearchBox, openSheet, confirmDialog, toast, showError, useAsync, useDebounced } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { app } from '../lib/store.js';
import { balanceInfo } from '../lib/labels.js';
import { addDays, parseISO, dateLong, relDay, money, num, toLatin, AR_MONTHS } from '../lib/fmt.js';

// ---------------------------------------------------------------- التنقل بين الأيام
export function DayNav({ date, base, onDate, label = 'اليوم' }) {
  const step = (n) => { const d = addDays(date, n); if (d <= base) onDate(d); };
  const pick = useRef(null);
  // زر التقويم: يفتح منتقي التاريخ الأصلي في المتصفح لاختيار أي يوم مباشرة (دون الضغط على «السابق» مرات كثيرة)
  const openPicker = () => { const el = pick.current; if (!el) return; try { if (el.showPicker) el.showPicker(); else el.click(); } catch { try { el.click(); } catch { /* تجاهل */ } } };
  return html`<div class="tdy-nav">
    <${Button} variant="ghost" iconOnly icon="chev-start" aria-label=${`${label} السابق`} onClick=${() => step(-1)} />
    <div class="tdy-date"><div class="h3">${dateLong(date)}</div><div class="small muted">${relDay(date, base)}</div></div>
    <${Button} variant="ghost" iconOnly icon="calendar" aria-label="اختيار يوم من التقويم" onClick=${openPicker} />
    <input ref=${pick} class="sr-date" type="date" value=${date} max=${base} tabindex="-1" aria-hidden="true"
      onInput=${(e) => { const v = e.target.value; if (v && v <= base) onDate(v); }} />
    <${Button} variant="ghost" iconOnly icon="chev" aria-label=${`${label} التالي`} disabled=${date >= base} onClick=${() => step(1)} />
  </div>`;
}

// ---------------------------------------------------------------- نطاقات التواريخ (الأسبوع يبدأ السبت)
// today/yesterday/week/month/custom قديمة ويعتمد عليها غير شاشة. الجديدة: آخر 7/30 يومًا، آخر عدد أيام تكتبه، يوم معيّن، شهر معيّن.
export const RANGES = [
  { value: 'today', label: 'اليوم' }, { value: 'yesterday', label: 'أمس' },
  { value: 'last7', label: 'آخر 7 أيام' }, { value: 'last30', label: 'آخر 30 يومًا' },
  { value: 'week', label: 'هذا الأسبوع' }, { value: 'month', label: 'هذا الشهر' },
  { value: 'lastn', label: 'آخر عدد من الأيام' }, { value: 'day', label: 'يوم معيّن' },
  { value: 'pickmonth', label: 'شهر معيّن' }, { value: 'custom', label: 'من تاريخ إلى تاريخ' },
];
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const YM_RE = /^\d{4}-\d{2}$/;
const lastDayOf = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; };
// custom: { from, to, days, day, month } — أي حقل ناقص يُستبدل بقيمة افتراضية معقولة
export function rangeFor(kind, today, custom) {
  const c = custom || {};
  if (kind === 'yesterday') { const y = addDays(today, -1); return { from: y, to: y }; }
  if (kind === 'week') { const since = (parseISO(today).getDay() + 1) % 7; return { from: addDays(today, -since), to: today }; }
  if (kind === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (kind === 'last7') return { from: addDays(today, -6), to: today };
  if (kind === 'last30') return { from: addDays(today, -29), to: today };
  if (kind === 'lastn') {
    const n = Math.max(1, Math.min(366, parseInt(toLatin(String(c.days ?? '')), 10) || 14));
    return { from: addDays(today, -(n - 1)), to: today };
  }
  if (kind === 'day') { const d = ISO_RE.test(c.day || '') && c.day <= today ? c.day : today; return { from: d, to: d }; }
  if (kind === 'pickmonth') {
    let ym = YM_RE.test(c.month || '') ? c.month : today.slice(0, 7);
    if (`${ym}-01` > today) ym = today.slice(0, 7);
    const last = lastDayOf(ym);
    return { from: `${ym}-01`, to: last > today ? today : last };
  }
  if (kind === 'custom' && c.from && c.to) return c.from <= c.to ? { from: c.from, to: c.to } : { from: c.to, to: c.from };
  return { from: today, to: today };
}
export const initialPeriod = (today) => ({ from: addDays(today, -29), to: today, days: '14', day: today, month: today.slice(0, 7) });

// اختيار الفترة: شرائح جاهزة + الحقل المناسب لكل اختيار (عدد أيام / يوم / شهر وسنة / من وإلى)
export function PeriodPicker({ kind, onKind, custom, onCustom, today, kinds }) {
  const opts = kinds ? RANGES.filter((r) => kinds.includes(r.value)) : RANGES;
  const set = (patch) => onCustom({ ...custom, ...patch });
  const ym = YM_RE.test(custom.month || '') ? custom.month : today.slice(0, 7);
  const [y, m] = ym.split('-');
  const thisY = Number(today.slice(0, 4));
  const years = Array.from({ length: 6 }, (_, i) => String(thisY - i));
  const date = (label, key, max) => html`<${Field} label=${label}><input class="input ltr" type="date" value=${custom[key] || today} max=${max} onInput=${(e) => e.target.value && set({ [key]: e.target.value })} /><//>`;
  return html`<div class="stack-sm period-picker">
    <${Chips} value=${kind} onValue=${onKind} options=${opts} scroll />
    ${kind === 'lastn' && html`<div class="grid-2"><${Field} label="عدد الأيام الأخيرة" help="اكتب عدد الأيام التي تريد النظر إليها حتى اليوم. مثال: 14 تعني آخر 14 يومًا."><${Input} digits value=${custom.days ?? '14'} onValue=${(v) => set({ days: v })} /><//><div></div></div>`}
    ${kind === 'day' && html`<div class="grid-2">${date('اليوم', 'day', today)}<div></div></div>`}
    ${kind === 'pickmonth' && html`<div class="grid-2">
      <${Field} label="الشهر"><${Select} value=${m} onValue=${(v) => set({ month: `${y}-${v}` })} options=${AR_MONTHS.map((n, i) => ({ value: String(i + 1).padStart(2, '0'), label: n }))} /><//>
      <${Field} label="السنة"><${Select} value=${y} onValue=${(v) => set({ month: `${v}-${m}` })} options=${years} /><//>
    </div>`}
    ${kind === 'custom' && html`<div class="grid-2">${date('من', 'from', today)}${date('إلى', 'to', today)}</div>`}
  </div>`;
}

// ---------------------------------------------------------------- صافي الربح التقديري من analytics_finance
//   الصافي = المحصَّل − حصة السناتر − الإيجار × عدد الأشهر − مصروفات السناتر − المصروفات العامة
export function netProfit(fin) {
  if (!fin) return null;
  const months = Number(fin.months) || 1;
  let collected = 0; let share = 0; let rent = 0; let expenses = 0;
  for (const c of fin.centers || []) {
    const col = Number(c.collected) || 0;
    collected += col;
    share += (col * (Number(c.share_pct) || 0)) / 100;
    rent += (Number(c.rent_monthly) || 0) * months;
    expenses += Number(c.expenses) || 0;
  }
  const general = Number(fin.general_expenses) || 0;
  const net = collected - share - rent - expenses - general;
  return { collected, share, rent, expenses: expenses + general, net, months };
}

// ---------------------------------------------------------------- اختيار طالب (نافذة بحث) → يعيد الطالب
function StudentPicker({ close, onlyOwing }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 220);
  const term = dq.trim();
  const { data, loading, error } = useAsync(() => (term ? rpc('search_students', { p_q: term, p_limit: 20 }) : Promise.resolve([])), [term]);
  let list = Array.isArray(data) ? data : (data && data.rows) || [];
  if (onlyOwing) list = list.filter((s) => Number(s.balance) > 0);
  return html`<div class="sheet-body stack">
    <${SearchBox} value=${q} onValue=${setQ} placeholder="اسم الطالب أو كوده أو هاتفه" autofocus aria-label="بحث عن طالب" />
    ${!term ? html`<div class="small muted" style="padding:4px 2px">اكتب حرفين من الاسم أو الكود لتظهر النتائج.</div>`
      : loading ? html`<div class="small muted" style="padding:8px 2px">جارٍ البحث…</div>`
      : error ? html`<div class="small t-bad">${error.message}</div>`
      : list.length === 0 ? html`<${Empty} icon="search" title="لا يوجد طالب بهذا البحث" hint="تأكد من الاسم أو الكود." />`
      : html`<div class="card"><div class="list">${list.map((s) => {
          const b = balanceInfo(s.balance);
          return html`<${Item} key=${s.id} lead=${html`<${Avatar} name=${s.name} />`} title=${s.name} sub=${html`<span class="num ltr">${s.code}</span>${s.groups ? ` — ${s.groups}` : ''}`}
            end=${html`<${Badge} kind=${b.kind}>${b.label}<//>`} onClick=${() => close({ id: s.id, name: s.name, code: s.code, balance: s.balance, center_id: s.center_id })} />`;
        })}</div></div>`}
  </div>`;
}
export const pickStudent = (opts = {}) => openSheet(StudentPicker, { title: opts.title || 'اختر الطالب', size: 'md', props: { onlyOwing: !!opts.onlyOwing } });

function StudentField({ student, onPick, error }) {
  return html`<${Field} label="الطالب" required error=${error}>
    <button type="button" class=${`acc-pick ${student ? 'has' : ''}`} onClick=${onPick}>
      ${student ? html`<${Avatar} name=${student.name} /><span class="acc-pick-t"><b>${student.name}</b><span class="small muted num ltr">${student.code}</span></span><span class="small t-brand">تغيير</span>`
        : html`<${Icon} name="search" size=${20} /><span class="grow muted">اضغط لاختيار الطالب</span>`}
    </button>
  <//>`;
}

// ---------------------------------------------------------------- مستحق إضافي / خصم وتسوية
const EXTRA_HINTS = ['ملزمة', 'كتاب', 'رسوم امتحان', 'مذكرة', 'نشاط'];
const ADJ_HINTS = ['خصم أخوة', 'خصم تفوق', 'تسوية رصيد', 'تصحيح خطأ'];
const parseAmount = (s) => Number(toLatin(String(s ?? '')).replace(/[٫,]/g, '.').trim());

function ChargeForm({ mode, owner, groups, init, close }) {
  const adj = mode === 'adjustment';
  const [scope, setScope] = useState('student');
  const [student, setStudent] = useState((init && init.student) || null);
  const [groupId, setGroupId] = useState('');
  const [dir, setDir] = useState('minus');
  const [amount, setAmount] = useState('');
  const [desc, setDesc] = useState('');
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const clear = (k) => setErr((e) => ({ ...e, [k]: '' }));

  const pick = async () => { const s = await pickStudent(); if (s) { setStudent(s); clear('student'); } };
  const submit = async () => {
    if (busy) return;
    const a = parseAmount(amount);
    const e = {};
    if (scope === 'student' && !student) e.student = 'اختر الطالب.';
    if (scope === 'group' && !groupId) e.group = 'اختر المجموعة.';
    if (!Number.isFinite(a) || a <= 0) e.amount = 'اكتب مبلغًا أكبر من صفر.';
    if (!desc.trim()) e.desc = adj ? 'اكتب سبب الخصم أو التسوية.' : 'اكتب بيانًا للمبلغ (مثل: ملزمة الفصل الأول).';
    if (Object.keys(e).length) return setErr(e);
    try {
      if (scope === 'group') {
        const g = groups.find((x) => x.id === groupId);
        const okc = await confirmDialog({ title: 'تأكيد المستحق الجماعي', message: `سيُضاف «${desc.trim()}» بمبلغ ${money(a)} على كل طالب نشط في «${g ? g.name : ''}». لا يمكن التراجع إلا بإلغاء المستحق من ملف كل طالب.`, confirmText: 'أضِف للجميع' });
        if (!okc) return;
      }
      setBusy(true);
      if (scope === 'group') {
        const r = await rpc('add_group_charge', { p_group_id: groupId, p_amount: a, p_description: desc.trim() });
        toast.ok(`أُضيف ${money(a)} على ${num(r.count, 0)} طالبًا (الإجمالي ${money(r.total)})`);
        return close({ ok: true, group: true, count: r.count });
      }
      const signed = adj ? (dir === 'minus' ? -a : a) : a;
      const r = await rpc('add_charge', { p_student_id: student.id, p_amount: signed, p_description: desc.trim(), p_kind: adj ? 'adjustment' : 'extra' });
      toast.ok(adj ? `${dir === 'minus' ? 'خُصم' : 'أُضيف'} ${money(a)} — الرصيد الآن ${money(r.balance_after)}` : `أُضيف ${money(a)} على ${student.name}`);
      close({ ok: true, student: student.id, balance_after: r.balance_after });
    } catch (x) { showError(x); setBusy(false); }
  };

  return html`<div class="sheet-body"><div class="stack">
      ${!adj && owner && html`<${Field} label="على من؟" group><${Segmented} value=${scope} onValue=${setScope} options=${[{ value: 'student', label: 'طالب واحد' }, { value: 'group', label: 'كل طلاب مجموعة' }]} /><//>`}
      ${adj && html`<${Field} label="نوع التسوية" group><${Segmented} value=${dir} onValue=${setDir} options=${[{ value: 'minus', label: 'خصم (ينقص المستحق)' }, { value: 'plus', label: 'زيادة (يزيد المستحق)' }]} /><//>`}
      ${scope === 'student'
        ? html`<${StudentField} student=${student} onPick=${pick} error=${err.student} />`
        : html`<${Field} label="المجموعة" required error=${err.group}><${Select} value=${groupId} onValue=${(v) => { setGroupId(v); clear('group'); }} placeholder="اختر المجموعة" options=${groups.map((g) => ({ value: g.id, label: g.name }))} /><//>`}
      <div class="grid-2">
        <${Field} label=${adj ? 'المبلغ' : 'المبلغ على الطالب'} required error=${err.amount}><${Input} digits inputMode="decimal" value=${amount} onValue=${(v) => { setAmount(v); clear('amount'); }} placeholder="0" /><//>
        <div></div>
      </div>
      <${Field} label=${adj ? 'السبب' : 'البيان'} required error=${err.desc}><${Input} value=${desc} onValue=${(v) => { setDesc(v); clear('desc'); }} placeholder=${adj ? 'مثال: خصم أخوة' : 'مثال: ملزمة الفصل الأول'} maxLength="80" /><//>
      <${Chips} scroll value=${desc} onValue=${(v) => { setDesc(v); clear('desc'); }} options=${(adj ? ADJ_HINTS : EXTRA_HINTS).map((t) => ({ value: t, label: t }))} />
      ${adj && html`<div class="tiny faint">التسويات للمعلم فقط وتظهر في كشف حساب الطالب باسم «تسوية». الخصم يُنقص ما على الطالب، والزيادة تُضيف عليه.</div>`}
    </div></div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close()}>إلغاء<//><${Button} variant="primary" busy=${busy} icon="check" onClick=${submit}>${adj ? (dir === 'minus' ? 'تسجيل الخصم' : 'تسجيل الزيادة') : scope === 'group' ? 'إضافة للمجموعة' : 'إضافة المستحق'}<//></div>`;
}

// mode: 'extra' (مستحق إضافي) | 'adjustment' (خصم/تسوية، للمعلم)
export function openChargeFlow({ mode = 'extra', student } = {}) {
  const st = app.get();
  const owner = !!(st.me && st.me.staff && st.me.staff.role === 'owner');
  const groups = ((st.config && st.config.groups) || []).filter((g) => !g.archived_at);
  return openSheet(ChargeForm, { title: mode === 'adjustment' ? 'خصم أو تسوية' : 'مستحق إضافي', size: 'sm', props: { mode, owner, groups, init: student ? { student } : null } });
}
