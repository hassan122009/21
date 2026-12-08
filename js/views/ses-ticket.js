// بطاقة نتيجة المسح (قلب شاشة الحصة): شريط حالة مشبع، صورة كبيرة للتحقق من الهوية، الاسم بخط كبير،
// أزرار الواجب 1·2·3، التحصيل، والتأكيد/التسجيل حسب نوع النتيجة. بلا ألوان ثابتة — متغيرات التصميم فقط.
import { html } from '../lib/kit.js';
import { Button, Icon, Badge, Avatar } from '../lib/ui.js';
import { balanceInfo, HW } from '../lib/labels.js';
import { timeOfTs, dateShort, money } from '../lib/fmt.js';
import { currency } from '../lib/store.js';

const BAND_ICON = { green: 'check-circle', yellow: 'alert', red: 'x-circle' };
const TITLE = {
  duplicate: 'سُجّل حضوره من قبل', needs_confirm: 'يحتاج تأكيدك', unregistered: 'كارت غير مسجَّل', void_card: 'كارت ملغى',
  unknown_code: 'كارت غير معروف', session_closed: 'الحصة مغلقة', session_cancelled: 'الحصة ملغاة', student_not_found: 'طالب غير موجود',
  no_input: 'لم يُدخَل كود', queued: 'محفوظ على الجهاز',
};
export const HW_KEYS = [['complete', '1'], ['partial', '2'], ['none', '3']];

export function bandTitle(t) {
  if (t.result === 'ok') return t.late ? 'حاضر — متأخر' : 'تم تسجيل الحضور';
  return TITLE[t.result] || t.message || 'تنبيه';
}
// تلخيص سطر واحد للتذكرة السابقة
export function summarize(t) {
  return { level: t.level, name: (t.student && t.student.name) || (t.code ? `كود ${t.code}` : ''), state: bandTitle(t), homework: t.homework || null, at: Date.now() };
}

export function HomeworkButtons({ value, onPick, disabled, small }) {
  return html`<div class=${`ses-hw ${small ? 'sm' : ''}`} role="group" aria-label="الواجب">
    ${HW_KEYS.map(([k, key]) => html`<button type="button" key=${k} class=${`ses-hwb ${k} ${value === k ? 'on' : ''}`} disabled=${disabled} aria-pressed=${value === k} onClick=${() => onPick(k)}>
      ${!small && html`<kbd>${key}</kbd>`}<span>${HW[k].label}</span></button>`)}
  </div>`;
}

export function Idle() {
  return html`<div class="ses-idle">
    <span class="ses-idle-ico"><${Icon} name="scan" size=${34} /></span>
    <div class="ses-idle-t">
      <div class="h3">امسح الكارت أو اكتب الكود أو الاسم</div>
      <div class="small muted">ستظهر هنا نتيجة كل كارت: لون الشريط يخبرك هل تكمل أم تتوقف.</div>
    </div>
  </div>`;
}

export function LastLine({ l, onCollect }) {
  const hw = l.homework && HW[l.homework];
  return html`<div class=${`ses-last ${l.level}`} aria-label="آخر عملية">
    <${Icon} name=${BAND_ICON[l.level] || 'info'} size=${20} />
    <span class="ses-last-name ellipsis">${l.name}</span>
    <span class="small muted">${l.state}</span>
    ${hw && html`<${Badge} kind=${hw.kind}>${hw.label}<//>`}
    ${onCollect && html`<${Button} variant="ghost" size="sm" icon="cash" onClick=${onCollect}>تحصيل<//>`}
  </div>`;
}

export function Ticket({ t, ctx }) {
  const st = t.student;
  const r = t.result;
  const hasAtt = r === 'ok' || r === 'duplicate' || r === 'queued';
  const b = t.balance === null || t.balance === undefined ? null : balanceInfo(t.balance, currency());
  const lh = t.lastHomework && HW[t.lastHomework.status];
  const at = t.attendance && t.attendance.scanned_at;
  return html`<section class=${`ses-ticket ${t.level}`} role="status" aria-live="assertive" key=${t.key}>
    <div class="ses-band">
      <${Icon} name=${BAND_ICON[t.level] || 'info'} size=${34} />
      <div class="grow"><div class="ses-band-t">${bandTitle(t)}</div>${r !== 'ok' && t.message && html`<div class="ses-band-s">${t.message}</div>`}</div>
      ${at && html`<span class="ses-band-time num">${timeOfTs(at)}</span>`}
    </div>
    ${(st || t.code) && html`<div class="ses-who">
      ${st ? html`<${Avatar} name=${st.name} photo=${st.photo_url} size="xl" />` : html`<span class="avatar xl"><${Icon} name="card" size=${40} /></span>`}
      <div class="ses-who-main">
        <div class="ses-name">${st ? st.name : html`<span class="num ltr">${t.code}</span>`}</div>
        ${st && html`<div class="small muted"><span class="num ltr">${st.code}</span>${t.group ? ` — ${t.group.name}` : ''}</div>`}
        ${!st && r === 'void_card' && t.studentName && html`<div class="small muted">كارت ${t.studentName}</div>`}
        <div class="row wrap ses-chips">
          ${b && html`<${Badge} kind=${b.kind}>${b.label}<//>`}
          ${lh && html`<${Badge} kind="mute">آخر واجب: ${lh.label}${t.lastHomework.date ? ` (${dateShort(t.lastHomework.date)})` : ''}<//>`}
          ${t.billed > 0 && html`<${Badge} kind="brand">استُحق ${money(t.billed, currency())}<//>`}
        </div>
      </div>
    </div>`}
    ${t.warnings && t.warnings.length > 0 && html`<ul class="ses-warns">${t.warnings.map((w, i) => html`<li key=${i}><${Icon} name="alert" size=${16} />${typeof w === 'string' ? w : w.message}</li>`)}</ul>`}
    ${r === 'void_card' && t.currentCode && html`<div class="ses-note">كارت الطالب الحالي: <b class="num ltr">${t.currentCode}</b></div>`}
    ${r === 'unregistered' && html`<div class="ses-note">الكود <b class="num ltr">${t.code}</b> مطبوع لكن غير مرتبط بأي طالب.</div>`}

    <div class="ses-actions">
      ${hasAtt && html`<${HomeworkButtons} value=${t.homework} onPick=${ctx.onHomework} disabled=${t.hwBusy} />`}
      ${hasAtt && ctx.canCollect && r !== 'queued' && st && html`<${Button} variant="ok" icon="cash" onClick=${ctx.onCollect}><kbd class="kbd">C</kbd>تحصيل${b && b.owes ? ` ${b.short}` : ''}<//>`}
      ${r === 'needs_confirm' && html`<div class="row"><${Button} variant="primary" size="lg" class="grow" onClick=${ctx.onConfirm}>تأكيد التسجيل<//><${Button} variant="ghost" size="lg" onClick=${ctx.onDismiss}>إلغاء<//></div>`}
      ${r === 'unregistered' && html`<div class="row"><${Button} variant="primary" size="lg" class="grow" icon="user-plus" onClick=${ctx.onRegister}>تسجيل طالب بهذا الكارت<//><${Button} variant="ghost" size="lg" onClick=${ctx.onDismiss}>إلغاء<//></div>`}
      ${r === 'void_card' && t.currentCode && html`<${Button} variant="primary" onClick=${ctx.onUseCode}>تسجيل الحضور بالكارت الحالي<//>`}
      ${r === 'session_closed' && ctx.onReopen && html`<${Button} variant="primary" onClick=${ctx.onReopen}>إعادة فتح الحصة<//>`}
      ${(hasAtt || ['void_card', 'unknown_code', 'session_closed', 'session_cancelled', 'student_not_found', 'no_input'].includes(r)) && html`<${Button} variant="quiet" size="sm" onClick=${ctx.onDismiss}>إخفاء<//>`}
    </div>
  </section>`;
}
