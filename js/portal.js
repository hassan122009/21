// بوابة ولي الأمر والطالب (للعرض فقط): يدخل برقم الهاتف المسجّل + كود الطالب، فيرى الحضور والواجب والدرجات والحساب.
// لا حساب ولا جلسة: استدعاء واحد لدالة portal_data بمفتاح anon، والخادم يحدّ المحاولات (5 خاطئة ثم قفل 15 دقيقة) ويردّ بخطأ عام لا يكشف أيّ الحقلين خاطئ.
// بيانات الدخول تُحفظ في sessionStorage (تبقى بعد تحديث الصفحة، وتُمسح بإغلاق التبويب أو بعد 15 دقيقة خمول أو بزر «خروج»).
// وإن اختار المستخدم «تذكّرني على هذا الجهاز» تُحفظ في localStorage حتى 30 يومًا من آخر استخدام.
// الطالب الموقوف أو المنسحب لا يستلم أي بيانات من الخادم: يرى رسالة واضحة بحالته ويُسجَّل خروجه تلقائيًا
// (الفحص يجري عند فتح الصفحة، وكل دقيقتين أثناء فتحها، وعند العودة إليها بعد غياب).
import { html, render, useState, useEffect, useRef, useMemo } from './lib/kit.js';
import { ICONS } from './lib/icons.js';
import { toLatin, money, num, pct, dateLong, dateNum, timeAr, timeRange } from './lib/fmt.js';
import { ATT, HW, ASSESS_KIND, balanceInfo, label } from './lib/labels.js';
import { BarChart, Meter, pctKind } from './lib/charts.js';

const cfg = window.PLATFORM_CONFIG || {};
const client = window.supabase && cfg.supabaseUrl && cfg.anonKey
  ? window.supabase.createClient(cfg.supabaseUrl, cfg.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  : null;

const GENERIC = 'تعذّر عرض البيانات. تأكد من رقم الهاتف المسجّل لدى المعلم ومن كود الطالب ثم حاول مرة أخرى.';
const IDLE_MS = 15 * 60 * 1000;
const POLL_MS = 2 * 60 * 1000;      // تحديث هادئ تلقائي (يكشف الإيقاف والتغييرات والصفحة مفتوحة)
const STALE_MS = 30 * 1000;         // عند العودة للصفحة نحدّث إن مرّ أكثر من هذه المدة على آخر تحديث
const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const SKEY = 'tp-portal-session';   // sessionStorage: يبقى بعد تحديث الصفحة ويُمسح بإغلاق التبويب
const RKEY = 'tp-portal-remember';  // localStorage: «تذكّرني على هذا الجهاز»
const EXPIRED = 'انتهت الجلسة لعدم النشاط. اكتب البيانات من جديد للمتابعة.';

const validRec = (r) => !!r && /^\+?\d{8,20}$/.test(String(r.phone || '')) && /^\d{5,8}$/.test(String(r.code || '')) && Number.isFinite(Number(r.t));
const saved = {
  // يعيد { phone, code, remember } أو { expired: true } أو null
  load() {
    let expired = false;
    try {
      const r = JSON.parse(localStorage.getItem(RKEY) || 'null');
      if (validRec(r) && Date.now() - Number(r.t) < REMEMBER_MS) return { phone: r.phone, code: r.code, remember: true };
      if (r) localStorage.removeItem(RKEY);
    } catch { /* تجاهل */ }
    try {
      const s = JSON.parse(sessionStorage.getItem(SKEY) || 'null');
      if (validRec(s)) { if (Date.now() - Number(s.t) < IDLE_MS) return { phone: s.phone, code: s.code, remember: false }; expired = true; }
      if (s) sessionStorage.removeItem(SKEY);
    } catch { /* تجاهل */ }
    return expired ? { expired: true } : null;
  },
  save(c) {
    const rec = JSON.stringify({ phone: c.phone, code: c.code, t: Date.now() });
    try {
      if (c.remember) { localStorage.setItem(RKEY, rec); sessionStorage.removeItem(SKEY); }
      else { sessionStorage.setItem(SKEY, rec); localStorage.removeItem(RKEY); }
    } catch { /* التخزين غير متاح (وضع خاص مثلًا): تبقى الجلسة في الذاكرة فقط */ }
  },
  clear() {
    try { sessionStorage.removeItem(SKEY); } catch { /* تجاهل */ }
    try { localStorage.removeItem(RKEY); } catch { /* تجاهل */ }
  },
};
const isOff = (r) => !!r.blocked || (!!r.student && !!r.student.status && r.student.status !== 'active');
const split = (results) => ({ live: results.filter((r) => !isOff(r)), off: results.filter(isOff) });
const cleanPhone = (p) => String(p || '').replace(/[^\d+]/g, '').slice(0, 20);

async function fetchPortal(phone, code) {
  if (!client) return { ok: false, error: 'config' };
  try {
    const { data, error } = await client.rpc('portal_data', { p_phone: phone, p_code: code });
    if (error) return { ok: false, error: /fetch|network|load failed/i.test(String(error.message)) ? 'network' : 'server' };
    return data || { ok: false, error: 'invalid' };
  } catch { return { ok: false, error: 'network' }; }
}

function Ico({ name, size = 20 }) {
  return html`<svg class="ico" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: ICONS[name] || ICONS.info }} />`;
}
const Badge = ({ kind = '', children }) => html`<span class=${`badge ${kind}`}>${children}</span>`;
const safeImg = (u) => (typeof u === 'string' && /^(data:image\/(png|jpe?g|webp|gif);base64,|https:\/\/)/i.test(u) ? u : null);
const clock = (ms) => { const t = new Date(ms); return timeAr(`${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`); };
const sched = (g) => (g.schedule || []).map((s) => `${s.day} ${timeRange(s.start_time, s.end_time)}`).join('، ');

// ---------------------------------------------------------------- الدخول
function Login({ onData }) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [until, setUntil] = useState(0);
  const [remember, setRemember] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!until) return undefined; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [until]);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  const locked = left > 0;

  const submit = async (e) => {
    e.preventDefault();
    if (busy || locked) return;
    const p = toLatin(phone).replace(/[\s\-()]/g, '');
    const c = toLatin(code).replace(/\D/g, '');
    if (p.length < 8 || c.length < 5) { setErr('اكتب رقم الهاتف المسجّل لدى المعلم وكود الطالب (5 أو 6 أرقام).'); return; }
    setBusy(true); setErr('');
    const r = await fetchPortal(p, c);
    setBusy(false);
    if (r.ok) { setCode(''); onData(r.results, { phone: p, code: c, remember }); return; }
    if (r.error === 'locked') { setUntil(Date.now() + (Number(r.retry_after) || 900) * 1000); setNow(Date.now()); setErr(''); return; }
    setErr(r.error === 'network' ? 'تعذّر الاتصال بالإنترنت. تأكد من اتصالك وحاول مرة أخرى.' : r.error === 'config' ? 'البوابة غير مُعدّة بعد. تواصل مع المعلم.' : GENERIC);
  };

  return html`<div class="auth"><form class="auth-card pt-login" onSubmit=${submit} autocomplete="off">
    <div class="brand-mark"><div class="logo"><${Ico} name="book" size=${26} /></div><div><div class="name">بوابة ولي الأمر والطالب</div><div class="tag">متابعة الحضور والواجب والدرجات والحساب</div></div></div>
    <p class="small muted" style="margin:0">اكتب رقم الهاتف المسجّل لدى المعلم، وكود الطالب المطبوع على كارته.</p>
    <label class="field"><span class="label">رقم الهاتف</span>
      <input class="input big ltr-in" dir="ltr" type="tel" inputmode="tel" autocomplete="tel" name="phone" placeholder="01xxxxxxxxx" maxlength="20" value=${phone} onInput=${(e) => setPhone(e.target.value)} /></label>
    <label class="field"><span class="label">كود الطالب</span>
      <input class="input big ltr-in" dir="ltr" type="text" inputmode="numeric" autocomplete="off" name="student-code" placeholder="10001" maxlength="8" value=${code} onInput=${(e) => setCode(e.target.value)} /></label>
    <label class="check pt-remember"><input type="checkbox" checked=${remember} onChange=${(e) => setRemember(e.target.checked)} /><span>تذكّرني على هذا الجهاز</span></label>
    ${remember && html`<p class="tiny faint" style="margin:0">سيبقى حسابك مفتوحًا على هذا الجهاز حتى 30 يومًا دون إعادة كتابة البيانات. لا تستخدمه إلا على جهازك الشخصي، ويمكنك إنهاءه في أي وقت بزر «خروج».</p>`}
    ${err && html`<div class="callout bad" role="alert"><${Ico} name="x-circle" /><div>${err}</div></div>`}
    ${locked && html`<div class="callout warn" role="alert"><${Ico} name="lock" /><div>محاولات كثيرة غير صحيحة. حاول مرة أخرى بعد <b class="num">${Math.ceil(left / 60)}</b> دقيقة.</div></div>`}
    <button class="btn primary lg block" type="submit" disabled=${busy || locked}>${busy ? 'جارٍ التحقق…' : 'عرض البيانات'}</button>
    <p class="tiny faint" style="margin:0">لا تشارك الكود مع أحد. هذه الصفحة للاطلاع فقط ولا يمكن تعديل أي بيانات منها.</p>
  </form></div>`;
}

// ---------------------------------------------------------------- الإيقاف والتحميل وانقطاع الاتصال
// حساب موقوف مؤقتًا أو منسحب: رسالة واضحة + أرقام المعلم للتواصل. out = تم تسجيل الخروج تلقائيًا؛ page = تُعرض كصفحة مستقلة.
function BlockedNotice({ items, out = false, page = false }) {
  return html`<div class=${`pt-blocked${page ? ' pt-note' : ''}`} role="alert">${items.map((r, k) => {
    const gone = (r.blocked || (r.student && r.student.status)) === 'withdrawn';
    const phones = ((r.teacher && r.teacher.phones) || []).map(cleanPhone).filter((p) => p.length >= 6).slice(0, 3);
    const who = r.student ? r.student.name : '';
    const tname = r.teacher ? `${r.teacher.name}${r.teacher.subject ? ` — ${r.teacher.subject}` : ''}` : '';
    return html`<div class=${`pt-bl${gone ? ' gone' : ''}`} key=${k}>
      <div class="pt-bl-ic"><${Ico} name=${gone ? 'logout' : 'pause'} size=${24} /></div>
      <div class="pt-bl-body">
        <div class="pt-bl-t">${gone ? `تم تسجيل انسحاب ${who}` : `تم إيقاف حساب ${who}`}</div>
        <div class="pt-bl-d">لدى ${tname}. ${gone ? 'للاستفسار عن الحساب تواصل مع المعلم.' : 'لا يمكن عرض البيانات حاليًا حتى يعيد المعلم تفعيل الحساب. تواصل معه لمعرفة السبب.'}</div>
        ${phones.length > 0 && html`<div class="pt-bl-ph">${phones.map((p) => html`<a class="btn sm" key=${p} href=${`tel:${p}`}><${Ico} name="phone" size=${16} /> <span class="num ltr">${p}</span></a>`)}</div>`}
        ${out && html`<div class="tiny">تم تسجيل خروجك تلقائيًا من هذا الحساب.</div>`}
      </div>
    </div>`;
  })}</div>`;
}

function Splash({ text }) {
  return html`<div class="auth"><div class="auth-card pt-login pt-center" role="status"><span class="spin" aria-hidden="true"></span><div class="strong">${text}</div></div></div>`;
}

function Offline({ onRetry, onOther }) {
  return html`<div class="auth"><div class="auth-card pt-login pt-center">
    <div class="pt-bl-ic info"><${Ico} name="wifi-off" size=${26} /></div>
    <div class="strong">لا يوجد اتصال بالإنترنت</div>
    <p class="small muted" style="margin:0">حسابك محفوظ على هذا الجهاز، وسيُفتح تلقائيًا فور عودة الاتصال.</p>
    <button class="btn primary lg block" type="button" onClick=${onRetry}>إعادة المحاولة</button>
    <button class="btn quiet sm" type="button" onClick=${onOther}>الدخول ببيانات أخرى</button>
  </div></div>`;
}

// ---------------------------------------------------------------- الأقسام
function Overview({ d }) {
  const att = d.attendance.summary;
  const scored = d.scores.filter((s) => s.pct !== null && s.pct !== undefined);
  const avg = scored.length ? scored.reduce((s, x) => s + Number(x.pct), 0) / scored.length : null;
  const bal = balanceInfo(d.account.balance, d.account.currency);
  const last = d.attendance.rows[0];
  const hwGroups = d.groups.filter((g) => g.next_homework);
  return html`<div class="stack">
    ${d.next_session ? html`<div class="pt-next"><${Ico} name="calendar" size=${22} /><div><div class="small muted">الحصة القادمة</div><div class="strong">${d.next_session.text}</div>${d.next_session.note && html`<div class="small muted">${d.next_session.note}</div>`}</div></div>`
      : html`<div class="callout"><${Ico} name="calendar" /><div>لا توجد حصة قادمة مجدولة حاليًا.</div></div>`}
    ${last && last.status === 'absent' && html`<div class="callout warn"><${Ico} name="alert" /><div>غاب في آخر حصة (${dateLong(last.date)}).</div></div>`}
    <div class="pt-stats">
      <div class="stat"><div class=${`v t-${pctKind(att.pct)}`}>${att.pct === null || att.pct === undefined ? '—' : pct(att.pct)}</div><div class="l">نسبة الحضور</div></div>
      <div class="stat"><div class=${`v t-${pctKind(avg)}`}>${avg === null ? '—' : pct(avg)}</div><div class="l">متوسط الدرجات</div></div>
      <div class="stat"><div class=${`v t-${bal.kind === 'bad' ? 'bad' : bal.kind === 'ok' ? 'ok' : ''}`} style="font-size:var(--fs-lg)">${bal.owes ? bal.short : bal.kind === 'ok' ? 'مدفوع' : bal.short}</div><div class="l">${bal.owes ? 'المتبقي عليه' : bal.kind === 'ok' ? 'الحساب' : 'رصيد له'}</div></div>
    </div>
    ${hwGroups.length > 0 && html`<div><div class="section-title">الواجب القادم</div><div class="card"><div class="list">${hwGroups.map((g) => html`<div class="item" key=${g.id}><div class="item-main"><div class="item-title">${g.next_homework}</div><div class="item-sub">${g.name}</div></div></div>`)}</div></div></div>`}
    <div><div class="section-title">المجموعات</div><div class="card"><div class="list">${d.groups.length === 0 ? html`<div class="item"><div class="item-main muted">غير مسجّل في مجموعة حاليًا.</div></div>`
      : d.groups.map((g) => html`<div class="item" key=${g.id}><div class="item-main"><div class="item-title">${g.name}</div><div class="item-sub">${g.center_name}${sched(g) ? ` · ${sched(g)}` : ''}</div></div></div>`)}</div></div></div>
  </div>`;
}

function Attendance({ d }) {
  const a = d.attendance; const s = a.summary;
  const [all, setAll] = useState(false);
  const rows = all ? a.rows : a.rows.slice(0, 12);
  const hwTotal = Number(a.homework.complete) + Number(a.homework.partial) + Number(a.homework.none);
  return html`<div class="stack">
    <div class="card pad stack-sm">
      <div class="row between"><b>نسبة الحضور</b><b class=${`num t-${pctKind(s.pct)}`}>${s.pct === null || s.pct === undefined ? '—' : pct(s.pct)}</b></div>
      <${Meter} value=${s.pct === null || s.pct === undefined ? 0 : s.pct} kind=${s.pct === null || s.pct === undefined ? '' : undefined} label="نسبة الحضور" />
      <div class="pt-counts"><span><b class="num t-ok">${num(s.present, 0)}</b> حضر</span><span><b class="num t-warn">${num(s.late, 0)}</b> تأخر</span><span><b class="num t-bad">${num(s.absent, 0)}</b> غاب</span><span><b class="num">${num(s.excused, 0)}</b> بعذر</span></div>
    </div>
    ${hwTotal > 0 && html`<div class="card pad stack-sm"><b>الواجب</b>
      <div class="pt-counts"><span><b class="num t-ok">${num(a.homework.complete, 0)}</b> كامل</span><span><b class="num t-warn">${num(a.homework.partial, 0)}</b> ناقص</span><span><b class="num t-bad">${num(a.homework.none, 0)}</b> مش معمول</span></div></div>`}
    <div class="section-title">آخر الحصص</div>
    ${a.rows.length === 0 ? html`<div class="empty"><div class="t">لا توجد حصص مسجّلة بعد</div></div>`
      : html`<div class="card"><div class="list">${rows.map((r, i) => html`<div class="item" key=${i}>
          <div class="item-main"><div class="item-title">${dateLong(r.date)} <span class="muted small num">${timeAr(r.start_time)}</span></div><div class="item-sub">${r.group_name}</div></div>
          <div class="item-end">${r.homework && html`<${Badge} kind=${(HW[r.homework] || {}).kind || ''}>${label(HW, r.homework)}<//>`}<${Badge} kind=${(ATT[r.status] || {}).kind || ''}>${label(ATT, r.status)}<//></div>
        </div>`)}</div></div>
        ${a.rows.length > 12 && html`<button class="btn ghost block" type="button" onClick=${() => setAll(!all)}>${all ? 'عرض أقل' : `عرض كل الحصص (${num(a.rows.length, 0)})`}</button>`}`}
  </div>`;
}

function Scores({ d }) {
  const list = d.scores;
  const chart = list.filter((s) => s.pct !== null && s.pct !== undefined).slice(0, 10).reverse();
  if (list.length === 0) return html`<div class="empty"><div class="t">لا توجد درجات مسجّلة بعد</div></div>`;
  return html`<div class="stack">
    ${chart.length > 1 && html`<div class="card pad"><div class="small muted" style="margin-bottom:6px">نسبة الدرجات في آخر ${num(chart.length, 0)} اختبارات</div>
      <${BarChart} rows=${chart.map((s) => ({ label: dateNum(s.held_on).slice(0, 5), title: `${s.title}: ${pct(s.pct)}`, segs: [{ v: s.pct, kind: pctKind(s.pct) || 'brand' }] }))} height=${112} fmt=${(v) => `${num(v, 0)}%`} label="نسب الدرجات" /></div>`}
    <div class="card"><div class="list">${list.map((s, i) => html`<div class="item" key=${i}>
      <div class="item-main"><div class="item-title">${s.title}</div><div class="item-sub">${label(ASSESS_KIND, s.kind)} · ${dateNum(s.held_on)} · ${s.group_name}</div>
        ${s.group_avg !== null && s.group_avg !== undefined && !s.absent && html`<div class="tiny faint">متوسط المجموعة: <span class="num">${num(s.group_avg, 1)}</span> من <span class="num">${num(s.total, 0)}</span></div>`}</div>
      <div class="item-end">${s.absent ? html`<${Badge} kind="warn">غائب<//>` : s.score === null || s.score === undefined ? html`<${Badge}>لم تُرصد<//>`
        : html`<div class="pt-score"><b class=${`num t-${pctKind(s.pct)}`}>${num(s.score, 2)}</b><span class="small muted"> / <span class="num">${num(s.total, 0)}</span></span><div class="tiny faint num">${pct(s.pct)}</div></div>`}</div>
    </div>`)}</div></div>
  </div>`;
}

function Account({ d }) {
  const a = d.account; const cur = a.currency || d.teacher.currency;
  const bal = balanceInfo(a.balance, cur);
  return html`<div class="stack">
    <div class="pt-stats">
      <div class="stat"><div class="v" style="font-size:var(--fs-lg)">${money(a.charged, cur)}</div><div class="l">إجمالي المستحق</div></div>
      <div class="stat"><div class="v t-ok" style="font-size:var(--fs-lg)">${money(a.paid, cur)}</div><div class="l">المدفوع</div></div>
      <div class="stat"><div class=${`v t-${bal.kind === 'bad' ? 'bad' : bal.kind === 'ok' ? 'ok' : ''}`} style="font-size:var(--fs-lg)">${bal.kind === 'ok' ? money(0, cur) : bal.short}</div><div class="l">${bal.owes ? 'المتبقي' : bal.kind === 'ok' ? 'المتبقي' : 'رصيد له'}</div></div>
    </div>
    <div class="section-title">آخر الحركات</div>
    ${a.recent.length === 0 ? html`<div class="empty"><div class="t">لا توجد حركات بعد</div></div>`
      : html`<div class="card"><div class="list">${a.recent.map((r, i) => html`<div class="item" key=${i}>
          <div class="item-main"><div class="item-title">${r.label}</div><div class="item-sub">${r.date ? dateNum(r.date) : ''}</div></div>
          <div class="item-end"><b class=${`num ${r.type === 'payment' ? 't-ok' : ''}`}>${r.type === 'payment' ? '+' : ''}${money(r.amount, cur)}</b><${Badge} kind=${r.type === 'payment' ? 'ok' : ''}>${r.type === 'payment' ? 'دفعة' : 'مستحق'}<//></div>
        </div>`)}</div></div>`}
    <p class="small muted" style="margin:0">للدفع أو الاستفسار عن أي بند تواصل مع المعلم مباشرة.</p>
  </div>`;
}

// ---------------------------------------------------------------- الصفحة بعد الدخول
const TABS = [{ id: 'overview', label: 'ملخص' }, { id: 'attendance', label: 'الحضور' }, { id: 'scores', label: 'الدرجات' }, { id: 'account', label: 'الحساب' }];
function Portal({ results, blocked, busy, at, flash, onExit, onRefresh }) {
  const [i, setI] = useState(0);
  const [tab, setTab] = useState('overview');
  const d = results[Math.min(i, results.length - 1)];
  const logo = safeImg(d.teacher.logo_url);
  const Body = tab === 'attendance' ? Attendance : tab === 'scores' ? Scores : tab === 'account' ? Account : Overview;
  return html`<div class="pt-wrap">
    <header class="pt-head">
      ${logo ? html`<img class="pt-logo" src=${logo} alt="" />` : html`<div class="pt-logo ph"><${Ico} name="book" size=${22} /></div>`}
      <div class="pt-who"><div class="small muted ellipsis">${d.teacher.name}${d.teacher.subject ? ` — ${d.teacher.subject}` : ''}</div><h1 class="h2 ellipsis">${d.student.name}</h1>
        <div class="tiny faint">كود <span class="num ltr">${d.student.code}</span>${d.student.center_name ? ` · ${d.student.center_name}` : ''}</div></div>
      <button class=${`pt-refresh${busy ? ' busy' : ''}`} type="button" disabled=${busy} onClick=${onRefresh} aria-label="تحديث البيانات" title="تحديث البيانات"><${Ico} name="refresh" size=${20} /></button>
      <button class="btn quiet sm" type="button" onClick=${() => onExit('')}>خروج</button>
    </header>
    ${flash && html`<div class="pt-flash" role="status">${flash}</div>`}
    ${blocked.length > 0 && html`<${BlockedNotice} items=${blocked} />`}
    ${results.length > 1 && html`<div class="chips scroll pt-switch">${results.map((r, k) => html`<button type="button" key=${k} class=${`chip ${k === i ? 'on' : ''}`} onClick=${() => { setI(k); setTab('overview'); }}>${r.student.name} — ${r.teacher.name}</button>`)}</div>`}
    <nav class="pt-tabs" role="tablist">${TABS.map((t) => html`<button type="button" role="tab" key=${t.id} aria-selected=${tab === t.id} class=${tab === t.id ? 'on' : ''} onClick=${() => setTab(t.id)}>${t.label}</button>`)}</nav>
    <main class="pt-main"><${Body} d=${d} key=${`${i}-${tab}`} /></main>
    <footer class="pt-foot"><button class="btn ghost sm" type="button" disabled=${busy} onClick=${onRefresh}><${Ico} name="refresh" size=${16} /> ${busy ? 'جارٍ التحديث…' : 'تحديث'}</button>
      <span class="tiny faint">للعرض فقط · آخر تحديث <span class="num">${clock(at)}</span></span></footer>
  </div>`;
}

function App() {
  const [first] = useState(() => saved.load());          // يُقرأ مرة واحدة عند فتح الصفحة (يبقى الدخول بعد تحديث الصفحة)
  const [phase, setPhase] = useState(first && first.phone ? 'restore' : 'login'); // restore | offline | login | portal
  const [state, setState] = useState(null);              // { results, creds }
  const [note, setNote] = useState(first && first.expired ? EXPIRED : '');
  const [off, setOff] = useState({ list: [], auto: false }); // حسابات موقوفة/منسحبة + هل خرج المستخدم تلقائيًا بسببها
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState(Date.now());
  const [flash, setFlash] = useState('');
  const gen = useRef(0);                                  // يزيد عند كل خروج حتى لا يُطبَّق ردّ متأخر على جلسة أُغلقت
  const idle = useRef(Date.now());
  const lastOk = useRef(Date.now());
  const flashT = useRef(0);
  const latest = useRef(null);                            // أحدث دالة تحديث (تستعملها المؤقتات دون نسخ قديمة)

  const say = (text) => { setFlash(text); clearTimeout(flashT.current); flashT.current = setTimeout(() => setFlash(''), 3500); };
  const leave = (msg = '', list = [], auto = false) => {
    gen.current += 1; saved.clear();
    setState(null); setBusy(false); setNote(msg); setOff({ list, auto }); setPhase('login');
  };
  const enter = (results, creds, wasIn) => {
    const { live, off: gone } = split(results);
    if (live.length === 0) { leave('', gone, wasIn); return; }
    saved.save(creds);
    idle.current = Date.now(); lastOk.current = Date.now();
    setNote(''); setOff({ list: gone, auto: false }); setState({ results: live, creds }); setAt(Date.now()); setPhase('portal');
  };
  const refresh = async (silent) => {
    if (!state) return;
    const g = gen.current;
    if (!silent) setBusy(true);
    const r = await fetchPortal(state.creds.phone, state.creds.code);
    if (g !== gen.current) return;
    setBusy(false);
    if (r.ok) {
      const { live, off: gone } = split(r.results);
      if (live.length === 0) { leave('', gone, true); return; }
      setState((s) => (s ? { ...s, results: live } : s)); setOff({ list: gone, auto: false });
      setAt(Date.now()); lastOk.current = Date.now();
      if (!silent) say('تم تحديث البيانات ✓');
    } else if (r.error === 'network' || r.error === 'server') {
      if (!silent) say('تعذّر التحديث الآن: تأكد من الاتصال بالإنترنت وحاول مرة أخرى.');
    } else leave('تعذّر تحديث البيانات. اكتب بياناتك من جديد للمتابعة.');
  };
  latest.current = refresh;

  // فتح الصفحة وفيها جلسة محفوظة (بعد تحديث الصفحة مثلًا): نعيد الدخول تلقائيًا
  useEffect(() => {
    if (phase !== 'restore') return undefined;
    let dead = false;
    (async () => {
      const r = await fetchPortal(first.phone, first.code);
      if (dead) return;
      if (r.ok) enter(r.results, { phone: first.phone, code: first.code, remember: first.remember }, true);
      else if (r.error === 'network' || r.error === 'server') setPhase('offline');
      else leave('انتهت صلاحية الدخول المحفوظ. اكتب بياناتك من جديد.');
    })();
    return () => { dead = true; };
  }, [phase]);
  useEffect(() => {
    if (phase !== 'offline') return undefined;
    const go = () => setPhase('restore');
    window.addEventListener('online', go);
    return () => window.removeEventListener('online', go);
  }, [phase]);

  // أثناء الجلسة: خروج عند الخمول (إلا مع «تذكّرني»)، وتحديث هادئ دوريًا وعند العودة للصفحة
  useEffect(() => {
    if (!state) return undefined;
    const creds = state.creds;
    const g = gen.current;
    let wrote = 0;
    const bump = () => {
      if (g !== gen.current) return;
      const n = Date.now(); idle.current = n;
      if (n - wrote > 5000) { wrote = n; saved.save(creds); } // النشاط يمدّ مدة الجلسة المحفوظة
    };
    const check = () => {
      if (!creds.remember && Date.now() - idle.current > IDLE_MS) { leave(EXPIRED); return true; }
      return false;
    };
    const refreshIfStale = () => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false && Date.now() - lastOk.current > STALE_MS) latest.current(true);
    };
    const onVisible = () => { if (document.visibilityState === 'visible' && !check()) refreshIfStale(); };
    const onOnline = () => { if (!check()) refreshIfStale(); };
    // النشاط = إدخال فعلي من المستخدم فقط (لمس/نقر/لوحة مفاتيح/عجلة). حدث scroll وحده لا يُحتسب:
    // قد يصدر بلا أي تفاعل (تغيّر التخطيط أو تثبيت التمرير) فيُبقي الجلسة مفتوحة على جهاز متروك.
    const ev = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    ev.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    const t1 = setInterval(check, 15000);
    const t2 = setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine !== false) latest.current(true); }, POLL_MS);
    return () => {
      ev.forEach((e) => window.removeEventListener(e, bump));
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(t1); clearInterval(t2);
    };
  }, [!!state]);

  if (phase === 'restore') return html`<${Splash} text="جارٍ فتح حسابك…" />`;
  if (phase === 'offline') return html`<${Offline} onRetry=${() => setPhase('restore')} onOther=${() => leave('')} />`;
  if (!state) {
    return html`<div>
      ${off.list.length > 0 && html`<${BlockedNotice} items=${off.list} out=${off.auto} page />`}
      ${note && html`<div class="pt-note"><div class="callout"><${Ico} name="info" /><div>${note}</div></div></div>`}
      <${Login} onData=${(results, creds) => enter(results, creds, false)} />
    </div>`;
  }
  return html`<${Portal} results=${state.results} blocked=${off.list} busy=${busy} at=${at} flash=${flash} onRefresh=${() => refresh(false)} onExit=${(msg) => leave(msg || '')} />`;
}

render(html`<${App} />`, document.getElementById('root'));
