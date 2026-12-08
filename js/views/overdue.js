// المتأخرون: كل من عليه مستحق، مرتبين بالمبلغ، بفلاتر (سنتر/مجموعة/حد أدنى/بحث) وتحصيل وتذكير بنقرة،
// و«تذكير الجميع» يفتح طابور واتساب واحدًا للقائمة المُفلترة.
import { html, useState, useMemo } from '../lib/kit.js';
import { PageHead, Button, Badge, Select, Chips, SearchBox, Empty, ErrorBox, SkeletonList, Icon, Avatar, Money, useAsync, useLiveRefresh } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp } from '../lib/store.js';
import { href } from '../lib/router.js';
import { openCollect } from '../lib/collect.js';
import { openSendQueue } from '../lib/messages.js';
import { ago, num, toLatin } from '../lib/fmt.js';
import { STUDENT_STATUS } from '../lib/labels.js';

const MINS = [{ value: '0', label: 'الكل' }, { value: '100', label: 'من 100' }, { value: '250', label: 'من 250' }, { value: '500', label: 'من 500' }, { value: '1000', label: 'من 1000' }];
const PAGE = 50;

function OverdueRow({ r, onCollect, onRemind }) {
  const st = r.status && r.status !== 'active' ? STUDENT_STATUS[r.status] : null;
  return html`<div class="ovd-row">
    <a class="ovd-main" href=${href(`/students/${r.student_id}`)} aria-label=${`${r.name} — ملف الطالب`}>
      <${Avatar} name=${r.name} />
      <span class="ovd-who">
        <span class="ovd-name"><b>${r.name}</b>${st ? html` <${Badge} kind=${st.kind}>${st.label}<//>` : ''}</span>
        <span class="small muted"><span class="num ltr">${r.code}</span>${r.groups ? ` — ${r.groups}` : ''}</span>
        <span class="tiny faint">${r.last_payment_at ? `آخر دفعة ${ago(r.last_payment_at)}` : 'لم يدفع أي مبلغ بعد'}</span>
      </span>
    </a>
    <div class="ovd-side">
      <span class="ovd-amt"><${Money} value=${r.balance} kind="bad" /></span>
      <span class="ovd-btns">
        <${Button} variant="ok" size="sm" icon="cash" onClick=${() => onCollect(r)}>تحصيل<//>
        <${Button} variant="ghost" size="sm" iconOnly icon="chat" aria-label=${`تذكير ${r.name}`} onClick=${() => onRemind(r)} />
      </span>
    </div>
  </div>`;
}

export default function Overdue() {
  const globalCenter = useApp((s) => s.centerId);
  const config = useApp((s) => s.config) || {};
  const centers = (config.centers || []).filter((c) => c.active !== false);
  const [centerSel, setCenterSel] = useState('');
  const center = centerSel || globalCenter || '';
  const [groupId, setGroupId] = useState('');
  const [min, setMin] = useState('0');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const groups = useMemo(() => (config.groups || []).filter((g) => !g.archived_at && (!center || g.center_id === center)), [config.groups, center]);
  const gid = groups.some((g) => g.id === groupId) ? groupId : '';

  const { data, error, loading, reload, refresh } = useAsync(() => rpc('overdue_list', {
    ...(center ? { p_center_id: center } : {}), ...(gid ? { p_group_id: gid } : {}), ...(Number(min) > 0 ? { p_min: Number(min) } : {}), p_limit: 2000,
  }), [center, gid, min]);
  useLiveRefresh(refresh, { tables: ['payments'] });

  const all = (data && data.rows) || [];
  const rows = useMemo(() => {
    const t = toLatin(q).trim().toLowerCase();
    if (!t) return all;
    return all.filter((r) => `${r.name} ${r.code} ${r.father_phone || ''} ${r.mother_phone || ''} ${r.student_phone || ''}`.toLowerCase().includes(t));
  }, [all, q]);
  const total = rows.reduce((n, r) => n + Number(r.balance || 0), 0);
  const shown = rows.slice(0, limit);

  const collect = async (r) => { const res = await openCollect({ student: { id: r.student_id, name: r.name, code: r.code }, balance: r.balance }); if (res) refresh(); };
  const remind = (r) => openSendQueue({ kind: 'late_payment', studentIds: [r.student_id], title: `تذكير ${r.name}` });
  const remindAll = () => openSendQueue({ kind: 'late_payment', studentIds: rows.map((r) => r.student_id), title: `تذكير ${num(rows.length, 0)} من المتأخرين` });

  return html`<div class="page wide ovd-page">
    <${PageHead} title="المتأخرون" back backTo="/accounts" />
    <div class="stack">
      <section class="ovd-sum" aria-live="polite">
        <div>
          <div class="small muted">إجمالي المتأخرات</div>
          <div class="ovd-sum-v"><${Money} value=${total} kind=${total > 0 ? 'bad' : ''} /></div>
          <div class="small muted">${loading ? 'جارٍ التحميل…' : `${num(rows.length, 0)} طالبًا${rows.length !== all.length ? ` من ${num(all.length, 0)}` : ''}`}</div>
        </div>
        <${Button} variant="primary" icon="send" disabled=${rows.length === 0} onClick=${remindAll}>تذكير الجميع (${num(rows.length, 0)})<//>
      </section>

      <div class="ovd-filters">
        <${SearchBox} value=${q} onValue=${(v) => { setQ(v); setLimit(PAGE); }} placeholder="بحث بالاسم أو الكود أو الهاتف" aria-label="بحث في المتأخرين" />
        <div class="ovd-selects">
          ${centers.length > 1 && html`<${Select} aria-label="السنتر" value=${centerSel || globalCenter || ''} onValue=${(v) => { setCenterSel(v); setGroupId(''); setLimit(PAGE); }} placeholder="كل السناتر" options=${centers.map((c) => ({ value: c.id, label: c.name }))} />`}
          <${Select} aria-label="المجموعة" value=${gid} onValue=${(v) => { setGroupId(v); setLimit(PAGE); }} placeholder="كل المجموعات" options=${groups.map((g) => ({ value: g.id, label: g.name }))} />
        </div>
        <${Chips} scroll value=${min} onValue=${(v) => { setMin(v); setLimit(PAGE); }} options=${MINS} />
      </div>

      ${loading ? html`<${SkeletonList} rows=${5} />`
        : error ? html`<${ErrorBox} error=${error} onRetry=${reload} />`
        : rows.length === 0 ? html`<${Empty} icon="check-circle" title=${all.length ? 'لا نتائج بهذا البحث' : 'لا يوجد متأخرون'} hint=${all.length ? 'غيّر الفلاتر أو امسح البحث.' : 'كل الطلاب مسدِّدون في هذا النطاق.'} />`
        : html`<div class="card"><div class="list">${shown.map((r) => html`<${OverdueRow} key=${r.student_id} r=${r} onCollect=${collect} onRemind=${remind} />`)}</div></div>
          ${rows.length > shown.length && html`<div class="ovd-more"><${Button} variant="ghost" onClick=${() => setLimit((n) => n + PAGE)}>عرض المزيد (${num(rows.length - shown.length, 0)})<//></div>`}`}
    </div>
  </div>`;
}
