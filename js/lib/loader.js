// تحميل سكربتات كلاسيكية عند الحاجة فقط (jsQR, jsPDF, qrcode)
const cache = new Map();
export function loadScript(src) {
  if (cache.has(src)) return cache.get(src);
  const p = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { cache.delete(src); reject(new Error('تعذر تحميل ' + src)); };
    document.head.appendChild(s);
  });
  cache.set(src, p);
  return p;
}
const base = new URL('../../', import.meta.url).href; // جذر المشروع
export const vendor = (f) => base + 'vendor/' + f;
export const loadJsQR = () => loadScript(vendor('jsqr.js')).then(() => window.jsQR);
export const loadQRCode = () => loadScript(vendor('qrcode.js')).then(() => window.qrcode);
export const loadJsPDF = () => loadScript(vendor('jspdf.min.js')).then(() => window.jspdf.jsPDF);
