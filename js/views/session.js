// وضع الحصة: شريط مسح دائم التركيز (ماسح USB / كتابة / اسم / كاميرا)، بطاقة نتيجة لكل مسح، واجب بالأرقام 1-2-3،
// تحصيل، قوائم حية، تراجع، إغلاق مع غياب تلقائي، عمل دون اتصال (طابور + قائمة محفوظة)، وتحديث لحظي بين الأجهزة.
import { html, useState, useEffect, useMemo, useRef, useCallback } from '../lib/kit.js';
import { PageHead, Button, Badge, Icon, ErrorBox, Loading, Tabs, SearchBox, Avatar, openSheet, confirmDialog, alertDialog, promptDialog, toast, showError, useLiveRefresh, useHotkeys } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { rpcOrQueue, queue, ref } from '../lib/queue.js';
import { useApp, canCollect } from '../lib/store.js';
import { navigate } from '../lib/router.js';
import { openCollect } from '../lib/collect.js';
import { openSendQueue } from '../lib/messages.js';
import { codeFromQR, cameraAvailable } from '../lib/scan.js';
import { beep, siren, isSoundOn, setSoundOn } from '../lib/sound.js';
import { timeRange, toLatin, normalizeText, num } from '../lib/fmt.js';
import { SESSION_STATUS } from '../lib/labels.js';
import { Ticket, Idle, LastLine, summarize, bandTitle } from './ses-ticket.js';
import { CameraPanel, RosterRow, StudentDrawer, QuickRegister, HeaderMenu } from './ses-parts.js';

// ------------------------------------------------------------ تخزين آخر قائمة لكل حصة (للعمل دون اتصال)
const CK = (id) => `tp-roster-${id}`;
const readCache = (id) => { try { return JSON.parse(localStorage.getItem(CK(id)) || 'null'); } catch { return null; } };
const writeCache = (id, r) => {
  try {
    localStorage.setItem(CK(id), JSON.stringify(r));
    const ids = JSON.parse(localStorage.getItem('tp-roster-ids') || '[]').filter((x) => x !== id);
    ids.push(id);
    while (ids.length > 6) { try { localStorage.removeItem(CK(ids.shift())); } catch { /* تجاهل */ } }
    localStorage.setItem('tp-roster-ids', JSON.stringify(ids));
  } catch { /* مساحة ممتلئة */ }
};
const CAM_KEY = 'tp-cam';
const camPref = () => { try { return localStorage.getItem(CAM_KEY); } catch { return null; } };
const isTouch = () => { try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; } };
const blocked = () => !!document.querySelector('.overlay');

const HWMAP = { 1: 'complete', 2: 'partial', 3: 'none' };
const isHere = (r) => r.status === 'present' || r.status === 'late';
const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'ar');
const normAr = (s) => String(s || '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[ً-ْ]/g, '');
const regWarn = (ws) => (ws || []).map((w) => (w.type === 'dup_name' ? `يوجد طالب بنفس الاسم: ${w.name}` : `رقم الطالب مسجَّل لطالب آخر: ${w.name}`));

function merge(server, ov) {
  const seen = new Set();
  const out = server.map((r) => { seen.add(r.student_id); const o = ov[r.student_id]; return o ? { ...r, ...o } : r; });
  for (const o of Object.values(ov)) {
    if (!(o.student_id && seen.has(o.student_id)) && o.name) out.push({ enrolled: false, is_guest: true, student_status: 'active', attendance_id: null, homework: null, balance: 0, ...o });
  }
  return out;
}

function ClosedBanner({ s, rows, onReopen, onMessage }) {
  const n = (st) => rows.filter((r) => r.status === st).length;
  const cancelled = s.status === 'cancelled';
  return html`<div class=${`ses-banner ${s.status}`}>
    <div class="row between wrap">
      <div><b>${cancelled ? 'الحصة ملغاة' : 'الحصة مغلقة'}</b>
        ${!cancelled && html`<div class="small">حضر <b class="num">${num(rows.filter(isHere).length, 0)}</b> — غاب <b class="num">${num(n('absent'), 0)}</b> — بعذر <b class="num">${num(n('excused'), 0)}</b></div>`}</div>
      ${!cancelled && html`<div class="row wrap">
        ${n('absent') > 0 && html`<${Button} variant="primary" size="sm" icon="chat" onClick=${onMessage}>راسل أولياء الغائبين<//>`}
        <${Button} variant="ghost" size="sm" onClick=${onReopen}>إعادة فتح الحصة<//>
      </div>`}
    </div>
    ${!cancelled && html`<div class="small muted ses-banner-hint">حوّل من له عذر إلى «بعذر» من قائمة الغياب، أو أعد فتح الحصة لتسجيل الحضور.</div>`}
  </div>`;
}

export default function Session({ params }) {
  const id = params.id;
  const online = useApp((s) => s.online);
  const qCount = useApp((s) => s.queueCount);
  const collectOK = canCollect();
  const touch = useMemo(isTouch, []);

  const [roster, setRoster] = useState(() => readCache(id));
  const rosterRef = useRef(roster); rosterRef.current = roster;
  const [loading, setLoading] = useState(!roster);
  const [loadErr, setLoadErr] = useState(null);
  const ovRef = useRef({});
  const [ovV, setOvV] = useState(0);
  const pending = useRef(0);
  const seq = useRef(0);
  const writeDone = useRef(0);
  const rtimer = useRef(null);
  const ticketRef = useRef(null);
  const [ticket, setTicket] = useState(null);
  const [last, setLast] = useState(null);
  const [text, setText] = useState('');
  const [idx, setIdx] = useState(0);
  const [sugg, setSugg] = useState({ local: [], remote: [] });
  const [camOn, setCamOn] = useState(() => (camPref() ? camPref() === 'on' : touch));
  const [soundOn, setSound] = useState(isSoundOn());
  const [tab, setTab] = useState(null);
  const [filter, setFilter] = useState('');
  const [undoTop, setUndoTop] = useState(null);
  const undoStack = useRef([]);
  const inputRef = useRef(null);
  const chain = useRef(Promise.resolve());
  const recent = useRef(new Map());
  const tk = useRef(0);
  const hotTimer = useRef(null);

  // ---------- التحميل والتزامن
  const refresh = useCallback(async () => {
    const n = ++seq.current;
    const t0 = Date.now();
    try {
      const r = await rpc('session_roster', { p_session_id: id });
      if (n !== seq.current) return;
      if (t0 < writeDone.current) { scheduleRefresh(); return; } // بدأ قبل آخر كتابة لنا فهو قديم
      setRoster(r); setLoadErr(null); setLoading(false); writeCache(id, r);
      if (pending.current === 0) {
        const keep = {};
        if (queue.count() > 0) for (const [k, o] of Object.entries(ovRef.current)) if (o.queued) keep[k] = o;
        ovRef.current = keep; setOvV((v) => v + 1);
      }
    } catch (e) { if (n === seq.current) { setLoading(false); if (!rosterRef.current) setLoadErr(e); } }
  }, [id]);
  const scheduleRefresh = () => { clearTimeout(rtimer.current); rtimer.current = setTimeout(() => refresh(), 700); };
  useEffect(() => { refresh(); return () => clearTimeout(rtimer.current); }, [id]);
  useLiveRefresh(refresh, { tables: ['attendance', 'payments', 'sessions'] });
  useEffect(() => queue.subscribe(() => { if (queue.count() === 0) scheduleRefresh(); }), [id]);

  const setOv = (key, patch) => { ovRef.current = { ...ovRef.current, [key]: { ...(ovRef.current[key] || {}), ...patch } }; setOvV((v) => v + 1); };
  const dropOv = (key) => { const o = { ...ovRef.current }; delete o[key]; ovRef.current = o; setOvV((v) => v + 1); };
  const begin = () => { pending.current++; };
  const end = () => { pending.current--; writeDone.current = Date.now(); if (pending.current === 0) scheduleRefresh(); };

  const session = roster && roster.session;
  const rows = useMemo(() => merge(roster ? roster.rows : [], ovRef.current), [roster, ovV]);
  const rowsRef = useRef(rows); rowsRef.current = rows;
  const open = !!session && session.status === 'open';
  const closed = !!session && session.status !== 'open';
  const expectedN = roster ? roster.counts.expected : 0;
  const hereN = rows.filter(isHere).length;

  const lists = useMemo(() => ({
    here: rows.filter(isHere).sort((a, b) => String(b.scanned_at || '').localeCompare(String(a.scanned_at || ''))),
    wait: rows.filter((r) => !r.status && !r.is_guest).sort(byName),
    away: rows.filter((r) => r.status === 'absent' || r.status === 'excused').sort(byName),
    guests: rows.filter((r) => r.is_guest && r.status).sort(byName),
  }), [rows]);
  const activeTab = tab || (closed ? 'away' : 'here');
  const shown = useMemo(() => {
    const q = normAr(toLatin(filter).trim());
    const l = lists[activeTab] || [];
    return q ? l.filter((r) => normAr(r.name).includes(q) || String(r.code).includes(q)) : l;
  }, [lists, activeTab, filter]);

  // ---------- التركيز
  const focusInput = () => { const el = inputRef.current; if (el && !touch && !blocked()) el.focus({ preventScroll: true }); };
  useEffect(() => { if (open) focusInput(); }, [open, id]);

  // ---------- التراجع
  const pushUndo = (label, run) => { undoStack.current = [...undoStack.current, { label, run }].slice(-10); setUndoTop(label); };
  const undo = async () => {
    const it = undoStack.current[undoStack.current.length - 1];
    if (!it) return;
    undoStack.current = undoStack.current.slice(0, -1);
    const top = undoStack.current[undoStack.current.length - 1];
    setUndoTop(top ? top.label : null);
    begin();
    try { await it.run(); toast.ok('تم التراجع'); } catch (e) { showError(e); } finally { end(); focusInput(); }
  };

  // ---------- التذكرة
  const putTicket = (t) => { if (ticketRef.current) setLast(summarize(ticketRef.current)); ticketRef.current = t; setTicket(t); };
  const clearTicket = (toLast = true) => { if (toLast && ticketRef.current) setLast(summarize(ticketRef.current)); ticketRef.current = null; setTicket(null); };
  const dismiss = () => { clearTicket(true); setText(''); focusInput(); };

  const handleResult = (d, args, extra) => {
    const st = d.student ? { id: d.student.id, name: d.student.name, code: d.student.code, photo_url: d.student.photo_url } : null;
    const warnings = [...(d.warnings || []), ...(extra || [])];
    const level = d.level === 'green' && warnings.length ? 'yellow' : (d.level || 'red');
    const t = { key: ++tk.current, level, result: d.result, message: d.message, student: st, group: d.group, attendance: d.attendance || null, balance: d.balance, late: !!d.late,
      billed: d.billed, warnings, lastHomework: d.last_homework || null, reason: d.reason, code: d.code || args.p_code, currentCode: d.current_code, studentName: d.student_name,
      args, homework: d.attendance ? d.attendance.homework : null };
    // نجاح: نغمة قصيرة. تحذير أو خطأ: صافرة قوية حتى ينتبه من يمسح فورًا
    if (level === 'green') beep('ok'); else siren(level === 'yellow' ? 'warn' : 'bad');
    if ((d.result === 'ok' || d.result === 'duplicate') && d.attendance && st) {
      setOv(st.id, { student_id: st.id, name: st.name, code: st.code, photo_url: st.photo_url, status: d.attendance.status, attendance_id: d.attendance.id, homework: d.attendance.homework,
        scanned_at: d.attendance.scanned_at, is_guest: d.attendance.is_guest, balance: d.balance, queued: false });
      if (d.result === 'ok') {
        pushUndo(`تسجيل حضور ${st.name}`, async () => {
          await rpc('uncheckin', { p_attendance_id: d.attendance.id });
          if ((rosterRef.current.rows || []).some((x) => x.student_id === st.id)) setOv(st.id, { status: null, attendance_id: null, homework: null, scanned_at: null });
          else dropOv(st.id);
          if (ticketRef.current && ticketRef.current.student && ticketRef.current.student.id === st.id) clearTicket(false);
        });
      }
    }
    putTicket(t); setText(''); focusInput();
  };

  const queuedTicket = (args, itemId) => {
    const known = rowsRef.current.find((r) => (args.p_student_id ? r.student_id === args.p_student_id : r.code === args.p_code));
    const key = known ? known.student_id : `code:${args.p_code}`;
    setOv(key, { student_id: known ? known.student_id : null, name: known ? known.name : `كود ${args.p_code}`, code: known ? known.code : args.p_code, photo_url: known && known.photo_url,
      status: 'present', queued: true, itemId, scanned_at: new Date().toISOString(), is_guest: !known || known.enrolled === false });
    beep('warn');
    putTicket({ key: ++tk.current, level: 'yellow', result: 'queued', message: 'محفوظ على الجهاز — سيُسجَّل عند عودة الاتصال.', student: known ? { id: known.student_id, name: known.name, code: known.code, photo_url: known.photo_url } : null,
      code: args.p_code || (known && known.code), balance: known ? known.balance : null, homework: null, warnings: [], args, itemId, queued: true });
    setText(''); focusInput();
  };

  const runCheckin = async ({ code, studentId, method, force, extra }) => {
    const args = { p_session_id: id, p_method: method };
    if (studentId) args.p_student_id = studentId; else args.p_code = code;
    if (force) args.p_force = true;
    if (method === 'qr' && !force) {
      const k = studentId || code; const now = Date.now(); const lt = recent.current.get(k);
      if (lt && now - lt < 3000) return;
      recent.current.set(k, now);
    }
    if (!window.navigator.onLine || queue.count() > 0) args.p_at = new Date().toISOString();
    begin();
    try {
      const r = await rpcOrQueue('checkin', args, `حضور ${code || ''}`.trim());
      if (r.queued) queuedTicket(args, r.itemId); else handleResult(r.data, args, extra);
    } catch (e) { showError(e); siren('bad'); } finally { end(); }
  };
  const checkin = (o) => { chain.current = chain.current.then(() => runCheckin(o)).catch(() => {}); return chain.current; };

  // ---------- الواجب والحالة والتحصيل
  const setHw = async (status, who) => {
    const aid = who.attendanceId || (who.itemId ? ref(who.itemId, 'attendance.id') : null);
    if (!aid) return;
    setOv(who.key, { homework: status });
    begin();
    try {
      const r = await rpcOrQueue('set_homework', { p_attendance_id: aid, p_status: status }, `واجب ${who.name}`);
      const prev = r.queued ? null : (r.data && r.data.previous) || null;
      if (prev && prev !== status) {
        pushUndo(`واجب ${who.name}`, async () => { await rpc('set_homework', { p_attendance_id: who.attendanceId, p_status: prev }); setOv(who.key, { homework: prev }); });
      }
    } catch (e) { showError(e); setOv(who.key, { homework: who.previous || null }); } finally { end(); }
  };
  const whoOf = (row) => ({ key: row.student_id || `code:${row.code}`, name: row.name, attendanceId: row.attendance_id || null, itemId: row.itemId || null, previous: row.homework || null });
  const rowOfTicket = (t) => (t.student && rowsRef.current.find((r) => r.student_id === t.student.id)) || rowsRef.current.find((r) => r.code === t.code) || null;

  const ticketHomework = (status) => {
    const t = ticketRef.current;
    if (!t) return;
    const row = rowOfTicket(t);
    const who = row ? whoOf(row) : { key: t.student ? t.student.id : `code:${t.code}`, name: t.student ? t.student.name : t.code, attendanceId: t.attendance ? t.attendance.id : null, itemId: t.itemId || null, previous: t.homework };
    if (!who.attendanceId && !who.itemId) return;
    setHw(status, who);
    setLast({ ...summarize(t), homework: status, owes: !!(collectOK && row && Number(row.balance) > 0), student: row ? { id: row.student_id, name: row.name, code: row.code } : null, balance: row ? row.balance : null });
    ticketRef.current = null; setTicket(null); setText(''); focusInput();
  };
  const rowHomework = async (row, status) => { await setHw(status, whoOf(row)); };

  const setStatus = async (row, status) => {
    if (!row.attendance_id) return;
    const prev = row.status;
    setOv(row.student_id, { status });
    begin();
    try {
      await rpc('set_attendance_status', { p_attendance_id: row.attendance_id, p_status: status });
      pushUndo(`تغيير حالة ${row.name}`, async () => { await rpc('set_attendance_status', { p_attendance_id: row.attendance_id, p_status: prev }); setOv(row.student_id, { status: prev }); });
    } catch (e) { setOv(row.student_id, { status: prev }); throw e; } finally { end(); }
  };
  const uncheck = async (row) => {
    begin();
    try {
      await rpc('uncheckin', { p_attendance_id: row.attendance_id });
      if ((rosterRef.current.rows || []).some((x) => x.student_id === row.student_id)) setOv(row.student_id, { status: null, attendance_id: null, homework: null, scanned_at: null, queued: false });
      else dropOv(row.student_id);
      if (ticketRef.current && ticketRef.current.student && ticketRef.current.student.id === row.student_id) clearTicket(false);
    } finally { end(); }
  };
  const collect = async (row) => {
    if (!row || !row.student_id) return;
    const before = Number(row.balance) || 0;
    const r = await openCollect({ student: { id: row.student_id, name: row.name, code: row.code }, balance: before, sessionId: id });
    if (r) {
      if (r.queued) setOv(row.student_id, { balance: before - r.amount });
      else {
        setOv(row.student_id, { balance: r.balance_after });
        pushUndo(`تحصيل ${num(r.amount)} من ${row.name}`, async () => { await rpc('void_payment', { p_payment_id: r.payment_id }); setOv(row.student_id, { balance: before }); });
      }
      scheduleRefresh();
    }
    focusInput();
  };
  const collectTicket = () => {
    const t = ticketRef.current;
    if (!t || !t.student) return;
    collect(rowOfTicket(t) || { student_id: t.student.id, name: t.student.name, code: t.student.code, balance: t.balance });
  };
  const checkinRow = async (row) => { checkin({ studentId: row.student_id, method: 'manual' }); };

  const registerNew = async (code) => {
    const r = await openSheet(QuickRegister, { title: 'تسجيل طالب جديد', size: 'lg', props: { session, code } });
    if (r && r.student_id) { setLast(null); await checkin({ studentId: r.student_id, method: 'code', extra: regWarn(r.warnings) }); } else focusInput();
  };

  // ---------- إغلاق الحصة وإعادة فتحها
  const closeSession = async () => {
    if (!window.navigator.onLine || queue.count() > 0) {
      await alertDialog({ title: 'لا يمكن إغلاق الحصة الآن', message: 'هناك عمليات محفوظة على الجهاز لم تُرسل بعد. انتظر عودة الاتصال وإرسالها ثم أغلق الحصة، وإلا قد يُسجَّل من حضر كغائب.' });
      return;
    }
    const n = lists.wait.length;
    if (!(await confirmDialog({ title: 'إغلاق الحصة؟', message: n ? `سيُسجَّل ${num(n, 0)} طالب غائبين لأنهم لم يحضروا. بعد الإغلاق يمكنك تحويل من له عذر إلى «بعذر».` : 'حضر كل الطلاب المتوقعين. لن يُسجَّل غياب.', confirmText: 'إغلاق الحصة', danger: n > 0 }))) return;
    begin();
    try {
      const r = await rpc('close_session', { p_session_id: id });
      toast.ok(`تم إغلاق الحصة — حضر ${num(r.present, 0)} وغاب ${num(r.absent, 0)}`);
      clearTicket(false); setLast(null); undoStack.current = []; setUndoTop(null); setTab('away');
    } catch (e) { showError(e); } finally { end(); refresh(); }
  };
  const reopenSession = async () => {
    try { await rpc('reopen_session', { p_session_id: id }); toast.ok('تمت إعادة فتح الحصة'); setTab(null); clearTicket(false); await refresh(); } catch (e) { showError(e); }
  };
  const messageAbsent = () => openSendQueue({ kind: 'absent', ref: id, studentIds: lists.away.filter((r) => r.status === 'absent').map((r) => r.student_id) });
  const editNextHomework = async () => {
    const v = await promptDialog({ title: 'واجب الحصة القادمة', label: 'نص الواجب', value: (session && session.next_homework) || '', multiline: true, confirmText: 'حفظ' });
    if (v === null) { focusInput(); return; }
    try { await rpc('set_group_homework', { p_group_id: session.group_id, p_text: v.trim() }); toast.ok('تم الحفظ'); refresh(); } catch (e) { showError(e); }
    focusInput();
  };
  const toggleCam = () => setCamOn((on) => { const n = !on; try { localStorage.setItem(CAM_KEY, n ? 'on' : 'off'); } catch { /* تجاهل */ } return n; });
  const toggleSound = () => { const n = !isSoundOn(); setSoundOn(n); setSound(n); if (n) beep('tick'); };
  const menu = () => openSheet(HeaderMenu, { title: 'إجراءات الحصة', size: 'sm', props: { items: [
    open && { icon: 'lock', label: 'إغلاق الحصة', sub: 'يُسجَّل من لم يحضر غائبًا', run: closeSession },
    session.status === 'closed' && { icon: 'play', label: 'إعادة فتح الحصة', run: reopenSession },
    open && { icon: 'user-plus', label: 'تسجيل طالب جديد', sub: 'بكارت جديد لم يُسجَّل بعد', run: () => registerNew('') },
    { icon: 'book', label: 'واجب الحصة القادمة', sub: (session && session.next_homework) || 'لم يُحدَّد', run: editNextHomework },
    { icon: soundOn ? 'volume-off' : 'volume', label: soundOn ? 'إيقاف الصوت' : 'تشغيل الصوت', run: toggleSound },
    open && cameraAvailable() && { icon: 'camera', label: camOn ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا', run: toggleCam },
    session.status === 'closed' && lists.away.some((r) => r.status === 'absent') && { icon: 'chat', label: 'راسل أولياء الغائبين', run: messageAbsent },
  ] } });

  // ---------- الإدخال: كود / اسم / رقم واجب
  useEffect(() => {
    const q = normalizeText(toLatin(text));
    if (!(q.length >= 2 && /[؀-ۿ]/.test(q))) { setSugg({ local: [], remote: [] }); setIdx(0); return undefined; }
    const nq = normAr(q);
    const local = rowsRef.current.filter((r) => r.student_id && normAr(r.name).includes(nq)).slice(0, 6);
    setSugg((s) => ({ local, remote: s.remote })); setIdx(0);
    let on = true;
    const t = setTimeout(async () => {
      try {
        const res = await rpc('search_students', { p_q: q, p_limit: 8 });
        if (!on) return;
        const ids = new Set(rowsRef.current.map((r) => r.student_id));
        setSugg((s) => ({ ...s, remote: res.filter((x) => !ids.has(x.id)).slice(0, 5) }));
      } catch { /* بلا اتصال: تكفي القائمة المحلية */ }
    }, 300);
    return () => { on = false; clearTimeout(t); };
  }, [text]);
  const all = [...sugg.local.map((r) => ({ id: r.student_id, name: r.name, code: r.code, here: isHere(r) })), ...sugg.remote.map((x) => ({ id: x.id, name: x.name, code: x.code, remote: true }))];
  const pick = (s) => { setText(''); setSugg({ local: [], remote: [] }); checkin({ studentId: s.id, method: 'manual' }); };

  const canHw = (t) => t && ['ok', 'duplicate', 'queued'].includes(t.result) && !!((t.attendance && t.attendance.id) || t.itemId || rowOfTicket(t));
  const submit = async (raw) => {
    const v = toLatin(raw).trim();
    if (!v) return;
    if (/^[123]$/.test(v) && canHw(ticketRef.current)) { setText(''); ticketHomework(HWMAP[v]); return; }
    if (/[؀-ۿ]/.test(v) || /\s/.test(v)) {
      if (all.length) { pick(all[Math.min(idx, all.length - 1)]); return; }
      try {
        const res = await rpc('search_students', { p_q: v, p_limit: 3 });
        if (res.length) pick({ id: res[0].id }); else { toast.warn('لا يوجد طالب بهذا الاسم.'); beep('bad'); }
      } catch (e) { showError(e); }
      return;
    }
    setText('');
    checkin({ code: v, method: 'code' });
  };
  const onText = (v) => {
    setText(v);
    clearTimeout(hotTimer.current);
    if (/^[cCuU]$/.test(v)) { // حرف واحد وحيد = اختصار (التحصيل/التراجع)، أما الماسح فيتبعه حرف خلال أجزاء من الثانية
      hotTimer.current = setTimeout(() => {
        const el = inputRef.current;
        if (el && /^[cCuU]$/.test(el.value)) { el.value = ''; setText(''); if (/[cC]/.test(v)) collectTicket(); else undo(); }
      }, 160);
    }
  };
  const onKey = (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && all.length) { e.preventDefault(); setIdx((i) => (e.key === 'ArrowDown' ? Math.min(i + 1, all.length - 1) : Math.max(i - 1, 0))); return; }
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(hotTimer.current); submit(text); return; }
    if (e.key === 'Escape') { e.preventDefault(); if (text) { setText(''); setSugg({ local: [], remote: [] }); } else dismiss(); }
  };
  const onBlur = () => { setTimeout(() => { const a = document.activeElement; if (!touch && (!a || a === document.body) && !blocked()) focusInput(); }, 0); };

  // ---------- اختصارات لوحة المفاتيح (خارج حقل الكتابة)
  const hw = (k) => () => { if (!blocked() && canHw(ticketRef.current)) ticketHomework(k); };
  const hotCollect = () => { if (!blocked()) collectTicket(); };
  const hotUndo = () => { if (!blocked()) undo(); };
  const hotFocus = () => { if (!blocked() && inputRef.current) inputRef.current.focus(); };
  useHotkeys({ 1: hw('complete'), 2: hw('partial'), 3: hw('none'), c: hotCollect, C: hotCollect, 'ؤ': hotCollect, u: hotUndo, U: hotUndo, 'ع': hotUndo, '/': hotFocus, 'ظ': hotFocus, F2: hotFocus, Escape: () => { if (!blocked()) dismiss(); } });

  const openRow = (row) => openSheet(StudentDrawer, { title: '', kind: 'drawer', props: { row, ctx: {
    open, canCollect: collectOK, fail: showError, checkinRow, setHomework: rowHomework, setStatus, uncheck, collect,
  } } });
  const excuse = async (row) => { try { await setStatus(row, row.status === 'excused' ? 'absent' : 'excused'); } catch (e) { showError(e); } };
  const leave = () => navigate('/today', session && session.date ? { query: { date: String(session.date).slice(0, 10) } } : {});

  // ---------- العرض
  if (!session) {
    return html`<div class="page"><${PageHead} title="الحصة" back backTo="/today" />${loadErr ? html`<${ErrorBox} error=${loadErr} onRetry=${() => { setLoading(true); refresh(); }} />` : html`<${Loading} />`}</div>`;
  }
  const st = SESSION_STATUS[session.status] || SESSION_STATUS.open;
  const t = ticket && { ...ticket };
  if (t) { const lr = rowOfTicket(t); if (lr) { t.balance = lr.balance; t.homework = lr.homework || t.homework; } }
  const tctx = {
    canCollect: collectOK, onHomework: ticketHomework, onCollect: collectTicket, onDismiss: dismiss,
    onConfirm: () => { const a = ticketRef.current && ticketRef.current.args; if (a) checkin({ code: a.p_code, studentId: a.p_student_id, method: a.p_method, force: true }); },
    onRegister: () => { const c = ticketRef.current && ticketRef.current.code; registerNew(c || ''); },
    onUseCode: () => { const c = ticketRef.current && ticketRef.current.currentCode; if (c) checkin({ code: c, method: 'code' }); },
    onReopen: reopenSession,
  };
  const tabs = [
    { value: 'here', label: `حضروا (${num(lists.here.length, 0)})` },
    { value: 'wait', label: `لم يحضروا (${num(lists.wait.length, 0)})` },
    { value: 'away', label: `غياب وبعذر (${num(lists.away.length, 0)})` },
    ...(lists.guests.length ? [{ value: 'guests', label: `ضيوف (${num(lists.guests.length, 0)})` }] : []),
  ];
  const empty = { here: 'لم يحضر أحد بعد.', wait: closed ? 'لا يوجد من لم يحضر.' : 'حضر كل المتوقعين.', away: 'لا يوجد غياب مسجَّل.', guests: 'لا ضيوف.' }[activeTab];

  return html`<div class=${`ses ${closed ? 'closed' : ''}`}>
    <div class="ses-top">
      <header class="ses-head">
        <${Button} variant="quiet" iconOnly icon="back" aria-label="رجوع إلى اليوم" onClick=${leave} />
        <div class="ses-title">
          <div class="ses-gname ellipsis">${session.group_name}</div>
          <div class="small muted ellipsis">${timeRange(session.start_time, session.end_time)}${session.center_name ? ` — ${session.center_name}` : ''}</div>
        </div>
        <${Badge} kind=${st.kind}>${st.label}<//>
        <div class="ses-count" role="status" aria-label=${`حضر ${hereN} من ${expectedN}`}><b class="num">${num(hereN, 0)}</b><span class="num">من ${num(expectedN, 0)}</span></div>
        <${Button} variant="quiet" iconOnly icon="dots-v" aria-label="إجراءات الحصة" onClick=${menu} />
      </header>
      ${(!online || qCount > 0) && html`<div class=${`ses-sync ${online ? 'sending' : 'off'}`} role="status">
        <${Icon} name=${online ? 'refresh' : 'wifi-off'} size=${18} />
        <span class="grow">${!online
          ? (qCount > 0 ? `بلا اتصال — ${num(qCount, 0)} ${qCount === 1 ? 'عملية محفوظة' : 'عمليات محفوظة'} على الجهاز وستُرسل تلقائيًا.` : 'بلا اتصال — يستمر التسجيل وتُحفظ العمليات على الجهاز.')
          : `${num(qCount, 0)} ${qCount === 1 ? 'عملية بانتظار الإرسال' : 'عمليات بانتظار الإرسال'}.`}</span>
        ${online && qCount > 0 && html`<button type="button" class="btn quiet sm" onClick=${() => queue.flush()}>أرسل الآن</button>`}
      </div>`}
      ${open && html`<div class="ses-scanbar">
        <div class="ses-scanrow">
          <input ref=${inputRef} class="input big ses-input" dir="auto" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"
            aria-label="امسح الكارت أو اكتب الكود أو الاسم" placeholder="امسح الكارت أو اكتب الكود أو الاسم" value=${text}
            onInput=${(e) => onText(e.target.value)} onKeyDown=${onKey} onBlur=${onBlur} />
          ${touch && html`<${Button} variant="ghost" iconOnly icon="keyboard" aria-label="الكتابة" onClick=${() => inputRef.current && inputRef.current.focus()} />`}
          ${cameraAvailable() && html`<${Button} variant=${camOn ? 'primary' : 'ghost'} iconOnly icon="camera" aria-label=${camOn ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا'} aria-pressed=${camOn} onClick=${toggleCam} />`}
        </div>
        ${all.length > 0 && html`<ul class="ses-sugg" role="listbox" aria-label="اقتراحات الأسماء">
          ${all.map((s, i) => html`<li key=${s.id} role="option" aria-selected=${i === idx}><button type="button" class=${`ses-sg ${i === idx ? 'on' : ''}`} onMouseDown=${(e) => e.preventDefault()} onClick=${() => pick(s)}>
            <span class="grow ellipsis">${s.name}</span><span class="small muted num ltr">${s.code}</span>${s.here && html`<${Badge} kind="ok">حاضر<//>`}${s.remote && html`<${Badge}>مجموعة أخرى<//>`}</button></li>`)}
        </ul>`}
      </div>`}
    </div>

    <div class="ses-body">
      <section class="ses-main" aria-label="نتيجة المسح">
        ${open && camOn && cameraAvailable() && html`<${CameraPanel} onClose=${toggleCam} onCode=${(raw) => checkin({ code: codeFromQR(raw), method: 'qr' })} />`}
        ${closed && html`<${ClosedBanner} s=${session} rows=${rows} onReopen=${reopenSession} onMessage=${messageAbsent} />`}
        ${t ? html`<${Ticket} t=${t} ctx=${tctx} />` : closed ? null : html`<${Idle} />`}
        ${!t && last && html`<${LastLine} l=${last} onCollect=${last.owes && last.student ? () => collect({ student_id: last.student.id, name: last.student.name, code: last.student.code, balance: last.balance }) : null} />`}
        ${undoTop && html`<button type="button" class="ses-undo" onClick=${undo}><${Icon} name="undo" size=${20} /><span class="grow ellipsis">تراجع: ${undoTop}</span><kbd class="kbd">U</kbd></button>`}
        ${open && html`<button type="button" class="ses-nhw" onClick=${editNextHomework}><${Icon} name="book" size=${18} /><span class="grow ellipsis">${session.next_homework ? `واجب الحصة القادمة: ${session.next_homework}` : 'أضف واجب الحصة القادمة'}</span><${Icon} name="edit" size=${16} /></button>`}
        ${open && html`<div class="ses-keys small muted" aria-hidden="true"><span><kbd class="kbd">Enter</kbd> تسجيل</span><span><kbd class="kbd">1</kbd><kbd class="kbd">2</kbd><kbd class="kbd">3</kbd> ثم Enter للواجب</span><span><kbd class="kbd">C</kbd> تحصيل</span><span><kbd class="kbd">U</kbd> تراجع</span><span><kbd class="kbd">/</kbd> الكتابة</span></div>`}
      </section>

      <section class="ses-side" aria-label="قوائم الحصة">
        <${Tabs} value=${activeTab} onValue=${(v) => { setTab(v); setFilter(''); }} tabs=${tabs} />
        <div class="ses-filter"><${SearchBox} value=${filter} onValue=${setFilter} placeholder="تصفية القائمة بالاسم أو الكود" aria-label="تصفية القائمة" /></div>
        ${shown.length === 0 ? html`<div class="ses-empty small muted">${filter ? 'لا نتائج مطابقة.' : empty}</div>`
          : html`<div class="card"><div class="list">${shown.map((r) => html`<${RosterRow} key=${r.student_id || r.code} r=${r} onOpen=${openRow} onExcuse=${excuse} closed=${closed} />`)}</div></div>`}
      </section>
    </div>
  </div>`;
}
