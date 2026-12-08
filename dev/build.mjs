// يولّد sw.js: رقم الإصدار (VERSION) من محتوى الملفات + قائمة التخزين المسبق (PRECACHE).
// شغّله بعد أي تعديل على الملفات وقبل الرفع:   node dev/build.mjs
// (تغيّر VERSION يجعل الأجهزة تنزّل النسخة الجديدة وتحذف القديمة.)
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP_DIRS = new Set(['dev', 'node_modules', '.git', 'docs']);
const SKIP_FILES = new Set(['sw.js', 'config.js', '.nojekyll']);
const KEEP = /\.(html|css|js|json|webmanifest|svg|png|woff2?|ico)$/i;

function walk(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) walk(full, out); continue; }
    const rel = relative(ROOT, full).split(sep).join('/');
    if (!SKIP_FILES.has(rel) && KEEP.test(rel)) out.push(rel);
  }
  return out;
}

const files = walk(ROOT).sort();
const precache = ['./', ...files, 'config.js'];
const h = createHash('sha256');
for (const f of [...files, 'config.js']) { h.update(f); h.update('\0'); h.update(readFileSync(join(ROOT, f))); h.update('\0'); }
const version = `tp-${h.digest('hex').slice(0, 10)}`;

const swPath = join(ROOT, 'sw.js');
let sw = readFileSync(swPath, 'utf8');
if (!/const VERSION = '[^']*';/.test(sw) || !/const PRECACHE = \[.*\];/.test(sw)) throw new Error('sw.js: لم أجد سطري VERSION و PRECACHE');
sw = sw.replace(/const VERSION = '[^']*';/, `const VERSION = '${version}';`).replace(/const PRECACHE = \[.*\];/, `const PRECACHE = ${JSON.stringify(precache)};`);
writeFileSync(swPath, sw);
console.log(`sw.js ← ${version} · ${precache.length} ملفًا`);
