/* ============================================================
 * 旅伴 — node:test 验证环：引擎与数据层的确定性断言
 * 运行：node --test scripts/
 * ============================================================ */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const CONFIG = require('../js/config.js');
const DATA = require('../js/data.js');
const Engine = require('../js/engine.js');

/* ---------------- 数据完整性 ---------------- */
test('路线库完整：路标数、唯一 id、坐标合法', () => {
  assert.ok(DATA.ROUTES.length >= 2, '至少两条路线');
  const ids = new Set();
  for (const r of DATA.ROUTES) {
    assert.ok(!ids.has(r.id), '路线 id 唯一: ' + r.id);
    ids.add(r.id);
    assert.ok(r.waypoints.length >= 5, r.id + ' 路标过少');
    for (const w of r.waypoints) {
      assert.ok(Math.abs(w.lat) <= 90 && Math.abs(w.lng) <= 180, '坐标合法: ' + w.name);
      assert.ok(typeof w.el === 'number', '海拔存在: ' + w.name);
    }
    assert.ok(r.waypoints.some(w => w.rest), r.id + ' 缺少带 rest 标记的休息点');
  }
});

test('姿势库完整：art 词汇合法、SVG 可渲染、场景已知', () => {
  const ids = new Set();
  for (const p of DATA.POSES) {
    assert.ok(!ids.has(p.id), '姿势 id 唯一: ' + p.id);
    ids.add(p.id);
    assert.ok(DATA.SCENES[p.scene], '场景合法: ' + p.scene);
    assert.ok(p.steps.length >= 3, '步骤数 >= 3');
    const svg = DATA.poseArt(p);
    assert.ok(svg.indexOf('<svg') !== -1, 'SVG 头存在: ' + p.id);
    assert.ok(svg.length < 4000, 'SVG 体积正常: ' + p.id);
  }
  assert.ok(DATA.POSES.length >= 10, '姿势数 >= 10');
});

test('滤镜合法：CSS 字符串与美颜标记', () => {
  for (const f of DATA.FILTERS) {
    assert.ok(typeof f.css === 'string', f.id + ' css 是字符串');
    if (f.id === 'soft') assert.ok(f.beauty === true, 'soft 必须标 beauty');
  }
});

test('知识库覆盖：体力四区间都有建议，SOS 五步齐全', () => {
  for (const z of ['easy', 'ok', 'hard', 'limit']) {
    assert.ok(DATA.ADVICE[z] && DATA.ADVICE[z].length >= 3, '区间 ' + z + ' 建议数');
  }
  assert.equal(DATA.SOS_FLOW.length, 5, 'SOS 五步');
});

test('姿势组合确定性：同 seed 同卡，不同 seed 变化', () => {
  const a = DATA.poseCombo('hike-1');
  const b = DATA.poseCombo('hike-1');
  assert.equal(a.text, b.text, '同 seed 同结果');
  const c = DATA.poseCombo('hike-2');
  assert.notEqual(a.text, c.text, '不同 seed 结果不同');
});

/* ---------------- 引擎：地理 ---------------- */
test('haversine：已知距离（杭州灵隐→北高峰约 1.1km 量级）', () => {
  const a = { lat: 30.2429, lng: 120.0998 };
  const b = { lat: 30.2495, lng: 120.0889 };
  const d = Engine.haversine(a, b);
  assert.ok(d > 900 && d < 1400, '距离在 0.9-1.4km: ' + d.toFixed(0));
});

test('bearing：正东 = 90°', () => {
  const a = { lat: 30, lng: 120 };
  const b = { lat: 30, lng: 120.01 };
  const deg = Engine.bearing(a, b);
  assert.ok(Math.abs(deg - 90) < 1, 'bearing=' + deg);
});

test('relativeHeading：路线在右→偏左；路线在左→偏右；反向提示', () => {
  assert.equal(Engine.relativeHeading(90, 90).delta, 0);
  assert.ok(Engine.relativeHeading(0, 60).text.indexOf('偏左') !== -1, '目标在右 → 提示偏左、向右转');
  assert.ok(Engine.relativeHeading(0, 300).text.indexOf('偏右') !== -1, '目标在左 → 提示偏右、向左转');
  assert.ok(Engine.relativeHeading(180, 0).text.indexOf('方向反') !== -1, '反向提示');
});

test('offrouteState：在路线上的点偏差 ~0', () => {
  const route = DATA.ROUTES[0];
  const a = route.waypoints[1], b = route.waypoints[2];
  const mid = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 };
  const s = Engine.offrouteState(mid, route);
  assert.ok(s.offM < 5, '中点偏差 < 5m: ' + s.offM.toFixed(1));
});

/* ---------------- 引擎：体力 ---------------- */
test('fatigueStep：静息恢复、高强度上升、区间转换', () => {
  const cfg = CONFIG.stamina;
  let f = 0;
  for (let i = 0; i < 100; i++) f = Engine.fatigueStep(f, { hr: 90, hrMax: 190, gradePct: 0, paceMps: 0, rest: true }, 10, cfg);
  assert.ok(f <= 5, '静息 1000s 后应接近 0: ' + f.toFixed(1));
  for (let i = 0; i < 600; i++) f = Engine.fatigueStep(f, { hr: 185, hrMax: 190, gradePct: 15, paceMps: 2.2, rest: false }, 10, cfg);
  assert.ok(f >= 85, '极限输出 6000s 后应 >= 85: ' + f.toFixed(1));
  assert.equal(Engine.zoneOf(85).id, 'limit');
  assert.equal(Engine.zoneOf(30).id, 'easy');
});

test('fatigueTrend：上升 / 下降 / 稳定', () => {
  const now = 100000;
  let hist = [];
  for (let i = 0; i < 60; i++) hist.push({ t: now - 500 + i * 10, v: 20 + i * 0.8 });
  assert.equal(Engine.fatigueTrend(hist, now), 'rising', '上升趋势');
  hist = [];
  for (let i = 0; i < 60; i++) hist.push({ t: now - 500 + i * 10, v: 60 - i * 0.8 });
  assert.equal(Engine.fatigueTrend(hist, now), 'falling', '下降趋势');
  hist = [];
  for (let i = 0; i < 60; i++) hist.push({ t: now - 500 + i * 10, v: 40 });
  assert.equal(Engine.fatigueTrend(hist, now), 'steady', '稳定');
});

/* ---------------- 引擎：日落 ---------------- */
test('sunsetMinutes：杭州夏至约 19:00±10 分钟', () => {
  const m = Engine.sunsetMinutes(30.24, 120.10, new Date(2026, 5, 21)); // 2026-06-21 夏至
  assert.ok(m > 1130 && m < 1160, '日落分钟 18:50-19:20: ' + m.toFixed(0));
});

test('sunsetText：距离与提示', () => {
  const t = Engine.sunsetText(30.24, 120.10, new Date(2026, 5, 21, 10, 0, 0));
  assert.ok(t.min > 0, '未日落');
  assert.ok(t.text.indexOf('日落') !== -1, '文案包含日落');
});

/* ---------------- 引擎：休息点 ---------------- */
test('planRest：北高峰环线产生休息点且间距合理', () => {
  const r = Engine.planRest(DATA.ROUTES[0], CONFIG);
  assert.ok(r.rests.length >= 2, '休息点数 >= 2: ' + r.rests.length);
  for (const x of r.rests) assert.ok(x.reason && x.name, '休息点有理由和名字');
});

/* ---------------- 引擎：预警 ---------------- */
test('alertRules：日落/极限体力/补水/偏航/低电量触发', () => {
  const now = 3600 * 3; // 已过 3 小时，超补水周期
  const out = Engine.alertRules({
    sunset: { min: 40, past: false, text: '还有 40 分钟日落' },
    hr: 100, hrMax: 190, hrHighForSec: 0,
    fatigue: 88, trend: 'steady',
    water: { lastDrinkSec: 0 },
    battery: 0.9, offroute: null
  }, now);
  assert.ok(out.some(a => a.id === 'sunset-now'), '日落紧急预警');
  assert.ok(out.some(a => a.id === 'fatigue-limit'), '极限体力预警');
  assert.ok(out.some(a => a.id === 'water'), '补水提醒');

  const out2 = Engine.alertRules({
    sunset: { min: 200, past: false }, hr: 120, hrMax: 190, hrHighForSec: 0,
    fatigue: 40, trend: 'steady', water: { lastDrinkSec: now }, battery: 0.5, offroute: 120
  }, now);
  assert.ok(out2.some(a => a.id === 'offroute'), '偏航预警');
  assert.ok(!out2.some(a => a.id === 'water'), '刚补水不提醒');
});

/* ---------------- 引擎：光线 ---------------- */
test('angleAdvice：顺光/逆光/侧光分类', () => {
  assert.equal(Engine.angleAdvice(90, 90).kind, 'front');   // 朝太阳
  assert.equal(Engine.angleAdvice(270, 90).kind, 'back');   // 背对太阳
  assert.equal(Engine.angleAdvice(0, 90).kind, 'side');
});

test('sunAzimuth：早东 / 午南 / 晚西', () => {
  assert.ok(Math.abs(Engine.sunAzimuth(30, 120, new Date(2026, 5, 21, 7, 0)) - 120) < 40, '早晨偏东');
  assert.ok(Math.abs(Engine.sunAzimuth(30, 120, new Date(2026, 5, 21, 12, 0)) - 180) < 20, '正午偏南');
  assert.ok(Math.abs(Engine.sunAzimuth(30, 120, new Date(2026, 5, 21, 18, 0)) - 270) < 20, '傍晚偏西');
});

/* ---------------- 引擎：唠嗑 mock ---------------- */
test('mock 意图路由：体力/距离/求助均命中且确定性', async () => {
  const Chat = (await import('../js/chat.js')).default;
  const st = { zone: { label: '吃力' }, advice: '先放慢', remainText: '还有 2.1 km', sunset: { text: 'x' } };
  assert.ok(Chat.mockReply('我好累啊', st).indexOf('吃力') !== -1, '疲劳意图');
  assert.ok(Chat.mockReply('还有多远', st).indexOf('2.1') !== -1, '距离意图');
  const a = Chat.mockReply('随便聊聊', st), b = Chat.mockReply('随便聊聊', st);
  assert.equal(a, b, 'fallback 确定性');
  assert.ok(Chat.mockReply('SOS 求救', st).indexOf('冷静') !== -1, '求助意图');
});

/* ---------------- 引擎：nextWaypoint 跳点回归 ---------------- */
test('nextWaypoint：位置跳点后跳过已走过的路标', () => {
  const route = DATA.ROUTES[0];
  const w = route.waypoints, n = w.length;
  /* 环线起点=终点，取终点前最后一段的 95% 处（跳点场景） */
  const a = w[n - 2], b = w[n - 1];
  const pos = { lat: a.lat + (b.lat - a.lat) * 0.95, lng: a.lng + (b.lng - a.lng) * 0.95 };
  const idx = Engine.nextWaypoint(route, 0, pos, CONFIG);
  assert.ok(idx > 1, '位置接近终点时应跳过前面所有路标: ' + idx);
});

test('nextWaypoint：正常位置取前方第一个路标', () => {
  const route = DATA.ROUTES[0];
  const start = route.waypoints[0];
  const idx = Engine.nextWaypoint(route, 0, start, CONFIG);
  assert.ok(idx >= 1, '起点处返回第一个路标: ' + idx);
  const first = route.waypoints[idx];
  const d = Engine.haversine(start, first);
  assert.ok(d > CONFIG.nav.waypointRadiusM, '第一个路标在前方半径之外: ' + d.toFixed(0) + 'm');
});
