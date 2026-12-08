// التنبيهات: قوائم جاهزة (غاب حصتين متتاليتين، عليهم مبالغ، واجب ناقص متكرر، درجات منخفضة)
// تنتهي بإرسال رسالة واتساب جماعية لأولياء الأمور من طابور الرسائل (كل رسالة بنقرة)، أو بطباعة القائمة.
import { html, useState, useMemo, useEffect } from '../lib/kit.js';
import { PageHead, Select, Chips, Field, Input, Badge, Empty, ErrorBox, SkeletonList, Button, Check, Callout, Icon, toast, useAsync, useDebounced, useLiveRefresh } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp, isOwner, canCollect } from '../lib/store.js';
import { href } from '../lib/router.js';
import { openSendQueue } from '../lib/messages.js';
import { money, num, toLatin, dateNum, todayISO } from '../lib/fmt.js';

const MAX_QUEUE = 300;
const KINDS = [
  { value: 'absent2', label: 'غياب متكرر', hint: 'طلاب غابوا آخر حصتين متتاليتين في مجموعتهم.', msg: 'absent', pick: false },
  { value: 'owes', label: 'متأخرات', hint: 'طلاب عليهم مبالغ مستحقة، الأكبر أولًا.', msg: 'late_payment', pick: false },
  { value: 'homework', label: 'واجب ناقص', hint: 'واجبهم ناقص أو غير معمول في 3 من آخر 4 حصص.', msg: 'monthly', pick: true },
  { value: 'low_scores', label: 'درجات منخفضة', hint: 'متوسط آخر ثلاث درجات أقل من الحد المحدد.', msg: 'monthly', pick: true },
];
const validNum = (s) => { const t = toLatin(String(s ?? '')).trim(); return t !== '' && Number.isFinite(Number(t)) && Number(t) >= 0 ? Number(t) : null; };

function Value({ kind, row }) {
  if (kind === 'owes') return html`<b class="num t-bad">${money(row.value)}</b>`;
  if (kind === 'low_scores') return html`<b class="num t-bad">${num(row.value, 0)}%</b>`;
  if (kind === 'homework') return html`<${Badge} kind="warn"><span class="num">${num(row.value, 0)}</span> من 4<//>`;
  return html`<${Badge} kind="bad">غاب <span class="num">${num(row.value, 0)}</span><//>`;
}

export default function Alerts() {
  const config = useApp((s) => s.config);
  const org = useApp((s) => s.me?.org);
  const globalCenter = useApp((s) => s.centerId);
  const centers = config?.centers || [];
  const kinds = useMemo(() => KINDS.filter((k) => k.value !== 'owes' || isOwner() || canCollect()), []);
  const [kind, setKind] = useState('absent2');
  const [centerId, setCenterId] = useState(globalCenter || '');
  const [groupId, setGroupId] = useState('');
  const [owesMin, setOwesMin] = useState('1');
  const [lowPct, setLowPct] = useState('50');
  const dOwes = useDebounced(validNum(owesMin), 400);
  const dLow = useDebounced(validNum(lowPct), 400);
  const [off, setOff] = useState(() => new Set());

  const groups = useMemo(() => (config?.groups || []).filter((g) => g.active !== false && !g.archived_at && (!centerId || g.center_id === centerId)), [config, centerId]);
  const group = groups.some((g) => g.id === groupId) ? groupId : '';

  const r = useAsync(() => Promise.all(kinds.map((k) => rpc('alert_list', {
    p_kind: k.value,
    ...(centerId ? { p_center_id: centerId } : {}),
    ...(group ? { p_group_id: group } : {}),
    ...(k.value === 'owes' && dOwes !== null ? { p_threshold: dOwes } : {}),
    ...(k.value === 'low_scores' && dLow !== null ? { p_threshold: dLow } : {}),
  }))), [centerId, group, dOwes, dLow]);
  useLiveRefresh(r.refresh, { tables: ['attendance', 'payments', 'scores'] });
  useEffect(() => { setOff(new Set()); }, [kind, centerId, group, dOwes, dLow]);

  const cur = kinds.find((k) => k.value === kind) || kinds[0];
  const lists = r.data || [];
  const countOf = (k) => { const i = kinds.findIndex((x) => x.value === k.value); return lists[i] ? (lists[i].rows || []).length : null; };
  const rows = (lists[kinds.findIndex((x) => x.value === cur.value)] || {}).rows || [];
  const selected = rows.filter((x) => !off.has(x.student_id));
  const allOn = rows.length > 0 && selected.length === rows.length;
  const toggle = (id) => setOff((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setOff(allOn ? new Set(rows.map((x) => x.student_id)) : new Set());

  const send = () => {
    let ids = selected.map((x) => x.student_id);
    if (ids.length > MAX_QUEUE) { toast.warn(`يُرسَل لأول ${MAX_QUEUE} طالب فقط في المرة الواحدة؛ ضيّق القائمة بالسنتر أو المجموعة.`); ids = ids.slice(0, MAX_QUEUE); }
    openSendQueue({ kind: cur.msg, studentIds: ids, pickKind: cur.pick, title: `رسالة — ${cur.label}` });
  };

  return html`<div class="page wide stack">
    <div class="no-print stack">
      <${PageHead} title="التنبيهات" sub="حالات تحتاج متابعة، وفي كل قائمة زر إرسال رسالة لأولياء الأمور" back backTo="/more" />
      <${Chips} scroll value=${kind} onValue=${setKind} options=${kinds.map((k) => ({ value: k.value, label: html`${k.label}${countOf(k) !== null ? html` <span class=${`al-n num ${countOf(k) > 0 ? 'has' : ''}`}>${num(countOf(k), 0)}</span>` : ''}` }))} />
      <div class="al-filters">
        ${centers.length > 1 && html`<${Select} value=${centerId} onValue=${(v) => { setCenterId(v); setGroupId(''); }} placeholder="كل السناتر" options=${centers.map((c) => ({ value: c.id, label: c.name }))} aria-label="السنتر" />`}
        <${Select} value=${group} onValue=${setGroupId} placeholder="كل المجموعات" options=${groups.map((g) => ({ value: g.id, label: g.name }))} aria-label="المجموعة" />
        ${cur.value === 'owes' && html`<${Field} label="المبلغ لا يقل عن"><${Input} digits ltr value=${owesMin} onValue=${setOwesMin} inputMode="decimal" aria-label="الحد الأدنى للمبلغ" /><//>`}
        ${cur.value === 'low_scores' && html`<${Field} label="المتوسط أقل من (%)"><${Input} digits ltr value=${lowPct} onValue=${setLowPct} inputMode="decimal" aria-label="حد الدرجات" /><//>`}
      </div>
      <div class="small muted">${cur.hint}</div>
      ${r.error && html`<${ErrorBox} error=${r.error} onRetry=${r.reload} />`}
      ${r.loading && !r.data && html`<${SkeletonList} rows=${5} />`}
      ${r.data && rows.length === 0 && html`<${Callout} kind="ok">لا توجد حالات في هذه القائمة الآن.<//>`}
      ${r.data && rows.length > 0 && html`
        <div class="row between"><${Check} checked=${allOn} onChange=${toggleAll} label=${`تحديد الكل (${num(rows.length, 0)})`} /><span class="small muted"><span class="num">${num(selected.length, 0)}</span> مختار</span></div>
        <div class="card"><div class="list">${rows.map((x) => html`<div class="al-row" key=${x.student_id}>
          <${Check} checked=${!off.has(x.student_id)} onChange=${() => toggle(x.student_id)} ariaLabel=${`تحديد ${x.name}`} />
          <div class="al-main">
            <a class="al-name" href=${href(`/students/${x.student_id}`)}>${x.name}<span class="tiny faint num ltr"> ${x.code}</span></a>
            <div class="small muted">${x.detail}</div>
            <div class="tiny faint">${[x.groups, x.center_name].filter(Boolean).join(' · ')}</div>
          </div>
          <div class="al-val"><${Value} kind=${cur.value} row=${x} /></div>
        </div>`)}</div></div>
        <div class="al-bar">
          <span class="small"><b class="num">${num(selected.length, 0)}</b> طالب</span>
          <${Button} variant="ghost" icon="print" disabled=${selected.length === 0} onClick=${() => window.print()}>طباعة<//>
          <${Button} variant="primary" icon="chat" disabled=${selected.length === 0} onClick=${send}>إرسال رسالة<//>
        </div>`}
    </div>

    <div class="print-only al-print">
      <h2>${org?.name || ''} — ${cur.label}</h2>
      <div>${dateNum(todayISO())} · ${num(selected.length, 0)} طالب</div>
      <table class="tbl"><thead><tr><th>#</th><th>الطالب</th><th>الكود</th><th>التفاصيل</th><th>المجموعة</th></tr></thead>
        <tbody>${selected.map((x, i) => html`<tr key=${x.student_id}><td class="num">${i + 1}</td><td>${x.name}</td><td class="num">${x.code}</td>
          <td>${cur.value === 'owes' ? `عليه ${money(x.value)}` : x.detail}</td><td>${[x.groups, x.center_name].filter(Boolean).join(' — ')}</td></tr>`)}</tbody></table>
    </div>
  </div>`;
}
