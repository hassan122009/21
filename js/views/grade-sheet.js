// ورقة الرصد: شاشة كاملة لكتابة درجات المجموعة بلوحة المفاتيح.
//   اكتب الاسم أو الكود في مربع البحث → Enter يضع المؤشر على درجة الطالب → اكتب الدرجة → Enter يحفظ ويعود للبحث.
//   بلا بحث: Enter يحفظ وينتقل للطالب التالي (Shift+Enter السابق، ↑↓ للتنقل، Esc يتراجع، «غ» تسجّل غائبًا).
// كل صف يحتفظ بمسودته بنفسه، فالكتابة لا تُعيد رسم القائمة، وتظل سريعة مع مئات الطلاب.
import { html, useState, useEffect, useRef, useMemo, useCallback, Component } from '../lib/kit.js';
import { Button, Icon, Badge, Callout, Empty, ErrorBox, SkeletonList, SearchBox, Chips, showError, toast, useAsync, useLiveRefresh } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { rpcOrQueue, queue } from '../lib/queue.js';
import { navigate, back } from '../lib/router.js';
import { useApp } from '../lib/store.js';
import { toLatin, num, dateShort } from '../lib/fmt.js';
import { ASSESS_KIND, STUDENT_STATUS } from '../lib/labels.js';
import { beep } from '../lib/sound.js';

// تحليل نص الدرجة: { empty } | { error } | { value }
export function parseScore(raw, total) {
  const s = toLatin(String(raw ?? '')).replace(/[٫,]/g, '.').replace(/\s+/g, '');
  if (s === '') return { empty: true };
  if (/^-/.test(s)) return { error: 'الدرجة لا يمكن أن تكون سالبة' };
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return { error: 'اكتب رقمًا صحيحًا (حتى منزلتين عشريتين)' };
  const value = Number(s);
  if (value > Number(total)) return { error: `الدرجة أكبر من الدرجة الكلية (${num(total)})` };
  return { value };
}
const fmtScore = (x) => (x === null || x === undefined ? '' : String(Number(x)));
// توحيد النص العربي للبحث: بلا تشكيل، وألف/ياء/تاء مربوطة موحّدة
const fold = (s) => toLatin(String(s ?? '')).toLowerCase().replace(/[ً-ٰٟـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
const ABSENT_KEYS = new Set(['غ', 'g', 'x', 'a']);

function ScoreRow({ r, total, api }) {
  const [draft, setDraft] = useState(fmtScore(r.score));
  const [err, setErr] = useState('');
  const focused = useRef(false);
  const known = useRef({ score: r.score ?? null, absent: !!r.absent });
  const sid = r.student_id;

  // ما يصل من الخارج (تحديث لحظي أو رجوع بعد خطأ) يُطبَّق على الحقل ما لم يكن قيد الكتابة
  useEffect(() => {
    known.current = { score: r.score ?? null, absent: !!r.absent };
    if (!focused.current) { setDraft(fmtScore(r.score)); setErr(''); }
  }, [r.score, r.absent]);

  const commit = () => {
    const p = parseScore(draft, total);
    if (p.error) { setErr(p.error); beep('bad'); return false; }
    setErr('');
    const k = known.current;
    if (p.empty) {
      if (k.absent || k.score === null) return true; // لا شيء لمسحه، والغائب يبقى غائبًا
      known.current = { score: null, absent: false };
      api.save(sid, { score: null, absent: false });
      return true;
    }
    if (!k.absent && k.score === p.value) return true; // بلا تغيير: لا نداء للخادم
    known.current = { score: p.value, absent: false };
    api.save(sid, { score: p.value, absent: false });
    return true;
  };
  const markAbsent = (on) => {
    known.current = { score: null, absent: on };
    setDraft(''); setErr('');
    api.save(sid, { score: null, absent: on });
  };

  const onKeyDown = (e) => {
    const k = e.key;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === 'Enter' || k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      const dir = k === 'ArrowUp' || (k === 'Enter' && e.shiftKey) ? -1 : 1;
      if (!commit()) return;
      api.move(sid, dir, k === 'Enter');
    } else if (k === 'Escape') {
      e.preventDefault();
      if (draft !== fmtScore(known.current.score) || err) { setDraft(fmtScore(known.current.score)); setErr(''); } else e.target.blur();
    } else if (k.length === 1 && ABSENT_KEYS.has(k.toLowerCase())) {
      e.preventDefault();
      markAbsent(true);
      api.move(sid, 1, true);
    }
  };
  const onInput = (e) => {
    const v = toLatin(e.target.value);
    // لوحات المفاتيح على الهاتف لا ترسل keydown موثوقًا للحروف: «غ» تُلتقط هنا أيضًا
    if (/[غgxa]/i.test(v)) { e.target.value = ''; markAbsent(true); api.move(sid, 1, true); return; }
    if (v !== e.target.value) e.target.value = v;
    setDraft(v);
    if (err) setErr('');
  };

  const shownErr = err || (r.mark === 'error' ? r.err : '');
  const st = r.student_status && r.student_status !== 'active' ? STUDENT_STATUS[r.student_status] : null;
  const mark = r.mark === 'error' ? html`<span class="grd-mark bad" title="لم يُحفظ"><${Icon} name="alert" size=${20} /></span>`
    : r.mark === 'queued' ? html`<span class="grd-mark warn" title="محفوظ على الجهاز وينتظر الإرسال"><${Icon} name="clock" size=${20} /></span>`
    : r.mark === 'saving' ? html`<span class="grd-mark"><span class="spin sm" role="status" aria-label="جارٍ الحفظ"></span></span>`
    : r.entered ? html`<span class="grd-mark ok" title="مرصود"><${Icon} name="check-circle" size=${20} /></span>`
    : html`<span class="grd-mark"></span>`;

  return html`<div class=${`grd-row ${r.entered ? 'entered' : ''} ${r.absent ? 'absent' : ''} ${shownErr ? 'invalid' : ''}`} data-sid=${sid}>
    <div class="grd-who">
      <div class="grd-name">${r.name}${st ? html` <${Badge} kind=${st.kind}>${st.label}<//>` : ''}</div>
      <div class="grd-code num ltr">${r.code}</div>
    </div>
    <div class="grd-entry">
      <input class=${`grd-in ${r.absent ? 'is-absent' : ''}`} type="text" inputmode="decimal" enterkeyhint="next" autocomplete="off" dir="ltr" maxlength="7"
        placeholder=${r.absent ? 'غائب' : '—'} value=${draft} aria-label=${`درجة ${r.name}`} aria-invalid=${shownErr ? 'true' : 'false'}
        onInput=${onInput} onKeyDown=${onKeyDown}
        onFocus=${(e) => { focused.current = true; e.target.select(); }}
        onBlur=${() => { focused.current = false; commit(); }} />
      <span class="grd-of num">/ ${num(total)}</span>
      <button type="button" class="grd-next" tabindex="-1" aria-label="حفظ والانتقال للتالي" onPointerDown=${(e) => e.preventDefault()}
        onClick=${() => { if (commit()) api.move(sid, 1, true); }}><${Icon} name="check" size=${22} /></button>
    </div>
    <button type="button" class=${`grd-abs ${r.absent ? 'on' : ''}`} aria-pressed=${r.absent ? 'true' : 'false'} onClick=${() => markAbsent(!r.absent)}>غائب</button>
    ${mark}
    ${shownErr && html`<div class="grd-err" role="alert">${shownErr}</div>`}
  </div>`;
}
// لا يُعاد رسم الصف إلا إذا تغيّرت بياناته أو الدرجة الكلية
class RowShell extends Component {
  shouldComponentUpdate(n) { return n.r !== this.props.r || n.total !== this.props.total; }
  render(p) { return html`<${ScoreRow} ...${p} />`; }
}

const FILTERS = { all: () => true, todo: (r) => !r.entered, absent: (r) => r.absent };

export default function GradeSheet({ params }) {
  const id = params.id;
  const online = useApp((s) => s.online);
  const qCount = useApp((s) => s.queueCount);
  const { data, error, loading, reload, refresh } = useAsync(() => rpc('assessment_sheet', { p_assessment_id: id }), [id]);
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState('all');
  const [pin, setPin] = useState(null);
  const [q, setQ] = useState('');
  const findRef = useRef(null);
  const listRef = useRef(null);
  const seq = useRef(new Map());
  const rowsRef = useRef([]); const visibleRef = useRef([]); const qRef = useRef(''); const refreshRef = useRef(refresh);
  refreshRef.current = refresh; qRef.current = q;

  // دمج استجابة الخادم: لا نمسّ الصفوف التي في الطريق إلى الخادم أو المحفوظة على الجهاز
  useEffect(() => {
    if (!data) return;
    setRows((prev) => {
      const mine = new Map((prev || []).map((x) => [x.student_id, x]));
      return data.rows.map((s) => {
        const p = mine.get(s.student_id);
        if (p && (p.mark === 'saving' || p.mark === 'queued')) return p;
        return { ...s, _k: `${fold(s.name)} ${String(s.code).toLowerCase()}`, mark: p && p.mark === 'error' ? 'error' : undefined, err: p && p.mark === 'error' ? p.err : '' };
      });
    });
  }, [data]);
  useEffect(() => queue.subscribe(() => {
    if (queue.count() === 0) { setRows((rs) => rs && rs.map((x) => (x.mark === 'queued' ? { ...x, mark: undefined } : x))); refreshRef.current(); }
  }), [id]);
  useLiveRefresh(refresh, { tables: ['scores'] });

  const a = data && data.assessment;
  const total = a ? Number(a.total) : 0;
  const list = rows || [];
  rowsRef.current = list;

  const counts = useMemo(() => {
    let entered = 0; let absent = 0;
    for (const r of list) { if (r.entered) entered++; if (r.absent) absent++; }
    return { all: list.length, entered, absent, todo: list.length - entered };
  }, [rows]);

  const visible = useMemo(() => {
    let l = list;
    if (filter !== 'all' && pin) l = l.filter((r) => pin.has(r.student_id));
    const fq = fold(q);
    if (fq) l = l.filter((r) => r._k.includes(fq));
    return l;
  }, [rows, filter, pin, q]);
  visibleRef.current = visible;

  const pickFilter = (f) => { setFilter(f); setPin(f === 'all' ? null : new Set(rowsRef.current.filter(FILTERS[f]).map((r) => r.student_id))); };

  const focusRow = (sid) => {
    const el = listRef.current && listRef.current.querySelector(`[data-sid="${sid}"] .grd-in`);
    if (!el) return false;
    el.focus({ preventScroll: true }); el.select();
    el.scrollIntoView({ block: 'center' });
    return true;
  };

  // الحفظ: تحديث متفائل فوري، ثم الخادم (أو الطابور عند انقطاع الاتصال)
  const save = useCallback(async (sid, patch) => {
    const n = (seq.current.get(sid) || 0) + 1; seq.current.set(sid, n);
    const cur = rowsRef.current.find((x) => x.student_id === sid);
    setRows((rs) => rs && rs.map((x) => (x.student_id === sid ? { ...x, score: patch.score, absent: patch.absent, entered: patch.score !== null || patch.absent, mark: 'saving', err: '' } : x)));
    try {
      const label = `${cur ? cur.name : 'طالب'}: ${patch.absent ? 'غائب' : patch.score === null ? 'مسح الدرجة' : num(patch.score)}`;
      const r = await rpcOrQueue('save_score', { p_assessment_id: id, p_student_id: sid, p_score: patch.score, p_absent: patch.absent }, label);
      if (seq.current.get(sid) !== n) return;
      setRows((rs) => rs && rs.map((x) => (x.student_id === sid ? { ...x, mark: r.queued ? 'queued' : undefined } : x)));
      if (r.queued) beep('warn'); else beep('tick');
    } catch (e) {
      if (seq.current.get(sid) !== n) return;
      beep('bad');
      setRows((rs) => rs && rs.map((x) => (x.student_id === sid ? { ...x, mark: 'error', err: e.message || 'تعذّر الحفظ' } : x)));
      showError(e);
      refreshRef.current(); // الخادم هو المرجع: يعود الصف لآخر درجة صحيحة
    }
  }, [id]);

  const move = useCallback((sid, dir, viaEnter) => {
    const l = visibleRef.current;
    if (viaEnter && qRef.current) { setQ(''); if (findRef.current) findRef.current.focus(); return; }
    const i = l.findIndex((x) => x.student_id === sid);
    const t = l[i + dir];
    if (t) focusRow(t.student_id);
    else if (document.activeElement && viaEnter) document.activeElement.blur();
  }, []);
  const api = useMemo(() => ({ save, move }), [save, move]);

  const onFindKey = (e) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      const code = toLatin(q).trim().toLowerCase();
      const hit = (code && visible.find((r) => String(r.code).toLowerCase() === code)) || visible[0];
      if (hit) focusRow(hit.student_id); else beep('bad');
    } else if (e.key === 'Escape') { setQ(''); }
  };

  if (loading && !rows) return html`<div class="page"><${SkeletonList} rows=${6} /></div>`;
  if (error && !rows) return html`<div class="page"><${ErrorBox} error=${error} onRetry=${reload} /></div>`;
  if (!a) return html`<div class="page"><${SkeletonList} rows=${6} /></div>`;

  const pct = counts.all ? Math.round((counts.entered / counts.all) * 100) : 0;
  const done = counts.all > 0 && counts.todo === 0;

  return html`<div class="grd-sheet">
    <header class="grd-top">
      <div class="grd-head">
        <${Button} variant="quiet" iconOnly icon="back" aria-label="رجوع" onClick=${() => back('/grades')} />
        <div class="grd-title" title=${`${ASSESS_KIND[a.kind]} — ${a.group_name} — ${dateShort(a.held_on)}`}>
          <div class="grd-t1">${a.title}</div>
          <div class="grd-t2">${a.group_name} — من <b class="num">${num(total)}</b></div>
        </div>
        <${Button} variant="ghost" size="sm" icon="chart" onClick=${() => navigate(`/grades/${id}/results`)}>النتيجة<//>
      </div>
      <div class="grd-counter" aria-live="polite">
        <span>رُصد <b class="num">${counts.entered}</b> من <b class="num">${counts.all}</b></span>
        <span class="grd-bar"><i style=${{ inlineSize: `${pct}%` }}></i></span>
      </div>
      ${(!online || qCount > 0) && html`<div class=${`grd-sync ${online ? 'sending' : 'off'}`} role="status">
        <${Icon} name=${online ? 'refresh' : 'wifi-off'} size=${18} />
        <span class="grow">${!online ? 'بلا اتصال — تُحفظ الدرجات على الجهاز وتُرسل تلقائيًا عند عودة الاتصال.' : `${num(qCount, 0)} عمليات بانتظار الإرسال.`}</span>
        ${online && html`<${Button} variant="ghost" size="sm" onClick=${() => queue.flush()}>أرسل الآن<//>`}
      </div>`}
      <div class="grd-find">
        <${SearchBox} value=${q} onValue=${setQ} inputRef=${findRef} placeholder="اكتب اسم الطالب أو كوده ثم Enter" onKeyDown=${onFindKey} aria-label="بحث عن طالب" />
        <div class="grd-chips"><${Chips} value=${filter} onValue=${pickFilter} options=${[
          { value: 'all', label: `الكل ${num(counts.all, 0)}` }, { value: 'todo', label: `لم يُرصد ${num(counts.todo, 0)}` }, { value: 'absent', label: `غائب ${num(counts.absent, 0)}` }]} /></div>
        <div class="grd-hint tiny faint">اكتب الدرجة ثم Enter للحفظ · «غ» تسجّل غائبًا · ↑ ↓ للتنقل · Esc للتراجع</div>
      </div>
    </header>

    <div class="grd-body">
      ${done && html`<${Callout} kind="ok">اكتمل رصد درجات كل الطلاب. <button type="button" class="link-btn" onClick=${() => navigate(`/grades/${id}/results`)}>عرض النتيجة والترتيب</button><//>`}
      ${list.length === 0 ? html`<${Empty} icon="students" title="لا يوجد طلاب في هذه المجموعة" hint="أضف طلابًا إلى المجموعة ثم عد لرصد الدرجات." />`
        : visible.length === 0 ? html`<${Empty} icon="search" title=${q ? 'لا يوجد طالب بهذا الاسم أو الكود' : 'لا يوجد طلاب في هذه القائمة'} hint=${q ? 'تأكد من الكتابة أو امسح البحث.' : 'غيّر الفلتر أعلاه لعرض الباقي.'} />`
        : html`<div class="grd-list" ref=${listRef}>${visible.map((r) => html`<${RowShell} key=${r.student_id} r=${r} total=${total} api=${api} />`)}</div>`}
    </div>
  </div>`;
}
