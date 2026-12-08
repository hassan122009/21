// أصوات بـ WebAudio: نجاح / تنبيه / خطأ / نقرة خفيفة عند الضغط / صافرة قوية للتحذير والخطأ أثناء المسح.
// تُفعَّل بعد أول لمسة من المستخدم (قيد المتصفحات). كل نوع له مفتاح تشغيل مستقل في الإعدادات.
let ctx = null;
let master = null; // ضاغط + مستوى عام حتى لا يتشوّه الصوت العالي
const read = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* تجاهل */ } };

const KEY = 'tp-sound';       // أصوات النتيجة (نجاح/تنبيه/خطأ)
const KEY_CLICK = 'tp-click'; // نقرة عند الضغط على الأزرار
const KEY_SIREN = 'tp-siren'; // صافرة التحذير والخطأ عند المسح
export const isSoundOn = () => read(KEY, 'on') !== 'off';
export function setSoundOn(on) { write(KEY, on ? 'on' : 'off'); }
export const isClickOn = () => read(KEY_CLICK, 'on') !== 'off';
export function setClickOn(on) { write(KEY_CLICK, on ? 'on' : 'off'); }
export const isSirenOn = () => read(KEY_SIREN, 'on') !== 'off';
export function setSirenOn(on) { write(KEY_SIREN, on ? 'on' : 'off'); }

export function unlockAudio() {
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createDynamicsCompressor();
      master.threshold.value = -14; master.ratio.value = 6; master.attack.value = 0.003; master.release.value = 0.2;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  } catch { /* لا صوت */ }
}
function tone(freq, start, dur, type = 'sine', gain = 0.18, endFreq) {
  if (!ctx) return;
  const t0 = ctx.currentTime + start;
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master || ctx.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
const vibrate = (p) => { if (navigator.vibrate) { try { navigator.vibrate(p); } catch { /* تجاهل */ } } };

// kind: ok | warn | bad | tick
export function beep(kind = 'ok') {
  if (!isSoundOn()) return;
  unlockAudio();
  if (!ctx) return;
  if (kind === 'ok') { tone(784, 0, 0.11); tone(1175, 0.11, 0.16); }
  else if (kind === 'warn') { tone(520, 0, 0.16, 'triangle', 0.22); tone(520, 0.2, 0.16, 'triangle', 0.22); }
  else if (kind === 'bad') { tone(190, 0, 0.22, 'sawtooth', 0.16); tone(150, 0.26, 0.34, 'sawtooth', 0.16); }
  else tone(1000, 0, 0.04, 'square', 0.06);
  vibrate(kind === 'ok' ? 30 : kind === 'warn' ? [40, 60, 40] : [120, 60, 120]);
}

// صافرة إنذار قوية (تعلو وتنخفض). level: warn = قصيرة (حوالي ثانية)، bad = طويلة (حوالي ثانيتين ونصف).
// تتحكم فيها خانة «صافرة التحذير والخطأ عند المسح»؛ وإن أُطفئت تعود إلى الصوت العادي.
export function siren(level = 'bad') {
  if (!isSoundOn()) return;
  if (!isSirenOn()) return beep(level === 'warn' ? 'warn' : 'bad');
  unlockAudio();
  if (!ctx) return;
  const sweeps = level === 'warn' ? 2 : 5;
  const len = 0.5; // طول كل دورة صعود/هبوط
  for (let i = 0; i < sweeps; i++) {
    tone(620, i * len, len * 0.5, 'square', 0.5, 1180);
    tone(1180, i * len + len * 0.5, len * 0.5, 'square', 0.5, 620);
  }
  vibrate(level === 'warn' ? [250, 90, 250] : [400, 120, 400, 120, 400, 120, 400]);
}

// نقرة خفيفة (للضغط على الأزرار والبطاقات والتبويبات)
let lastTap = 0;
export function tap() {
  if (!isSoundOn() || !isClickOn()) return;
  const now = performance.now();
  if (now - lastTap < 60) return; // لا نكرّر النقرة على ضغطة واحدة
  lastTap = now;
  unlockAudio();
  if (!ctx) return;
  tone(1320, 0, 0.05, 'triangle', 0.05, 880);
}

document.addEventListener('pointerdown', unlockAudio, { once: true, capture: true });
document.addEventListener('keydown', unlockAudio, { once: true, capture: true });

// نقرة عامة: أي ضغطة على عنصر تفاعلي (زر/رابط/خانة/بطاقة/تبويب) تُصدر نقرة خفيفة، دون تعديل أي شاشة.
// عناصر المسح لها صوتها الخاص (beep/siren) فنستثني ما يحمل data-nosound.
const CLICKABLE = 'button, a[href], [role="button"], [role="tab"], summary, label.switch, label.check, .chip, .tile, select';
document.addEventListener('pointerdown', (e) => {
  if (e.button !== undefined && e.button > 0) return;
  const el = e.target instanceof Element ? e.target.closest(CLICKABLE) : null;
  if (!el || el.disabled || el.closest('[data-nosound]')) return;
  tap();
}, { capture: true, passive: true });
