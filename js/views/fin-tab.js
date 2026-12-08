// المالية: ملخص التحصيل والمصروفات وصافي الربح التقديري لأي فترة (آخر عدة أيام / يوم / شهر معيّن / مدى مخصص)،
// ومستحقات السناتر مع تسجيل ما تسدّده للسنتر بنفسك (لا يُسدَّد شيء تلقائيًا). تُستعمل في «التحليلات ← المالية» وفي «الحسابات ← فترة».
import { html, useState } from '../lib/kit.js';
import { Stat, Select, Field, Input, Item, Badge, Button, Empty, ErrorBox, SkeletonList, Help, SectionTitle, Icon, openSheet, confirmDialog, toast, showError, useAsync, useLiveRefresh } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp, isOwner } from '../lib/store.js';
import { href } from '../lib/router.js';
import { money, num, todayISO, dateLong, dateShort, dateNum, AR_MONTHS, toLatin } from '../lib/fmt.js';
import { PeriodPicker, rangeFor, netProfit, initialPeriod } from './acc-parts.js';
import { BarChart } from '../lib/charts.js';

const monthName = (m) => `${AR_MONTHS[Number(m.slice(5, 7)) - 1] || m} ${m.slice(0, 4)}`;
const parseAmount = (s) => Number(toLatin(String(s ?? '')).replace(/[٫,]/g, '.').trim());

// ---------------------------------------------------------------- تسجيل دفعة للسنتر
function CenterPayForm({ center, today, close }) {
  const owed = Math.max(0, Number(center.balance) || 0);
  const [amount, setAmount] = useState(owed > 0 ? String(owed) : '');
  const [on, setOn] = useState(today);
  const [note, setNote] = useState('');
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (busy) return;
    const a = parseAmount(amount);
    const e = {};
    if (!Number.isFinite(a) || a <= 0) e.amount = 'اكتب مبلغًا أكبر من صفر.';
    if (!on || on > today) e.on = 'اختر تاريخًا لا يتجاوز اليوم.';
    if (Object.keys(e).length) return setErr(e);
    setBusy(true);
    try {
      await rpc('add_center_payment', { p: { center_id: center.center_id, amount: a, paid_on: on, note: note.trim() || null } });
      toast.ok(`سُجّل تسديد ${money(a)} لـ ${center.name}`);
      close({ ok: true });
    } catch (x) { showError(x); setBusy(false); }
  };
  return html`<div class="sheet-body"><div class="stack">
      <div class="panel small">
        <div class="row between"><span class="muted">المتبقي للسنتر حتى الآن</span><b class=${`num ${owed > 0 ? 't-warn' : 't-ok'}`}>${money(center.balance)}</b></div>
        <div class="tiny faint" style="margin-top:4px">يظهر المتبقي بالسالب إن كنت قد سدّدت أكثر من المستحق.</div>
      </div>
      <${Field} label="المبلغ المسدَّد" required error=${err.amount} help="اكتب ما دفعته فعلًا للسنتر. يمكنك تسديد جزء من المستحق وتسجيل الباقي لاحقًا."><${Input} digits inputMode="decimal" value=${amount} onValue=${(v) => { setAmount(v); setErr((x) => ({ ...x, amount: '' })); }} placeholder="0" /><//>
      <${Field} label="تاريخ التسديد" required error=${err.on}><input class="input ltr" type="date" value=${on} max=${today} onInput=${(e) => { setOn(e.target.value); setErr((x) => ({ ...x, on: '' })); }} /><//>
      <${Field} label="ملاحظة (اختياري)"><${Input} value=${note} onValue=${setNote} placeholder="مثال: إيجار شهر ديسمبر" maxLength="80" /><//>
    </div></div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close()}>إلغاء<//><${Button} variant="primary" busy=${busy} icon="check" onClick=${submit}>تسجيل التسديد<//></div>`;
}

// ---------------------------------------------------------------- سجل دفعات سنتر (مع إمكانية الإلغاء)
function CenterPaymentsLog({ center, close }) {
  const r = useAsync(() => rpc('list_center_payments', { p_center_id: center.center_id, p_limit: 100 }), [center.center_id]);
  const rows = r.data || [];
  const voidIt = async (p) => {
    if (!(await confirmDialog({ title: 'إلغاء التسديد', message: `سيُلغى تسديد ${money(p.amount)} بتاريخ ${dateNum(p.paid_on)} ويعود المبلغ إلى المتبقي للسنتر. يبقى أثر الإلغاء في السجل.`, confirmText: 'إلغاء التسديد', danger: true }))) return;
    try { await rpc('void_center_payment', { p_id: p.id, p_reason: null }); toast.ok('أُلغي التسديد'); r.reload(); close({ changed: true }); } catch (x) { showError(x); }
  };
  return html`<div class="sheet-body">
    ${r.error ? html`<${ErrorBox} error=${r.error} onRetry=${r.reload} />`
      : r.loading ? html`<${SkeletonList} rows=${3} />`
      : rows.length === 0 ? html`<${Empty} icon="cash" title="لا دفعات مسجّلة" hint="سجّل أول تسديد من زر «تسجيل تسديد»." />`
      : html`<div class="card"><div class="list">${rows.map((p) => html`<${Item} key=${p.id} title=${html`<span class=${`num ${p.voided_at ? 'strike' : ''}`}>${money(p.amount)}</span>`}
          sub=${html`${dateLong(p.paid_on)}${p.note ? ` — ${p.note}` : ''}${p.by_name ? ` — ${p.by_name}` : ''}${p.voided_at ? ' — ملغاة' : ''}`}
          end=${p.voided_at ? html`<${Badge} kind="bad">ملغاة<//>` : html`<${Button} size="sm" variant="quiet" onClick=${() => voidIt(p)}>إلغاء<//>`} />`)}</div></div>`}
  </div>
  <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close()}>إغلاق<//></div>`;
}

// ---------------------------------------------------------------- مستحقات السناتر
function CenterDues({ dues, today, onChanged }) {
  const list = (dues.centers || []).filter((c) => Number(c.share_pct) > 0 || Number(c.rent_monthly) > 0 || Number(c.paid_all) > 0);
  if (list.length === 0) return null;
  const pay = async (c) => { const r = await openSheet(CenterPayForm, { title: `تسديد لـ ${c.name}`, size: 'sm', props: { center: c, today } }); if (r && r.ok) onChanged(); };
  const log = async (c) => { const r = await openSheet(CenterPaymentsLog, { title: `دفعات ${c.name}`, size: 'md', props: { center: c } }); if (r && r.changed) onChanged(); };
  return html`<section class="stack-sm">
    <${SectionTitle} help="المستحق للسنتر = نسبته من تحصيلك + إيجاره الشهري. المنصة لا تسدّد شيئًا من نفسها: كل ما تدفعه للسنتر تسجّله هنا بنفسك، فيظهر لك المتبقي بدقة. النسبة والإيجار من الإعدادات ← السناتر.">مستحقات السناتر<//>
    <div class="fin-centers">${list.map((c) => {
      const left = Number(c.balance) || 0;
      return html`<div class="card pad fin-center" key=${c.center_id}>
        <div class="row between top">
          <div class="grow"><b>${c.name}</b>
            <div class="tiny faint">${[Number(c.share_pct) > 0 && `نسبة ${num(c.share_pct, 1)}%`, Number(c.rent_monthly) > 0 && `إيجار ${money(c.rent_monthly)} شهريًا`].filter(Boolean).join(' · ')}</div></div>
          <div class="fin-left"><div class="tiny muted">المتبقي للسنتر</div><b class=${`num ${left > 0 ? 't-warn' : 't-ok'}`}>${money(left)}</b></div>
        </div>
        <div class="fin-grid">
          <div><span class="tiny muted">مستحق في الفترة</span><b class="num">${money(c.due)}</b></div>
          <div><span class="tiny muted">مسدَّد في الفترة</span><b class="num">${money(c.paid)}</b></div>
          <div><span class="tiny muted">إجمالي المستحق</span><b class="num">${money(c.due_all)}</b></div>
          <div><span class="tiny muted">إجمالي المسدَّد</span><b class="num">${money(c.paid_all)}</b></div>
        </div>
        <div class="row wrap" style="gap:8px">
          <${Button} variant="primary" size="sm" icon="cash" onClick=${() => pay(c)}>تسجيل تسديد<//>
          <${Button} variant="ghost" size="sm" icon="list" onClick=${() => log(c)}>سجل الدفعات<//>
          ${c.last_paid && html`<span class="tiny faint">آخر تسديد ${dateNum(c.last_paid)}</span>`}
        </div>
      </div>`;
    })}</div>
  </section>`;
}

// ---------------------------------------------------------------- الشاشة
export default function FinanceTab() {
  const centers = useApp((s) => s.config?.centers) || [];
  const today = todayISO();
  const owner0 = isOwner();
  const [kind, setKind] = useState('month');
  const [custom, setCustom] = useState(() => initialPeriod(today));
  const [center, setCenter] = useState('');
  const rg = rangeFor(kind, today, custom);
  const r = useAsync(() => rpc('analytics_finance', { p_from: rg.from, p_to: rg.to, ...(center ? { p_center_id: center } : {}) }), [rg.from, rg.to, center]);
  const dq = useAsync(() => (owner0 ? rpc('center_dues', { p_from: rg.from, p_to: rg.to, ...(center ? { p_center_id: center } : {}) }) : Promise.resolve(null)), [rg.from, rg.to, center, owner0]);
  const refreshAll = () => { r.refresh(); dq.refresh(); };
  useLiveRefresh(refreshAll, { tables: ['payments', 'center_payments'] });
  const fin = r.data;
  const owner = !!(fin && fin.is_owner);
  const np = owner ? netProfit(fin) : null;
  const months = Number(fin?.months) || 1;
  const centerNet = (c) => Number(c.collected) - (Number(c.collected) * (Number(c.share_pct) || 0)) / 100 - (Number(c.rent_monthly) || 0) * months - (Number(c.expenses) || 0);
  const totalCollected = fin ? (fin.centers || []).reduce((s, c) => s + (Number(c.collected) || 0), 0) : 0;
  const daily = fin ? [...(fin.daily || [])].sort((a, b) => String(a.date).localeCompare(String(b.date))) : [];
  const receipts = daily.reduce((s, x) => s + (Number(x.receipts) || 0), 0);

  return html`<div class="stack">
    <${PeriodPicker} kind=${kind} onKind=${setKind} custom=${custom} onCustom=${setCustom} today=${today} />
    ${centers.length > 1 && html`<${Select} value=${center} onValue=${setCenter} placeholder="كل السناتر" options=${centers.map((c) => ({ value: c.id, label: c.name }))} aria-label="السنتر" />`}
    <div class="small muted">${rg.from === rg.to ? dateLong(rg.from) : `من ${dateNum(rg.from)} إلى ${dateNum(rg.to)}`}</div>
    ${r.error && html`<${ErrorBox} error=${r.error} onRetry=${r.reload} />`}
    ${r.loading && !fin && html`<${SkeletonList} rows=${4} />`}
    ${fin && html`
      <div class="an-sum">
        <${Stat} label="المحصَّل" value=${money(totalCollected)} kind="ok" sub=${`${num(receipts, 0)} إيصال`} />
        ${owner && np && html`<${Stat} label="صافي الربح التقديري" value=${money(np.net)} kind=${np.net >= 0 ? 'ok' : 'bad'} />`}
        <${Stat} label="المصروفات" value=${money((fin.centers || []).reduce((s, c) => s + (Number(c.expenses) || 0), 0) + (Number(fin.general_expenses) || 0))} />
        <a class="an-link" href=${href('/accounts/overdue')}><${Stat} label="المتأخرات الحالية" value=${money(fin.outstanding_total)} kind=${Number(fin.outstanding_total) > 0 ? 'warn' : ''} sub="عرض المتأخرين" /></a>
      </div>

      ${owner && np && html`<div class="card pad an-net">
        <${SectionTitle} help="الصافي التقديري = ما حصّلته − نسبة السناتر − الإيجار − المصروفات، بحسب المستحق للسنتر وليس بحسب ما سدّدته فعلًا. ما سدّدته فعلًا تراه في «مستحقات السناتر» أدناه.">كيف حُسب الصافي<//>
        <dl>
          <div><dt>المحصَّل</dt><dd class="num">${money(np.collected)}</dd></div>
          <div class="minus"><dt>حصة السناتر</dt><dd class="num">${money(np.share)}</dd></div>
          <div class="minus"><dt>إيجار السناتر${months > 1 ? html` <span class="tiny faint">(× ${num(months, 0)} أشهر)</span>` : ''}</dt><dd class="num">${money(np.rent)}</dd></div>
          <div class="minus"><dt>المصروفات</dt><dd class="num">${money(np.expenses)}</dd></div>
          <div class="total"><dt>الصافي</dt><dd class=${`num t-${np.net >= 0 ? 'ok' : 'bad'}`}>${money(np.net)}</dd></div>
        </dl>
        <div class="tiny faint">تقدير مبني على نسبة كل سنتر وإيجاره الشهري كما سجّلتها في الإعدادات.</div>
      </div>`}

      ${owner && dq.data && html`<${CenterDues} dues=${dq.data} today=${today} onChanged=${refreshAll} />`}

      <${SectionTitle}>التحصيل اليومي<//>
      <div class="card pad">${daily.length === 0 ? html`<div class="small muted">لا تحصيل في هذه الفترة.</div>`
        : html`<${BarChart} rows=${daily.map((x) => ({ label: dateShort(x.date), title: `${dateLong(x.date)}: ${money(x.collected)} في ${num(x.receipts, 0)} إيصال`, segs: [{ v: x.collected, kind: 'brand' }] }))} label=${`التحصيل اليومي خلال ${daily.length} يومًا`} fmt=${(v) => num(v, 0)} />`}</div>

      <${SectionTitle}>حسب السنتر<//>
      ${(fin.centers || []).length === 0 ? html`<${Empty} icon="building" title="لا سناتر" />`
        : html`<div class="tbl-wrap"><table class="tbl an-tbl"><thead><tr>
            <th>السنتر</th><th class="num-col">المحصَّل</th><th class="num-col">المستحق</th><th class="num-col">المتأخر</th><th class="num-col">مصروفات</th>${owner && html`<th class="num-col">الصافي</th>`}
          </tr></thead><tbody>${fin.centers.map((c) => html`<tr key=${c.center_id}>
            <td><b>${c.name}</b>${owner && (Number(c.share_pct) > 0 || Number(c.rent_monthly) > 0) && html`<div class="tiny faint">${Number(c.share_pct) > 0 ? `حصة ${num(c.share_pct, 1)}%` : ''}${Number(c.share_pct) > 0 && Number(c.rent_monthly) > 0 ? ' · ' : ''}${Number(c.rent_monthly) > 0 ? `إيجار ${money(c.rent_monthly)}` : ''}</div>`}</td>
            <td class="num-col num">${num(c.collected, 0)}</td><td class="num-col num">${num(c.dues, 0)}</td>
            <td class=${`num-col num ${Number(c.outstanding) > 0 ? 't-warn' : ''}`}>${num(c.outstanding, 0)}</td><td class="num-col num">${num(c.expenses, 0)}</td>
            ${owner && html`<td class=${`num-col num strong ${centerNet(c) >= 0 ? 't-ok' : 't-bad'}`}>${num(centerNet(c), 0)}</td>`}
          </tr>`)}</tbody></table></div>`}

      ${(fin.monthly || []).length > 1 && html`<${SectionTitle}>حسب الشهر<//>
        <div class="card"><div class="list">${fin.monthly.map((m) => html`<${Item} key=${m.month} title=${monthName(m.month)} end=${html`<b class="num">${money(m.collected)}</b>`} />`)}</div></div>`}
    `}
  </div>`;
}
