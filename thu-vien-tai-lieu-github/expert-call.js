/*! TradePro AI – Cuộc gọi số 03 (tọa đàm). Không chứa API key: token tạm lấy từ worker. */
(function () {
  'use strict';
  var LIVE = 'https://nghetrader-ai.tinhcaemloan1.workers.dev/live-token';
  var $ = function (id) { return document.getElementById(id); };
  var F = new ExpertFloor.Floor({ voiceMode: true });
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var rec = null, muted = false, timer = null, startedAt = 0, poll = null;
  var out = null, sources = [], playHead = 0;
  var cur = null;                    // { turn, ws, abort, text, timeout }
  var context = [];                  // lời nói gần đây (chỉ trong bộ nhớ trang, không lưu)
  var pending = [];                  // câu nói sau lượt AI gần nhất (cho nút Mời)

  // ---------- Giao diện ----------
  var LABEL = { idle: 'Chưa bắt đầu', standby: 'Đang lắng nghe · chờ anh Tâm hoặc khách mời', waiting: 'Đã nghe gọi tên · đang chờ nói hết câu hỏi…', thinking: 'Đang chuẩn bị câu trả lời…', speaking: 'TradePro AI đang trả lời' };
  var MODE = 'call';                 // 'call' = gọi video (mặc định) · 'panel' = tọa đàm (chỉ trả lời khi được gọi tên)
  var C = { state: 'idle' };         // trạng thái chế độ gọi video
  function ui(msg) {
    var s = MODE === 'call' ? C.state : F.state; document.body.dataset.state = s; document.body.dataset.mode = MODE;
    if (MODE === 'call' && !msg) msg = { idle: 'Chưa bắt đầu', standby: 'Đang nghe · cứ hỏi trực tiếp, em trả lời ngay', thinking: 'Đang kết nối…', speaking: 'TradePro AI đang trả lời · nói chen để ngắt' }[s];
    $('status').textContent = msg || LABEL[s];
    var on = s !== 'idle';
    $('start').hidden = on; $('end').hidden = !on;
    $('invite').disabled = !on || s === 'thinking' || s === 'speaking';
    $('stop').disabled = !(s === 'thinking' || s === 'speaking' || s === 'waiting'); $('invite').hidden = MODE === 'call';
    $('mic').disabled = !on;
    $('mic').dataset.muted = String(muted);
    var hearing = MODE === 'call' ? !!(L && L.live) : !!rec;
    $('micState').textContent = !on ? 'Mic tắt' : muted ? 'Mic đang tắt' : hearing ? 'Mic đang nghe (không ghi âm)' : 'Mic đang mở…';
    var v = $('avatarVid'), tag = $('stageTag');
    if (v) { if (s === 'speaking') { var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); } else { v.pause(); try { v.currentTime = 0; } catch (x) {} } }
    if (tag) tag.textContent = s === 'speaking' ? '● ĐANG TRẢ LỜI' : s === 'thinking' ? '● ĐANG SUY NGHĨ' : s === 'waiting' ? '● ĐANG NGHE CÂU HỎI' : on ? '● ĐANG LẮNG NGHE' : '● SẴN SÀNG';
    $('conn').textContent = !on ? 'Ngoại tuyến' : MODE === 'call' ? (L && L.live ? '● Đã kết nối' : 'Đang kết nối…') : s === 'thinking' || s === 'speaking' ? 'Đang kết nối AI' : 'Sẵn sàng';
  }
  function caption(who, text) {
    var box = $('captions'), p = document.createElement('p');
    p.className = who === 'ai' ? 'ai' : 'hu';
    p.textContent = (who === 'ai' ? 'TradePro AI: ' : '') + text;
    box.append(p); while (box.children.length > 6) box.firstChild.remove();
    box.scrollTop = box.scrollHeight; return p;
  }
  function remember(line) { context.push(line); while (context.join('\n').length > 6000) context.shift(); }

  // ---------- Nhận dạng giọng nói tại trình duyệt (để nắm ngữ cảnh + nghe câu gọi) ----------
  function listen() {
    if (!SR || muted || F.state === 'idle' || rec) return;
    var r = rec = new SR(); r.lang = 'vi-VN'; r.continuous = true; r.interimResults = true;
    r.onresult = function (e) {
      if (rec !== r) return;
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var t = e.results[i][0].transcript.trim(), fin = e.results[i].isFinal; if (!t) continue;
        var act = F.hear(t, fin);
        if (act === 'bargein') { stopAI('Đã dừng vì có người nói · mời lại khi cần'); }
        if (fin && F.state !== 'speaking' && F.state !== 'thinking') { remember('Người nói: ' + t); pending.push(t); pending = pending.slice(-3); caption('hu', t); }
        if (act === 'collect') ui();
      }
    };
    r.onerror = function (e) {
      if (rec !== r) return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') { rec = null; muted = true; $('askRow').hidden = false; ui('Không mở được mic · kiểm tra quyền micro (vẫn dùng được ô gõ câu hỏi + nút Mời)'); }
    };
    r.onend = function () { if (rec === r) { rec = null; setTimeout(listen, 300); } };
    try { r.start(); } catch (x) { rec = null; }
    ui();
  }
  function stopListen() { var r = rec; rec = null; if (r) { r.onend = null; r.onresult = null; try { r.abort(); } catch (x) {} } }

  // ---------- Âm thanh ra ----------
  function play(b64, rate) {
    var bin = atob(b64), n = bin.length >> 1, f = new Float32Array(n);
    for (var i = 0; i < n; i++) { var v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); f[i] = (v >= 32768 ? v - 65536 : v) / 32768; }
    var buf = out.createBuffer(1, n, rate || 24000); buf.copyToChannel(f, 0);
    var src = out.createBufferSource(); src.buffer = buf; src.connect(out.destination);
    var at = Math.max(out.currentTime + 0.05, playHead); src.start(at); playHead = at + buf.duration;
    sources.push(src); var turn = cur && cur.turn;
    src.onended = function () { sources = sources.filter(function (x) { return x !== src; }); if (!sources.length && cur && cur.turn === turn && cur.done) finishTurn(); };
  }
  function silence() { sources.forEach(function (s) { s.onended = null; try { s.stop(); } catch (x) {} }); sources = []; playHead = 0; }

  // ---------- Một lượt được mời ----------
  function closeCur() {
    if (!cur) return; var c = cur; cur = null; clearTimeout(c.timeout);
    if (c.abort) try { c.abort.abort(); } catch (x) {}
    if (c.ws) { c.ws.onmessage = c.ws.onclose = c.ws.onerror = null; try { c.ws.close(); } catch (x) {} }
  }
  function stopAI(msg) { closeCur(); silence(); F.cancel(); ui(msg || 'Đã dừng · chỉ trả lời khi được mời lại'); }
  function finishTurn() {
    var c = cur; if (!c) return;
    if (c.text) remember('TradePro AI: ' + c.text.trim());
    closeCur(); F.playbackDrained(c.turn); pending = []; ui('Đã trả lời xong · đang chờ anh Tâm');
  }
  function fail(turn, msg) { if (!cur || cur.turn !== turn) return; stopAI(msg); }

  async function ask(question) {
    question = String(question || '').trim();
    if (!question) { ui('Chưa nghe được câu hỏi · nói lại hoặc gõ vào ô câu hỏi rồi bấm Mời'); return; }
    var turn = F.invite(); if (!turn) return;
    ui(); caption('hu', '→ ' + question);
    var c = cur = { turn: turn, text: '', done: false, abort: new AbortController(), heard: false };
    c.timeout = setTimeout(function () { if (cur === c && !c.heard) fail(turn, 'AI phản hồi quá lâu · bấm Mời AI trả lời để thử lại'); }, 25000);
    try {
      var r = await fetch(LIVE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'expert' }), signal: c.abort.signal });
      var tk = await r.json();
      if (cur !== c || !F.canGenerate(turn)) return;
      if (!r.ok || !tk.token) return fail(turn, r.status === 429 ? 'Hệ thống AI đang quá tải · thử lại sau ít phút' : 'Chưa kết nối được AI · thử lại');
      var ws = c.ws = new WebSocket(tk.ws + '?access_token=' + encodeURIComponent(tk.token));
      ws.onopen = function () {
        ws.send(JSON.stringify({ setup: { model: 'models/' + tk.model,
          generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: tk.voice || 'Charon' } } } },
          systemInstruction: { parts: [{ text: tk.prompt || '' }] }, tools: tk.tools, outputAudioTranscription: {} } }));
      };
      ws.onmessage = async function (ev) {
        if (cur !== c) return;                                         // gói của lượt cũ: bỏ
        var txt = typeof ev.data === 'string' ? ev.data : await ev.data.text();
        if (cur !== c) return;
        var m; try { m = JSON.parse(txt); } catch (x) { return; }
        if (m.setupComplete) {
          var ctx = context.slice(-40).join('\n');
          ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text:
            'NGỮ CẢNH (máy nhận dạng lời nói, có thể sai chính tả):\n' + (ctx || '(chưa có)') +
            '\n\nCÂU HỎI ĐƯỢC MỜI TRẢ LỜI (một lượt):\n' + question }] }], turnComplete: true } }));
          return;
        }
        if (m.toolCall) {
          if (!F.canGenerate(turn)) return;
          c.tools = (c.tools || 0) + 1;
          var res = (m.toolCall.functionCalls || []).map(function (fc) { return { id: fc.id, name: fc.name, response: { result: runTool(fc.name, fc.args || {}) } }; });
          ws.send(JSON.stringify({ toolResponse: { functionResponses: res } })); return;
        }
        var sc = m.serverContent; if (!sc) return;
        if (sc.outputTranscription && sc.outputTranscription.text) {
          c.text += sc.outputTranscription.text; F.aiText(turn, sc.outputTranscription.text);
          if (!c.cap) c.cap = caption('ai', ''); c.cap.textContent = 'TradePro AI: ' + c.text;
        }
        var parts = (sc.modelTurn && sc.modelTurn.parts) || [];
        parts.forEach(function (pt) {
          if (pt.inlineData && /audio/.test(pt.inlineData.mimeType || '') && F.canPlay(turn)) {
            c.heard = true; play(pt.inlineData.data, +(String(pt.inlineData.mimeType).match(/rate=(\d+)/) || [0, 24000])[1]);
            if (F.state !== 'speaking') { F.audioStarted(turn); ui(); }
          }
        });
        if (sc.turnComplete && !c.heard && c.tools && !c.nudged && F.canGenerate(turn)) {
          // Có lúc mô hình kết thúc lượt ngay sau khi nhận kết quả công cụ mà chưa nói: nhắc đọc kết quả (1 lần).
          c.nudged = true;
          ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: '[Hệ thống: bảng tính đã hiện trên màn hình. Hãy trả lời câu hỏi được mời bằng giọng nói, dựa đúng kết quả công cụ vừa trả về.]' }] }], turnComplete: true } }));
          return;
        }
        if (sc.turnComplete) {
          F.modelDone(turn); c.done = true;
          try { ws.close(); } catch (x) {}
          if (!sources.length) finishTurn();
        }
      };
      ws.onclose = function () { if (cur === c && !c.done) fail(turn, 'Mất kết nối với AI · bấm Mời AI trả lời để hỏi lại (không phát lại câu cũ)'); };
      ws.onerror = function () {};
    } catch (e) { if (cur === c) fail(turn, 'Chưa kết nối được AI · kiểm tra mạng rồi thử lại'); }
  }

  // ---------- Công cụ tính toán (chạy bằng code trên máy) ----------
  function runTool(name, a) {
    try {
      var r;
      if (name === 'quy_doi_don_vi') return { ket_qua: HedgeCalc.convert(a.gia_tri, a.tu, a.sang) };
      if (a.loai === 'quyen_chon') r = HedgeCalc.option(a);
      else if (a.loai === 'collar') r = HedgeCalc.collar(a);
      else if (a.loai === 'tung_phan') r = HedgeCalc.staged(a);
      else if (a.loai === 'cuon_chieu') r = HedgeCalc.rolling(a);
      else r = HedgeCalc.linear(a);
      showTable(r, a); return r;
    } catch (e) { return { loi: e.message }; }
  }
  function showTable(r, a) {
    var rows = HedgeCalc.table(r), t = $('calcTable'); t.replaceChildren();
    rows.forEach(function (x) { var tr = document.createElement('tr'), th = document.createElement('th'), td = document.createElement('td'); th.textContent = x.nhan; td.textContent = x.gia_tri; tr.append(th, td); t.append(tr); });
    $('calcTitle').textContent = 'Mô phỏng' + (a.hang_hoa ? ' · ' + a.hang_hoa : '') + (a.don_vi ? ' (' + a.don_vi + ')' : '');
    $('calc').hidden = false;
  }

  // ---------- CHẾ ĐỘ GỌI VIDEO: mic trực tiếp vào Gemini Live, nói chen là AI dừng ----------
  var WORKLET = "class P extends AudioWorkletProcessor{constructor(){super();this.b=[];this.r=sampleRate/16000;this.acc=0}" +
    "process(i){var c=i[0]&&i[0][0];if(!c)return true;for(var k=0;k<c.length;k++){this.acc+=1;if(this.acc>=this.r){this.acc-=this.r;var v=Math.max(-1,Math.min(1,c[k]));this.b.push(v<0?v*32768:v*32767)}}" +
    "if(this.b.length>=640){this.port.postMessage(new Int16Array(this.b).buffer,[]);this.b=[]}return true}}registerProcessor('tp-mic',P);";
  function b64(buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); }
  var L = null;                      // phiên gọi video hiện tại { ws, gen, stream, inCtx, node, src, user, bot, cap, drop, tries }
  function setC(st, msg) { C.state = st; ui(msg); }
  async function callStart() {
    var g = L = { gen: 1, user: '', bot: '', tries: 0 };
    try { g.inCtx = new AudioContext(); g.inCtx.resume(); } catch (e) {}     // tạo ngay trong lúc bấm nút (iPhone/Chrome yêu cầu)
    setC('thinking', 'Đang mở micro…');
    try { g.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); }
    catch (e) { if (L === g) { L = null; setC('idle', 'Chưa được phép dùng micro · bấm biểu tượng ổ khóa trên thanh địa chỉ → cho phép Micro rồi gọi lại'); } return; }
    if (L !== g) { g.stream.getTracks().forEach(function (t) { t.stop(); }); return; }
    try {
      if (!g.inCtx) g.inCtx = new AudioContext();
      await g.inCtx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })));
      g.src = g.inCtx.createMediaStreamSource(g.stream); g.node = new AudioWorkletNode(g.inCtx, 'tp-mic');
      g.node.port.onmessage = function (e) { if (L === g && !muted && g.ws && g.ws.readyState === 1 && g.live) g.ws.send(JSON.stringify({ realtimeInput: { audio: { data: b64(e.data), mimeType: 'audio/pcm;rate=16000' } } })); };
      g.src.connect(g.node);
    } catch (e) { callStop(); ui('Trình duyệt này chưa thu âm được · dùng Chrome bản mới'); return; }
    callConnect(g);
  }
  async function callConnect(g) {
    if (L !== g) return;
    var gen = ++g.gen; g.live = false;
    setC(g.tries ? 'thinking' : 'thinking', g.tries ? 'Đang nối lại…' : 'Đang kết nối TradePro AI…');
    var tk;
    try { tk = await (await fetch(LIVE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'expert-live' }) })).json(); } catch (e) { tk = null; }
    if (L !== g || g.gen !== gen) return;
    if (!tk || !tk.token) return callRetry(g, tk && tk.upstream === 429 ? 'Hệ thống AI đang quá tải' : 'Chưa kết nối được AI');
    var ws = g.ws = new WebSocket(tk.ws + '?access_token=' + encodeURIComponent(tk.token));
    ws.onopen = function () {
      ws.send(JSON.stringify({ setup: { model: 'models/' + tk.model,
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: tk.voice || 'Charon' } } } },
        systemInstruction: { parts: [{ text: tk.prompt || '' }] }, tools: tk.tools, inputAudioTranscription: {}, outputAudioTranscription: {} } }));
    };
    ws.onmessage = async function (ev) {
      if (L !== g || g.gen !== gen) return;
      var txt = typeof ev.data === 'string' ? ev.data : await ev.data.text();
      if (L !== g || g.gen !== gen) return;
      var m; try { m = JSON.parse(txt); } catch (x) { return; }
      if (m.setupComplete) {
        g.live = true; g.tries = 0;
        if (context.length) ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: '[Ngữ cảnh trước đó – chỉ ghi nhớ, không trả lời]\n' + context.slice(-30).join('\n') }] }], turnComplete: false } }));
        setC('standby'); return;
      }
      if (m.goAway) { callConnect(g); return; }                       // phiên sắp hết hạn → nối phiên mới, không phát lại gì
      if (m.toolCall) {
        var res = (m.toolCall.functionCalls || []).map(function (fc) { return { id: fc.id, name: fc.name, response: { result: runTool(fc.name, fc.args || {}) } }; });
        ws.send(JSON.stringify({ toolResponse: { functionResponses: res } })); return;
      }
      var sc = m.serverContent; if (!sc) return;
      if (sc.interrupted) { silence(); g.drop = false; flushCall(g); setC('standby'); }
      if (sc.inputTranscription && sc.inputTranscription.text) { if (g.bot) flushCall(g); g.user += sc.inputTranscription.text; }
      if (sc.outputTranscription && sc.outputTranscription.text) {
        if (g.user) flushCall(g);
        if (!g.drop) { g.bot += sc.outputTranscription.text; if (!g.cap) g.cap = caption('ai', ''); g.cap.textContent = 'TradePro AI: ' + g.bot; }
      }
      ((sc.modelTurn && sc.modelTurn.parts) || []).forEach(function (pt) {
        if (pt.inlineData && /audio/.test(pt.inlineData.mimeType || '') && !g.drop) {
          playCall(pt.inlineData.data, +(String(pt.inlineData.mimeType).match(/rate=(\d+)/) || [0, 24000])[1], g);
          if (C.state !== 'speaking') setC('speaking');
        }
      });
      if (sc.turnComplete) { g.drop = false; flushCall(g); if (!sources.length) setC('standby'); }
    };
    ws.onclose = function () { if (L === g && g.gen === gen) callRetry(g, 'Mất kết nối'); };
    ws.onerror = function () {};
  }
  function callRetry(g, why) {
    if (L !== g) return; silence(); g.live = false;
    if (++g.tries > 3) { callStop(); ui(why + ' · bấm Bắt đầu cuộc gọi để gọi lại'); return; }
    setC('thinking', why + ' · đang nối lại…'); setTimeout(function () { callConnect(g); }, 1200 * g.tries);
  }
  function playCall(b, rate, g) {
    play(b, rate);
    var src = sources[sources.length - 1]; if (!src) return;
    src.onended = function () { sources = sources.filter(function (x) { return x !== src; }); if (!sources.length && L === g && C.state === 'speaking') setC('standby'); };
  }
  function flushCall(g) {
    if (g.user.trim()) { var u = g.user.trim(); remember('Người nói: ' + u); caption('hu', u); }
    if (g.bot.trim()) remember('TradePro AI: ' + g.bot.trim());
    g.user = ''; g.bot = ''; g.cap = null;
  }
  function callStop() {
    var g = L; L = null; if (!g) return;
    g.gen++; silence();
    try { g.ws && (g.ws.onclose = null, g.ws.close()); } catch (e) {}
    try { g.node && g.node.disconnect(); g.src && g.src.disconnect(); } catch (e) {}
    try { g.stream && g.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    try { g.inCtx && g.inCtx.close(); } catch (e) {}
    C.state = 'idle';
  }

  // ---------- Nút ----------
  function tick() { var s = Math.floor((Date.now() - startedAt) / 1000); $('timer').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }
  var running = false;
  function begin() {
    if (running) return; running = true;
    try { out = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 }); } catch (e) { out = new (window.AudioContext || window.webkitAudioContext)(); }
    out.resume();
    muted = false; context = []; pending = [];
    startedAt = Date.now(); tick(); timer = setInterval(tick, 1000);
    startMode();
  }
  function startMode() {
    if (MODE === 'call') { callStart(); return; }
    F.setVoiceMode(true); F.start();
    poll = setInterval(function () { if (F.questionReady()) ask(F.question); }, 200);
    if (!SR) { $('askRow').hidden = false; ui('Trình duyệt này không nhận giọng nói · gõ câu hỏi + nút Mời AI (nên dùng Chrome)'); } else listen();
    ui();
  }
  function stopMode() {
    if (MODE === 'call') callStop();
    else { stopAI(); F.end(); stopListen(); clearInterval(poll); }
  }
  $('start').onclick = begin;
  $('invite').onclick = function () {
    if (out) out.resume();
    var typed = $('typed').value.trim(); $('typed').value = '';
    ask(typed || F.question || pending.join(' '));
  };
  $('typed').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); $('invite').click(); } };
  $('stop').onclick = function () {
    if (MODE === 'call') { if (L) { silence(); L.drop = true; flushCall(L); setC('standby', 'Đã dừng · cứ hỏi tiếp khi cần'); } }
    else stopAI();
  };
  $('mic').onclick = function () {
    muted = !muted;
    if (MODE === 'panel') { if (muted) { stopListen(); if (F.state === 'waiting') F.cancel(); } else listen(); }
    ui(muted ? 'Micro đã tắt' : null);
  };
  $('panelMode').onchange = function () {
    var next = this.checked ? 'panel' : 'call';
    if (next === MODE) return;
    if (running) { stopMode(); MODE = next; startMode(); } else { MODE = next; ui(); }
  };
  $('calcClose').onclick = function () { $('calc').hidden = true; };
  function end() {
    if (!running) return; running = false;
    stopMode(); clearInterval(timer);
    if (out) { out.close().catch(function () {}); out = null; }
    context = []; pending = []; $('captions').replaceChildren(); $('calc').hidden = true; $('timer').textContent = '00:00';
    C.state = 'idle'; ui('Đã kết thúc · micro và kết nối đã được giải phóng');
  }
  $('end').onclick = end;
  window.addEventListener('pagehide', end);
  ui();
  window.__expertDebug = { F: F, ask: ask, runTool: runTool, get mode() { return MODE; }, get C() { return C; }, get L() { return L; } };
})();
