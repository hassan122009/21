// أقسام الإعدادات الثانوية: قوالب الرسائل، إجازات وتغيير المواعيد، العام الدراسي، البيانات التجريبية، المظهر والصوت.
import { html, useState, useRef } from '../lib/kit.js';
import { Button, Field, Input, Select, Switch, Segmented, Chips, Callout, Item, Badge, Empty, Icon, openSheet, confirmDialog, toast, showError } from '../lib/ui.js';
import { rpc, refreshConfig, loadMe } from '../lib/api.js';
import { app, useApp, setTheme } from '../lib/store.js';
import { navigate } from '../lib/router.js';
import { MSG_KIND, EXCEPTION_KIND } from '../lib/labels.js';
import { renderTemplate, todayISO, dateLong, dateNum, timeRange } from '../lib/fmt.js';
import { openSendQueue, portalUrl } from '../lib/messages.js';
import { SoundPrefs } from '../lib/prefs-ui.js';

// ============================================================ قوالب الرسائل
// المتغيّرات التي يملؤها الخادم في build_queue (بالضبط، بين أقواس {})
export const TPL_VARS = ['اسم_الطالب', 'كود_الطالب', 'اسم_المعلم', 'المجموعة', 'السنتر', 'التاريخ', 'المتبقي', 'رابط_البوابة', 'نسبة_الحضور',
  'ملخص_الواجب', 'آخر_درجة', 'الواجب_القادم', 'الحصة_القادمة', 'نص_التغيير', 'الدرجة', 'الدرجة_الكلية', 'اسم_الامتحان'];

const sample = () => ({
  اسم_الطالب: 'أحمد محمد', كود_الطالب: '10025', اسم_المعلم: app.get().me?.org?.name || 'أ/ المعلم', المجموعة: 'الثالث الثانوي — مجموعة أ',
  السنتر: 'سنتر النور', التاريخ: dateLong(todayISO()), المتبقي: '120 ج', رابط_البوابة: portalUrl(), نسبة_الحضور: '92%',
  ملخص_الواجب: 'كامل 7 — ناقص 1', آخر_درجة: '45 من 50', الواجب_القادم: 'حل تمارين الفصل الثالث', الحصة_القادمة: 'الأحد 4:00 م',
  نص_التغيير: 'تم نقل حصة يوم الأحد إلى يوم الاثنين', الدرجة: '45', الدرجة_الكلية: '50', اسم_الامتحان: 'امتحان الشهر',
});

const snippet = (b) => String(b || '').replace(/\s+/g, ' ').slice(0, 80);

function TemplateForm({ tpl, close }) {
  const t = tpl || {};
  const [f, setF] = useState({ kind: t.kind || 'custom', name: t.name || '', body: t.body || '', active: t.active !== false });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const area = useRef(null);
  const up = (k) => (v) => { setF((s) => ({ ...s, [k]: v })); setErrs((e) => ({ ...e, [k]: '' })); };

  // إدراج المتغيّر عند موضع المؤشر
  const insert = (v) => {
    const el = area.current;
    const tok = `{${v}}`;
    const a = el ? (el.selectionStart ?? el.value.length) : f.body.length;
    const b = el ? (el.selectionEnd ?? a) : a;
    const body = f.body.slice(0, a) + tok + f.body.slice(b);
    // نكتب القيمة والمؤشر في الـDOM فورًا ثم نحدّث الحالة، فلا يقفز المؤشر عند إعادة الرسم
    if (el) { el.value = body; el.focus(); el.setSelectionRange(a + tok.length, a + tok.length); }
    up('body')(body);
  };
  const used = [...new Set([...f.body.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]))];
  const unknown = used.filter((v) => !TPL_VARS.includes(v));

  const save = async () => {
    const e = {};
    if (!f.name.trim()) e.name = 'اكتب اسم القالب.';
    if (!f.body.trim()) e.body = 'اكتب نص الرسالة.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await rpc('save_template', { p: { id: t.id, kind: f.kind, name: f.name.trim(), body: f.body.trim(), active: f.active } });
      await refreshConfig();
      toast.ok('تم الحفظ');
      close(true);
    } catch (err) { showError(err); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await confirmDialog({ title: 'حذف القالب؟', message: `سيُحذف «${t.name}».`, confirmText: 'حذف', danger: true }))) return;
    try { await rpc('delete_template', { p_id: t.id }); await refreshConfig(); toast.ok('تم الحذف'); close(true); } catch (err) { showError(err); }
  };

  return html`<div class="sheet-body stack">
      ${t.id
        ? html`<div class="row"><${Badge} kind="brand">${MSG_KIND[t.kind] || t.kind}<//></div>`
        : html`<${Field} label="نوع الرسالة"><${Select} value=${f.kind} onValue=${up('kind')} options=${Object.entries(MSG_KIND).map(([value, label]) => ({ value, label }))} /><//>`}
      <${Field} label="اسم القالب" required error=${errs.name}><${Input} value=${f.name} onValue=${up('name')} placeholder="مثال: تذكير بالمصروفات" /><//>
      <${Field} label="نص الرسالة" required error=${errs.body}>
        <textarea ref=${area} class="textarea set-body" rows="6" value=${f.body} onInput=${(e) => up('body')(e.target.value)} placeholder="اكتب الرسالة، واضغط على متغيّر لإدراجه"></textarea>
      <//>
      ${unknown.length > 0 && html`<${Callout} kind="warn">متغيّر غير معروف: ${unknown.map((v) => `{${v}}`).join('، ')} — سيظهر كما هو في الرسالة.<//>`}
      <div class="stack-sm">
        <div class="small strong">متغيّرات تُستبدل ببيانات كل طالب</div>
        <div class="set-vars">${TPL_VARS.map((v) => html`<button type="button" class="set-var" key=${v} onClick=${() => insert(v)}>${v.replaceAll('_', ' ')}</button>`)}</div>
      </div>
      <div class="stack-sm">
        <div class="small strong">معاينة بقيم تجريبية</div>
        <div class="set-preview">${renderTemplate(f.body, sample()) || html`<span class="faint">ستظهر الرسالة هنا</span>`}</div>
      </div>
      <${Switch} checked=${f.active} onChange=${up('active')} label="القالب شغّال" />
    </div>
    <div class="sheet-foot">
      ${t.id && html`<${Button} variant="quiet" class="t-bad" icon="trash" onClick=${remove}>حذف<//>`}
      <span class="grow"></span>
      <${Button} variant="ghost" onClick=${() => close(undefined)}>إلغاء<//>
      <${Button} variant="primary" busy=${busy} onClick=${save}>حفظ<//>
    </div>`;
}

export function TemplatesSection() {
  const templates = useApp((s) => s.config?.templates) || [];
  const open = (tpl) => openSheet(TemplateForm, { title: tpl ? 'تعديل القالب' : 'قالب جديد', size: 'lg', props: { tpl } });
  const kinds = [...Object.keys(MSG_KIND), ...templates.map((t) => t.kind).filter((k) => !MSG_KIND[k])];
  const groups = [...new Set(kinds)].map((k) => ({ k, list: templates.filter((t) => t.kind === k) })).filter((g) => g.list.length);
  return html`<div class="stack-lg">
    <${Callout}>القالب الشغّال لكل نوع هو الذي يُستخدم عند إرسال الرسائل. اكتب المتغيّرات بين أقواس مثل {اسم_الطالب} وتُستبدل ببيانات كل طالب.<//>
    ${groups.length === 0 && html`<${Empty} icon="chat" title="لا توجد قوالب" hint="أنشئ قالبًا لرسائل ولي الأمر." />`}
    ${groups.map((g) => html`<div class="stack-sm" key=${g.k}>
      <div class="section-title">${MSG_KIND[g.k] || g.k}</div>
      <div class="card"><div class="list">
        ${g.list.map((t) => html`<${Item} key=${t.id} title=${t.name} sub=${snippet(t.body)} end=${!t.active && html`<${Badge} kind="mute">متوقف<//>`} chev onClick=${() => open(t)} />`)}
      </div></div>
    </div>`)}
    <div><${Button} variant="primary" icon="plus" onClick=${() => open()}>قالب جديد<//></div>
  </div>`;
}

// ============================================================ إجازات وتغيير المواعيد
const NEEDS_GROUP = ['move', 'extra', 'makeup'];

export function ExceptionForm({ preset = {}, close }) {
  const config = useApp((s) => s.config) || {};
  const centers = (config.centers || []).filter((c) => c.active !== false);
  const groups = (config.groups || []).filter((g) => !g.archived_at);
  const [f, setF] = useState({
    kind: preset.kind || 'cancel', scope: preset.group_id ? `g:${preset.group_id}` : preset.center_id ? `c:${preset.center_id}` : '',
    date: preset.date || todayISO(), new_date: '', start_time: preset.start_time || '16:00', end_time: preset.end_time || '18:00', note: '',
  });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const up = (k) => (v) => { setF((s) => ({ ...s, [k]: v })); setErrs((e) => ({ ...e, [k]: '' })); };
  const needsGroup = NEEDS_GROUP.includes(f.kind);
  const hints = {
    cancel: 'تُلغى حصص اليوم المحدد ولا يُحسب مستحق ولا غياب.',
    holiday: 'إجازة: تُلغى حصص اليوم ولا يُحسب غياب.',
    move: 'تُلغى حصة اليوم الأصلي وتُنشأ حصة في اليوم الجديد.',
    extra: 'حصة إضافية في يوم ليس ضمن الجدول.',
    makeup: 'حصة تعويضية لحصة فاتت.',
  };

  const save = async () => {
    const e = {};
    if (!f.date) e.date = 'حدّد التاريخ.';
    if (needsGroup && !f.scope.startsWith('g:')) e.scope = 'اختر المجموعة.';
    if (needsGroup && (!f.start_time || !f.end_time || f.end_time <= f.start_time)) e.time = 'وقت الانتهاء لازم يكون بعد وقت البدء.';
    if (f.kind === 'move' && !f.new_date) e.new_date = 'حدّد التاريخ الجديد.';
    setErrs(e);
    if (Object.keys(e).length) return;
    const p = { kind: f.kind, date: f.date, note: f.note.trim() || null };
    if (f.scope.startsWith('g:')) p.group_id = f.scope.slice(2);
    else if (f.scope.startsWith('c:')) p.center_id = f.scope.slice(2);
    if (needsGroup) { p.start_time = f.start_time; p.end_time = f.end_time; }
    if (f.kind === 'move') p.new_date = f.new_date;
    setBusy(true);
    try {
      const r = await rpc('add_exception', { p });
      await refreshConfig();
      close(r);
    } catch (err) { showError(err); } finally { setBusy(false); }
  };

  return html`<div class="sheet-body stack">
      <${Field} label="النوع" group hint=${hints[f.kind]}>
        <${Chips} value=${f.kind} onValue=${up('kind')} options=${Object.entries(EXCEPTION_KIND).map(([value, label]) => ({ value, label }))} />
      <//>
      <${Field} label=${needsGroup ? 'المجموعة' : 'تخص من؟'} required=${needsGroup} error=${errs.scope}>
        <select class="select" aria-label="النطاق" onChange=${(e) => up('scope')(e.target.value)}>
          <option value="" selected=${f.scope === ''}>${needsGroup ? 'اختر المجموعة' : 'كل المجموعات'}</option>
          ${!needsGroup && centers.length > 1 && html`<optgroup label="سنتر كامل">${centers.map((c) => html`<option value=${`c:${c.id}`} selected=${f.scope === `c:${c.id}`}>${c.name}</option>`)}</optgroup>`}
          <optgroup label="مجموعة">${groups.map((g) => html`<option value=${`g:${g.id}`} selected=${f.scope === `g:${g.id}`}>${g.name} — ${g.center_name}</option>`)}</optgroup>
        </select>
      <//>
      <div class="grid-2">
        <${Field} label=${f.kind === 'move' ? 'من يوم' : 'التاريخ'} required error=${errs.date}><input class="input" type="date" value=${f.date} onInput=${(e) => up('date')(e.target.value)} /><//>
        ${f.kind === 'move' && html`<${Field} label="إلى يوم" required error=${errs.new_date}><input class="input" type="date" value=${f.new_date} onInput=${(e) => up('new_date')(e.target.value)} /><//>`}
      </div>
      ${needsGroup && html`<${Field} label="الوقت" group error=${errs.time}>
        <div class="grid-2">
          <input class="input" type="time" aria-label="من" value=${f.start_time} onInput=${(e) => up('start_time')(e.target.value)} />
          <input class="input" type="time" aria-label="إلى" value=${f.end_time} onInput=${(e) => up('end_time')(e.target.value)} />
        </div><//>`}
      <${Field} label="ملاحظة"><${Input} value=${f.note} onValue=${up('note')} placeholder="اختياري — تظهر في رسالة ولي الأمر" /><//>
    </div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close(undefined)}>إلغاء<//><${Button} variant="primary" busy=${busy} onClick=${save}>حفظ<//></div>`;
}

// يفتح نموذج الاستثناء، ثم يعرض إبلاغ أولياء الأمور. يمكن استدعاؤه من أي شاشة (مثل اليوم): addExceptionFlow({ group_id, date })
export async function addExceptionFlow(preset) {
  const r = await openSheet(ExceptionForm, { title: 'إجازة أو تغيير موعد', size: 'lg', props: { preset: preset || {} } });
  if (!r) return null;
  toast.ok('تم الحفظ');
  if (r.skipped_sessions > 0) toast.warn(`${r.skipped_sessions} حصة عليها حضور مسجّل لم تُلغَ تلقائيًا.`);
  const n = (r.student_ids || []).length;
  if (n > 0 && await confirmDialog({ title: 'إبلاغ أولياء الأمور؟', message: `التغيير يخص ${n} طالب. يمكنك إرسال رسالة واتساب لهم الآن.`, confirmText: 'إبلاغ', cancelText: 'لاحقًا' })) {
    await openSendQueue({ kind: 'schedule_change', studentIds: r.student_ids, params: { text: r.text } });
  }
  return r;
}

export function ExceptionsSection() {
  const config = useApp((s) => s.config) || {};
  const list = config.exceptions || [];
  const today = todayISO();
  const upcoming = list.filter((x) => String(x.date).slice(0, 10) >= today).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const past = list.filter((x) => String(x.date).slice(0, 10) < today).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const scope = (x) => (x.group_id ? (config.groups || []).find((g) => g.id === x.group_id)?.name : x.center_id ? (config.centers || []).find((c) => c.id === x.center_id)?.name : null) || 'كل المجموعات';
  const remove = async (x) => {
    if (!(await confirmDialog({ title: 'حذف الاستثناء؟', message: 'ستعود حصص هذا اليوم حسب الجدول الأسبوعي.', confirmText: 'حذف', danger: true }))) return;
    try { await rpc('delete_exception', { p_id: x.id }); await refreshConfig(); toast.ok('تم الحذف'); } catch (e) { showError(e); }
  };
  const row = (x, past) => html`<${Item} key=${x.id} class=${past ? 'set-past' : ''} title=${`${EXCEPTION_KIND[x.kind] || x.kind} — ${scope(x)}`}
    sub=${`${dateLong(String(x.date).slice(0, 10))}${x.new_date ? ` ← ${dateLong(String(x.new_date).slice(0, 10))}` : ''}${x.start_time ? ` — ${timeRange(String(x.start_time).slice(0, 5), String(x.end_time).slice(0, 5))}` : ''}`}
    end=${html`<${Button} variant="quiet" iconOnly icon="trash" aria-label="حذف الاستثناء" onClick=${() => remove(x)} />`}>
    ${x.note && html`<div class="item-sub">${x.note}</div>`}<//>`;
  return html`<div class="stack-lg">
    <${Callout}>سجّل إجازة أو إلغاء حصة أو نقل موعد، وسيُحدَّث جدول الحصص تلقائيًا ويمكنك إبلاغ أولياء الأمور بضغطة.<//>
    <div><${Button} variant="primary" icon="plus" onClick=${() => addExceptionFlow()}>إضافة إجازة أو تغيير<//></div>
    <div class="stack-sm">
      <div class="section-title">القادمة</div>
      ${upcoming.length ? html`<div class="card"><div class="list">${upcoming.map((x) => row(x, false))}</div></div>` : html`<${Empty} icon="calendar" title="لا توجد تغييرات قادمة" hint="الحصص تسير حسب الجدول الأسبوعي." />`}
    </div>
    ${past.length > 0 && html`<div class="stack-sm"><div class="section-title">آخر 30 يومًا</div><div class="card"><div class="list">${past.map((x) => row(x, true))}</div></div></div>`}
  </div>`;
}

// ============================================================ العام الدراسي
function TermForm({ cur, close }) {
  const y = new Date().getFullYear();
  const a = new Date().getMonth() >= 5 ? y : y - 1;
  const [f, setF] = useState({ name: `العام الدراسي ${a}/${a + 1}`, starts_on: todayISO(), ends_on: '', carry: true });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const up = (k) => (v) => { setF((s) => ({ ...s, [k]: v })); setErrs((e) => ({ ...e, [k]: '' })); };
  const save = async () => {
    const e = {};
    if (!f.name.trim()) e.name = 'اكتب اسم العام الدراسي.';
    if (!f.starts_on) e.starts_on = 'حدّد تاريخ البداية.';
    if (f.ends_on && f.starts_on && f.ends_on < f.starts_on) e.ends_on = 'تاريخ النهاية قبل البداية.';
    setErrs(e);
    if (Object.keys(e).length) return;
    const ok = await confirmDialog({
      title: 'فتح عام دراسي جديد؟',
      message: `سيُغلق ${cur ? `«${cur.name}»` : 'العام الحالي'} وتُؤرشف مجموعاته الحالية${f.carry ? '، وتُنسخ المجموعات والطلاب إلى العام الجديد' : ''}. الحضور والمدفوعات القديمة تبقى محفوظة.`,
      confirmText: 'فتح العام الجديد', danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const args = { p_name: f.name.trim(), p_starts_on: f.starts_on, p_carry: f.carry };
      if (f.ends_on) args.p_ends_on = f.ends_on;
      const r = await rpc('open_term', args);
      await loadMe();
      toast.ok(f.carry ? `تم فتح العام الجديد — ${r.groups} مجموعة و${r.students} طالب` : 'تم فتح العام الجديد');
      close(r);
    } catch (err) { showError(err); } finally { setBusy(false); }
  };
  return html`<div class="sheet-body stack">
      <${Field} label="اسم العام الدراسي" required error=${errs.name}><${Input} value=${f.name} onValue=${up('name')} autofocus /><//>
      <div class="grid-2">
        <${Field} label="يبدأ في" required error=${errs.starts_on}><input class="input" type="date" value=${f.starts_on} onInput=${(e) => up('starts_on')(e.target.value)} /><//>
        <${Field} label="ينتهي في" error=${errs.ends_on} hint="اختياري"><input class="input" type="date" value=${f.ends_on} onInput=${(e) => up('ends_on')(e.target.value)} /><//>
      </div>
      <${Switch} checked=${f.carry} onChange=${up('carry')} label="نقل المجموعات والطلاب إلى العام الجديد" />
      <${Callout} kind="warn">المجموعات الحالية تُؤرشف وتنتهي تسجيلاتها. لو لم تنقلها ستبدأ العام بلا مجموعات.<//>
    </div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close(undefined)}>إلغاء<//><${Button} variant="primary" busy=${busy} onClick=${save}>متابعة<//></div>`;
}

export function TermsSection() {
  const terms = useApp((s) => s.config?.terms) || [];
  const cur = terms.find((t) => t.status === 'active');
  const past = terms.filter((t) => t !== cur).sort((a, b) => String(b.starts_on).localeCompare(String(a.starts_on)));
  const range = (t) => `من ${dateNum(String(t.starts_on).slice(0, 10))}${t.ends_on ? ` إلى ${dateNum(String(t.ends_on).slice(0, 10))}` : ''}`;
  return html`<div class="stack-lg">
    <${Callout}>العام الدراسي يجمع المجموعات والطلاب في فترة واحدة. عند بدء عام جديد تُؤرشف مجموعات العام السابق، وتبقى كل بياناتها للرجوع إليها.<//>
    <div class="stack-sm">
      <div class="section-title">العام الحالي</div>
      ${cur ? html`<div class="card"><div class="list"><${Item} lead=${html`<span class="set-ico"><${Icon} name="book" size=${20} /></span>`} title=${cur.name} sub=${range(cur)} end=${html`<${Badge} kind="ok">جارٍ<//>`} /></div></div>`
        : html`<${Empty} icon="book" title="لا يوجد عام دراسي جارٍ" hint="افتح عامًا لتبدأ." />`}
    </div>
    <div><${Button} variant="primary" icon="plus" onClick=${() => openSheet(TermForm, { title: 'عام دراسي جديد', props: { cur } })}>فتح عام دراسي جديد<//></div>
    ${past.length > 0 && html`<div class="stack-sm"><div class="section-title">الأعوام السابقة</div>
      <div class="card"><div class="list">${past.map((t) => html`<${Item} key=${t.id} title=${t.name} sub=${range(t)} end=${html`<${Badge} kind="mute">مؤرشف<//>`} />`)}</div></div></div>`}
  </div>`;
}

// ============================================================ البيانات التجريبية
export function DemoSection() {
  const org = useApp((s) => s.me?.org);
  const config = useApp((s) => s.config) || {};
  const isDemo = !!org?.settings?.demo;
  const empty = !(config.centers || []).length && !(config.groups || []).length;
  const [busy, setBusy] = useState(false);
  const load = async () => {
    if (!(await confirmDialog({ title: 'تحميل بيانات تجريبية؟', message: 'ستُضاف سناتر ومجموعات وطلاب وحصص تجريبية لتجرّب التطبيق. يمكنك مسحها كلها بضغطة من هنا.', confirmText: 'تحميل' }))) return;
    setBusy(true);
    try { await rpc('load_demo_data'); await loadMe(); toast.ok('تم تحميل البيانات التجريبية'); navigate('/today'); } catch (e) { showError(e); } finally { setBusy(false); }
  };
  const clear = async () => {
    if (!(await confirmDialog({ title: 'مسح البيانات التجريبية؟', message: 'سيُحذف كل ما أُضيف كبيانات تجريبية: الطلاب والمجموعات والحصص والمدفوعات. لا يمكن التراجع.', confirmText: 'مسح', danger: true }))) return;
    setBusy(true);
    try { await rpc('clear_demo_data'); await loadMe(); toast.ok('تم مسح البيانات التجريبية'); } catch (e) { showError(e); } finally { setBusy(false); }
  };
  return html`<div class="stack-lg">
    <${Callout}>البيانات التجريبية تساعدك على تجربة التطبيق قبل إدخال طلابك الحقيقيين. لا تُحمَّل إلا في مساحة فارغة.<//>
    ${isDemo
      ? html`<div class="card pad stack"><div class="row"><${Badge} kind="warn">مفعّلة<//><span class="small muted">مساحتك فيها بيانات تجريبية الآن.</span></div>
          <div><${Button} variant="bad" icon="trash" busy=${busy} onClick=${clear}>مسح البيانات التجريبية<//></div></div>`
      : empty
        ? html`<div class="card pad stack"><div class="small muted">مساحتك فارغة، ويمكنك تحميل بيانات للتجربة.</div>
            <div><${Button} variant="primary" icon="download" busy=${busy} onClick=${load}>تحميل بيانات تجريبية<//></div></div>`
        : html`<${Empty} icon="database" title="التحميل غير متاح" hint="مساحتك فيها بيانات حقيقية، والبيانات التجريبية تُحمَّل في مساحة فارغة فقط." />`}
  </div>`;
}

// ============================================================ المظهر والصوت
export function AppearanceSection() {
  const theme = useApp((s) => s.theme);
  return html`<div class="stack-lg">
    <div class="stack-sm">
      <div class="section-title">المظهر</div>
      <div class="card pad stack">
        <${Segmented} value=${theme || 'auto'} onValue=${setTheme} options=${[{ value: 'auto', label: 'تلقائي' }, { value: 'light', label: 'فاتح' }, { value: 'dark', label: 'داكن' }]} />
        <div class="small muted">التلقائي يتبع إعداد جهازك. يُحفظ الاختيار على هذا الجهاز فقط.</div>
      </div>
    </div>
    <div class="stack-sm">
      <div class="section-title">الأصوات</div>
      <div class="card"><${SoundPrefs} /></div>
    </div>
  </div>`;
}
