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
    function start() { window.addEventListener('devicemotion', handler, true); }
    function stop() { window.removeEventListener('devicemotion', handler, true); }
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
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        DeviceOrientationEvent.requestPermission().then(function (r) {
          if (r !== 'granted') { bus.emit('sensor:fallback', { sensor: 'ring', reason: 'permission_' + r }); return; }
          window.addEventListener('deviceorientation', handler, true);
        }).catch(function () { bus.emit('sensor:fallback', { sensor: 'ring', reason: 'permission_error' }); });
      } else { window.addEventListener('deviceorientation', handler, true); }
    }
    function stop() { window.removeEventListener('deviceorientation', handler, true); }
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

  /* ============ 装配 ============ */
  /* 策略表：优先级 = 真实源优先，失败回退模拟。 */
  var STRATEGY = {
    gps:     { real: gpsWeb,     sim: gpsSim },
    compass: { real: compassWeb, sim: compassSim },
    motion:  { real: motionWeb,  sim: null },
    ring:    { real: orientWeb,  sim: null },
    heart:   { real: heartBle,   sim: heartSim }
  };

  function createManager(bus, route, mode) {
    var active = {};
    var reasons = {};
    function ensure(sensor) {
      if (active[sensor]) return active[sensor];
      var s = STRATEGY[sensor];
      var inst = null;
      if (mode !== 'sim' && s.real && typeof navigator !== 'undefined') {
        inst = s.real(bus, CONFIG);
        bus.on('sensor:fallback', function (p) {
          if (p.sensor !== sensor) return;
          reasons[sensor] = p.reason;
          if (active[sensor] && active[sensor].provider !== 'simulated') {
            active[sensor].stop && active[sensor].stop();
            if (s.sim) {
              var sim = s.sim(bus, route, CONFIG);
              active[sensor] = sim;
              sim.start();
            } else { active[sensor] = null; }
            bus.emit('sensor:changed', { sensor: sensor, provider: active[sensor] ? 'simulated' : 'off', reason: p.reason });
          }
        });
        /* 先登记再启动：同步 fallback（如桌面无 Web Bluetooth）也能命中 */
        active[sensor] = inst;
        inst.start();
      } else if (s.sim) {
        inst = s.sim(bus, route, CONFIG);
        active[sensor] = inst;
        inst.start();
      }
      return active[sensor];
    }
    function stopAll() {
      for (var k in active) { if (active[k] && active[k].stop) active[k].stop(); }
      active = {};
    }
    function getReasons() { return reasons; }
    return { ensure: ensure, stopAll: stopAll, getReasons: getReasons, STRATEGY: STRATEGY };
  }

  return { Emitter: Emitter, createManager: createManager, STRATEGY: STRATEGY };
});
