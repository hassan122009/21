import { html, render } from './lib/kit.js';
import { Root } from './shell.js';

render(html`<${Root} />`, document.getElementById('root'));

// عامل الخدمة: يعمل على النطاقات الآمنة؛ نتجنبه في التطوير المحلي إلا بطلب صريح (?sw=1) كي لا تعلق نسخ قديمة
const dev = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && (!dev || location.search.includes('sw=1'))) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('sw', e));
}
