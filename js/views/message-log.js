// سجل الرسائل المرسلة لأولياء الأمور (واتساب): فلتر بالنوع أو بالطالب، فتح واتساب من جديد، نسخ النص.
import { html, useState } from '../lib/kit.js';
import { PageHead, Button, Chips, Badge, Empty, ErrorBox, SkeletonList, Icon, toast, useAsync } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { href } from '../lib/router.js';
import { MSG_KIND } from '../lib/labels.js';
import { ago, phoneFmt, waLink } from '../lib/fmt.js';

function Msg({ m }) {
  const [open, setOpen] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(m.body || ''); toast.ok('تم نسخ النص'); } catch { toast.warn('تعذّر النسخ.'); } };
  return html`<div class="item msg-item">
    <div class="item-main">
      <div class="row between wrap">
        <a class="item-title" href=${href(`/students/${m.student_id}`)}>${m.student_name}</a>
        <span class="small muted">${ago(m.created_at)}</span>
      </div>
      <div class="row wrap small"><${Badge} kind="brand">${MSG_KIND[m.kind] || m.kind}<//>${m.status && m.status !== 'sent' && html`<${Badge} kind="warn">${m.status}<//>`}
        ${m.to_phone && html`<span class="num ltr muted">${phoneFmt(m.to_phone)}</span>`}${m.sent_by_name && html`<span class="muted">— ${m.sent_by_name}</span>`}</div>
      <button type="button" class=${`msg-body ${open ? 'open' : ''}`} aria-expanded=${open} onClick=${() => setOpen(!open)}>${m.body}</button>
      <div class="row wrap">
        ${m.to_phone && html`<a class="btn ghost sm" href=${waLink(m.to_phone, m.body)} target="_blank" rel="noopener"><${Icon} name="chat" size=${18} />فتح واتساب</a>`}
        <${Button} variant="quiet" size="sm" icon="copy" onClick=${copy}>نسخ النص<//>
      </div>
    </div>
  </div>`;
}

export default function MessageLog({ query }) {
  const sid = (query && query.student) || '';
  const [kind, setKind] = useState((query && query.kind) || '');
  const [limit, setLimit] = useState(100);
  const { data, error, loading, reload } = useAsync(() => {
    const a = { p_limit: limit };
    if (sid) a.p_student_id = sid;
    if (kind) a.p_kind = kind;
    return rpc('message_history', a);
  }, [sid, kind, limit]);
  const rows = data || [];
  const kinds = [{ value: '', label: 'الكل' }, ...Object.entries(MSG_KIND).map(([value, label]) => ({ value, label }))];
  const who = sid && rows[0] ? rows[0].student_name : '';

  return html`<div class="page">
    <${PageHead} title="سجل الرسائل" back backTo=${sid ? `/students/${sid}` : '/more'} sub=${who ? `رسائل ${who}` : undefined}
      actions=${sid && html`<a class="btn ghost sm" href=${href('/more/messages')}>كل الرسائل</a>`} />
    <div class="stack">
      <${Chips} scroll value=${kind} onValue=${(v) => { setKind(v); setLimit(100); }} options=${kinds} />
      ${loading ? html`<${SkeletonList} rows=${5} />`
        : error ? html`<${ErrorBox} error=${error} onRetry=${reload} />`
        : rows.length === 0 ? html`<${Empty} icon="chat" title="لا توجد رسائل" hint="ستظهر هنا الرسائل التي ترسلها لأولياء الأمور من التطبيق." />`
        : html`<div class="card"><div class="list">${rows.map((m) => html`<${Msg} key=${m.id} m=${m} />`)}</div></div>
            ${rows.length >= limit && limit < 500 && html`<div class="stu-more"><${Button} variant="ghost" onClick=${() => setLimit(limit + 100)}>عرض المزيد<//></div>`}`}
    </div>
  </div>`;
}
