// شاشات الدخول وما قبل الدخول: تسجيل الدخول / إنشاء حساب / نسيت كلمة المرور / إعداد مساحة جديدة أو الانضمام بكود دعوة
import { html, useState } from './lib/kit.js';
import { app } from './lib/store.js';
import { authApi, rpc, loadMe, clearBootCache } from './lib/api.js';
import { Button, Field, Input, Icon, Callout, Segmented, toast } from './lib/ui.js';
import { navigate } from './lib/router.js';

function Brand({ sub }) {
  return html`<div class="brand-mark"><div class="logo"><${Icon} name="qr" size=${28} /></div>
    <div><div class="name">${window.PLATFORM_CONFIG?.appName || 'منصة المعلم'}</div><div class="tag">${sub || 'الحضور والواجب والدرجات والحساب في مكان واحد'}</div></div></div>`;
}

export async function enterApp() {
  const me = await loadMe();
  app.set({ phase: me.staff ? 'ready' : 'onboard' });
  return me;
}

export function AuthScreen() {
  const [mode, setMode] = useState('login'); // login | signup | forgot
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setInfo('');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setErr('اكتب بريدًا إلكترونيًا صحيحًا.');
    if (mode !== 'forgot' && pw.length < 6) return setErr('كلمة المرور 6 أحرف على الأقل.');
    if (mode === 'signup' && pw !== pw2) return setErr('كلمتا المرور غير متطابقتين.');
    setBusy(true);
    try {
      if (mode === 'login') { await authApi.signIn(email, pw); await enterApp(); }
      else if (mode === 'signup') {
        const r = await authApi.signUp(email, pw);
        if (r.needsConfirm) { setInfo('أرسلنا رسالة تأكيد إلى بريدك. افتحها ثم عد وسجّل الدخول.'); setMode('login'); }
        else await enterApp();
      } else { await authApi.resetPassword(email); setInfo('إن كان البريد مسجّلًا فستصلك رسالة لإعادة تعيين كلمة المرور.'); setMode('login'); }
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };
  const title = mode === 'login' ? 'تسجيل الدخول' : mode === 'signup' ? 'إنشاء حساب' : 'استعادة كلمة المرور';
  return html`<div class="auth"><form class="auth-card" onSubmit=${submit} noValidate>
    <${Brand} />
    <h1 class="h2">${title}</h1>
    ${info && html`<${Callout} kind="ok">${info}<//>`}
    ${err && html`<${Callout} kind="bad">${err}<//>`}
    <${Field} label="البريد الإلكتروني"><${Input} type="email" value=${email} onValue=${setEmail} ltr autocomplete="email" autofocus placeholder="name@example.com" /><//>
    ${mode !== 'forgot' && html`<${Field} label="كلمة المرور"><${Input} type="password" value=${pw} onValue=${setPw} ltr autocomplete=${mode === 'login' ? 'current-password' : 'new-password'} /><//>`}
    ${mode === 'signup' && html`<${Field} label="تأكيد كلمة المرور"><${Input} type="password" value=${pw2} onValue=${setPw2} ltr autocomplete="new-password" /><//>`}
    <${Button} variant="primary" size="lg" block busy=${busy} onClick=${submit} type="submit">${mode === 'login' ? 'دخول' : mode === 'signup' ? 'إنشاء الحساب' : 'إرسال رابط الاستعادة'}<//>
    <div class="row between small">
      ${mode === 'login' ? html`<button type="button" class="btn quiet sm" onClick=${() => { setMode('signup'); setErr(''); }}>ليس لدي حساب</button>
        <button type="button" class="btn quiet sm" onClick=${() => { setMode('forgot'); setErr(''); }}>نسيت كلمة المرور</button>`
        : html`<button type="button" class="btn quiet sm" onClick=${() => { setMode('login'); setErr(''); }}>لدي حساب بالفعل</button><span></span>`}
    </div>
    ${mode === 'signup' && html`<div class="tiny faint">المعلم ينشئ حسابه هنا ثم يعدّ مساحته. المساعد ينشئ حسابًا ثم يدخل كود الدعوة الذي أعطاه له المعلم.</div>`}
  </form></div>`;
}

export function RecoveryScreen() {
  const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (pw.length < 6) return setErr('كلمة المرور 6 أحرف على الأقل.');
    setBusy(true); setErr('');
    try { await authApi.updatePassword(pw); toast.ok('تم تغيير كلمة المرور'); await enterApp(); } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };
  return html`<div class="auth"><form class="auth-card" onSubmit=${submit}><${Brand} sub="تعيين كلمة مرور جديدة" />
    ${err && html`<${Callout} kind="bad">${err}<//>`}
    <${Field} label="كلمة المرور الجديدة"><${Input} type="password" value=${pw} onValue=${setPw} ltr autofocus autocomplete="new-password" /><//>
    <${Button} variant="primary" size="lg" block busy=${busy} type="submit" onClick=${submit}>حفظ<//></form></div>`;
}

// حساب جديد بلا مساحة: معلم (ينشئ مساحة) أو مساعد (كود دعوة)
export function OnboardScreen() {
  const [who, setWho] = useState('teacher');
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const email = app.get().me?.email;

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      if (who === 'teacher') {
        if (name.trim().length < 2) throw new Error('اكتب اسمك أو اسم المساحة (مثل: أ/ أحمد — رياضيات).');
        await rpc('create_org', { p_name: name.trim(), p_owner_name: name.trim(), p_subject: subject.trim() || null });
        await enterApp();
        navigate('/setup', { replace: true });
      } else {
        const c = code.trim();
        if (c.length < 6) throw new Error('اكتب كود الدعوة كما وصلك من المعلم.');
        const r = await rpc('redeem_invite', { p_code: c, p_name: name.trim() || null });
        if (!r.ok) throw new Error(r.error || 'كود الدعوة غير صحيح.');
        await enterApp();
        navigate('/today', { replace: true });
      }
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };
  return html`<div class="auth"><form class="auth-card" onSubmit=${submit}>
    <${Brand} sub=${email ? `مرحبًا ${email}` : 'مرحبًا بك'} />
    <h1 class="h2">كيف ستستخدم المنصة؟</h1>
    <${Segmented} value=${who} onValue=${(v) => { setWho(v); setErr(''); }} options=${[{ value: 'teacher', label: 'أنا معلم' }, { value: 'assistant', label: 'أنا مساعد' }]} />
    ${err && html`<${Callout} kind="bad">${err}<//>`}
    ${who === 'teacher' ? html`
      <${Field} label="اسمك كما يظهر لأولياء الأمور" hint="مثال: أ/ أحمد سامي"><${Input} value=${name} onValue=${setName} autofocus /><//>
      <${Field} label="المادة (اختياري)"><${Input} value=${subject} onValue=${setSubject} placeholder="رياضيات" /><//>`
    : html`
      <${Field} label="كود الدعوة" hint="يعطيه لك المعلم من: المزيد ← الإعدادات ← المساعدون"><${Input} value=${code} onValue=${(v) => setCode(v.toUpperCase())} ltr autofocus maxLength="12" placeholder="XXXXXXXX" /><//>
      <${Field} label="اسمك (اختياري)"><${Input} value=${name} onValue=${setName} /><//>`}
    <${Button} variant="primary" size="lg" block busy=${busy} type="submit" onClick=${submit}>${who === 'teacher' ? 'إنشاء مساحتي' : 'انضمام'}<//>
    <button type="button" class="btn quiet sm" onClick=${async () => { clearBootCache(); await authApi.signOut(); }}>تسجيل الخروج</button>
  </form></div>`;
}

export function ConfigMissing() {
  return html`<div class="auth"><div class="auth-card"><${Brand} sub="إعداد مطلوب" />
    <${Callout} kind="warn">لم يتم ربط المنصة بقاعدة البيانات بعد.<//>
    <div class="stack small"><div>1) أنشئ مشروعًا مجانيًا على supabase.com.</div><div>2) افتح <b>SQL Editor</b> والصق محتوى ملف <span class="ltr">schema.sql</span> ثم شغّله.</div>
    <div>3) انسخ <b>Project URL</b> و<b>anon public key</b> من Project Settings ← API إلى ملف <span class="ltr">config.js</span>.</div>
    <div>4) أعد تحميل الصفحة.</div></div></div></div>`;
}
