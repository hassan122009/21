// الاتصال بـ Supabase: الدخول، استدعاء دوال RPC، الصور، التحديث اللحظي.
// المنصة تستخدم دوال RPC فقط (لا استعلامات جداول مباشرة): rpc('checkin', { p_session_id, p_code })
import { app } from './store.js';
import { uuid } from './fmt.js';

const cfg = window.PLATFORM_CONFIG || {};
export const config = cfg;
export const configured = !!(cfg.supabaseUrl && cfg.anonKey && !/YOUR[_-]|xxxx|example\.com/i.test(cfg.supabaseUrl + cfg.anonKey));
export const sb = configured && window.supabase
  ? window.supabase.createClient(cfg.supabaseUrl, cfg.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'tp-auth' },
      realtime: { params: { eventsPerSecond: 10 } },
    })
  : null;

export class ApiError extends Error {
  constructor(message, code = 'error', status = 0, raw = null) {
    super(message);
    this.name = 'ApiError'; this.code = code; this.status = status; this.raw = raw;
  }
}
const NET_RE = /failed to fetch|networkerror|load failed|network request failed|fetch failed|aborted/i;

function toApiError(e, status) {
  if (e instanceof ApiError) return e;
  const msg = String(e?.message || '');
  if (!status && (NET_RE.test(msg) || e?.name === 'TypeError' || navigator.onLine === false)) {
    return new ApiError('لا يوجد اتصال بالإنترنت.', 'network', 0, e);
  }
  if (e?.code === 'P0001') return new ApiError(msg, e.details || 'error', status || 400, e);
  if (status === 401 || e?.code === 'PGRST301' || e?.code === 'PGRST303') return new ApiError('انتهت الجلسة. سجّل الدخول من جديد.', 'auth', 401, e);
  if (status === 403 || e?.code === '42501') return new ApiError('غير مسموح لك بهذا الإجراء.', 'forbidden', 403, e);
  if (status === 404 || e?.code === 'PGRST202') return new ApiError('هذه الميزة غير متاحة في قاعدة البيانات الحالية. حدّث ملف schema.sql.', 'missing', 404, e);
  console.error('RPC error', e);
  return new ApiError('حدث خطأ غير متوقع. حاول مرة أخرى.', 'unexpected', status || 500, e);
}

// استدعاء دالة قاعدة بيانات. احذف المفتاح لاستخدام القيمة الافتراضية (لا تمرّر null إلا إن قصدته).
// يرمي ApiError: message عربي جاهز للعرض، code = رمز الخطأ البرمجي (مثل invalid_phone, code_used, network, auth)
export async function rpc(name, args = {}, _retried = false) {
  if (!sb) throw new ApiError('لم يتم إعداد الاتصال بقاعدة البيانات (config.js).', 'config');
  let res;
  try { res = await sb.rpc(name, args); } catch (e) { throw toApiError(e); }
  if (res.error) {
    const status = res.status;
    if (!_retried && (status === 401 || res.error.code === 'PGRST301')) {
      const r = await sb.auth.refreshSession().catch(() => null);
      if (r?.data?.session) return rpc(name, args, true);
      app.set({ phase: 'auth', me: null, config: null });
    }
    throw toApiError(res.error, status);
  }
  return res.data;
}
export const isNetworkError = (e) => e instanceof ApiError && e.code === 'network';

// ---------- الدخول ----------
const AUTH_MSG = {
  invalid_credentials: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
  user_already_exists: 'هذا البريد مسجّل بالفعل. جرّب تسجيل الدخول.',
  email_exists: 'هذا البريد مسجّل بالفعل. جرّب تسجيل الدخول.',
  weak_password: 'كلمة المرور ضعيفة: استخدم 6 أحرف على الأقل.',
  email_not_confirmed: 'أكّد بريدك الإلكتروني من الرسالة المرسلة إليك ثم سجّل الدخول.',
  over_request_rate_limit: 'محاولات كثيرة. انتظر قليلًا ثم أعد المحاولة.',
  over_email_send_rate_limit: 'تم إرسال رسائل كثيرة. انتظر قليلًا ثم أعد المحاولة.',
  validation_failed: 'تحقق من صحة البريد الإلكتروني.',
  signup_disabled: 'التسجيل غير متاح حاليًا.',
};
function authError(e) {
  const code = e?.code || e?.error_code || '';
  if (AUTH_MSG[code]) return new ApiError(AUTH_MSG[code], code, e?.status || 400, e);
  if (NET_RE.test(String(e?.message || '')) || navigator.onLine === false) return new ApiError('لا يوجد اتصال بالإنترنت.', 'network', 0, e);
  if (/invalid login/i.test(e?.message || '')) return new ApiError(AUTH_MSG.invalid_credentials, 'invalid_credentials', 400, e);
  if (/already registered/i.test(e?.message || '')) return new ApiError(AUTH_MSG.user_already_exists, 'user_already_exists', 422, e);
  return new ApiError('تعذّر إتمام العملية. حاول مرة أخرى.', 'auth_error', e?.status || 0, e);
}
export const authApi = {
  async signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw authError(error);
    return data;
  },
  // يعيد { session } أو { needsConfirm: true } إن كان تأكيد البريد مفعّلًا في Supabase
  async signUp(email, password) {
    const { data, error } = await sb.auth.signUp({ email: email.trim(), password });
    if (error) throw authError(error);
    if (!data.session) return { needsConfirm: true };
    return { session: data.session };
  },
  async signOut() { try { await sb.auth.signOut(); } catch { /* تجاهل */ } app.set({ phase: 'auth', me: null, config: null }); },
  async resetPassword(email) {
    const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + location.pathname });
    if (error) throw authError(error);
  },
  async updatePassword(password) {
    const { error } = await sb.auth.updateUser({ password });
    if (error) throw authError(error);
  },
};

// ---------- بيانات الجلسة الحالية ----------
// نخزّن me/config في الجهاز لتعمل المنصة عند فتحها بلا إنترنت (يُستخدم في وضع الحصة دون اتصال)
const CACHE_KEY = 'tp-boot-cache-v1';
const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { return null; } };
const writeCache = (v) => { try { localStorage.setItem(CACHE_KEY, JSON.stringify(v)); } catch { /* تجاهل */ } };
export const clearBootCache = () => { try { localStorage.removeItem(CACHE_KEY); } catch { /* تجاهل */ } };

export async function loadMe() {
  let me;
  try { me = await rpc('me'); } catch (e) {
    const c = readCache();
    if (isNetworkError(e) && c?.me?.staff) { app.set({ me: c.me, config: c.config, online: false, stale: true }); return c.me; }
    throw e;
  }
  app.set({ me, stale: false });
  if (me.staff) await refreshConfig();
  return me;
}
export async function refreshConfig() {
  const config = await rpc('get_config');
  app.set({ config });
  const me = app.get().me;
  if (me?.staff) writeCache({ me, config, at: Date.now() });
  return config;
}

// ---------- الصور (Storage: bucket خاص student-photos، المسار {org_id}/…) ----------
const urlCache = new Map();
export async function photoUrl(path) {
  if (!path || !sb) return null;
  const hit = urlCache.get(path);
  if (hit && hit.exp > Date.now()) return hit.url;
  const { data, error } = await sb.storage.from('student-photos').createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) return null;
  urlCache.set(path, { url: data.signedUrl, exp: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}
// تصغير الصورة إلى jpeg ≤ 640px لتبقى أقل من 1MB
export async function compressImage(file, maxSide = 640, quality = 0.82) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('تعذر ضغط الصورة'))), 'image/jpeg', quality));
}
// يعيد المسار المخزّن (يُمرَّر إلى p_photo_path أو update_student)
export async function uploadPhoto(fileOrBlob, key = 'photo') {
  const org = app.get().me?.org?.id;
  if (!org) throw new ApiError('لا توجد مساحة عمل.', 'not_staff');
  const blob = await compressImage(fileOrBlob);
  const path = `${org}/${key}-${Date.now()}.jpg`;
  const { error } = await sb.storage.from('student-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new ApiError('تعذر رفع الصورة. تحقق من الاتصال وحاول مرة أخرى.', 'upload_failed', 0, error);
  return path;
}

// ---------- التحديث اللحظي ----------
// Realtime يُستخدم كـ"إشارة" فقط: عند أي تغيير نعيد جلب البيانات عبر rpc (فلا يعتمد الأمان عليه).
export function subscribeChanges(tables, onChange) {
  if (!sb) return () => {};
  try {
    const ch = sb.channel('rt-' + uuid().slice(0, 8));
    for (const t of tables) ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => onChange());
    ch.subscribe();
    return () => { try { sb.removeChannel(ch); } catch { /* تجاهل */ } };
  } catch (e) { console.warn('realtime', e); return () => {}; }
}

// ---------- أحداث الاتصال ----------
window.addEventListener('online', () => app.set({ online: true }));
window.addEventListener('offline', () => app.set({ online: false }));
