// معالج الإعداد الأول: السناتر ← المجموعات ← الكروت ← المساعدون ← جاهز.
// قابل للاستئناف: يبدأ من أول خطوة ناقصة (حسب get_config) ويتذكر الخطوة في هذه الجلسة.
import { html, useState, useEffect } from '../lib/kit.js';
import { PageHead, Button, Field, Input, Switch, Callout, Item, Badge, Icon, Loading, openSheet, confirmDialog, toast, showError, useAsync } from '../lib/ui.js';
import { rpc, refreshConfig, loadMe } from '../lib/api.js';
import { useApp, isOwner } from '../lib/store.js';
import { navigate } from '../lib/router.js';
import { toLatin, plural } from '../lib/fmt.js';
import { CenterForm, GroupForm, InviteForm, scheduleText, priceText } from './set-forms.js';
import { InviteView } from './set-staff.js';

const STEPS = [
  { id: 1, label: 'السناتر' }, { id: 2, label: 'المجموعات' }, { id: 3, label: 'الكروت' }, { id: 4, label: 'المساعدون' }, { id: 5, label: 'جاهز' },
];
const KEY = 'tp-wiz-step';
const readStep = () => { try { return Number(sessionStorage.getItem(KEY)) || 0; } catch { return 0; } };
const writeStep = (n) => { try { if (n) sessionStorage.setItem(KEY, String(n)); else sessionStorage.removeItem(KEY); } catch { /* تجاهل */ } };
const lead = (icon) => html`<span class="set-ico"><${Icon} name=${icon} size=${20} /></span>`;

// ---------------------------------------------------------------- 1) السناتر
function StepCenters({ centers }) {
  const [name, setName] = useState('');
  const [addr, setAddr] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (name.trim().length < 2) { setErr('اكتب اسم السنتر.'); return; }
    setBusy(true);
    try {
      await rpc('save_center', { p: { name: name.trim(), address: addr.trim() || null } });
      await refreshConfig();
      setName(''); setAddr(''); setErr('');
      toast.ok('تمت الإضافة');
    } catch (e) { showError(e); } finally { setBusy(false); }
  };
  const edit = (c) => openSheet(CenterForm, { title: 'تعديل السنتر', props: { center: c } });
  const enter = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
  return html`<div class="stack">
    <p class="muted">السنتر هو المكان الذي تدرّس فيه. لو بتدرّس في أكثر من مكان أضف كل مكان على حدة.</p>
    ${centers.length > 0 && html`<div class="card"><div class="list">
      ${centers.map((c) => html`<${Item} key=${c.id} lead=${lead('home')} title=${c.name} sub=${c.address || 'بلا عنوان'} chev onClick=${() => edit(c)} />`)}
    </div></div>`}
    <div class="stack wiz-add">
      <${Field} label=${centers.length ? 'سنتر آخر' : 'اسم السنتر'} error=${err}><${Input} value=${name} onValue=${(v) => { setName(v); setErr(''); }} onKeyDown=${enter} placeholder="مثال: سنتر النور" autofocus /><//>
      <${Field} label="العنوان" hint="اختياري"><${Input} value=${addr} onValue=${setAddr} onKeyDown=${enter} /><//>
      <div><${Button} variant=${centers.length ? 'ghost' : 'primary'} icon="plus" busy=${busy} onClick=${add}>إضافة سنتر<//></div>
    </div>
    <div class="small faint">نسبة السنتر والإيجار الشهري تضبطهما لاحقًا من الإعدادات.</div>
  </div>`;
}

// ---------------------------------------------------------------- 2) المجموعات
function StepGroups({ groups, centers }) {
  const open = (g) => openSheet(GroupForm, { title: g ? 'تعديل المجموعة' : 'مجموعة جديدة', size: 'lg', props: { group: g, centerId: centers[0]?.id } });
  return html`<div class="stack">
    <p class="muted">المجموعة هي فصل واحد له أيام ومواعيد وسعر ثابت. من مواعيدها تُجهَّز حصص كل يوم تلقائيًا.</p>
    ${groups.length > 0 && html`<div class="card"><div class="list">
      ${groups.map((g) => html`<${Item} key=${g.id} lead=${lead('students')} title=${g.name} sub=${`${g.center_name} — ${scheduleText(g.schedule)}`} chev onClick=${() => open(g)} end=${html`<${Badge} kind="mute">${priceText(g)}<//>`} />`)}
    </div></div>`}
    <div><${Button} variant=${groups.length ? 'ghost' : 'primary'} icon="plus" onClick=${() => open(null)}>${groups.length ? 'إضافة مجموعة أخرى' : 'إضافة مجموعة'}<//></div>
  </div>`;
}

// ---------------------------------------------------------------- 3) الكروت
function StepCards({ cards }) {
  const [count, setCount] = useState('100');
  const [adv, setAdv] = useState(false);
  const [start, setStart] = useState('');
  const [len, setLen] = useState(5);
  const [random, setRandom] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const batches = cards.data || [];
  const total = batches.reduce((a, b) => a + (Number(b.count) || 0), 0);

  const gen = async () => {
    const n = Number(toLatin(count).trim());
    if (!(Number.isInteger(n) && n >= 1 && n <= 2000)) { setErr('اكتب عددًا بين 1 و2000.'); return; }
    const args = { p_count: n, p_len: len, p_random: random };
    if (adv && start.trim()) {
      const st = Number(toLatin(start).trim());
      if (!(Number.isInteger(st) && st > 0)) { setErr('رقم البداية غير صحيح.'); return; }
      args.p_start = st;
    }
    setBusy(true);
    try { const r = await rpc('generate_cards', args); setRes(r); setErr(''); cards.refresh(); } catch (e) { showError(e); } finally { setBusy(false); }
  };

  if (cards.loading) return html`<${Loading} />`;
  return html`<div class="stack">
    <p class="muted">كل كارت له كود مطبوع وQR. تطبع الكروت مرة واحدة وتعطي كل طالب كارته عند التسجيل. هذه الخطوة اختيارية ويمكنك إنشاء الكروت لاحقًا من «المزيد ← الكروت».</p>
    ${total > 0 && html`<${Callout} kind="ok">لديك <strong class="num">${total}</strong> كارت جاهز في ${plural(batches.length, 'دفعة', 'دفعتين', 'دفعات')}.<//>`}
    <div class="stack wiz-add">
      <${Field} label="عدد الكروت" error=${err} hint="يمكنك إنشاء حتى 2000 كارت في الدفعة."><${Input} digits value=${count} onValue=${(v) => { setCount(v); setErr(''); }} /><//>
      <div><button type="button" class="wiz-link" aria-expanded=${adv} onClick=${() => setAdv(!adv)}>${adv ? 'إخفاء الخيارات' : 'خيارات متقدمة'}</button></div>
      ${adv && html`<div class="stack">
        <${Field} label="رقم البداية" hint="اتركه فارغًا ليبدأ تلقائيًا بعد آخر دفعة."><${Input} digits value=${start} onValue=${setStart} /><//>
        <${Field} label="عدد أرقام الكود" group>
          <div class="chips">${[5, 6].map((n) => html`<button type="button" key=${n} class=${`chip ${len === n ? 'on' : ''}`} onClick=${() => setLen(n)}><span class="num">${n}</span> أرقام</button>`)}</div>
        <//>
        <${Switch} checked=${random} onChange=${setRandom} label="أكواد عشوائية (يصعب تخمينها)" />
      </div>`}
      <div><${Button} variant=${total > 0 ? 'ghost' : 'primary'} icon="card" busy=${busy} onClick=${gen}>${total > 0 ? 'إنشاء دفعة أخرى' : 'إنشاء الكروت'}<//></div>
    </div>
    ${res && html`<${Callout} kind="ok">تم إنشاء <strong class="num">${res.count}</strong> كارت من <strong class="num ltr">${res.first}</strong> إلى <strong class="num ltr">${res.last}</strong>.<//>
      <div><${Button} variant="primary" icon="download" onClick=${() => navigate('/more/cards')}>تنزيل ملف الطباعة<//></div>`}
  </div>`;
}

// ---------------------------------------------------------------- 4) المساعدون
function StepStaff() {
  const config = useApp((s) => s.config) || {};
  const staff = (config.staff || []).filter((s) => s.role !== 'owner');
  const invites = config.invites || [];
  const invite = () => openSheet(InviteForm, { title: 'دعوة مساعد' });
  const view = (inv) => openSheet(InviteView, { title: 'دعوة مساعد', props: { invite: inv } });
  return html`<div class="stack">
    <p class="muted">المساعد يسجّل الحضور والواجب ويحصّل المبالغ (بصلاحية منك) ويرى سناتره فقط. اختياري — يمكنك دعوته لاحقًا من الإعدادات.</p>
    ${(invites.length > 0 || staff.length > 0) && html`<div class="card"><div class="list">
      ${staff.map((s) => html`<${Item} key=${s.id} lead=${lead('user')} title=${s.name} end=${html`<${Badge} kind="ok">انضمّ<//>`} />`)}
      ${invites.map((i) => html`<${Item} key=${i.id} lead=${lead('key')} title=${i.name || 'مساعد جديد'} chev onClick=${() => view(i)} end=${html`<${Badge} kind="warn">بانتظار التسجيل<//>`}>
        <div class="set-code-sm" dir="ltr">${i.code}</div><//>`)}
    </div></div>`}
    <div><${Button} variant=${invites.length || staff.length ? 'ghost' : 'primary'} icon="user-plus" onClick=${invite}>دعوة مساعد<//></div>
  </div>`;
}

// ---------------------------------------------------------------- 5) جاهز
function StepDone({ centers, groups, cards }) {
  const config = useApp((s) => s.config) || {};
  const staff = (config.staff || []).filter((s) => s.role !== 'owner').length;
  const invites = (config.invites || []).length;
  const total = (cards.data || []).reduce((a, b) => a + (Number(b.count) || 0), 0);
  const [busy, setBusy] = useState(false);
  const finish = async () => {
    setBusy(true);
    try { await rpc('ensure_sessions', {}); } catch { /* الحصص تُجهَّز أيضًا من شاشة اليوم */ }
    writeStep(0);
    navigate('/today');
  };
  const rows = [
    ['home', plural(centers.length, 'سنتر واحد', 'سنتران', 'سناتر')],
    ['students', plural(groups.length, 'مجموعة واحدة', 'مجموعتان', 'مجموعات')],
    ['card', total ? `${total} كارت جاهز` : 'لم تُنشأ كروت بعد'],
    ['user-plus', staff || invites ? [staff && plural(staff, 'مساعد واحد', 'مساعدان', 'مساعدون'), invites && plural(invites, 'دعوة معلّقة', 'دعوتان معلّقتان', 'دعوات معلّقة')].filter(Boolean).join(' — ') : 'بدون مساعدين'],
  ];
  return html`<div class="stack">
    <p class="muted">مساحتك جاهزة. حصص اليوم ستظهر في شاشة «اليوم» حسب مواعيد مجموعاتك، وبعدها سجّل طلابك بالكروت.</p>
    <div class="card"><div class="list">${rows.map(([ic, t]) => html`<${Item} key=${ic} lead=${lead(ic)} title=${t} />`)}</div></div>
    <div><${Button} variant="primary" size="lg" block busy=${busy} onClick=${finish}>ابدأ اليوم<//></div>
    <div class="small faint">تقدر تعدّل أي شيء لاحقًا من «المزيد ← الإعدادات».</div>
  </div>`;
}

// ---------------------------------------------------------------- المعالج
const TITLES = {
  1: ['أين تدرّس؟', 'أضف سنتر واحدًا على الأقل.'],
  2: ['أضف مجموعاتك', 'مجموعة واحدة على الأقل بمواعيدها وسعرها.'],
  3: ['جهّز الكروت', 'كروت الطلاب المطبوعة (اختياري الآن).'],
  4: ['ادعُ مساعدًا', 'لتسجيل الحضور والتحصيل نيابة عنك (اختياري).'],
  5: ['كل شيء جاهز', 'ابدأ أول حصة.'],
};

function Wizard() {
  const config = useApp((s) => s.config) || {};
  const centers = (config.centers || []).filter((c) => c.active !== false);
  const groups = (config.groups || []).filter((g) => !g.archived_at);
  const cards = useAsync(() => rpc('list_card_batches'), []);
  const cap = centers.length === 0 ? 1 : groups.length === 0 ? 2 : 5;
  const derived = centers.length === 0 ? 1 : groups.length === 0 ? 2 : 3;
  const [raw, setRaw] = useState(() => readStep() || derived);
  const step = Math.min(Math.max(raw, 1), cap);
  const go = (n) => { setRaw(n); writeStep(n); try { window.scrollTo({ top: 0 }); document.getElementById('main')?.scrollTo?.({ top: 0 }); } catch { /* تجاهل */ } };
  const nothing = centers.length === 0 && groups.length === 0;
  const hasCards = (cards.data || []).length > 0;
  const hasStaff = (config.invites || []).length > 0 || (config.staff || []).some((s) => s.role !== 'owner');
  const canNext = step === 1 ? centers.length > 0 : step === 2 ? groups.length > 0 : true;
  const nextLabel = step === 3 && !hasCards ? 'تخطي الآن' : step === 4 && !hasStaff ? 'تخطي' : 'التالي';

  const demo = async () => {
    if (!(await confirmDialog({ title: 'جرّب ببيانات تجريبية؟', message: 'ستُضاف سناتر ومجموعات وطلاب وحصص تجريبية لتجرّب التطبيق، ويمكنك مسحها كلها بضغطة من الإعدادات.', confirmText: 'تحميل' }))) return;
    try { await rpc('load_demo_data'); await loadMe(); writeStep(0); toast.ok('تم تحميل البيانات التجريبية'); navigate('/today'); } catch (e) { showError(e); }
  };

  return html`<div class="page wiz">
    <${PageHead} title="الإعداد الأول" sub="خطوات قصيرة تجهّز التطبيق لأول حصة." />
    <ol class="wiz-steps" aria-label="خطوات الإعداد">
      ${STEPS.map((s) => html`<li key=${s.id} class=${`wiz-step ${s.id === step ? 'on' : ''} ${s.id < step ? 'done' : ''}`} aria-current=${s.id === step ? 'step' : null}>
        <span class="n">${s.id < step ? html`<${Icon} name="check" size=${16} />` : html`<span class="num">${s.id}</span>`}</span><span class="l">${s.label}</span>
      </li>`)}
    </ol>
    <section class="card pad wiz-card" aria-labelledby="wiz-h">
      <h2 class="h2" id="wiz-h">${TITLES[step][0]}</h2>
      <div class="small muted wiz-sub">${TITLES[step][1]}</div>
      ${step === 1 && html`<${StepCenters} centers=${centers} />`}
      ${step === 2 && html`<${StepGroups} groups=${groups} centers=${centers} />`}
      ${step === 3 && html`<${StepCards} cards=${cards} />`}
      ${step === 4 && html`<${StepStaff} />`}
      ${step === 5 && html`<${StepDone} centers=${centers} groups=${groups} cards=${cards} />`}
    </section>
    ${step < 5 && html`<div class="wiz-foot">
      ${step > 1 ? html`<${Button} variant="ghost" icon="back" onClick=${() => go(step - 1)}>السابق<//>` : html`<span></span>`}
      <${Button} variant="primary" disabled=${!canNext} onClick=${() => go(step + 1)}>${nextLabel}<//>
    </div>`}
    ${step === 1 && nothing && html`<div class="wiz-demo"><span class="small muted">تريد تجربة التطبيق أولًا؟</span><${Button} variant="quiet" size="sm" onClick=${demo}>جرّب ببيانات تجريبية<//></div>`}
  </div>`;
}

export default function Setup() {
  const owner = isOwner();
  useEffect(() => { if (!owner) navigate('/today', { replace: true }); }, [owner]);
  if (!owner) return null;
  return html`<${Wizard} />`;
}
