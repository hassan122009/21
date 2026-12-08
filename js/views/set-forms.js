// نماذج مشتركة بين الإعدادات ومعالج الإعداد الأول: السنتر، المجموعة (جدول المواعيد + طريقة الحساب)، دعوة مساعد.
import { html, useState } from '../lib/kit.js';
import { Button, Field, Input, Select, Segmented, Switch, Chips, Callout, Icon, toast, showError, confirmDialog } from '../lib/ui.js';
import { rpc, refreshConfig } from '../lib/api.js';
import { app, currency } from '../lib/store.js';
import { AR_DAYS, toLatin, money, timeAr, dateNum } from '../lib/fmt.js';
import { BILLING } from '../lib/labels.js';

// الأسبوع يبدأ بالسبت في العرض، والقيمة المحفوظة ترقيم JS (0 = الأحد … 6 = السبت)
export const WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5];

const toNum = (v) => { const t = toLatin(String(v ?? '')).trim(); return t === '' ? null : Number(t); };
const okNum = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;

export const scheduleText = (sch = []) => (sch.length
  ? [...sch].sort((a, b) => WEEK_ORDER.indexOf(a.weekday) - WEEK_ORDER.indexOf(b.weekday)).map((r) => `${AR_DAYS[r.weekday]} ${timeAr(r.start_time)}`).join('، ')
  : 'بلا مواعيد');

export function priceText(g) {
  if (g.billing_mode === 'monthly') return `${money(g.monthly_price)} شهريًا`;
  if (g.billing_mode === 'package') return `${money(g.package_price)} لكل ${g.package_sessions} حصص`;
  return `${money(g.session_price)} للحصة`;
}

function validateSchedule(rows) {
  const seen = new Set();
  for (const r of rows) {
    if (!r.start_time || !r.end_time) return 'اكتب وقت البدء والانتهاء لكل موعد.';
    if (r.end_time <= r.start_time) return 'وقت الانتهاء لازم يكون بعد وقت البدء.';
    const k = `${r.weekday}-${r.start_time}`;
    if (seen.has(k)) return 'في موعدين متكررين في نفس اليوم والوقت.';
    seen.add(k);
  }
  return '';
}

// ---------------------------------------------------------------- جدول المواعيد
export function ScheduleEditor({ value, onChange }) {
  const rows = value || [];
  const set = (i, patch) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const add = () => {
    const used = new Set(rows.map((r) => r.weekday));
    const last = rows.at(-1);
    onChange([...rows, { weekday: WEEK_ORDER.find((d) => !used.has(d)) ?? 6, start_time: last?.start_time || '16:00', end_time: last?.end_time || '18:00' }]);
  };
  return html`<div class="set-sched">
    ${rows.length === 0 && html`<div class="small muted">أضف أيام المجموعة وأوقاتها. الحصص بتتجهّز تلقائيًا كل أسبوع من هذه المواعيد.</div>`}
    ${rows.map((r, i) => html`<div class="set-sched-row" key=${i}>
      <select class="select" aria-label="اليوم" onChange=${(e) => set(i, { weekday: Number(e.target.value) })}>
        ${WEEK_ORDER.map((d) => html`<option value=${d} selected=${d === r.weekday}>${AR_DAYS[d]}</option>`)}
      </select>
      <input class="input" type="time" aria-label="من" value=${r.start_time} onInput=${(e) => set(i, { start_time: e.target.value })} />
      <input class="input" type="time" aria-label="إلى" value=${r.end_time} onInput=${(e) => set(i, { end_time: e.target.value })} />
      <${Button} variant="quiet" iconOnly icon="trash" aria-label="حذف الموعد" onClick=${() => onChange(rows.filter((_, j) => j !== i))} />
    </div>`)}
    <div><${Button} variant="ghost" size="sm" icon="plus" onClick=${add}>إضافة موعد<//></div>
  </div>`;
}

// ---------------------------------------------------------------- السنتر
export function CenterForm({ center, close }) {
  const c = center || {};
  const [f, setF] = useState({ name: c.name || '', address: c.address || '', share_pct: String(c.share_pct ?? 0), rent_monthly: String(c.rent_monthly ?? 0) });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const up = (k) => (v) => { setF((s) => ({ ...s, [k]: v })); setErrs((e) => ({ ...e, [k]: '' })); };

  const save = async () => {
    const e = {};
    const share = toNum(f.share_pct) ?? 0;
    const rent = toNum(f.rent_monthly) ?? 0;
    if (f.name.trim().length < 2) e.name = 'اكتب اسم السنتر.';
    if (!okNum(share) || share > 100) e.share_pct = 'النسبة لازم تكون بين 0 و100.';
    if (!okNum(rent)) e.rent_monthly = 'اكتب مبلغًا صحيحًا.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const id = await rpc('save_center', { p: { id: c.id, name: f.name.trim(), address: f.address.trim() || null, share_pct: share, rent_monthly: rent, active: c.active !== false } });
      await refreshConfig();
      toast.ok('تم حفظ السنتر');
      close(id || true);
    } catch (err) { showError(err); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await confirmDialog({ title: 'حذف السنتر؟', message: `سيُحذف «${c.name}». لو فيه مجموعات لازم تنقلها أو تحذفها أولًا.`, confirmText: 'حذف', danger: true }))) return;
    try { await rpc('delete_center', { p_id: c.id }); await refreshConfig(); toast.ok('تم حذف السنتر'); close('deleted'); } catch (err) { showError(err); }
  };
  return html`<div class="sheet-body stack">
      <${Field} label="اسم السنتر" required error=${errs.name}><${Input} value=${f.name} onValue=${up('name')} placeholder="مثال: سنتر النور" autofocus /><//>
      <${Field} label="العنوان"><${Input} value=${f.address} onValue=${up('address')} placeholder="اختياري" /><//>
      <div class="grid-2">
        <${Field} label="نسبة السنتر من الإيراد %" error=${errs.share_pct} hint="لو السنتر بياخد نسبة من الإيراد (تُخصم من صافي ربحك)."><${Input} digits value=${f.share_pct} onValue=${up('share_pct')} /><//>
        <${Field} label="إيجار شهري ثابت" error=${errs.rent_monthly} hint="لو بتدفع إيجارًا للسنتر كل شهر."><${Input} digits value=${f.rent_monthly} onValue=${up('rent_monthly')} /><//>
      </div>
    </div>
    <div class="sheet-foot">
      ${c.id && html`<${Button} variant="quiet" class="t-bad" icon="trash" onClick=${remove}>حذف<//>`}
      <span class="grow"></span>
      <${Button} variant="ghost" onClick=${() => close(undefined)}>إلغاء<//>
      <${Button} variant="primary" busy=${busy} onClick=${save}>حفظ<//>
    </div>`;
}

// ---------------------------------------------------------------- المجموعة
export function GroupForm({ group, centerId, close }) {
  const centers = (app.get().config?.centers || []).filter((c) => c.active !== false);
  const g = group || {};
  const cur = currency();
  const [f, setF] = useState({
    name: g.name || '', grade: g.grade || '', center_id: g.center_id || centerId || centers[0]?.id || '',
    billing_mode: g.billing_mode || 'per_session',
    session_price: g.session_price ? String(g.session_price) : '', monthly_price: g.monthly_price ? String(g.monthly_price) : '',
    package_sessions: g.package_sessions ? String(g.package_sessions) : '8', package_price: g.package_price ? String(g.package_price) : '',
    next_homework: g.next_homework || '', active: g.active !== false,
  });
  const [schedule, setSchedule] = useState(() => (g.schedule || []).map((r) => ({ ...r })));
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const up = (k) => (v) => { setF((s) => ({ ...s, [k]: v })); setErrs((e) => ({ ...e, [k]: '' })); };
  const mode = f.billing_mode;

  const save = async () => {
    const e = {};
    const sp = toNum(f.session_price), mp = toNum(f.monthly_price), pp = toNum(f.package_price), ps = toNum(f.package_sessions);
    if (f.name.trim().length < 2) e.name = 'اكتب اسم المجموعة.';
    if (!f.center_id) e.center_id = 'اختر السنتر.';
    if (mode === 'per_session' && !(okNum(sp) && sp > 0)) e.session_price = 'اكتب سعر الحصة.';
    if (mode === 'monthly' && !(okNum(mp) && mp > 0)) e.monthly_price = 'اكتب سعر الاشتراك الشهري.';
    if (mode === 'package') {
      if (!(okNum(ps) && ps >= 1 && Number.isInteger(ps))) e.package_sessions = 'اكتب عدد حصص الباقة.';
      if (!(okNum(pp) && pp > 0)) e.package_price = 'اكتب سعر الباقة.';
    }
    const se = validateSchedule(schedule);
    if (se) e.schedule = se;
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const id = await rpc('save_group', { p: {
        id: g.id, center_id: f.center_id, name: f.name.trim(), grade: f.grade.trim() || null, billing_mode: mode,
        session_price: okNum(sp) ? sp : 0, monthly_price: okNum(mp) ? mp : 0,
        package_sessions: okNum(ps) && ps >= 1 ? ps : 0, package_price: okNum(pp) ? pp : 0,
        next_homework: f.next_homework.trim() || null, active: f.active,
        schedule: schedule.map((r) => ({ weekday: r.weekday, start_time: r.start_time, end_time: r.end_time })),
      } });
      await refreshConfig();
      toast.ok('تم حفظ المجموعة');
      close(id || true);
    } catch (err) { showError(err); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await confirmDialog({ title: 'حذف المجموعة؟', message: `سيُحذف «${g.name}». لو فيها طلاب لازم تنقلهم أولًا.`, confirmText: 'حذف', danger: true }))) return;
    try { await rpc('delete_group', { p_id: g.id }); await refreshConfig(); toast.ok('تم حذف المجموعة'); close('deleted'); } catch (err) { showError(err); }
  };

  return html`<div class="sheet-body stack">
      <${Field} label="اسم المجموعة" required error=${errs.name}><${Input} value=${f.name} onValue=${up('name')} placeholder="مثال: الثالث الثانوي — مجموعة أ" autofocus /><//>
      <div class="grid-2">
        <${Field} label="السنتر" required error=${errs.center_id}>
          <${Select} value=${f.center_id} onValue=${up('center_id')} options=${centers.map((c) => ({ value: c.id, label: c.name }))} placeholder="اختر السنتر" /><//>
        <${Field} label="الصف / المرحلة"><${Input} value=${f.grade} onValue=${up('grade')} placeholder="مثال: الصف الثالث الثانوي" /><//>
      </div>
      <${Field} label="طريقة الحساب" group hint=${BILLING[mode].hint}>
        <${Segmented} value=${mode} onValue=${up('billing_mode')} options=${Object.entries(BILLING).map(([value, b]) => ({ value, label: b.label }))} />
      <//>
      ${mode === 'per_session' && html`<${Field} label=${`سعر الحصة (${cur})`} required error=${errs.session_price}><${Input} digits value=${f.session_price} onValue=${up('session_price')} /><//>`}
      ${mode === 'monthly' && html`<${Field} label=${`سعر الاشتراك الشهري (${cur})`} required error=${errs.monthly_price}><${Input} digits value=${f.monthly_price} onValue=${up('monthly_price')} /><//>`}
      ${mode === 'package' && html`<div class="grid-2">
        <${Field} label="عدد حصص الباقة" required error=${errs.package_sessions}><${Input} digits value=${f.package_sessions} onValue=${up('package_sessions')} /><//>
        <${Field} label=${`سعر الباقة (${cur})`} required error=${errs.package_price}><${Input} digits value=${f.package_price} onValue=${up('package_price')} /><//>
      </div>`}
      <${Field} label="مواعيد الحصص الأسبوعية" group error=${errs.schedule}><${ScheduleEditor} value=${schedule} onChange=${(v) => { setSchedule(v); setErrs((x) => ({ ...x, schedule: '' })); }} /><//>
      <${Field} label="واجب الحصة القادمة" hint="يظهر للمساعد في شاشة الحصة ويُرسل لولي الأمر ضمن الرسائل."><${Input} value=${f.next_homework} onValue=${up('next_homework')} placeholder="اختياري" /><//>
      ${g.id && html`<${Switch} checked=${f.active} onChange=${(v) => up('active')(v)} label="المجموعة شغّالة (تُنشأ لها حصص)" />`}
    </div>
    <div class="sheet-foot">
      ${g.id && html`<${Button} variant="quiet" class="t-bad" icon="trash" onClick=${remove}>حذف<//>`}
      <span class="grow"></span>
      <${Button} variant="ghost" onClick=${() => close(undefined)}>إلغاء<//>
      <${Button} variant="primary" busy=${busy} onClick=${save}>حفظ<//>
    </div>`;
}

// ---------------------------------------------------------------- دعوة مساعد
export const siteUrl = () => location.href.split('#')[0].replace(/[^/]*$/, '');

export function InviteResult({ code, expires_at, name }) {
  const text = `مرحبًا${name ? ' ' + name : ''}، لإنشاء حسابك كمساعد: افتح ${siteUrl()} وأنشئ حسابًا جديدًا، ثم اختر «مساعد» وأدخل كود الدعوة: ${code}${expires_at ? ` (صالح حتى ${dateNum(expires_at)})` : ''}.`;
  const copy = async () => { try { await navigator.clipboard.writeText(text); toast.ok('تم نسخ رسالة الدعوة'); } catch { toast.warn('تعذّر النسخ، انسخ الكود يدويًا.'); } };
  return html`<div class="stack">
    <div class="set-code" dir="ltr" aria-label="كود الدعوة">${code}</div>
    <div class="small muted" style="text-align:center">يُستخدم مرة واحدة${expires_at ? ` وصالح حتى ${dateNum(expires_at)}` : ''}.</div>
    <div class="row wrap" style="justify-content:center">
      <${Button} variant="ghost" icon="copy" onClick=${copy}>نسخ رسالة الدعوة<//>
      <a class="btn primary" target="_blank" rel="noopener" href=${`https://wa.me/?text=${encodeURIComponent(text)}`}><${Icon} name="send" size=${20} />إرسال عبر واتساب</a>
    </div>
  </div>`;
}

export function InviteForm({ close }) {
  const centers = (app.get().config?.centers || []).filter((c) => c.active !== false);
  const [name, setName] = useState('');
  const [sel, setSel] = useState(centers.map((c) => c.id));
  const [collect, setCollect] = useState(true);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    if (!sel.length) { setErr('اختر سنترًا واحدًا على الأقل.'); return; }
    setBusy(true);
    try {
      const r = await rpc('create_invite', { p_name: name.trim() || null, p_centers: sel, p_can_collect: collect });
      await refreshConfig();
      setRes(r);
    } catch (e) { showError(e); } finally { setBusy(false); }
  };
  if (res) {
    return html`<div class="sheet-body"><${InviteResult} code=${res.code} expires_at=${res.expires_at} name=${name.trim()} /></div>
      <div class="sheet-foot"><${Button} variant="primary" onClick=${() => close(res)}>تم<//></div>`;
  }
  return html`<div class="sheet-body stack">
      <${Field} label="اسم المساعد" hint="للتذكير فقط — يقدر يغيّره بنفسه."><${Input} value=${name} onValue=${setName} placeholder="مثال: أ/ منى" autofocus /><//>
      <${Field} label="يشتغل في أي سناتر؟" group error=${err}>
        <${Chips} multiple value=${sel} onValue=${(v) => { setSel(v); setErr(''); }} options=${centers.map((c) => ({ value: c.id, label: c.name }))} />
      <//>
      <${Switch} checked=${collect} onChange=${setCollect} label="يقدر يحصّل مبالغ من الطلاب" />
      <${Callout}>المساعد يسجّل الحضور والواجب ويشوف طلاب سناتره فقط. الأكواد والإعدادات والتقارير المالية للمعلم فقط.<//>
    </div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close(undefined)}>إلغاء<//><${Button} variant="primary" busy=${busy} onClick=${create}>إنشاء كود الدعوة<//></div>`;
}
