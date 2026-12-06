/* ============================================================
 * 旅伴 (lvban) — 传感器层：provider 策略表
 * 每个传感器有多个 provider（simulated / web / native），
 * 自动尝试真实源，失败/被拒 → 回退模拟并记录 reason（不伪装成功）。
 * 新增传感器 = 加一行策略 + 一个 provider 函数，总线不动。
 * ============================================================ */
(function (root, factory) {
  var mod = factory(typeof module === 'object' && module.exports ? require('./engine.js') : root.LB.Engine,
                    typeof module === 'object' && module.exports ? require('./config.js') : root.LB.CONFIG);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.LB = root.LB || {}; root.LB.Sensors = mod; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Engine, CONFIG) {
  'use strict';

  /* 事件发射器（最小实现，无 DOM） */
  function Emitter() {
    this.handlers = {};
  }
  Emitter.prototype.on = function (ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); };
  Emitter.prototype.off = function (ev, fn) {
    var hs = this.handlers[ev];
    if (!hs) return;
    var i = hs.indexOf(fn);
    if (i >= 0) hs.splice(i, 1);
  };
  Emitter.prototype.emit = function (ev, payload) {
    var hs = this.handlers[ev] || [];
    for (var i = 0; i < hs.length; i++) hs[i](payload);
  };

  /* ============ GPS ============ */
  function gpsSim(bus, route) {
    var state = { along: 0, wpIndex: 0, t: 0, active: false, speed: CONFIG.sim.walkMps };
    var timer = null;
    var segLen = [], cum = [], i, total = 0;
    for (i = 1; i < route.waypoints.length; i++) {
      var d = Engine.haversine(route.waypoints[i - 1], route.waypoints[i]);
      segLen.push(d); total += d; cum.push(total);
    }
    function posAt(along) {
      var j = 0;
      while (j < segLen.length - 1 && along > cum[j]) j++;
      var base = j === 0 ? 0 : cum[j - 1];
      var t = Math.min(1, Math.max(0, (along - base) / (segLen[j] || 1)));
      var A = route.waypoints[j], B = route.waypoints[j + 1];
      return { lat: A.lat + (B.lat - A.lat) * t, lng: A.lng + (B.lng - A.lng) * t,
               el: A.el + (B.el - A.el) * t };
    }
    function tick() {
      if (!state.active) return;
      state.t += 1;
      state.along += state.speed;
      if (state.along >= total) {
        state.along = total;
        bus.emit('gps:fix', { pos: route.waypoints[route.waypoints.length - 1], sim: true, arrived: true });
        bus.emit('gps:done', {});
        stop();
        return;
      }
      bus.emit('gps:fix', { pos: posAt(state.along), sim: true });
    }
    function start() { state.active = true; if (!timer) timer = setInterval(tick, 1000); }
    function stop() { state.active = false; clearInterval(timer); timer = null; }
    function seek(alongM) { state.along = Math.max(0, Math.min(total, alongM)); }
    return {
      kind: 'gps', provider: 'simulated', start: start, stop: stop, seek: seek,
      getState: function () { return state; }, reason: null
    };
  }

  function gpsWeb(bus, cfg) {
    var watchId = null, last = null, gotFix = false, silentTimer = null;
    function armSilence() {
      if (silentTimer) clearTimeout(silentTimer);
      silentTimer = setTimeout(function () {
        if (!gotFix) bus.emit('sensor:fallback', { sensor: 'gps', reason: 'gps_no_fix' });
      }, 20000);
    }
    function start() {
      if (!('geolocation' in (typeof navigator !== 'undefined' ? navigator : {}))) {
        bus.emit('sensor:fallback', { sensor: 'gps', reason: 'no_geolocation_api' });
        return;
      }
      watchId = navigator.geolocation.watchPosition(function (p) {
        var pos = { lat: p.coords.latitude, lng: p.coords.longitude,
                    acc: p.coords.accuracy, el: p.coords.altitude };
        /* 防瞬移：速度超上限丢弃 */
        if (last) {
          var dt = (p.timestamp - last.t) / 1000;
          if (dt > 0 && Engine.haversine(last.pos, pos) / dt > cfg.nav.speedCapMps) return;
        }
        last = { t: p.timestamp, pos: pos };
        gotFix = true;
        bus.emit('gps:fix', { pos: pos, sim: false });
      }, function (err) {
        bus.emit('sensor:fallback', { sensor: 'gps', reason: 'geolocation_' + err.code });
        stop();
      }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
      /* 20 秒没有任何定位（桌面/权限挂起）→ 诚实回退模拟 */
      armSilence();
    }
    function stop() {
      if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
      if (silentTimer) { clearTimeout(silentTimer); silentTimer = null; }
    }
    return { kind: 'gps', provider: 'web', start: start, stop: stop, reason: null };
  }

  /* Capacitor 原生 GPS（Android/iOS）：插件桥存在才启用，否则链式回退到 web/sim */
  function gpsNative(bus, cfg) {
    var watchId = null, last = null, gotFix = false;
    function plugin() {
      return (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins &&
              window.Capacitor.Plugins.Geolocation) || null;
    }
    function start() {
      if (typeof window === 'undefined' || !window.Capacitor || !window.Capacitor.isNativePlatform ||
          !window.Capacitor.isNativePlatform()) {
        bus.emit('sensor:fallback', { sensor: 'gps', reason: 'no_native_bridge' });
        return;
      }
      var G = plugin();
      if (!G || typeof G.watchPosition !== 'function') {
        bus.emit('sensor:fallback', { sensor: 'gps', reason: 'no_geolocation_plugin' });
        return;
      }
      G.watchPosition({ enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }, function (pos, err) {
        if (err) {
          bus.emit('sensor:fallback', { sensor: 'gps', reason: 'geolocation_' + (err.code || err.message || 'error') });
          stop();
          return;
        }
        var p = { lat: pos.latitude, lng: pos.longitude, acc: pos.accuracy, el: pos.altitude };
        /* 防瞬移：速度超上限丢弃（与 gpsWeb 同一规则） */
        if (last) {
          var dt = (pos.timestamp - last.t) / 1000;
          if (dt > 0 && Engine.haversine(last.pos, p) / dt > cfg.nav.speedCapMps) return;
        }
        last = { t: pos.timestamp, pos: p };
        gotFix = true;
        bus.emit('gps:fix', { pos: p, sim: false });
      }).then(function (id) {
        watchId = id;
      }).catch(function (e) {
        bus.emit('sensor:fallback', { sensor: 'gps', reason: 'geolocation_' + (e && e.message ? e.message : 'error') });
        stop();
      });
    }
    function stop() {
      var G = plugin();
      if (watchId && G && typeof G.clearWatch === 'function') G.clearWatch({ id: watchId }).catch(function () {});
      watchId = null;
    }
    return { kind: 'gps', provider: 'native', start: start, stop: stop, reason: null };
  }

  /* ============ 指南针（绝对朝向） ============ */
  function compassSim(bus, route) {
    var state = { heading: 0, active: false, target: null };
    var timer = null;
    function tick() {
      if (!state.active) return;
      if (state.target !== null) {
        var d = ((state.target - state.heading + 540) % 360) - 180;
        state.heading = (state.heading + d * 0.06 + ((Math.random() * 4) - 2) + 360) % 360;
      }
      bus.emit('compass:deg', { deg: state.heading, sim: true });
    }
    function start() { state.active = true; if (!timer) timer = setInterval(tick, 1000); }
    function stop() { state.active = false; clearInterval(timer); timer = null; }
    return {
      kind: 'compass', provider: 'simulated', start: start, stop: stop,
      pointTo: function (deg) { state.target = deg; }, reason: null
    };
  }

  function compassWeb(bus) {
    var started = false, silentTimer = null;
    function handler(e) {
      var deg = null;
      if (typeof e.webkitCompassHeading === 'number') deg = e.webkitCompassHeading;
      else if (typeof e.alpha === 'number' && typeof e.webkitCompassHeading !== 'number') {
        deg = 360 - e.alpha; /* deviceorientationabsolute 优先；普通事件做近似 */
      }
      if (typeof deg !== 'number' || isNaN(deg)) return; /* 幽灵事件防护 */
      armSilence();
      bus.emit('compass:deg', { deg: ((deg % 360) + 360) % 360, sim: false });
    }
    /* 静默超时：事件从未到来（桌面/无传感器）→ 诚实回退模拟 */
    function armSilence() {
      if (silentTimer) clearTimeout(silentTimer);
      silentTimer = setTimeout(function () {
        bus.emit('sensor:fallback', { sensor: 'compass', reason: 'no_compass_events' });
      }, 12000);
    }
    function start() {
      if (typeof window === 'undefined') {
        /* Node 测试环境：无设备事件源 → 诚实回退 */
        bus.emit('sensor:fallback', { sensor: 'compass', reason: 'no_compass_events' });
        return;
      }
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        DeviceOrientationEvent.requestPermission().then(function (r) {
          if (r !== 'granted') { bus.emit('sensor:fallback', { sensor: 'compass', reason: 'permission_' + r }); return; }
          attach();
        }).catch(function () { bus.emit('sensor:fallback', { sensor: 'compass', reason: 'permission_error' }); });
      } else { attach(); }
      armSilence();
    }
    function attach() {
      if (started) return;
      started = true;
      window.addEventListener('deviceorientation', handler, true);
    }
    function stop() {
      if (started) { window.removeEventListener('deviceorientation', handler, true); started = false; }
      if (silentTimer) { clearTimeout(silentTimer); silentTimer = null; }
    }
    return { kind: 'compass', provider: 'web', start: start, stop: stop, reason: null };
  }

  /* ============ 运动（手表/戒指/手杖手势） ============ */
  function motionWeb(bus) {
    var last = { t: 0, ax: 0, ay: 0, az: 0 };
    var frame = 0;
    function handler(e) {
      var a = e.accelerationIncludingGravity || {};
      /* 幽灵事件防护：全 null 读数直接丢弃 */
      if (typeof a.x !== 'number' || typeof a.y !== 'number' || typeof a.z !== 'number') return;
      frame++;
      if (frame % 6 !== 0) return; /* 节流 ~6 帧 */
      var mag = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
      var spike = mag - 9.8;
      if (spike > 8) bus.emit('motion:tap', { mag: mag });       /* 手杖点地 / 敲击 */
      var swing = Math.abs(a.x) + Math.abs(a.y);
      if (swing > 3 && spike <= 8) bus.emit('motion:swing', { swing: swing });
      last = { t: Date.now(), ax: a.x, ay: a.y, az: a.z };
    }
    function start() {
      if (typeof window === 'undefined') {
        bus.emit('sensor:fallback', { sensor: 'motion', reason: 'no_device_events' });
        return;
      }
      window.addEventListener('devicemotion', handler, true);
    }
    function stop() { if (typeof window !== 'undefined') window.removeEventListener('devicemotion', handler, true); }
    return { kind: 'motion', provider: 'web', start: start, stop: stop, reason: null };
  }

  function orientWeb(bus) {
    var frame = 0;
    function handler(e) {
      if (typeof e.beta !== 'number' || typeof e.gamma !== 'number') return; /* 幽灵防护 */
      frame++;
      if (frame % 8 !== 0) return; /* 节流 ~8 帧 */
      if (e.beta > 25) bus.emit('ring:tilt-up', { beta: e.beta });      /* 手环上倾 */
      else if (e.beta < -25) bus.emit('ring:tilt-down', { beta: e.beta });
      else if (Math.abs(e.gamma) > 25) bus.emit('ring:tilt-side', { gamma: e.gamma });
    }
    function start() {
      if (typeof window === 'undefined') {
        bus.emit('sensor:fallback', { sensor: 'ring', reason: 'no_device_events' });
        return;
      }
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        DeviceOrientationEvent.requestPermission().then(function (r) {
          if (r !== 'granted') { bus.emit('sensor:fallback', { sensor: 'ring', reason: 'permission_' + r }); return; }
          window.addEventListener('deviceorientation', handler, true);
        }).catch(function () { bus.emit('sensor:fallback', { sensor: 'ring', reason: 'permission_error' }); });
      } else { window.addEventListener('deviceorientation', handler, true); }
    }
    function stop() { if (typeof window !== 'undefined') window.removeEventListener('deviceorientation', handler, true); }
    return { kind: 'ring', provider: 'web', start: start, stop: stop, reason: null };
  }

  /* ============ 心率 ============ */
  function heartSim(bus, route) {
    var state = { bpm: 88, t: 0, active: false, drift: 0 };
    var timer = null;
    function gradeAt(along) {
      /* 按路线位置估算坡度 → 心率压力 */
      var stats = { i: 0 };
      var segLen = [], cum = [], i, total = 0;
      for (i = 1; i < route.waypoints.length; i++) {
        var d = Engine.haversine(route.waypoints[i - 1], route.waypoints[i]);
        segLen.push({ d: d, g: (route.waypoints[i].el - route.waypoints[i - 1].el) / Math.max(d, 1) * 100 });
        total += d; cum.push(total);
      }
      var j = 0;
      while (j < segLen.length - 1 && along > cum[j]) j++;
      return segLen[j].g;
    }
    function tick() {
      if (!state.active) return;
      state.t += 1;
      /* 体力疲劳影响 + 坡度影响 + 随机抖动：形成可复现的曲线形态 */
      state.drift += (Math.random() - 0.5) * 2;
      state.drift = Math.max(-6, Math.min(6, state.drift));
      var gradeBoost = Math.max(-4, Math.min(10, gradeAt(state.along || 0)));
      var base = CONFIG.sim.hrBase + (CONFIG.sim.hrPeak - CONFIG.sim.hrBase) * (state.t / 3600) + gradeBoost + state.drift;
      state.bpm = Math.round(Math.max(70, Math.min(185, base)));
      bus.emit('heart:bpm', { bpm: state.bpm, sim: true });
    }
    function start() { state.active = true; if (!timer) timer = setInterval(tick, 1000); }
    function stop() { state.active = false; clearInterval(timer); timer = null; }
    return {
      kind: 'heart', provider: 'simulated', start: start, stop: stop,
      setAlong: function (m) { state.along = m; }, reason: null
    };
  }

  /* BLE 心率带（Beta 接入点）：Web Bluetooth 标准服务 0x180D/0x2A37 */
  function heartBle(bus) {
    var silentTimer = null, gotData = false;
    function armSilence() {
      if (silentTimer) clearTimeout(silentTimer);
      silentTimer = setTimeout(function () {
        if (!gotData) bus.emit('sensor:fallback', { sensor: 'heart', reason: 'ble_no_data' });
      }, 15000);
    }
    function start() {
      if (typeof navigator === 'undefined' || !navigator.bluetooth) {
        bus.emit('sensor:fallback', { sensor: 'heart', reason: 'no_web_bluetooth' });
        return;
      }
      /* 桌面 Chrome 有 Web Bluetooth 但从未连上设备：静默超时回退模拟，避免心率永久为空 */
      armSilence();
    }
    function connect() {
      if (silentTimer) { clearTimeout(silentTimer); silentTimer = null; }
      return navigator.bluetooth.requestDevice({
        filters: [{ services: ['heart_rate'] }], optionalServices: []
      }).then(function (dev) {
        return dev.gatt.connect().then(function (srv) {
          return srv.getPrimaryService('heart_rate').then(function (svc) {
            return svc.getCharacteristic('heart_rate_measurement').then(function (ch) {
              ch.addEventListener('characteristicvaluechanged', function (e) {
                var v = e.target.value;
                var flag = v.getUint8(0);
                var bpm = flag & 1 ? v.getUint16(1, true) : v.getUint8(1);
                gotData = true;
                bus.emit('heart:bpm', { bpm: bpm, sim: false });
              });
              return ch.startNotifications();
            });
          });
        });
      }).catch(function (err) {
        bus.emit('sensor:fallback', { sensor: 'heart', reason: 'ble_' + (err && err.message ? err.message : 'error') });
        return null;
      });
    }
    function stop() {
      if (silentTimer) { clearTimeout(silentTimer); silentTimer = null; }
      gotData = false;
    }
    return { kind: 'heart', provider: 'ble', start: start, connect: connect, stop: stop, reason: null };
  }

  /* Capacitor BLE 心率带（Android/iOS）：@capacitor-community/bluetooth-le 桥 */
  function heartBleNative(bus) {
    var silenceTimer = null, gotData = false;
    function ble() {
      return (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins &&
              window.Capacitor.Plugins.BleClient) || null;
    }
    function armSilence() {
      if (silenceTimer) clearTimeout(silenceTimer);
      /* 原生 BLE 配对需要用户手势 → 8 秒未连上即诚实回退（web BLE → 模拟） */
      silenceTimer = setTimeout(function () {
        if (!gotData) bus.emit('sensor:fallback', { sensor: 'heart', reason: 'ble_connect_manual' });
      }, 8000);
    }
    function start() {
      if (typeof window === 'undefined' || !window.Capacitor || !window.Capacitor.isNativePlatform ||
          !window.Capacitor.isNativePlatform()) {
        bus.emit('sensor:fallback', { sensor: 'heart', reason: 'no_native_bridge' });
        return;
      }
      var B = ble();
      if (!B || typeof B.initialize !== 'function') {
        bus.emit('sensor:fallback', { sensor: 'heart', reason: 'no_ble_plugin' });
        return;
      }
      /* 桥在且平台原生 → 停在本级等用户手势 connect()，超时未连再回退 */
      armSilence();
    }
    function connect() {
      var B = ble();
      if (!B) { bus.emit('sensor:fallback', { sensor: 'heart', reason: 'no_ble_plugin' }); return Promise.resolve(null); }
      if (silenceTimer) { clearTimeout(silenceTimer); silenceTimer = null; }
      /* 标准心率服务 0x180D / 测量特征 0x2A37（与 Web Bluetooth 版同一协议） */
      return B.initialize({ androidNeverForLocation: true }).then(function () {
        return B.requestDevice({ services: ['180d'], optionalServices: [] });
      }).then(function (dev) {
        return B.connect(dev.deviceId).then(function () {
          return B.startNotifications(dev.deviceId, '180d', '2a37', function (value) {
            var flag = value.getUint8(0);
            var bpm = flag & 1 ? value.getUint16(1, true) : value.getUint8(1);
            gotData = true;
            bus.emit('heart:bpm', { bpm: bpm, sim: false });
          });
        });
      }).catch(function (err) {
        bus.emit('sensor:fallback', { sensor: 'heart', reason: 'ble_' + (err && err.message ? err.message : 'error') });
        return null;
      });
    }
    function stop() {
      if (silenceTimer) { clearTimeout(silenceTimer); silenceTimer = null; }
      gotData = false;
    }
    return { kind: 'heart', provider: 'native', start: start, connect: connect, stop: stop, reason: null };
  }

  /* ============ 装配 ============ */
  /* 策略表：每传感器一条 provider 链，链序 = 优先级（真实源优先，末级通常是模拟）。
   * 新增传感器 = 加一行 byName + 一条 chain，管理器与总线不动。
   * CONFIG.sensors.chainOrder 可按传感器覆盖链序（参数化，不写死）。 */
  var STRATEGY = {
    gps:     { byName: { native: gpsNative, web: gpsWeb, sim: gpsSim }, chain: ['native', 'web', 'sim'] },
    compass: { byName: { web: compassWeb, sim: compassSim }, chain: ['web', 'sim'] },
    motion:  { byName: { web: motionWeb }, chain: ['web'] },
    ring:    { byName: { web: orientWeb }, chain: ['web'] },
    heart:   { byName: { native: heartBleNative, ble: heartBle, sim: heartSim }, chain: ['native', 'ble', 'sim'] }
  };

  function createManager(bus, route, mode) {
    var active = {};
    var reasons = {};
    var handlers = {};   /* 每传感器的 fallback 订阅，stopAll 回收，防路由切换后累积 */

    function chainFns(sensor) {
      var s = STRATEGY[sensor];
      if (!s) return [];
      var order = (CONFIG.sensors && CONFIG.sensors.chainOrder && CONFIG.sensors.chainOrder[sensor]) || s.chain;
      var out = [];
      for (var i = 0; i < order.length; i++) {
        var fn = s.byName[order[i]];
        if (fn) out.push(fn);
      }
      return out;
    }

    function activate(sensor, idx) {
      var fns = chainFns(sensor);
      var fn = idx < fns.length ? fns[idx] : null;
      if (!fn) { active[sensor] = null; return null; }
      var inst = fn(bus, route, CONFIG);
      inst._idx = idx;
      /* 先登记再启动：同步 fallback（如 Node 无 window、桌面无 Web Bluetooth）也能命中 */
      active[sensor] = inst;
      inst.start();
      return inst;
    }

    function ensure(sensor) {
      if (active[sensor]) return active[sensor];
      var fns = chainFns(sensor);
      if (!fns.length) return null;
      if (!handlers[sensor]) {
        handlers[sensor] = function (p) {
          if (p.sensor !== sensor) return;
          var cur = active[sensor];
          if (!cur) return;
          reasons[sensor] = p.reason;
          if (cur._idx >= fns.length - 1) return;   /* 末级（如模拟）不再下探 */
          cur.stop && cur.stop();
          var next = activate(sensor, cur._idx + 1);
          /* 重入防护：若下一级同步 fallback（内层已继续推进），事件由内层发，外层不发陈旧值 */
          if (active[sensor] !== next) return;
          bus.emit('sensor:changed', {
            sensor: sensor, provider: next ? next.provider : 'off', reason: p.reason
          });
        };
        bus.on('sensor:fallback', handlers[sensor]);
      }
      var firstIdx = mode === 'sim' ? fns.length - 1 : 0;
      activate(sensor, firstIdx);
      return active[sensor];
    }

    function stopAll() {
      for (var k in active) { if (active[k] && active[k].stop) active[k].stop(); }
      for (var k2 in handlers) { bus.off('sensor:fallback', handlers[k2]); }
      handlers = {};
      active = {};
    }
    function getReasons() { return reasons; }
    return { ensure: ensure, stopAll: stopAll, getReasons: getReasons, STRATEGY: STRATEGY };
  }

  return { Emitter: Emitter, createManager: createManager, STRATEGY: STRATEGY };
});
