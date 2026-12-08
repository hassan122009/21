// تسجيل طالب: نموذج سريع بنفس ترتيب ورقة بيانات الطالب، وكود الكارت بالمسح أو الكتابة.
// بعد الحفظ يعود النموذج فارغًا (السنتر والمجموعة محفوظان) والمؤشر على اسم الطالب التالي.
import { html, useState, useEffect, useRef } from '../lib/kit.js';
import { PageHead, Button, Field, Input, Select, Segmented, Callout, Item, Icon, Empty, toast, focusSoft } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp, isOwner } from '../lib/store.js';
import { navigate, href } from '../lib/router.js';
import { openSendQueue } from '../lib/messages.js';
import { toLatin, phoneFmt } from '../lib/fmt.js';
import { useCardCheck, CardInput, PhotoField, PriceException, exceptionPayload, validateException, cleanPhone, phoneValid } from './stu-forms.js';

const rd = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const wr = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* تجاهل */ } };
const EMPTY = { name: '', student_phone: '', father_phone: '', mother_phone: '', code: '' };
const EX0 = { mode: 'normal', special: '', discount: '' };

export default function Register({ query }) {
  const config = useApp((s) => s.config) || {};
  const gCenter = useApp((s) => s.centerId);
  const online = useApp((s) => s.online);
  const owner = isOwner();
  const centers = (config.centers || []).filter((c) => c.active !== false);
  const groups = (config.groups || []).filter((g) => !g.archived_at && g.active !== false);

  const [sel, setSel] = useState(() => {
    const qg = groups.find((g) => g.id === (query && query.group));
    let c = qg ? qg.center_id : rd('tp-reg-center');
    if (!centers.some((x) => x.id === c)) c = centers.some((x) => x.id === gCenter) ? gCenter : centers.length === 1 ? centers[0].id : '';
    const list = groups.filter((g) => g.center_id === c);
    let g = qg ? qg.id : rd('tp-reg-group');
    if (!list.some((x) => x.id === g)) g = list.length === 1 ? list[0].id : '';
    return { c, g };
  });
  const [edit, setEdit] = useState(!(sel.c && sel.g));
  const [f, setF] = useState({ ...EMPTY, code: query && query.code ? String(query.code) : '' });
  const [primary, setPrimary] = useState('father');
  const touched = useRef(false);
  const [photo, setPhoto] = useState('');
  const [photoKey, setPhotoKey] = useState(0);
  const [ex, setEx] = useState(EX0);
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState([]);
  const [dup, setDup] = useState([]);
  const refs = { name: useRef(null), sp: useRef(null), fp: useRef(null), mp: useRef(null), code: useRef(null) };
  const check = useCardCheck(f.code);

  useEffect(() => { const el = refs.name.current; if (!edit && el) focusSoft(el, el.closest('.page') || undefined); }, [edit]);
  // ولي الأمر الافتراضي: الأم فقط عند عدم وجود رقم الأب (ما لم يختر المستخدم بنفسه)
  useEffect(() => {
    if (touched.current) return;
    if (!f.father_phone && f.mother_phone) setPrimary('mother'); else if (f.father_phone) setPrimary('father');
  }, [f.father_phone, f.mother_phone]);

  const centerGroups = groups.filter((g) => g.center_id === sel.c);
  const center = centers.find((c) => c.id === sel.c);
  const group = groups.find((g) => g.id === sel.g);
  const pickCenter = (c) => {
    const list = groups.filter((g) => g.center_id === c);
    const g = list.length === 1 ? list[0].id : '';
    setSel({ c, g }); wr('tp-reg-center', c); wr('tp-reg-group', g);
  };
  const pickGroup = (g) => { setSel((s) => ({ ...s, g })); wr('tp-reg-group', g); };

  const up = (k) => (v) => {
    setF((s) => ({ ...s, [k]: v }));
    setErrs((e) => ({ ...e, [k === 'code' ? 'code' : k === 'name' ? 'name' : 'phones']: '', general: '' }));
  };
  const checkDup = async () => {
    const p = cleanPhone(f.student_phone);
    if (!phoneValid(p)) { setDup([]); return; }
    try { const r = await rpc('search_students', { p_q: p, p_limit: 5 }); setDup(r.filter((x) => x.matched === 'phone')); } catch { setDup([]); }
  };
  const order = ['name', 'sp', 'fp', 'mp', 'code'];
  const onKey = (key) => (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const i = order.indexOf(key);
    if (i < order.length - 1) { const n = refs[order[i + 1]].current; if (n) n.focus(); } else submit();
  };
  const reset = () => {
    setF({ ...EMPTY }); setPhoto(''); setPhotoKey((k) => k + 1); setEx(EX0); setErrs({}); setDup([]); setPrimary('father'); touched.current = false;
    setTimeout(() => { if (refs.name.current) refs.name.current.focus(); }, 0);
  };

  const submit = async () => {
    if (busy) return;
    if (!sel.c || !sel.g) { setEdit(true); toast.warn('اختر السنتر والمجموعة أولًا.'); return; }
    const name = f.name.trim();
    const sp = cleanPhone(f.student_phone), fp = cleanPhone(f.father_phone), mp = cleanPhone(f.mother_phone);
    const code = toLatin(f.code).trim();
    const e = {};
    if (name.length < 2) e.name = 'اكتب اسم الطالب.';
    if (!sp && !fp && !mp) e.phones = 'اكتب رقم هاتف واحدًا على الأقل (الطالب أو الأب أو الأم).';
    else if ([sp, fp, mp].some((v) => v && !phoneValid(v))) e.phones = 'رقم الهاتف غير صحيح. تأكد من الأرقام.';
    if (code.length < 3) e.code = 'امسح الكارت أو اكتب الكود المطبوع عليه.';
    if (owner) Object.assign(e, validateException(ex));
    if (Object.keys(e).length) {
      setErrs(e);
      const first = e.name ? refs.name : e.phones ? (sp ? refs.sp : fp ? refs.fp : refs.mp) : refs.code;
      if (first.current) first.current.focus();
      return;
    }
    setBusy(true);
    try {
      if (!check.ready) { // فحص فوري: ماسح USB يضغط Enter قبل انتهاء تأخير الفحص
        const r = await rpc('check_card', { p_code: code });
        if (r.state !== 'new') { setErrs({ code: r.message }); if (refs.code.current) refs.code.current.focus(); return; }
      }
      const args = { p_center_id: sel.c, p_group_id: sel.g, p_name: name, p_code: code, p_primary: primary };
      if (sp) args.p_student_phone = sp;
      if (fp) args.p_father_phone = fp;
      if (mp) args.p_mother_phone = mp;
      if (photo) args.p_photo_path = photo;
      if (owner && ex.mode !== 'normal') {
        const x = exceptionPayload(ex);
        if (x.is_free) args.p_is_free = true;
        if (x.special_price != null) args.p_special_price = x.special_price;
        if (x.discount_pct) args.p_discount_pct = x.discount_pct;
      }
      const r = await rpc('register_student', args);
      toast.ok(`تم تسجيل ${r.name} — كود ${r.code}`);
      setRecent((l) => [{ id: r.student_id, name: r.name, code: r.code, warnings: r.warnings || [] }, ...l].slice(0, 5));
      reset();
    } catch (err) {
      const c = err && err.code, m = err && err.message;
      if (c === 'invalid_name') setErrs({ name: m });
      else if (c === 'invalid_phone' || c === 'phone_required') setErrs({ phones: m });
      else if (c === 'code_used' || c === 'code_unknown' || c === 'code_required') setErrs({ code: m });
      else setErrs({ general: m || 'تعذّر التسجيل. حاول مرة أخرى.' });
    } finally { setBusy(false); }
  };

  const cardBad = check.res && !check.pending && check.res.state !== 'new';
  const canSave = !busy && online && f.name.trim().length >= 2 && f.code.trim().length >= 3 && !cardBad;

  if (centers.length === 0 || groups.length === 0) {
    return html`<div class="page"><${PageHead} title="تسجيل طالب" back backTo="/students" />
      <${Empty} icon="home" title=${centers.length === 0 ? 'لا يوجد سنتر بعد' : 'لا توجد مجموعات بعد'}
        hint=${owner ? 'أضف سنترًا ومجموعة واحدة على الأقل لتسجّل فيهما الطلاب.' : 'اطلب من المعلم إضافة السنتر والمجموعة، أو إعطاءك صلاحية سنتر.'}
        action=${owner && html`<${Button} variant="primary" onClick=${() => navigate('/setup')}>إكمال الإعداد<//>`} /></div>`;
  }

  return html`<div class="page">
    <${PageHead} title="تسجيل طالب" back backTo="/students" />
    ${!online && html`<div style="margin-bottom:12px"><${Callout} kind="warn">التسجيل يحتاج اتصالًا بالإنترنت. سيتفعّل الحفظ عند عودة الاتصال.<//></div>`}
    <div class="reg-grid">
      <div class="stack">
        <div class="reg-strip">
          ${edit ? html`<div class="stack grow">
              ${centers.length > 1 && html`<${Field} label="السنتر"><${Select} value=${sel.c} onValue=${pickCenter} placeholder="اختر السنتر" options=${centers.map((c) => ({ value: c.id, label: c.name }))} /><//>`}
              <${Field} label="المجموعة"><${Select} value=${sel.g} onValue=${pickGroup} placeholder="اختر المجموعة" options=${centerGroups.map((g) => ({ value: g.id, label: g.name }))} /><//>
              <div><${Button} variant="primary" size="sm" disabled=${!(sel.c && sel.g)} onClick=${() => setEdit(false)}>تم<//></div>
            </div>`
            : html`<div class="grow"><div class="tiny muted">الإدخال الحالي</div><div class="strong">${center && center.name}${group ? ` — ${group.name}` : ''}</div></div>
              <${Button} variant="ghost" size="sm" onClick=${() => setEdit(true)}>تغيير<//>`}
        </div>

        <form class="card pad stack" onSubmit=${(e) => { e.preventDefault(); submit(); }} novalidate>
          ${errs.general && html`<${Callout} kind="bad">${errs.general}<//>`}
          <${Field} label="اسم الطالب" required error=${errs.name}><${Input} inputRef=${refs.name} value=${f.name} onValue=${up('name')} onKeyDown=${onKey('name')} placeholder="الاسم الثلاثي" /><//>
          <${Field} label="رقم الطالب"><${Input} digits ltr inputMode="tel" inputRef=${refs.sp} value=${f.student_phone} onValue=${up('student_phone')} onBlur=${checkDup} onKeyDown=${onKey('sp')} placeholder="اختياري" /><//>
          ${dup.length > 0 && html`<${Callout} kind="warn">هذا الرقم مسجَّل بالفعل للطالب ${dup[0].name} (كود <span class="num ltr">${dup[0].code}</span>). <a href=${href(`/students/${dup[0].id}`)}>عرض الملف</a><//>`}
          <${Field} label="رقم الأب"><${Input} digits ltr inputMode="tel" inputRef=${refs.fp} value=${f.father_phone} onValue=${up('father_phone')} onKeyDown=${onKey('fp')} placeholder="01xxxxxxxxx" /><//>
          <${Field} label="رقم الأم" error=${errs.phones}><${Input} digits ltr inputMode="tel" inputRef=${refs.mp} value=${f.mother_phone} onValue=${up('mother_phone')} onKeyDown=${onKey('mp')} placeholder="01xxxxxxxxx" /><//>
          <${Field} label="ولي الأمر الذي تصله الرسائل" group>
            <${Segmented} value=${primary} onValue=${(v) => { touched.current = true; setPrimary(v); }} options=${[{ value: 'father', label: 'الأب' }, { value: 'mother', label: 'الأم' }]} />
          <//>
          <${CardInput} code=${f.code} onCode=${up('code')} inputRef=${refs.code} onEnter=${submit} error=${errs.code} check=${check} />
          <${PhotoField} key=${photoKey} name=${f.name} path=${photo} onPath=${setPhoto} />
          ${owner && html`<details class="reg-ex"><summary>استثناء في السعر (مجاني أو سعر خاص أو خصم)</summary><div style="padding-top:12px"><${PriceException} value=${ex} onChange=${setEx} errs=${errs} /></div></details>`}
          <${Button} variant="primary" size="lg" block type="submit" busy=${busy} disabled=${!canSave}>حفظ<//>
        </form>
      </div>

      <div class="stack">
        <div class="section-title" style="padding-top:0">آخر المسجَّلين في هذه الزيارة</div>
        ${recent.length === 0
          ? html`<div class="small muted">سيظهر هنا من سجّلتهم الآن، ومعهم زر رسالة الترحيب.</div>`
          : html`<div class="card"><div class="list">
              ${recent.map((r) => html`<${Item} key=${r.id} lead=${html`<span class="set-ico"><${Icon} name="check" size=${20} /></span>`} title=${r.name} href=${href(`/students/${r.id}`)}
                sub=${html`<span class="num ltr">${r.code}</span>`}
                end=${html`<${Button} variant="ghost" size="sm" icon="chat" onClick=${async (e) => { e.preventDefault(); e.stopPropagation(); await openSendQueue({ kind: 'welcome', studentIds: [r.id] }); setTimeout(() => { if (refs.name.current) refs.name.current.focus(); }, 60); }}>رسالة الترحيب<//>`}>
                ${r.warnings.map((w, i) => html`<div class="small t-warn" key=${i}>${w.type === 'dup_name' ? 'يوجد طالب بنفس الاسم' : 'رقم الطالب مسجَّل لطالب آخر'}: ${w.name}</div>`)}<//>`)}
            </div></div>`}
      </div>
    </div>
  </div>`;
}
