/* 构建 Web 交付产物：index.html + js/ → www/，校验文件齐全 */
import { cpSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const src = [join(root, 'index.html'), join(root, 'js')];
const dst = join(root, 'www');

mkdirSync(join(dst, 'js'), { recursive: true });
cpSync(src[0], join(dst, 'index.html'));
cpSync(src[1], join(dst, 'js'), { recursive: true });

/* 校验：必需文件齐全且非空 */
const required = ['index.html', 'js/config.js', 'js/data.js', 'js/engine.js', 'js/sensors.js',
  'js/voice.js', 'js/chat.js', 'js/photo.js', 'js/ui.js', 'js/main.js'];
let ok = true;
for (const f of required) {
  const p = join(dst, f);
  const good = existsSync(p) && statSync(p).size > 100;
  if (!good) { console.error('缺失或过小: ' + f); ok = false; }
}
if (!ok) process.exit(1);
const total = required.reduce((s, f) => s + statSync(join(dst, f)).size, 0);
console.log('www/ 就绪: ' + required.length + ' 个文件, ' + (total / 1024).toFixed(0) + ' KB');
