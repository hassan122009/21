// اليوم: حصص التاريخ المعروض، تنقّل بين الأيام، الحصة الحالية بارزة، وإجراءات المالك (إلغاء/نقل/إجازة/حصة إضافية).
import { html, useState, useMemo } from '../lib/kit.js';
import { PageHead, Button, Badge, Callout, Empty, ErrorBox, SkeletonList, Icon, openSheet, showError, useAsync, useLiveRefresh, useInterval, Item } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp, isOwner, canCollect } from '../lib/store.js';
import { href, navigate } from '../lib/router.js';
import { todayISO, addDays, dateLong, relDay, timeRange, money, num, parseISO } from '../lib/fmt.js';
import { SESSION_STATUS, SESSION_KIND } from '../lib/labels.js';
import { addExceptionFlow } from './set-more.js';

const MIN_DAYS = -60, MAX_DAYS = 30;
const mins = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const diff = (iso, base) => Math.round((parseISO(iso) - parseISO(base)) / 86400000);
const nowMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const hhmm = (t) => String(t || '').slice(0, 5);

// الحصة الحالية: التي نافذتها تشمل الآن (الأقرب بداية للتي عليها حضور أولًا)، وإلا التي تبدأ خلال ساعة.
export function pickCurrent(sessions, isToday, now) {
  if (!isToday) return null;
  const open = sessions.filter((s) => s.status === 'open');
  const inside = open.filter((s) => mins(s.start_time) - 15 <= now && now <= mins(s.end_time) + 30);
  if (inside.length) return inside.sort((a, b) => (b.present > 0) - (a.present > 0) || mins(b.start_time) - mins(a.start_time))[0].id;
  const next = open.filter((s) => mins(s.start_time) > now && mins(s.start_time) - now <= 60).sort((a, b) => mins(a.start_time) - mins(b.start_time))[0];
  return next ? next.id : null;
}

function SessionMenu({ s, date, onChanged, close }) {
  const go = (preset) => async () => { close(undefined); const r = await addExceptionFlow({ date, ...preset }); if (r) onChanged(); };
  const rows = [
    { icon: 'x-circle', label: 'إلغاء هذه الحصة', hint: 'لا يُحسب مستحق ولا غياب', run: go({ kind: 'cancel', group_id: s.group_id }) },
    { icon: 'move', label: 'نقل لموعد آخر', hint: 'تُلغى حصة اليوم وتُنشأ حصة في يوم جديد', run: go({ kind: 'move', group_id: s.group_id, start_time: hhmm(s.start_time), end_time: hhmm(s.end_time) }) },
    { icon: 'calendar', label: 'إجازة لكل حصص هذا السنتر', hint: s.center_name, run: go({ kind: 'holiday', center_id: s.center_id }) },
  ];
  return html`<div class="sheet-body"><div class="list">
    ${rows.map((r) => html`<${Item} key=${r.label} lead=${html`<span class="set-ico"><${Icon} name=${r.icon} size=${20} /></span>`} title=${r.label} sub=${r.hint} onClick=${r.run} />`)}
  </div></div>`;
}

function SessionCard({ s, date, current, showCenter, owner, money$, onChanged }) {
  const st = SESSION_STATUS[s.status] || SESSION_STATUS.open;
  const pct = s.expected ? Math.min(100, Math.round((s.present / s.expected) * 100)) : s.present ? 100 : 0;
  const cta = current ? (s.present > 0 ? 'متابعة الحصة' : 'ابدأ الحصة') : null;
  const menu = () => openSheet(SessionMenu, { title: s.group_name, size: 'sm', props: { s, date, onChanged } });
  return html`<div class=${`tdy-card ${current ? 'cur' : ''} ${s.status}`}>
    <a class="tdy-open" href=${href(`/session/${s.id}`)} aria-label=${`${s.group_name} — ${timeRange(s.start_time, s.end_time)}`}>
      <div class="tdy-top">
        <span class="tdy-time num">${timeRange(s.start_time, s.end_time)}</span>
        <span class="tdy-badges">${s.kind !== 'regular' && html`<${Badge} kind="brand">${SESSION_KIND[s.kind]}<//>`}<${Badge} kind=${st.kind}>${st.label}<//></span>
      </div>
      <div class="tdy-title">${s.group_name}</div>
      <div class="small muted">${[s.grade, showCenter && s.center_name].filter(Boolean).join(' — ')}</div>
      ${s.note && html`<div class="small t-warn">${s.note}</div>`}
      ${s.status !== 'cancelled' && html`<div class="tdy-prog">
        <div class="row between small"><span>حضر <b class="num">${num(s.present, 0)}</b> من <b class="num">${num(s.expected, 0)}</b></span>${money$ && s.collected > 0 && html`<span class="num muted">${money(s.collected)}</span>`}</div>
        <div class="tdy-bar"><i style=${{ inlineSize: `${pct}%` }}></i></div>
      </div>`}
      ${cta && html`<span class="btn primary lg block tdy-go"><${Icon} name="scan" size=${22} />${cta}</span>`}
    </a>
    ${owner && s.status !== 'cancelled' && html`<button type="button" class="btn quiet icon tdy-more" aria-label="إجراءات الحصة" onClick=${menu}><${Icon} name="dots-v" size=${22} /></button>`}
  </div>`;
}

export default function Today({ query }) {
  const centerId = useApp((s) => s.centerId);
  const config = useApp((s) => s.config) || {};
  const owner = isOwner();
  const base = todayISO();
  // التاريخ يُقرأ من الرابط (?date=) فيعمل زر الرجوع والروابط المباشرة؛ بلا تاريخ = اليوم
  const date = query && /^\d{4}-\d{2}-\d{2}$/.test(query.date || '') ? query.date : base;
  const setDate = (d) => navigate('/today', { replace: true, query: d === base ? undefined : { date: d } });
  const [now, setNow] = useState(nowMinutes());
  useInterval(() => setNow(nowMinutes()), 60000);
  const offset = diff(date, base);
  const inRange = offset >= MIN_DAYS && offset <= MAX_DAYS;

  const { data, error, loading, reload, refresh } = useAsync(async () => {
    if (inRange) { try { await rpc('ensure_sessions', { p_date: date }); } catch { /* يُعرض ما هو موجود */ } }
    return rpc('get_today', { p_date: date });
  }, [date]);
  useLiveRefresh(refresh, { tables: ['attendance', 'payments', 'sessions'] });

  const centers = (config.centers || []).filter((c) => c.active !== false);
  const groups = (config.groups || []).filter((g) => !g.archived_at);
  const sessions = useMemo(() => ((data && data.sessions) || []).filter((s) => !centerId || s.center_id === centerId).sort((a, b) => mins(a.start_time) - mins(b.start_time)), [data, centerId]);
  const currentId = pickCurrent(sessions, date === base, now);
  const showCenter = centers.length > 1 && !centerId;
  const present = sessions.reduce((n, s) => n + (s.status === 'cancelled' ? 0 : s.present), 0);
  const expected = sessions.reduce((n, s) => n + (s.status === 'cancelled' ? 0 : s.expected), 0);
  const live = sessions.filter((s) => s.status !== 'cancelled').length;
  const collected = sessions.reduce((n, s) => n + (s.collected || 0), 0);
  const seeMoney = owner || canCollect();
  const step = (n) => { const d = addDays(date, n); const o = diff(d, base); if (o >= MIN_DAYS && o <= MAX_DAYS) setDate(d); };
  const extra = async () => { try { await addExceptionFlow({ kind: 'extra', date }); refresh(); } catch (e) { showError(e); } };

  const head = html`<${PageHead} title="اليوم" actions=${date !== base && html`<${Button} variant="ghost" size="sm" onClick=${() => setDate(base)}>العودة لليوم<//>`} />
    <div class="tdy-nav">
      <${Button} variant="ghost" iconOnly icon="chev-start" aria-label="اليوم السابق" disabled=${offset <= MIN_DAYS} onClick=${() => step(-1)} />
      <div class="tdy-date"><div class="h3">${dateLong(date)}</div><div class="small muted">${relDay(date, base)}</div></div>
      <${Button} variant="ghost" iconOnly icon="chev" aria-label="اليوم التالي" disabled=${offset >= MAX_DAYS} onClick=${() => step(1)} />
    </div>`;

  if (groups.length === 0 && config.groups) {
    return html`<div class="page">${head}${owner
      ? html`<${Empty} icon="students" title="ابدأ بإعداد مجموعاتك" hint="أضف سنترًا ومجموعة بمواعيدها، وستظهر حصصك هنا تلقائيًا." action=${html`<${Button} variant="primary" onClick=${() => navigate('/setup')}>ابدأ الإعداد<//>`} />`
      : html`<${Empty} icon="students" title="لا توجد مجموعات بعد" hint="اطلب من المعلم إكمال إعداد السناتر والمجموعات ليظهر لك جدول الحصص." />`}</div>`;
  }

  return html`<div class="page">
    ${head}
    <div class="stack">
      ${!owner && canCollect() && date === base && data && data.collected_today > 0 && html`<${Callout} kind="warn">لديك مبلغ محصَّل اليوم <b class="num">${money(data.collected_today)}</b>. <a href=${href('/accounts/closing')}>أقفل يومك</a> عند الانتهاء.<//>`}
      ${loading ? html`<${SkeletonList} rows=${3} />`
        : error ? html`<${ErrorBox} error=${error} onRetry=${reload} />`
        : html`
          <div class=${`tdy-sum ${seeMoney ? '' : 'two'}`}>
            <div><div class="v num">${num(live, 0)}</div><div class="l">حصص</div></div>
            <div><div class="v num">${num(present, 0)}<span class="faint"> / ${num(expected, 0)}</span></div><div class="l">حضروا</div></div>
            ${seeMoney && html`<div><div class="v num">${money(collected)}</div><div class="l">المحصَّل</div></div>`}
          </div>
          ${sessions.length === 0
            ? html`<${Empty} icon="calendar" title=${date === base ? 'لا توجد حصص اليوم' : 'لا توجد حصص في هذا اليوم'} hint=${owner ? 'يمكنك إضافة حصة إضافية أو تعويضية لهذا اليوم.' : 'لا حصص مجدولة. اطلب من المعلم إضافة حصة إن لزم.'}
                action=${owner && html`<${Button} variant="primary" icon="plus" onClick=${extra}>حصة إضافية أو تعويضية<//>`} />`
            : html`<div class="stack">${sessions.map((s) => html`<${SessionCard} key=${s.id} s=${s} date=${date} current=${s.id === currentId} showCenter=${showCenter} owner=${owner} money$=${seeMoney} onChanged=${refresh} />`)}</div>
                ${owner && html`<div class="tdy-extra"><${Button} variant="ghost" icon="plus" onClick=${extra}>حصة إضافية أو تعويضية<//></div>`}`}`}
    </div>
  </div>`;
}
