// خيارات الأصوات (تظهر في «المزيد» لكل المستخدمين وفي إعدادات المظهر للمعلم): نتيجة المسح، نقرة الضغط، صافرة التحذير والخطأ.
import { html, useState } from './kit.js';
import { Switch, Help, Button } from './ui.js';
import { isSoundOn, setSoundOn, isClickOn, setClickOn, isSirenOn, setSirenOn, siren, beep, unlockAudio } from './sound.js';

export function SoundPrefs() {
  const [, force] = useState(0);
  const upd = () => force((n) => n + 1);
  const row = (title, help, checked, onChange) => html`<div class="pref-row">
    <span class="pref-t">${title}<${Help} text=${help} /></span><${Switch} checked=${checked} onChange=${(v) => { onChange(v); upd(); }} /></div>`;
  return html`<div class="pref-list">
    ${row('أصوات نتيجة المسح', 'نغمة قصيرة عند تسجيل الحضور بنجاح، ونغمة تنبيه أو خطأ عند وجود ملاحظة على الطالب. إيقافها يوقف كل أصوات المنصة.', isSoundOn(), setSoundOn)}
    ${row('صوت النقر عند الضغط', 'نقرة خفيفة عند الضغط على الأزرار والتبويبات والبطاقات.', isClickOn(), setClickOn)}
    ${row('صافرة التحذير والخطأ', 'صافرة إنذار قوية تُسمع عند مسح كود فيه تحذير (مثل متأخرات) أو خطأ (كود غير صحيح أو مكرر)، حتى ينتبه المعلم والمساعد فورًا.', isSirenOn(), setSirenOn)}
    <div class="pref-try">
      <${Button} size="sm" variant="ghost" icon="volume" onClick=${() => { unlockAudio(); beep('ok'); }}>جرّب النغمة<//>
      <${Button} size="sm" variant="ghost" icon="alert" onClick=${() => { unlockAudio(); siren('warn'); }}>جرّب الصافرة<//>
    </div>
  </div>`;
}
