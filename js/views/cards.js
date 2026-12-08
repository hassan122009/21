// الكروت (للمعلم): معاينة شكل الكارت، حجز دفعات الأكواد، ملف PDF بمقاس CR80 أو A4، أكواد كل دفعة، إلغاء غير المستخدم،
// فحص كارت، وورقة بيانات الطالب المطبوعة (ستة حقول + سطر الموافقة). الكارت لا يحمل إلا كودًا: لا اسم ولا بيانات شخصية.
import { html, useState, useEffect, useRef, useMemo } from '../lib/kit.js';
import { PageHead, Button, Badge, Callout, Check, Chips, Empty, ErrorBox, Field, Icon, Input, Item, Segmented, Select, SkeletonList, Spinner, Stat, confirmDialog, openSheet, toast, showError, useAsync } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp, isOwner } from '../lib/store.js';
import { href, navigate } from '../lib/router.js';
import { dateShort, num, toLatin, downloadCSV } from '../lib/fmt.js';
import { renderPreview, buildCardsPdf } from '../lib/cardgen.js';
import { orgSettings } from './set-org.js';

const SIDES = [{ value: 'both', label: 'الوجهان' }, { value: 'front', label: 'الأمام فقط' }, { value: 'back', label: 'الخلف فقط' }];
const LAYOUTS = [{ value: 'card', label: 'كارت بالصفحة (طابعة PVC)' }, { value: 'a4', label: 'A4 — عشرة كروت' }];
const STATUS = { new: { label: 'جاهز', kind: 'ok' }, used: { label: 'مستخدم', kind: 'brand' }, void: { label: 'ملغى', kind: 'bad' } };

// ---------------------------------------------------------------- معاينة الوجهين
function PreviewCanvas({ side, org, code }) {
  const host = useRef(null);
  const key = JSON.stringify([side, org.name, org.subject, (org.logo_url || '').length, org.contact_phones, org.card_note, code]);
  useEffect(() => {
    let dead = false;
    renderPreview(side, org, code).then((cv) => {
      if (dead || !host.current) return;
      cv.className = 'crd-canvas'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', side === 'front' ? 'وجه الكارت' : 'ظهر الكارت');
      host.current.replaceChildren(cv);
    }).catch(() => { if (host.current) host.current.textContent = 'تعذرت المعاينة'; });
    return () => { dead = true; };
  }, [key]); // eslint-disable-line
  return html`<div class="crd-face" ref=${host}><span class="crd-ph"><${Spinner} /></span></div>`;
}

// ---------------------------------------------------------------- حجز دفعة جديدة
function GenerateForm({ onDone }) {
  const [count, setCount] = useState('100');
  const [len, setLen] = useState('5');
  const [mode, setMode] = useState('seq');
  const [start, setStart] = useState('');
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (busy) return;
    const n = Number(toLatin(count));
    const e = {};
    if (!Number.isInteger(n) || n < 1 || n > 2000) e.count = 'اكتب عددًا صحيحًا بين 1 و2000.';
    const st = toLatin(start).trim();
    if (mode === 'seq' && st && !/^\d{1,6}$/.test(st)) e.start = 'اكتب رقم البداية أرقامًا فقط.';
    setErr(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const r = await rpc('generate_cards', { p_count: n, p_len: Number(len), p_random: mode === 'random', ...(mode === 'seq' && st ? { p_start: Number(st) } : {}) });
      toast.ok(`حُجزت ${num(r.count, 0)} كودًا من ${r.first} إلى ${r.last} (دفعة ${r.batch})`);
      setStart('');
      onDone(r);
    } catch (x) { showError(x); } finally { setBusy(false); }
  };
  return html`<div class="card pad"><div class="stack">
    <div class="grid-2">
      <${Field} label="عدد الكروت" required error=${err.count}><${Input} digits inputMode="numeric" value=${count} onValue=${(v) => { setCount(v); setErr((x) => ({ ...x, count: '' })); }} placeholder="100" /><//>
      <${Field} label="طول الكود" group><${Segmented} value=${len} onValue=${setLen} options=${[{ value: '5', label: '5 أرقام' }, { value: '6', label: '6 أرقام' }]} /><//>
    </div>
    <${Field} label="التوزيع" group hint=${mode === 'seq' ? 'تسلسلي: أكواد متتالية يسهل ترتيبها.' : 'عشوائي: أكواد غير متتالية يصعب تخمينها.'}>
      <${Segmented} value=${mode} onValue=${setMode} options=${[{ value: 'seq', label: 'تسلسلي' }, { value: 'random', label: 'عشوائي' }]} />
    <//>
    ${mode === 'seq' && html`<${Field} label="يبدأ من (اختياري)" error=${err.start} hint="اتركه فارغًا ليكمل بعد آخر كود حُجز."><${Input} digits inputMode="numeric" value=${start} onValue=${(v) => { setStart(v); setErr((x) => ({ ...x, start: '' })); }} placeholder="مثال: 10001" /><//>`}
    <${Button} variant="primary" icon="plus" busy=${busy} onClick=${submit}>حجز الأكواد وتجهيز الطباعة<//>
    <div class="tiny faint">الأكواد المحجوزة غير مرتبطة بأي طالب؛ تُطبع على الكروت وتُسلَّم، ثم يربطها المساعد بالطالب عند التسجيل.</div>
  </div></div>`;
}

// ---------------------------------------------------------------- ملف الطباعة
function PrintSheet({ batch, org, codes, close }) {
  const first = batch.first, last = batch.last;
  const [sides, setSides] = useState('both');
  const [layout, setLayout] = useState('card');
  const [from, setFrom] = useState(first);
  const [to, setTo] = useState(last);
  const [skipVoid, setSkipVoid] = useState(true);
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState(0);
  const all = useAsync(() => (codes ? Promise.resolve(codes) : rpc('batch_codes', { p_batch: batch.batch })), [batch.batch]);
  const rows = Array.isArray(all.data) ? all.data : [];
  const lo = toLatin(from).trim(), hi = toLatin(to).trim();
  const sel = useMemo(() => rows.filter((r) => (!skipVoid || r.status !== 'void') && (!lo || r.code >= lo) && (!hi || r.code <= hi)).map((r) => r.code), [rows, lo, hi, skipVoid]);
  const pages = layout === 'a4' ? Math.ceil(sel.length / 10) * (sides === 'both' ? 2 : 1) : sides === 'back' ? 1 : sel.length * (sides === 'both' ? 2 : 1);

  const make = async () => {
    if (busy || !sel.length) return;
    setBusy(true); setProg(0);
    try {
      const { doc, pages: n } = await buildCardsPdf({ org, codes: sel, sides, layout, onProgress: (i) => setProg(i) });
      doc.save(`cards-batch-${batch.batch}-${sel[0]}-${sel[sel.length - 1]}${layout === 'a4' ? '-a4' : ''}.pdf`);
      toast.ok(`تم إنشاء الملف: ${num(sel.length, 0)} كارت في ${num(n, 0)} صفحة`);
    } catch (e) { showError(e); } finally { setBusy(false); }
  };
  if (all.loading) return html`<div class="sheet-body"><${SkeletonList} rows=${3} /></div>`;
  if (all.error) return html`<div class="sheet-body"><${ErrorBox} error=${all.error} onRetry=${all.reload} /></div>`;
  return html`<div class="sheet-body"><div class="stack">
      <div class="small muted">دفعة ${batch.batch} — من <span class="num ltr">${first}</span> إلى <span class="num ltr">${last}</span></div>
      <${Field} label="الأوجه" group><${Segmented} value=${sides} onValue=${setSides} options=${SIDES} /><//>
      <${Field} label="التخطيط" group hint=${layout === 'card' ? 'كل صفحة بمقاس الكارت 85.6×54 مم، والوجه يليه الظهر لتطبع طابعة PVC على الوجهين.' : 'صفحات A4 بعشرة كروت وخطوط قص، تصلح للطباعة على ورق أو ملصقات.'}>
        <${Segmented} value=${layout} onValue=${setLayout} options=${LAYOUTS} />
      <//>
      <div class="grid-2">
        <${Field} label="من كود"><${Input} digits ltr inputMode="numeric" value=${from} onValue=${setFrom} /><//>
        <${Field} label="إلى كود"><${Input} digits ltr inputMode="numeric" value=${to} onValue=${setTo} /><//>
      </div>
      <${Check} checked=${skipVoid} onChange=${setSkipVoid} label="استبعاد الكروت الملغاة" />
      <div class=${`panel crd-est ${sel.length ? '' : 'none'}`} aria-live="polite">
        ${sel.length ? html`سيُنشأ ملف لـ <b class="num">${num(sel.length, 0)}</b> كارتًا في <b class="num">${num(pages, 0)}</b> صفحة.${sel.length > 600 ? ' قد يستغرق ذلك بضع ثوانٍ.' : ''}` : 'لا توجد أكواد في هذا النطاق.'}
      </div>
      ${(!org.contact_phones || !org.contact_phones.length) && sides !== 'front' && html`<${Callout} kind="warn">لا توجد أرقام تواصل في إعدادات المساحة، فسيخلو ظهر الكارت منها. <a href=${href('/more/settings/org')} onClick=${() => close()}>أضفها من الإعدادات</a>.<//>`}
    </div></div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close()}>إغلاق<//>
      <${Button} variant="primary" icon="download" busy=${busy} disabled=${!sel.length} onClick=${make}>${busy ? `جارٍ الإنشاء ${prog ? `(${num(prog, 0)})` : ''}` : 'إنشاء ملف PDF'}<//></div>`;
}
const openPrint = (batch, org, codes) => openSheet(PrintSheet, { title: 'طباعة الكروت', size: 'sm', props: { batch, org, codes } });

// ---------------------------------------------------------------- أكواد الدفعة
function CodesSheet({ batch, close }) {
  const [f, setF] = useState('all');
  const { data, error, loading, reload } = useAsync(() => rpc('batch_codes', { p_batch: batch.batch }), [batch.batch]);
  const rows = Array.isArray(data) ? data : [];
  const shown = f === 'all' ? rows : rows.filter((r) => r.status === f);
  const cnt = (s) => rows.filter((r) => r.status === s).length;
  if (loading) return html`<div class="sheet-body"><${SkeletonList} rows=${3} /></div>`;
  if (error) return html`<div class="sheet-body"><${ErrorBox} error=${error} onRetry=${reload} /></div>`;
  const copy = async () => { try { await navigator.clipboard.writeText(shown.map((r) => r.code).join('\n')); toast.ok(`نُسخ ${num(shown.length, 0)} كودًا`); } catch { toast.warn('تعذر النسخ. استخدم تنزيل CSV.'); } };
  return html`<div class="sheet-body"><div class="stack">
      <${Chips} value=${f} onValue=${setF} options=${[{ value: 'all', label: `الكل ${num(rows.length, 0)}` }, { value: 'new', label: `جاهز ${num(cnt('new'), 0)}` }, { value: 'used', label: `مستخدم ${num(cnt('used'), 0)}` }, { value: 'void', label: `ملغى ${num(cnt('void'), 0)}` }]} />
      <div class="crd-codes" role="list">${shown.map((r) => html`<span key=${r.code} role="listitem" class=${`crd-code ${r.status}`} title=${STATUS[r.status] ? STATUS[r.status].label : r.status}>${r.code}</span>`)}</div>
      ${shown.length === 0 && html`<div class="small muted">لا أكواد بهذه الحالة.</div>`}
    </div></div>
    <div class="sheet-foot"><${Button} variant="ghost" icon="copy" onClick=${copy} disabled=${!shown.length}>نسخ<//>
      <${Button} variant="ghost" icon="download" disabled=${!shown.length} onClick=${() => downloadCSV(`cards-batch-${batch.batch}.csv`, shown, [{ key: 'code', label: 'الكود' }, { key: 'status', label: 'الحالة', get: (r) => (STATUS[r.status] ? STATUS[r.status].label : r.status) }])}>CSV<//>
      <${Button} variant="primary" onClick=${() => close()}>تم<//></div>`;
}

// ---------------------------------------------------------------- فحص كارت
function CheckCard() {
  const [code, setCode] = useState('');
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    const c = toLatin(code).trim();
    if (!c || busy) return;
    setBusy(true);
    try { setRes(await rpc('check_card', { p_code: c })); } catch (e) { showError(e); } finally { setBusy(false); }
  };
  const kind = !res ? '' : res.state === 'new' ? 'ok' : res.state === 'used' ? 'warn' : res.state === 'empty' ? 'info' : 'bad';
  return html`<div class="card pad"><div class="stack">
    <div class="crd-check">
      <${Input} digits ltr inputMode="numeric" aria-label="كود الكارت للفحص" value=${code} onValue=${(v) => { setCode(v); setRes(null); }} placeholder="اكتب الكود أو امسح الكارت" onKeyDown=${(e) => e.key === 'Enter' && run()} />
      <${Button} variant="primary" icon="search" busy=${busy} disabled=${!code.trim()} onClick=${run}>فحص<//>
    </div>
    ${res && html`<${Callout} kind=${kind}>${res.message}${res.student ? html` — <a href=${href(`/students/${res.student.id}`)}>${res.student.name}</a>` : ''}<//>`}
  </div></div>`;
}

// ---------------------------------------------------------------- الشاشة
function CardsHome({ org }) {
  const batches = useAsync(() => rpc('list_card_batches'), []);
  const rows = batches.data || [];
  const tot = rows.reduce((a, b) => ({ n: a.n + Number(b.count), nw: a.nw + Number(b.new), u: a.u + Number(b.used), v: a.v + Number(b.void) }), { n: 0, nw: 0, u: 0, v: 0 });
  const sample = rows.length ? rows[0].first : '12345';

  const onGenerated = async (r) => {
    batches.refresh();
    await openPrint({ batch: r.batch, first: r.first, last: r.last }, org, (r.codes || []).map((c) => ({ code: c, status: 'new' })));
  };
  const voidNew = async (b) => {
    let list;
    try { list = (await rpc('batch_codes', { p_batch: b.batch })).filter((r) => r.status === 'new').map((r) => r.code); } catch (e) { return showError(e); }
    if (!list.length) return toast.warn('لا توجد كروت جاهزة في هذه الدفعة.');
    const ok = await confirmDialog({ title: 'إلغاء الكروت غير المستخدمة', message: `سيُلغى ${num(list.length, 0)} كارتًا غير مرتبط بأي طالب من الدفعة ${b.batch}، ولن يقبلها النظام عند المسح أو التسجيل. الكروت المستخدمة لا تتأثر.`, confirmText: 'إلغاء الكروت', danger: true });
    if (!ok) return;
    try { const n = await rpc('void_cards', { p_codes: list, p_reason: `إلغاء غير المستخدم من الدفعة ${b.batch}` }); toast.ok(`أُلغي ${num(n, 0)} كارتًا`); batches.refresh(); } catch (e) { showError(e); }
  };

  return html`<div class="page wide crd-page">
    <${PageHead} title="الكروت" back backTo="/more" actions=${html`<${Button} variant="ghost" icon="file" onClick=${() => navigate('/more/cards', { query: { view: 'sheet' } })}>ورقة بيانات الطالب<//>`} />
    <div class="stack">
      <section>
        <h2 class="section-title"><span>شكل الكارت</span><a class="small" href=${href('/more/settings/org')}>تعديل الاسم والشعار والأرقام</a></h2>
        <div class="crd-faces">
          <${PreviewCanvas} side="front" org=${org} code=${sample} />
          <${PreviewCanvas} side="back" org=${org} code=${sample} />
        </div>
        <div class="tiny faint crd-note">الـQR يحمل الكود فقط، والكارت بلا اسم الطالب ولا أي بيان شخصي. الكود وحده لا يكفي لدخول البوابة (يلزم الرقم المسجَّل أيضًا).</div>
      </section>

      <section>
        <h2 class="section-title"><span>دفعة جديدة</span></h2>
        <${GenerateForm} onDone=${onGenerated} />
      </section>

      <section>
        <h2 class="section-title"><span>الدفعات</span><span class="tiny faint num">${num(rows.length, 0)}</span></h2>
        ${batches.loading ? html`<${SkeletonList} rows=${3} />`
          : batches.error ? html`<${ErrorBox} error=${batches.error} onRetry=${batches.reload} />`
          : rows.length === 0 ? html`<${Empty} icon="card" title="لم تحجز أي دفعة بعد" hint="احجز أول دفعة أعلاه ثم اطبعها على كروت PVC وسلّمها للمساعدين." />`
          : html`<div class="crd-stats">
              <${Stat} label="كروت محجوزة" value=${num(tot.n, 0)} />
              <${Stat} label="جاهزة للتسليم" value=${num(tot.nw, 0)} kind="ok" />
              <${Stat} label="مستخدمة" value=${num(tot.u, 0)} />
              <${Stat} label="ملغاة" value=${num(tot.v, 0)} kind=${tot.v ? 'bad' : ''} />
            </div>
            <div class="card"><div class="list">${rows.map((b) => html`<div class="crd-batch" key=${b.batch}>
              <div class="crd-b-main">
                <div class="crd-b-t"><b>دفعة ${b.batch}</b><span class="num ltr small muted">${b.first} – ${b.last}</span></div>
                <div class="small muted">${num(b.count, 0)} كارتًا — ${dateShort(String(b.created_at).slice(0, 10))}</div>
                <div class="crd-b-badges">
                  ${Number(b.new) > 0 && html`<${Badge} kind="ok">جاهز ${num(b.new, 0)}<//>`}
                  ${Number(b.used) > 0 && html`<${Badge} kind="brand">مستخدم ${num(b.used, 0)}<//>`}
                  ${Number(b.void) > 0 && html`<${Badge} kind="bad">ملغى ${num(b.void, 0)}<//>`}
                </div>
              </div>
              <div class="crd-b-btns">
                <${Button} variant="primary" size="sm" icon="print" onClick=${() => openPrint(b, org)}>طباعة<//>
                <${Button} variant="ghost" size="sm" onClick=${() => openSheet(CodesSheet, { title: `أكواد دفعة ${b.batch}`, size: 'md', props: { batch: b } })}>الأكواد<//>
                ${Number(b.new) > 0 && html`<${Button} variant="quiet" size="sm" iconOnly icon="trash" aria-label=${`إلغاء الكروت غير المستخدمة في دفعة ${b.batch}`} onClick=${() => voidNew(b)} />`}
              </div>
            </div>`)}</div></div>`}
      </section>

      <section>
        <h2 class="section-title"><span>فحص كارت</span></h2>
        <${CheckCard} />
      </section>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- ورقة بيانات الطالب (للطباعة)
const FIELDS = ['اسم السنتر', 'اسم الطالب', 'رقم الطالب', 'رقم الأب', 'رقم الأم'];
function DataSheetView({ org, centers }) {
  const st = orgSettings(org);
  const [per, setPer] = useState('2');
  const [center, setCenter] = useState('');
  const [consent, setConsent] = useState(st.consent_on);
  const n = Number(per);
  const centerName = (centers.find((c) => c.id === center) || {}).name || '';
  const sheet = (i) => html`<article class="crd-ds" key=${i} aria-label="ورقة بيانات الطالب">
    <header class="crd-ds-head">
      ${org.logo_url && html`<img class="crd-ds-logo" src=${org.logo_url} alt="" />`}
      <div class="crd-ds-org"><b>${org.name || ''}</b>${org.subject && html`<span>${org.subject}</span>`}</div>
      <div class="crd-ds-title">ورقة بيانات الطالب</div>
    </header>
    <ol class="crd-ds-fields">
      ${FIELDS.map((l, k) => html`<li key=${l}><span class="n">${k + 1}</span><span class="l">${l}</span><span class="v">${k === 0 ? centerName : ''}</span></li>`)}
      <li class="code"><span class="n">6</span><span class="l">الكود (المطبوع على الكارت)</span><span class="boxes" aria-hidden="true">${[0, 1, 2, 3, 4, 5].map((b) => html`<i key=${b}></i>`)}</span></li>
    </ol>
    ${consent && html`<p class="crd-ds-consent">${st.consent_line}</p><div class="crd-ds-sign"><span>توقيع ولي الأمر:</span><span class="line"></span></div>`}
  </article>`;
  return html`<div class="page wide crd-sheetpage">
    <div class="no-print"><${PageHead} title="ورقة بيانات الطالب" back backTo="/more/cards" actions=${html`<${Button} variant="primary" icon="print" onClick=${() => window.print()}>طباعة<//>`} /></div>
    <div class="no-print stack crd-opts">
      <${Callout} kind="info">تُسلَّم الورقة مع الكارت ويكتب فيها ولي الأمر البيانات الستة، ثم يدخلها المساعد في شاشة التسجيل بنفس الترتيب.<//>
      <div class="grid-2">
        <${Field} label="عدد الأوراق في الصفحة" group><${Segmented} value=${per} onValue=${setPer} options=${[{ value: '1', label: 'ورقة' }, { value: '2', label: 'ورقتان' }, { value: '4', label: 'أربع' }]} /><//>
        <${Field} label="اسم السنتر في الورقة"><${Select} value=${center} onValue=${setCenter} placeholder="اتركه فارغًا ليكتبه ولي الأمر" options=${centers.map((c) => ({ value: c.id, label: c.name }))} /><//>
      </div>
      <${Check} checked=${consent} onChange=${setConsent} label="طباعة سطر الموافقة وخانة التوقيع" />
    </div>
    <div class=${`crd-paper n${n}`}><div class="crd-grid">${Array.from({ length: n }, (_, i) => sheet(i))}</div></div>
  </div>`;
}

export default function Cards({ query }) {
  const owner = isOwner();
  const org = useApp((s) => (s.me && s.me.org) || {});
  const config = useApp((s) => s.config) || {};
  if (!owner) {
    return html`<div class="page"><${PageHead} title="الكروت" back backTo="/more" />
      <${Empty} icon="lock" title="الكروت للمعلم فقط" hint="يحجز المعلم دفعات الأكواد ويطبعها ويسلّمها. المساعد يمسح الكارت ويسجّل الطالب فقط." /></div>`;
  }
  const centers = (config.centers || []).filter((c) => c.active !== false);
  if (query && query.view === 'sheet') return html`<${DataSheetView} org=${org} centers=${centers} />`;
  return html`<${CardsHome} org=${org} />`;
}
