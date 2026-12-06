/* ============================================================
 * 旅伴 (lvban) — 引擎层：纯逻辑，无 DOM / 无 localStorage / 无 Math.random
 * 所有可判定结论（体力、预警、休息点、偏航、方向、日落）都在这里，
 * 由 node:test 直接断言；UI 只负责呈现。
 * ============================================================ */
(function (root, factory) {
  var mod = factory(typeof module === 'object' && module.exports ? require('./config.js') : root.LB.CONFIG,
                    typeof module === 'object' && module.exports ? require('./data.js') : root.LB.DATA);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.LB = root.LB || {}; root.LB.Engine = mod; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (CONFIG, DATA) {
  'use strict';

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function smoothstep(lo, hi, x) {
    var t = clamp((x - lo) / (hi - lo), 0, 1);
    return t * t * (3 - 2 * t);
  }
  var R = 6371000; // 地球半径（米）

  /* ================= 地理 ================= */
  function rad(d) { return d * Math.PI / 180; }
  function deg(r) { return r * 180 / Math.PI; }

  function haversine(a, b) {
    var dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) *
            Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  /* 点 P 到线段 AB 的距离（米）；返回 {dist, t} */
  function distToSegment(p, a, b) {
    var lat1 = rad(a.lat), lng1 = rad(a.lng);
    var lat2 = rad(b.lat), lng2 = rad(b.lng);
    var latP = rad(p.lat), lngP = rad(p.lng);
    var dx = lng2 - lng1, dy = lat2 - lat1;
    if (dx === 0 && dy === 0) return { dist: haversine(p, a), t: 0 };
    var t = ((lngP - lng1) * dx + (latP - lat1) * dy) / (dx * dx + dy * dy);
    t = clamp(t, 0, 1);
    var latX = lat1 + t * dy, lngX = lng1 + t * dx;
    return { dist: haversine(p, { lat: deg(latX), lng: deg(lngX) }), t: t };
  }

  /* 初始方位角（度，0=N，顺时针） */
  function bearing(a, b) {
    var dLng = rad(b.lng - a.lng);
    var y = Math.sin(dLng) * Math.cos(rad(b.lat));
    var x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
            Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(dLng);
    return (deg(Math.atan2(y, x)) + 360) % 360;
  }

  /* 用户朝向 vs 路线方向：返回 {delta(-180..180), text} */
  function relativeHeading(userDeg, routeBearingDeg) {
    var d = ((routeBearingDeg - userDeg + 540) % 360) - 180;
    var text;
    if (Math.abs(d) <= 15) text = '方向正确，笔直走。';
    else if (d > 15 && d <= 100) text = '偏左了 ' + Math.round(Math.abs(d)) + '°，向右转一点。';
    else if (d < -15 && d >= -100) text = '偏右了 ' + Math.round(Math.abs(d)) + '°，向左转一点。';
    else if (Math.abs(d) > 100) text = '方向反了，掉头走。';
    return { delta: d, text: text };
  }

  function compassLabel(deg) {
    var dirs = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
    return dirs[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
  }

  /* ================= 路线 ================= */
  function routeStats(route) {
    var km = 0, climb = 0, i;
    for (i = 1; i < route.waypoints.length; i++) {
      km += haversine(route.waypoints[i - 1], route.waypoints[i]);
      var d = route.waypoints[i].el - route.waypoints[i - 1].el;
      if (d > 0) climb += d;
    }
    return { km: km / 1000, climb: climb };
  }

  /* 距路线最近距离 + 当前进度（米/索引） */
  function offrouteState(pos, route) {
    var best = Infinity, t = 0, seg = 0, i, r;
    for (i = 0; i < route.waypoints.length - 1; i++) {
      r = distToSegment(pos, route.waypoints[i], route.waypoints[i + 1]);
      if (r.dist < best) { best = r.dist; t = r.t; seg = i; }
    }
    var acc = 0;
    for (i = 0; i < seg; i++) acc += haversine(route.waypoints[i], route.waypoints[i + 1]);
    acc += t * haversine(route.waypoints[seg], route.waypoints[seg + 1]);
    return { offM: best, alongM: acc, seg: seg };
  }

  /* 下一个目标点：按路线投影进度取前方第一个路标（对跳点/回退都稳健，不依赖上一帧索引） */
  function nextWaypoint(route, wpIndex, pos, cfg) {
    var r = cfg.nav.waypointRadiusM;
    var along = offrouteState(pos, route).alongM + r;
    var acc = 0, i;
    for (i = 1; i < route.waypoints.length; i++) {
      acc += haversine(route.waypoints[i - 1], route.waypoints[i]);
      if (acc >= along) return i;
    }
    return route.waypoints.length - 1;
  }

  /* 距离提示（拐点方向文案在数据里，这里给距离） */
  function turnInfo(pos, wp, bearingToNext) {
    return { distM: haversine(pos, wp), bearingDeg: bearingToNext };
  }

  /* ================= 休息点规划 ================= */
  /* 规则表：公里 / 分钟 / 累计爬升，任一先到 → 在最近的带 rest 标记或中点路标处安排休息 */
  function planRest(route, cfg) {
    var km = 0, climb = 0, estMin = 0, i;
    var speed = cfg.sim.walkMps * 60; // 米/分钟
    var rests = [];
    for (i = 1; i < route.waypoints.length; i++) {
      var segKm = haversine(route.waypoints[i - 1], route.waypoints[i]) / 1000;
      var d = route.waypoints[i].el - route.waypoints[i - 1].el;
      km += segKm; if (d > 0) climb += d; estMin += (segKm * 1000) / speed;
      var reason = null;
      if (km >= cfg.rest.maxKm) reason = '已走 ' + km.toFixed(1) + ' km';
      else if (estMin >= cfg.rest.maxMin) reason = '已走 ' + Math.round(estMin) + ' 分钟';
      else if (climb >= cfg.rest.maxClimb) reason = '累计爬升 ' + climb + ' m';
      if (reason) {
        var wp = route.waypoints[i];
        rests.push({ wpIndex: i, name: wp.name, reason: reason, atKm: Math.round(km * 100) / 100 });
        km = 0; climb = 0; estMin = 0;
      }
    }
    return { rests: rests, totalKm: routeStats(route).km };
  }

  /* ================= 体力模型 ================= */
  /* 泄漏积分器：压力（心率/坡度/配速加权）推动上升，静息持续衰减。确定性，可注入时间。 */
  function fatigueStep(prev, input, dtSec, cfg) {
    cfg = cfg || CONFIG.stamina;
    if (!cfg || !cfg.stressW) throw new Error('fatigueStep: cfg 需要 stamina 配置（stressW 缺失）');
    if (!input || typeof input.hr !== 'number') throw new Error('fatigueStep: input.hr 必须是数字');
    var hrRatio = clamp(input.hr / (input.hrMax || 190), 0.4, 1.15);
    var hrStress = smoothstep(0.55, 0.92, hrRatio);
    var gradeStress = smoothstep(2, 18, Math.abs(input.gradePct || 0));
    var paceStress = smoothstep(1.2, 2.6, input.paceMps || 1.3);
    var stress = cfg.stressW.hr * hrStress + cfg.stressW.grade * gradeStress + cfg.stressW.pace * paceStress;
    if (input.rest) stress *= 0.25;
    stress = Math.max(stress, input.rest ? 0 : cfg.baseStress);
    var delta = stress * cfg.riseRate * dtSec;
    if (prev > 0) delta -= cfg.decayRate * dtSec;
    return clamp(prev + delta, 0, 100);
  }

  function zoneOf(fatigue) {
    var zs = CONFIG.stamina.zones;
    for (var i = 0; i < zs.length; i++) {
      if (fatigue >= zs[i].min && fatigue < zs[i].max) return zs[i];
    }
    return zs[zs.length - 1];
  }

  /* 趋势：最近 window 平均 vs 前一个 window 平均 */
  function fatigueTrend(history, nowSec, cfg) {
    cfg = cfg || CONFIG.stamina;
    var w = cfg.trendWindowSec;
    var recent = [], prev = [], i, h;
    for (i = 0; i < history.length; i++) {
      h = history[i];
      if (h.t >= nowSec - w) recent.push(h.v);
      else if (h.t >= nowSec - 2 * w) prev.push(h.v);
    }
    if (recent.length < 3 || prev.length < 3) return 'steady';
    function avg(a) { var s = 0; for (var j = 0; j < a.length; j++) s += a[j]; return s / a.length; }
    var diff = avg(recent) - avg(prev);
    if (diff >= cfg.trendRiseMin) return 'rising';
    if (diff <= -cfg.trendRiseMin) return 'falling';
    return 'steady';
  }

  function adviceFor(zoneId) {
    var list = DATA.ADVICE[zoneId] || DATA.ADVICE.ok;
    return list; /* 调用方按 hash 选择一条，保证确定性 */
  }
  function pickAdvice(zoneId, seed) {
    var list = adviceFor(zoneId);
    return list[DATA.hashText(seed) % list.length];
  }

  /* ================= 日落（NOAA 近似算法） ================= */
  /* 返回：当地时钟的日落分钟数（0-1440，用 lng/15 近似时区）。lat/lng 为度，date 为 Date。 */
  function sunsetMinutes(lat, lng, date) {
    var start = new Date(date.getFullYear(), 0, 0);
    var N = Math.floor((date - start) / 86400000); // 一年中的第几天
    var decl = 23.44 * Math.sin(rad(360 / 365 * (284 + N)));
    var cosH = (Math.sin(rad(-0.833)) - Math.sin(rad(lat)) * Math.sin(rad(decl))) /
               (Math.cos(rad(lat)) * Math.cos(rad(decl)));
    cosH = clamp(cosH, -1, 1);
    var H = deg(Math.acos(cosH)); // 日落时角
    var solarNoonUTC = 12 - lng / 15;
    var sunsetUTC = solarNoonUTC + H / 15;
    return ((sunsetUTC + 24) % 24) * 60 + (lng / 15) * 60; // 转当地时钟分钟
  }

  function sunsetText(lat, lng, now) {
    var m = sunsetMinutes(lat, lng, now);
    var nowM = now.getHours() * 60 + now.getMinutes();
    var diff = Math.round(m - nowM);
    function fmt(mm) {
      var h = Math.floor(mm / 60), mi = Math.round(mm % 60);
      return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
    }
    if (diff < 0) return { min: diff, text: '已日落 ' + fmt(m) + '，天黑了，开灯并尽快下山。', past: true };
    if (diff <= 60) return { min: diff, text: '还有 ' + diff + ' 分钟日落（' + fmt(m) + '），立刻检查头灯。', past: false };
    return { min: diff, text: '预计 ' + fmt(m) + ' 日落，还有 ' + diff + ' 分钟天黑。', past: false };
  }

  /* ================= 预警规则 ================= */
  /* 输入状态快照 → 本轮应触发的预警列表（确定性；去重/节流由调用方做） */
  function alertRules(state, nowSec) {
    var out = [];
    var A = CONFIG.alerts;
    var s = state;

    if (s.sunset && !s.sunset.past) {
      if (s.sunset.min <= A.sunsetWarnMin[1]) {
        out.push({ id: 'sunset-now', level: 3, msg: s.sunset.text, say: true });
      } else if (s.sunset.min <= A.sunsetWarnMin[0]) {
        out.push({ id: 'sunset-1h', level: 2, msg: s.sunset.text, say: true });
      }
    }
    if (s.sunset && s.sunset.past) {
      out.push({ id: 'sunset-past', level: 3, msg: s.sunset.text, say: true });
    }

    if (s.hr && s.hrMax && s.hr > s.hrMax * A.hrHighRatio && s.hrHighForSec >= A.hrHighDurSec) {
      out.push({ id: 'hr-high', level: 2, msg: '心率 ' + Math.round(s.hr) + ' 持续偏高，减速走，别硬顶。', say: true });
    }

    var zone = zoneOf(s.fatigue || 0);
    if (zone.id === 'limit') {
      out.push({ id: 'fatigue-limit', level: 3, msg: '体力到极限区间了：停下休息，' +
        pickAdvice('limit', 'alert' + nowSec), say: true });
    } else if (zone.id === 'hard' && s.trend === 'rising') {
      out.push({ id: 'fatigue-rising', level: 2, msg: '体力下降得比较快，' + pickAdvice('hard', 'alert' + nowSec), say: true });
    }

    if (s.water && nowSec - s.water.lastDrinkSec >= A.waterEveryMin * 60) {
      out.push({ id: 'water', level: 1, msg: '该补水了：喝三口、含一下再咽。', say: false });
    }

    if (s.restNext && s.restNext.distM <= s.restNext.noticeAheadM && s.restNext.distM > 0) {
      out.push({ id: 'rest-upcoming', level: 1, msg: '前方 ' + Math.round(s.restNext.distM) + ' 米到休息点「' +
        s.restNext.name + '」，歇几分钟。', say: false });
    }

    if (s.battery !== undefined && s.battery <= A.batteryLow && s.battery > 0) {
      out.push({ id: 'battery', level: 2, msg: '手机电量 ' + Math.round(s.battery * 100) + '%，开省电模式，保存定位。', say: true });
    }

    if (s.offroute) {
      out.push({ id: 'offroute', level: 2, msg: '偏航 ' + Math.round(s.offroute) + ' 米，回到路线上。', say: true });
    }

    return out;
  }

  /* ================= 相机：光线角度建议 ================= */
  /* sunAzimuthDeg: 太阳方位角（可用日落算法粗算，或由外部提供） */
  function angleAdvice(userHeadingDeg, sunAzimuthDeg) {
    var rel = ((sunAzimuthDeg - userHeadingDeg + 540) % 360) - 180;
    if (Math.abs(rel) <= 45) return { kind: 'front', text: DATA.ANGLE_TIPS.front };
    if (Math.abs(rel) >= 135) return { kind: 'back', text: DATA.ANGLE_TIPS.back };
    return { kind: 'side', text: DATA.ANGLE_TIPS.side };
  }
  /* 粗略太阳方位角（度，0=N 顺时针）：日出≈90（东）、正午≈180（南）、日落≈270（西）。
     线性近似，仅用于拍照光线建议，误差 ±30°，不用于导航。 */
  function sunAzimuth(lat, lng, date) {
    var hour = date.getHours() + date.getMinutes() / 60;
    if (hour < 6) hour = 6;          /* 日出前按东方 */
    if (hour > 18) hour = 18;        /* 日落后按西方 */
    return 90 + (hour - 6) / 12 * 180;
  }

  return {
    clamp: clamp, smoothstep: smoothstep,
    haversine: haversine, distToSegment: distToSegment,
    bearing: bearing, relativeHeading: relativeHeading, compassLabel: compassLabel,
    routeStats: routeStats, offrouteState: offrouteState,
    nextWaypoint: nextWaypoint, turnInfo: turnInfo,
    planRest: planRest,
    fatigueStep: fatigueStep, zoneOf: zoneOf, fatigueTrend: fatigueTrend,
    pickAdvice: pickAdvice, adviceFor: adviceFor,
    sunsetMinutes: sunsetMinutes, sunsetText: sunsetText,
    alertRules: alertRules,
    angleAdvice: angleAdvice, sunAzimuth: sunAzimuth
  };
});
