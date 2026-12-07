/* ============================================================
 * 旅伴 (lvban) — 主装配层：状态 + 总线 + 主循环 + 持久化 + 手势 + 调试钩子
 * 副作用（DOM / 网络 / 存储 / 传感器）只在这里发生；
 * 引擎保持纯函数，测试可直接断言。
 * ============================================================ */
(function () {
  'use strict';
  if (typeof window === 'undefined') return; /* 浏览器专用 */

  var CONFIG = LB.CONFIG, DATA = LB.DATA, Engine = LB.Engine;
  var Sensors = LB.Sensors, Chat = LB.Chat, Voice = LB.Voice, Photo = LB.Photo, UI = LB.UI, GPX = LB.GPX;

  var STORE_KEY = 'lvban.v1';
  var GPX_KEY = 'lvban.gpx.v1';
  var state = null;
  var bus = new Sensors.Emitter();
  var sensors = null;
  var tickTimer = null;

  var HR_MAX = 190;
  var waterNextMin = null;
  var battery = null;

  /* ---------------- 持久化 ---------------- */
  function load() {
    var raw = null;
    try { raw = localStorage.getItem(STORE_KEY); } catch (e) {}
    var saved = null;
    if (raw) { try { saved = JSON.parse(raw); } catch (e) {} }
    return saved || {};
  }
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        routeId: state.route.id, sensorMode: state.sensorMode,
        shareLocation: state.shareLocation, errors: state.errors,
        voiceEnabled: state.voiceEnabled, apiKey: state.apiKey
      }));
    } catch (e) {}
  }

  /* GPX 导入路线单独存一个 key（体积可能较大，不混进主配置） */
  var userRoutes = loadGpxRoutes();
  function loadGpxRoutes() {
    var raw = null;
    try { raw = localStorage.getItem(GPX_KEY); } catch (e) {}
    if (raw) { try { var arr = JSON.parse(raw); if (Array.isArray(arr)) return arr; } catch (e) {} }
    return [];
  }
  function saveGpxRoutes() {
    try { localStorage.setItem(GPX_KEY, JSON.stringify(userRoutes)); } catch (e) {}
  }
  function allRoutes() { return DATA.ROUTES.concat(userRoutes); }

  /* ---------------- 状态初始化 ---------------- */
  function initState() {
    var saved = load();
    var routeId = saved.routeId || DATA.ROUTES[0].id;
    var route = allRoutes().find(function (r) { return r.id === routeId; }) || DATA.ROUTES[0];
    var stats = Engine.routeStats(route);
    var restPlan = Engine.planRest(route, CONFIG);
    state = {
      route: route, routeTotalKm: stats.km, climbDone: 0,
      kmDone: 0, alongM: 0, wpIndex: 0, pos: route.waypoints[0],
      heading: null, routeBearing: null,
      hr: null, fatigue: 0, history: [], zone: Engine.zoneOf(0), trend: 'steady',
      sunset: null, sunsetAt: null, waterLastDrinkSec: 0,
      offroute: null, rests: restPlan.rests, restNext: null,
      alerts: [], alertSeen: {},
      hiking: false, arrived: false, t0: 0, simT: 0, realStartTs: 0,
      chatMsgs: [], chatVersion: 0, chatBackendLabel: '离线搭子',
      sensorMode: saved.sensorMode || 'auto',
      shareLocation: saved.shareLocation === true,
      errors: (Array.isArray(saved.errors) ? saved.errors : []).slice(0, 50),
      voiceEnabled: saved.voiceEnabled !== false,
      apiKey: saved.apiKey || '',
      sensorBadge: '演示数据',
      timeText: '', turn: null, angleTip: '',
      photoState: { pose: DATA.POSES[0], filterId: CONFIG.photo.filterDefault, filters: DATA.FILTERS, photos: [], cam: { ok: null, reason: null } },
      photosVersion: 0,
      waterNextMin: null
    };
    Voice.setEnabled(state.voiceEnabled);
  }

  /* ---------------- 时间（模拟时钟：演示加速） ---------------- */
  function simNow() {
    return state.simT;
  }
  function realNow() {
    return new Date(Date.now() + state.simT - state.realStartTs);
  }
  function clockNow() { return new Date(simNow()); }

  function fmtClock(d) {
    var h = d.getHours(), m = d.getMinutes();
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }

  /* ---------------- 派生快照（交给 UI） ---------------- */
  function snapshot() {
    var d = clockNow();
    var s = {
      route: state.route, routeTotalKm: state.routeTotalKm, kmDone: state.kmDone,
      climbDone: state.climbDone, alongM: state.alongM,
      heading: state.heading, routeBearing: state.routeBearing,
      hr: state.hr, fatigue: state.fatigue, zone: state.zone, trend: state.trend,
      sunset: state.sunset, waterNextMin: waterNextMin,
      offroute: state.offroute, rests: state.rests, restNext: state.restNext,
      alerts: state.alerts.slice(0, 8), hiking: state.hiking, arrived: state.arrived,
      chatMsgs: state.chatMsgs, chatVersion: state.chatVersion,
      chatBackendLabel: state.chatBackendLabel, shareLocation: state.shareLocation,
      sensorBadge: state.sensorBadge, timeText: fmtClock(d),
      turn: state.turn, angleTip: state.angleTip,
      photoState: {
        pose: state.photoState.pose, filterId: state.photoState.filterId,
        filters: state.photoState.filters, photos: state.photoState.photos,
        cam: state.photoState.cam
      },
      photosVersion: state.photosVersion,
      pos: state.pos, apiKey: state.apiKey, sensorMode: state.sensorMode,
      voiceEnabled: state.voiceEnabled,
      routes: allRoutes(), userRoutes: userRoutes
    };
    return s;
  }

  /* ---------------- 预警管理 ---------------- */
  var lastAlertAt = {};
  function fireAlerts(rules) {
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      /* 节流：同 id 至少 5 分钟后再报（持续态同 id 也会每 5 分钟重复提醒，而不是每 tick 刷屏） */
      var now = Math.floor(simNow() / 1000);
      if (lastAlertAt[r.id] && now - lastAlertAt[r.id] < 300) continue;
      lastAlertAt[r.id] = now;
      r.timeText = fmtClock(clockNow());
      state.alerts.unshift(r);
      if (state.alerts.length > 8) state.alerts.pop();
      UI.toast((r.level === 3 ? '⚠ ' : '') + r.msg, r.level);
      if (r.say) Voice.speak(r.msg);
    }
  }

  /* ---------------- 唠嗑 ---------------- */
  function chatSummary() {
    var s = snapshot();
    var remainM = state.routeTotalKm * 1000 - state.alongM;
    return {
      timeText: s.timeText,
      routeName: state.route.name,
      progressText: '已走 ' + (state.kmDone / 1000).toFixed(2) + ' / ' + state.routeTotalKm.toFixed(1) + ' km',
      remainText: '距终点还有 ' + UI.fmtKm(remainM),
      nextTurn: state.turn ? state.turn.name : '终点',
      zoneLabel: state.zone.label,
      fatigue: state.fatigue,
      sunset: state.sunset,
      altText: state.pos ? state.pos.lat.toFixed(4) + ',' + state.pos.lng.toFixed(4) + ' 海拔' + Math.round(state.pos.el || 0) + 'm' : null,
      advice: Engine.pickAdvice(state.zone.id, 'chat' + Math.floor(simNow() / 60000)),
      dirText: state.turn ? state.turn.dirText : null,
      restText: state.restNext ? '下一个休息点「' + state.restNext.name + '」还有 ' + UI.fmtKm(state.restNext.distM) : '马上就到终点了。',
      encourage: '已经走完 ' + Math.round(state.kmDone / Math.max(1, state.routeTotalKm * 1000) * 100) + '% 了，稳稳的。',
      msg: null
    };
  }

  function doChat(text) {
    if (!text || !String(text).trim()) return;
    text = String(text).trim();
    state.chatMsgs.push({ role: 'user', text: text, backend: null });
    state.chatVersion++;
    UI.renderChat(snapshot());
    var sum = chatSummary();
    sum.msg = text;
    Chat.reply(text, { apiKey: state.apiKey, state: sum }, function (r) {
      state.chatMsgs.push({ role: 'assistant', text: r.text, backend: r.backend, fallbackReason: r.fallbackReason });
      state.chatVersion++;
      state.chatBackendLabel = r.backend === 'deepseek' ? '云端搭子' : '离线搭子';
      UI.renderChat(snapshot());
      if (Voice.isEnabled() && r.say !== false) Voice.speak(r.text);
    });
  }

  /* ---------------- 传感器 ---------------- */
  function startSensors() {
    sensors = Sensors.createManager(bus, state.route, state.sensorMode === 'sim' ? 'sim' : 'auto');
    bus.on('gps:fix', function (p) {
      state.pos = p.pos;
      if (p.arrived) { onArrive(); return; }
      if (!p.sim) {
        /* 真实 GPS：投影到路线 */
        var proj = Engine.offrouteState(p.pos, state.route);
        state.offroute = proj.offM > CONFIG.nav.offrouteM ? proj.offM : null;
        if (state.kmDone === 0) { state.kmDone = Math.max(state.kmDone, proj.alongM); state.alongM = proj.alongM; }
      } else if (state.hiking) {
        state.alongM = sensors && sensors.ensure('gps').getState ? sensors.ensure('gps').getState().along : state.alongM;
        state.offroute = null;
      }
      if (state.hiking) {
        state.kmDone = Math.max(state.kmDone, state.alongM);
      }
    });
    bus.on('gps:done', function () { onArrive(); });
    bus.on('compass:deg', function (e) { state.heading = e.deg; });
    bus.on('heart:bpm', function (e) { state.hr = e.bpm; });
    bus.on('sensor:changed', function (p) {
      updateSensorBadge();
      UI.toast('传感器切换：' + p.sensor + ' → ' + (p.provider === 'simulated' ? '演示数据' : p.provider) +
        (p.reason ? '（' + p.reason + '）' : ''), 2);
    });
    bus.on('sensor:fallback', function (p) { updateSensorBadge(); });
    sensors.ensure('gps');
    sensors.ensure('compass');
    sensors.ensure('heart');
    if (typeof window !== 'undefined' && state.sensorMode !== 'sim') {
      sensors.ensure('motion');
      sensors.ensure('ring');
    }
    updateSensorBadge();
  }

  function updateSensorBadge() {
    if (!sensors) { state.sensorBadge = '演示数据'; return; }
    var reasons = sensors.getReasons();
    var anyReal = sensors.STRATEGY && !reasons.gps && !reasons.compass;
    state.sensorBadge = (state.sensorMode === 'sim' || reasons.gps || reasons.compass) ? '演示数据' : '真实数据';
  }

  /* ---------------- 手势（手表/戒指/手杖） ---------------- */
  var gestureLast = 0;
  function bindGestures() {
    bus.on('ring:tilt-up', function () {
      var t = simNow();
      if (t - gestureLast < 2500) return; gestureLast = t;
      statusSpeak();
      UI.toast('手环上倾：播报状态', 1);
    });
    bus.on('ring:tilt-down', function () {
      var t = simNow();
      if (t - gestureLast < 1500) return; gestureLast = t;
      var us = UI.getUIState();
      us.watchPage = us.watchPage === 0 ? 1 : 0;
      UI.renderWatch(snapshot());
    });
    bus.on('motion:tap', function () {
      var t = simNow();
      if (t - gestureLast < 3000) return; gestureLast = t;
      if (UI.getUIState().sosOpen) { UI.closeSOS(); Voice.speak('求助已取消。'); }
      else { UI.openSOS(); Voice.speak('已打开求助流程。'); }
    });
    bus.on('motion:swing', function () {
      var t = simNow();
      if (t - gestureLast < 2500) return; gestureLast = t;
      statusSpeak();
    });
  }

  function statusSpeak() {
    var s = snapshot();
    var txt = '旅伴播报：' + state.route.name + '，已走 ' + (state.kmDone / 1000).toFixed(1) + ' 公里，' +
      '体力' + s.zone.label + '，' +
      (s.turn && !s.arrived ? '下一拐点' + s.turn.name + '还有' + UI.fmtKm(s.turn.distM) : '距终点不远了') +
      (s.sunset ? '。' + s.sunset.text : '');
    Voice.speak(txt);
  }

  /* ---------------- 主循环 ---------------- */
  var lastSec = null, hrHighSince = 0;
  function tick() {
    /* 模拟时钟推进（演示时间流速） */
    if (!state.t0) { state.t0 = Date.now(); state.realStartTs = Date.now(); state.simT = Date.now(); }
    state.simT += 1000 * CONFIG.sim.timeScale;
    var d = clockNow();
    var nowSec = Math.floor(simNow() / 1000);

    /* 体力模型 */
    var hrSim = state.hr || CONFIG.sim.hrBase;
    var posAlong = state.alongM;
    var gradePct = gradeAt(posAlong);
    var heart = sensors && sensors.ensure('heart');
    if (heart && heart.setAlong) heart.setAlong(posAlong); /* 模拟心率随地形变化 */
    state.fatigue = Engine.fatigueStep(state.fatigue, {
      hr: hrSim, hrMax: HR_MAX, gradePct: gradePct,
      paceMps: state.hiking ? CONFIG.sim.walkMps : 0, rest: !state.hiking
    }, CONFIG.sim.timeScale, CONFIG.stamina);
    state.zone = Engine.zoneOf(state.fatigue);
    state.history.push({ t: nowSec, v: state.fatigue });
    if (state.history.length > 1200) state.history = state.history.slice(-1200);
    state.trend = Engine.fatigueTrend(state.history, nowSec, CONFIG);

    /* 心率高持续 */
    if (state.hr && state.hr > HR_MAX * CONFIG.alerts.hrHighRatio) hrHighSince += CONFIG.sim.timeScale;
    else hrHighSince = 0;

    /* 日落（用起始点坐标） */
    var start = state.route.waypoints[0];
    state.sunset = Engine.sunsetText(start.lat, start.lng, d);
    state.sunsetAt = state.sunset.min;

    /* 补水倒计时 */
    waterNextMin = Math.max(0, Math.round(CONFIG.alerts.waterEveryMin - (nowSec - state.waterLastDrinkSec) / 60));

    /* 电池（真实优先） */
    if (battery !== null && battery <= 1 && battery > 0) {
      /* 演示模式下电池缓降，便于演示预警 */
      if (state.sensorMode === 'sim' || state.sensorBadge === '演示数据') {
        battery = Math.max(0.05, battery - 0.00003 * CONFIG.sim.timeScale);
      }
    }

    /* 下一拐点 */
    updateTurn();

    /* 模拟指南针自动朝路线方向漂移（真实罗盘则不受控） */
    if (state.routeBearing !== null) {
      var comp = sensors.ensure('compass');
      if (comp && comp.pointTo) comp.pointTo(state.routeBearing);
    }

    /* 休息点 */
    updateRestNext();

    /* 预警 */
    fireAlerts(Engine.alertRules({
      sunset: state.sunset, hr: state.hr, hrMax: HR_MAX, hrHighForSec: hrHighSince,
      fatigue: state.fatigue, trend: state.trend,
      water: { lastDrinkSec: state.waterLastDrinkSec },
      restNext: state.restNext, battery: battery, offroute: state.offroute
    }, nowSec));

    /* 光线建议（拍照页） */
    var az = Engine.sunAzimuth(start.lat, start.lng, d);
    state.angleTip = Engine.angleAdvice(state.heading !== null ? state.heading : az, az).text;

    state.timeText = fmtClock(d);

    /* 渲染（每秒） */
    UI.renderTrip(snapshot());
    UI.renderWatch(snapshot());
    UI.renderSOS(snapshot());
    UI.renderCam(snapshot());
  }

  function gradeAt(alongM) {
    /* 根据当前位置在路线上的坡度 → 用于体力压力 */
    var wps = state.route.waypoints;
    var segLen = [], cum = [], total = 0, i;
    for (i = 1; i < wps.length; i++) {
      var d = Engine.haversine(wps[i - 1], wps[i]);
      segLen.push({ d: d, g: (wps[i].el - wps[i - 1].el) / Math.max(d, 1) * 100 });
      total += d; cum.push(total);
    }
    var j = 0;
    while (j < segLen.length - 1 && alongM > cum[j]) j++;
    return segLen[j] ? segLen[j].g : 0;
  }

  function updateTurn() {
    if (state.arrived) { state.turn = null; return; }
    var pos = state.pos || state.route.waypoints[0];
    var idx = Engine.nextWaypoint(state.route, state.wpIndex, pos, CONFIG);
    state.wpIndex = idx;
    var wp = state.route.waypoints[idx];
    var distM = Engine.haversine(pos, wp);
    var bearingDeg = Engine.bearing(pos, wp);
    state.routeBearing = bearingDeg;
    /* 进点提示 */
    if (idx > 0 && state.wpIndex === idx && idx > state._lastArrivedWp) {
      var prev = state.route.waypoints[idx - 1];
      state._lastArrivedWp = idx;
      UI.toast('到达「' + prev.name + '」', 1);
    }
    var dirText = state.heading !== null ? Engine.relativeHeading(state.heading, bearingDeg).text : '';
    state.turn = {
      wpIndex: idx, name: wp.name, distM: distM,
      tip: wp.tip || '', rest: !!wp.rest, turnDeg: bearingDeg, dirText: dirText
    };
  }

  function updateRestNext() {
    var rs = state.rests;
    state.restNext = null;
    if (state.arrived) return;
    for (var i = 0; i < rs.length; i++) {
      var r = rs[i];
      if (r.wpIndex > state.wpIndex) {
        var wp = state.route.waypoints[r.wpIndex];
        state.restNext = {
          name: r.name, reason: r.reason, atKm: r.atKm,
          distM: Math.max(0, Engine.haversine(state.pos || state.route.waypoints[0], wp)),
          noticeAheadM: CONFIG.rest.noticeAheadM
        };
        break;
      }
    }
  }

  function onArrive() {
    state.arrived = true;
    state.hiking = false;
    UI.toast('到达终点！拉伸一下，合影留念。', 1);
    Voice.speak('恭喜到终点。记得拉伸，喝口水。');
    state.chatMsgs.push({ role: 'assistant', text: '到终点了！今天这条线走完了，先拉伸、再补水。想复盘今天的数据随时问我。', backend: 'mock' });
    state.chatVersion++;
  }

  /* ---------------- GPX 导入 ---------------- */
  function importGpxText(text, srcName) {
    var r = GPX.parseGpx(text, { name: srcName });
    if (!r.ok) {
      UI.toast('GPX 导入失败（' + r.reason + '），请换标准 .gpx 轨迹文件', 2);
      return null;
    }
    var i = userRoutes.findIndex(function (x) { return x.id === r.route.id; });
    if (i >= 0) userRoutes[i] = r.route; else userRoutes.push(r.route);
    saveGpxRoutes();
    UI.renderSheet(snapshot());
    UI.toast('已导入：' + r.route.name + '（' + r.route.estKm + 'km · ' + r.route.waypoints.length + ' 点）', 1);
    return r.route;
  }

  function applyRoute(r) {
    if (!r) return;
    state.route = r;
    var stats = Engine.routeStats(r);
    state.routeTotalKm = stats.km;
    state.rests = Engine.planRest(r, CONFIG).rests;
    state.alongM = 0; state.kmDone = 0; state.wpIndex = 0;
    state.pos = r.waypoints[0]; state.arrived = false; state._lastArrivedWp = 0;
    sensors.stopAll(); startSensors();
    UI.toast('切换路线：' + r.name, 1);
    save();
  }

  /* ---------------- 回调（UI → main） ---------------- */
  var callbacks = {
    onStartToggle: function () {
      state.hiking = !state.hiking;
      if (state.hiking && !state.t0) { state.t0 = Date.now(); state.realStartTs = Date.now(); state.simT = Date.now(); }
      var g = sensors.ensure('gps');
      if (g && g.provider === 'simulated') { if (state.hiking) g.start(); else g.stop(); }
      UI.toast(state.hiking ? '出发！' : '已暂停', 1);
    },
    onWater: function () {
      state.waterLastDrinkSec = Math.floor(simNow() / 1000);
      UI.toast('补水记录 ✓ 45 分钟后再提醒', 1);
      Voice.speak('喝三口，含一下再咽。');
    },
    onSOSCall: function () {
      window.location.href = 'tel:120';
    },
    onSOSCopy: function (text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { UI.toast('求助卡已复制', 1); })
          .catch(function () { UI.toast('复制失败，请手动长按选择', 2); });
      } else { UI.toast('当前环境不支持复制，请手动选择文本', 2); }
    },
    onSOSShare: function (text) {
      if (navigator.share) {
        navigator.share({ title: '旅伴 SOS', text: text }).catch(function () {});
      } else { callbacks.onSOSCopy(text); }
    },
    onChatSend: doChat,
    onChatVoice: function () {
      Voice.listenOnce(function (r) {
        if (r.ok) { $('chat-input').value = r.text; doChat(r.text); }
        else { UI.toast('语音识别不可用（' + r.reason + '），请打字', 2); }
      });
    },
    onCamStart: function () {
      var cam = $('cam-video');
      Photo.startCamera(cam, function (r) {
        state.photoState.cam = r.ok ? { ok: true } : { ok: false, reason: r.reason };
        if (!r.ok) UI.toast('相机不可用，已切示范帧模式（' + r.reason + '）', 2);
      });
    },
    onCamFlip: function () {
      var st = Photo.getState();
      st.facing = st.facing === 'environment' ? 'user' : 'environment';
      callbacks.onCamStart();
    },
    onCamCapture: function () {
      var r = Photo.capture($('cam-video'));
      if (r.ok) {
        state.photoState.photos = Photo.getState().photos;
        state.photosVersion++;
        UI.toast('已拍照（滤镜：' + (Photo.getState().filterId) + '）', 1);
        Voice.speak('拍好了。');
      } else { UI.toast('没有画面可拍（' + r.reason + '）', 2); }
    },
    onCamTimer: function () {
      var st = Photo.getState();
      var us = UI.getUIState();
      Photo.cancelTimer();
      us.timerLeft = CONFIG.photo.timerSecs[0];
      Photo.scheduleTimer(CONFIG.photo.timerSecs[0], function (left) {
        us.timerLeft = left;
        Voice.speak(String(left));
      }, function () {
        us.timerLeft = 0;
        callbacks.onCamCapture();
      });
    },
    onPoseNext: function () {
      var p = Photo.nextPose('manual');
      state.photoState.pose = p;
      Voice.speak(p.title);
    },
    onPoseScene: function () {
      /* 按当前位置推断场景：路线上下文（山顶/溪边），无上下文 → 轮换 */
      var scene = state.turn && state.turn.wpIndex > 3 && state.turn.wpIndex < 6 ? 'peak' :
        (state.turn && state.turn.rest ? 'rock' : null);
      var p = scene ? Photo.poseForScene(scene) : Photo.nextPose('scene');
      state.photoState.pose = p;
      Voice.speak(p.title);
    },
    onFilterChange: function (id) {
      Photo.applyFilter($('cam-video'), id);
      state.photoState.filterId = id;
      var f = Photo.getState();
      if (f && f.filterId === 'soft') Voice.speak('美颜滤镜已开。');
    },
    onPhotoDelete: function (id) {
      Photo.removePhoto(id);
      state.photoState.photos = Photo.getState().photos;
      state.photosVersion++;
    },
    onSheetOpen: function () { UI.renderSheet(snapshot()); },
    onSheetClose: function () { save(); },
    onRouteChange: function (id) { applyRoute(allRoutes().find(function (x) { return x.id === id; })); },
    onGpxFile: function (file) {
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () { importGpxText(String(reader.result || ''), file.name); };
      reader.onerror = function () { UI.toast('读取文件失败', 2); };
      reader.readAsText(file);
    },
    onGpxDelete: function (id) {
      var idx = userRoutes.findIndex(function (r) { return r.id === id; });
      if (idx < 0) return;
      var name = userRoutes[idx].name;
      userRoutes.splice(idx, 1);
      saveGpxRoutes();
      if (state.route.id === id) applyRoute(DATA.ROUTES[0]);
      UI.renderSheet(snapshot());
      UI.toast('已删除导入路线：' + name, 1);
    },
    onSensorMode: function (m) {
      state.sensorMode = m;
      sensors.stopAll(); startSensors();
      save();
    },
    onVoiceToggle: function (v) {
      state.voiceEnabled = v;
      Voice.setEnabled(v);
      if (v) Voice.speak('语音播报已开启。');
      save();
    },
    onKeyChange: function (k) {
      state.apiKey = String(k || '').trim();
      state.chatBackendLabel = state.apiKey ? '云端搭子（DeepSeek）' : '离线搭子';
      save();
    },
    onShareLocation: function (v) {
      state.shareLocation = !!v;
      save();
      UI.toast(v ? '坐标将随唠嗑发给云端搭子' : '坐标仅存本机，不发云端', 1);
    },
    onExportLog: function () {
      var txt = JSON.stringify(state.errors || [], null, 2);
      copyText(txt, function (ok) {
        UI.toast(ok ? '运行日志已复制（' + (state.errors || []).length + ' 条）' : '复制失败', ok ? 1 : 2);
      });
    },
    onTabChange: function (t) {
      if (t === 'cam' && state.photoState.cam.ok === null) {
        /* 打开拍照页才请求相机（省电 + 权限最小化） */
        Photo.startCamera($('cam-video'), function (r) {
          state.photoState.cam = r.ok ? { ok: true } : { ok: false, reason: r.reason };
          Photo.applyFilter($('cam-video'), state.photoState.filterId);
        });
      }
      if (t === 'cam') { Photo.applyFilter($('cam-video'), state.photoState.filterId); }
    },
    onSOSOpen: function () { Voice.speak('稳住，先深呼吸。跟着步骤一步步来。'); },
    onSOSClose: function () {}
  };

  function $(id) { return document.getElementById(id); }

  /* ---------------- 错误日志环（生产可观测：异常留痕可导出，不静默吞掉） ---------------- */
  function logError(where, message, extra) {
    try {
      state.errors.unshift({
        t: new Date().toISOString().slice(0, 19).replace('T', ' '),
        where: where,
        msg: String(message || '').slice(0, 200),
        extra: extra ? String(extra).slice(0, 200) : null
      });
      if (state.errors.length > 50) state.errors.length = 50;
      save();
    } catch (e) {}
  }
  function installErrorLog() {
    if (typeof window === 'undefined') return;
    window.addEventListener('error', function (e) {
      logError('window.onerror', e && e.message, e && (e.filename || '') + ':' + (e.lineno || 0));
    });
    window.addEventListener('unhandledrejection', function (e) {
      var r = e && e.reason;
      logError('unhandledrejection', r && r.message, null);
    });
  }
  function copyText(txt, cb) {
    function done(ok) { if (cb) cb(ok); }
    function legacy() {
      try {
        var ta = document.createElement('textarea');
        ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta); done(ok);
      } catch (e) { done(false); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { done(true); }, legacy);
    } else legacy();
  }

  /* ---------------- 调试钩子（测试/演示用） ---------------- */
  function debug() {
    return {
      state: function () { return snapshot(); },
      bus: function () { return bus; },
      sensors: function () { return sensors ? sensors.getReasons() : {}; },
      setFatigue: function (v) { state.fatigue = Engine.clamp(v, 0, 100); },
      setHR: function (v) { state.hr = v; },
      jump: function (m) {
        /* 演示跳点：状态层直接推进（不依赖 GPS provider 是否已回退），模拟 GPS 同步推进 */
        var g = sensors.ensure('gps');
        state.alongM = Engine.clamp(state.alongM + m, 0, state.routeTotalKm * 1000);
        state.kmDone = Math.max(state.kmDone, state.alongM);
        if (g && g.seek) g.seek(state.alongM);
      },
      tilt: function (dir) { bus.emit('ring:tilt-' + (dir === 'up' ? 'up' : 'down'), { beta: dir === 'up' ? 40 : -40 }); },
      tap: function () { bus.emit('motion:tap', { mag: 20 }); },
      swing: function () { bus.emit('motion:swing', { swing: 6 }); },
      speak: statusSpeak,
      sos: function () { UI.openSOS(); },
      setTime: function (ms) { state.simT += ms; },  /* 相对快进（调试） */
      chat: doChat,
      battery: function (v) { battery = v; },
      importGpx: function (text, name) { return importGpxText(text, name); },  /* 调试/测试：文本直导 */
      gpxRoutes: function () { return userRoutes.slice(); },
      errors: function () { return (state.errors || []).slice(); },
      logError: function (where, msg) { logError(where, msg, null); }  /* 调试：注入测试日志 */
    };
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    initState();
    installErrorLog();
    UI.init(callbacks);
    UI.setTab('nav');
    UI.renderTrip(snapshot());
    UI.renderChat(snapshot());
    UI.renderCam(snapshot());
    UI.renderSheet(snapshot());

    startSensors();
    bindGestures();

    /* 电池（真实） */
    if (navigator.getBattery) {
      navigator.getBattery().then(function (b) {
        battery = b.level;
        b.onlevelchange = function () { battery = b.level; };
      }).catch(function () {});
    } else { battery = 0.9; }

    /* 开场白 */
    setTimeout(function () {
      state.chatMsgs.push({
        role: 'assistant', text: '嗨，我是旅伴。路线「' + state.route.name + '」已就位，' +
          '全程 ' + state.routeTotalKm.toFixed(1) + ' 公里。出发前检查水和头灯，我盯着路、体力和天黑。',
        backend: 'mock'
      });
      state.chatVersion++;
      UI.renderChat(snapshot());
      Voice.speak('我是旅伴，路线已就位，出发前记得检查水和头灯。');
    }, 600);

    tickTimer = setInterval(tick, 1000);
    tick();
    window.LB = window.LB || {};
    window.LB.debug = debug;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
