// إقفال اليوم وعهدة النقد: المساعد (أو المعلم) يرى ما حصّله نقدًا، يكتب ما عدّه فعلًا، فيظهر الفرق ويُرسَل للمعلم.
// المعلم يرى إقفالات اليوم كلها ويؤكد الاستلام أو يرفض، وبعد التأكيد يُقفل اليوم ولا يُعدَّل.
import { html, useState, useEffect } from '../lib/kit.js';
import { PageHead, Button, Badge, Field, Input, Textarea, Callout, Empty, ErrorBox, SkeletonList, Icon, Money, confirmDialog, toast, showError, useAsync, useLiveRefresh } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp, isOwner } from '../lib/store.js';
import { navigate } from '../lib/router.js';
import { todayISO, addDays, dateShort, money, num, toLatin } from '../lib/fmt.js';
import { DayNav } from './acc-parts.js';

export const CLOSING_STATUS = {
  submitted: { label: 'بانتظار التأكيد', kind: 'warn' },
  confirmed: { label: 'تم تأكيد الاستلام', kind: 'ok' },
  rejected: { label: 'مرفوض', kind: 'bad' },
};
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const iso = (d) => String(d).slice(0, 10);

// الفرق = الفعلي − المتوقع
export function Diff({ v }) {
  const n = r2(v);
  if (n === 0) return html`<${Badge} kind="ok">مطابق<//>`;
  return html`<${Badge} kind=${n > 0 ? 'warn' : 'bad'}>${n > 0 ? 'زيادة' : 'عجز'} <span class="num">${num(Math.abs(n))}</span><//>`;
}

function MyClosing({ date, prev, onDone }) {
  const c = prev.closing;
  const locked = !!c && c.status === 'confirmed';
  const expected = r2(prev.expected_cash);
  const [counted, setCounted] = useState(c ? String(r2(c.counted_cash)) : String(expected));
  const [note, setNote] = useState(c ? c.note || '' : '');
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { setCounted(c ? String(r2(c.counted_cash)) : String(expected)); setNote(c ? c.note || '' : ''); setErr({}); }, [date, expected, c && c.id, c && c.status]);
  const val = Number(toLatin(counted).replace(/[٫,]/g, '.'));
  const valid = counted.trim() !== '' && Number.isFinite(val) && val >= 0;
  const diff = valid ? r2(val - expected) : null;
  const st = c && CLOSING_STATUS[c.status];
  // أُقفل اليوم ثم تغيّر النقد (تحصيل جديد أو إلغاء إيصال): الرقم المُرسَل لم يعد يطابق الواقع
  const drift = !!c && c.status !== 'rejected' && r2(c.expected_cash) !== expected;

  const submit = async () => {
    if (busy || locked) return;
    const e = {};
    if (!valid) e.counted = 'اكتب المبلغ الذي عددته فعلًا (صفر إن لم يكن معك نقد).';
    else if (diff !== 0 && !note.trim()) e.note = 'يوجد فرق بين المتوقع والفعلي. اكتب سببه ليراه المعلم.';
    if (Object.keys(e).length) return setErr(e);
    setBusy(true);
    try {
      await rpc('close_day', { p_date: date, p_counted: val, p_note: note.trim() || null });
      toast.ok(c ? 'تم تحديث الإقفال وإرساله للمعلم' : 'تم إقفال اليوم وإرساله للمعلم');
      onDone();
    } catch (x) { showError(x); } finally { setBusy(false); }
  };

  return html`<section class="clo-card" aria-label="عهدتك">
    <div class="row between">
      <h2 class="h3">عهدتك في هذا اليوم</h2>
      ${st && html`<${Badge} kind=${st.kind}>${st.label}<//>`}
    </div>
    <div class="clo-stats">
      <div><div class="clo-v"><${Money} value=${expected} /></div><div class="clo-l">النقد المتوقع</div></div>
      <div><div class="clo-v"><${Money} value=${prev.other_total} /></div><div class="clo-l">تحويلات وغيرها</div></div>
      <div><div class="clo-v num">${num(prev.receipts, 0)}</div><div class="clo-l">إيصالات</div></div>
    </div>
    ${(prev.by_center || []).length > 1 && html`<div class="clo-centers small muted">${prev.by_center.map((b) => html`<span key=${b.center_id}>${b.name}: <b class="num">${money(b.cash || 0)}</b></span>`)}</div>`}

    ${drift && html`<${Callout} kind="warn">تغيّر نقدك المتوقع بعد الإقفال: كان <b class="num">${money(c.expected_cash)}</b> والآن <b class="num">${money(expected)}</b>. ${locked ? 'اطلب من المعلم إعادة فتح الإقفال.' : 'اضغط «تحديث الإقفال» لإرسال الرقم الجديد.'}<//>`}
    ${locked ? html`<${Callout} kind="ok">تم تأكيد استلام هذا اليوم من المعلم ولا يمكن تعديله. المبلغ المسلَّم <b class="num">${money(c.counted_cash)}</b>.<//>`
      : html`
      ${c && c.status === 'rejected' && html`<${Callout} kind="bad">رفض المعلم هذا الإقفال. راجع المبلغ وأعد الإرسال.<//>`}
      ${expected === 0 && Number(prev.receipts) === 0 && html`<div class="small muted">لا يوجد تحصيل نقدي مسجَّل باسمك في هذا اليوم.</div>`}
      <${Field} label="المبلغ الذي عددته فعلًا" required error=${err.counted}>
        <${Input} digits inputMode="decimal" big value=${counted} onValue=${(v) => { setCounted(v); setErr((x) => ({ ...x, counted: '', note: '' })); }} onKeyDown=${(e) => e.key === 'Enter' && submit()} />
      <//>
      <div class="clo-diff" aria-live="polite">
        ${diff === null ? '' : diff === 0 ? html`<${Callout} kind="ok">المبلغ مطابق للمتوقع.<//>`
          : html`<${Callout} kind=${diff > 0 ? 'warn' : 'bad'}>${diff > 0 ? 'زيادة' : 'عجز'} قدره <b class="num">${money(Math.abs(diff))}</b> عن المتوقع.<//>`}
      </div>
      <${Field} label=${diff ? 'سبب الفرق' : 'ملاحظة (اختياري)'} required=${!!diff} error=${err.note}>
        <${Textarea} value=${note} onValue=${(v) => { setNote(v); setErr((x) => ({ ...x, note: '' })); }} placeholder=${diff ? 'مثال: أعطيت الباقي لطالب من الأسبوع القادم' : 'أي ملاحظة للمعلم'} rows="2" />
      <//>
      <${Button} variant="primary" size="lg" block busy=${busy} icon="lock" onClick=${submit}>${c ? 'تحديث الإقفال' : 'إقفال اليوم وإرساله للمعلم'}<//>`}
  </section>`;
}

function ClosingRow({ c, owner, meId, onAct }) {
  const st = CLOSING_STATUS[c.status] || CLOSING_STATUS.submitted;
  const open = c.status !== 'confirmed';
  const live = c.live_expected === undefined || c.live_expected === null ? null : r2(c.live_expected);
  const drift = live !== null && c.status !== 'rejected' && live !== r2(c.expected_cash);
  return html`<div class="clo-row" key=${c.id}>
    <div class="row between">
      <b>${c.staff_name}${c.staff_id === meId ? ' (أنت)' : ''}</b>
      <${Badge} kind=${st.kind}>${st.label}<//>
    </div>
    <div class="clo-nums small">
      <span>المتوقع <b class="num">${money(c.expected_cash)}</b></span>
      <span>المسلَّم <b class="num">${money(c.counted_cash)}</b></span>
      <${Diff} v=${c.diff} />
    </div>
    ${c.note && html`<div class="small muted">«${c.note}»</div>`}
    ${drift && html`<${Callout} kind="warn">تغيّر النقد بعد الإقفال: كان <b class="num">${money(c.expected_cash)}</b> والآن <b class="num">${money(live)}</b>. ${owner ? (open ? 'ارفض الإقفال ليُعاد إرساله بالرقم الجديد.' : 'أعد فتح الإقفال ليُعاد إرساله بالرقم الجديد.') : 'اطلب من المعلم إعادة فتحه.'}<//>`}
    ${owner && html`<div class="clo-btns">
      ${open ? html`<${Button} variant="primary" size="sm" icon="check" onClick=${() => onAct(c, 'confirmed')}>تأكيد الاستلام<//>`
        : html`<${Button} variant="ghost" size="sm" icon="undo" onClick=${() => onAct(c, 'reopen')}>إعادة فتح<//>`}
      ${open && c.status !== 'rejected' && html`<${Button} variant="ghost" size="sm" onClick=${() => onAct(c, 'rejected')}>رفض<//>`}
    </div>`}
  </div>`;
}

export default function Closing({ query }) {
  const owner = isOwner();
  const meId = useApp((s) => s.me && s.me.staff && s.me.staff.id);
  const base = todayISO();
  const date = query && /^\d{4}-\d{2}-\d{2}$/.test(query.date || '') && query.date <= base ? query.date : base;
  const setDate = (d) => navigate('/accounts/closing', { replace: true, query: d === base ? undefined : { date: d } });

  const prev = useAsync(() => rpc('closing_preview', { p_date: date }), [date]);
  const list = useAsync(() => rpc('list_closings', { p_from: addDays(date, -30), p_to: date }), [date]);
  const day = useAsync(() => (owner ? rpc('daily_summary', { p_date: date }) : Promise.resolve(null)), [date, owner]);
  const refreshAll = () => { prev.refresh(); list.refresh(); day.refresh(); };
  useLiveRefresh(refreshAll, { tables: ['payments', 'day_closings'] });

  const closings = list.data || [];
  const today = closings.filter((c) => iso(c.closing_date) === date);
  const history = closings.filter((c) => iso(c.closing_date) !== date).slice(0, 25);
  const closedIds = new Set(today.map((c) => c.staff_id));
  // من حصّل مبلغًا في هذا اليوم ولم يرسل إقفالًا بعد (للمعلم)
  const open = [];
  if (owner && day.data) {
    const m = new Map();
    (day.data.centers || []).forEach((c) => (c.by_staff || []).forEach((b) => { if (b.staff_id && b.staff_id !== meId && Number(b.amount) > 0 && !closedIds.has(b.staff_id)) m.set(b.staff_id, { name: b.name || 'مساعد', amount: (m.get(b.staff_id)?.amount || 0) + Number(b.amount) }); }));
    m.forEach((v) => open.push(v));
  }

  const act = async (c, status) => {
    const reopen = status === 'reopen';
    const ok = status === 'confirmed'
      ? await confirmDialog({ title: 'تأكيد استلام العهدة', message: `تأكيد أنك استلمت ${money(c.counted_cash)} من ${c.staff_name}؟ بعد التأكيد يُقفل اليوم ولا يستطيع المساعد تعديله.`, confirmText: 'تأكيد الاستلام' })
      : reopen
        ? await confirmDialog({ title: 'إعادة فتح الإقفال', message: `سيُطلب من ${c.staff_name} مراجعة المبلغ وإعادة إرسال الإقفال. استعمل هذا إن تغيّر تحصيله بعد التأكيد.`, confirmText: 'إعادة الفتح' })
        : await confirmDialog({ title: 'رفض الإقفال', message: `سيُطلب من ${c.staff_name} مراجعة المبلغ وإعادة إرسال الإقفال.`, confirmText: 'رفض الإقفال', danger: true });
    if (!ok) return;
    try {
      await rpc('confirm_closing', { p_closing_id: c.id, p_status: reopen ? 'rejected' : status });
      toast.ok(status === 'confirmed' ? 'تم تأكيد الاستلام' : reopen ? 'أُعيد فتح الإقفال ليُرسَل من جديد' : 'تم رفض الإقفال');
      refreshAll();
    } catch (e) { showError(e); }
  };

  return html`<div class="page clo-page">
    <${PageHead} title="إقفال اليوم" back backTo="/accounts" />
    <${DayNav} date=${date} base=${base} onDate=${setDate} />
    <div class="stack">
      ${prev.loading ? html`<${SkeletonList} rows=${3} />`
        : prev.error ? html`<${ErrorBox} error=${prev.error} onRetry=${prev.reload} />`
        : html`<${MyClosing} date=${date} prev=${prev.data} onDone=${refreshAll} />`}

      ${owner && open.length > 0 && html`<${Callout} kind="warn"><b>حصّلوا ولم يُرسلوا الإقفال:</b> ${open.map((o, i) => html`<span key=${i}>${i ? '، ' : ' '}${o.name} (<span class="num">${money(o.amount)}</span>)</span>`)}<//>`}

      ${list.loading ? '' : html`<section>
        <h2 class="section-title"><span>${owner ? 'إقفالات هذا اليوم' : 'إقفالك في هذا اليوم'}</span><span class="tiny faint num">${today.length}</span></h2>
        ${today.length === 0 ? html`<div class="card pad small muted">${owner ? 'لم يُرسل أحد إقفالًا لهذا اليوم بعد.' : 'لم تُرسل إقفالًا لهذا اليوم بعد.'}</div>`
          : html`<div class="card"><div class="list">${today.map((c) => html`<${ClosingRow} key=${c.id} c=${c} owner=${owner} meId=${meId} onAct=${act} />`)}</div></div>`}
      </section>`}

      ${history.length > 0 && html`<section>
        <h2 class="section-title"><span>الإقفالات السابقة (آخر 30 يومًا)</span></h2>
        <div class="card"><div class="list">${history.map((c) => { const st = CLOSING_STATUS[c.status] || CLOSING_STATUS.submitted; return html`<button type="button" class="clo-hist item tap" key=${c.id} onClick=${() => setDate(iso(c.closing_date))}>
          <span class="num clo-hd">${dateShort(iso(c.closing_date))}</span>
          <span class="item-main"><span class="item-title">${owner ? c.staff_name : `المسلَّم ${money(c.counted_cash)}`}</span><span class="item-sub">${owner ? `المسلَّم ${money(c.counted_cash)} من ${money(c.expected_cash)}` : ''}</span></span>
          <span class="item-end"><${Diff} v=${c.diff} /><${Badge} kind=${st.kind}>${st.label}<//></span></button>`; })}</div></div>
      </section>`}
    </div>
  </div>`;
}
