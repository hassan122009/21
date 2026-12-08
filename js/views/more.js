// المزيد: بطاقة الحساب، بلاطات المتابعة والطباعة والإدارة، المظهر والأصوات، تثبيت التطبيق، تسجيل الخروج.
import { html } from '../lib/kit.js';
import { app, useApp, isOwner, setTheme } from '../lib/store.js';
import { authApi } from '../lib/api.js';
import { href } from '../lib/router.js';
import { Tiles, Tile, SectionTitle, Help, Icon, Avatar, Badge, Segmented, confirmDialog, alertDialog } from '../lib/ui.js';
import { SoundPrefs } from '../lib/prefs-ui.js';
import { ROLE } from '../lib/labels.js';

export const APP_VERSION = '1.1.0';

const Section = ({ title, help, children }) => html`<section class="stack-sm"><${SectionTitle} help=${help}>${title}<//>${children}</section>`;

const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;

export default function More() {
  const me = useApp((s) => s.me);
  const theme = useApp((s) => s.theme) || 'auto';
  const installEvent = useApp((s) => s.installEvent);
  const owner = isOwner();
  const org = me?.org || {};

  const install = async () => {
    if (installEvent) {
      try { installEvent.prompt(); await installEvent.userChoice; } catch { /* تجاهل */ }
      app.set({ installEvent: null });
    } else if (isIOS()) {
      alertDialog({ title: 'تثبيت التطبيق على الآيفون', message: 'افتح المنصة في متصفح Safari، اضغط زر المشاركة، ثم اختر «إضافة إلى الشاشة الرئيسية».' });
    }
  };
  const signOut = async () => {
    if (await confirmDialog({ title: 'تسجيل الخروج', message: 'هل تريد تسجيل الخروج من هذا الجهاز؟', confirmText: 'تسجيل الخروج', danger: true })) authApi.signOut();
  };
  const canInstall = !isStandalone() && (!!installEvent || isIOS());
  let i = 0;

  return html`<div class="page wide stack-lg">
    <div class="mr-me">
      ${org.logo_url ? html`<img class="mr-logo" src=${org.logo_url} alt="" />` : html`<${Avatar} name=${me?.staff?.name || org.name} size="lg" />`}
      <div class="mr-me-main">
        <div class="h3 ellipsis">${me?.staff?.name || '—'}</div>
        <div class="small muted ellipsis">${[org.name, org.subject].filter(Boolean).join(' — ')}</div>
        <div class="mr-me-meta"><${Badge} kind=${owner ? 'brand' : ''}>${ROLE[me?.staff?.role] || '—'}<//><span class="tiny faint ltr ellipsis">${me?.email || ''}</span></div>
      </div>
    </div>

    <${Section} title="المتابعة" help="أدوات تساعدك تعرف وضع الطلاب والحسابات بنظرة سريعة.">
      <${Tiles}>
        <${Tile} index=${i++} href=${href('/more/analytics')} icon="chart" tone="indigo" title="التحليلات" sub="الحضور والدرجات والواجب والمالية" />
        <${Tile} index=${i++} href=${href('/more/alerts')} icon="bell" tone="amber" title="التنبيهات" sub="غياب متكرر، متأخرات، واجب ناقص، درجات منخفضة" />
        <${Tile} index=${i++} href=${href('/more/messages')} icon="chat" tone="green" title="الرسائل المرسلة" sub="ما أُرسل لأولياء الأمور عبر واتساب" />
      <//>
    <//>

    <${Section} title="الطباعة والبيانات">
      <${Tiles}>
        <${Tile} index=${i++} href=${href('/more/print')} icon="print" tone="sky" title="أوراق للطباعة" sub="كشف حضور، كشف درجات، كشف تحصيل" />
        ${owner && html`<${Tile} index=${i++} href=${href('/more/cards')} icon="card" tone="violet" title="كروت الطلاب" sub="حجز الأكواد وطباعة الكروت وورقة بيانات الطالب" />`}
        ${owner && html`<${Tile} index=${i++} href=${href('/more/data')} icon="database" tone="teal" title="تصدير واستيراد" sub="Excel وPDF، المحذوفات، وسجل العمليات" />`}
      <//>
    <//>

    ${owner && html`<${Section} title="الإدارة">
      <${Tiles}>
        <${Tile} index=${i++} href=${href('/more/settings')} icon="settings" tone="slate" title="الإعدادات" sub="بيانات المعلم، السناتر والمجموعات، المساعدون، القوالب" />
      <//>
    <//>`}

    <${Section} title="المظهر والأصوات">
      <div class="card">
        <div class="pref-theme"><b>المظهر<${Help} text="تلقائي: يتبع إعداد جهازك (فاتح نهارًا وداكن ليلًا حسب جهازك). أو اختر فاتحًا أو داكنًا دائمًا." /></b>
          <${Segmented} value=${theme} onValue=${setTheme} options=${[{ value: 'auto', label: 'تلقائي' }, { value: 'light', label: 'فاتح' }, { value: 'dark', label: 'داكن' }]} /></div>
        <${SoundPrefs} />
      </div>
    <//>

    <${Section} title="التطبيق">
      <${Tiles}>
        ${canInstall && html`<${Tile} index=${i++} onClick=${install} icon="download" tone="sky" title="تثبيت التطبيق" sub="يفتح كتطبيق مستقل ويعمل أسرع" />`}
        <${Tile} index=${i++} onClick=${signOut} icon="logout" tone="rose" title="تسجيل الخروج" sub="الخروج من هذا الجهاز" />
      <//>
    <//>
    <div class="tiny faint mr-ver">منصة المعلم — الإصدار <span class="num">${APP_VERSION}</span></div>
  </div>`;
}
