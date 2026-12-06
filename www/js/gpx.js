/* ============================================================
 * 旅伴 (lvban) — GPX 导入层：纯文本解析，无 DOM / 无 I/O
 * 输入 GPX 文本 → 输出与 DATA.ROUTES 同构的路线对象（或 ok:false + reason）。
 * 单一正则解析器（浏览器 / Node 行为一致），经 node:test 断言。
 * ============================================================ */
(function (root, factory) {
  var mod = factory(
    typeof module === 'object' && module.exports ? require('./engine.js') : root.LB.Engine,
    typeof module === 'object' && module.exports ? require('./config.js') : root.LB.CONFIG);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.LB = root.LB || {}; root.LB.GPX = mod; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Engine, CONFIG) {
  'use strict';

  var MAX_POINTS = 500;   // 抽稀上限：保证 offrouteState/gradeAt 每帧 O(n) 可承受
  var MAX_NAME = 30;

  /* djb2：内容→稳定 id（同一文件重复导入可去重） */
  function hash(s) {
    var h = 5381, i;
    for (i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }

  /* 从属性串里取数值属性（容忍 lat/lon 顺序、单双引号、lon/lng 两种写法） */
  function numAttr(attrs, name) {
    var m = attrs.match(new RegExp(name + '\\s*=\\s*"([^"]+)"', 'i')) ||
            attrs.match(new RegExp(name + '\\s*=\\s*\'([^\']+)\'', 'i'));
    return m ? parseFloat(m[1]) : NaN;
  }

  function validLatLng(lat, lng) {
    return isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  }

  /* 首段（<metadata> 等）里的路线名；GPX 轨迹点本身不带 <name> */
  function headName(head) {
    var m = head.match(/<name\s*>([^<]+)<\/name\s*>/i);
    if (!m) return null;
    return m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
  }

  function cleanName(s, fallback) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    if (!s) return fallback;
    return s.length > MAX_NAME ? s.slice(0, MAX_NAME) + '…' : s;
  }

  /* 均匀抽稀到 ≤ MAX_POINTS（保留首尾） */
  function thin(points) {
    if (points.length <= MAX_POINTS) return points;
    var out = [], i;
    var step = (points.length - 1) / (MAX_POINTS - 1);
    var last = -1;
    for (i = 0; i < points.length; i++) {
      var t = Math.round(i / step);
      if (t !== last) { out.push(points[i]); last = t; }
    }
    /* 尾桶取的是桶内首点，强制保留真实终点（点数不变，仍 ≤ MAX） */
    if (out.length && out[out.length - 1] !== points[points.length - 1]) {
      out[out.length - 1] = points[points.length - 1];
    }
    return out;
  }

  /* ============ 主入口：文本 → {ok:true, route} | {ok:false, reason} ============ */
  function parseGpx(xml, opts) {
    opts = opts || {};
    var src = String(xml || '');
    var re = /<(trkpt|rtept)\b([^>]*)>/gi;
    var m, kind = null, raw = 0, points = [], firstIdx = -1;

    while ((m = re.exec(src))) {
      if (firstIdx < 0) firstIdx = m.index;
      if (!kind) kind = m[1];
      if (m[1] !== kind) continue;   /* 同文件两种点混存时只用先出现的那种 */
      raw++;
      var lat = numAttr(m[2], 'lat');
      var lng = numAttr(m[2], 'lon');
      if (isNaN(lng)) lng = numAttr(m[2], 'lng');
      if (!validLatLng(lat, lng)) continue;
      var chunk = src.slice(re.lastIndex, re.lastIndex + 300);
      var em = chunk.match(/<ele\s*>(-?[0-9.]+)<\/ele\s*>/i);
      points.push({ lat: lat, lng: lng, el: em ? parseFloat(em[1]) : 0 });
    }

    if (raw === 0) return { ok: false, reason: 'gpx_empty' };
    if (points.length === 0) return { ok: false, reason: 'gpx_bad_coords' };
    if (points.length < 2) return { ok: false, reason: 'gpx_few_points' };

    var thinned = thin(points);
    var km = 0, climb = 0, i;
    for (i = 1; i < thinned.length; i++) {
      km += Engine.haversine(thinned[i - 1], thinned[i]);
      var d = thinned[i].el - thinned[i - 1].el;
      if (d > 0) climb += d;
    }
    var estKm = Math.round(km / 100) / 10;   // 一位小数（与内置路线一致）
    var estMin = Math.max(5, Math.round(km / (CONFIG.sim.walkMps * 60)));

    var name = cleanName(headName(src.slice(0, firstIdx)) || (opts.name || ''), '导入路线');
    var desc = 'GPX 导入 · ' + thinned.length + ' 个轨迹点' +
      (thinned.length < points.length ? '（已抽稀自 ' + points.length + ' 点）' : '');
    var id = 'gpx-' + hash(name + '|' + thinned.length + '|' +
      thinned[0].lat.toFixed(5) + '|' + thinned[0].lng.toFixed(5) + '|' + km.toFixed(2));

    var waypoints = thinned.map(function (p, j) {
      return {
        name: j === 0 ? '起点' : (j === thinned.length - 1 ? '终点' : '点' + (j + 1)),
        lat: p.lat, lng: p.lng,
        el: Math.round(p.el), tip: ''
      };
    });

    return {
      ok: true,
      route: {
        id: id, name: name, area: 'GPX 导入', desc: desc,
        estKm: estKm, estMin: estMin, climbM: Math.round(climb), kind: 'gpx',
        waypoints: waypoints
      }
    };
  }

  return { parseGpx: parseGpx, MAX_POINTS: MAX_POINTS, hash: hash, thin: thin };
});
