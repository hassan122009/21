// رسوم بيانية خفيفة بلا مكتبات (HTML/CSS فقط): أعمدة مكدّسة أو مفردة، وشريط نسبة.
// الألوان من متغيرات التصميم، وكل رسم له وصف نصي وتلميح على كل عمود فلا يعتمد المعنى على اللون وحده.
import { html } from './kit.js';
import { num } from './fmt.js';

// rows: [{ label, segs:[{ v, kind }], title }]    kind ∈ ok | bad | warn | brand | mute
// legend: [{ kind, label }] مفتاح الرسم (يظهر فقط إن وُجد أكثر من نوع)
export function BarChart({ rows, label, height = 132, fmt = (v) => num(v, 0), values = true, legend }) {
  const totals = rows.map((r) => r.segs.reduce((s, x) => s + (Number(x.v) || 0), 0));
  const max = Math.max(1, ...totals);
  const dense = rows.length > 14;
  const every = Math.max(1, Math.ceil(rows.length / 7));
  return html`<figure class="ch">
    <div class="ch-plot" role="img" aria-label=${label} style=${{ height: `${height}px` }}>
      ${rows.map((r, i) => html`<div class="ch-col" key=${i} title=${r.title || `${r.label}: ${fmt(totals[i])}`}>
        ${values && !dense && totals[i] > 0 && html`<span class="ch-val num">${fmt(totals[i])}</span>`}
        <div class="ch-stack" style=${{ height: `${(totals[i] / max) * 100}%` }}>
          ${r.segs.filter((s) => Number(s.v) > 0).map((s, j) => html`<i key=${j} class=${`k-${s.kind || 'brand'}`} style=${{ flexGrow: Number(s.v) }}></i>`)}
        </div>
      </div>`)}
    </div>
    <div class="ch-axis" aria-hidden="true">${rows.map((r, i) => html`<span key=${i} class="num">${!dense || i % every === 0 ? r.label : ''}</span>`)}</div>
    ${legend && legend.length > 1 && html`<figcaption class="ch-legend">${legend.map((l) => html`<span key=${l.kind}><i class=${`k-${l.kind}`}></i>${l.label}</span>`)}</figcaption>`}
  </figure>`;
}

// شريط نسبة (0–100) مع لون حسب الدلالة
export const pctKind = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? '' : Number(v) >= 75 ? 'ok' : Number(v) >= 50 ? 'warn' : 'bad');
export function Meter({ value, kind, label }) {
  const has = value !== null && value !== undefined && !Number.isNaN(Number(value));
  const v = has ? Math.max(0, Math.min(100, Number(value))) : 0;
  const k = kind === undefined ? pctKind(value) : kind;
  return html`<span class=${`mt ${k}`} role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${has ? Math.round(v) : undefined} aria-label=${label || undefined}>
    <i style=${{ inlineSize: `${v}%` }}></i></span>`;
}
