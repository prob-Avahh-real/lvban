/* ============================================================
 * 旅伴 (lvban) — 语音层：TTS 播报（离线可用）+ STT 输入（能力检测）
 * ============================================================ */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.LB = root.LB || {}; root.LB.Voice = mod; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var state = { enabled: true, rate: 1.05, speaking: false };
  var sttSupported = (typeof window !== 'undefined') &&
    (window.SpeechRecognition || window.webkitSpeechRecognition);

  function pickVoice() {
    if (typeof speechSynthesis === 'undefined') return null;
    var vs = speechSynthesis.getVoices();
    var prefer = ['zh-CN', 'zh-Hans', 'zh'];
    for (var i = 0; i < prefer.length; i++) {
      for (var j = 0; j < vs.length; j++) {
        if (vs[j].lang && vs[j].lang.indexOf(prefer[i]) === 0) return vs[j];
      }
    }
    return null;
  }

  function speak(text, opts) {
    opts = opts || {};
    if (!state.enabled || typeof speechSynthesis === 'undefined' || !text) return false;
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      var v = pickVoice();
      if (v) u.voice = v;
      u.lang = 'zh-CN';
      u.rate = opts.rate || state.rate;
      u.onstart = function () { state.speaking = true; };
      u.onend = u.onerror = function () { state.speaking = false; };
      speechSynthesis.speak(u);
      return true;
    } catch (e) { return false; }
  }

  function stop() { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); state.speaking = false; }

  /* STT：一次性识别。不支持时返回 {ok:false, reason:'no_stt'}，不假装成功。 */
  function listenOnce(cb) {
    if (!sttSupported) { cb({ ok: false, reason: 'no_stt' }); return; }
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    var rec = new SR();
    rec.lang = 'zh-CN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    var done = false;
    rec.onresult = function (e) {
      done = true;
      cb({ ok: true, text: e.results[0][0].transcript });
    };
    rec.onerror = function (e) { done = true; cb({ ok: false, reason: 'stt_' + e.error }); };
    rec.onend = function () { if (!done) cb({ ok: false, reason: 'stt_end_no_result' }); };
    try { rec.start(); } catch (e) { cb({ ok: false, reason: 'stt_start_error' }); }
  }

  return {
    speak: speak, stop: stop, listenOnce: listenOnce,
    setEnabled: function (v) { state.enabled = v; },
    setRate: function (r) { state.rate = r; },
    isEnabled: function () { return state.enabled; },
    sttSupported: function () { return !!sttSupported; },
    isSpeaking: function () { return state.speaking; }
  };
});
