// الإعدادات (للمعلم فقط): قائمة الأقسام + قسما السناتر والمجموعات. باقي الأقسام في set-org / set-staff / set-more.
import { html, useState } from '../lib/kit.js';
import { PageHead, Item, Icon, Badge, Button, Empty, Callout, Tiles, Tile, SectionTitle, openSheet } from '../lib/ui.js';
import { useApp, isOwner } from '../lib/store.js';
import { href, navigate } from '../lib/router.js';
import { plural, num, money, todayISO } from '../lib/fmt.js';
import { CenterForm, GroupForm, scheduleText, priceText } from './set-forms.js';
import { OrgSection } from './set-org.js';
import { StaffSection } from './set-staff.js';
import { TemplatesSection, ExceptionsSection, TermsSection, DemoSection, AppearanceSection } from './set-more.js';

const lead = (icon) => html`<span class="set-ico"><${Icon} name=${icon} size=${20} /></span>`;

// ------------------------------------------------------------ السناتر
function CentersSection() {
  const config = useApp((s) => s.config) || {};
  const centers = config.centers || [];
  const groups = (config.groups || []).filter((g) => !g.archived_at);
  const open = (center) => openSheet(CenterForm, { title: center ? 'تعديل السنتر' : 'سنتر جديد', props: { center } });
  const money2 = (c) => [Number(c.share_pct) > 0 && `نسبة السنتر ${num(c.share_pct)}%`, Number(c.rent_monthly) > 0 && `إيجار ${money(c.rent_monthly)} شهريًا`].filter(Boolean).join(' — ') || 'بلا نسبة أو إيجار';
  return html`<div class="stack-lg">
    <${Callout}>نسبة السنتر من الإيراد والإيجار الشهري تدخل في حساب صافي ربحك في الحسابات والتحليلات.<//>
    ${centers.length === 0
      ? html`<${Empty} icon="home" title="لا توجد سناتر" hint="أضف السنتر الذي تدرّس فيه لتبدأ." action=${html`<${Button} variant="primary" icon="plus" onClick=${() => open()}>إضافة سنتر<//>`} />`
      : html`<div class="card"><div class="list">
          ${centers.map((c) => html`<${Item} key=${c.id} lead=${lead('home')} title=${c.name} sub=${c.address || 'بلا عنوان'} chev onClick=${() => open(c)}
            end=${html`${c.active === false && html`<${Badge} kind="mute">متوقف<//>`}<${Badge} kind="mute">${plural(groups.filter((g) => g.center_id === c.id).length, 'مجموعة', 'مجموعتان', 'مجموعات')}<//>`}>
            <div class="item-sub">${money2(c)}</div><//>`)}
        </div></div>
        <div><${Button} variant="primary" icon="plus" onClick=${() => open()}>إضافة سنتر<//></div>`}
  </div>`;
}

// ------------------------------------------------------------ المجموعات
function GroupRow({ g, open }) {
  return html`<${Item} lead=${lead('students')} title=${g.name} sub=${scheduleText(g.schedule)} chev onClick=${() => open(g)}
    end=${html`${g.active === false && !g.archived_at && html`<${Badge} kind="warn">موقوفة<//>`}<${Badge} kind="mute">${plural(Number(g.student_count) || 0, 'طالب', 'طالبان', 'طلاب')}<//>`}>
    <div class="item-sub">${g.grade ? `${g.grade} — ` : ''}${priceText(g)}</div><//>`;
}

function GroupsSection() {
  const config = useApp((s) => s.config) || {};
  const centers = config.centers || [];
  const all = config.groups || [];
  const live = all.filter((g) => !g.archived_at);
  const old = all.filter((g) => g.archived_at);
  const [showOld, setShowOld] = useState(false);
  const open = (group, centerId) => openSheet(GroupForm, { title: group ? 'تعديل المجموعة' : 'مجموعة جديدة', size: 'lg', props: { group, centerId } });
  if (centers.length === 0) {
    return html`<${Empty} icon="home" title="أضف سنترًا أولًا" hint="المجموعات تتبع السنتر الذي تُدرَّس فيه."
      action=${html`<${Button} variant="primary" onClick=${() => navigate('/more/settings/centers')}>إضافة سنتر<//>`} />`;
  }
  return html`<div class="stack-lg">
    <${Callout}>كل مجموعة لها طريقة حساب (بالحصة أو شهريًا أو باقة) ومواعيد أسبوعية، ومنها تُجهَّز حصص كل يوم تلقائيًا.<//>
    ${centers.map((c) => {
      const list = live.filter((g) => g.center_id === c.id);
      return html`<div class="stack-sm" key=${c.id}>
        <div class="section-title"><span>${c.name}</span><${Button} variant="quiet" size="sm" icon="plus" onClick=${() => open(null, c.id)}>مجموعة<//></div>
        ${list.length
          ? html`<div class="card"><div class="list">${list.map((g) => html`<${GroupRow} key=${g.id} g=${g} open=${open} />`)}</div></div>`
          : html`<div class="small muted set-empty-note">لا توجد مجموعات في هذا السنتر بعد.</div>`}
      </div>`;
    })}
    ${old.length > 0 && html`<div class="stack-sm">
      <button type="button" class="section-title set-toggle" aria-expanded=${showOld} onClick=${() => setShowOld(!showOld)}><span>مجموعات الأعوام السابقة (${num(old.length, 0)})</span><${Icon} name=${showOld ? 'chev-up' : 'chev-down'} size=${18} /></button>
      ${showOld && html`<div class="card"><div class="list">${old.map((g) => html`<${GroupRow} key=${g.id} g=${g} open=${open} />`)}</div></div>`}
    </div>`}
  </div>`;
}

// ------------------------------------------------------------ الأقسام
const SECTIONS = [
  { id: 'org', title: 'المساحة', icon: 'building', tone: 'indigo', Comp: OrgSection, box: 0 },
  { id: 'centers', title: 'السناتر', icon: 'home', tone: 'sky', Comp: CentersSection, box: 0 },
  { id: 'groups', title: 'المجموعات والمواعيد', icon: 'calendar', tone: 'teal', Comp: GroupsSection, box: 0 },
  { id: 'staff', title: 'المساعدون', icon: 'user-plus', tone: 'violet', Comp: StaffSection, box: 0 },
  { id: 'templates', title: 'قوالب الرسائل', icon: 'chat', tone: 'green', Comp: TemplatesSection, box: 1 },
  { id: 'exceptions', title: 'إجازات وتغيير المواعيد', icon: 'swap', tone: 'orange', Comp: ExceptionsSection, box: 1 },
  { id: 'terms', title: 'العام الدراسي', icon: 'book', tone: 'amber', Comp: TermsSection, box: 1 },
  { id: 'demo', title: 'بيانات تجريبية', icon: 'database', tone: 'slate', Comp: DemoSection, box: 2 },
  { id: 'appearance', title: 'المظهر والصوت', icon: 'sun', tone: 'pink', Comp: AppearanceSection, box: 2 },
];
const BY_ID = Object.fromEntries(SECTIONS.map((s) => [s.id, s]));
const THEME = { auto: 'تلقائي', light: 'فاتح', dark: 'داكن' };

function Home() {
  const me = useApp((s) => s.me);
  const theme = useApp((s) => s.theme);
  const config = useApp((s) => s.config) || {};
  const centers = config.centers || [];
  const groups = (config.groups || []).filter((g) => !g.archived_at);
  const staff = (config.staff || []).filter((s) => s.role !== 'owner');
  const invites = config.invites || [];
  const today = todayISO();
  const upcoming = (config.exceptions || []).filter((x) => String(x.date).slice(0, 10) >= today).length;
  const cur = (config.terms || []).find((t) => t.status === 'active');
  const sub = {
    org: me?.org?.name || '',
    centers: centers.length ? plural(centers.length, 'سنتر واحد', 'سنتران', 'سناتر') : 'لم يُضَف سنتر بعد',
    groups: groups.length ? plural(groups.length, 'مجموعة واحدة', 'مجموعتان', 'مجموعات') : 'لم تُضَف مجموعة بعد',
    staff: staff.length || invites.length ? [staff.length && plural(staff.length, 'مساعد واحد', 'مساعدان', 'مساعدون'), invites.length && plural(invites.length, 'دعوة معلّقة', 'دعوتان معلّقتان', 'دعوات معلّقة')].filter(Boolean).join(' — ') : 'لا يوجد مساعدون',
    templates: plural((config.templates || []).length, 'قالب', 'قالبان', 'قوالب'),
    exceptions: upcoming ? plural(upcoming, 'تغيير قادم', 'تغييران قادمان', 'تغييرات قادمة') : 'لا توجد تغييرات قادمة',
    terms: cur?.name || 'لا يوجد عام جارٍ',
    demo: me?.org?.settings?.demo ? 'مفعّلة الآن' : 'لتجربة التطبيق',
    appearance: THEME[theme] || THEME.auto,
  };
  const boxes = [[0, 'المساحة والفريق', 'بيانات مساحتك وسناترك ومجموعاتك ومن يساعدك.'], [1, 'الرسائل والمواعيد', 'قوالب الرسائل للأولياء، والإجازات، والعام الدراسي.'], [2, 'أخرى', null]];
  const incomplete = centers.length === 0 || groups.length === 0;
  let i = 0;
  return html`<div class="page wide">
    <${PageHead} title="الإعدادات" back backTo="/more" />
    ${incomplete && html`<div style="margin-bottom:12px"><${Callout} kind="warn">لم تكمل الإعداد الأول بعد.
      <div style="margin-top:8px"><${Button} variant="primary" size="sm" onClick=${() => navigate('/setup')}>أكمل الإعداد<//></div><//></div>`}
    <div class="stack-lg">
      ${boxes.map(([b, title, help]) => html`<section key=${b} class="stack-sm">
        <${SectionTitle} help=${help}>${title}<//>
        <${Tiles}>
          ${SECTIONS.filter((s) => s.box === b).map((s) => html`<${Tile} key=${s.id} index=${i++} icon=${s.icon} tone=${s.tone} title=${s.title} sub=${sub[s.id]} href=${href(`/more/settings/${s.id}`)} />`)}
        <//>
      </section>`)}
    </div>
  </div>`;
}

function Blocked() {
  return html`<div class="page"><${PageHead} title="الإعدادات" back backTo="/more" />
    <${Empty} icon="lock" title="للمعلم فقط" hint="إعدادات المساحة يديرها المعلم. اطلب منه التعديل إن احتجت." /></div>`;
}

export default function Settings({ params }) {
  if (!isOwner()) return html`<${Blocked} />`;
  const id = params && params.section;
  if (!id) return html`<${Home} />`;
  const S = BY_ID[id];
  if (!S) {
    return html`<div class="page"><${PageHead} title="الإعدادات" back backTo="/more/settings" />
      <${Empty} icon="search" title="هذا القسم غير موجود" action=${html`<${Button} variant="primary" onClick=${() => navigate('/more/settings')}>العودة للإعدادات<//>`} /></div>`;
  }
  return html`<div class="page"><${PageHead} title=${S.title} back backTo="/more/settings" /><${S.Comp} /></div>`;
}
