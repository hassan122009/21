// قراءة QR بالكاميرا: BarcodeDetector إن توفّر، وإلا jsQR (يُحمَّل عند الحاجة). تعمل على HTTPS أو localhost فقط.
//   const sc = createScanner(videoEl, (code) => {...});  await sc.start();  sc.stop();  sc.torch(true)
import { loadJsQR } from './loader.js';

export const cameraAvailable = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && (window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1');

export function cameraErrorMessage(e) {
  const n = e?.name || '';
  if (!cameraAvailable()) return 'الكاميرا تعمل فقط عبر اتصال آمن (HTTPS). افتح المنصة من الرابط الآمن أو استخدم قارئ الباركود/الكتابة.';
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'لم يتم السماح باستخدام الكاميرا. فعّلها من إعدادات المتصفح للموقع ثم أعد المحاولة.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'لم يتم العثور على كاميرا في هذا الجهاز.';
  if (n === 'NotReadableError') return 'الكاميرا مستخدمة في تطبيق آخر. أغلقه ثم أعد المحاولة.';
  return 'تعذر تشغيل الكاميرا.';
}

export function createScanner(video, onCode, { cooldownMs = 1800, facing = 'environment', intervalMs = 110 } = {}) {
  let stream = null, timer = null, running = false, detector = null, canvas = null, ctx2d = null, jsQR = null;
  let last = { v: '', t: 0 };

  async function setup() {
    if ('BarcodeDetector' in window) {
      try {
        const fmts = await window.BarcodeDetector.getSupportedFormats();
        if (fmts.includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch { detector = null; }
    }
    if (!detector) jsQR = await loadJsQR();
  }
  async function tick() {
    if (!running) return;
    try {
      if (video.readyState >= 2 && video.videoWidth) {
        let value = null;
        if (detector) {
          const r = await detector.detect(video);
          if (r && r[0]) value = r[0].rawValue;
        } else if (jsQR) {
          const w = Math.min(640, video.videoWidth); const h = Math.round(video.videoHeight * (w / video.videoWidth));
          if (!canvas) { canvas = document.createElement('canvas'); ctx2d = canvas.getContext('2d', { willReadFrequently: true }); }
          canvas.width = w; canvas.height = h;
          ctx2d.drawImage(video, 0, 0, w, h);
          const img = ctx2d.getImageData(0, 0, w, h);
          const q = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
          if (q) value = q.data;
        }
        if (value) {
          const now = Date.now();
          if (value !== last.v || now - last.t > cooldownMs) { last = { v: value, t: now }; onCode(String(value).trim()); }
        }
      }
    } catch { /* إطار فاشل: نتجاهله */ }
    if (running) timer = setTimeout(tick, intervalMs);
  }
  return {
    async start() {
      if (running) return;
      if (!cameraAvailable()) { const e = new Error('insecure'); e.name = 'SecurityError'; throw e; }
      await setup();
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      video.srcObject = stream; video.setAttribute('playsinline', ''); video.muted = true;
      await video.play();
      running = true; tick();
    },
    stop() {
      running = false; clearTimeout(timer);
      if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
      try { video.srcObject = null; } catch { /* تجاهل */ }
    },
    async torch(on) {
      const t = stream && stream.getVideoTracks()[0];
      if (!t || !t.getCapabilities || !t.getCapabilities().torch) return false;
      await t.applyConstraints({ advanced: [{ torch: !!on }] }); return true;
    },
    hasTorch() { const t = stream && stream.getVideoTracks()[0]; return !!(t && t.getCapabilities && t.getCapabilities().torch); },
    resetCooldown() { last = { v: '', t: 0 }; },
  };
}

// يستخرج الكود من محتوى QR: الكروت تحمل الكود فقط، لكن نتسامح مع روابط تنتهي بالكود
export function codeFromQR(raw) {
  const s = String(raw || '').trim();
  if (/^[A-Za-z0-9_-]{3,24}$/.test(s)) return s;
  const m = /([A-Za-z0-9_-]{3,24})\/?$/.exec(s);
  return m ? m[1] : s;
}
