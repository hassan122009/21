// قسم «المساعدون»: قائمة الفريق، تعديل صلاحيات المساعد، الدعوات المعلّقة.
import { html, useState } from '../lib/kit.js';
import { Button, Field, Input, Switch, Chips, Callout, Item, Avatar, Badge, Empty, Icon, openSheet, confirmDialog, toast, showError } from '../lib/ui.js';
import { rpc, refreshConfig } from '../lib/api.js';
import { useApp } from '../lib/store.js';
import { dateNum } from '../lib/fmt.js';
import { InviteForm, InviteResult } from './set-forms.js';

function scopeText(st, centers) {
  if (st.role === 'owner') return 'كل السناتر';
  const names = (st.allowed_centers || []).map((id) => centers.find((c) => c.id === id)?.name).filter(Boolean);
  return names.length ? names.join('، ') : 'بلا سناتر — لن يرى أي بيانات';
}

function StaffForm({ staff, close }) {
  const centers = (useApp((s) => s.config?.centers) || []).filter((c) => c.active !== false);
  const [name, setName] = useState(staff.name || '');
  const [sel, setSel] = useState(staff.allowed_centers || []);
  const [collect, setCollect] = useState(!!staff.can_collect);
  const [active, setActive] = useState(staff.active !== false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (name.trim().length < 2) { setErr('اكتب اسم المساعد.'); return; }
    setBusy(true);
    try {
      await rpc('update_staff', { p_staff_id: staff.id, p: { name: name.trim(), can_collect: collect, active, allowed_centers: sel } });
      await refreshConfig();
      toast.ok('تم الحفظ');
      close(true);
    } catch (e) { showError(e); } finally { setBusy(false); }
  };
  return html`<div class="sheet-body stack">
      <${Field} label="اسم المساعد" required error=${err}><${Input} value=${name} onValue=${(v) => { setName(v); setErr(''); }} autofocus /><//>
      <${Field} label="يشتغل في أي سناتر؟" group>
        <${Chips} multiple value=${sel} onValue=${setSel} options=${centers.map((c) => ({ value: c.id, label: c.name }))} />
      <//>
      ${sel.length === 0 && html`<${Callout} kind="warn">لم تختر أي سنتر — المساعد لن يرى أي بيانات.<//>`}
      <${Switch} checked=${collect} onChange=${setCollect} label="يقدر يحصّل مبالغ من الطلاب" />
      <${Switch} checked=${active} onChange=${setActive} label="الحساب شغّال (لو أوقفته لن يستطيع الدخول)" />
    </div>
    <div class="sheet-foot"><${Button} variant="ghost" onClick=${() => close(undefined)}>إلغاء<//><${Button} variant="primary" busy=${busy} onClick=${save}>حفظ<//></div>`;
}

// عرض دعوة معلّقة: الكود + المشاركة + إلغاء
export function InviteView({ invite, close }) {
  const revoke = async () => {
    if (!(await confirmDialog({ title: 'إلغاء الدعوة؟', message: 'لن يعمل هذا الكود بعد الآن.', confirmText: 'إلغاء الدعوة', cancelText: 'رجوع', danger: true }))) return;
    try { await rpc('revoke_invite', { p_id: invite.id }); await refreshConfig(); toast.ok('تم إلغاء الدعوة'); close(true); } catch (e) { showError(e); }
  };
  return html`<div class="sheet-body"><${InviteResult} code=${invite.code} expires_at=${invite.expires_at} name=${invite.name || ''} /></div>
    <div class="sheet-foot"><${Button} variant="quiet" class="t-bad" icon="trash" onClick=${revoke}>إلغاء الدعوة<//><span class="grow"></span><${Button} variant="primary" onClick=${() => close(undefined)}>تم<//></div>`;
}

export function StaffSection() {
  const config = useApp((s) => s.config) || {};
  const centers = config.centers || [];
  const staff = config.staff || [];
  const invites = config.invites || [];
  const invite = () => openSheet(InviteForm, { title: 'دعوة مساعد' });
  const edit = (st) => openSheet(StaffForm, { title: 'بيانات المساعد', props: { staff: st } });
  const view = (inv) => openSheet(InviteView, { title: 'دعوة مساعد', props: { invite: inv } });

  return html`<div class="stack-lg">
    <${Callout}>المساعد يسجّل الحضور والواجب ويرى طلاب سناتره فقط. التحصيل بصلاحية منك. الإعدادات والكروت والتقارير المالية وتصدير البيانات للمعلم فقط.<//>

    <div class="stack-sm">
      <div class="section-title">الفريق</div>
      <div class="card"><div class="list">
        ${staff.map((s) => {
          const owner = s.role === 'owner';
          return html`<${Item} key=${s.id} lead=${html`<${Avatar} name=${s.name} />`} title=${s.name} sub=${scopeText(s, centers)}
            end=${html`${s.active === false && html`<${Badge} kind="bad">موقوف<//>`}${owner ? html`<${Badge} kind="brand">المعلم<//>` : s.can_collect ? html`<${Badge} kind="ok">يحصّل<//>` : html`<${Badge} kind="mute">بلا تحصيل<//>`}`}
            chev=${!owner} onClick=${owner ? undefined : () => edit(s)} />`;
        })}
      </div></div>
    </div>

    <div class="stack-sm">
      <div class="section-title">دعوات معلّقة</div>
      ${invites.length === 0
        ? html`<${Empty} icon="user-plus" title="لا توجد دعوات معلّقة" hint="أنشئ كود دعوة وأرسله للمساعد ليفتح حسابه ويدخل بالكود." action=${html`<${Button} variant="primary" icon="plus" onClick=${invite}>دعوة مساعد<//>`} />`
        : html`<div class="card"><div class="list">
            ${invites.map((inv) => html`<${Item} key=${inv.id} lead=${html`<span class="set-ico"><${Icon} name="key" size=${20} /></span>`} title=${inv.name || 'مساعد جديد'} sub=${`ينتهي ${dateNum(inv.expires_at)}`} chev onClick=${() => view(inv)}>
              <div class="set-code-sm" dir="ltr">${inv.code}</div><//>`)}
          </div></div>
          <div><${Button} variant="primary" icon="plus" onClick=${invite}>دعوة مساعد<//></div>`}
    </div>
  </div>`;
}
