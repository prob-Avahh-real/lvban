/* ============================================================
 * 旅伴 (lvban) — 拍照层：相机 + 滤镜 + 姿势卡 + 构图/光线引导 + 导出
 * 相机不可用时明确降级（示范帧 + 姿势卡），不报假成功。
 * ============================================================ */
(function (root, factory) {
  var mod = factory(typeof module === 'object' && module.exports ? require('./data.js') : root.LB.DATA,
                    typeof module === 'object' && module.exports ? require('./config.js') : root.LB.CONFIG);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.LB = root.LB || {}; root.LB.Photo = mod; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DATA, CONFIG) {
  'use strict';

  var state = {
    stream: null, facing: 'environment',
    filterId: CONFIG.photo.filterDefault,
    poseIdx: 0, seed: 0,
    photos: [], /* {id, dataUrl, ts, filter} */
    timer: null,
    camOk: null /* null=未试 true=可用 false=不可用(reason) */
  };

  function filterOf(id) {
    for (var i = 0; i < DATA.FILTERS.length; i++) if (DATA.FILTERS[i].id === id) return DATA.FILTERS[i];
    return DATA.FILTERS[0];
  }

  function startCamera(videoEl, cb) {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      state.camOk = false;
      cb({ ok: false, reason: 'no_getuserMedia' });
      return;
    }
    stopCamera();
    navigator.mediaDevices.getUserMedia({
      video: { facingMode: state.facing, width: { ideal: 1280 } }, audio: false
    }).then(function (s) {
      state.stream = s;
      state.camOk = true;
      videoEl.srcObject = s;
      videoEl.play().catch(function () {});
      cb({ ok: true });
    }).catch(function (err) {
      state.camOk = false;
      cb({ ok: false, reason: 'cam_' + (err && err.name ? err.name : 'error') });
    });
  }

  function stopCamera(videoEl) {
    if (state.stream) {
      state.stream.getTracks().forEach(function (t) { t.stop(); });
      state.stream = null;
    }
    if (videoEl) videoEl.srcObject = null;
  }

  function applyFilter(el, filterId) {
    state.filterId = filterId;
    var f = filterOf(filterId);
    el.style.filter = f.css || '';
  }

  function capture(videoEl) {
    if (!videoEl || !videoEl.videoWidth) return { ok: false, reason: 'no_frame' };
    var f = filterOf(state.filterId);
    var c = document.createElement('canvas');
    c.width = videoEl.videoWidth; c.height = videoEl.videoHeight;
    var ctx = c.getContext('2d');
    if (f.css) ctx.filter = f.css;
    ctx.drawImage(videoEl, 0, 0);
    var dataUrl = c.toDataURL('image/jpeg', 0.88);
    var photo = { id: 'p' + Date.now(), dataUrl: dataUrl, ts: Date.now(), filter: f.id };
    state.photos.unshift(photo);
    if (state.photos.length > 12) state.photos.pop();
    return { ok: true, photo: photo };
  }

  function scheduleTimer(sec, onTick, onDone) {
    var left = sec;
    onTick && onTick(left);
    state.timer = setInterval(function () {
      left--;
      if (left <= 0) { clearInterval(state.timer); state.timer = null; onDone(); }
      else onTick && onTick(left);
    }, 1000);
  }
  function cancelTimer() { if (state.timer) { clearInterval(state.timer); state.timer = null; } }

  /* 姿势卡：确定性轮换（同 seed 同结果） */
  function currentPose() { return DATA.POSES[state.poseIdx % DATA.POSES.length]; }
  function nextPose(seedStr) {
    state.seed = DATA.hashText((seedStr || '') + '|' + state.seed + '|' + Date.now());
    state.poseIdx = state.seed % DATA.POSES.length;
    return currentPose();
  }
  function poseForScene(scene) {
    var list = DATA.POSES.filter(function (p) { return p.scene === scene; });
    if (!list.length) return currentPose();
    return list[state.seed % list.length];
  }

  function removePhoto(id) {
    state.photos = state.photos.filter(function (p) { return p.id !== id; });
  }

  return {
    startCamera: startCamera, stopCamera: stopCamera, applyFilter: applyFilter,
    capture: capture, scheduleTimer: scheduleTimer, cancelTimer: cancelTimer,
    currentPose: currentPose, nextPose: nextPose, poseForScene: poseForScene,
    removePhoto: removePhoto,
    getState: function () { return state; },
    getFilters: function () { return DATA.FILTERS; },
    getScenes: function () { return DATA.SCENES; }
  };
});
