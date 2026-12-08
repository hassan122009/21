// الطلاب: قائمة بفلاتر وبحث وترقيم صفحات، ومراسلة القائمة كلها.
import { html, useState, useEffect, useRef } from '../lib/kit.js';
import { PageHead, Button, SearchBox, Chips, Select, Item, Avatar, Badge, Empty, ErrorBox, SkeletonList, Icon, toast, showError, useDebounced } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp } from '../lib/store.js';
import { href, navigate } from '../lib/router.js';
import { openSendQueue } from '../lib/messages.js';
import { num } from '../lib/fmt.js';
import { STUDENT_STATUS, balanceInfo } from '../lib/labels.js';

const KEY = 'tp-stu-filters';
const DEF = { groupId: '', status: 'active', owes: false, order: 'name' };
const readF = () => { try { return { ...DEF, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEF }; } };
const writeF = (f) => { try { localStorage.setItem(KEY, JSON.stringify(f)); } catch { /* تجاهل */ } };
const PAGE = 60;
const STATUS = [{ value: 'active', label: 'نشط' }, { value: 'paused', label: 'موقوف' }, { value: 'withdrawn', label: 'منسحب' }, { value: '', label: 'الكل' }];
const ORDERS = [{ value: 'name', label: 'الاسم' }, { value: 'recent', label: 'الأحدث' }, { value: 'balance', label: 'الأكبر مبلغًا' }, { value: 'code', label: 'الكود' }];

function Row({ s, showCenter }) {
  const b = balanceInfo(s.balance);
  const st = s.status && s.status !== 'active' ? STUDENT_STATUS[s.status] : null;
  return html`<${Item} href=${href(`/students/${s.id}`)} lead=${html`<${Avatar} name=${s.name} photo=${s.photo_url} />`}
    title=${html`${s.name}${st ? html` <${Badge} kind=${st.kind}>${st.label}<//>` : ''}`}
    sub=${html`<span class="num ltr">${s.code}</span>${s.groups ? ` — ${s.groups}` : ''}${showCenter && s.center_name ? ` — ${s.center_name}` : ''}`}
    end=${(b.owes || b.kind === 'brand') ? html`<${Badge} kind=${b.kind}>${b.owes ? 'عليه ' : 'له '}<span class="num">${b.short}</span><//>` : null} chev />`;
}

export default function Students() {
  const centerId = useApp((s) => s.centerId);
  const config = useApp((s) => s.config) || {};
  const centers = config.centers || [];
  const [f, setFState] = useState(readF);
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 300);
  const searching = dq.length >= 2;
  const [st, setSt] = useState({ rows: [], total: 0, loading: true, more: false, error: null });
  const seq = useRef(0);

  const setF = (patch) => setFState((s) => { const n = { ...s, ...patch }; writeF(n); return n; });
  const groups = (config.groups || []).filter((g) => !g.archived_at && (!centerId || g.center_id === centerId));
  const groupId = groups.some((g) => g.id === f.groupId) ? f.groupId : '';

  const args = (offset, limit) => {
    const a = { p_order: f.order, p_limit: limit, p_offset: offset, p_owes: !!f.owes };
    if (centerId) a.p_center_id = centerId;
    if (groupId) a.p_group_id = groupId;
    if (f.status) a.p_status = f.status;
    return a;
  };
  const load = async (append) => {
    const id = ++seq.current;
    setSt((s) => ({ ...s, loading: !append, more: append, error: null }));
    try {
      let rows, total;
      if (searching) { rows = await rpc('search_students', { p_q: dq, p_limit: 50 }); total = rows.length; }
      else { const r = await rpc('list_students', args(append ? st.rows.length : 0, PAGE)); rows = r.rows; total = r.total; }
      if (id !== seq.current) return;
      setSt((s) => { const all = append ? [...s.rows, ...rows] : rows; return { rows: all, total, loading: false, more: false, error: null }; });
    } catch (e) { if (id === seq.current) setSt((s) => ({ ...s, loading: false, more: false, error: e })); }
  };
  useEffect(() => { load(false); }, [centerId, groupId, f.status, f.owes, f.order, dq]); // eslint-disable-line

  const [bulkBusy, setBulkBusy] = useState(false);
  const bulk = async () => {
    setBulkBusy(true);
    try {
      let ids = [];
      if (searching) ids = st.rows.map((r) => r.id);
      else {
        for (let off = 0; ; off += 200) {
          const r = await rpc('list_students', args(off, 200));
          ids.push(...r.rows.map((x) => x.id));
          if (!r.rows.length || off + 200 >= r.total) break;
        }
      }
      if (!ids.length) { toast.warn('لا يوجد طلاب في هذه القائمة.'); return; }
      await openSendQueue({ studentIds: ids, pickKind: true, title: 'مراسلة أولياء الأمور' });
    } catch (e) { showError(e); } finally { setBulkBusy(false); }
  };

  const filtered = !!(groupId || f.owes || f.status !== 'active' || searching);
  const clear = () => { setQ(''); setF({ ...DEF }); };
  const hasMore = !searching && st.rows.length < st.total;

  return html`<div class="page">
    <${PageHead} title="الطلاب" actions=${html`<${Button} variant="primary" icon="user-plus" onClick=${() => navigate('/students/new')}>تسجيل طالب<//>`} />
    <div class="stack">
      <${SearchBox} value=${q} onValue=${setQ} placeholder="ابحث في الطلاب بالاسم أو الكود أو الهاتف" aria-label="بحث في الطلاب" />
      ${!searching && html`<div class="stu-filters">
        <${Chips} scroll value=${f.status} onValue=${(v) => setF({ status: v })} options=${STATUS} />
        <div class="stu-filter-row">
          ${groups.length > 1 && html`<${Select} aria-label="المجموعة" value=${groupId} onValue=${(v) => setF({ groupId: v })} placeholder="كل المجموعات" options=${groups.map((g) => ({ value: g.id, label: g.name }))} />`}
          <${Select} aria-label="الترتيب" value=${f.order} onValue=${(v) => setF({ order: v })} options=${ORDERS.map((o) => ({ value: o.value, label: `ترتيب: ${o.label}` }))} />
          <button type="button" class=${`chip ${f.owes ? 'on' : ''}`} aria-pressed=${!!f.owes} onClick=${() => setF({ owes: !f.owes })}>عليه مبلغ</button>
        </div>
      </div>`}
      ${searching && html`<div class="small muted">نتائج البحث تشمل كل الحالات. امسح البحث للعودة إلى الفلاتر.</div>`}

      ${st.loading ? html`<${SkeletonList} rows=${6} />`
        : st.error ? html`<${ErrorBox} error=${st.error} onRetry=${() => load(false)} />`
        : st.rows.length === 0 ? (filtered
            ? html`<${Empty} icon="search" title=${searching ? 'لا توجد نتائج' : 'لا يوجد طلاب بهذه الفلاتر'} hint=${searching ? 'جرّب اسمًا آخر أو الكود أو رقم الهاتف.' : 'غيّر الفلاتر أو امسحها.'} action=${html`<${Button} variant="ghost" onClick=${clear}>مسح البحث والفلاتر<//>`} />`
            : html`<${Empty} icon="students" title="لا يوجد طلاب بعد" hint="سجّل أول طالب بكارته ليظهر هنا." action=${html`<${Button} variant="primary" icon="user-plus" onClick=${() => navigate('/students/new')}>سجّل أول طالب<//>`} />`)
        : html`<div class="row between stu-count">
            <span class="small muted"><span class="num strong">${num(st.total, 0)}</span> طالب${st.rows.length < st.total ? ` — معروض ${num(st.rows.length, 0)}` : ''}</span>
            <${Button} variant="quiet" size="sm" icon="chat" busy=${bulkBusy} onClick=${bulk}>مراسلة هذه القائمة<//>
          </div>
          <div class="card"><div class="list">${st.rows.map((s) => html`<${Row} key=${s.id} s=${s} showCenter=${centers.length > 1 && !centerId} />`)}</div></div>
          ${hasMore && html`<div class="stu-more"><${Button} variant="ghost" busy=${st.more} onClick=${() => load(true)}>عرض المزيد<//></div>`}`}
    </div>
  </div>`;
}
