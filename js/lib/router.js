// موجّه بسيط قائم على الـ hash:  #/students/123?tab=attendance
import { useState, useEffect } from './kit.js';

export function parseHash(hash = location.hash) {
  if (!hash.startsWith('#/')) return { path: '/', query: {} };
  const [p, q = ''] = hash.slice(1).split('?');
  const query = {};
  for (const [k, v] of new URLSearchParams(q)) query[k] = v;
  return { path: p.replace(/\/+$/, '') || '/', query };
}
export function buildHash(path, query) {
  const qs = query ? new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString() : '';
  return '#' + path + (qs ? '?' + qs : '');
}
export const href = (path, query) => buildHash(path, query);

// عمق التنقل داخل التطبيق: لا نخرج من التطبيق عند الضغط على "رجوع"
let depth = 0;
let backing = false;
window.addEventListener('hashchange', () => {
  if (backing) { backing = false; depth = Math.max(0, depth - 1); } else depth++;
});

export function navigate(path, opts = {}) {
  const target = buildHash(path, opts.query);
  if (opts.replace) { history.replaceState(null, '', target); window.dispatchEvent(new Event('tp-route')); }
  else if (location.hash === target) window.dispatchEvent(new Event('tp-route'));
  else location.hash = target;
}
export function back(fallback = '/today') {
  if (depth > 0) { backing = true; history.back(); } else navigate(fallback, { replace: true });
}

// مطابقة مسار مثل /students/:id
export function match(pattern, path) {
  const a = pattern.split('/').filter(Boolean); const b = path.split('/').filter(Boolean);
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

export function useRoute() {
  const [r, setR] = useState(() => parseHash());
  useEffect(() => {
    const on = () => setR(parseHash());
    window.addEventListener('hashchange', on);
    window.addEventListener('tp-route', on);
    return () => { window.removeEventListener('hashchange', on); window.removeEventListener('tp-route', on); };
  }, []);
  return r;
}
