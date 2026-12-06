/* 构建 Web 交付产物：index.html + js/ + Capacitor 插件桥 → www/，校验文件齐全 */
import { cpSync, mkdirSync, existsSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const src = [join(root, 'index.html'), join(root, 'js')];
const dst = join(root, 'www');

mkdirSync(join(dst, 'js'), { recursive: true });
mkdirSync(join(dst, 'vendor'), { recursive: true });
cpSync(src[0], join(dst, 'index.html'));
cpSync(src[1], join(dst, 'js'), { recursive: true });

/* Capacitor 插件桥：npm 装过则拷贝其 UMD 产物；未装则写空占位（脚本标签不 404）。
 * 浏览器端 isNativePlatform()=false → provider 链自动回退 web/sim，无副作用。 */
const vendor = [
  ['@capacitor/core/dist/capacitor.js', 'capacitor.js'],
  ['@capacitor/geolocation/dist/plugin.js', 'cap-geolocation.js'],
  ['@capacitor-community/bluetooth-le/dist/plugin.js', 'cap-ble.js']
];
for (const [from, to] of vendor) {
  const abs = join(root, 'node_modules', from);
  const out = join(dst, 'vendor', to);
  if (existsSync(abs)) cpSync(abs, out);
  else writeFileSync(out, '/* ' + from + ' 未安装（npm install 后由 build 拷贝） */\n');
}

/* 校验：必需文件齐全且非空 */
const required = ['index.html', 'js/config.js', 'js/data.js', 'js/engine.js', 'js/sensors.js',
  'js/voice.js', 'js/chat.js', 'js/photo.js', 'js/ui.js', 'js/main.js', 'js/gpx.js'];
let ok = true;
for (const f of required) {
  const p = join(dst, f);
  const good = existsSync(p) && statSync(p).size > 100;
  if (!good) { console.error('缺失或过小: ' + f); ok = false; }
}
/* 桥脚本引用必须真实存在（index.html 里的 <script> 会加载它们） */
for (const [, to] of vendor) {
  const p = join(dst, 'vendor', to);
  if (!existsSync(p) || statSync(p).size < 10) { console.error('vendor 缺失: ' + to); ok = false; }
}
if (!ok) process.exit(1);
const total = required.reduce((s, f) => s + statSync(join(dst, f)).size, 0)
  + readFileSync(join(dst, 'index.html')).length;
console.log('www/ 就绪: ' + required.length + ' 个文件 + vendor 桥, ' + (total / 1024).toFixed(0) + ' KB');
