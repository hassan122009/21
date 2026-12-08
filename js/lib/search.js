// البحث الموحّد: اسم / كود / أي رقم هاتف (طالب أو أب أو أم). يُفتح من شريط البحث العلوي في كل الشاشات.
import { html, useState, useEffect, useRef } from './kit.js';
import { rpc } from './api.js';
import { openSheet, Icon, Avatar, Badge, Empty, Spinner, Button, useDebounced } from './ui.js';
import { navigate } from './router.js';
import { toLatin, money } from './fmt.js';

const STATUS = { paused: 'موقوف', withdrawn: 'منسحب', graduated: 'متخرّج' };

function SearchSheet({ close, initial = '' }) {
  const [q, setQ] = useState(initial);
  const dq = useDebounced(q, 220);
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const seq = useRef(0);
  const term = toLatin(dq).trim();
  const ok = /^\d+$/.test(term) ? term.length >= 3 : term.length >= 2;

  useEffect(() => {
    if (!ok) { setRes(null); setErr(null); return; }
    const id = ++seq.current;
    setBusy(true);
    rpc('search_students', { p_q: term, p_limit: 30 })
      .then((r) => { if (id === seq.current) { setRes(r); setErr(null); } })
      .catch((e) => { if (id === seq.current) setErr(e); })
      .finally(() => { if (id === seq.current) setBusy(false); });
  }, [term]);

  const open = (s) => { close(); navigate(`/students/${s.id}`); };
  const onKey = (e) => {
    if (e.key === 'Enter' && res && res.length) {
      const exact = res.filter((r) => r.matched === 'code' && r.code === toLatin(q).trim());
      open(exact.length === 1 ? exact[0] : res[0]);
    }
  };
  return html`<div class="sheet-body" style="padding-top:12px">
    <div class="row" style="margin-bottom:12px">
      <div class="search-box grow"><${Icon} name="search" size=${20} />
        <input class="input" autofocus type="search" enterkeyhint="search" placeholder="اسم الطالب، كوده، أو رقم هاتف" value=${q} onInput=${(e) => setQ(e.target.value)} onKeyDown=${onKey} aria-label="بحث عن طالب" /></div>
      <${Button} variant="quiet" onClick=${() => close()}>إغلاق<//>
    </div>
    ${!ok && html`<${Empty} icon="search" title="ابحث عن أي طالب" hint="اكتب جزءًا من الاسم، أو كود الكارت، أو أي رقم هاتف مسجّل (الطالب أو الأب أو الأم)." />`}
    ${ok && busy && !res && html`<div class="loading-center"><${Spinner} /></div>`}
    ${err && html`<div class="callout bad"><${Icon} name="alert" />${err.message}</div>`}
    ${ok && res && res.length === 0 && html`<${Empty} icon="user" title="لا توجد نتائج" hint="تأكد من الكتابة، أو سجّل الطالب كطالب جديد."
        action=${html`<${Button} variant="primary" icon="user-plus" onClick=${() => { close(); navigate('/students/new', { query: { name: /^\d+$/.test(term) ? '' : term } }); }}>تسجيل طالب جديد<//>`} />`}
    ${res && res.length > 0 && html`<div class="card"><div class="list">${res.map((s) => html`
      <button type="button" class="item tap" key=${s.id} onClick=${() => open(s)}>
        <${Avatar} name=${s.name} />
        <div class="item-main"><div class="item-title">${s.name}</div>
          <div class="item-sub"><span class="num ltr">${s.code}</span>${s.groups ? ` · ${s.groups}` : ''}${s.center_name ? ` · ${s.center_name}` : ''}</div></div>
        <div class="item-end">${STATUS[s.status] && html`<${Badge}>${STATUS[s.status]}<//>`}
          ${Number(s.balance) > 0 && html`<${Badge} kind="bad">عليه ${money(s.balance)}<//>`}</div>
      </button>`)}</div></div>`}
  </div>`;
}
export function openSearch(initial = '') {
  return openSheet(SearchSheet, { title: false, size: 'lg', props: { initial } });
}
