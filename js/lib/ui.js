// مكونات الواجهة المشتركة + طبقات (ورقة سفلية / نافذة / درج) + إشعارات + خُطّافات.
//   import { Button, Field, Input, Sheet…, openSheet, confirmDialog, toast, useAsync } from '../lib/ui.js';
import { html, useState, useEffect, useRef, useCallback, useId } from './kit.js';
import { ICONS, DIRECTIONAL } from './icons.js';
import { createStore, useStore } from './store.js';
import { num, money, initials, toLatin } from './fmt.js';
import { subscribeChanges, photoUrl } from './api.js';
import { navigate, back } from './router.js';

// ======================================================================= أيقونة
export function Icon({ name, size = 20, class: cls = '', style }) {
  const d = ICONS[name] || ICONS.info;
  return html`<svg class=${`ico ${DIRECTIONAL.has(name) ? 'dir ' : ''}${cls}`} width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style=${style} dangerouslySetInnerHTML=${{ __html: d }} />`;
}

// ======================================================================= أزرار
// variant: primary | ok | warn | bad | ghost | quiet   size: sm | lg   block / busy / icon="name"
export function Button({ variant = '', size = '', block, busy, icon, iconOnly, children, class: cls = '', ...rest }) {
  const c = ['btn', variant, size, block && 'block', busy && 'busy', iconOnly && 'icon', cls].filter(Boolean).join(' ');
  return html`<button type="button" ...${rest} class=${c} disabled=${busy || rest.disabled}>
    ${icon && html`<${Icon} name=${icon} size=${size === 'lg' ? 22 : 20} />`}${children}
  </button>`;
}

// ======================================================================= حقول
export function Field({ label, hint, error, required, group, help, children, class: cls = '' }) {
  const body = html`${label && html`<span class="label">${label}${required && html`<span class="req">*</span>`}${help && html`<${Help} text=${help} title=${typeof label === 'string' ? label : undefined} />`}</span>`}${children}
    ${error ? html`<span class="err">${error}</span>` : hint ? html`<span class="hint">${hint}</span>` : null}`;
  const c = `field ${error ? 'invalid ' : ''}${cls}`;
  return group ? html`<div class=${c} role="group">${body}</div>` : html`<label class=${c}>${body}</label>`;
}
// digits: يحوّل الأرقام العربية إلى لاتينية أثناء الكتابة (للكود والهاتف والمبالغ)
// ltr: اتجاه لاتيني محاذى لليمين (للهاتف/الكود)
export function Input({ value, onValue, onInput, digits, ltr, big, class: cls = '', type = 'text', inputRef, ...rest }) {
  const handle = (e) => {
    let v = e.target.value;
    if (digits) { const t = toLatin(v); if (t !== v) { v = t; e.target.value = t; } }
    onInput && onInput(e);
    onValue && onValue(v);
  };
  const extra = digits ? { inputMode: rest.inputMode || 'numeric', autocomplete: 'off' } : {};
  return html`<input ...${extra} ...${rest} ref=${inputRef} type=${type} value=${value ?? ''} onInput=${handle}
    dir=${ltr || digits ? 'ltr' : rest.dir} class=${`input ${ltr || digits ? 'ltr-in' : ''} ${big ? 'big' : ''} ${cls}`} />`;
}
export function Textarea({ value, onValue, class: cls = '', ...rest }) {
  return html`<textarea ...${rest} class=${`textarea ${cls}`} value=${value ?? ''} onInput=${(e) => onValue && onValue(e.target.value)} />`;
}
// options: [{ value, label }] أو نصوص
export function Select({ value, onValue, options = [], placeholder, class: cls = '', ...rest }) {
  return html`<select ...${rest} class=${`select ${cls}`} value=${value ?? ''} onChange=${(e) => onValue && onValue(e.target.value)}>
    ${placeholder !== undefined && html`<option value="">${placeholder}</option>`}
    ${options.map((o) => { const v = typeof o === 'object' ? o.value : o; const l = typeof o === 'object' ? o.label : o; return html`<option value=${v} selected=${String(v) === String(value ?? '')}>${l}</option>`; })}
  </select>`;
}
export function Switch({ checked, onChange, label, disabled }) {
  return html`<label class="switch"><input type="checkbox" checked=${!!checked} disabled=${disabled} onChange=${(e) => onChange && onChange(e.target.checked)} />${label && html`<span>${label}</span>`}</label>`;
}
export function Check({ checked, onChange, label, disabled, ariaLabel }) {
  return html`<label class="check"><input type="checkbox" checked=${!!checked} disabled=${disabled} aria-label=${ariaLabel || undefined} onChange=${(e) => onChange && onChange(e.target.checked)} />${label && html`<span>${label}</span>`}</label>`;
}
export function Segmented({ value, onValue, options }) {
  return html`<div class="segmented" role="tablist">${options.map((o) => html`<button type="button" class=${String(o.value) === String(value) ? 'on' : ''} onClick=${() => onValue(o.value)}>${o.label}</button>`)}</div>`;
}
// chips للاختيار (فلاتر): value مفرد أو مصفوفة عند multiple
export function Chips({ value, onValue, options, multiple, scroll }) {
  const has = (v) => (multiple ? (value || []).includes(v) : value === v);
  const toggle = (v) => { if (!multiple) return onValue(v); const cur = value || []; onValue(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]); };
  return html`<div class=${`chips ${scroll ? 'scroll' : ''}`}>${options.map((o) => html`<button type="button" class=${`chip ${has(o.value) ? 'on' : ''}`} onClick=${() => toggle(o.value)}>${o.label}</button>`)}</div>`;
}
export function SearchBox({ value, onValue, placeholder = 'بحث', inputRef, ...rest }) {
  return html`<div class="search-box"><${Icon} name="search" size=${20} /><input ...${rest} ref=${inputRef} class="input" type="search" enterkeyhint="search" placeholder=${placeholder} value=${value ?? ''} onInput=${(e) => onValue(e.target.value)} /></div>`;
}

// ======================================================================= عرض
export function Badge({ kind = '', children }) { return html`<span class=${`badge ${kind}`}>${children}</span>`; }
export function Dot({ kind = '' }) { return html`<span class=${`dot ${kind}`}></span>`; }
export function Spinner() { return html`<span class="spin" role="status" aria-label="جارٍ التحميل"></span>`; }
export function Loading() { return html`<div class="loading-center"><${Spinner} /></div>`; }
export function Skeleton({ h = 16, w = '100%', r }) { return html`<div class="skeleton" style=${{ height: h + 'px', width: w, borderRadius: r }}></div>`; }
export function SkeletonList({ rows = 5 }) {
  return html`<div class="card"><div class="list">${Array.from({ length: rows }, (_, i) => html`<div class="item" key=${i}><div class="skeleton" style="width:42px;height:42px;border-radius:50%"></div><div class="item-main"><${Skeleton} h=${14} w="55%" /><${Skeleton} h=${12} w="35%" /></div></div>`)}</div></div>`;
}
export function Money({ value, cur, signed, kind }) {
  if (value === null || value === undefined || value === '') return html`<span class="money">—</span>`;
  const n = Number(value);
  const c = cur ?? (money(0).split(' ')[1] || 'ج');
  const sign = signed && n > 0 ? '+' : '';
  return html`<span class=${`money ${kind ? 't-' + kind : ''}`}>${sign}${num(n, 2)}<span class="cur">${c}</span></span>`;
}
export function Stat({ label, value, kind, sub }) {
  return html`<div class="stat"><div class=${`v ${kind ? 't-' + kind : ''}`}>${value}</div><div class="l">${label}</div>${sub && html`<div class="tiny faint">${sub}</div>`}</div>`;
}
export function Callout({ kind = '', icon, children }) {
  const ic = icon || (kind === 'ok' ? 'check-circle' : kind === 'bad' ? 'x-circle' : kind === 'warn' ? 'alert' : 'info');
  return html`<div class=${`callout ${kind}`}><${Icon} name=${ic} size=${20} /><div>${children}</div></div>`;
}
export function Empty({ icon = 'info', title, hint, action }) {
  return html`<div class="empty"><div class="ico-wrap"><${Icon} name=${icon} size=${30} /></div><div class="t">${title}</div>${hint && html`<div class="d">${hint}</div>`}${action}</div>`;
}
export function ErrorBox({ error, onRetry }) {
  return html`<div class="empty"><div class="ico-wrap" style="background:var(--bad-soft);color:var(--bad)"><${Icon} name="alert" size=${30} /></div>
    <div class="t">تعذّر التحميل</div><div class="d">${error?.message || 'حدث خطأ غير متوقع.'}</div>
    ${onRetry && html`<${Button} variant="ghost" icon="refresh" onClick=${onRetry}>إعادة المحاولة<//>`}</div>`;
}
// صورة الطالب (مسار Storage) أو أول حرف من الاسم
export function Avatar({ name, photo, size = '', url }) {
  const [src, setSrc] = useState(url || null);
  useEffect(() => { let on = true; if (!url && photo) photoUrl(photo).then((u) => on && setSrc(u)); else setSrc(url || null); return () => { on = false; }; }, [photo, url]);
  return html`<span class=${`avatar ${size}`}>${src ? html`<img src=${src} alt="" loading="lazy" />` : initials(name)}</span>`;
}
// صف قائمة: <Item title sub end onClick href chev lead />
export function Item({ lead, title, sub, end, onClick, href, chev, class: cls = '', children }) {
  const inner = html`${lead}<div class="item-main"><div class="item-title">${title}</div>${sub && html`<div class="item-sub">${sub}</div>`}${children}</div>${(end || chev) && html`<div class="item-end">${end}${chev && html`<${Icon} name="chev" size=${18} class="chev" />`}</div>`}`;
  if (href) return html`<a class=${`item tap ${cls}`} href=${href}>${inner}</a>`;
  if (onClick) return html`<button type="button" class=${`item tap ${cls}`} onClick=${onClick}>${inner}</button>`;
  return html`<div class=${`item ${cls}`}>${inner}</div>`;
}
export function Tabs({ value, onValue, tabs }) {
  return html`<div class="tabs" role="tablist">${tabs.map((t) => html`<button type="button" role="tab" class=${`tab ${t.value === value ? 'on' : ''}`} onClick=${() => onValue(t.value)}>${t.label}</button>`)}</div>`;
}
// رأس صفحة داخل الشاشة: عنوان + زر رجوع اختياري + أزرار
export function PageHead({ title, back: showBack, backTo, actions, sub }) {
  return html`<div class="page-head">
    ${showBack && html`<${Button} variant="quiet" iconOnly icon="back" aria-label="رجوع" onClick=${() => (backTo ? navigate(backTo) : back())} />`}
    <div class="grow"><h1 class="h2">${title}</h1>${sub && html`<div class="small muted">${sub}</div>`}</div>
    ${actions}
  </div>`;
}

// ======================================================================= علامة التعجب للشرح
// <Help text="الشرح" title="عنوان اختياري" /> : دائرة صغيرة «!»؛ على الحاسوب يظهر الشرح عند الوقوف عليها، وعلى الهاتف عند الضغط عليها.
// تُستعمل بجانب كل عنوان أو حقل يحتاج توضيحًا. (span بدور زر وليس button كي لا تسرق تركيز الحقل داخل label)
let helpOpenId = null;
const helpSubs = new Set();
const setHelpOpen = (id) => { helpOpenId = id; helpSubs.forEach((f) => f()); };
export function Help({ text, title, class: cls = '' }) {
  const id = useId();
  const [, force] = useState(0);
  const ref = useRef(null);
  const [place, setPlace] = useState({ top: 0, left: 0, w: 260 });
  useEffect(() => { const f = () => force((n) => n + 1); helpSubs.add(f); return () => { helpSubs.delete(f); }; }, []);
  const open = helpOpenId === id;
  const show = () => {
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect();
    const w = Math.min(270, window.innerWidth - 24);
    const left = Math.max(12, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 12));
    const below = r.bottom + 190 < window.innerHeight || r.top < 190;
    setPlace({ w, left, top: below ? r.bottom + 8 : null, bottom: below ? null : window.innerHeight - r.top + 8 });
    setHelpOpen(id);
  };
  const hide = () => { if (helpOpenId === id) setHelpOpen(null); };
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!ref.current?.contains(e.target)) hide(); };
    const esc = (e) => { if (e.key === 'Escape') hide(); };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', esc);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc); window.removeEventListener('scroll', hide, true); window.removeEventListener('resize', hide); };
  }, [open]);
  const canHover = () => window.matchMedia?.('(hover: hover)').matches;
  const toggle = (e) => { e.preventDefault(); e.stopPropagation(); if (open) hide(); else show(); };
  return html`<span class=${`help ${open ? 'open' : ''} ${cls}`} ref=${ref} onMouseEnter=${() => { if (canHover()) show(); }} onMouseLeave=${() => { if (canHover()) hide(); }}>
    <span class="help-btn" role="button" tabindex="0" aria-label=${title ? `شرح: ${title}` : 'شرح'} aria-expanded=${open} onClick=${toggle}
      onKeyDown=${(e) => { if (e.key === 'Enter' || e.key === ' ') toggle(e); }}>!</span>
    ${open && html`<span class="help-pop" role="tooltip" style=${{ left: place.left + 'px', width: place.w + 'px', top: place.top != null ? place.top + 'px' : 'auto', bottom: place.bottom != null ? place.bottom + 'px' : 'auto' }}>${title && html`<b>${title}</b>`}${text}</span>`}
  </span>`;
}

// ======================================================================= بلاطات كبيرة (بديل القوائم المرصوصة)
// <Tiles><Tile icon="chart" title="التحليلات" sub="…" href=${href('/more/analytics')} tone="indigo" /></Tiles>
// tone: indigo | violet | teal | green | orange | amber | rose | pink | sky | slate
export function Tiles({ children, class: cls = '' }) { return html`<div class=${`tiles ${cls}`}>${children}</div>`; }
export function Tile({ icon, title, sub, href, onClick, tone = 'indigo', badge, wide, index = 0, class: cls = '', disabled }) {
  const inner = html`<span class="tile-ic"><${Icon} name=${icon} size=${26} /></span>
    <span class="tile-t">${title}</span>${sub ? html`<span class="tile-s">${sub}</span>` : null}${badge ? html`<span class="tile-badge">${badge}</span>` : null}`;
  const c = `tile tone-${tone} ${wide ? 'wide' : ''} ${cls}`;
  const st = { '--i': index };
  if (href && !disabled) return html`<a class=${c} style=${st} href=${href}>${inner}</a>`;
  return html`<button type="button" class=${c} style=${st} onClick=${onClick} disabled=${disabled}>${inner}</button>`;
}
export function SectionTitle({ children, help, end }) {
  return html`<div class="section-title"><span class="grow">${children}${help && html` <${Help} text=${help} />`}</span>${end}</div>`;
}

// ======================================================================= الطبقات
const overlays = createStore({ list: [] });
let oseq = 0;

// يفتح مكوّنًا داخل ورقة سفلية (أو نافذة على الشاشات الكبيرة). يعيد Promise بقيمة close(value)، أو undefined عند الإغلاق بالسحب/الخلفية.
//   const saved = await openSheet(MyForm, { title: 'سنتر جديد', props: { center } });
//   داخل المكوّن:  function MyForm({ close, ...props }) { … <div class="sheet-body">…</div><div class="sheet-foot">…</div> }
// kind: 'sheet' (افتراضي) | 'drawer' (درج جانبي)   size: sm | md | lg | full
export function openSheet(Comp, { title = '', size = 'md', props = {}, kind = 'sheet', dismissable = true } = {}) {
  return new Promise((resolve) => {
    const id = ++oseq;
    const close = (value) => { overlays.set((s) => ({ list: s.list.filter((o) => o.id !== id) })); resolve(value); };
    overlays.set((s) => ({ list: [...s.list, { id, Comp, title, size, props, kind, dismissable, close }] }));
  });
}
export function closeAllOverlays() {
  overlays.get().list.forEach((o) => o.close(undefined));
}

// التركيز المؤجَّل لا يسرق مكان الكتابة: تُنفَّذ تأثيرات الواجهة بعد أول إطار، فلو سبقها المستخدم (أو الماسح) ووضع
// التركيز على حقل كتابة داخل `root` نتركه مكانه، وإلا دخل ما يكتبه (رقم الهاتف مثلًا) في حقل الاسم.
export function focusSoft(el, root) {
  if (!el || typeof el.focus !== 'function') return;
  const a = document.activeElement;
  const typing = a && a !== el && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && (!root || root.contains(a));
  if (!typing) el.focus({ preventScroll: true });
}

function OverlayView({ o, top }) {
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    const el = ref.current;
    const auto = el && el.querySelector('[autofocus]');
    focusSoft(auto || el, el);
    // عند الإغلاق نعيد التركيز لما كان قبل فتح النافذة، لكن فقط إن لم يكن قد نُقل لمكان آخر
    // (التنظيف يتأخر إلى ما بعد الرسم، فقد تكون نافذة تالية فتحت وبدأ المستخدم الكتابة فيها)
    return () => {
      try {
        const a = document.activeElement;
        if (prev && prev.isConnected && prev.focus && (!a || a === document.body || a === document.documentElement)) prev.focus({ preventScroll: true });
      } catch { /* تجاهل */ }
    };
  }, []);
  const isDrawer = o.kind === 'drawer';
  return html`<div class=${`overlay ${isDrawer ? 'drawer-host' : ''}`} onPointerDown=${(e) => { if (e.target === e.currentTarget && o.dismissable) o.close(undefined); }}>
    <div ref=${ref} tabindex="-1" role="dialog" aria-modal="true" aria-label=${o.title || 'نافذة'} class=${`sheet ${isDrawer ? 'drawer' : o.size}`} style=${{ outline: 'none' }}>
      ${!isDrawer && html`<div class="sheet-grip"></div>`}
      ${o.title !== false && o.title !== '' && html`<div class="sheet-head"><div class="t">${o.title}</div>
        ${o.dismissable && html`<${Button} variant="quiet" size="sm" iconOnly icon="x" aria-label="إغلاق" onClick=${() => o.close(undefined)} />`}</div>`}
      <${o.Comp} ...${o.props} close=${o.close} />
    </div>
  </div>`;
}
export function OverlayHost() {
  const list = useStore(overlays, (s) => s.list);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { const t = overlays.get().list.at(-1); if (t && t.dismissable) { e.stopPropagation(); t.close(undefined); } } };
    const onRoute = () => closeAllOverlays();
    document.addEventListener('keydown', onKey);
    window.addEventListener('hashchange', onRoute);
    return () => { document.removeEventListener('keydown', onKey); window.removeEventListener('hashchange', onRoute); };
  }, []);
  return html`${list.map((o, i) => html`<${OverlayView} key=${o.id} o=${o} top=${i === list.length - 1} />`)}`;
}

function ConfirmView({ message, confirmText, cancelText, danger, close }) {
  return html`<div class="sheet-body"><p class="dialog-msg">${message}</p></div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close(false)}>${cancelText}<//><${Button} variant=${danger ? 'bad' : 'primary'} autofocus onClick=${() => close(true)}>${confirmText}<//></div>`;
}
// await confirmDialog({ title:'حذف الطالب؟', message:'…', confirmText:'حذف', danger:true }) → true/false
export async function confirmDialog({ title = 'تأكيد', message = '', confirmText = 'تأكيد', cancelText = 'إلغاء', danger = false } = {}) {
  return (await openSheet(ConfirmView, { title, size: 'sm', props: { message, confirmText, cancelText, danger } })) === true;
}
export function alertDialog({ title = 'تنبيه', message = '', okText = 'حسنًا' } = {}) {
  return openSheet(({ close }) => html`<div class="sheet-body"><p class="dialog-msg">${message}</p></div><div class="sheet-foot"><${Button} variant="primary" autofocus onClick=${() => close(true)}>${okText}<//></div>`, { title, size: 'sm' });
}
function PromptView({ label, value, placeholder, type, digits, confirmText, cancelText = 'إلغاء', validate, multiline, close }) {
  const [v, setV] = useState(value || '');
  const [err, setErr] = useState('');
  const submit = () => { const e = validate ? validate(v) : ''; if (e) return setErr(e); close(v); };
  return html`<div class="sheet-body"><${Field} label=${label} error=${err}>
      ${multiline ? html`<${Textarea} value=${v} onValue=${setV} placeholder=${placeholder} autofocus />`
        : html`<${Input} value=${v} onValue=${(x) => { setV(x); setErr(''); }} placeholder=${placeholder} type=${type} digits=${digits} autofocus onKeyDown=${(e) => e.key === 'Enter' && submit()} />`}
    <//></div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close(null)}>${cancelText}<//><${Button} variant="primary" onClick=${submit}>${confirmText}<//></div>`;
}
// await promptDialog({ title:'كود الاستبدال', label:'الكود الجديد', digits:true, validate:(v)=>v?'':'مطلوب' }) → نص أو null
export async function promptDialog({ title = '', label = '', value = '', placeholder = '', type = 'text', digits = false, confirmText = 'حفظ', cancelText = 'إلغاء', validate, multiline = false } = {}) {
  const r = await openSheet(PromptView, { title, size: 'sm', props: { label, value, placeholder, type, digits, confirmText, cancelText, validate, multiline } });
  return r === undefined ? null : r;
}

// ======================================================================= إشعارات
const toasts = createStore({ list: [] });
let tseq = 0;
export function toast(message, { kind = '', ms = 3800, action } = {}) {
  const id = ++tseq;
  toasts.set((s) => ({ list: [...s.list.slice(-2), { id, message, kind, action }] }));
  setTimeout(() => toasts.set((s) => ({ list: s.list.filter((t) => t.id !== id) })), ms);
  return id;
}
toast.ok = (m, o) => toast(m, { ...o, kind: 'ok' });
toast.warn = (m, o) => toast(m, { ...o, kind: 'warn', ms: 5000 });
toast.error = (m, o) => toast(m, { ...o, kind: 'bad', ms: 5500 });
export const showError = (e) => toast.error(e?.message || 'حدث خطأ غير متوقع.');
export function Toasts() {
  const list = useStore(toasts, (s) => s.list);
  return html`<div class="toasts" aria-live="polite">${list.map((t) => html`<div class=${`toast ${t.kind}`} key=${t.id}>
    <span>${t.message}</span>${t.action && html`<button type="button" onClick=${t.action.onClick}>${t.action.label}</button>`}</div>`)}</div>`;
}

// ======================================================================= خُطّافات
// تحميل بيانات: const { data, error, loading, reload, refresh, setData } = useAsync(() => rpc('get_today', {...}), [date])
//  reload: يعيد التحميل مع مؤشر تحميل   refresh: تحديث صامت (للتحديث اللحظي)
export function useAsync(fn, deps = []) {
  const [st, setSt] = useState({ data: undefined, error: null, loading: true });
  const seq = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const run = useCallback(async (silent) => {
    const id = ++seq.current;
    if (!silent) setSt((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fnRef.current();
      if (id === seq.current) setSt({ data, error: null, loading: false });
      return data;
    } catch (e) {
      if (id === seq.current) setSt((s) => ({ data: silent ? s.data : undefined, error: silent ? s.error : e, loading: false }));
      return undefined;
    }
  }, []);
  useEffect(() => { run(false); }, deps); // eslint-disable-line
  return {
    ...st,
    reload: () => run(false),
    refresh: () => run(true),
    setData: (d) => setSt((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })),
  };
}
export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
// تحديث لحظي: Realtime كإشارة + استطلاع دوري + عند العودة للتبويب أو الاتصال
export function useLiveRefresh(refresh, { tables = ['attendance', 'payments', 'sessions', 'scores'], pollMs = 25000, enabled = true } = {}) {
  const fn = useRef(refresh);
  fn.current = refresh;
  useEffect(() => {
    if (!enabled) return undefined;
    let timer = null;
    const kick = () => { clearTimeout(timer); timer = setTimeout(() => fn.current(), 400); };
    const off = subscribeChanges(tables, kick);
    const poll = setInterval(() => { if (!document.hidden) fn.current(); }, pollMs);
    const vis = () => { if (!document.hidden) kick(); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('online', kick);
    return () => { off(); clearInterval(poll); clearTimeout(timer); document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', kick); };
  }, [enabled, tables.join(',')]); // eslint-disable-line
}
export function useInterval(fn, ms) {
  const f = useRef(fn); f.current = fn;
  useEffect(() => { if (!ms) return undefined; const t = setInterval(() => f.current(), ms); return () => clearInterval(t); }, [ms]);
}
// اختصارات لوحة المفاتيح: useHotkeys({ '1': fn, 'Escape': fn }, enabled) — تتجاهل الكتابة داخل الحقول إلا إن كان allowInInput
export function useHotkeys(map, enabled = true, allowInInput = false) {
  const m = useRef(map); m.current = map;
  useEffect(() => {
    if (!enabled) return undefined;
    const on = (e) => {
      const t = e.target;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (typing && !allowInInput) return;
      const k = toLatin(e.key);
      const fn = m.current[k];
      if (fn && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); fn(e); }
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, [enabled, allowInInput]);
}
