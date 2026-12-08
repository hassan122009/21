// مخزن حالة صغير مع خُطّاف React-style.
import { useState, useEffect, useRef } from './kit.js';

export function createStore(initial) {
  let state = initial;
  const subs = new Set();
  return {
    get: () => state,
    set(patch) {
      const next = typeof patch === 'function' ? patch(state) : patch;
      state = { ...state, ...next };
      subs.forEach((f) => f(state));
    },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
  };
}

export function useStore(store, selector = (s) => s) {
  const sel = useRef(selector);
  sel.current = selector;
  const [v, setV] = useState(() => selector(store.get()));
  useEffect(() => {
    const check = (s) => setV((prev) => { const n = sel.current(s); return Object.is(prev, n) ? prev : n; });
    check(store.get());
    return store.subscribe(check);
  }, [store]);
  return v;
}

const read = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };

// حالة التطبيق العامة
//  phase: boot | auth | recovery | onboard | ready
//  me:    ناتج rpc('me')  → { user_id, email, today, staff:{id,name,role,can_collect,allowed_centers}, org:{id,name,currency,timezone,settings,...} }
//  config: ناتج rpc('get_config') → { centers, terms, groups, templates, staff, invites, exceptions }
//  centerId: فلتر السنتر الحالي (null = كل السناتر)
export const app = createStore({
  phase: 'boot',
  me: null,
  config: null,
  centerId: read('tp-center', '') || null,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  queueCount: 0,
  theme: read('tp-theme', 'auto'),
});
export const useApp = (selector) => useStore(app, selector);

export const isOwner = () => app.get().me?.staff?.role === 'owner';
export const canCollect = () => !!app.get().me?.staff?.can_collect;
export const currency = () => app.get().me?.org?.currency || 'ج';
export const orgId = () => app.get().me?.org?.id;

export function setCenter(id) {
  try { id ? localStorage.setItem('tp-center', id) : localStorage.removeItem('tp-center'); } catch { /* تجاهل */ }
  app.set({ centerId: id || null });
}
export function setTheme(t) {
  try { localStorage.setItem('tp-theme', t); } catch { /* تجاهل */ }
  if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  app.set({ theme: t });
}

// السناتر المتاحة للمستخدم الحالي (المساعد يرى سناتره فقط؛ get_config يطبّق ذلك أصلًا)
export function useCenters() {
  return useApp((s) => s.config?.centers) || [];
}
