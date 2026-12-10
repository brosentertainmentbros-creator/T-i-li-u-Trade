// Kiểm thử cơ chế quyền phát biểu (tình huống bắt buộc 1–9, 14–16 ở mức logic).
// Chạy: node tools/expert-tests/expert-floor.test.js
const assert = require('assert');
const { Floor, isAddressed, looksLikeEcho } = require('../../thu-vien-tai-lieu-github/expert-floor.js');
let pass = 0, fail = 0;
const T = (n, f) => { try { f(); pass++; console.log('  ✓', n); } catch (e) { fail++; console.log('  ✗', n, '→', e.message); } };
function mk() { let t = 0; const f = new Floor({ now: () => t }); f.tick = ms => { t += ms; }; f.start(); return f; }

console.log('Không tự kích hoạt');
const normalTalk = [
  'Ai cũng sợ vàng giảm hết anh ơi', 'Ai mà biết ngày mai vàng tăng hay giảm', 'Ai nói với anh vậy', 'Anh ơi cho em hỏi cà phê năm nay sao',
  'Chào anh', 'Em ơi', 'Alo', 'Bên TradePro có bot AI phải không anh', 'Chuyên gia nói vàng sẽ tăng', 'Hôm qua có ai gọi cho anh không',
  'Trí tuệ nhân tạo bây giờ giỏi lắm', 'Ai ơi là ai', 'Công nghệ AI bây giờ phát triển ghê', 'Anh Tâm ơi giải thích giúp em',
  'Ờ vậy thì mình phòng hộ năm mươi phần trăm nha anh', 'Cái app TradePro này xài sao anh',
];
normalTalk.forEach(s => T(`"${s}" → không gọi AI`, () => assert.strictEqual(isAddressed(s), false)));
T('1–2. Hai phút trò chuyện bình thường → AI không nói', () => {
  const f = mk(); for (let i = 0; i < 60; i++) { normalTalk.forEach(s => assert.strictEqual(f.hear(s, true), null)); f.tick(2000); }
  assert.strictEqual(f.state, 'standby'); assert.strictEqual(f.questionReady(), false); assert.strictEqual(f.canPlay(f.turn), false); });

console.log('Gọi đúng thì nhận');
['TradePro ơi, em giải thích giúp anh', 'TradePro AI, em giải thích giúp anh', 'Trây pro AI ơi cho chị hỏi', 'AI ơi, theo em thì sao',
 'AI, em cho khách hàng một ví dụ nhé'.replace('AI,', 'AI ơi,'), 'Chuyên gia ơi cho anh hỏi cái này', 'Cho chị hỏi TradePro AI nè, chị có mười lượng vàng',
 'Nhờ TradePro AI phân tích trường hợp vừa rồi', 'Trợ lý ơi tính giúp anh', 'Dạ TradePro em trả lời câu này giúp anh'].forEach(s =>
  T(`"${s}" → gọi AI`, () => assert.strictEqual(isAddressed(s), true)));

console.log('Chờ nghe hết câu hỏi');
T('4. Câu hỏi dài có ngắt nghỉ → chỉ trả lời khi im đủ 1,8 giây', () => {
  const f = mk(); f.hear('TradePro ơi cho chị hỏi', true); assert.strictEqual(f.state, 'waiting');
  f.tick(1000); assert.strictEqual(f.questionReady(), false);           // ngừng giữa câu
  f.hear('chị có mười lượng vàng', false); f.tick(2500); assert.strictEqual(f.questionReady(), false); // đang nói dở (kết quả tạm)
  f.hear('chị có mười lượng vàng mà sợ giảm giá thì làm sao', true); f.tick(1200); assert.strictEqual(f.questionReady(), false);
  f.tick(700); assert.strictEqual(f.questionReady(), true);
  assert.ok(f.question.includes('sợ giảm giá')); });
T('Từ khóa vừa nghe xong chưa có quyền phát', () => { const f = mk(); f.hear('AI ơi', true); assert.strictEqual(f.canPlay(f.turn), false); assert.strictEqual(f.granted, 0); });

console.log('Một lượt mỗi lần mời');
T('5/8. Mời → 1 lượt → xong tự khóa', () => {
  const f = mk(); const t = f.invite(); assert.ok(f.canPlay(t)); f.audioStarted(t); assert.strictEqual(f.state, 'speaking');
  f.modelDone(t); assert.strictEqual(f.canGenerate(t), false); assert.strictEqual(f.canPlay(t), false);
  f.playbackDrained(t); assert.strictEqual(f.state, 'standby'); assert.strictEqual(f.playOpen, false); });
T('Bấm mời 2 lần liên tiếp không tạo 2 lượt', () => { const f = mk(); const a = f.invite(); const b = f.invite(); assert.ok(a > 0); assert.strictEqual(b, 0); });
T('Gói âm thanh đến muộn của lượt cũ bị bỏ', () => { const f = mk(); const a = f.invite(); f.cancel(); const b = f.invite();
  assert.strictEqual(f.canPlay(a), false); assert.strictEqual(f.canPlay(b), true); });
T('15. Sau khi xong lượt, không phát lại câu cũ', () => { const f = mk(); const a = f.invite(); f.modelDone(a); f.playbackDrained(a);
  assert.strictEqual(f.canPlay(a), false); f.playbackDrained(a); assert.strictEqual(f.state, 'standby'); });

console.log('Ngắt lời & dừng');
T('6. Khách chen lời (≥3 từ, không phải tiếng loa) → dừng', () => { const f = mk(); const t = f.invite(); f.audioStarted(t); f.aiText(t, 'Dạ ví dụ anh chị có hai mươi lượng vàng');
  assert.strictEqual(f.hear('khoan đã cho chị hỏi', false), 'bargein'); f.cancel(); assert.strictEqual(f.canPlay(t), false); assert.strictEqual(f.state, 'standby'); });
T('16. Tiếng loa AI lọt vào mic → không tự dừng/không tự kích hoạt', () => { const f = mk(); const t = f.invite(); f.audioStarted(t);
  f.aiText(t, 'Dạ ví dụ anh chị có hai mươi lượng vàng nếu mỗi lượng giảm mười triệu đồng');
  assert.strictEqual(f.hear('anh chị có hai mươi lượng vàng', false), null); assert.strictEqual(f.hear('TradePro ơi', true), null); });
T('Tiếng "dạ", "ừ" ngắn không ngắt AI', () => { const f = mk(); const t = f.invite(); f.audioStarted(t); assert.strictEqual(f.hear('ừ ừ', false), null); });
T('7. Nút Dừng AI → khóa ngay', () => { const f = mk(); const t = f.invite(); f.audioStarted(t); f.cancel(); assert.strictEqual(f.canPlay(t), false); assert.strictEqual(f.canGenerate(t), false); });
T('Không chen lời: không tự trả lời lại sau khi bị ngắt', () => { const f = mk(); const t = f.invite(); f.cancel(); f.tick(10000); assert.strictEqual(f.questionReady(), false); assert.strictEqual(f.state, 'standby'); });

console.log('Chế độ thủ công');
T('Tắt gọi bằng giọng → câu gọi không có tác dụng, chỉ nút mời', () => { const f = mk(); f.setVoiceMode(false); assert.strictEqual(f.hear('TradePro ơi giải thích', true), null); assert.ok(f.invite() > 0); });
T('17. Kết thúc cuộc gọi → mọi lượt bị hủy', () => { const f = mk(); const t = f.invite(); f.end(); assert.strictEqual(f.canPlay(t), false); assert.strictEqual(f.invite(), 0); });
T('Echo: so khớp từ', () => { assert.ok(looksLikeEcho('hai mươi lượng', 'có hai mươi lượng vàng')); assert.ok(!looksLikeEcho('khoan cho chị hỏi', 'có hai mươi lượng vàng')); });

console.log(`\n${pass} đạt, ${fail} lỗi`); process.exit(fail ? 1 : 0);
