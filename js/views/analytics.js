// التحليلات: «اليوم» (حاضرون/غائبون/المحصَّل وحصص اليوم)، «المجموعات» (حضور وواجب ودرجات كل طالب ومتوسط كل امتحان)،
// «المالية» (التحصيل والمتأخرات والمصروفات وصافي الربح التقديري للمعلم فقط).
import { html, useState, useMemo } from '../lib/kit.js';
import { PageHead, Tabs, Stat, Segmented, Select, Chips, Field, Item, Badge, Empty, ErrorBox, SkeletonList, Callout, Icon, useAsync, useLiveRefresh } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp, isOwner, canCollect } from '../lib/store.js';
import { href, navigate } from '../lib/router.js';
import { SESSION_STATUS, ASSESS_KIND, label } from '../lib/labels.js';
import { money, num, pct, todayISO, addDays, dateLong, dateShort, dateNum, timeAr, AR_MONTHS, toLatin } from '../lib/fmt.js';
import { DayNav } from './acc-parts.js';
import FinanceTab from './fin-tab.js';
import { BarChart, Meter, pctKind } from '../lib/charts.js';

const monthName = (m) => `${AR_MONTHS[Number(m.slice(5, 7)) - 1] || m} ${m.slice(0, 4)}`;
const showMoney = () => isOwner() || canCollect();

// ---------------------------------------------------------------- اليوم
function TodayTab() {
  const base = todayISO();
  const [date, setDate] = useState(base);
  const r = useAsync(() => rpc('analytics_today', { p_date: date }), [date]);
  useLiveRefresh(r.refresh, { tables: ['attendance', 'payments', 'sessions'] });
  const d = r.data;
  const cash = showMoney();
  return html`<div class="stack">
    <${DayNav} date=${date} base=${base} onDate=${setDate} />
    ${r.error && html`<${ErrorBox} error=${r.error} onRetry=${r.reload} />`}
    ${r.loading && !d && html`<${SkeletonList} rows=${4} />`}
    ${d && html`
      <div class=${`an-sum ${cash ? '' : 'two'}`}>
        <${Stat} label="حاضرون" value=${html`<span class="num">${num(d.present, 0)}</span>`} kind="ok" sub=${`من ${num(d.expected, 0)} متوقع`} />
        <${Stat} label="غائبون" value=${html`<span class="num">${num(d.absent, 0)}</span>`} kind=${Number(d.absent) > 0 ? 'bad' : ''} />
        ${cash && html`<${Stat} label="المحصَّل" value=${money(d.collected)} />`}
        ${cash && html`<a class="an-link" href=${href('/accounts/overdue')}><${Stat} label="إجمالي المتأخرات" value=${money(d.outstanding_total)} kind=${Number(d.outstanding_total) > 0 ? 'warn' : ''} sub="عرض المتأخرين" /></a>`}
      </div>
      <div class="section-title">حصص اليوم</div>
      ${d.sessions.length === 0
        ? html`<${Empty} icon="calendar" title="لا حصص في هذا اليوم" hint="لم تُفتح أي حصة ولا يوجد موعد مجدول." />`
        : html`<div class="card"><div class="list">${d.sessions.map((s) => html`<${Item} key=${s.id} href=${href(`/session/${s.id}`)} chev
            lead=${html`<span class="an-time num">${timeAr(s.start_time)}</span>`}
            title=${s.group_name}
            sub=${html`${s.center_name} · حضر <span class="num">${num(s.present, 0)}</span> من <span class="num">${num(s.expected, 0)}</span>${cash && Number(s.collected) > 0 ? html` · حُصِّل ${money(s.collected)}` : ''}`}
            end=${html`<${Badge} kind=${(SESSION_STATUS[s.status] || {}).kind || ''}>${label(SESSION_STATUS, s.status)}<//>`} />`)}
        </div></div>`}
    `}
  </div>`;
}

// ---------------------------------------------------------------- المجموعات
const SORTS = [
  { value: 'name', label: 'الاسم' }, { value: 'att', label: 'الأضعف حضورًا' },
  { value: 'hw', label: 'الأضعف واجبًا' }, { value: 'avg', label: 'الأضعف درجات' },
];
const lowFirst = (key) => (a, b) => {
  const x = a[key] === null || a[key] === undefined ? 1e9 : Number(a[key]);
  const y = b[key] === null || b[key] === undefined ? 1e9 : Number(b[key]);
  return x - y || String(a.name).localeCompare(String(b.name), 'ar');
};
function PctCell({ title, v }) {
  const has = v !== null && v !== undefined;
  return html`<div class="an-m"><span class="an-m-l">${title}</span><span class=${`an-m-v num ${has ? `t-${pctKind(v)}` : 'faint'}`}>${has ? pct(v) : '—'}</span><${Meter} value=${has ? v : 0} kind=${has ? undefined : ''} label=${title} /></div>`;
}
function GroupsTab() {
  const config = useApp((s) => s.config);
  const centerId = useApp((s) => s.centerId);
  const groups = useMemo(() => (config?.groups || []).filter((g) => g.active !== false && !g.archived_at && (!centerId || g.center_id === centerId)), [config, centerId]);
  const [gid, setGid] = useState('');
  const [span, setSpan] = useState('30');
  const [sort, setSort] = useState('att');
  const groupId = groups.some((g) => g.id === gid) ? gid : groups[0]?.id || '';
  const today = todayISO();
  const range = span === '30' ? { p_from: addDays(today, -29), p_to: today } : span === 'month' ? { p_from: `${today.slice(0, 7)}-01`, p_to: today } : {};
  const r = useAsync(() => (groupId ? rpc('analytics_group', { p_group_id: groupId, ...range }) : Promise.resolve(null)), [groupId, span]);
  useLiveRefresh(r.refresh, { tables: ['attendance', 'scores'] });
  const d = r.data;
  const students = useMemo(() => {
    const rows = [...((d && d.students) || [])];
    if (sort === 'name') return rows.sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
    return rows.sort(lowFirst(sort === 'att' ? 'att_pct' : sort === 'hw' ? 'hw_pct' : 'avg_pct'));
  }, [d, sort]);
  const sessions = useMemo(() => [...((d && d.sessions) || [])].sort((a, b) => String(a.date).localeCompare(String(b.date))).slice(-24), [d]);

  if (groups.length === 0) return html`<${Empty} icon="students" title="لا توجد مجموعات" hint="أنشئ مجموعة من الإعدادات ثم عُد لمتابعة أداء طلابها." />`;
  return html`<div class="stack">
    <div class="an-filters">
      <${Select} value=${groupId} onValue=${setGid} options=${groups.map((g) => ({ value: g.id, label: g.name }))} aria-label="المجموعة" />
      <${Segmented} value=${span} onValue=${setSpan} options=${[{ value: '30', label: 'آخر 30 يومًا' }, { value: 'month', label: 'هذا الشهر' }, { value: 'all', label: 'كل المدة' }]} />
    </div>
    ${r.error && html`<${ErrorBox} error=${r.error} onRetry=${r.reload} />`}
    ${r.loading && !d && html`<${SkeletonList} rows=${5} />`}
    ${d && html`
      <div class="an-sum">
        <${Stat} label="متوسط الحضور" value=${pct(d.attendance_pct)} kind=${pctKind(d.attendance_pct)} />
        <${Stat} label="الواجب المكتمل" value=${pct(d.homework_pct)} kind=${pctKind(d.homework_pct)} />
        <${Stat} label="متوسط الدرجات" value=${pct(d.avg_score_pct)} kind=${pctKind(d.avg_score_pct)} />
        <${Stat} label="عدد الطلاب" value=${html`<span class="num">${num(d.group.students, 0)}</span>`} />
      </div>

      <div class="section-title">الحضور في كل حصة</div>
      <div class="card pad">${sessions.length === 0
        ? html`<div class="small muted">لا توجد حصص مسجّلة في هذه الفترة.</div>`
        : html`<${BarChart} rows=${sessions.map((s) => ({ label: dateShort(s.date), title: `${dateLong(s.date)}: حضر ${num(s.present, 0)} وغاب ${num(s.absent, 0)} من ${num(s.expected, 0)}`, segs: [{ v: s.present, kind: 'ok' }, { v: s.absent, kind: 'bad' }] }))}
            label=${`الحضور والغياب في ${sessions.length} حصة`} legend=${[{ kind: 'ok', label: 'حضور' }, { kind: 'bad', label: 'غياب' }]} />`}</div>

      <div class="row between wrap"><div class="section-title">الطلاب</div><${Chips} value=${sort} onValue=${setSort} options=${SORTS} scroll /></div>
      ${students.length === 0 ? html`<${Empty} icon="user" title="لا طلاب في المجموعة" />`
        : html`<div class="card"><div class="list">${students.map((s) => html`<div class="an-stu" key=${s.student_id}>
            <a class="an-stu-n" href=${href(`/students/${s.student_id}`)}><b>${s.name}</b><span class="tiny faint num ltr">${s.code}</span></a>
            <${PctCell} title="الحضور" v=${s.att_pct} /><${PctCell} title="الواجب" v=${s.hw_pct} /><${PctCell} title="الدرجات" v=${s.avg_pct} />
          </div>`)}</div></div>`}

      <div class="section-title">الامتحانات والواجبات المُدرجة</div>
      ${(d.assessments || []).length === 0 ? html`<${Empty} icon="grades" title="لا درجات في هذه الفترة" />`
        : html`<div class="card"><div class="list">${d.assessments.map((a) => html`<${Item} key=${a.id} href=${href(`/grades/${a.id}/results`)} chev
            title=${a.title}
            sub=${html`${label(ASSESS_KIND, a.kind)} · ${dateNum(a.held_on)} · من <span class="num">${num(a.total, 0)}</span> · أدنى <span class="num">${num(a.min, 1)}</span> وأعلى <span class="num">${num(a.max, 1)}</span>`}
            end=${html`<div class="an-as"><b class=${`num t-${pctKind(a.avg_pct)}`}>${pct(a.avg_pct)}</b><${Meter} value=${a.avg_pct} label=${`متوسط ${a.title}`} /></div>`} />`)}
        </div></div>`}
    `}
  </div>`;
}

// ---------------------------------------------------------------- الشاشة
const TABS = [{ value: 'today', label: 'اليوم' }, { value: 'groups', label: 'المجموعات' }, { value: 'finance', label: 'المالية' }];
export default function Analytics({ query }) {
  const tab = TABS.some((t) => t.value === query?.tab) ? query.tab : 'today';
  const tabs = showMoney() ? TABS : TABS.filter((t) => t.value !== 'finance');
  const cur = tabs.some((t) => t.value === tab) ? tab : 'today';
  return html`<div class="page wide stack">
    <${PageHead} title="التحليلات" back backTo="/more" />
    <${Tabs} value=${cur} onValue=${(t) => navigate('/more/analytics', { replace: true, query: { tab: t } })} tabs=${tabs} />
    ${cur === 'today' ? html`<${TodayTab} />` : cur === 'groups' ? html`<${GroupsTab} />` : html`<${FinanceTab} />`}
  </div>`;
}
