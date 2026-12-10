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
  function ui(msg) {
    var s = F.state; document.body.dataset.state = s;
    $('status').textContent = msg || LABEL[s];
    var on = s !== 'idle';
    $('start').hidden = on; $('end').hidden = !on;
    $('invite').disabled = !on || s === 'thinking' || s === 'speaking';
    $('stop').disabled = !(s === 'thinking' || s === 'speaking' || s === 'waiting');
    $('mic').disabled = !on;
    $('mic').dataset.muted = String(muted);
    $('micState').textContent = !on ? 'Mic tắt' : muted ? 'Mic đang tắt' : rec ? 'Mic đang nghe (không ghi âm)' : 'Mic đang mở…';
    var v = $('avatarVid'), tag = $('stageTag');
    if (v) { if (s === 'speaking') { var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); } else { v.pause(); try { v.currentTime = 0; } catch (x) {} } }
    if (tag) tag.textContent = s === 'speaking' ? '● ĐANG TRẢ LỜI' : s === 'thinking' ? '● ĐANG SUY NGHĨ' : s === 'waiting' ? '● ĐANG NGHE CÂU HỎI' : on ? '● ĐANG LẮNG NGHE' : '● SẴN SÀNG';
    $('conn').textContent = !on ? 'Ngoại tuyến' : s === 'thinking' || s === 'speaking' ? 'Đang kết nối AI' : 'Sẵn sàng';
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

  // ---------- Nút ----------
  function tick() { var s = Math.floor((Date.now() - startedAt) / 1000); $('timer').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }
  $('start').onclick = function () { $('consentBox').hidden = false; };
  $('consentNo').onclick = function () { $('consentBox').hidden = true; };
  $('consentYes').onclick = function () {
    if (!$('consentCheck').checked) { $('consentCheck').focus(); return; }
    $('consentBox').hidden = true;
    try { out = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 }); } catch (e) { out = new (window.AudioContext || window.webkitAudioContext)(); }
    out.resume();
    F.setVoiceMode($('voiceMode').checked); F.start(); muted = false; context = []; pending = [];
    startedAt = Date.now(); tick(); timer = setInterval(tick, 1000);
    poll = setInterval(function () { if (F.questionReady()) ask(F.question); }, 200);
    if (!SR) { $('askRow').hidden = false; } if (!SR) ui('Trình duyệt này không nhận giọng nói · dùng ô gõ câu hỏi + nút Mời AI (nên dùng Chrome)'); else listen();
    ui();
  };
  $('invite').onclick = function () {
    if (out) out.resume();
    var typed = $('typed').value.trim(); $('typed').value = '';
    ask(typed || F.question || pending.join(' '));
  };
  $('typed').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); $('invite').click(); } };
  $('stop').onclick = function () { stopAI(); };
  $('mic').onclick = function () { muted = !muted; if (muted) { stopListen(); if (F.state === 'waiting') F.cancel(); } else listen(); ui(); };
  $('voiceMode').onchange = function () { F.setVoiceMode(this.checked); ui(); };
  $('calcClose').onclick = function () { $('calc').hidden = true; };
  function end() {
    stopAI(); F.end(); stopListen(); clearInterval(timer); clearInterval(poll);
    if (out) { out.close().catch(function () {}); out = null; }
    context = []; pending = []; $('captions').replaceChildren(); $('calc').hidden = true; $('timer').textContent = '00:00';
    ui('Đã kết thúc · micro và kết nối đã được giải phóng');
  }
  $('end').onclick = end;
  window.addEventListener('pagehide', function () { if (F.state !== 'idle') end(); });
  ui();
  window.__expertDebug = { F: F, ask: ask, runTool: runTool };
})();
