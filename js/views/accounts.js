// الحسابات: ملخص اليوم لكل سنتر، تحصيل سريع من أي طالب، بطاقات الدخول (المتأخرون، المدفوعات، الإقفال، المصروفات)،
// مستحق إضافي وخصم/تسوية، ولمحة الشهر وصافي الربح التقديري للمعلم.
import { html, useState } from '../lib/kit.js';
import { PageHead, Button, Badge, Callout, Empty, ErrorBox, SkeletonList, Icon, Item, Avatar, Money, SearchBox, Segmented, Help, useAsync, useLiveRefresh, useDebounced } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp, isOwner, canCollect } from '../lib/store.js';
import { href, navigate } from '../lib/router.js';
import { openCollect } from '../lib/collect.js';
import { todayISO, money, num, plural, AR_MONTHS } from '../lib/fmt.js';
import { balanceInfo, BILLING } from '../lib/labels.js';
import { DayNav, netProfit, openChargeFlow } from './acc-parts.js';
import FinanceTab from './fin-tab.js';

function QuickCollect({ onDone }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 220);
  const term = dq.trim();
  const { data, loading } = useAsync(() => (term ? rpc('search_students', { p_q: term, p_limit: 6 }) : Promise.resolve([])), [term]);
  const list = Array.isArray(data) ? data : (data && data.rows) || [];
  const collect = async (s) => {
    const r = await openCollect({ student: { id: s.id, name: s.name, code: s.code }, balance: s.balance });
    if (r) { setQ(''); onDone(); }
  };
  return html`<section class="acc-quick">
    <h2 class="section-title"><span>تحصيل من طالب</span></h2>
    <${SearchBox} value=${q} onValue=${setQ} placeholder="اكتب اسم الطالب أو كوده" aria-label="بحث عن طالب للتحصيل" />
    ${term && html`<div class="card acc-quick-res">
      ${loading ? html`<div class="small muted" style="padding:12px">جارٍ البحث…</div>`
        : list.length === 0 ? html`<div class="small muted" style="padding:12px">لا يوجد طالب بهذا البحث.</div>`
        : html`<div class="list">${list.map((s) => { const b = balanceInfo(s.balance); return html`<${Item} key=${s.id} lead=${html`<${Avatar} name=${s.name} />`} title=${s.name}
            sub=${html`<span class="num ltr">${s.code}</span>${s.groups ? ` — ${s.groups}` : ''}`}
            end=${html`<span class="acc-qend"><${Badge} kind=${b.kind}>${b.label}<//><span class="btn ok sm"><${Icon} name="cash" size=${18} />تحصيل</span></span>`}
            onClick=${() => collect(s)} />`; })}</div>`}
    </div>`}
  </section>`;
}

function Tile({ to, icon, title, value, sub, kind }) {
  return html`<a class=${`acc-tile ${kind || ''}`} href=${href(to)}>
    <span class="acc-tile-ico"><${Icon} name=${icon} size=${22} /></span>
    <span class="acc-tile-t">${title}</span>
    <span class="acc-tile-v">${value}</span>
    ${sub && html`<span class="acc-tile-s">${sub}</span>`}
  </a>`;
}

const CLOSING_TEXT = { submitted: 'أُرسل — بانتظار تأكيد المعلم', confirmed: 'تم تأكيد الاستلام', rejected: 'رُفض — أعد الإقفال' };

// مبدّل العرض للمعلم: «يوم» (تفاصيل يوم واحد) أو «فترة» (آخر عدة أيام / يوم / شهر معيّن مع التحليل المالي)
function ModeSwitch({ mode }) {
  return html`<div class="acc-mode"><${Segmented} value=${mode} onValue=${(v) => navigate('/accounts', { replace: true, query: v === 'period' ? { mode: 'period' } : undefined })}
      options=${[{ value: 'day', label: 'يوم' }, { value: 'period', label: 'فترة وتحليل مالي' }]} />
    <${Help} text="«يوم»: تفاصيل يوم واحد (التحصيل والمتأخرون والإقفال). «فترة وتحليل مالي»: ملخص لآخر عدة أيام أو يوم أو شهر تختاره، مع صافي الربح ومستحقات السناتر وتسجيل ما سدّدته للسنتر." /></div>`;
}

export default function Accounts({ query }) {
  const owner = isOwner();
  if (owner && query && query.mode === 'period') {
    return html`<div class="page acc-page"><${PageHead} title="الحسابات" /><div class="stack"><${ModeSwitch} mode="period" /><${FinanceTab} /></div></div>`;
  }
  return html`<${DayMode} query=${query} switcher=${owner ? html`<${ModeSwitch} mode="day" />` : null} />`;
}

function DayMode({ query, switcher }) {
  const owner = isOwner();
  const collectOk = owner || canCollect();
  const centerId = useApp((s) => s.centerId);
  const meId = useApp((s) => s.me && s.me.staff && s.me.staff.id);
  const base = todayISO();
  const q = query && /^\d{4}-\d{2}-\d{2}$/.test(query.date || '') && query.date <= base ? query.date : base;
  const date = q;
  const setDate = (d) => navigate('/accounts', { replace: true, query: d === base ? undefined : { date: d } });

  // المساعد بلا صلاحية التحصيل لا يطلب شيئًا (الخادم يرفض أصلًا): تظهر له الشاشة المقفلة فقط
  const day = useAsync(() => (collectOk ? rpc('daily_summary', { p_date: date }) : Promise.resolve(null)), [date, collectOk]);
  const clo = useAsync(() => (collectOk ? rpc('list_closings', { p_from: date, p_to: date }) : Promise.resolve(null)), [date, collectOk]);
  const od = useAsync(() => (collectOk ? rpc('overdue_list', centerId ? { p_center_id: centerId, p_limit: 1 } : { p_limit: 1 }) : Promise.resolve(null)), [centerId, collectOk]);
  const fin = useAsync(() => (owner ? rpc('analytics_finance', centerId ? { p_center_id: centerId } : {}) : Promise.resolve(null)), [owner, centerId]);
  const refreshAll = () => { day.refresh(); clo.refresh(); od.refresh(); fin.refresh(); };
  useLiveRefresh(refreshAll, { tables: ['payments', 'day_closings'] });

  if (!collectOk) {
    return html`<div class="page"><${PageHead} title="الحسابات" />
      <${Empty} icon="lock" title="الحسابات للمعلم ومن لديه صلاحية التحصيل" hint="اطلب من المعلم تفعيل صلاحية التحصيل لحسابك من «المزيد ← الإعدادات ← المساعدون»." /></div>`;
  }

  const centers = ((day.data && day.data.centers) || []).filter((c) => !centerId || c.center_id === centerId);
  const total = centers.reduce((n, c) => n + Number(c.collected || 0), 0);
  const receipts = centers.reduce((n, c) => n + Number(c.receipts || 0), 0);
  const voided = centers.reduce((n, c) => n + Number(c.voided || 0), 0);
  const mineCollected = centers.reduce((n, c) => n + (c.by_staff || []).filter((b) => b.staff_id === meId).reduce((m, b) => m + Number(b.amount || 0), 0), 0);
  const closings = clo.data || [];
  const mine = closings.find((c) => c.staff_id === meId);
  const pending = owner ? closings.filter((c) => c.status === 'submitted' && c.staff_id !== meId).length : 0;
  const odTotal = od.data ? Number(od.data.total || 0) : 0;
  const odCount = num(od.data ? od.data.count : 0, 0);
  const np = fin.data ? netProfit(fin.data) : null;
  const monthName = fin.data ? AR_MONTHS[Number(String(fin.data.from).slice(5, 7)) - 1] : '';
  const showCenters = centers.length > 1 || centers.some((c) => (c.by_staff || []).length > 1);

  const closingSub = mine ? CLOSING_TEXT[mine.status]
    : mineCollected > 0 ? `لم تُقفل بعد — عهدتك ${money(mineCollected)}` : 'لا تحصيل لك في هذا اليوم';
  const closingKind = mine ? (mine.status === 'confirmed' ? 'ok' : mine.status === 'rejected' ? 'bad' : '') : mineCollected > 0 ? 'warn' : '';

  const charge = async (mode) => { const r = await openChargeFlow({ mode }); if (r && r.ok) refreshAll(); };

  return html`<div class="page acc-page">
    <${PageHead} title="الحسابات" />
    ${switcher}
    <${DayNav} date=${date} base=${base} onDate=${setDate} />
    <div class="stack">
      ${day.loading ? html`<${SkeletonList} rows=${3} />`
        : day.error ? html`<${ErrorBox} error=${day.error} onRetry=${day.reload} />`
        : html`
        <section class="acc-hero" aria-label="المحصَّل">
          <div class="acc-hero-l">المحصَّل ${date === base ? 'اليوم' : 'في هذا اليوم'}</div>
          <div class="acc-hero-v"><${Money} value=${total} /></div>
          <div class="acc-hero-s small muted">
            <span>${plural(receipts, 'إيصال', 'إيصالان', 'إيصالات')}</span>
            ${voided > 0 && html`<span class="t-bad">${plural(voided, 'إيصال ملغي', 'إيصالان ملغيان', 'إيصالات ملغاة')}</span>`}
          </div>
        </section>`}

      <${QuickCollect} onDone=${refreshAll} />

      <div class="acc-tiles">
        <${Tile} to="/accounts/overdue" icon="alert" title="المتأخرون" kind=${odTotal > 0 ? 'bad' : ''}
          value=${od.loading ? '…' : html`<span class="num">${odCount}</span>`} sub=${od.loading ? '' : odTotal > 0 ? html`مجموع <b class="num">${money(odTotal)}</b>` : 'لا متأخرين'} />
        <${Tile} to="/accounts/payments" icon="receipt" title="سجل المدفوعات" value=${html`<span class="num">${num(receipts, 0)}</span>`} sub=${date === base ? 'إيصال اليوم' : 'إيصال في هذا اليوم'} />
        <${Tile} to=${`/accounts/closing${date === base ? '' : `?date=${date}`}`} icon="lock" title="إقفال اليوم" kind=${closingKind}
          value=${mine ? html`<${Badge} kind=${closingKind || 'brand'}>${mine.status === 'confirmed' ? 'مؤكد' : mine.status === 'rejected' ? 'مرفوض' : 'أُرسل'}<//>` : mineCollected > 0 ? html`<span class="num">${money(mineCollected)}</span>` : '—'}
          sub=${pending > 0 ? html`<b class="t-warn">${plural(pending, 'إقفال ينتظر تأكيدك', 'إقفالان ينتظران تأكيدك', 'إقفالات تنتظر تأكيدك')}</b>` : closingSub} />
        ${owner && html`<${Tile} to="/accounts/expenses" icon="wallet" title="المصروفات" value=${np ? html`<span class="num">${money(np.expenses)}</span>` : '—'} sub=${np ? `مصروفات ${monthName}` : 'إيجار، كهرباء، مرتبات…'} />`}
      </div>

      <div class="acc-actions">
        <${Button} variant="ghost" icon="plus" onClick=${() => charge('extra')}>مستحق إضافي<//>
        ${owner && html`<${Button} variant="ghost" icon="percent" onClick=${() => charge('adjustment')}>خصم / تسوية<//>`}
      </div>

      ${showCenters && !day.loading && html`<section>
        <h2 class="section-title"><span>حسب السنتر</span></h2>
        <div class="card"><div class="list">
          ${centers.map((c) => html`<div class="acc-center" key=${c.center_id}>
            <div class="row between"><b>${c.center_name}</b><${Money} value=${c.collected} /></div>
            <div class="small muted">${plural(Number(c.receipts || 0), 'إيصال', 'إيصالان', 'إيصالات')}${Number(c.voided) > 0 ? ` — ${num(c.voided, 0)} ملغي` : ''}</div>
            ${(c.by_staff || []).length > 0 && html`<div class="acc-staff">${c.by_staff.map((b) => html`<span class="acc-staff-i" key=${b.staff_id || 'x'}>${b.name || 'غير معروف'}: <b class="num">${money(b.amount)}</b></span>`)}</div>`}
          </div>`)}
        </div></div>
      </section>`}

      ${owner && np && html`<section>
        <h2 class="section-title"><span>لمحة ${monthName}</span><a class="small" href=${href('/more/analytics', { tab: 'finance' })}>تفاصيل أكثر</a></h2>
        <div class="card pad"><div class="acc-snap">
          <div><div class="acc-snap-v num">${money(np.collected)}</div><div class="acc-snap-l">المحصَّل</div></div>
          <div><div class="acc-snap-v num">${money(np.share + np.rent)}</div><div class="acc-snap-l">نصيب السناتر والإيجار</div></div>
          <div><div class="acc-snap-v num">${money(np.expenses)}</div><div class="acc-snap-l">المصروفات</div></div>
          <div class=${np.net >= 0 ? 'ok' : 'bad'}><div class="acc-snap-v num">${money(np.net)}</div><div class="acc-snap-l">الصافي التقديري</div></div>
        </div>
        <div class="tiny faint" style="margin-top:10px">الصافي = المحصَّل − نسبة السناتر − الإيجار الشهري − المصروفات. تُضبط نسبة كل سنتر وإيجاره من «الإعدادات ← السناتر».</div></div>
      </section>`}

      <section>
        <h2 class="section-title"><span>كيف تُحسب المستحقات؟</span></h2>
        <div class="card pad acc-billing">
          ${Object.values(BILLING).map((b) => html`<div key=${b.label}><b>${b.label}</b><span class="small muted"> — ${b.hint}</span></div>`)}
          <div class="tiny faint">يحسب الخادم المستحق تلقائيًا عند تسجيل الحضور، فلا حاجة لإضافته يدويًا. استخدم «مستحق إضافي» للملازم والكتب وما شابه.</div>
        </div>
      </section>
    </div>
  </div>`;
}
