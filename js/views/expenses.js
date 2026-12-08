// المصروفات (للمعلم): مصروفات الشهر بإجمالي وإضافة وحذف، مع شرح كيف تدخل في صافي الربح مع نسبة السنتر والإيجار.
import { html, useState, useMemo } from '../lib/kit.js';
import { PageHead, Button, Badge, Field, Input, Select, Chips, Empty, ErrorBox, SkeletonList, Icon, Money, openSheet, confirmDialog, toast, showError, useAsync, useLiveRefresh } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp, isOwner } from '../lib/store.js';
import { todayISO, dateShort, money, num, toLatin, AR_MONTHS } from '../lib/fmt.js';
import { netProfit } from './acc-parts.js';

const HINTS = ['إيجار', 'كهرباء', 'مياه', 'إنترنت', 'طباعة وتصوير', 'مرتبات', 'صيانة', 'أدوات'];
const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
const monthRange = (ym) => ({ from: `${ym}-01`, to: `${ym}-${String(lastDay(ym)).padStart(2, '0')}` });
const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const monthLabel = (ym) => { const [y, m] = ym.split('-').map(Number); return `${AR_MONTHS[m - 1]} ${y}`; };

function ExpenseForm({ centers, month, close }) {
  const today = todayISO();
  const [f, setF] = useState({ title: '', amount: '', date: today.startsWith(month) ? today : `${month}-01`, center_id: '' });
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const up = (k) => (v) => { setF((s) => ({ ...s, [k]: v })); setErr((e) => ({ ...e, [k]: '' })); };
  const submit = async () => {
    if (busy) return;
    const a = Number(toLatin(f.amount).replace(/[٫,]/g, '.'));
    const e = {};
    if (!f.title.trim()) e.title = 'اكتب بيان المصروف.';
    if (!Number.isFinite(a) || a <= 0) e.amount = 'اكتب مبلغًا أكبر من صفر.';
    if (!f.date) e.date = 'اختر التاريخ.';
    if (Object.keys(e).length) return setErr(e);
    setBusy(true);
    try {
      await rpc('add_expense', { p: { title: f.title.trim(), amount: a, spent_on: f.date, center_id: f.center_id || null } });
      toast.ok('تمت إضافة المصروف');
      close({ ok: true, date: f.date });
    } catch (x) { showError(x); setBusy(false); }
  };
  return html`<div class="sheet-body"><div class="stack">
      <${Field} label="البيان" required error=${err.title}><${Input} value=${f.title} onValue=${up('title')} placeholder="مثال: إيجار القاعة" maxLength="80" autofocus /><//>
      <${Chips} scroll value=${f.title} onValue=${up('title')} options=${HINTS.map((t) => ({ value: t, label: t }))} />
      <div class="grid-2">
        <${Field} label="المبلغ" required error=${err.amount}><${Input} digits inputMode="decimal" value=${f.amount} onValue=${up('amount')} placeholder="0" /><//>
        <${Field} label="التاريخ" required error=${err.date}><${Input} type="date" value=${f.date} onValue=${up('date')} /><//>
      </div>
      <${Field} label="يخص سنتر؟" hint="اتركه «مصروف عام» إن كان لا يخص سنترًا بعينه.">
        <${Select} value=${f.center_id} onValue=${up('center_id')} placeholder="مصروف عام (كل السناتر)" options=${centers.map((c) => ({ value: c.id, label: c.name }))} />
      <//>
    </div></div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close()}>إلغاء<//><${Button} variant="primary" busy=${busy} icon="plus" onClick=${submit}>إضافة المصروف<//></div>`;
}

function OwnerExpenses() {
  const config = useApp((s) => s.config) || {};
  const centers = (config.centers || []).filter((c) => c.active !== false);
  const [ym, setYm] = useState(todayISO().slice(0, 7));
  const { from, to } = monthRange(ym);
  const cur = todayISO().slice(0, 7);

  const list = useAsync(() => rpc('list_expenses', { p_from: from, p_to: to }), [ym]);
  const fin = useAsync(() => rpc('analytics_finance', { p_from: from, p_to: to }), [ym]);
  const refreshAll = () => { list.refresh(); fin.refresh(); };
  useLiveRefresh(refreshAll, { tables: ['payments'] });

  const rows = list.data || [];
  const total = rows.reduce((n, e) => n + Number(e.amount), 0);
  const np = useMemo(() => netProfit(fin.data), [fin.data]);

  const add = async () => {
    const r = await openSheet(ExpenseForm, { title: 'مصروف جديد', size: 'sm', props: { centers, month: ym } });
    if (r && r.ok) { if (r.date && r.date.slice(0, 7) !== ym) setYm(r.date.slice(0, 7)); else refreshAll(); }
  };
  const del = async (e) => {
    const ok = await confirmDialog({ title: 'حذف المصروف', message: `حذف «${e.title}» بمبلغ ${money(e.amount)}؟ سيتغير صافي الربح تبعًا لذلك.`, confirmText: 'حذف', danger: true });
    if (!ok) return;
    try { await rpc('delete_expense', { p_id: e.id }); toast.ok('تم حذف المصروف'); refreshAll(); } catch (x) { showError(x); }
  };

  return html`<div class="page exp-page">
    <${PageHead} title="المصروفات" back backTo="/accounts" actions=${html`<${Button} variant="primary" icon="plus" onClick=${add}>مصروف جديد<//>`} />
    <div class="tdy-nav">
      <${Button} variant="ghost" iconOnly icon="chev-start" aria-label="الشهر السابق" onClick=${() => setYm(shiftMonth(ym, -1))} />
      <div class="tdy-date"><div class="h3">${monthLabel(ym)}</div><div class="small muted">${ym === cur ? 'هذا الشهر' : ''}</div></div>
      <${Button} variant="ghost" iconOnly icon="chev" aria-label="الشهر التالي" disabled=${ym >= cur} onClick=${() => setYm(shiftMonth(ym, 1))} />
    </div>
    <div class="stack">
      <section class="exp-sum">
        <div class="small muted">إجمالي مصروفات الشهر</div>
        <div class="exp-sum-v"><${Money} value=${total} /></div>
        <div class="small muted">${num(rows.length, 0)} بند</div>
      </section>

      ${np && html`<section>
        <h2 class="section-title"><span>صافي ربح ${monthLabel(ym)} (تقديري)</span></h2>
        <div class="card pad"><dl class="exp-net">
          <div><dt>المحصَّل من الطلاب</dt><dd class="num t-ok">+ ${money(np.collected)}</dd></div>
          <div><dt>نصيب السناتر (نسبة من المحصَّل)</dt><dd class="num">− ${money(np.share)}</dd></div>
          <div><dt>إيجار السناتر الشهري</dt><dd class="num">− ${money(np.rent)}</dd></div>
          <div><dt>المصروفات المسجَّلة</dt><dd class="num">− ${money(np.expenses)}</dd></div>
          <div class=${`exp-net-t ${np.net >= 0 ? 'ok' : 'bad'}`}><dt>الصافي</dt><dd class="num">${money(np.net)}</dd></div>
        </dl>
        <div class="tiny faint" style="margin-top:8px">تُضبط نسبة كل سنتر وإيجاره من «المزيد ← الإعدادات ← السناتر». المحصَّل هنا هو ما دخل فعلًا (لا المستحق).</div></div>
      </section>`}

      ${list.loading ? html`<${SkeletonList} rows=${4} />`
        : list.error ? html`<${ErrorBox} error=${list.error} onRetry=${list.reload} />`
        : rows.length === 0 ? html`<${Empty} icon="wallet" title="لا توجد مصروفات في هذا الشهر" hint="سجّل الإيجار والكهرباء والمرتبات وغيرها ليظهر صافي ربحك بدقة."
            action=${html`<${Button} variant="primary" icon="plus" onClick=${add}>مصروف جديد<//>`} />`
        : html`<div class="card"><div class="list">${rows.map((e) => html`<div class="exp-row" key=${e.id}>
            <div class="exp-main"><div class="exp-t">${e.title}</div>
              <div class="small muted"><span class="num">${dateShort(e.spent_on)}</span> — ${e.center_name || 'مصروف عام'}</div></div>
            <span class="exp-amt"><${Money} value=${e.amount} /></span>
            <button type="button" class="btn quiet icon sm" aria-label=${`حذف ${e.title}`} onClick=${() => del(e)}><${Icon} name="trash" size=${20} /></button>
          </div>`)}</div></div>`}
    </div>
  </div>`;
}

export default function Expenses() {
  if (!isOwner()) {
    return html`<div class="page"><${PageHead} title="المصروفات" back backTo="/accounts" />
      <${Empty} icon="lock" title="المصروفات للمعلم فقط" hint="يسجّل المعلم الإيجار والكهرباء والمرتبات ليظهر صافي الربح. اطلب منه ما تحتاجه." /></div>`;
  }
  return html`<${OwnerExpenses} />`;
}
