// الإيصال: ورقة نظيفة للطباعة (A6 أو طابعة حرارية 80مم)، إرسال نصه لولي الأمر عبر واتساب، وإلغاؤه بسبب.
import { html, useState } from '../lib/kit.js';
import { PageHead, Button, Callout, ErrorBox, SkeletonList, Icon, Money, toast, showError, useAsync } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp, isOwner } from '../lib/store.js';
import { href, navigate } from '../lib/router.js';
import { dateFull, dateNum, timeOfTs, money, phoneFmt, waLink } from '../lib/fmt.js';
import { PAY_METHOD } from '../lib/labels.js';
import { voidPaymentFlow } from './payments.js';

const WINDOW_MS = 15 * 60 * 1000;
// رقم ولي الأمر الأساسي، وإلا أول رقم متاح
export function guardianPhone(s) {
  if (!s) return '';
  const by = { father: s.father_phone, mother: s.mother_phone, student: s.student_phone };
  return by[s.primary_guardian] || s.father_phone || s.mother_phone || s.student_phone || '';
}

// زر واتساب: يجلب ملف الطالب مسبقًا ليكون فتح الرابط داخل حدث النقر مباشرة (وإلا تمنعه النوافذ المنبثقة)
function WhatsAppButton({ r }) {
  const prof = useAsync(() => rpc('student_profile', { p_student_id: r.student.id }), [r.student.id]);
  const phone = guardianPhone(prof.data && prof.data.student);
  const cur = r.org && r.org.currency;
  const bal = Number(r.balance_now);
  const text = [
    r.org && r.org.name, `إيصال استلام رقم ${r.receipt_no}`, `الطالب: ${r.student.name}`, `المبلغ: ${money(r.amount, cur)}`, `التاريخ: ${dateNum(r.paid_on)}`,
    bal > 0.004 ? `المتبقي على الطالب: ${money(bal, cur)}` : bal < -0.004 ? `رصيد للطالب: ${money(-bal, cur)}` : 'لا يوجد متبقٍ — شكرًا لكم',
  ].filter(Boolean).join('\n');
  const click = () => {
    if (!phone) return toast.warn('لا يوجد رقم هاتف لولي الأمر. أضفه من ملف الطالب ثم أعد المحاولة.');
    window.open(waLink(phone, text), '_blank', 'noopener');
  };
  return html`<${Button} variant="ghost" icon="send" disabled=${prof.loading} onClick=${click}>إرسال لولي الأمر${phone ? '' : ' (لا يوجد رقم)'}<//>`;
}

export default function Receipt({ params }) {
  const id = params.id;
  const owner = isOwner();
  const meName = useApp((s) => s.me && s.me.staff && s.me.staff.name);
  const { data: r, error, loading, reload, refresh } = useAsync(() => rpc('receipt_data', { p_payment_id: id }), [id]);
  const [busy, setBusy] = useState(false);

  const head = html`<div class="no-print"><${PageHead} title=${r ? `إيصال رقم ${r.receipt_no}` : 'إيصال'} back backTo="/accounts/payments" /></div>`;
  if (loading) return html`<div class="page">${head}<${SkeletonList} rows=${4} /></div>`;
  if (error) return html`<div class="page">${head}<${ErrorBox} error=${error} onRetry=${reload} /></div>`;

  const cur = r.org && r.org.currency;
  const bal = Number(r.balance_now);
  const voidable = !r.voided && (owner || (r.collected_by && r.collected_by === meName && Date.now() - Date.parse(r.created_at) < WINDOW_MS));
  const doVoid = async () => {
    setBusy(true);
    try { const res = await voidPaymentFlow({ id, receipt_no: r.receipt_no }); if (res) refresh(); } finally { setBusy(false); }
  };
  const phones = r.org && r.org.phones;

  return html`<div class="page rcp-page">
    ${head}
    ${r.voided && html`<div class="no-print"><${Callout} kind="bad">هذا الإيصال ملغي وغير محسوب في المحصَّل. المبلغ عاد إلى ما على الطالب.<//></div>`}
    <article class=${`rcp ${r.voided ? 'voided' : ''}`} aria-label=${`إيصال رقم ${r.receipt_no}`}>
      ${r.voided && html`<div class="rcp-stamp" aria-hidden="true">ملغي</div>`}
      <header class="rcp-head">
        ${r.org && r.org.logo_url && html`<img class="rcp-logo" src=${r.org.logo_url} alt="" />`}
        <div class="rcp-org">${r.org ? r.org.name : ''}</div>
        ${r.org && r.org.subject && html`<div class="rcp-sub">${r.org.subject}</div>`}
        ${phones && phones.length > 0 && html`<div class="rcp-phones num ltr">${[].concat(phones).map(phoneFmt).join('  •  ')}</div>`}
      </header>
      <div class="rcp-title"><span>إيصال استلام</span><span class="num">رقم ${r.receipt_no}</span></div>
      <dl class="rcp-rows">
        <div><dt>التاريخ</dt><dd>${dateFull(r.paid_on)} — <span class="num">${timeOfTs(r.created_at)}</span></dd></div>
        <div><dt>الطالب</dt><dd>${r.student.name} <span class="num ltr rcp-code">${r.student.code}</span></dd></div>
        ${r.center && html`<div><dt>السنتر</dt><dd>${r.center}</dd></div>`}
        <div><dt>طريقة الدفع</dt><dd>${PAY_METHOD[r.method] || r.method}</dd></div>
        ${r.note && html`<div><dt>ملاحظة</dt><dd>${r.note}</dd></div>`}
      </dl>
      <div class="rcp-amount"><span>المبلغ المستلَم</span><b><${Money} value=${r.amount} cur=${cur} /></b></div>
      <div class="rcp-balance">${bal > 0.004 ? html`المتبقي على الطالب: <b class="num">${money(bal, cur)}</b>` : bal < -0.004 ? html`رصيد للطالب: <b class="num">${money(-bal, cur)}</b>` : 'لا يوجد متبقٍ على الطالب'}</div>
      <footer class="rcp-foot">${r.collected_by ? `المُحصِّل: ${r.collected_by}` : ''}<span class="rcp-thanks">شكرًا لكم</span></footer>
    </article>

    <div class="rcp-actions no-print">
      <${Button} variant="primary" icon="print" onClick=${() => window.print()}>طباعة<//>
      ${!r.voided && html`<${WhatsAppButton} r=${r} />`}
      <${Button} variant="ghost" icon="user" onClick=${() => navigate(`/students/${r.student.id}`)}>ملف الطالب<//>
      ${voidable && html`<${Button} variant="ghost" icon="x-circle" busy=${busy} class="rcp-void" onClick=${doVoid}>إلغاء الإيصال<//>`}
    </div>
  </div>`;
}
