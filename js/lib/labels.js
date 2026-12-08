// مسميات عربية موحّدة لكل القيم الثابتة (حالات الحضور، الواجب، الطالب…) حتى تظهر بنفس الشكل في كل الشاشات.
// الاستخدام:  const a = ATT[row.status];  html`<${Badge} kind=${a.kind}>${a.label}<//>`
// kind ∈ ok | warn | bad | brand | mute  (يطابق أصناف .badge في app.css)
import { money } from './fmt.js';

export const ATT = {
  present: { label: 'حاضر', kind: 'ok' },
  late: { label: 'متأخر', kind: 'warn' },
  absent: { label: 'غائب', kind: 'bad' },
  excused: { label: 'بعذر', kind: 'brand' },
};
export const HW = {
  complete: { label: 'كامل', kind: 'ok', full: 'واجب كامل' },
  partial: { label: 'ناقص', kind: 'warn', full: 'واجب ناقص' },
  none: { label: 'مش معمول', kind: 'bad', full: 'واجب غير معمول' },
};
export const STUDENT_STATUS = {
  active: { label: 'نشط', kind: 'ok' },
  paused: { label: 'موقوف', kind: 'warn' },
  withdrawn: { label: 'منسحب', kind: 'mute' },
};
export const SESSION_STATUS = {
  open: { label: 'مفتوحة', kind: 'ok' },
  closed: { label: 'مغلقة', kind: 'mute' },
  cancelled: { label: 'ملغاة', kind: 'bad' },
};
export const SESSION_KIND = { regular: 'حصة', extra: 'حصة إضافية', makeup: 'حصة تعويضية' };
export const EXCEPTION_KIND = { cancel: 'إلغاء حصة', holiday: 'إجازة', move: 'نقل موعد', extra: 'حصة إضافية', makeup: 'حصة تعويضية' };
export const BILLING = {
  per_session: { label: 'بالحصة', hint: 'يُحسب مستحق كل حصة عند الحضور' },
  monthly: { label: 'اشتراك شهري', hint: 'مبلغ ثابت كل شهر عند أول حضور' },
  package: { label: 'باقة حصص', hint: 'عدد حصص بسعر واحد، وتتجدد عند انتهائها' },
};
export const ASSESS_KIND = { exam: 'امتحان', homework: 'واجب بدرجة' };
export const MSG_KIND = {
  welcome: 'ترحيب بالتسجيل', absent: 'غياب', late_payment: 'تأخر دفع', grade: 'درجة امتحان',
  monthly: 'تقرير شهري', schedule_change: 'تغيير موعد', homework: 'واجب الحصة القادمة', custom: 'رسالة مخصصة',
};
export const PAY_METHOD = { cash: 'نقدًا', transfer: 'تحويل', other: 'أخرى' };
export const CHARGE_KIND = { session: 'حصة', monthly: 'اشتراك شهري', package: 'باقة', extra: 'مصروفات إضافية', adjustment: 'تسوية' };
export const CARD_STATUS = { new: { label: 'جديد', kind: 'brand' }, used: { label: 'مستخدم', kind: 'ok' }, void: { label: 'ملغى', kind: 'bad' } };
export const GUARDIAN = { father: 'الأب', mother: 'الأم', student: 'الطالب' };
export const ROLE = { owner: 'المعلم', assistant: 'مساعد' };

// حالة الحساب: الرصيد موجب = عليه مبلغ، صفر = مدفوع، سالب = له رصيد
export function balanceInfo(balance, cur) {
  const n = Number(balance) || 0;
  if (n > 0.004) return { kind: 'bad', owes: true, label: `عليه ${money(n, cur)}`, short: money(n, cur) };
  if (n < -0.004) return { kind: 'brand', owes: false, label: `له ${money(-n, cur)}`, short: money(-n, cur) };
  return { kind: 'ok', owes: false, label: 'مدفوع بالكامل', short: money(0, cur) };
}

export const label = (map, key, fallback = '—') => {
  const v = map[key];
  return v == null ? fallback : (typeof v === 'string' ? v : v.label);
};
