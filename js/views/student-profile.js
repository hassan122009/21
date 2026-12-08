// ملف الطالب: رأس بالبيانات والهواتف والحساب، إجراءات ثابتة، المجموعات، وأربعة تبويبات (حضور / واجب / درجات / حساب).
import { html, useState } from '../lib/kit.js';
import { PageHead, Button, Item, Avatar, Badge, Callout, Empty, Icon, Loading, ErrorBox, Tabs, Stat, openSheet, useAsync, toast, showError } from '../lib/ui.js';
import { rpc, photoUrl } from '../lib/api.js';
import { useApp, isOwner, canCollect, currency } from '../lib/store.js';
import { href, navigate } from '../lib/router.js';
import { openSendQueue } from '../lib/messages.js';
import { openCollect } from '../lib/collect.js';
import { money, num, dateLong, dateNum, phoneFmt, telLink, waLink, ago } from '../lib/fmt.js';
import { ATT, HW, STUDENT_STATUS, BILLING, GUARDIAN, MSG_KIND, CHARGE_KIND, balanceInfo } from '../lib/labels.js';
import { EditStudent, ReplaceCard, EnrollForm, EnrollmentEdit, AddCharge, PhotoField, statusFlow, deleteFlow } from './stu-forms.js';
import { useEffect } from '../lib/kit.js';

const TABS = [{ value: 'attendance', label: 'الحضور' }, { value: 'homework', label: 'الواجب' }, { value: 'scores', label: 'الدرجات' }, { value: 'account', label: 'الحساب' }];
const TREND = { up: { label: 'في تحسّن', kind: 'ok' }, down: { label: 'في تراجع', kind: 'bad' }, flat: { label: 'ثابت', kind: 'mute' } };
const d10 = (x) => String(x || '').slice(0, 10);

// ------------------------------------------------------------ عرض الصورة وتغييرها
function PhotoView({ student, close }) {
  const [url, setUrl] = useState('');
  useEffect(() => { let on = true; if (student.photo_url) photoUrl(student.photo_url).then((u) => on && setUrl(u || '')); return () => { on = false; }; }, []);
  const change = async (path) => {
    try { await rpc('update_student', { p_student_id: student.id, p: { photo_url: path } }); toast.ok('تم الحفظ'); close(true); } catch (e) { showError(e); }
  };
  return html`<div class="sheet-body stack">
      ${url ? html`<img class="prf-photo-big" src=${url} alt=${`صورة ${student.name}`} />` : html`<div class="prf-photo-none"><${Avatar} name=${student.name} size="lg" /><div class="small muted">لا توجد صورة لهذا الطالب.</div></div>`}
      <${PhotoField} name=${student.name} path="" onPath=${(p) => p && change(p)} />
    </div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close(undefined)}>إغلاق<//></div>`;
}

// ------------------------------------------------------------ قائمة الإجراءات «⋯»
function MenuSheet({ student, enrollments, onDone, close }) {
  const owner = isOwner();
  const run = (fn) => async () => { close(undefined); const r = await fn(); if (r) onDone(); };
  const sheet = (Comp, title, props, size) => () => openSheet(Comp, { title, size, props });
  const items = [
    { icon: 'edit', label: 'تعديل البيانات', run: sheet(EditStudent, 'تعديل بيانات الطالب', { student }, 'lg') },
    { icon: 'card', label: 'استبدال الكارت', run: sheet(ReplaceCard, 'استبدال الكارت', { student }) },
    (canCollect() || owner) && { icon: 'plus', label: 'إضافة مستحق أو خصم', run: sheet(AddCharge, 'مستحق إضافي', { student, enrollments }) },
    owner && { icon: 'students', label: 'إضافة إلى مجموعة', run: sheet(EnrollForm, 'إضافة إلى مجموعة', { student, enrolledGroupIds: enrollments.filter((e) => e.status !== 'ended').map((e) => e.group_id) }) },
    owner && student.status === 'active' && { icon: 'pause', label: 'إيقاف مؤقت', run: () => statusFlow(student, 'paused') },
    owner && student.status !== 'active' && student.status !== 'withdrawn' && { icon: 'play', label: 'تفعيل الطالب', run: () => statusFlow(student, 'active') },
    owner && student.status !== 'withdrawn' && { icon: 'logout', label: 'تسجيل انسحاب', run: () => statusFlow(student, 'withdrawn') },
    owner && { icon: 'trash', label: 'حذف الطالب', danger: true, run: async () => { if (await deleteFlow(student)) { navigate('/students'); } return false; } },
  ].filter(Boolean);
  return html`<div class="sheet-body"><div class="list">
    ${items.map((it) => html`<${Item} key=${it.label} class=${it.danger ? 't-bad' : ''} lead=${html`<span class="set-ico"><${Icon} name=${it.icon} size=${20} /></span>`} title=${it.label} onClick=${run(it.run)} />`)}
  </div></div>`;
}

// ------------------------------------------------------------ التبويبات
function AttendanceTab({ p, a }) {
  const s = p.attendance.summary || {};
  const rows = p.attendance.rows || [];
  const [n, setN] = useState(30);
  return html`<div class="stack">
    <div class="prf-stats">
      <${Stat} label="نسبة الحضور" value=${html`<span class="num">${s.total ? `${num(s.pct, 0)}%` : '—'}</span>`} kind=${s.total ? (s.pct >= 80 ? 'ok' : s.pct >= 60 ? 'warn' : 'bad') : ''} />
      <${Stat} label="حاضر" value=${html`<span class="num">${num(s.present || 0, 0)}</span>`} />
      <${Stat} label="متأخر" value=${html`<span class="num">${num(s.late || 0, 0)}</span>`} />
      <${Stat} label="غائب" value=${html`<span class="num">${num(s.absent || 0, 0)}</span>`} kind=${s.absent ? 'bad' : ''} />
      <${Stat} label="بعذر" value=${html`<span class="num">${num(s.excused || 0, 0)}</span>`} />
      <${Stat} label="غياب متتالٍ" value=${html`<span class="num">${num(a?.absence_streak || 0, 0)}</span>`} kind=${a?.absence_streak >= 2 ? 'bad' : ''} />
    </div>
    ${rows.length === 0 ? html`<${Empty} icon="calendar" title="لا يوجد حضور مسجَّل بعد" hint="سيظهر هنا سجل الحصص بعد أول حصة." />`
      : html`<div class="card"><div class="list">
          ${rows.slice(0, n).map((r) => { const at = ATT[r.status]; const hw = r.homework && HW[r.homework]; return html`<${Item} key=${r.id} title=${dateLong(d10(r.date))} sub=${`${r.group_name}${r.is_guest ? ' — حضر كضيف' : ''}`}
            end=${html`${hw && html`<${Badge} kind=${hw.kind}>${hw.label}<//>`}${at && html`<${Badge} kind=${at.kind}>${at.label}<//>`}`} />`; })}
        </div></div>
        ${rows.length > n && html`<div class="stu-more"><${Button} variant="ghost" onClick=${() => setN(n + 30)}>عرض المزيد<//></div>`}`}
  </div>`;
}

function HomeworkTab({ p }) {
  const h = p.attendance.homework || {};
  const total = (h.complete || 0) + (h.partial || 0) + (h.none || 0);
  const rows = (p.attendance.rows || []).filter((r) => r.homework);
  const pct = total ? Math.round(((h.complete || 0) / total) * 100) : null;
  return html`<div class="stack">
    <div class="prf-stats">
      <${Stat} label="كامل" value=${html`<span class="num">${num(h.complete || 0, 0)}</span>`} kind="ok" />
      <${Stat} label="ناقص" value=${html`<span class="num">${num(h.partial || 0, 0)}</span>`} kind=${h.partial ? 'warn' : ''} />
      <${Stat} label="مش معمول" value=${html`<span class="num">${num(h.none || 0, 0)}</span>`} kind=${h.none ? 'bad' : ''} />
      <${Stat} label="الالتزام" value=${html`<span class="num">${pct === null ? '—' : `${pct}%`}</span>`} />
    </div>
    ${rows.length === 0 ? html`<${Empty} icon="book" title="لا يوجد واجب مسجَّل بعد" hint="يُسجَّل الواجب أثناء الحصة بعد مسح الكارت." />`
      : html`<div class="card"><div class="list">${rows.map((r) => html`<${Item} key=${r.id} title=${dateLong(d10(r.date))} sub=${r.group_name} end=${html`<${Badge} kind=${HW[r.homework].kind}>${HW[r.homework].full || HW[r.homework].label}<//>`} />`)}</div></div>`}
  </div>`;
}

function ScoresTab({ p, a }) {
  const scores = p.scores || [];
  const tr = TREND[a?.trend];
  return html`<div class="stack">
    ${(tr || a?.recent_avg != null) && html`<div class="card pad row between wrap">
      <div class="stack-sm"><div class="small muted">متوسط آخر الدرجات</div><div class="h2 num">${a?.recent_avg != null ? `${num(a.recent_avg, 1)}%` : '—'}</div></div>
      ${tr && html`<div class="stack-sm" style="align-items:flex-end"><${Badge} kind=${tr.kind}>${tr.label}<//>${a?.previous_avg != null && html`<div class="small muted">كان <span class="num">${num(a.previous_avg, 1)}%</span></div>`}</div>`}
    </div>`}
    ${scores.length === 0 ? html`<${Empty} icon="grades" title="لا توجد درجات بعد" hint="ستظهر هنا درجات الامتحانات والواجبات بعد رصدها." />`
      : html`<div class="card"><div class="list">
          ${scores.map((s) => html`<${Item} key=${s.assessment_id} title=${s.title} sub=${`${dateLong(d10(s.held_on))} — ${s.group_name}`}
            end=${s.absent ? html`<${Badge} kind="bad">غائب<//>` : html`<div class="prf-score"><span class="num strong">${num(s.score, 2)}<span class="faint"> / ${num(s.total, 2)}</span></span>
              <span class=${`small num ${s.pct >= 85 ? 't-ok' : s.pct < 50 ? 't-bad' : 'muted'}`}>${num(s.pct, 0)}%${s.group_avg != null ? ` — متوسط المجموعة ${num(s.group_avg, 1)}` : ''}</span></div>`} />`)}
        </div></div>`}
  </div>`;
}

function AccountTab({ p, reload }) {
  const s = p.student;
  const cur = currency();
  const b = balanceInfo(p.balance.balance, cur);
  const [n, setN] = useState(30);
  const ledger = p.ledger || [];
  const collect = async () => { const r = await openCollect({ student: { id: s.id, name: s.name, code: s.code }, balance: p.balance.balance }); if (r) reload(); };
  const charge = async () => { if (await openSheet(AddCharge, { title: 'مستحق إضافي', props: { student: s, enrollments: p.enrollments.filter((e) => e.status !== 'ended') } })) reload(); };
  return html`<div class="stack">
    <div class="card pad stack">
      <div class="row between wrap"><div class="stack-sm"><div class="small muted">الحساب</div><${Badge} kind=${b.kind}>${b.label}<//></div>
        <div class="row">
          ${canCollect() && b.owes && html`<${Button} variant="ok" size="sm" icon="cash" onClick=${collect}>تحصيل<//>`}
          ${(canCollect() || isOwner()) && html`<${Button} variant="ghost" size="sm" icon="plus" onClick=${charge}>إضافة مستحق<//>`}
        </div></div>
      <div class="prf-stats two">
        <${Stat} label="إجمالي المستحق" value=${html`<span class="num">${money(p.balance.charged, cur)}</span>`} />
        <${Stat} label="إجمالي المدفوع" value=${html`<span class="num">${money(p.balance.paid, cur)}</span>`} kind="ok" />
      </div>
    </div>
    ${ledger.length === 0 ? html`<${Empty} icon="receipt" title="لا توجد حركات بعد" hint="تظهر هنا المستحقات عند الحضور والمبالغ المحصَّلة." />`
      : html`<div class="card"><div class="list">
          ${ledger.slice(0, n).map((r) => { const pay = r.type === 'payment'; return html`<${Item} key=${r.id} class=${r.voided ? 'prf-void' : ''}
            href=${pay ? href(`/receipt/${r.id}`) : undefined} title=${r.label || CHARGE_KIND[r.kind] || ''} sub=${dateLong(d10(r.date || r.at))} chev=${pay}
            end=${html`${r.voided && html`<${Badge} kind="mute">ملغى<//>`}<span class=${`num strong ${pay ? 't-ok' : ''}`}>${pay ? '−' : ''}${money(Math.abs(r.amount), cur)}</span>`} />`; })}
        </div></div>
        ${ledger.length > n && html`<div class="stu-more"><${Button} variant="ghost" onClick=${() => setN(n + 30)}>عرض المزيد<//></div>`}`}
  </div>`;
}

// ------------------------------------------------------------ الصفحة
export default function Profile({ params, query }) {
  const id = params.id;
  const { data, error, loading, reload, refresh } = useAsync(async () => {
    const [p, a] = await Promise.all([rpc('student_profile', { p_student_id: id }), rpc('analytics_student', { p_student_id: id }).catch(() => null)]);
    return { p, a };
  }, [id]);
  const [tab, setTab] = useState(TABS.some((t) => t.value === query?.tab) ? query.tab : 'attendance');
  const owner = isOwner();

  if (loading) return html`<div class="page"><${PageHead} title="ملف الطالب" back backTo="/students" /><${Loading} /></div>`;
  if (error || !data) return html`<div class="page"><${PageHead} title="ملف الطالب" back backTo="/students" /><${ErrorBox} error=${error} onRetry=${reload} /></div>`;
  const { p, a } = data;
  const s = p.student;
  const cur = currency();
  const b = balanceInfo(p.balance.balance, cur);
  const st = STUDENT_STATUS[s.status];
  const enrollments = (p.enrollments || []).filter((e) => e.status !== 'ended');
  const phones = [['student', 'الطالب', s.student_phone], ['father', 'الأب', s.father_phone], ['mother', 'الأم', s.mother_phone]].filter((x) => x[2]);

  const send = () => openSendQueue({ studentIds: [s.id], pickKind: true });
  const collect = async () => { const r = await openCollect({ student: { id: s.id, name: s.name, code: s.code }, balance: p.balance.balance }); if (r) refresh(); };
  const menu = () => openSheet(MenuSheet, { title: 'إجراءات الطالب', props: { student: s, enrollments: p.enrollments || [], onDone: refresh } });
  const photo = async () => { if (await openSheet(PhotoView, { title: s.name, props: { student: s } })) refresh(); };
  const editEnr = async (e) => { if (await openSheet(EnrollmentEdit, { title: 'تعديل التسجيل', props: { student: s, enr: e } })) refresh(); };
  const addEnr = async () => { if (await openSheet(EnrollForm, { title: 'إضافة إلى مجموعة', props: { student: s, enrolledGroupIds: enrollments.map((e) => e.group_id) } })) refresh(); };
  const exc = (e) => (e.is_free ? 'مجاني' : e.special_price != null ? `سعر خاص ${money(e.special_price, cur)}` : Number(e.discount_pct) > 0 ? `خصم ${num(e.discount_pct, 0)}%` : '');
  const msgs = (p.messages || []).slice(0, 3);

  return html`<div class="page">
    <${PageHead} title="ملف الطالب" back backTo="/students" />
    ${s.deleted && html`<div style="margin-bottom:12px"><${Callout} kind="bad">هذا الطالب محذوف، ويمكن استرجاعه من «المزيد ← البيانات ← المحذوفات».<//></div>`}
    <div class="stack-lg">
      <section class="card pad prf-head">
        <div class="prf-id">
          <button type="button" class="prf-photo" onClick=${photo} aria-label="صورة الطالب"><${Avatar} name=${s.name} size="lg" photo=${s.photo_url} /></button>
          <div class="grow">
            <h1 class="h2">${s.name}</h1>
            <div class="row wrap small"><span class="num ltr strong">${s.code}</span>${st && s.status !== 'active' && html`<${Badge} kind=${st.kind}>${st.label}<//>`}<${Badge} kind=${b.kind}>${b.label}<//></div>
            <div class="small muted">${s.center_name}${s.joined_on ? ` — منذ ${dateNum(d10(s.joined_on))}` : ''}</div>
          </div>
        </div>
        ${phones.length > 0 && html`<div class="prf-phones">
          ${phones.map(([k, label, ph]) => html`<div class="prf-phone" key=${k}>
            <span class="prf-phone-l">${label}${k === s.primary_guardian && html`<${Badge} kind="brand">تصله الرسائل<//>`}</span>
            <a class="num ltr strong" href=${telLink(ph)}>${phoneFmt(ph)}</a>
            <a class="btn quiet icon" href=${waLink(ph, '')} target="_blank" rel="noopener" aria-label=${`واتساب ${label}`}><${Icon} name="chat" size=${20} /></a>
          </div>`)}
        </div>`}
        ${s.notes && html`<div class="small prf-notes">${s.notes}</div>`}
      </section>

      <section class="stack-sm">
        <div class="section-title"><span>المجموعات</span>${owner && html`<${Button} variant="quiet" size="sm" icon="plus" onClick=${addEnr}>إضافة<//>`}</div>
        ${enrollments.length === 0 ? html`<div class="small muted">الطالب غير مسجَّل في أي مجموعة.</div>`
          : html`<div class="card"><div class="list">
              ${enrollments.map((e) => html`<${Item} key=${e.id} title=${e.group_name} onClick=${owner ? () => editEnr(e) : undefined} chev=${owner}
                sub=${`${e.center_name} — ${BILLING[e.billing_mode]?.label || ''}${e.billing_mode === 'package' ? ` (باقي ${num(e.pkg_remaining || 0, 0)} حصة)` : ''}`}
                end=${html`${e.status === 'paused' && html`<${Badge} kind="warn">موقوف<//>`}${exc(e) && html`<${Badge} kind="brand">${exc(e)}<//>`}<span class="num small muted">${money(e.price, cur)}</span>`} />`)}
            </div></div>`}
      </section>

      <section class="stack">
        <${Tabs} value=${tab} onValue=${setTab} tabs=${TABS} />
        ${tab === 'attendance' && html`<${AttendanceTab} p=${p} a=${a} />`}
        ${tab === 'homework' && html`<${HomeworkTab} p=${p} />`}
        ${tab === 'scores' && html`<${ScoresTab} p=${p} a=${a} />`}
        ${tab === 'account' && html`<${AccountTab} p=${p} reload=${refresh} />`}
      </section>

      <section class="stack-sm">
        <div class="section-title"><span>آخر الرسائل</span><a class="small" href=${href('/more/messages', { student: s.id })}>سجل الرسائل</a></div>
        ${msgs.length === 0 ? html`<div class="small muted">لم تُرسل رسائل لولي أمر هذا الطالب بعد.</div>`
          : html`<div class="card"><div class="list">${msgs.map((m) => html`<${Item} key=${m.id} title=${MSG_KIND[m.kind] || m.kind} sub=${String(m.body || '').replace(/\s+/g, ' ').slice(0, 90)} end=${html`<span class="small muted">${ago(m.created_at)}</span>`} />`)}</div></div>`}
      </section>
    </div>

    <div class="prf-actions">
      <${Button} variant="primary" icon="chat" onClick=${send}>إرسال لولي الأمر<//>
      ${canCollect() && b.owes && html`<${Button} variant="ok" icon="cash" onClick=${collect}>تحصيل<//>`}
      <${Button} variant="ghost" iconOnly icon="dots-v" aria-label="المزيد من الإجراءات" onClick=${menu} />
    </div>
  </div>`;
}
