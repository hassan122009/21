// نافذة تحصيل مبلغ من طالب (من ملف الطالب أو وضع الحصة أو قائمة المتأخرين)
//   const r = await openCollect({ student: { id, name, code }, balance: 480, sessionId });  → { payment_id, receipt_no, balance_after, … } أو { queued:true } أو undefined
import { html, useState, useRef } from './kit.js';
import { rpcOrQueue } from './queue.js';
import { canCollect } from './store.js';
import { openSheet, Button, Field, Input, Avatar, Icon, Money, Chips, toast, showError } from './ui.js';
import { uuid, num } from './fmt.js';
import { navigate } from './router.js';
import { beep } from './sound.js';

function CollectView({ student, balance, sessionId, close }) {
  const due = Math.max(0, Number(balance) || 0);
  const [amount, setAmount] = useState(due > 0 ? String(due) : '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const clientId = useRef(uuid()); // ثابت لهذه النافذة: إعادة المحاولة لا تحصّل مرتين
  const val = Number(amount);
  const valid = Number.isFinite(val) && val > 0;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const r = await rpcOrQueue('collect_payment', { p_student_id: student.id, p_amount: val, p_session_id: sessionId || null, p_client_id: clientId.current, p_note: note.trim() || null }, `تحصيل ${num(val)} من ${student.name}`);
      if (r.queued) { toast.warn('لا يوجد اتصال — حُفظ التحصيل على الجهاز وسيُرسل تلقائيًا.'); return close({ queued: true, amount: val }); }
      beep('ok');
      setResult(r.data);
    } catch (e) { showError(e); } finally { setBusy(false); }
  };

  if (!canCollect()) return html`<div class="sheet-body"><div class="callout warn"><${Icon} name="lock" />ليس لديك صلاحية التحصيل. اطلب من المعلم تفعيلها لحسابك.</div></div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close()}>إغلاق<//></div>`;

  if (result) return html`<div class="sheet-body"><div class="stack" style="align-items:center;text-align:center;padding:12px 0">
      <div style="width:68px;height:68px;border-radius:50%;background:var(--ok-soft);color:var(--ok);display:grid;place-items:center"><${Icon} name="check" size=${36} /></div>
      <div class="h2">تم تحصيل <${Money} value=${result.amount} /></div>
      <div class="muted">إيصال رقم <span class="num strong">${result.receipt_no}</span> · ${student.name}</div>
      <div class="panel" style="width:100%"><div class="row between"><span class="muted">المتبقي على الطالب</span><span class="strong"><${Money} value=${result.balance_after} kind=${Number(result.balance_after) > 0 ? 'bad' : 'ok'} /></span></div></div>
      ${result.duplicate && html`<div class="callout warn" style="width:100%">هذه العملية سُجّلت من قبل؛ لم يُحصَّل المبلغ مرة ثانية.</div>`}
    </div></div>
    <div class="sheet-foot"><${Button} variant="ghost" icon="receipt" onClick=${() => { close(result); navigate(`/receipt/${result.payment_id}`); }}>الإيصال<//>
      <${Button} variant="primary" onClick=${() => close(result)}>تم<//></div>`;

  const quick = [];
  if (due > 0) { quick.push({ value: String(due), label: `كامل المتبقي ${num(due)}` }); if (due >= 20) quick.push({ value: String(Math.round(due / 2)), label: `النصف ${num(Math.round(due / 2))}` }); }
  [50, 100, 200].filter((n) => n !== due && n < due * 1.01 || due === 0).forEach((n) => quick.push({ value: String(n), label: String(n) }));
  return html`<div class="sheet-body"><div class="stack">
      <div class="row"><${Avatar} name=${student.name} /><div class="grow"><div class="strong">${student.name}</div><div class="small muted">كود <span class="num ltr">${student.code || ''}</span></div></div>
        <div style="text-align:end"><div class="tiny faint">المتبقي</div><div class="strong"><${Money} value=${due} kind=${due > 0 ? 'bad' : 'ok'} /></div></div></div>
      <${Field} label="المبلغ المحصَّل"><${Input} big digits inputMode="decimal" value=${amount} onValue=${setAmount} placeholder="0" autofocus onFocus=${(e) => e.target.select()} onKeyDown=${(e) => e.key === 'Enter' && submit()} /><//>
      ${quick.length > 0 && html`<${Chips} value=${amount} onValue=${setAmount} options=${quick} />`}
      <${Field} label="ملاحظة (اختياري)"><${Input} value=${note} onValue=${setNote} placeholder="مثال: دفعة من حساب شهر ديسمبر" maxLength="200" /><//>
    </div></div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close()}>إلغاء<//><${Button} variant="ok" busy=${busy} disabled=${!valid} icon="cash" onClick=${submit}>${valid ? `تحصيل ${num(val)}` : 'تحصيل'}<//></div>`;
}
export function openCollect({ student, balance, sessionId }) {
  return openSheet(CollectView, { title: 'تحصيل مبلغ', size: 'sm', props: { student, balance, sessionId } });
}
