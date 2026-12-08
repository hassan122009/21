// الدرجات: قائمة التقييمات (امتحانات وواجبات بدرجة) مجمّعة بالشهر، مع إنشاء وتعديل وحذف تقييم.
// الضغط على تقييم يفتح ورقة الرصد؛ زر ⋮ يفتح النتيجة والتعديل والحذف.
import { html, useState, useMemo } from '../lib/kit.js';
import { PageHead, Button, Badge, Field, Input, Select, Segmented, Chips, Empty, ErrorBox, SkeletonList, Icon, Item, openSheet, confirmDialog, showError, toast, useAsync, useLiveRefresh } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp, isOwner } from '../lib/store.js';
import { href, navigate } from '../lib/router.js';
import { todayISO, dateShort, num, toLatin, AR_MONTHS } from '../lib/fmt.js';
import { ASSESS_KIND } from '../lib/labels.js';

const TOTALS = [10, 15, 20, 25, 30, 40, 50, 60, 80, 100];
const TITLE_HINTS = { exam: ['اختبار قصير', 'امتحان شهري', 'امتحان على الباب'], homework: ['واجب الحصة', 'واجب الأسبوع'] };
const parseTotal = (s) => Number(toLatin(String(s ?? '')).replace(/[٫,]/g, '.').trim());

// نموذج إنشاء/تعديل تقييم. عند التعديل لا يتغير النوع ولا المجموعة (ترتبط بهما الدرجات المرصودة).
function AssessmentForm({ groups, init, close }) {
  const edit = !!init;
  const [f, setF] = useState({
    title: init ? init.title : '',
    kind: init ? init.kind : 'exam',
    group_id: init ? init.group_id : (groups.length === 1 ? groups[0].id : ''),
    total: init ? String(init.total) : '',
    date: init ? String(init.held_on).slice(0, 10) : todayISO(),
  });
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const up = (k) => (v) => { setF((s) => ({ ...s, [k]: v })); setErr((e) => ({ ...e, [k]: '' })); };

  const submit = async () => {
    if (busy) return;
    const total = parseTotal(f.total);
    const e = {};
    if (!f.title.trim()) e.title = 'اكتب عنوان التقييم.';
    if (!edit && !f.group_id) e.group_id = 'اختر المجموعة.';
    if (!Number.isFinite(total) || total <= 0) e.total = 'اكتب الدرجة الكلية (رقم أكبر من صفر).';
    if (!f.date) e.date = 'اختر التاريخ.';
    if (Object.keys(e).length) return setErr(e);
    setBusy(true);
    try {
      if (edit) {
        await rpc('update_assessment', { p_id: init.id, p: { title: f.title.trim(), total, held_on: f.date } });
        close({ id: init.id, edited: true });
      } else {
        const id = await rpc('create_assessment', { p_group_id: f.group_id, p_title: f.title.trim(), p_kind: f.kind, p_total: total, p_date: f.date });
        close({ id, created: true });
      }
    } catch (x) { showError(x); setBusy(false); }
  };

  return html`<div class="sheet-body"><div class="stack">
      ${!edit && html`<${Field} label="النوع" group><${Segmented} value=${f.kind} onValue=${up('kind')} options=${[{ value: 'exam', label: ASSESS_KIND.exam }, { value: 'homework', label: ASSESS_KIND.homework }]} /><//>`}
      ${!edit && html`<${Field} label="المجموعة" required error=${err.group_id}>
        <${Select} value=${f.group_id} onValue=${up('group_id')} placeholder="اختر المجموعة" options=${groups.map((g) => ({ value: g.id, label: `${g.name}${g.center_name ? ` — ${g.center_name}` : ''}` }))} /><//>`}
      <${Field} label="عنوان التقييم" required error=${err.title}>
        <${Input} value=${f.title} onValue=${up('title')} placeholder="مثال: امتحان الباب الأول" maxLength="80" autofocus=${edit} />
      <//>
      ${!edit && html`<${Chips} scroll value=${f.title} onValue=${up('title')} options=${(TITLE_HINTS[f.kind] || []).map((t) => ({ value: t, label: t }))} />`}
      <div class="grid-2">
        <${Field} label="الدرجة الكلية" required error=${err.total}>
          <${Input} digits inputMode="decimal" value=${f.total} onValue=${up('total')} placeholder="50" />
        <//>
        <${Field} label="التاريخ" required error=${err.date}><${Input} type="date" value=${f.date} onValue=${up('date')} /><//>
      </div>
      <${Chips} scroll value=${parseTotal(f.total)} onValue=${(v) => up('total')(String(v))} options=${TOTALS.map((n) => ({ value: n, label: String(n) }))} />
      ${edit && html`<div class="tiny faint">لا يمكن تقليل الدرجة الكلية عن أعلى درجة مرصودة.</div>`}
    </div></div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close()}>إلغاء<//><${Button} variant="primary" busy=${busy} icon=${edit ? 'check' : 'plus'} onClick=${submit}>${edit ? 'حفظ التعديل' : 'إنشاء وبدء الرصد'}<//></div>`;
}

function RowMenu({ a, owner, groups, close }) {
  const go = (to) => () => { close(); navigate(to); };
  const edit = async () => {
    close();
    const r = await openSheet(AssessmentForm, { title: 'تعديل التقييم', size: 'sm', props: { groups, init: a } });
    if (r && r.edited) { toast.ok('تم حفظ التعديل'); a.__refresh && a.__refresh(); }
  };
  const del = async () => {
    close();
    const ok = await confirmDialog({ title: 'حذف التقييم', message: `سيُحذف «${a.title}» مع درجاته من القوائم. يمكن استرجاعه لاحقًا من سلة المحذوفات.`, confirmText: 'حذف', danger: true });
    if (!ok) return;
    try { await rpc('delete_assessment', { p_id: a.id }); toast.ok('تم حذف التقييم'); a.__refresh && a.__refresh(); } catch (e) { showError(e); }
  };
  const ico = (n) => html`<span class="set-ico"><${Icon} name=${n} size=${20} /></span>`;
  return html`<div class="sheet-body"><div class="list">
    <${Item} lead=${ico('edit')} title="ورقة الرصد" sub="إدخال الدرجات أو تعديلها" onClick=${go(`/grades/${a.id}`)} />
    <${Item} lead=${ico('chart')} title="النتيجة والترتيب" sub="المتوسط والأعلى والأدنى وإرسال الدرجات" onClick=${go(`/grades/${a.id}/results`)} />
    <${Item} lead=${ico('settings')} title="تعديل العنوان أو الدرجة الكلية أو التاريخ" onClick=${edit} />
    ${owner && html`<${Item} lead=${html`<span class="set-ico bad"><${Icon} name="trash" size=${20} /></span>`} title="حذف التقييم" sub="للمعلم فقط" onClick=${del} />`}
  </div></div>`;
}

function AssessmentRow({ a, showCenter, onMenu }) {
  const pct = a.expected ? Math.min(100, Math.round((a.entered / a.expected) * 100)) : (a.entered ? 100 : 0);
  const complete = a.expected > 0 && a.entered >= a.expected;
  return html`<div class="grd-item">
    <a class="grd-open" href=${href(`/grades/${a.id}`)} aria-label=${`${a.title} — ${a.group_name}`}>
      <div class="grd-item-top">
        <span class="grd-item-title">${a.title}</span>
        <${Badge} kind=${a.kind === 'exam' ? 'brand' : ''}>${ASSESS_KIND[a.kind] || a.kind}<//>
      </div>
      <div class="small muted">${a.group_name}${showCenter && a.center_name ? ` — ${a.center_name}` : ''} — <span class="num">${dateShort(a.held_on)}</span></div>
      <div class="grd-prog">
        <div class="row between small">
          <span>${complete ? html`<span class="t-ok strong">اكتمل الرصد</span> ` : 'رُصد '}<b class="num">${num(a.entered, 0)}</b> من <b class="num">${num(a.expected, 0)}</b></span>
          ${a.scored > 0 && html`<span class="muted">المتوسط <b class="num">${num(a.avg)}</b> / <span class="num">${num(a.total)}</span></span>`}
        </div>
        <div class=${`grd-bar ${complete ? 'done' : ''}`}><i style=${{ inlineSize: `${pct}%` }}></i></div>
      </div>
    </a>
    <button type="button" class="btn quiet icon grd-more" aria-label=${`خيارات ${a.title}`} onClick=${onMenu}><${Icon} name="dots-v" size=${22} /></button>
  </div>`;
}

const monthKey = (iso) => String(iso).slice(0, 7);
const monthLabel = (key) => { const [y, m] = key.split('-').map(Number); return `${AR_MONTHS[m - 1]} ${y}`; };

export default function Grades() {
  const centerId = useApp((s) => s.centerId);
  const config = useApp((s) => s.config) || {};
  const owner = isOwner();
  const centers = config.centers || [];
  const groups = useMemo(() => (config.groups || []).filter((g) => !g.archived_at && (!centerId || g.center_id === centerId))
    .map((g) => ({ ...g, center_name: (centers.find((c) => c.id === g.center_id) || {}).name })), [config.groups, centerId]);
  const [groupId, setGroupId] = useState('');
  const gid = groups.some((g) => g.id === groupId) ? groupId : '';

  const { data, error, loading, reload, refresh } = useAsync(() => rpc('list_assessments', gid ? { p_group_id: gid, p_limit: 150 } : { p_limit: 150 }), [gid]);
  useLiveRefresh(refresh, { tables: ['scores'] });

  const rows = useMemo(() => (data || []).filter((a) => !centerId || a.center_id === centerId), [data, centerId]);
  const months = useMemo(() => {
    const m = new Map();
    rows.forEach((a) => { const k = monthKey(a.held_on); if (!m.has(k)) m.set(k, []); m.get(k).push(a); });
    return [...m.entries()];
  }, [rows]);
  const showCenter = centers.length > 1 && !centerId;

  const create = async () => {
    if (!groups.length) return toast.warn('أضف مجموعة أولًا من «المزيد ← الإعدادات».');
    const r = await openSheet(AssessmentForm, { title: 'تقييم جديد', size: 'sm', props: { groups } });
    if (r && r.created) navigate(`/grades/${r.id}`);
  };
  const menu = (a) => openSheet(RowMenu, { title: a.title, size: 'sm', props: { a: { ...a, __refresh: refresh }, owner, groups } });

  return html`<div class="page">
    <${PageHead} title="الدرجات" actions=${html`<${Button} variant="primary" icon="plus" onClick=${create}>تقييم جديد<//>`} />
    <div class="stack">
      ${groups.length > 1 && html`<div class="grd-filter"><${Select} aria-label="المجموعة" value=${gid} onValue=${setGroupId} placeholder="كل المجموعات" options=${groups.map((g) => ({ value: g.id, label: g.name }))} /></div>`}
      ${loading ? html`<${SkeletonList} rows=${4} />`
        : error ? html`<${ErrorBox} error=${error} onRetry=${reload} />`
        : rows.length === 0 ? html`<${Empty} icon="grades" title=${gid ? 'لا توجد تقييمات لهذه المجموعة' : 'لا توجد تقييمات بعد'}
            hint="أنشئ امتحانًا أو واجبًا بدرجة، ثم اكتب درجات الطلاب واحدًا بعد الآخر بلوحة المفاتيح، وستظهر النتيجة والترتيب فور الانتهاء."
            action=${html`<${Button} variant="primary" icon="plus" onClick=${create}>تقييم جديد<//>`} />`
        : months.map(([k, list]) => html`<section key=${k} class="grd-month">
            <h2 class="section-title"><span>${monthLabel(k)}</span><span class="tiny faint num">${list.length}</span></h2>
            <div class="grd-list">${list.map((a) => html`<${AssessmentRow} key=${a.id} a=${a} showCenter=${showCenter} onMenu=${() => menu(a)} />`)}</div>
          </section>`)}
    </div>
  </div>`;
}
