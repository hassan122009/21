// نتيجة التقييم: المتوسط والأعلى والأدنى والتوزيع والترتيب، ومن لم يمتحن، وإرسال الدرجات لأولياء الأمور وطباعة الكشف.
import { html, useMemo } from '../lib/kit.js';
import { PageHead, Button, Badge, Stat, Empty, ErrorBox, SkeletonList, Icon, useAsync, useLiveRefresh } from '../lib/ui.js';
import { rpc } from '../lib/api.js';
import { useApp } from '../lib/store.js';
import { href, navigate } from '../lib/router.js';
import { openSendQueue } from '../lib/messages.js';
import { num, pct, dateShort, dateNum } from '../lib/fmt.js';
import { ASSESS_KIND } from '../lib/labels.js';

// شرائح التوزيع بنسبة الدرجة من الكلية
const BANDS = [
  { key: 'a', label: '90% فأكثر', test: (p) => p >= 90 },
  { key: 'b', label: 'من 75% إلى أقل من 90%', test: (p) => p >= 75 && p < 90 },
  { key: 'c', label: 'من 50% إلى أقل من 75%', test: (p) => p >= 50 && p < 75 },
  { key: 'd', label: 'أقل من 50%', test: (p) => p < 50 },
];

function Distribution({ ranking }) {
  const bands = BANDS.map((b) => ({ ...b, n: ranking.filter((r) => b.test(Number(r.pct))).length }));
  const max = Math.max(1, ...bands.map((b) => b.n));
  return html`<div class="grd-dist" role="group" aria-label="توزيع الدرجات">
    ${bands.map((b) => html`<div class=${`grd-dist-row ${b.key}`} key=${b.key}>
      <span class="grd-dist-l">${b.label}</span>
      <span class="grd-dist-bar"><i style=${{ inlineSize: `${(b.n / max) * 100}%` }}></i></span>
      <b class="num grd-dist-n">${b.n}</b>
    </div>`)}
  </div>`;
}

export default function GradeResults({ params }) {
  const id = params.id;
  const orgName = useApp((s) => s.me && s.me.org && s.me.org.name) || '';
  const { data, error, loading, reload, refresh } = useAsync(() => rpc('assessment_results', { p_assessment_id: id }), [id]);
  useLiveRefresh(refresh, { tables: ['scores'] });

  const a = data && data.assessment;
  const stats = (data && data.stats) || {};
  const ranking = (data && data.ranking) || [];
  const missing = (data && data.missing) || [];
  const total = a ? Number(a.total) : 0;
  const passRate = useMemo(() => (ranking.length ? Math.round((ranking.filter((r) => Number(r.pct) >= 50).length / ranking.length) * 100) : null), [data]);

  if (loading) return html`<div class="page"><${PageHead} title="النتيجة" back backTo="/grades" /><${SkeletonList} rows=${6} /></div>`;
  if (error) return html`<div class="page"><${PageHead} title="النتيجة" back backTo="/grades" /><${ErrorBox} error=${error} onRetry=${reload} /></div>`;

  const sendAll = () => openSendQueue({ kind: 'grade', ref: id, studentIds: ranking.map((r) => r.student_id), title: 'إرسال الدرجات لأولياء الأمور' });
  const sendOne = (r) => openSendQueue({ kind: 'grade', ref: id, studentIds: [r.student_id], title: `درجة ${r.name}` });
  const absentN = missing.filter((m) => m.absent).length;

  return html`<div class="page wide grd-results">
    <${PageHead} title=${a.title} back backTo="/grades" sub=${html`${a.group_name} — ${dateShort(a.held_on)} — ${ASSESS_KIND[a.kind]} من <span class="num">${num(total)}</span>`} />

    ${ranking.length === 0 ? html`<${Empty} icon="grades" title="لم تُرصد درجات بعد" hint="افتح ورقة الرصد واكتب درجات الطلاب، وستظهر هنا النتيجة والترتيب فورًا."
        action=${html`<${Button} variant="primary" icon="edit" onClick=${() => navigate(`/grades/${id}`)}>فتح ورقة الرصد<//>`} />`
      : html`
      <div class="grd-stats">
        <${Stat} label="المتوسط" value=${html`<span class="num">${num(stats.avg)}</span>`} sub=${`${pct(stats.avg_pct)} من الدرجة الكلية`} />
        <${Stat} label="الأعلى" value=${html`<span class="num">${num(stats.max)}</span>`} kind="ok" />
        <${Stat} label="الأدنى" value=${html`<span class="num">${num(stats.min)}</span>`} kind=${Number(stats.min) < total * 0.5 ? 'bad' : ''} />
        <${Stat} label="عدد من امتحن" value=${html`<span class="num">${num(stats.count, 0)}</span>`} sub=${passRate === null ? '' : `${passRate}% حصلوا على 50% فأكثر`} />
      </div>

      <div class="grd-actions no-print">
        <${Button} variant="primary" icon="send" onClick=${sendAll}>إرسال الدرجات لأولياء الأمور (${num(ranking.length, 0)})<//>
        <${Button} variant="ghost" icon="print" onClick=${() => window.print()}>طباعة الكشف<//>
        <${Button} variant="ghost" icon="edit" onClick=${() => navigate(`/grades/${id}`)}>ورقة الرصد<//>
      </div>

      <div class="grd-cols">
        <section class="no-print">
          <h2 class="section-title"><span>الترتيب</span><span class="tiny faint num">${ranking.length}</span></h2>
          <div class="card"><div class="list">
            ${ranking.map((r) => html`<div class=${`grd-rank ${r.rank <= 3 ? 'top' : ''}`} key=${r.student_id}>
              <span class="grd-rk num" aria-label=${`الترتيب ${r.rank}`}>${r.rank}</span>
              <a class="grd-rname" href=${href(`/students/${r.student_id}`)}><span class="strong">${r.name}</span><span class="small muted num ltr">${r.code}</span></a>
              <span class="grd-rscore"><span class="grd-rs1 num"><b>${num(r.score)}</b><span class="muted"> / ${num(total)}</span></span>
                <span class="grd-rpct num">${pct(r.pct)}</span></span>
              <button type="button" class="btn quiet icon sm" aria-label=${`إرسال درجة ${r.name}`} onClick=${() => sendOne(r)}><${Icon} name="chat" size=${20} /></button>
            </div>`)}
          </div></div>
        </section>

        <aside class="no-print stack">
          <section>
            <h2 class="section-title"><span>توزيع الدرجات</span></h2>
            <div class="card pad"><${Distribution} ranking=${ranking} /></div>
          </section>
          ${missing.length > 0 && html`<section>
            <h2 class="section-title"><span>لم يمتحن / غائب</span><span class="tiny faint num">${missing.length}</span></h2>
            <div class="card"><div class="list">
              ${missing.map((m) => html`<a class="item tap" key=${m.student_id} href=${href(`/students/${m.student_id}`)}>
                <div class="item-main"><div class="item-title">${m.name}</div><div class="item-sub num ltr">${m.code}</div></div>
                <div class="item-end"><${Badge} kind=${m.absent ? 'warn' : ''}>${m.absent ? 'غائب' : 'لم يُرصد'}<//></div>
              </a>`)}
            </div></div>
            ${absentN > 0 && html`<div class="tiny faint" style="padding:6px 4px">الغائبون لا يدخلون في المتوسط ولا في الترتيب.</div>`}
          </section>`}
        </aside>
      </div>

      <section class="print-only grd-print">
        <h1 class="grd-print-h">${orgName}</h1>
        <h2 class="grd-print-t">${a.title} — ${ASSESS_KIND[a.kind]}</h2>
        <div class="grd-print-m">${a.group_name} — ${dateNum(a.held_on)} — الدرجة الكلية ${num(total)} — المتوسط ${num(stats.avg)} — عدد من امتحن ${num(stats.count, 0)}</div>
        <table class="tbl">
          <thead><tr><th>الترتيب</th><th>الاسم</th><th>الكود</th><th class="num-col">الدرجة</th><th class="num-col">النسبة</th></tr></thead>
          <tbody>${ranking.map((r) => html`<tr key=${r.student_id}><td class="num">${r.rank}</td><td>${r.name}</td><td class="num ltr">${r.code}</td><td class="num-col">${num(r.score)}</td><td class="num-col">${pct(r.pct)}</td></tr>`)}</tbody>
        </table>
        ${missing.length > 0 && html`<h3 class="grd-print-t2">لم يمتحن / غائب (${num(missing.length, 0)})</h3>
          <div class="grd-print-miss">${missing.map((m) => `${m.name}${m.absent ? ' (غائب)' : ''}`).join(' — ')}</div>`}
      </section>`}
  </div>`;
}
