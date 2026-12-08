// سجل المدفوعات: نطاق تواريخ (اليوم · أمس · الأسبوع · الشهر · مخصص) + السنتر + طريقة الدفع، بإجماليات،
// ولمس أي إيصال يفتحه. إلغاء الإيصال بسبب (للمعلم دائمًا، وللمساعد لإيصالاته خلال المهلة القصيرة).
import { html, useState, useMemo } from '../lib/kit.js';
import { PageHead, Button, Badge, Select, Chips, Field, Input, Empty, ErrorBox, SkeletonList, Icon, Money, promptDialog, toast, showError, useAsync, useLiveRefresh } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp, isOwner } from '../lib/store.js';
import { href } from '../lib/router.js';
import { todayISO, dateLong, dateNum, timeOfTs, num, money } from '../lib/fmt.js';
import { PAY_METHOD } from '../lib/labels.js';
import { PeriodPicker, rangeFor, initialPeriod } from './acc-parts.js';

const LIMIT = 500;
const WINDOW_MS = 15 * 60 * 1000;
const METHODS = [{ value: '', label: 'كل الطرق' }, { value: 'cash', label: PAY_METHOD.cash }, { value: 'transfer', label: PAY_METHOD.transfer }, { value: 'other', label: PAY_METHOD.other }];

// إلغاء إيصال بسبب. يستعمله سجل المدفوعات وشاشة الإيصال.
export async function voidPaymentFlow(p) {
  const reason = await promptDialog({
    title: `إلغاء إيصال رقم ${p.receipt_no}`, label: 'سبب الإلغاء (يُحفظ في السجل)', placeholder: 'مثال: كُتب المبلغ بالخطأ',
    confirmText: 'إلغاء الإيصال', cancelText: 'تراجع', validate: (v) => (v.trim() ? '' : 'اكتب سببًا للإلغاء.'),
  });
  if (reason === null) return null;
  try {
    const r = await rpc('void_payment', { p_payment_id: p.id, p_reason: reason.trim() });
    toast.ok(`أُلغي الإيصال رقم ${p.receipt_no} وعاد المبلغ إلى ما على الطالب`);
    return r;
  } catch (e) { showError(e); return null; }
}
export const canVoid = (p, owner, meId) => !p.voided_at && (owner || (p.collected_by === meId && Date.now() - Date.parse(p.created_at) < WINDOW_MS));

function PayRow({ p, showCenter, voidable, onVoid }) {
  const voided = !!p.voided_at;
  return html`<div class=${`pay-row ${voided ? 'voided' : ''}`}>
    <a class="pay-main" href=${href(`/receipt/${p.id}`)} aria-label=${`إيصال رقم ${p.receipt_no} — ${p.student_name}`}>
      <span class="pay-top"><b>${p.student_name}</b><span class="small muted num ltr">${p.student_code}</span></span>
      <span class="small muted">إيصال <span class="num">${p.receipt_no}</span> — ${PAY_METHOD[p.method] || p.method} — <span class="num">${timeOfTs(p.created_at)}</span>${p.collected_by_name ? ` — ${p.collected_by_name}` : ''}${showCenter ? ` — ${p.center_name}` : ''}</span>
      ${p.note && html`<span class="tiny faint">${p.note}</span>`}
    </a>
    <div class="pay-side">
      ${voided ? html`<${Badge} kind="bad">ملغي<//>` : ''}
      <span class="pay-amt"><${Money} value=${p.amount} /></span>
      ${voidable && html`<button type="button" class="btn quiet icon sm" aria-label=${`إلغاء الإيصال رقم ${p.receipt_no}`} onClick=${() => onVoid(p)}><${Icon} name="x-circle" size=${20} /></button>`}
    </div>
  </div>`;
}

export default function Payments() {
  const owner = isOwner();
  const meId = useApp((s) => s.me && s.me.staff && s.me.staff.id);
  const globalCenter = useApp((s) => s.centerId);
  const config = useApp((s) => s.config) || {};
  const centers = (config.centers || []).filter((c) => c.active !== false);
  const base = todayISO();
  const [kind, setKind] = useState('today');
  const [custom, setCustom] = useState(() => initialPeriod(base));
  const [centerSel, setCenterSel] = useState('');
  const center = centerSel || globalCenter || '';
  const [method, setMethod] = useState('');
  const { from, to } = rangeFor(kind, base, custom);

  const { data, error, loading, reload, refresh } = useAsync(() => rpc('payments_log', { p_from: from, p_to: to, ...(center ? { p_center_id: center } : {}), p_limit: LIMIT }), [from, to, center]);
  useLiveRefresh(refresh, { tables: ['payments'] });

  const all = data || [];
  const rows = useMemo(() => (method ? all.filter((p) => p.method === method) : all), [all, method]);
  const live = rows.filter((p) => !p.voided_at);
  const total = live.reduce((n, p) => n + Number(p.amount), 0);
  const byMethod = ['cash', 'transfer', 'other'].map((m) => ({ m, v: live.filter((p) => p.method === m).reduce((n, p) => n + Number(p.amount), 0) })).filter((x) => x.v > 0);
  const voidedN = rows.length - live.length;
  const multiDay = from !== to;
  const days = useMemo(() => {
    const m = new Map();
    rows.forEach((p) => { const k = String(p.paid_on).slice(0, 10); if (!m.has(k)) m.set(k, []); m.get(k).push(p); });
    return [...m.entries()];
  }, [rows]);
  const showCenter = centers.length > 1 && !center;

  const doVoid = async (p) => { const r = await voidPaymentFlow(p); if (r) refresh(); };

  return html`<div class="page wide pay-page">
    <${PageHead} title="سجل المدفوعات" back backTo="/accounts" />
    <div class="stack">
      <div class="pay-filters">
        <${PeriodPicker} kind=${kind} onKind=${setKind} custom=${custom} onCustom=${setCustom} today=${base} />
        <div class="pay-selects">
          ${centers.length > 1 && html`<${Select} aria-label="السنتر" value=${center} onValue=${setCenterSel} placeholder="كل السناتر" options=${centers.map((c) => ({ value: c.id, label: c.name }))} />`}
          <${Chips} scroll value=${method} onValue=${setMethod} options=${METHODS} />
        </div>
      </div>

      <section class="pay-sum" aria-live="polite">
        <div class="small muted">${multiDay ? `من ${dateNum(from)} إلى ${dateNum(to)}` : dateLong(from)}</div>
        <div class="pay-sum-v"><${Money} value=${total} /></div>
        <div class="small muted">
          <span>${num(live.length, 0)} إيصال</span>
          ${voidedN > 0 && html`<span class="t-bad"> — ${num(voidedN, 0)} ملغي</span>`}
          ${byMethod.length > 1 && byMethod.map((x) => html`<span key=${x.m}> — ${PAY_METHOD[x.m]} <b class="num">${money(x.v)}</b></span>`)}
        </div>
      </section>

      ${loading ? html`<${SkeletonList} rows=${5} />`
        : error ? html`<${ErrorBox} error=${error} onRetry=${reload} />`
        : rows.length === 0 ? html`<${Empty} icon="receipt" title="لا توجد مدفوعات في هذا النطاق" hint="جرّب نطاقًا أوسع أو غيّر السنتر وطريقة الدفع." />`
        : html`${days.map(([d, list]) => html`<section key=${d}>
            ${multiDay && html`<h2 class="section-title"><span>${dateLong(d)}</span><span class="tiny faint num">${money(list.filter((p) => !p.voided_at).reduce((n, p) => n + Number(p.amount), 0))}</span></h2>`}
            <div class="card"><div class="list">${list.map((p) => html`<${PayRow} key=${p.id} p=${p} showCenter=${showCenter} voidable=${canVoid(p, owner, meId)} onVoid=${doVoid} />`)}</div></div>
          </section>`)}
          ${all.length >= LIMIT && html`<div class="small muted" style="text-align:center">عُرض أحدث ${num(LIMIT, 0)} إيصال. ضيّق النطاق لرؤية الباقي.</div>`}`}
    </div>
  </div>`;
}
