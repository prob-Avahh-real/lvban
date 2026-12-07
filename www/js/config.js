/* ============================================================
 * 旅伴 (lvban) — 配置层：所有阈值/文案/策略默认值
 * 纯数据，无 DOM。可在 localStorage('lvban.settings.overrides') 覆盖。
 * ============================================================ */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.LB = root.LB || {}; root.LB.CONFIG = mod; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var CONFIG = {
    app: { name: '旅伴', slogan: '边走边聊的山野搭子', version: '0.1.0' },

    /* ---------- 体力模型 ---------- */
    stamina: {
      riseRate: 0.045,   // 满压力下疲劳上升速率 (%/s)
      decayRate: 0.022,  // 静息恢复速率 (%/s)
      baseStress: 0.10,  // 徒步基础压力下限（防止完全无消耗）
      stressW: { hr: 0.62, grade: 0.25, pace: 0.13 },
      zones: [
        { id: 'easy',  min: 0,  max: 35, label: '轻松', color: '#3D6B52' },
        { id: 'ok',    min: 35, max: 65, label: '适中', color: '#C99A2E' },
        { id: 'hard',  min: 65, max: 85, label: '吃力', color: '#E07A3F' },
        { id: 'limit', min: 85, max: 101, label: '极限', color: '#C0402F' }
      ],
      trendWindowSec: 300,   // 趋势对比窗口
      trendRiseMin: 3.0      // 5 分钟内上升 >= 3 视为「上升」
    },

    /* ---------- 传感器 ---------- */
    sensors: {
      /* provider 链序覆盖点（默认链序见 sensors.js STRATEGY.chain）。
       * 例：{"gps": ["web", "sim"]} 表示跳过原生桥直接 web 优先。
       * 覆盖只重排已有 provider，未知名被忽略。 */
      chainOrder: {}
    },

    /* ---------- 导航 ---------- */
    nav: {
      waypointRadiusM: 60,     // 到达判定半径
      lookaheadM: 120,         // 下一点提前量容错
      offrouteM: 80,           // 偏航阈值（米）
      offrouteThrottleSec: 20, // 偏航提醒节流
      turnNoticeM: 50,         // 距拐点多少米开始提示方向
      speedCapMps: 20          // 定位速度上限（防瞬移虚增里程）
    },

    /* ---------- 休息点规划 ---------- */
    rest: {
      maxKm: 2.5,        // 每多少公里建议一次休息
      maxMin: 50,        // 每多少分钟建议一次休息
      maxClimb: 150,     // 每多少米累计爬升建议一次休息
      noticeAheadM: 300  // 提前多少米提醒下个休息点
    },

    /* ---------- 预警规则 ---------- */
    alerts: {
      sunsetWarnMin: [120, 60],   // 日落前提醒阈值（分钟）
      waterEveryMin: 45,          // 补水提醒间隔
      hrHighRatio: 0.90,          // 心率超过最大心率比例
      hrHighDurSec: 120,          // 高心率持续多久触发
      batteryLow: 0.20,           // 低电量阈值
      levels: {
        1: { label: '贴心', color: '#3D6B52' },
        2: { label: '注意', color: '#E07A3F' },
        3: { label: '立即行动', color: '#C0402F' }
      }
    },

    /* ---------- 唠嗑 ---------- */
    chat: {
      maxHistory: 10,
      mock: true,                    // 无 key 时默认 mock（明确标示，不伪装 AI）
      backend: 'auto',               // auto = 有 key 用 deepseek，否则 mock
      shareLocation: false,          // 隐私默认：不把坐标发云端；设置面板可开
      deepseek: {
        endpoint: 'https://api.deepseek.com/chat/completions',
        model: 'deepseek-chat',
        timeoutMs: 20000
      },
      persona: '你是「旅伴」，一位陪用户徒步的老搭子：话不多但靠谱、有点幽默、关心安全。' +
        '用简洁口语中文回答，一次不超过 3 句。涉及急救/医疗请建议求助专业人士。'
    },

    /* ---------- 语音 ---------- */
    voice: { enabled: true, rate: 1.05, lang: 'zh-CN' },

    /* ---------- 拍照 ---------- */
    photo: {
      timerSecs: [3, 10],
      filterDefault: 'fresh'
    },

    /* ---------- 模拟器（演示模式） ---------- */
    sim: {
      walkMps: 1.35,        // 模拟步行速度
      timeScale: 6,         // 模拟时间流速倍数（演示加速）
      hrBase: 92, hrPeak: 158,
      hrJitter: 6
    },

    /* ---------- 界面 ---------- */
    ui: {
      tabBar: ['nav', 'chat', 'cam'],
      toastCap: 2
    }
  };

  /* 深合并用户覆盖（settings.overrides） */
  function mergeDeep(base, ov) {
    var out = {};
    var k, b, o;
    for (k in base) { out[k] = base[k]; }
    if (!ov) return out;
    for (k in ov) {
      b = base[k]; o = ov[k];
      if (b && o && typeof b === 'object' && typeof o === 'object' && !Array.isArray(b) && !Array.isArray(o)) {
        out[k] = mergeDeep(b, o);
      } else { out[k] = o; }
    }
    return out;
  }

  CONFIG.applyOverrides = function (overrides) { return mergeDeep(CONFIG, overrides || {}); };

  return CONFIG;
});
