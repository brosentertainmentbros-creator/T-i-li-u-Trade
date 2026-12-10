/*!
 * TradePro AI – Bộ điều khiển QUYỀN PHÁT BIỂU (cuộc gọi số 03, tọa đàm)
 * Logic thuần, không đụng tới mic/loa → kiểm thử được bằng Node.
 * Nguyên tắc: phát hiện lời nói KHÔNG đồng nghĩa với quyền trả lời.
 * Quyền tạo phản hồi (canGenerate) và quyền phát âm thanh (canPlay) được kiểm tra độc lập, gắn với mã lượt (turn).
 */
(function (root) {
  'use strict';

  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // Cách máy nhận dạng có thể ghi tên "TradePro": tradepro, trade pro, tre pro, trây pro, tret pro, chết pro…
  var TP = '(?:trade|tred|tret|tre|tray|trai|chet|tra)\\s?pro(?:\\s(?:ai|a i|ay ai|ay))?';
  var REQ = '(?:giai thich|tra loi|phan tich|noi|cho (?:anh|chi|em|khach|minh|tui|toi|chu|co|bac|ca nha)(?: \\w+)?(?: hoi| xem| biet| vi du| nghe)|vi du|tinh|xem bang|bang tinh|nhan xet|tu van|giup|hoi)';
  // Câu GỌI (địa chỉ hóa) AI – bắt buộc có tên gọi rõ ràng. Chữ "ai" đứng một mình (nghĩa "người nào") KHÔNG BAO GIỜ đủ.
  var ADDRESS = [
    new RegExp('(?:^|\\s)' + TP + '\\s(?:oi|a|em|nhe|day)(?:\\s|$)'),          // "TradePro ơi", "TradePro AI à", "TradePro em…"
    new RegExp('^(?:da |vay |the |roi |a |alo |nay |em |anh |cho (?:anh|chi|em) hoi )?' + TP + '(?:\\s|$)'), // mở đầu câu bằng tên
    new RegExp('(?:^|\\s)' + TP + '\\s' + REQ),                                  // "nhờ TradePro AI giải thích…"
    /(?:^|\s)(?:chuyen gia|tro ly)(?: tradepro| ai)?\s(?:oi|a)(?:\s|$)/,          // "chuyên gia ơi", "trợ lý AI ơi"
    /^(?:da |vay |alo |cho (?:anh|chi|em) hoi )?(?:ai|a i|ay ai|em ai|ban ai) oi(?:\s|$)/ // "AI ơi" ở ĐẦU câu
  ];

  // Câu cảm thán tiếng Việt có "ai ơi" nhưng không gọi AI
  var NOT_ADDRESS = /(?:^|\s)ai oi(?: la ai| la troi| cuu| giup voi| co ai)(?:\s|$)/;
  function isAddressed(text) {
    var n = norm(text);
    if (NOT_ADDRESS.test(n)) return false;
    for (var i = 0; i < ADDRESS.length; i++) if (ADDRESS[i].test(n)) return true;
    return false;
  }

  /** Phần câu hỏi sau tên gọi (để biết người hỏi đã nói nội dung chưa). */
  function afterAddress(text) {
    var n = norm(text), best = -1, m;
    for (var i = 0; i < ADDRESS.length; i++) {
      var re = new RegExp(ADDRESS[i].source, 'g');
      while ((m = re.exec(n))) { best = Math.max(best, m.index + m[0].length); if (!m[0].length) re.lastIndex++; }
    }
    return best < 0 ? '' : n.slice(best).trim();
  }

  /** Lời AI vọng lại từ loa? So từ với phần AI đang nói. */
  function looksLikeEcho(heard, aiSaid) {
    var w = norm(heard).split(' ').filter(Boolean);
    if (!w.length) return true;
    var ai = ' ' + norm(aiSaid) + ' ';
    var hit = w.filter(function (x) { return ai.indexOf(' ' + x + ' ') >= 0; }).length;
    return hit / w.length >= 0.5;
  }

  /**
   * Máy trạng thái. now() để kiểm thử thời gian.
   * Trạng thái: idle → standby ⇄ waiting (đang nghe hết câu hỏi) → thinking → speaking → standby
   */
  function Floor(opts) {
    opts = opts || {};
    this.settleMs = opts.settleMs || 1800;      // im lặng cần có sau câu hỏi
    this.maxWaitMs = opts.maxWaitMs || 25000;   // câu hỏi dài tối đa
    this.voiceMode = opts.voiceMode !== false;
    this.now = opts.now || function () { return Date.now(); };
    this.state = 'idle';
    this.turn = 0;             // mã lượt hiện hành
    this.granted = 0;          // lượt đã được cấp quyền (0 = không ai được nói)
    this.playOpen = false;     // quyền phát âm thanh
    this.question = '';
    this.lastFinalAt = 0; this.waitStart = 0; this.interim = false;
    this.aiSaid = '';
    this.log = [];
  }
  var P = Floor.prototype;
  P._set = function (s) { this.state = s; this.log.push(s); };
  P.start = function () { this.turn++; this.granted = 0; this.playOpen = false; this.question = ''; this._set('standby'); };
  P.end = function () { this.turn++; this.granted = 0; this.playOpen = false; this.question = ''; this._set('idle'); };

  /** Kết quả nhận dạng giọng nói. Trả về hành động: null | 'collect' | 'bargein' */
  P.hear = function (text, isFinal) {
    if (this.state === 'idle') return null;
    if (this.state === 'speaking' || this.state === 'thinking') {
      // Người thật chen lời: đủ 3 từ, không phải tiếng loa của AI
      var words = norm(text).split(' ').filter(Boolean).length;
      if (this.state === 'speaking' && words >= 3 && !looksLikeEcho(text, this.aiSaid)) return 'bargein';
      return null;
    }
    this.interim = !isFinal;
    if (this.state === 'waiting') {
      if (isFinal) { this.question = (this.question + ' ' + text).trim().slice(-3000); this.lastFinalAt = this.now(); }
      return 'collect';
    }
    // standby: chỉ chuyển sang chờ câu hỏi khi có câu GỌI rõ ràng
    if (this.voiceMode && isFinal && isAddressed(text)) {
      this.question = String(text).trim(); this.lastFinalAt = this.now(); this.waitStart = this.now(); this.interim = false;
      this._set('waiting');
      return 'collect';
    }
    return null;
  };

  /** Gọi định kỳ: câu hỏi đã nói xong chưa (đủ im lặng, không còn kết quả tạm)? */
  P.questionReady = function () {
    if (this.state !== 'waiting') return false;
    var t = this.now();
    if (t - this.waitStart > this.maxWaitMs) return true;
    return !this.interim && t - this.lastFinalAt >= this.settleMs;
  };

  /** Cấp quyền 1 lượt (nút "Mời AI trả lời" hoặc câu hỏi giọng nói đã hoàn chỉnh). */
  P.invite = function () {
    if (this.state === 'idle' || this.state === 'thinking' || this.state === 'speaking') return 0;
    this.turn++; this.granted = this.turn; this.playOpen = true; this.aiSaid = '';
    this._set('thinking');
    return this.turn;
  };
  P.canGenerate = function (turn) { return turn > 0 && turn === this.granted && (this.state === 'thinking' || this.state === 'speaking'); };
  P.canPlay = function (turn) { return this.playOpen && this.canGenerate(turn); };
  P.audioStarted = function (turn) { if (this.canPlay(turn) && this.state === 'thinking') this._set('speaking'); };
  P.aiText = function (turn, t) { if (this.canGenerate(turn)) this.aiSaid = (this.aiSaid + ' ' + t).slice(-2000); };
  /** Mô hình báo xong lượt → khóa ngay quyền tạo; âm thanh còn trong hàng đợi phát nốt rồi về standby. */
  P.modelDone = function (turn) { if (turn === this.granted) this.granted = -turn; };
  P.canPlayTail = function (turn) { return this.playOpen && this.granted === -turn && this.state === 'speaking'; };
  P.playbackDrained = function (turn) {
    if (Math.abs(this.granted) !== turn) return;
    this.granted = 0; this.playOpen = false; this.question = ''; this._set('standby');
  };
  /** Dừng AI / chen lời / lỗi: hủy lượt, mọi gói đến muộn của lượt cũ bị bỏ. */
  P.cancel = function () {
    if (this.state === 'idle') return;
    this.turn++; this.granted = 0; this.playOpen = false; this.question = ''; this.interim = false;
    this._set('standby');
  };
  P.setVoiceMode = function (on) { this.voiceMode = !!on; if (!on && this.state === 'waiting') { this.question = ''; this._set('standby'); } };

  var api = { Floor: Floor, isAddressed: isAddressed, afterAddress: afterAddress, looksLikeEcho: looksLikeEcho, norm: norm };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.ExpertFloor = api;
})(typeof window !== 'undefined' ? window : this);
