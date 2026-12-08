// طابور العمل دون إنترنت: العمليات المتكررة الآمنة (مسح حضور، واجب، تحصيل، درجات) تُحفظ على الجهاز وتُرسل بالترتيب عند عودة الاتصال.
// عملية لاحقة يمكن أن تعتمد على نتيجة عملية سابقة في الطابور:
//    const a = await rpcOrQueue('checkin', {...}, 'حضور 10001');            // a.itemId
//    rpcOrQueue('set_homework', { p_attendance_id: ref(a.itemId, 'attendance.id'), p_status: 'complete' }, 'واجب');
import { app } from './store.js';
import { rpc, ApiError, isNetworkError } from './api.js';
import { uuid } from './fmt.js';

const KEY = 'tp-queue-v1', FKEY = 'tp-queue-failed-v1';
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch { return []; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ممتلئ */ } };

let items = read(KEY);
let failed = read(FKEY);
const results = new Map(); // itemId → نتيجة العملية (للمراجع)
const subs = new Set();
let flushing = null;

function commit() {
  write(KEY, items); write(FKEY, failed);
  app.set({ queueCount: items.length });
  subs.forEach((f) => f());
}
app.set({ queueCount: items.length });

export const ref = (itemId, path) => ({ $ref: itemId, path });
function resolveArgs(args) {
  const out = {};
  for (const [k, v] of Object.entries(args || {})) {
    if (v && typeof v === 'object' && '$ref' in v) {
      const res = results.get(v.$ref);
      const val = res === undefined ? undefined : v.path.split('.').reduce((o, p) => (o == null ? undefined : o[p]), res);
      if (val === undefined) throw new ApiError('تعذر ربط العملية بسابقتها (لم تُنفَّذ).', 'dependency');
      out[k] = val;
    } else out[k] = v;
  }
  return out;
}

export const queue = {
  list: () => items.slice(),
  failed: () => failed.slice(),
  count: () => items.length,
  subscribe(f) { subs.add(f); return () => subs.delete(f); },
  enqueue(fn, args, label = '') {
    const it = { id: uuid(), fn, args, label, at: Date.now() };
    items.push(it); commit();
    return it.id;
  },
  dismissFailed(id) { failed = failed.filter((f) => f.id !== id); commit(); },
  clearFailed() { failed = []; commit(); },
  // يُرسل الطابور بالترتيب. يتوقف عند أول خطأ اتصال؛ أخطاء الخادم تنتقل إلى قائمة "فشلت" دون أن تعطّل الباقي.
  flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      let sent = 0;
      while (items.length) {
        const it = items[0];
        try {
          const data = await rpc(it.fn, resolveArgs(it.args));
          results.set(it.id, data); sent++;
          items.shift(); commit();
        } catch (e) {
          if (isNetworkError(e)) break;
          items.shift();
          failed.push({ ...it, error: e.message, code: e.code, failedAt: Date.now() });
          commit();
        }
      }
      return sent;
    })().finally(() => { flushing = null; });
    return flushing;
  },
};

// ينفّذ الآن؛ وعند انقطاع الاتصال يحفظ في الطابور. يعيد { queued, data, itemId }
export async function rpcOrQueue(fn, args, label = '') {
  if (items.length) {
    await queue.flush();
    if (items.length) return { queued: true, data: null, itemId: queue.enqueue(fn, args, label) };
  }
  try {
    return { queued: false, data: await rpc(fn, resolveArgs(args)), itemId: null };
  } catch (e) {
    if (isNetworkError(e)) return { queued: true, data: null, itemId: queue.enqueue(fn, args, label) };
    throw e;
  }
}

window.addEventListener('online', () => queue.flush());
setInterval(() => { if (items.length && navigator.onLine !== false) queue.flush(); }, 15000);
