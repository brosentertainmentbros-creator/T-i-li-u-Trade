/*! TradePro AI – Cuộc gọi số 03 (gọi video). Không chứa API key: token tạm lấy từ worker.
 *  Mic BẬT → âm thanh gửi tới Gemini Live, AI nghe & trả lời. Mic TẮT → không gửi gì, AI không nghe.
 *  Nói chen → AI dừng. Phiên hết hạn/rớt mạng → tự nối phiên mới, chỉ gửi lại ngữ cảnh dạng chữ (không phát lại câu cũ). */
(function () {
  'use strict';
  var LIVE = 'https://nghetrader-ai.tinhcaemloan1.workers.dev/live-token';
  var CFG = window.CALL_CFG || {};
  var MODE_ID = CFG.mode || 'expert-live';   // trang khác (vd An Phú) đặt window.CALL_CFG = { mode: 'anphu-live' }
  var $ = function (id) { return document.getElementById(id); };
  var WORKLET = "class P extends AudioWorkletProcessor{constructor(){super();this.b=[];this.r=sampleRate/16000;this.acc=0}" +
    "process(i){var c=i[0]&&i[0][0];if(!c)return true;for(var k=0;k<c.length;k++){this.acc+=1;if(this.acc>=this.r){this.acc-=this.r;var v=Math.max(-1,Math.min(1,c[k]));this.b.push(v<0?v*32768:v*32767)}}" +
    "if(this.b.length>=640){this.port.postMessage(new Int16Array(this.b).buffer,[]);this.b=[]}return true}}registerProcessor('tp-mic',P);";

  var state = 'idle';           // idle | connecting | listening | speaking
  var quietSince = 0, lastVoice = 0, nudges = 0, nudgeT = null;   // nhắc khi khách im lặng (CFG.nudgeMs)
  var micOn = true, L = null, out = null, sources = [], playHead = 0, timer = null, startedAt = 0, context = [];

  function b64(buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); }
  function remember(line) { context.push(line); while (context.join('\n').length > 6000) context.shift(); }

  // ---------- Giao diện ----------
  function set(s, msg) {
    if (s !== state) quietSince = Date.now();
    state = s; document.body.dataset.s = s;
    var v = $('vid');
    var w = $('idle'), go = function (x) { var p = x.play(); if (p && p.catch) p.catch(function () {}); };
    if (s === 'speaking') { try { v.currentTime = 0; } catch (e) {} go(v); } else { v.pause(); }
    go(w);   // video đứng chờ luôn chạy nền, bị video nói che khi AI trả lời
    $('stop').disabled = s !== 'speaking';
    $('mic').dataset.off = String(!micOn); $('mic').setAttribute('aria-label', micOn ? 'Tắt micro' : 'Bật micro');
    $('status').textContent = msg || ({ connecting: 'Đang kết nối…', listening: micOn ? 'Đang nghe…' : 'Mic đang tắt · bật mic khi muốn hỏi', speaking: 'Đang trả lời · nói chen để ngắt' }[s] || '');
  }
  function cap(text) { var c = $('cap'); c.replaceChildren(); if (text) { var sp = document.createElement('span'); sp.textContent = text; c.append(sp); } }
  function tick() { var s = Math.floor((Date.now() - startedAt) / 1000); $('timer').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }

  // ---------- Âm thanh ra ----------
  function play(data, rate) {
    if (!out) return;
    var bin = atob(data), n = bin.length >> 1, f = new Float32Array(n);
    for (var i = 0; i < n; i++) { var v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); f[i] = (v >= 32768 ? v - 65536 : v) / 32768; }
    var buf = out.createBuffer(1, n, rate || 24000); buf.copyToChannel(f, 0);
    var src = out.createBufferSource(); src.buffer = buf; src.connect(out.destination);
    var at = Math.max(out.currentTime + 0.03, playHead); src.start(at); playHead = at + buf.duration;
    sources.push(src);
    src.onended = function () { sources = sources.filter(function (x) { return x !== src; }); if (!sources.length && L && state === 'speaking') set('listening'); };
  }
  function silence() { sources.forEach(function (s) { s.onended = null; try { s.stop(); } catch (x) {} }); sources = []; playHead = 0; }

  // ---------- Công cụ tính toán (chạy bằng code trên máy) ----------
  function runTool(name, a) {
    if (!window.HedgeCalc || !$('calc')) return { loi: 'Trang này không có công cụ tính' };
    try {
      if (name === 'quy_doi_don_vi') return { ket_qua: HedgeCalc.convert(a.gia_tri, a.tu, a.sang) };
      var r = a.loai === 'quyen_chon' ? HedgeCalc.option(a) : a.loai === 'collar' ? HedgeCalc.collar(a)
        : a.loai === 'tung_phan' ? HedgeCalc.staged(a) : a.loai === 'cuon_chieu' ? HedgeCalc.rolling(a) : HedgeCalc.linear(a);
      var t = $('calcTable'); t.replaceChildren();
      HedgeCalc.table(r).forEach(function (x) { var tr = document.createElement('tr'), th = document.createElement('th'), td = document.createElement('td'); th.textContent = x.nhan; td.textContent = x.gia_tri; tr.append(th, td); t.append(tr); });
      $('calcTitle').textContent = 'Mô phỏng' + (a.hang_hoa ? ' · ' + a.hang_hoa : '') + (a.don_vi ? ' (' + a.don_vi + ')' : '');
      $('calc').hidden = false;
      return r;
    } catch (e) { return { loi: e.message }; }
  }

  // Công cụ mạng chỉ dùng cho trang An Phú; công cụ tính hiện hữu vẫn chạy đồng bộ.
  async function weatherTool(a) {
    try {
      var r = await fetch(LIVE.replace(/\/live-token$/, '/weather'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ place: a.place }), signal: AbortSignal.timeout(20000) });
      var result = await r.json();
      return r.ok ? result : { loi: result.message || 'Không lấy được dự báo thời tiết', error: result.error };
    } catch (e) { return { loi: 'Không lấy được dự báo thời tiết; hãy hỏi lại khu vực hoặc nói chưa có dữ liệu.' }; }
  }

  // ---------- Cuộc gọi ----------
  // Kết nối sẵn phiên AI khi mở trang (chưa bật mic, chưa gửi âm thanh) → bấm gọi là nói được ngay
  function prewarm() { if (L || document.hidden) return; var g = L = { gen: 0, user: '', bot: '', tries: 0, live: false, active: false }; connect(g); }
  async function start() {
    if (L && L.active) return;
    var g = L && !L.failed ? L : (L = { gen: 0, user: '', bot: '', tries: 0, live: false });
    g.active = true; g.bornAt = g.bornAt || Date.now();
    try { out = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 }); } catch (e) { out = new (window.AudioContext || window.webkitAudioContext)(); }
    out.resume();
    try { g.inCtx = new AudioContext(); g.inCtx.resume(); } catch (e) {}
    micOn = true; context = []; TX = []; startedAt = Date.now(); tick(); timer = setInterval(tick, 1000);
    set('connecting', 'Đang mở micro…');
    try { g.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); }
    catch (e) { if (L === g) { end(); cap('Chưa được phép dùng micro · bấm ổ khóa cạnh địa chỉ trang → cho phép Micro rồi gọi lại'); } return; }
    if (L !== g) { g.stream.getTracks().forEach(function (t) { t.stop(); }); return; }
    try {
      if (!g.inCtx) g.inCtx = new AudioContext();
      await g.inCtx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })));
      g.src = g.inCtx.createMediaStreamSource(g.stream); g.node = new AudioWorkletNode(g.inCtx, 'tp-mic');
      g.node.port.onmessage = function (e) { if (micOn) { var a = new Int16Array(e.data), sum = 0; for (var i = 0; i < a.length; i += 4) sum += a[i] * a[i]; if (Math.sqrt(sum / (a.length / 4)) > 900) lastVoice = Date.now(); }
        if (L === g && micOn && g.live && g.ws && g.ws.readyState === 1) g.ws.send(JSON.stringify({ realtimeInput: { audio: { data: b64(e.data), mimeType: 'audio/pcm;rate=16000' } } })); };
      g.src.connect(g.node);
    } catch (e) { end(); cap('Trình duyệt này chưa thu âm được · dùng Chrome bản mới'); return; }
    if (g.live && g.ws && g.ws.readyState === 1) set('listening'); else if (!g.ws || g.ws.readyState > 1) connect(g); else set('connecting');
  }

  async function connect(g) {
    if (L !== g) return;
    var gen = ++g.gen; g.live = false;
    if (g.ws) { var old = g.ws; old.onclose = old.onmessage = null; setTimeout(function () { try { old.close(); } catch (x) {} }, 1500); }
    if (g.active) set('connecting', g.tries ? 'Đang nối lại…' : 'Đang kết nối…');
    var tk;
    try { tk = await (await fetch(LIVE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: MODE_ID }) })).json(); } catch (e) { tk = null; }
    if (L !== g || g.gen !== gen) return;
    if (!tk || !tk.token) return retry(g, tk && tk.upstream === 429 ? 'Hệ thống AI đang quá tải' : 'Chưa kết nối được AI');
    var ws = g.ws = new WebSocket(tk.ws + '?access_token=' + encodeURIComponent(tk.token));
    ws.onopen = function () {
      ws.send(JSON.stringify({ setup: { model: 'models/' + tk.model,
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: tk.voice || CFG.voice || 'Charon' } } } },
        systemInstruction: { parts: [{ text: tk.prompt || '' }] }, tools: tk.tools, realtimeInputConfig: tk.realtimeInputConfig,
        inputAudioTranscription: {}, outputAudioTranscription: {} } }));
    };
    ws.onmessage = async function (ev) {
      if (L !== g || g.gen !== gen) return;
      var txt = typeof ev.data === 'string' ? ev.data : await ev.data.text();
      if (L !== g || g.gen !== gen) return;
      var m; try { m = JSON.parse(txt); } catch (x) { return; }
      if (m.setupComplete) {
        g.live = true; g.tries = 0; quietSince = Date.now();
        if (CFG.nudgeMs && !nudgeT) nudgeT = setInterval(checkQuiet, 250);
        if (context.length) ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: '[Ngữ cảnh trước đó – chỉ ghi nhớ, không trả lời]\n' + context.slice(-30).join('\n') }] }], turnComplete: false } }));
        if (g.active) set('listening'); return;
      }
      if (m.goAway) { connect(g); return; }
      if (m.toolCall && g.active) {
        var calls = m.toolCall.functionCalls || [];
        if (MODE_ID === 'anphu-live' && calls.some(function (fc) { return fc.name === 'tra_thoi_tiet'; })) {
          var responses = await Promise.all(calls.map(async function (fc) {
            var result = fc.name === 'tra_thoi_tiet' ? await weatherTool(fc.args || {}) : runTool(fc.name, fc.args || {});
            return { id: fc.id, name: fc.name, response: { result: result } };
          }));
          if (L === g && g.gen === gen && g.active && g.ws === ws && ws.readyState === 1)
            ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
          return;
        }
        ws.send(JSON.stringify({ toolResponse: { functionResponses: (m.toolCall.functionCalls || []).map(function (fc) { return { id: fc.id, name: fc.name, response: { result: runTool(fc.name, fc.args || {}) } }; }) } }));
        return;
      }
      var sc = m.serverContent; if (!sc || !g.active) return;
      if (sc.interrupted) { silence(); g.drop = false; flush(g); set('listening'); }
      if (sc.inputTranscription && sc.inputTranscription.text) { nudges = 0; lastVoice = Date.now(); if (g.bot) flush(g); g.user += sc.inputTranscription.text; cap(g.user.trim()); }
      if (sc.outputTranscription && sc.outputTranscription.text && !g.drop) { if (g.user) flush(g); g.bot += sc.outputTranscription.text; cap(g.bot.trim()); }
      ((sc.modelTurn && sc.modelTurn.parts) || []).forEach(function (pt) {
        if (pt.inlineData && /audio/.test(pt.inlineData.mimeType || '') && !g.drop) {
          play(pt.inlineData.data, +(String(pt.inlineData.mimeType).match(/rate=(\d+)/) || [0, 24000])[1]);
          if (state !== 'speaking') set('speaking');
        }
      });
      if (sc.turnComplete) { g.drop = false; flush(g); if (!sources.length) set('listening'); }
    };
    ws.onclose = function () { if (L === g && g.gen === gen) retry(g, 'Mất kết nối'); };
    ws.onerror = function () {};
  }
  function retry(g, why) {
    if (L !== g) return; silence(); g.live = false;
    if (!g.active) { if (++g.tries > 3) { g.failed = true; L = null; } else setTimeout(function () { connect(g); }, 2000 * g.tries); return; }
    if (++g.tries > 3) { end(); cap(why + ' · bấm gọi lại'); return; }
    set('connecting', why + ' · đang nối lại…'); setTimeout(function () { connect(g); }, 1200 * g.tries);
  }
  var TX = [];   // nội dung cuộc gọi (cho trang muốn lưu thông tin khách, vd An Phú); chỉ trong bộ nhớ trang
  function turn(role, text) { TX.push({ role: role, text: text }); try { document.dispatchEvent(new CustomEvent('call-turn', { detail: { transcript: TX.slice() } })); } catch (e) {} }
  function flush(g) {
    if (g.user.trim()) { remember('Người nói: ' + g.user.trim()); turn('user', g.user.trim()); }
    if (g.bot.trim()) { remember('TradePro AI: ' + g.bot.trim()); turn('bot', g.bot.trim()); }
    g.user = ''; g.bot = '';
  }
  // Khách im lặng quá CFG.nudgeMs (mic đang bật, AI không nói) → nhắc AI chủ động hỏi 1 câu; tối đa CFG.nudgeMax lần liên tiếp
  function checkQuiet() {
    var g = L; if (!g || !g.active || !g.live || !micOn || state !== 'listening' || sources.length) return;
    var now = Date.now(), ms = CFG.nudgeMs;
    if (now - quietSince < ms || now - lastVoice < ms || nudges >= (CFG.nudgeMax || 3)) return;
    nudges++; quietSince = now;
    try { g.ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: '[Hệ thống: khách đang im lặng vài giây (lần ' + nudges + '). Hãy chủ động nói 1 câu ngắn, tự nhiên để giữ cuộc trò chuyện: ' + (TX.length ? 'hỏi tiếp đúng mạch đang nói hoặc gợi ý bước tiếp theo' : 'chào ngắn, giới thiệu em là trợ lý tư vấn và hỏi khách cần tư vấn gì') + '. Không nhắc tới việc khách im lặng.]' }] }], turnComplete: true } })); } catch (e) {}
  }
  function end() {
    var g = L; L = null;
    if (g && g.active) { flush(g); try { document.dispatchEvent(new CustomEvent('call-end', { detail: { transcript: TX.slice() } })); } catch (e) {} }
    TX = [];
    clearInterval(timer); clearInterval(nudgeT); nudgeT = null; nudges = 0; silence();
    if (g) {
      g.gen++;
      try { g.ws && (g.ws.onclose = null, g.ws.close()); } catch (e) {}
      try { g.node && g.node.disconnect(); g.src && g.src.disconnect(); } catch (e) {}
      try { g.stream && g.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      try { g.inCtx && g.inCtx.close(); } catch (e) {}
    }
    if (out) { out.close().catch(function () {}); out = null; }
    context = []; if ($('calc')) $('calc').hidden = true; cap(''); $('timer').textContent = '00:00';
    set('idle');
    setTimeout(prewarm, 1500);
  }

  // ---------- Nút ----------
  $('start').onclick = start;
  $('end').onclick = end;
  $('mic').onclick = function () {
    micOn = !micOn;
    if (!micOn && L && L.live && L.ws && L.ws.readyState === 1) {
      // báo AI luồng âm thanh tạm dừng → câu đang nói dở được chốt; sau đó AI không nghe gì nữa
      try { L.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } })); } catch (e) {}
    }
    set(state);
  };
  $('stop').onclick = function () { if (L) { silence(); L.drop = true; flush(L); set('listening'); } };
  if ($('calcClose')) $('calcClose').onclick = function () { $('calc').hidden = true; };
  window.addEventListener('pagehide', function () { if (L) { var g = L; L = null; g.gen++; try { g.ws && (g.ws.onclose = null, g.ws.close()); } catch (e) {} } });
  set('idle');
  prewarm();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) prewarm(); });
  window.__expertDebug = { get state() { return state; }, get L() { return L; }, get micOn() { return micOn; }, runTool: runTool };
})();
