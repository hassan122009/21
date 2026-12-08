// الهيكل العام: الإقلاع → (إعداد/دخول/استعادة/إعداد مساحة) → التطبيق (شريط علوي + عرض + شريط تبويبات)
import { html, useState, useEffect, useRef, useErrorBoundary } from './lib/kit.js';
import { app, useApp, setCenter } from './lib/store.js';
import { sb, configured, loadMe, refreshConfig } from './lib/api.js';
import { queue } from './lib/queue.js';
import { useRoute, match, navigate, href } from './lib/router.js';
import { Icon, Button, Item, ErrorBox, Empty, Loading, OverlayHost, Toasts, openSheet, toast } from './lib/ui.js';
import { openSearch } from './lib/search.js';
import { ago } from './lib/fmt.js';
import { routes, TABS } from './routes.js';
import { AuthScreen, OnboardScreen, RecoveryScreen, ConfigMissing, enterApp } from './auth.js';

// ---------------------------------------------------------------- الإقلاع
async function boot() {
  if (!configured) return app.set({ phase: 'config' });
  try {
    const { data } = await sb.auth.getSession();
    if (!data.session) {
      // فتح دون اتصال بعد جلسة سابقة: نكمل ببيانات الجهاز
      if (navigator.onLine === false && localStorage.getItem('tp-boot-cache-v1')) { await enterApp(); return; }
      return app.set({ phase: 'auth' });
    }
    await enterApp();
  } catch (e) {
    console.error('boot', e);
    app.set({ phase: e.code === 'network' ? 'auth' : 'error', bootError: e });
  }
}
let booted = false;
function startOnce() {
  if (booted) return; booted = true;
  if (sb) {
    sb.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') app.set({ phase: 'recovery' });
      else if (event === 'SIGNED_OUT') app.set({ phase: 'auth', me: null, config: null });
    });
  }
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); app.set({ installEvent: e }); });
  boot();
}

// ---------------------------------------------------------------- نوافذ الشريط العلوي
function CenterPicker({ close }) {
  const { config, centerId } = app.get();
  const centers = config?.centers || [];
  const pick = (id) => { setCenter(id); close(true); };
  return html`<div class="sheet-body"><div class="card"><div class="list">
    <${Item} title="كل السناتر" onClick=${() => pick(null)} end=${!centerId && html`<${Icon} name="check" class="t-brand" />`} />
    ${centers.map((c) => html`<${Item} key=${c.id} title=${c.name} sub=${c.address || ''} onClick=${() => pick(c.id)} end=${centerId === c.id && html`<${Icon} name="check" class="t-brand" />`} />`)}
  </div></div></div>`;
}
function QueueSheet({ close }) {
  const [, force] = useState(0);
  useEffect(() => queue.subscribe(() => force((n) => n + 1)), []);
  const pending = queue.list(); const failed = queue.failed();
  const [busy, setBusy] = useState(false);
  const retry = async () => { setBusy(true); try { const n = await queue.flush(); if (n) toast.ok(`أُرسلت ${n} عملية`); } finally { setBusy(false); } };
  return html`<div class="sheet-body stack">
    ${pending.length === 0 && failed.length === 0 && html`<${Empty} icon="check-circle" title="كل شيء مُرسَل" hint="لا توجد عمليات منتظرة." />`}
    ${pending.length > 0 && html`<div><div class="section-title">منتظرة للإرسال (${pending.length})</div><div class="card"><div class="list">
      ${pending.map((p) => html`<${Item} key=${p.id} title=${p.label || p.fn} sub=${ago(p.at)} />`)}</div></div></div>`}
    ${failed.length > 0 && html`<div><div class="section-title"><span>لم تُنفَّذ (${failed.length})</span><button type="button" class="btn quiet sm" onClick=${() => queue.clearFailed()}>مسح الكل</button></div><div class="card"><div class="list">
      ${failed.map((p) => html`<${Item} key=${p.id} title=${p.label || p.fn} sub=${p.error} end=${html`<button class="btn quiet sm" onClick=${() => queue.dismissFailed(p.id)}>إخفاء</button>`} />`)}</div></div>
      <div class="tiny faint" style="padding:6px 4px">هذه العمليات رفضها الخادم (مثلًا حصة أُغلقت). راجع الطالب يدويًا.</div></div>`}
  </div>
  <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close()}>إغلاق<//>${pending.length > 0 && html`<${Button} variant="primary" icon="refresh" busy=${busy} onClick=${retry}>إرسال الآن<//>`}</div>`;
}

// ---------------------------------------------------------------- العرض
const loaded = new Map();
function Guard({ children }) {
  const [error, reset] = useErrorBoundary((e) => console.error('view', e));
  if (error) return html`<div class="page"><${ErrorBox} error=${error} onRetry=${reset} /></div>`;
  return children;
}
function ViewHost({ entry, params, query, path, tick }) {
  // الشاشة تُقرأ من الذاكرة بالمسار الحالي مباشرة: لا تُرسَم شاشة قديمة بمعاملات شاشة جديدة أثناء الانتقال
  const [, bump] = useState(0);
  const [err, setErr] = useState(null);
  const Comp = loaded.get(entry.path) || null;
  useEffect(() => {
    setErr(null);
    if (loaded.get(entry.path)) return undefined;
    let on = true;
    entry.load().then((m) => { loaded.set(entry.path, m.default); if (on) bump((n) => n + 1); }).catch((e) => on && setErr(e));
    return () => { on = false; };
  }, [entry.path]);
  if (err) return html`<div class="page"><${ErrorBox} error=${new Error('تعذر تحميل الشاشة. تحقق من الاتصال ثم أعد المحاولة.')} onRetry=${() => location.reload()} /></div>`;
  if (!Comp) return html`<${Loading} />`;
  return html`<${Guard} key=${path + ':' + tick}><${Comp} params=${params} query=${query} /><//>`;
}

// تحديث البيانات دون إعادة تحميل الصفحة (فلا يخرج المستخدم من حسابه): نعيد جلب بيانات الحساب والإعدادات ونرسل ما في طابور الإرسال ثم نعيد رسم الشاشة الحالية
async function refreshAll() {
  if (app.get().refreshing) return;
  app.set({ refreshing: true });
  try { await Promise.allSettled([loadMe(), queue.flush()]); } catch { /* تجاهل */ }
  app.set({ refreshing: false, refreshTick: (app.get().refreshTick || 0) + 1 });
  if (navigator.onLine === false) toast('لا يوجد اتصال بالإنترنت: تُعرض آخر بيانات محفوظة.', { kind: 'warn' }); else toast.ok('تم تحديث البيانات');
}

function Topbar() {
  const { config, centerId, online, queueCount, refreshing } = useApp();
  const centers = config?.centers || [];
  const cur = centers.find((c) => c.id === centerId);
  return html`<header class="topbar">
    ${centers.length > 1 && html`<button type="button" class="center-chip" onClick=${() => openSheet(CenterPicker, { title: 'السنتر', size: 'sm' })} aria-label="اختيار السنتر">
      <${Icon} name="building" size=${18} /><span class="ellipsis">${cur ? cur.name : 'كل السناتر'}</span><${Icon} name="chev-down" size=${16} /></button>`}
    <button type="button" class="search-trigger" onClick=${() => openSearch()} aria-label="بحث"><${Icon} name="search" size=${20} /><span class="ellipsis">ابحث بالاسم أو الكود أو الهاتف</span></button>
    <button type="button" class=${`refresh-btn ${refreshing ? 'spin' : ''}`} onClick=${refreshAll} aria-label="تحديث البيانات" title="تحديث البيانات"><${Icon} name="refresh" size=${20} /></button>
    ${(!online || queueCount > 0) && html`<button type="button" class="sync-chip" onClick=${() => openSheet(QueueSheet, { title: 'حالة الإرسال', size: 'md' })}>
      <${Icon} name=${online ? 'refresh' : 'wifi-off'} size=${16} />${!online ? 'بلا اتصال' : ''}${queueCount > 0 ? ` ${queueCount} منتظر` : ''}</button>`}
  </header>`;
}

function Shell() {
  const route = useRoute();
  let entry = null; let params = {};
  for (const r of routes) { const m = match(r.path, route.path); if (m) { entry = r; params = m; break; } }
  useEffect(() => { if (route.path === '/' ) navigate('/today', { replace: true }); }, [route.path]);
  const immersive = !!entry?.immersive;
  const tab = entry?.tab;
  const mainRef = useRef(null);
  const tick = useApp((s) => s.refreshTick) || 0;
  // التمرير على الشاشات الكبيرة يحدث داخل .view (وعلى الهاتف داخل الصفحة نفسها)
  useEffect(() => { window.scrollTo(0, 0); mainRef.current?.scrollTo?.(0, 0); }, [route.path]);
  // لون القسم الحالي: يكتبه الشل على <html> فتتغير ألوان كل شيء (حتى النوافذ المنبثقة) ولون شريط الحالة في الهاتف
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.tab = tab || 'today';
    const id = requestAnimationFrame(() => {
      const c = getComputedStyle(root).getPropertyValue('--brand').trim();
      const m = document.querySelector('meta[name="theme-color"]');
      if (m && c) m.setAttribute('content', c);
    });
    return () => cancelAnimationFrame(id);
  }, [tab]);
  useEffect(() => () => { delete document.documentElement.dataset.tab; }, []);
  return html`<div class=${`app ${immersive ? 'immersive' : ''}`}>
      <${Topbar} />
      <main class="view" id="main" ref=${mainRef}>
        ${entry ? html`<${ViewHost} entry=${entry} params=${params} query=${route.query} path=${route.path} tick=${tick} />`
          : route.path === '/' ? html`<${Loading} />`
          : html`<div class="page"><${Empty} icon="search" title="الصفحة غير موجودة" action=${html`<${Button} variant="primary" onClick=${() => navigate('/today')}>العودة لليوم<//>`} /></div>`}
      </main>
      <nav class="tabbar" aria-label="التنقل الرئيسي">
        ${TABS.map((t) => html`<a key=${t.id} data-id=${t.id} class=${`tab ${tab === t.id ? 'on' : ''}`} href=${href(t.path)} aria-current=${tab === t.id ? 'page' : undefined}><${Icon} name=${t.icon} size=${24} /><span>${t.label}</span></a>`)}
      </nav>
    </div>`;
}

export function Root() {
  const phase = useApp((s) => s.phase);
  useEffect(() => { startOnce(); }, []);
  let body;
  if (phase === 'boot') body = html`<div class="auth"><${Loading} /></div>`;
  else if (phase === 'config') body = html`<${ConfigMissing} />`;
  else if (phase === 'auth') body = html`<${AuthScreen} />`;
  else if (phase === 'recovery') body = html`<${RecoveryScreen} />`;
  else if (phase === 'onboard') body = html`<${OnboardScreen} />`;
  else if (phase === 'error') body = html`<div class="auth"><div class="auth-card"><${ErrorBox} error=${app.get().bootError} onRetry=${() => location.reload()} /></div></div>`;
  else body = html`<${Shell} />`;
  return html`${body}<${OverlayHost} /><${Toasts} />`;
}
