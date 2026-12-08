// أجزاء شاشة الحصة: الكاميرا، صف الطالب، درج الطالب الجانبي، تسجيل طالب جديد داخل الحصة، وقائمة الإجراءات.
import { html, useState, useEffect, useRef } from '../lib/kit.js';
import { Button, Field, Input, Segmented, Callout, Item, Avatar, Badge, Icon, Loading, toast } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { href } from '../lib/router.js';
import { openSendQueue } from '../lib/messages.js';
import { createScanner, cameraAvailable, cameraErrorMessage } from '../lib/scan.js';
import { timeOfTs, dateShort, num, money, toLatin } from '../lib/fmt.js';
import { ATT, HW, balanceInfo } from '../lib/labels.js';
import { currency } from '../lib/store.js';
import { cleanPhone, phoneValid, CardInput, useCardCheck } from './stu-forms.js';
import { HomeworkButtons } from './ses-ticket.js';

// ------------------------------------------------------------ الكاميرا
export function CameraPanel({ onCode, onClose }) {
  const video = useRef(null);
  const cb = useRef(onCode); cb.current = onCode;
  const sc = useRef(null);
  const [err, setErr] = useState('');
  const [torch, setTorch] = useState({ has: false, on: false });
  useEffect(() => {
    let dead = false;
    (async () => {
      if (!cameraAvailable()) { setErr(cameraErrorMessage()); return; }
      try {
        sc.current = createScanner(video.current, (raw) => cb.current(raw), { cooldownMs: 1800 });
        await sc.current.start();
        if (dead) { sc.current.stop(); return; }
        setTorch({ has: !!(sc.current.hasTorch && sc.current.hasTorch()), on: false });
      } catch (e) { if (!dead) setErr(cameraErrorMessage(e)); }
    })();
    return () => { dead = true; try { if (sc.current) sc.current.stop(); } catch { /* تجاهل */ } };
  }, []);
  const flip = async () => { try { const ok = await sc.current.torch(!torch.on); if (ok) setTorch((t) => ({ ...t, on: !t.on })); } catch { /* تجاهل */ } };
  // الأزرار في شريط تحت الكاميرا (وليس فوق الصورة) حتى لا يغطي زر الضوء مكان مسح الكود
  return html`<div class="ses-cam-wrap">
    <div class="ses-cam">
      ${err ? html`<div class="ses-cam-err"><${Callout} kind="bad">${err}<//><${Button} variant="ghost" size="sm" onClick=${onClose}>إغلاق الكاميرا<//></div>`
        : html`<video ref=${video} playsinline muted autoplay aria-label="معاينة الكاميرا"></video><div class="ses-cam-frame"></div>`}
    </div>
    ${!err && html`<div class="ses-cam-bar">
      ${torch.has && html`<${Button} variant=${torch.on ? 'primary' : 'ghost'} size="sm" icon="flash" aria-label=${torch.on ? 'إطفاء الضوء' : 'تشغيل الضوء'} onClick=${flip}>${torch.on ? 'إطفاء الضوء' : 'تشغيل الضوء'}<//>`}
      <${Button} variant="ghost" size="sm" icon="x" aria-label="إغلاق الكاميرا" onClick=${onClose}>إغلاق الكاميرا<//>
    </div>`}
  </div>`;
}

// ------------------------------------------------------------ صف طالب في القوائم الحية
export function RosterRow({ r, onOpen, onExcuse, closed }) {
  const a = r.status && ATT[r.status];
  const hw = r.homework && HW[r.homework];
  const b = balanceInfo(r.balance, currency());
  const away = r.status === 'absent' || r.status === 'excused';
  return html`<${Item} class="ses-row" onClick=${r.student_id ? () => onOpen(r) : undefined}
    lead=${html`<${Avatar} name=${r.name} photo=${r.photo_url} />`}
    title=${html`${r.name}${r.is_guest ? html` <${Badge}>ضيف<//>` : ''}`}
    sub=${html`<span class="num ltr">${r.code}</span>${r.scanned_at && !away ? ` — ${timeOfTs(r.scanned_at)}` : ''}`}
    end=${html`${r.queued && html`<${Badge} kind="warn">على الجهاز<//>`}${hw && html`<${Badge} kind=${hw.kind}>${hw.label}<//>`}${a && r.status !== 'present' && html`<${Badge} kind=${a.kind}>${a.label}<//>`}${b.owes ? html`<${Badge} kind="bad">عليه <span class="num">${b.short}</span><//>` : ''}
      ${closed && away && r.attendance_id && html`<button type="button" class="btn ghost sm" onClick=${(e) => { e.stopPropagation(); onExcuse(r); }}>${r.status === 'excused' ? 'إلغاء العذر' : 'بعذر'}</button>`}`} />`;
}

// ------------------------------------------------------------ درج الطالب (ملخص + إجراءات دون مغادرة الحصة)
export function StudentDrawer({ row, ctx, close }) {
  const [p, setP] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let on = true;
    if (row.student_id) rpc('student_profile', { p_student_id: row.student_id }).then((r) => on && setP(r)).catch(() => {});
    return () => { on = false; };
  }, []);
  const run = (fn) => async () => { setBusy(true); try { await fn(); close(true); } catch (e) { ctx.fail(e); setBusy(false); } };
  const cur = currency();
  const b = balanceInfo(p ? p.balance.balance : row.balance, cur);
  const a = row.status && ATT[row.status];
  const hasAtt = !!(row.attendance_id || row.itemId);
  const here = row.status === 'present' || row.status === 'late';
  const att = p ? (p.attendance.rows || []).slice(0, 4) : [];
  const scores = p ? (p.scores || []).slice(0, 3) : [];
  return html`<div class="sheet-body stack">
    <div class="row">
      <${Avatar} name=${row.name} photo=${row.photo_url} size="lg" />
      <div class="grow">
        <div class="h3">${row.name}</div>
        <div class="small muted"><span class="num ltr">${row.code}</span></div>
        <div class="row wrap" style="margin-top:6px">
          ${a ? html`<${Badge} kind=${a.kind}>${a.label}<//>` : html`<${Badge} kind="mute">لم يُسجَّل حضوره<//>`}
          ${row.homework && html`<${Badge} kind=${HW[row.homework].kind}>${HW[row.homework].full || HW[row.homework].label}<//>`}
          <${Badge} kind=${b.kind}>${b.label}<//>
        </div>
      </div>
    </div>
    ${ctx.open && !row.status && row.student_id && html`<${Button} variant="primary" size="lg" block icon="check" disabled=${busy} onClick=${run(() => ctx.checkinRow(row))}>تسجيل الحضور<//>`}
    ${hasAtt && html`<${Field} label="الواجب" group><${HomeworkButtons} value=${row.homework} disabled=${busy} onPick=${(k) => run(() => ctx.setHomework(row, k))()} /><//>`}
    ${row.attendance_id && html`<${Field} label="حالة الحضور" group><${Segmented} value=${row.status} onValue=${(v) => { if (v !== row.status) run(() => ctx.setStatus(row, v))(); }}
        options=${[{ value: 'present', label: 'حاضر' }, { value: 'late', label: 'متأخر' }, { value: 'absent', label: 'غائب' }, { value: 'excused', label: 'بعذر' }]} /><//>`}
    <div class="row wrap">
      ${ctx.canCollect && row.student_id && html`<${Button} variant="ok" icon="cash" disabled=${busy} onClick=${() => { close(true); ctx.collect(row); }}>تحصيل${b.owes ? ` ${b.short}` : ''}<//>`}
      ${row.student_id && html`<${Button} variant="ghost" icon="chat" onClick=${() => { close(true); openSendQueue({ studentIds: [row.student_id], pickKind: true }); }}>رسالة لولي الأمر<//>`}
      ${row.attendance_id && here && html`<${Button} variant="quiet" class="t-bad" disabled=${busy} onClick=${run(() => ctx.uncheck(row))}>تراجع عن الحضور<//>`}
    </div>
    ${!p && row.student_id ? html`<${Loading} />` : p && html`
      ${att.length > 0 && html`<div class="stack-sm"><div class="section-title"><span>آخر حصص</span></div><div class="card"><div class="list">
        ${att.map((x) => { const at = ATT[x.status]; return html`<${Item} key=${x.id} title=${dateShort(String(x.date).slice(0, 10))} sub=${x.group_name} end=${html`${x.homework && html`<${Badge} kind=${HW[x.homework].kind}>${HW[x.homework].label}<//>`}${at && html`<${Badge} kind=${at.kind}>${at.label}<//>`}`} />`; })}
      </div></div></div>`}
      ${scores.length > 0 && html`<div class="stack-sm"><div class="section-title"><span>آخر الدرجات</span></div><div class="card"><div class="list">
        ${scores.map((s) => html`<${Item} key=${s.assessment_id} title=${s.title} sub=${dateShort(String(s.held_on).slice(0, 10))}
          end=${s.absent ? html`<${Badge} kind="bad">غائب<//>` : html`<span class="num strong">${num(s.score, 2)}<span class="faint"> / ${num(s.total, 2)}</span></span>`} />`)}
      </div></div></div>`}`}
  </div>
  <div class="sheet-foot"><a class="btn ghost" href=${href(`/students/${row.student_id}`)}>الملف الكامل</a><${Button} variant="primary" onClick=${() => close(undefined)}>تم<//></div>`;
}

// ------------------------------------------------------------ تسجيل طالب جديد داخل الحصة
export function QuickRegister({ session, code: code0 = '', close }) {
  const fixed = !!code0;
  const [f, setF] = useState({ name: '', student_phone: '', father_phone: '', mother_phone: '', code: code0 });
  const [primary, setPrimary] = useState('father');
  const touched = useRef(false);
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const check = useCardCheck(fixed ? '' : f.code);
  useEffect(() => {
    if (touched.current) return;
    if (!f.father_phone && f.mother_phone) setPrimary('mother'); else if (f.father_phone) setPrimary('father');
  }, [f.father_phone, f.mother_phone]);
  const up = (k) => (v) => { setF((s) => ({ ...s, [k]: v })); setErrs((e) => ({ ...e, [k === 'name' ? 'name' : k === 'code' ? 'code' : 'phones']: '' })); };
  const save = async () => {
    const name = f.name.trim();
    const sp = cleanPhone(f.student_phone), fp = cleanPhone(f.father_phone), mp = cleanPhone(f.mother_phone);
    const code = toLatin(f.code).trim();
    const e = {};
    if (name.length < 2) e.name = 'اكتب اسم الطالب.';
    if (!sp && !fp && !mp) e.phones = 'اكتب رقم هاتف واحدًا على الأقل (الطالب أو الأب أو الأم).';
    else if ([sp, fp, mp].some((v) => v && !phoneValid(v))) e.phones = 'رقم الهاتف غير صحيح. تأكد من الأرقام.';
    if (code.length < 3) e.code = 'امسح الكارت أو اكتب الكود المطبوع عليه.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      if (!fixed && !check.ready) {
        const c = await rpc('check_card', { p_code: code });
        if (c.state !== 'new') { setErrs({ code: c.message }); return; }
      }
      const args = { p_center_id: session.center_id, p_group_id: session.group_id, p_name: name, p_code: code, p_primary: primary };
      if (sp) args.p_student_phone = sp;
      if (fp) args.p_father_phone = fp;
      if (mp) args.p_mother_phone = mp;
      const r = await rpc('register_student', args);
      toast.ok(`تم تسجيل ${r.name}`);
      close(r);
    } catch (err) {
      const c = err && err.code, m = err && err.message;
      if (c === 'invalid_name') setErrs({ name: m });
      else if (c === 'invalid_phone' || c === 'phone_required') setErrs({ phones: m });
      else if (c === 'code_used' || c === 'code_unknown' || c === 'code_required') setErrs({ code: m });
      else setErrs({ general: m || 'تعذّر التسجيل. حاول مرة أخرى.' });
    } finally { setBusy(false); }
  };
  const onEnter = (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
  return html`<div class="sheet-body stack">
      ${errs.general && html`<${Callout} kind="bad">${errs.general}<//>`}
      <div class="ses-codebox"><span class="small muted">السنتر والمجموعة</span><b>${session.center_name} — ${session.group_name}</b></div>
      <${Field} label="اسم الطالب" required error=${errs.name}><${Input} value=${f.name} onValue=${up('name')} onKeyDown=${onEnter} autofocus placeholder="الاسم الثلاثي" /><//>
      <${Field} label="رقم الطالب"><${Input} digits ltr inputMode="tel" value=${f.student_phone} onValue=${up('student_phone')} onKeyDown=${onEnter} placeholder="اختياري" /><//>
      <${Field} label="رقم الأب"><${Input} digits ltr inputMode="tel" value=${f.father_phone} onValue=${up('father_phone')} onKeyDown=${onEnter} placeholder="01xxxxxxxxx" /><//>
      <${Field} label="رقم الأم" error=${errs.phones}><${Input} digits ltr inputMode="tel" value=${f.mother_phone} onValue=${up('mother_phone')} onKeyDown=${onEnter} placeholder="01xxxxxxxxx" /><//>
      <${Field} label="ولي الأمر الذي تصله الرسائل" group><${Segmented} value=${primary} onValue=${(v) => { touched.current = true; setPrimary(v); }} options=${[{ value: 'father', label: 'الأب' }, { value: 'mother', label: 'الأم' }]} /><//>
      ${fixed ? html`<div class="ses-codebox"><span class="small muted">كود الكارت</span><b class="num ltr">${code0}</b></div>`
        : html`<${CardInput} code=${f.code} onCode=${up('code')} onEnter=${save} error=${errs.code} check=${check} />`}
    </div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close(undefined)}>إلغاء<//><${Button} variant="primary" busy=${busy} onClick=${save}>تسجيل وحضور<//></div>`;
}

// ------------------------------------------------------------ قائمة إجراءات الحصة «⋯»
export function HeaderMenu({ items, close }) {
  return html`<div class="sheet-body"><div class="list">
    ${items.filter(Boolean).map((it) => html`<${Item} key=${it.label} class=${it.danger ? 't-bad' : ''} lead=${html`<span class="set-ico"><${Icon} name=${it.icon} size=${20} /></span>`}
      title=${it.label} sub=${it.sub} onClick=${() => { close(undefined); it.run(); }} />`)}
  </div></div>`;
}
