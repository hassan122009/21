// قسم «المساحة» في الإعدادات + مساعدات لقراءة إعدادات المساحة (تستعملها الكروت وورقة بيانات الطالب أيضًا).
import { html, useState, useRef } from '../lib/kit.js';
import { Button, Field, Input, Select, Switch, Icon, toast, showError } from '../lib/ui.js';
import { rpc, loadMe } from '../lib/api.js';
import { app } from '../lib/store.js';
import { toLatin } from '../lib/fmt.js';

export const DEFAULT_CONSENT = 'أوافق على حفظ بيانات الطالب واستلام الرسائل عبر واتساب.';

// إعدادات المساحة بعد تطبيق الافتراضيات (settings.consent_on / consent_line للواجهة فقط، والباقي يقرؤه الخادم)
export function orgSettings(org) {
  const o = org || app.get().me?.org || {};
  const s = o.settings || {};
  const late = Number(s.late_minutes);
  return {
    late_minutes: Number.isFinite(late) && late > 0 ? Math.round(late) : 0,
    portal_show_avg: !(s.portal_show_avg === false || s.portal_show_avg === 'false'),
    consent_on: s.consent_on !== false,
    consent_line: String(s.consent_line || '').trim() || DEFAULT_CONSENT,
  };
}

const ZONES = [['Africa/Cairo', 'القاهرة'], ['Asia/Riyadh', 'الرياض'], ['Asia/Dubai', 'دبي'], ['Asia/Kuwait', 'الكويت'], ['Asia/Qatar', 'الدوحة'],
  ['Asia/Baghdad', 'بغداد'], ['Asia/Amman', 'عمّان'], ['Asia/Beirut', 'بيروت'], ['Africa/Tripoli', 'طرابلس'], ['Africa/Tunis', 'تونس'],
  ['Africa/Algiers', 'الجزائر'], ['Africa/Casablanca', 'الدار البيضاء'], ['Africa/Khartoum', 'الخرطوم']];

const LOGO_MAX_CHARS = 112000; // ≈ 80KB بعد ترميز base64
const num = (v) => { const t = toLatin(String(v ?? '')).trim(); return t === '' ? null : Number(t); };

// يصغّر الشعار إلى ≤256px ويعيده data URL أقل من ~80KB (PNG أولًا ثم JPEG)
async function makeLogo(file) {
  const bmp = await createImageBitmap(file);
  for (const side of [256, 192, 128]) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k));
    const h = Math.max(1, Math.round(bmp.height * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    x.drawImage(bmp, 0, 0, w, h);
    let url = c.toDataURL('image/png');
    if (url.length <= LOGO_MAX_CHARS) return url;
    x.globalCompositeOperation = 'destination-over';
    x.fillStyle = '#ffffff';
    x.fillRect(0, 0, w, h);
    url = c.toDataURL('image/jpeg', 0.82);
    if (url.length <= LOGO_MAX_CHARS) return url;
  }
  throw new Error('الصورة كبيرة جدًا. اختر شعارًا أبسط أو أصغر.');
}

export function OrgSection() {
  const org = app.get().me?.org || {};
  const st = orgSettings(org);
  const [f, setF] = useState({
    name: org.name || '', subject: org.subject || '', currency: org.currency || 'ج', timezone: org.timezone || 'Africa/Cairo',
    card_note: org.card_note || '', late_minutes: String(st.late_minutes), portal_show_avg: st.portal_show_avg,
    consent_on: st.consent_on, consent_line: String(org.settings?.consent_line || ''),
  });
  const [phones, setPhones] = useState(() => (org.contact_phones?.length ? org.contact_phones.map(String) : ['']));
  const [logo, setLogo] = useState(org.logo_url || '');
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const up = (k) => (v) => { setF((s) => ({ ...s, [k]: v })); setErrs((e) => ({ ...e, [k]: '' })); };
  const zones = ZONES.some(([z]) => z === f.timezone) ? ZONES : [[f.timezone, f.timezone], ...ZONES];

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { setLogo(await makeLogo(file)); } catch (err) { toast.error(err?.message || 'تعذّر قراءة الصورة.'); }
  };

  const save = async () => {
    const e = {};
    const late = num(f.late_minutes);
    if (f.name.trim().length < 2) e.name = 'اكتب الاسم الظاهر.';
    if (!f.currency.trim()) e.currency = 'اكتب رمز العملة، مثل ج.';
    if (!(late === null || (Number.isInteger(late) && late >= 0 && late <= 180))) e.late_minutes = 'اكتب عدد دقائق صحيحًا بين 0 و180.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await rpc('update_org', { p: {
        name: f.name.trim(), subject: f.subject.trim() || null, logo_url: logo || null,
        contact_phones: phones.map((x) => toLatin(x).trim()).filter(Boolean),
        card_note: f.card_note.trim() || null, currency: f.currency.trim(), timezone: f.timezone,
        settings: { late_minutes: late ?? 0, portal_show_avg: f.portal_show_avg, consent_on: f.consent_on, consent_line: f.consent_line.trim() },
      } });
      await loadMe();
      toast.ok('تم الحفظ');
    } catch (err) { showError(err); } finally { setBusy(false); }
  };

  return html`<div class="stack-lg">
    <div class="stack">
      <div class="section-title">بيانات المعلم</div>
      <div class="card pad stack">
        <${Field} label="الاسم الظاهر" required error=${errs.name} hint="يظهر على الكروت والإيصالات والرسائل."><${Input} value=${f.name} onValue=${up('name')} placeholder="مثال: أ/ سامي — رياضيات" /><//>
        <${Field} label="المادة"><${Input} value=${f.subject} onValue=${up('subject')} placeholder="مثال: رياضيات" /><//>
        <${Field} label="الشعار" group hint="يظهر على الكروت وورقة البيانات والإيصالات وبوابة ولي الأمر.">
          <div class="set-logo-row">
            <span class="set-logo">${logo ? html`<img src=${logo} alt="الشعار الحالي" />` : html`<${Icon} name="image" size=${26} />`}</span>
            <div class="row wrap">
              <${Button} variant="ghost" size="sm" icon="upload" onClick=${() => fileRef.current && fileRef.current.click()}>${logo ? 'تغيير الشعار' : 'رفع شعار'}<//>
              ${logo && html`<${Button} variant="quiet" size="sm" onClick=${() => setLogo('')}>إزالة<//>`}
            </div>
            <input ref=${fileRef} type="file" accept="image/*" hidden aria-label="اختيار ملف الشعار" onChange=${pick} />
          </div>
        <//>
      </div>
    </div>

    <div class="stack">
      <div class="section-title">ظهر الكارت</div>
      <div class="card pad stack">
        <${Field} label="أرقام التواصل" group hint="تُطبع على ظهر الكارت ليتصل بها من يجده.">
          <div class="stack-sm">
            ${phones.map((p, i) => html`<div class="input-group" key=${i}>
              <${Input} digits ltr value=${p} placeholder="01xxxxxxxxx" aria-label=${`رقم التواصل ${i + 1}`} onValue=${(v) => setPhones(phones.map((x, j) => (j === i ? v : x)))} />
              <${Button} variant="quiet" iconOnly icon="trash" aria-label="حذف الرقم" onClick=${() => setPhones(phones.length > 1 ? phones.filter((_, j) => j !== i) : [''])} />
            </div>`)}
            <div><${Button} variant="ghost" size="sm" icon="plus" onClick=${() => setPhones([...phones, ''])}>إضافة رقم<//></div>
          </div>
        <//>
        <${Field} label="سطر التعليمات" hint="مثال: في حال فقد الكارت بلّغ المعلم."><${Input} value=${f.card_note} onValue=${up('card_note')} /><//>
      </div>
    </div>

    <div class="stack">
      <div class="section-title">العملة والوقت</div>
      <div class="card pad grid-2">
        <${Field} label="رمز العملة" required error=${errs.currency}><${Input} value=${f.currency} onValue=${up('currency')} maxLength="8" /><//>
        <${Field} label="المنطقة الزمنية"><${Select} value=${f.timezone} onValue=${up('timezone')} options=${zones.map(([value, label]) => ({ value, label }))} /><//>
      </div>
    </div>

    <div class="stack">
      <div class="section-title">الحضور وبوابة ولي الأمر</div>
      <div class="card pad stack">
        <${Field} label="التأخير التلقائي (بالدقائق)" error=${errs.late_minutes} hint="بعد كم دقيقة من بداية الحصة يُسجَّل الطالب «متأخرًا» تلقائيًا. اكتب 0 لإيقاف الميزة."><${Input} digits value=${f.late_minutes} onValue=${up('late_minutes')} /><//>
        <${Switch} checked=${f.portal_show_avg} onChange=${up('portal_show_avg')} label="إظهار متوسط المجموعة في بوابة ولي الأمر" />
      </div>
    </div>

    <div class="stack">
      <div class="section-title">ورقة بيانات الطالب</div>
      <div class="card pad stack">
        <${Switch} checked=${f.consent_on} onChange=${up('consent_on')} label="إضافة سطر موافقة ولي الأمر مع التوقيع" />
        ${f.consent_on && html`<${Field} label="نص الموافقة" hint="اتركه فارغًا لاستخدام النص الافتراضي.">
          <textarea class="textarea" rows="2" placeholder=${DEFAULT_CONSENT} value=${f.consent_line} onInput=${(e) => up('consent_line')(e.target.value)}></textarea><//>`}
      </div>
    </div>

    <div class="set-savebar"><${Button} variant="primary" block busy=${busy} onClick=${save}>حفظ<//></div>
  </div>`;
}
