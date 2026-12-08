// نماذج ومكوّنات مشتركة لشاشات الطلاب: مسح الكارت، فحص الكارت، الصورة، تعديل الطالب، استبدال الكارت،
// التسجيل في مجموعة، استثناء السعر، المستحق الإضافي، وإجراءات حالة الطالب.
import { html, useState, useEffect, useRef } from '../lib/kit.js';
import { Button, Field, Input, Segmented, Chips, Callout, Icon, Avatar, Select, Textarea, openSheet, confirmDialog, toast, showError, useDebounced } from '../lib/ui.js';
import { rpc, uploadPhoto } from '../lib/api.js';
import { createScanner, cameraAvailable, cameraErrorMessage, codeFromQR } from '../lib/scan.js';
import { beep } from '../lib/sound.js';
import { useApp, isOwner, currency } from '../lib/store.js';
import { href } from '../lib/router.js';
import { toLatin, money } from '../lib/fmt.js';
import { BILLING } from '../lib/labels.js';

export const cleanPhone = (v) => toLatin(String(v || '')).replace(/[\s\-()]/g, '');
export const phoneValid = (v) => /^\+?\d{8,15}$/.test(cleanPhone(v));
const toNum = (v) => { const t = toLatin(String(v ?? '')).trim(); return t === '' ? null : Number(t); };

// ------------------------------------------------------------ مسح الكارت بالكاميرا
function ScanSheet({ close }) {
  const video = useRef(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let sc = null;
    let done = false;
    (async () => {
      if (!cameraAvailable()) { setErr(cameraErrorMessage()); return; }
      try {
        sc = createScanner(video.current, (raw) => { if (done) return; done = true; beep('ok'); close(codeFromQR(raw)); });
        await sc.start();
      } catch (e) { setErr(cameraErrorMessage(e)); }
    })();
    return () => { done = true; try { sc && sc.stop(); } catch { /* تجاهل */ } };
  }, []);
  return html`<div class="sheet-body stack">
      <div class="stu-scan"><video ref=${video} playsinline muted autoplay></video><div class="stu-scan-frame"></div></div>
      ${err ? html`<${Callout} kind="bad">${err}<//>` : html`<div class="small muted" style="text-align:center">وجّه الكاميرا إلى رمز QR على الكارت.</div>`}
    </div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close(undefined)}>إغلاق<//></div>`;
}
// يفتح الكاميرا ويعيد الكود الممسوح (أو undefined عند الإغلاق)
export const scanCode = () => openSheet(ScanSheet, { title: 'مسح الكارت', size: 'md' });

// ------------------------------------------------------------ فحص الكارت
export function useCardCheck(code) {
  const c = toLatin(String(code || '')).trim();
  const dc = useDebounced(c, 250);
  const [st, setSt] = useState({ code: '', res: null, err: null });
  useEffect(() => {
    if (dc.length < 4) { setSt({ code: dc, res: null, err: null }); return undefined; }
    let on = true;
    rpc('check_card', { p_code: dc }).then((res) => on && setSt({ code: dc, res, err: null })).catch((err) => on && setSt({ code: dc, res: null, err }));
    return () => { on = false; };
  }, [dc]);
  const pending = c.length >= 4 && (c !== dc || st.code !== c);
  return { ...st, pending, ready: !pending && st.code === c && st.res?.state === 'new' };
}

export function CardStatus({ check, code }) {
  const c = toLatin(String(code || '')).trim();
  if (c.length < 4) return null;
  if (check.pending) return html`<div class="stu-cardst">جارٍ فحص الكارت…</div>`;
  if (check.err) return html`<div class="stu-cardst bad" role="status"><${Icon} name="x-circle" size=${18} /><span>${check.err.message}</span></div>`;
  const r = check.res;
  if (!r) return null;
  const good = r.state === 'new';
  return html`<div class=${`stu-cardst ${good ? 'ok' : 'bad'}`} role="status"><${Icon} name=${good ? 'check-circle' : 'x-circle'} size=${18} />
    <span>${good ? 'الكارت جاهز للتسجيل' : r.message}${r.student && html` <a href=${href(`/students/${r.student.id}`)}>عرض الملف</a>`}</span></div>`;
}

// حقل الكود: كتابة أو ماسح USB أو الكاميرا
export function CardInput({ code, onCode, inputRef, onEnter, label = 'الكود المطبوع على الكارت', error, check, autofocus }) {
  const scan = async () => { const c = await scanCode(); if (c) onCode(c); };
  return html`<${Field} label=${label} error=${error}>
      <div class="input-group">
        <${Input} digits ltr inputRef=${inputRef} value=${code} onValue=${onCode} placeholder="مثال: 10025" autofocus=${autofocus}
          onKeyDown=${(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } }} />
        <${Button} variant="ghost" iconOnly icon="camera" aria-label="مسح الكارت بالكاميرا" onClick=${scan} />
      </div>
    <//>
    <${CardStatus} check=${check} code=${code} />`;
}

// ------------------------------------------------------------ الصورة
export function PhotoField({ name, path, onPath }) {
  const ref = useRef(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true);
    try { const p = await uploadPhoto(f, 'student'); setPreview(URL.createObjectURL(f)); onPath(p); } catch (err) { showError(err); } finally { setBusy(false); }
  };
  return html`<div class="stu-photo">
    <${Avatar} name=${name || '؟'} size="lg" photo=${preview ? undefined : path} url=${preview || undefined} />
    <div class="stack-sm">
      <div class="row wrap">
        <${Button} variant="ghost" size="sm" icon="camera" busy=${busy} onClick=${() => ref.current && ref.current.click()}>${path ? 'تغيير الصورة' : 'التقاط صورة'}<//>
        ${path && html`<${Button} variant="quiet" size="sm" onClick=${() => { onPath(''); setPreview(''); }}>إزالة<//>`}
      </div>
      <div class="small faint">اختيارية — تساعد على التأكد من الطالب عند المسح.</div>
    </div>
    <input ref=${ref} type="file" accept="image/*" capture="user" hidden aria-label="صورة الطالب" onChange=${pick} />
  </div>`;
}

// ------------------------------------------------------------ استثناء السعر (للمالك)
export const exceptionFrom = (e = {}) => ({
  mode: e.is_free ? 'free' : e.special_price != null ? 'special' : Number(e.discount_pct) > 0 ? 'discount' : 'normal',
  special: e.special_price != null ? String(e.special_price) : '', discount: Number(e.discount_pct) > 0 ? String(e.discount_pct) : '',
});
export function validateException(v) {
  const e = {};
  if (v.mode === 'special') { const n = toNum(v.special); if (!(n !== null && n >= 0)) e.special = 'اكتب السعر الخاص.'; }
  if (v.mode === 'discount') { const n = toNum(v.discount); if (!(n !== null && n > 0 && n <= 100)) e.discount = 'اكتب نسبة بين 1 و100.'; }
  return e;
}
export const exceptionPayload = (v) => ({
  is_free: v.mode === 'free', special_price: v.mode === 'special' ? toNum(v.special) : null, discount_pct: v.mode === 'discount' ? toNum(v.discount) : 0,
});
export function PriceException({ value, onChange, errs = {} }) {
  const set = (k, x) => onChange({ ...value, [k]: x });
  return html`<div class="stack">
    <${Field} label="سعر الحصة لهذا الطالب" group>
      <${Chips} value=${value.mode} onValue=${(m) => set('mode', m)} options=${[{ value: 'normal', label: 'السعر العادي' }, { value: 'free', label: 'مجاني' }, { value: 'special', label: 'سعر خاص' }, { value: 'discount', label: 'خصم %' }]} />
    <//>
    ${value.mode === 'special' && html`<${Field} label=${`السعر الخاص (${currency()})`} error=${errs.special}><${Input} digits inputMode="decimal" value=${value.special} onValue=${(x) => set('special', x)} /><//>`}
    ${value.mode === 'discount' && html`<${Field} label="نسبة الخصم %" error=${errs.discount}><${Input} digits inputMode="decimal" value=${value.discount} onValue=${(x) => set('discount', x)} /><//>`}
  </div>`;
}

// ------------------------------------------------------------ تعديل بيانات الطالب
export function EditStudent({ student, close }) {
  const [f, setF] = useState({ name: student.name || '', student_phone: student.student_phone || '', father_phone: student.father_phone || '', mother_phone: student.mother_phone || '', notes: student.notes || '' });
  const [primary, setPrimary] = useState(student.primary_guardian || 'father');
  const [photo, setPhoto] = useState(student.photo_url || '');
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const up = (k) => (v) => { setF((s) => ({ ...s, [k]: v })); setErrs((e) => ({ ...e, [k]: '', phones: '' })); };
  const save = async () => {
    const e = {};
    const ph = { student_phone: cleanPhone(f.student_phone), father_phone: cleanPhone(f.father_phone), mother_phone: cleanPhone(f.mother_phone) };
    if (f.name.trim().length < 2) e.name = 'اكتب اسم الطالب.';
    if (!ph.student_phone && !ph.father_phone && !ph.mother_phone) e.phones = 'اكتب رقم هاتف واحدًا على الأقل.';
    else if (Object.values(ph).some((v) => v && !phoneValid(v))) e.phones = 'رقم الهاتف غير صحيح. تأكد من الأرقام.';
    setErrs(e);
    if (Object.keys(e).length) return;
    const p = { name: f.name.trim(), ...ph, primary_guardian: primary, notes: f.notes.trim() };
    if (photo !== (student.photo_url || '')) p.photo_url = photo;
    setBusy(true);
    try { await rpc('update_student', { p_student_id: student.id, p }); toast.ok('تم الحفظ'); close(true); } catch (err) { showError(err); } finally { setBusy(false); }
  };
  return html`<div class="sheet-body stack">
      <${PhotoField} name=${f.name} path=${photo} onPath=${setPhoto} />
      <${Field} label="اسم الطالب" required error=${errs.name}><${Input} value=${f.name} onValue=${up('name')} autofocus /><//>
      <${Field} label="رقم الطالب"><${Input} digits ltr inputMode="tel" value=${f.student_phone} onValue=${up('student_phone')} /><//>
      <${Field} label="رقم الأب"><${Input} digits ltr inputMode="tel" value=${f.father_phone} onValue=${up('father_phone')} /><//>
      <${Field} label="رقم الأم" error=${errs.phones}><${Input} digits ltr inputMode="tel" value=${f.mother_phone} onValue=${up('mother_phone')} /><//>
      <${Field} label="ولي الأمر الذي تصله الرسائل" group><${Segmented} value=${primary} onValue=${setPrimary} options=${[{ value: 'father', label: 'الأب' }, { value: 'mother', label: 'الأم' }]} /><//>
      <${Field} label="ملاحظات"><${Textarea} rows="2" value=${f.notes} onValue=${up('notes')} placeholder="اختياري" /><//>
    </div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close(undefined)}>إلغاء<//><${Button} variant="primary" busy=${busy} onClick=${save}>حفظ<//></div>`;
}

// ------------------------------------------------------------ استبدال الكارت
export function ReplaceCard({ student, close }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const check = useCardCheck(code);
  const submit = async () => {
    const c = toLatin(code).trim();
    if (c.length < 3) { setErr('امسح الكارت الجديد أو اكتب كوده.'); return; }
    if (!check.ready) {
      try { const r = await rpc('check_card', { p_code: c }); if (r.state !== 'new') { setErr(r.message); return; } } catch (e) { showError(e); return; }
    }
    if (!(await confirmDialog({ title: 'استبدال الكارت؟', message: `الكارت القديم ${student.code} سيتوقف فورًا، والكارت ${c} سيصبح كارت ${student.name}.`, confirmText: 'استبدال', danger: true }))) return;
    setBusy(true);
    try { const r = await rpc('replace_card', { p_student_id: student.id, p_new_code: c }); toast.ok(`تم استبدال الكارت — الكود الجديد ${r.new_code}`); close(r); } catch (e) { showError(e); } finally { setBusy(false); }
  };
  return html`<div class="sheet-body stack">
      <div class="stu-swap"><div><div class="tiny muted">الكارت الحالي</div><div class="num ltr strong">${student.code}</div></div></div>
      <${CardInput} label="الكارت الجديد" code=${code} onCode=${(v) => { setCode(v); setErr(''); }} error=${err} check=${check} onEnter=${submit} autofocus />
      <${Callout} kind="warn">الكارت القديم يتوقف عن العمل فور الاستبدال، ولا يمكن التراجع.<//>
    </div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close(undefined)}>إلغاء<//><${Button} variant="primary" busy=${busy} onClick=${submit}>استبدال الكارت<//></div>`;
}

// ------------------------------------------------------------ التسجيل في مجموعة (للمالك)
export function EnrollForm({ student, enrolledGroupIds = [], close }) {
  const groups = (useApp((s) => s.config?.groups) || []).filter((g) => !g.archived_at && g.active !== false && !enrolledGroupIds.includes(g.id));
  const [groupId, setGroupId] = useState(groups[0]?.id || '');
  const [ex, setEx] = useState({ mode: 'normal', special: '', discount: '' });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const e = { ...validateException(ex) };
    if (!groupId) e.group = 'اختر المجموعة.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const x = exceptionPayload(ex);
      await rpc('enroll_student', { p_student_id: student.id, p_group_id: groupId, p: { is_free: x.is_free, special_price: x.special_price, discount_pct: x.discount_pct } });
      toast.ok('تم الحفظ');
      close(true);
    } catch (err) { showError(err); } finally { setBusy(false); }
  };
  if (groups.length === 0) return html`<div class="sheet-body"><${Callout}>الطالب مسجَّل في كل المجموعات المتاحة. أضف مجموعة جديدة من الإعدادات.<//></div><div class="sheet-foot"><${Button} variant="primary" onClick=${() => close(undefined)}>حسنًا<//></div>`;
  return html`<div class="sheet-body stack">
      <${Field} label="المجموعة" required error=${errs.group}>
        <${Select} value=${groupId} onValue=${(v) => { setGroupId(v); setErrs({}); }} options=${groups.map((g) => ({ value: g.id, label: `${g.name} — ${g.center_name}` }))} /><//>
      <${PriceException} value=${ex} onChange=${setEx} errs=${errs} />
    </div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close(undefined)}>إلغاء<//><${Button} variant="primary" busy=${busy} onClick=${save}>حفظ<//></div>`;
}

// ------------------------------------------------------------ تعديل تسجيل: السعر / إنهاء / نقل (للمالك)
export function EnrollmentEdit({ student, enr, close }) {
  const groups = (useApp((s) => s.config?.groups) || []).filter((g) => !g.archived_at && g.active !== false && g.id !== enr.group_id);
  const [ex, setEx] = useState(exceptionFrom(enr));
  const [target, setTarget] = useState('');
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const run = async (fn, okMsg) => { setBusy(true); try { await fn(); toast.ok(okMsg); close(true); } catch (e) { showError(e); } finally { setBusy(false); } };
  const save = () => {
    const e = validateException(ex);
    setErrs(e);
    if (Object.keys(e).length) return;
    run(() => rpc('update_enrollment', { p_enrollment_id: enr.id, p: exceptionPayload(ex) }), 'تم الحفظ');
  };
  const end = async () => {
    if (!(await confirmDialog({ title: 'إنهاء التسجيل؟', message: `لن يظهر ${student.name} في حصص «${enr.group_name}» بعد الآن. تبقى بياناته السابقة محفوظة.`, confirmText: 'إنهاء التسجيل', danger: true }))) return;
    run(() => rpc('end_enrollment', { p_enrollment_id: enr.id }), 'تم إنهاء التسجيل');
  };
  const move = async () => {
    if (!target) { setErrs({ target: 'اختر المجموعة الجديدة.' }); return; }
    const to = groups.find((g) => g.id === target);
    if (!(await confirmDialog({ title: 'نقل الطالب؟', message: `سيُنقل ${student.name} من «${enr.group_name}» إلى «${to?.name}».`, confirmText: 'نقل' }))) return;
    run(() => rpc('move_student', { p_student_id: student.id, p_from_group_id: enr.group_id, p_to_group_id: target }), 'تم النقل');
  };
  return html`<div class="sheet-body stack">
      <div class="small muted">${enr.group_name} — ${BILLING[enr.billing_mode]?.label || ''}</div>
      <${PriceException} value=${ex} onChange=${setEx} errs=${errs} />
      ${groups.length > 0 && html`<div class="stu-move stack-sm">
        <${Field} label="نقل إلى مجموعة أخرى" error=${errs.target}>
          <${Select} value=${target} onValue=${(v) => { setTarget(v); setErrs({}); }} placeholder="اختر المجموعة" options=${groups.map((g) => ({ value: g.id, label: `${g.name} — ${g.center_name}` }))} /><//>
        <div><${Button} variant="ghost" size="sm" icon="move" busy=${busy} onClick=${move}>نقل الطالب<//></div>
      </div>`}
    </div>
    <div class="sheet-foot"><${Button} variant="quiet" class="t-bad" onClick=${end}>إنهاء التسجيل<//><span class="grow"></span><${Button} variant="primary" busy=${busy} onClick=${save}>حفظ<//></div>`;
}

// ------------------------------------------------------------ مستحق إضافي أو خصم
export function AddCharge({ student, enrollments = [], close }) {
  const owner = isOwner();
  const [kind, setKind] = useState('extra');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [groupId, setGroupId] = useState(enrollments.length === 1 ? enrollments[0].group_id : '');
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const n = toNum(amount);
    const e = {};
    if (!(n !== null && n > 0)) e.amount = 'اكتب مبلغًا أكبر من صفر.';
    if (desc.trim().length < 2) e.desc = kind === 'extra' ? 'اكتب بيانًا للمبلغ (مثل: ملزمة الفصل الأول).' : 'اكتب سبب الخصم.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const args = { p_student_id: student.id, p_amount: kind === 'extra' ? n : -n, p_description: desc.trim(), p_kind: kind === 'extra' ? 'extra' : 'adjustment' };
      if (groupId) args.p_group_id = groupId;
      const r = await rpc('add_charge', args);
      toast.ok('تم الحفظ');
      close(r);
    } catch (err) { showError(err); } finally { setBusy(false); }
  };
  return html`<div class="sheet-body stack">
      ${owner && html`<${Field} label="النوع" group><${Segmented} value=${kind} onValue=${(k) => { setKind(k); setErrs({}); }} options=${[{ value: 'extra', label: 'مستحق إضافي' }, { value: 'discount', label: 'خصم من المستحق' }]} /><//>`}
      <${Field} label=${kind === 'extra' ? 'البيان' : 'سبب الخصم'} required error=${errs.desc}><${Input} value=${desc} onValue=${(v) => { setDesc(v); setErrs((x) => ({ ...x, desc: '' })); }} placeholder=${kind === 'extra' ? 'مثال: ملزمة الفصل الأول' : 'مثال: تسوية متفق عليها'} autofocus /><//>
      <${Field} label=${`المبلغ (${currency()})`} required error=${errs.amount}><${Input} digits inputMode="decimal" value=${amount} onValue=${(v) => { setAmount(v); setErrs((x) => ({ ...x, amount: '' })); }} /><//>
      ${enrollments.length > 1 && html`<${Field} label="المجموعة" hint="اختياري"><${Select} value=${groupId} onValue=${setGroupId} placeholder="بدون تحديد" options=${enrollments.map((x) => ({ value: x.group_id, label: x.group_name }))} /><//>`}
      <div class="small muted">${kind === 'extra' ? 'يُضاف المبلغ إلى ما على الطالب.' : 'يُخصم المبلغ مما على الطالب.'}</div>
    </div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close(undefined)}>إلغاء<//><${Button} variant="primary" busy=${busy} onClick=${save}>حفظ<//></div>`;
}

// ------------------------------------------------------------ حالة الطالب والحذف (للمالك)
export async function statusFlow(student, status) {
  const T = {
    paused: ['إيقاف الطالب مؤقتًا؟', 'ستُوقف تسجيلاته، ويطلب النظام تأكيدًا عند مسح كارته.', 'إيقاف', false],
    active: ['تفعيل الطالب؟', 'سيعود نشطًا في مجموعاته الموقوفة.', 'تفعيل', false],
    withdrawn: ['تسجيل انسحاب الطالب؟', 'ستنتهي كل تسجيلاته ولن يظهر في قوائم الحضور. تبقى بياناته محفوظة ويمكن تسجيله في مجموعة من جديد.', 'تسجيل الانسحاب', true],
  }[status];
  if (!(await confirmDialog({ title: T[0], message: T[1], confirmText: T[2], danger: T[3] }))) return false;
  try { await rpc('set_student_status', { p_student_id: student.id, p_status: status }); toast.ok('تم الحفظ'); return true; } catch (e) { showError(e); return false; }
}
export async function deleteFlow(student) {
  if (!(await confirmDialog({ title: 'حذف الطالب؟', message: `سيُحذف ${student.name} من القوائم. يمكن استرجاعه لاحقًا من «المزيد ← البيانات ← المحذوفات».`, confirmText: 'حذف', danger: true }))) return false;
  try { await rpc('delete_student', { p_student_id: student.id }); toast.ok('تم الحذف'); return true; } catch (e) { showError(e); return false; }
}
