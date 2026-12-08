// طابور الرسائل لأولياء الأمور عبر روابط واتساب: يبني الرسالة من القالب والمتغيرات، يفتح واتساب برسالة جاهزة، ويسجّل "أُرسل".
//   openSendQueue({ kind:'grade', ref: assessmentId, studentIds:[…], params:{} })      ← قالب بنوع محدد
//   openSendQueue({ studentIds:[id], pickKind:true })                                  ← المستخدم يختار القالب (من ملف الطالب)
// kind ∈ welcome | absent | late_payment | grade | monthly | schedule_change | homework   (القوالب من get_config().templates)
import { html, useState, useEffect, useMemo } from './kit.js';
import { rpc } from './api.js';
import { rpcOrQueue } from './queue.js';
import { app } from './store.js';
import { openSheet, Icon, Button, Avatar, Badge, Select, Textarea, Field, Spinner, Empty, toast } from './ui.js';
import { waLink, renderTemplate, phoneFmt, num } from './fmt.js';

export const portalUrl = () => window.PLATFORM_CONFIG?.portalUrl || new URL('portal.html', location.href.split('#')[0]).href;
const WHO = { father: 'الأب', mother: 'الأم', student: 'الطالب' };

function SendQueue({ kind: kind0, ref, studentIds, params, pickKind, close }) {
  const templates = app.get().config?.templates || [];
  const kinds = useMemo(() => templates.map((t) => ({ value: t.kind, label: t.name })), [templates]);
  const [kind, setKind] = useState(kind0 || kinds[0]?.value || 'custom');
  const tpl = templates.find((t) => t.kind === kind);
  const [body, setBody] = useState(tpl?.body || '');
  const [items, setItems] = useState(null);
  const [err, setErr] = useState(null);
  const [done, setDone] = useState({}); // student_id → true (أُرسل)
  const [editing, setEditing] = useState(false);

  useEffect(() => { setBody((templates.find((t) => t.kind === kind) || {}).body || ''); }, [kind]);
  useEffect(() => {
    let on = true;
    setItems(null); setErr(null);
    rpc('build_queue', { p_kind: kind, p_ref: ref || null, p_student_ids: studentIds, p_params: { portal_url: portalUrl(), ...(params || {}) } })
      .then((r) => { if (on) { setItems(r); setDone(Object.fromEntries(r.filter((x) => x.sent).map((x) => [x.student_id, true]))); } })
      .catch((e) => on && setErr(e));
    return () => { on = false; };
  }, [kind, ref, studentIds.join(',')]);

  const total = items ? items.filter((i) => i.to_phone).length : 0;
  const sentCount = items ? items.filter((i) => i.to_phone && done[i.student_id]).length : 0;
  const next = items && items.find((i) => i.to_phone && !done[i.student_id]);

  const send = (item) => {
    const text = renderTemplate(body, item.vars);
    window.open(waLink(item.to_phone, text), '_blank', 'noopener'); // يجب أن يكون داخل حدث النقر مباشرة
    setDone((d) => ({ ...d, [item.student_id]: true }));
    rpcOrQueue('log_message', { p_student_id: item.student_id, p_kind: kind, p_ref: ref || null, p_to: item.to_phone, p_body: text }, `سجل رسالة ${item.name}`)
      .catch((e) => toast.error(e.message));
  };
  const preview = items && items[0] ? renderTemplate(body, items[0].vars) : '';

  return html`<div class="sheet-body">
    <div class="stack">
      ${(pickKind || kinds.filter((k) => k.value === kind).length === 0) && html`<${Field} label="نوع الرسالة"><${Select} value=${kind} onValue=${setKind} options=${kinds} /><//>`}
      ${items && html`<div class="panel stack-sm">
        <div class="row between"><span class="small strong">معاينة الرسالة${items.length > 1 ? ' (أول طالب)' : ''}</span>
          <${Button} variant="quiet" size="sm" icon="edit" onClick=${() => setEditing(!editing)}>${editing ? 'إخفاء' : 'تعديل النص'}<//></div>
        ${editing ? html`<${Textarea} value=${body} onValue=${setBody} rows="7" /><div class="tiny faint">المتغيرات بين أقواس مثل {اسم_الطالب}. التعديل هنا لهذه الدفعة فقط؛ لتغيير القالب نفسه: المزيد ← الإعدادات ← قوالب الرسائل.</div>`
          : html`<div class="small" style="white-space:pre-line;line-height:1.7">${preview}</div>`}
      </div>`}
      ${err && html`<div class="callout bad"><${Icon} name="alert" />${err.message}</div>`}
      ${!items && !err && html`<div class="loading-center"><${Spinner} /></div>`}
      ${items && items.length === 0 && html`<${Empty} icon="user" title="لا يوجد طلاب" hint="لا يوجد طلاب مسموح لك بالتواصل معهم في هذه القائمة." />`}
      ${items && items.length > 0 && html`
        <div class="row between small"><span class="strong">تم إرسال <span class="num">${num(sentCount, 0)}</span> من <span class="num">${num(total, 0)}</span></span>
          ${items.some((i) => !i.to_phone) && html`<${Badge} kind="warn">${items.filter((i) => !i.to_phone).length} بلا رقم<//>`}</div>
        <div class="card"><div class="list">${items.map((it) => html`
          <div class="item" key=${it.student_id}>
            <${Avatar} name=${it.name} size="sm" />
            <div class="item-main"><div class="item-title">${it.name}</div>
              <div class="item-sub">${it.to_phone ? html`${WHO[it.guardian] || ''} · <span class="num ltr">${phoneFmt(it.to_phone)}</span>` : 'لا يوجد رقم هاتف مسجّل'}</div></div>
            <div class="item-end">${!it.to_phone ? html`<${Badge} kind="bad">بلا رقم<//>`
              : done[it.student_id] ? html`<${Badge} kind="ok">أُرسل<//><${Button} variant="quiet" size="sm" onClick=${() => send(it)}>إعادة<//>`
              : html`<${Button} variant="primary" size="sm" icon="chat" onClick=${() => send(it)}>واتساب<//>`}</div>
          </div>`)}</div></div>`}
    </div>
  </div>
  <div class="sheet-foot">
    <${Button} variant="ghost" onClick=${() => close(sentCount)}>تم<//>
    ${items && items.length > 1 && html`<${Button} variant="primary" icon="send" disabled=${!next} onClick=${() => next && send(next)}>${next ? `التالي: ${next.name.split(' ')[0]}` : 'اكتمل الإرسال'}<//>`}
  </div>`;
}

// يعيد عدد من أُرسلت لهم الرسالة خلال هذه النافذة
export function openSendQueue({ kind, ref, studentIds, params, pickKind = false, title }) {
  return openSheet(SendQueue, { title: title || 'إرسال لأولياء الأمور', size: 'lg', props: { kind, ref, studentIds: studentIds || [], params, pickKind } });
}
