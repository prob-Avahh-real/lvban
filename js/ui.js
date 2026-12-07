/* ============================================================
 * 旅伴 (lvban) — UI 层：行程 / 唠嗑 / 拍照 / 手表 / 预警 / SOS / 设置
 * 纯渲染：输入 state 快照 → 输出 DOM。事件一律回调 main。
 * 手表布局与手势由 CSS media query + 手势事件驱动，不写页面特判。
 * ============================================================ */
(function (root, factory) {
  var mod = factory(typeof module === 'object' && module.exports ? require('./data.js') : root.LB.DATA,
                    typeof module === 'object' && module.exports ? require('./engine.js') : root.LB.Engine);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.LB = root.LB || {}; root.LB.UI = mod; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DATA, Engine) {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var cb = {}; /* main 注册的回调 */
  var uiState = { tab: 'nav', watchPage: 0, sheetOpen: false, sosOpen: false,
                  camOpen: false, gridOn: true, timerLeft: 0, chatVersion: -1, photosVersion: -1 };

  /* ---------------- 小工具 ---------------- */
  function fmtKm(m) { return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(2) + ' km'; }
  function fmtMin(min) { return min >= 60 ? Math.floor(min / 60) + 'h' + (min % 60 ? ' ' + (min % 60) + 'm' : '') : min + ' min'; }

  function arrowSvg(deg, cls) {
    return '<svg class="turn-arrow ' + (cls || '') + '" viewBox="0 0 24 24"><path d="M12 2 L18 12 L12 10 L6 12 Z" fill="currentColor" transform="rotate(' +
      (deg % 360) + ' 12 12)"/></svg>';
  }

  function toast(msg, level) {
    var box = $('toasts');
    while (box.children.length >= 3) box.removeChild(box.firstChild);
    var el = document.createElement('div');
    el.className = 'toast lv' + (level || 1);
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () { el.classList.add('out'); setTimeout(function () { el.remove(); }, 400); }, 4200);
  }

  /* ---------------- 行程页 ---------------- */
  function stampFor(zone) {
    return '<div class="stamp" style="color:' + zone.color + ';border-color:' + zone.color + '">' +
      zone.label + '</div>';
  }

  function renderTrip(s) {
    $('route-name').textContent = s.route.name;
    $('route-area').textContent = s.route.area;
    $('km-big').textContent = (s.kmDone / 1000).toFixed(2);
    $('km-total').textContent = (s.routeTotalKm).toFixed(1);
    $('climb-val').textContent = s.climbDone + ' / ' + s.route.climbM;
    $('stamp-holder').innerHTML = stampFor(s.zone);
    $('progress-bar').style.width = Math.min(100, s.kmDone / Math.max(1, s.routeTotalKm * 1000) * 100) + '%';
    $('progress-pct').textContent = Math.min(100, Math.round(s.kmDone / Math.max(1, s.routeTotalKm * 1000) * 100)) + '%';

    $('stat-hr').textContent = s.hr ? Math.round(s.hr) : '--';
    $('stat-fatigue').textContent = Math.round(s.fatigue);
    $('stat-fatigue').style.color = s.zone.color;
    $('stat-sunset').textContent = s.sunset && s.sunset.min >= 0 ? Math.round(s.sunset.min) + '′' : '已落';
    $('stat-water').textContent = s.waterNextMin !== null ? s.waterNextMin + '′' : '--';

    /* 罗盘 */
    var cd = s.heading !== null ? Math.round(s.heading) : 0;
    $('compass-label').textContent = s.heading !== null ? Engine.compassLabel(s.heading) + ' ' + cd + '°' : '无罗盘';
    var cs = document.getElementById('compass-svg');
    if (cs) {
      cs.querySelector('.c-needle').setAttribute('transform', 'rotate(' + (s.routeBearing || 0) + ' 60 60)');
      cs.querySelector('.c-user').setAttribute('transform', 'rotate(' + (-cd) + ' 60 60)');
    }

    /* 下一拐点 */
    var t = s.turn;
    if (t && !s.arrived) {
      $('turn-card').style.display = '';
      $('turn-name').textContent = t.name + (t.rest ? ' · 休息点' : '');
      $('turn-dist').textContent = fmtKm(t.distM);
      $('turn-dir').innerHTML = arrowSvg(t.turnDeg || 0, '');
      $('turn-dir-text').textContent = t.dirText || '';
      $('turn-tip').textContent = t.tip || '';
    } else {
      $('turn-card').style.display = 'none';
    }

    /* 迷你地图 */
    renderMiniMap(s);

    /* 休息点 */
    var r = s.restNext;
    if (r && !s.arrived) {
      $('rest-card').style.display = '';
      $('rest-info').innerHTML = '<b>下个休息点</b> · <span>' + esc(r.name) + '</span> · 还有 ' +
        fmtKm(r.distM) + '（' + r.reason + '）';
    } else {
      $('rest-card').style.display = 'none';
    }

    /* 预警流 */
    renderAlerts(s);

    /* 状态徽标 */
    $('mode-badge').textContent = s.sensorBadge;
    $('mode-badge').className = 'badge ' + (s.sensorBadge === '演示数据' ? 'badge-sim' : 'badge-real');
    $('btn-start').textContent = s.hiking ? '暂停' : '出发';
    $('btn-start').className = 'btn btn-start ' + (s.hiking ? 'on' : '');
  }

  function renderMiniMap(s) {
    var map = $('minimap');
    if (!map) return;
    var W = 320, H = 110, pad = 14;
    var wps = s.route.waypoints;
    var pts = [];
    var i, latMin = 90, latMax = -90, lngMin = 180, lngMax = -180;
    for (i = 0; i < wps.length; i++) {
      latMin = Math.min(latMin, wps[i].lat); latMax = Math.max(latMax, wps[i].lat);
      lngMin = Math.min(lngMin, wps[i].lng); lngMax = Math.max(lngMax, wps[i].lng);
    }
    var spanLat = Math.max(0.0001, latMax - latMin), spanLng = Math.max(0.0001, lngMax - lngMin);
    function X(p) { return pad + (p.lng - lngMin) / spanLng * (W - 2 * pad); }
    function Y(p) { return H - pad - (p.lat - latMin) / spanLat * (H - 2 * pad); }
    var dPath = '', i2;
    /* 超长轨迹（GPX 500 点）按 ≤150 点抽样画线，保渲染性能；首尾必保留 */
    var step = wps.length > 150 ? Math.ceil(wps.length / 150) : 1;
    for (i = 0; i < wps.length; i += step) {
      var x = X(wps[i]), y = Y(wps[i]);
      /* 手绘抖动 */
      if (pts.length > 0) {
        var px = pts[pts.length - 1];
        var mx = (px.x + x) / 2 + ((i % 3) - 1) * 1.5, my = (px.y + y) / 2 + ((i % 5) - 2) * 1.5;
        dPath += ' Q ' + mx.toFixed(1) + ' ' + my.toFixed(1) + ' ' + x.toFixed(1) + ' ' + y.toFixed(1);
      } else { dPath = 'M ' + x.toFixed(1) + ' ' + y.toFixed(1); }
      pts.push({ x: x, y: y });
    }
    var lastI = wps.length - 1;
    if (lastI % step !== 0) {
      var lx = X(wps[lastI]), ly = Y(wps[lastI]);
      var px2 = pts[pts.length - 1];
      dPath += ' Q ' + ((px2.x + lx) / 2).toFixed(1) + ' ' + ((px2.y + ly) / 2).toFixed(1) + ' ' + lx.toFixed(1) + ' ' + ly.toFixed(1);
      pts.push({ x: lx, y: ly });
    }
    /* 已走部分（简化：按 alongM 比例取折线点） */
    var walked = 'M ' + pts[0].x + ' ' + pts[0].y;
    var ratio = Math.min(1, s.alongM / Math.max(1, s.routeTotalKm * 1000));
    var nPts = Math.max(2, Math.round(ratio * (pts.length - 1) + 1));
    for (i2 = 1; i2 < nPts; i2++) walked += ' L ' + pts[i2].x.toFixed(1) + ' ' + pts[i2].y.toFixed(1);
    var pos = s.pos ? { x: X(s.pos), y: Y(s.pos) } : { x: pts[0].x, y: pts[0].y };
    var restDots = '';
    var rests = s.rests || [];
    for (i = 0; i < rests.length; i++) {
      var wp = wps[rests[i].wpIndex];
      restDots += '<circle cx="' + X(wp).toFixed(1) + '" cy="' + Y(wp).toFixed(1) + '" r="2.6" fill="#C99A2E" stroke="#F7F3E8" stroke-width="1"/>';
    }
    var next = s.turn && s.turn.wpIndex !== undefined ? wps[s.turn.wpIndex] : null;
    var nextDot = next ? '<circle cx="' + X(next).toFixed(1) + '" cy="' + Y(next).toFixed(1) + '" r="5" fill="none" stroke="#E07A3F" stroke-width="2"/>' : '';
    map.innerHTML =
      '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' +
      '<path d="' + dPath + '" fill="none" stroke="#8FB59A" stroke-width="2.2" stroke-linecap="round"/>' +
      '<path d="' + walked + '" fill="none" stroke="#E07A3F" stroke-width="2.6" stroke-linecap="round"/>' +
      restDots + nextDot +
      '<circle cx="' + pos.x.toFixed(1) + '" cy="' + pos.y.toFixed(1) + '" r="4.2" fill="#3D6B52" stroke="#F7F3E8" stroke-width="1.6"/>' +
      '</svg>';
  }

  function renderAlerts(s) {
    var feed = $('alert-feed');
    if (!feed) return;
    var items = s.alerts.slice(0, 5);
    if (!items.length) { feed.innerHTML = '<div class="feed-empty">暂无提醒，一切正常。</div>'; return; }
    var html = '';
    for (var i = 0; i < items.length; i++) {
      var a = items[i];
      var lv = ['', '贴心', '注意', '立即行动'][a.level] || '注意';
      html += '<div class="alert-item lv' + a.level + '"><span class="alert-tag">' + lv + '</span>' +
        '<span class="alert-time">' + a.timeText + '</span><span class="alert-msg">' + esc(a.msg) + '</span></div>';
    }
    feed.innerHTML = html;
  }

  /* ---------------- 唠嗑页 ---------------- */
  function renderChat(s) {
    if (s.chatVersion === uiState.chatVersion) return;
    uiState.chatVersion = s.chatVersion;
    var box = $('chat-msgs');
    var html = '';
    for (var i = 0; i < s.chatMsgs.length; i++) {
      var m = s.chatMsgs[i];
      html += '<div class="msg ' + m.role + '"><div class="bubble">' + esc(m.text) +
        (m.role === 'assistant' && m.backend === 'mock' ? '<span class="msg-meta">离线搭子</span>' :
         m.role === 'assistant' && m.fallbackReason ? '<span class="msg-meta">网络不畅，已切换离线搭子</span>' : '') +
        '</div></div>';
    }
    box.innerHTML = html;
    box.scrollTop = box.scrollHeight;
    $('chat-backend-badge').textContent = s.chatBackendLabel;
  }

  function esc(t) {
    return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------------- 拍照页 ---------------- */
  function renderCam(s) {
    var st = s.photoState;
    /* 姿势卡 */
    var pose = st.pose;
    $('pose-art').innerHTML = DATA.poseArt(pose);
    $('pose-title').textContent = pose.title;
    $('pose-desc').textContent = pose.desc;
    $('pose-steps').innerHTML = pose.steps.map(function (x, i) {
      return '<li><b>' + (i + 1) + '</b> ' + x + '</li>';
    }).join('');
    $('pose-tip').textContent = pose.tip;
    $('pose-scene').textContent = DATA.SCENES[pose.scene] || pose.scene;

    /* 滤镜行 */
    var fhtml = '';
    var filters = st.filters;
    for (var i = 0; i < filters.length; i++) {
      var f = filters[i];
      fhtml += '<button class="chip' + (f.id === st.filterId ? ' on' : '') + '" data-filter="' + f.id + '">' + f.label +
        (f.beauty ? ' ✦' : '') + '</button>';
    }
    $('filter-row').innerHTML = fhtml;

    /* 光线角度建议 */
    if (s.angleTip) {
      $('angle-tip').style.display = '';
      $('angle-tip-text').textContent = s.angleTip;
    } else { $('angle-tip').style.display = 'none'; }

    /* 相机状态 */
    var cam = st.cam;
    $('cam-stage').className = 'cam-stage ' + (cam.ok ? 'live' : 'off');
    $('cam-note').style.display = cam.ok ? 'none' : '';
    $('cam-note').textContent = cam.reason === 'no_getuserMedia' ? '当前环境不支持相机，示范帧 + 姿势卡模式'
      : cam.reason ? '相机不可用（' + cam.reason + '），已切示范帧 + 姿势卡模式' : '正在请求相机…';
    $('btn-cam-start').style.display = cam.ok ? 'none' : '';
    $('btn-cam-start').textContent = cam.reason ? '重试相机' : '打开相机';
    $('btn-flip').style.display = cam.ok ? '' : 'none';
    $('btn-capture').disabled = !cam.ok;
    $('btn-timer').disabled = !cam.ok;

    /* 定时倒计时 */
    $('timer-badge').style.display = uiState.timerLeft > 0 ? '' : 'none';
    $('timer-badge').textContent = uiState.timerLeft;

    /* 照片条 */
    if (s.photosVersion !== uiState.photosVersion) {
      uiState.photosVersion = s.photosVersion;
      var phtml = '';
      for (var j = 0; j < st.photos.length; j++) {
        var p = st.photos[j];
        phtml += '<div class="photo-item"><img src="' + p.dataUrl + '" alt="' + esc(p.id) + '">' +
          '<button class="photo-del" data-photo="' + esc(p.id) + '">×</button>' +
          '<a class="photo-dl" href="' + p.dataUrl + '" download="lvban-' + esc(p.id) + '.jpg">保存</a></div>';
      }
      $('photos-strip').innerHTML = phtml;
    }
  }

  /* ---------------- 手表页 ---------------- */
  function renderWatch(s) {
    var page0 = $('watch-page0'), page1 = $('watch-page1');
    page0.style.display = uiState.watchPage === 0 ? '' : 'none';
    page1.style.display = uiState.watchPage === 1 ? '' : 'none';

    $('w-hr').textContent = s.hr ? Math.round(s.hr) : '--';
    $('w-fatigue-fill').style.width = Math.min(100, s.fatigue) + '%';
    $('w-fatigue-fill').style.background = s.zone.color;
    $('w-zone').textContent = s.zone.label;
    var t = s.turn;
    $('w-turn-name').textContent = t && !s.arrived ? t.name : '终点';
    $('w-turn-dist').textContent = t && !s.arrived ? fmtKm(t.distM) : '';
    $('w-progress').textContent = Math.min(100, Math.round(s.kmDone / Math.max(1, s.routeTotalKm * 1000) * 100)) + '%';
    $('w-sunset').textContent = s.sunset && s.sunset.min >= 0 ? '日落 ' + Math.round(s.sunset.min) + '′' : '已日落';
    $('w-time').textContent = s.timeText;
    if (s.heading !== null) {
      $('w-heading').textContent = Engine.compassLabel(s.heading);
    }
    $('w-help-pos').textContent = s.pos ? s.pos.lat.toFixed(5) + ', ' + s.pos.lng.toFixed(5) + (s.pos.el ? ' 海拔' + Math.round(s.pos.el) + 'm' : '') : '--';
    $('w-help-route').textContent = s.route.name;
  }

  /* ---------------- SOS 流程 ---------------- */
  function renderSOS(s) {
    if (!uiState.sosOpen) { $('sos').style.display = 'none'; return; }
    $('sos').style.display = 'block';
    var steps = DATA.SOS_FLOW.map(function (x, i) {
      return '<div class="sos-step"><b>' + (i + 1) + '. ' + x.t + '</b><p>' + x.d + '</p></div>';
    }).join('');
    $('sos-steps').innerHTML = steps;
    $('sos-pos').textContent = s.pos ? '经纬度：' + s.pos.lat.toFixed(5) + ', ' + s.pos.lng.toFixed(5) +
      (s.pos.el ? '  海拔 ' + Math.round(s.pos.el) + 'm' : '') : '';
    $('sos-card').textContent =
      '【旅伴 SOS】我可能遇到困难：' + (s.pos ? '位置 ' + s.pos.lat.toFixed(5) + ',' + s.pos.lng.toFixed(5) +
        (s.pos.el ? ' 海拔' + Math.round(s.pos.el) + 'm' : '') : '') +
      '，正在「' + s.route.name + '」徒步，时间 ' + s.timeText + '。' +
      '体力状态：' + s.zone.label + '。' +
      '（该信息由旅伴 App 生成，请勿回复，直接电话联系确认。）';
  }

  /* ---------------- 设置面板 ---------------- */
  function renderSheet(s) {
    $('sheet').style.display = uiState.sheetOpen ? 'block' : 'none';
    if (!uiState.sheetOpen) return;
    $('sheet-route-select').innerHTML = s.routes.map(function (r, i) {
      return '<option value="' + esc(r.id) + '"' + (r.id === s.route.id ? ' selected' : '') + '>' +
        (r.kind === 'gpx' ? '📄 ' : '') + esc(r.name) + '（' + r.estKm + 'km / ' + fmtMin(r.estMin) + '）</option>';
    }).join('');
    var gpxRoutes = (s.userRoutes || []).filter(function (r) { return r.kind === 'gpx'; });
    $('sheet-gpx-list').innerHTML = gpxRoutes.length ?
      gpxRoutes.map(function (r) {
        return '<div style="display:flex;justify-content:space-between;align-items:center;background:#F1EBDD;border-radius:10px;padding:8px 12px;margin-bottom:6px;font-size:13px;gap:8px;">' +
          '<span>' + esc(r.name) + '<br><small style="color:rgba(38,57,47,.5);">' + r.waypoints.length +
          ' 点 · ' + r.estKm + 'km · 爬升 ' + r.climbM + 'm</small></span>' +
          '<button class="btn" data-gpx-del="' + r.id + '" style="flex:none;background:var(--alarm);color:#fff;padding:6px 12px;font-size:12px;">删除</button></div>';
      }).join('') :
      '<div class="hint" style="padding:2px 0;">暂无导入路线</div>';
    $('sheet-mode').value = s.sensorMode;
    $('sheet-shareloc').checked = !!s.shareLocation;
    $('sheet-voice').checked = s.voiceEnabled;
    $('sheet-key').value = s.apiKey || '';
  }

  /* ---------------- 事件绑定 ---------------- */
  function on(id, ev, fn) {
    var el = $(id);
    if (el) el.addEventListener(ev, fn);
  }

  function init(callbacks) {
    cb = callbacks || {};
    /* Tab */
    on('tab-nav', 'click', function () { setTab('nav'); });
    on('tab-chat', 'click', function () { setTab('chat'); });
    on('tab-cam', 'click', function () { setTab('cam'); });

    /* 行程页 */
    on('btn-start', 'click', function () { cb.onStartToggle(); });
    on('btn-water', 'click', function () { cb.onWater(); });
    on('btn-sos', 'click', function () { openSOS(); });
    on('btn-sos-close', 'click', function () { closeSOS(); });
    on('btn-sos-call', 'click', function () { cb.onSOSCall(); });
    on('btn-sos-copy', 'click', function () { cb.onSOSCopy($('sos-card').textContent); });
    on('btn-sos-share', 'click', function () { cb.onSOSShare($('sos-card').textContent); });

    /* 唠嗑 */
    on('btn-chat-send', 'click', function () { cb.onChatSend($('chat-input').value); $('chat-input').value = ''; });
    on('chat-input', 'keydown', function (e) { if (e.key === 'Enter') { cb.onChatSend($('chat-input').value); $('chat-input').value = ''; } });
    on('btn-chat-voice', 'click', function () { cb.onChatVoice(); });

    /* 拍照 */
    on('btn-cam-start', 'click', function () { cb.onCamStart(); });
    on('btn-flip', 'click', function () { cb.onCamFlip(); });
    on('btn-capture', 'click', function () { cb.onCamCapture(); });
    on('btn-timer', 'click', function () { cb.onCamTimer(); });
    on('btn-grid', 'click', function () { uiState.gridOn = !uiState.gridOn; $('cam-grid').style.display = uiState.gridOn ? '' : 'none'; });
    on('btn-pose-next', 'click', function () { cb.onPoseNext(); });
    on('btn-pose-scene', 'click', function () { cb.onPoseScene(); });
    on('filter-row', 'click', function (e) {
      var b = e.target.closest('[data-filter]');
      if (b) cb.onFilterChange(b.getAttribute('data-filter'));
    });
    on('photos-strip', 'click', function (e) {
      var d = e.target.closest('[data-photo]');
      if (d) cb.onPhotoDelete(d.getAttribute('data-photo'));
    });

    /* 设置 */
    on('btn-settings', 'click', function () { uiState.sheetOpen = true; cb.onSheetOpen(); });
    on('btn-sheet-close', 'click', function () { uiState.sheetOpen = false; cb.onSheetClose(); });
    on('sheet-route-select', 'change', function (e) { cb.onRouteChange(e.target.value); });
    on('sheet-mode', 'change', function (e) { cb.onSensorMode(e.target.value); });
    on('sheet-shareloc', 'change', function (e) { cb.onShareLocation(e.target.checked); });
    on('sheet-voice', 'change', function (e) { cb.onVoiceToggle(e.target.checked); });
    on('sheet-key', 'change', function (e) { cb.onKeyChange(e.target.value); });
    on('btn-export-log', 'click', function () { cb.onExportLog(); });

    /* GPX 导入 */
    on('btn-gpx-pick', 'click', function () { $('sheet-gpx-file').click(); });
    on('sheet-gpx-file', 'change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) cb.onGpxFile && cb.onGpxFile(f);
    });
    on('sheet-gpx-list', 'click', function (e) {
      var b = e.target.closest('[data-gpx-del]');
      if (b) cb.onGpxDelete && cb.onGpxDelete(b.getAttribute('data-gpx-del'));
    });

    /* 手表（主屏 ↔ 求助卡翻页） */
    on('w-sos', 'click', function () { uiState.watchPage = uiState.watchPage === 0 ? 1 : 0; });
    on('w-back', 'click', function () { uiState.watchPage = 0; });
  }

  function setTab(t) {
    uiState.tab = t;
    ['nav', 'chat', 'cam'].forEach(function (k) {
      $('view-' + k).className = 'view' + (k === t ? ' active' : '');
      $('tab-' + k).className = k === t ? 'tab on' : 'tab';
    });
    cb.onTabChange && cb.onTabChange(t);
  }

  function openSOS() { uiState.sosOpen = true; cb.onSOSOpen && cb.onSOSOpen(); }
  function closeSOS() { uiState.sosOpen = false; cb.onSOSClose && cb.onSOSClose(); }

  return {
    init: init, setTab: setTab, renderTrip: renderTrip, renderChat: renderChat,
    renderCam: renderCam, renderWatch: renderWatch, renderSOS: renderSOS,
    renderSheet: renderSheet, toast: toast, openSOS: openSOS, closeSOS: closeSOS,
    getUIState: function () { return uiState; },
    esc: esc,
    fmtKm: fmtKm, fmtMin: fmtMin
  };
});
