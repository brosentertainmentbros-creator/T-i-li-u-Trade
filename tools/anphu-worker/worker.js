/**
 * An Phú Electrical & Solar — trợ lý tư vấn AI (gọi điện + chat). Cloudflare Worker RIÊNG, tách hoàn toàn khỏi Nghề Trader/TradePro.
 *
 *  POST /live-token  {}                                   -> vé dùng 1 lần để gọi Gemini Live (giọng nữ Kore, có công cụ tra thời tiết)
 *  POST /chat        { message, history }                 -> { reply }
 *  POST /lead        { sessionId, channel, transcript }   -> rút thông tin khách, ghi Google Sheet "An Phú Solar – Khách hàng"
 *  POST /weather     { place }                            -> thời tiết hiện tại + dự báo 7 ngày (Open-Meteo, miễn phí, không cần key)
 *  GET  /            kiểm tra máy chủ
 *
 * Biến trên Cloudflare: GEMINI_API_KEY (Secret, bắt buộc), ANPHU_SHEET_URL (web app Apps Script An Phú), tùy chọn ANPHU_VOICE, LIVE_MODEL, CHAT_MODEL.
 */

const ALLOWED_ORIGINS = ['https://brosentertainmentbros-creator.github.io'];
const API = 'https://generativelanguage.googleapis.com';
const CHAT_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemma-4-31b-it', 'gemini-3.8-flash', 'gemini-3.5-flash'];
const LEAD_MODELS = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemma-4-31b-it'];
const LIVE_MODELS = ['gemini-3.8-live', 'gemini-3.1-flash-live-preview'];
// Trả lời nhanh: ngừng nói ~0,6 giây là coi như hỏi xong
const RT = { automaticActivityDetection: { endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH', silenceDurationMs: 600, prefixPaddingMs: 200 } };

// Gọi 1 model. Gemma không nhận systemInstruction / thinkingConfig / JSON mode nên ghép lời dặn vào tin nhắn đầu.
async function gen(env, model, sys, contents, cfg, ms) {
  const isGemma = /^gemma/i.test(model);
  const variants = isGemma ? [{}] : [{ thinkingConfig: { thinkingLevel: 'low' } }, {}];
  let last = { status: 0, text: '', detail: '' };
  for (const extra of variants) {
    let body;
    if (isGemma) {
      const c = contents.map(x => ({ role: x.role, parts: [{ text: x.parts[0].text }] }));
      c[0].parts[0].text = 'HƯỚNG DẪN (làm theo, không nhắc lại):\n' + sys + '\n\n---\n' + c[0].parts[0].text;
      const g = { ...cfg }; delete g.responseMimeType;
      body = { contents: c, generationConfig: g };
    } else {
      body = { systemInstruction: { parts: [{ text: sys }] }, contents, generationConfig: { ...cfg, ...extra } };
    }
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), ms || 15000);
    let r = null;
    try {
      r = await fetch(`${API}/v1beta/models/${model}:generateContent`, {
        method: 'POST', signal: ctl.signal,
        headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (e) { clearTimeout(timer); return { status: 'timeout', text: '', detail: String(e).slice(0, 80) }; }
    clearTimeout(timer);
    if (!r.ok) {
      const d = (await r.text()).slice(0, 400);
      last = { status: r.status, text: '', detail: d };
      if (r.status === 400 && extra.thinkingConfig && /thinking/i.test(d)) continue;
      return last;
    }
    const j = await r.json();
    const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
    return { status: 200, text: parts.filter(p => p.text && !p.thought).map(p => p.text).join('').trim(), detail: '' };
  }
  return last;
}

function vnToday() { return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10); }
function fmt(d) { const [y, m, dd] = d.split('-'); return `${+dd}/${+m}/${y}`; }
function withDate(prompt) { return `HÔM NAY LÀ ${fmt(vnToday())} (giờ Việt Nam).\n\n` + prompt; }

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  };
}
const json = (body, status, origin) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(origin) },
});


// ======================= KIẾN THỨC & LỜI DẶN AN PHÚ =======================
const ANPHU_KB = `NGUỒN: tài liệu giới thiệu, banner, bài đăng do chủ doanh nghiệp cung cấp (12/2026).

VỀ CÔNG TY
- Tên: CÔNG TY TNHH TM DV KT AN PHÚ – thương hiệu AN PHÚ ELECTRICAL & SOLAR (còn gọi An Phú Solar, An Phú Electric & Solar).
- Khẩu hiệu: "Uy tín tạo nên giá trị"; "Năng lượng xanh – Cuộc sống bền vững"; "Năng lượng xanh – Cuộc sống tốt hơn"; "Tối ưu năng lượng – Tiết kiệm chi phí – Kiến tạo tương lai xanh"; "An Phú Solar – Đồng hành cùng bạn kiến tạo cuộc sống xanh".
- Giới thiệu: đơn vị chuyên cung cấp và thi công các giải pháp điện mặt trời, điện năng lượng tái tạo, với đội ngũ kỹ sư, kỹ thuật viên giàu kinh nghiệm; cam kết mang đến khách hàng giải pháp tối ưu, hiệu quả và bền vững. Lĩnh vực: giải pháp điện & năng lượng mặt trời.
- Địa chỉ: 55/02, ĐT743, KP.1B, An Phú, TP.HCM.
- Điện thoại: 0988 909 843 · 0907 662 945 (anh Hùng) · Master Trinh: 0907 632 452. Có Zalo (quét mã QR Zalo trên tài liệu).
- Email: anphuelectric0107@gmail.com
- Cam kết: Chất lượng – Uy tín – Hiệu quả – Bền vững.

VÌ SAO CHỌN AN PHÚ
- Kinh nghiệm & chuyên môn: đội ngũ kỹ sư, kỹ thuật viên chuyên nghiệp, giàu kinh nghiệm thực tế; thi công cẩn thận, chuyên nghiệp.
- Giải pháp tối ưu: tư vấn, thiết kế theo nhu cầu thực tế, tối ưu chi phí và hiệu suất; tính toán hướng và góc lắp đặt để tận dụng tối đa ánh nắng.
- Thiết bị chính hãng: sản phẩm từ các thương hiệu uy tín, có CO/CQ, bảo hành rõ ràng; lựa chọn phù hợp nhu cầu sử dụng.
- Thi công chuyên nghiệp: đảm bảo tiến độ, an toàn, chất lượng; chú trọng kỹ thuật, thẩm mỹ và độ an toàn của toàn hệ thống.
- Bảo hành & hậu mãi: hỗ trợ nhanh chóng, đồng hành lâu dài trong quá trình sử dụng. Bảo hành lên đến 10 năm (theo banner); thiết bị bảo hành theo tiêu chuẩn nhà sản xuất.
- Dịch vụ trọn gói: khảo sát thực tế tại nhà; tư vấn giải pháp phù hợp; thiết kế, lắp đặt chuyên nghiệp; bảo trì và hỗ trợ kỹ thuật. KHẢO SÁT VÀ TƯ VẤN MIỄN PHÍ TẠI NHÀ.
- Đang có ưu đãi hấp dẫn khi lắp điện mặt trời hybrid (chi tiết ưu đãi: mời khách liên hệ hotline).

ĐỐI TƯỢNG KHÁCH HÀNG: hộ gia đình; C&I – doanh nghiệp (nhà xưởng, văn phòng, kho hàng, cửa hàng/siêu thị); hệ hybrid/lưu trữ cho nhà ở, cửa hàng, văn phòng, nhà xưởng.

GIẢI PHÁP ĐIỆN MẶT TRỜI ÁP MÁI (phù hợp hộ gia đình, cửa hàng, văn phòng, nhà xưởng nhỏ)
1) HỆ HÒA LƯỚI: dùng điện mặt trời song song với lưới điện; phù hợp nhà có nhu cầu tiết kiệm chi phí điện. (Không có pin lưu trữ → khi mất điện lưới hệ thống thường ngừng phát vì an toàn.)
2) HỆ HYBRID: kết hợp inverter hybrid và pin lưu trữ; tự chủ điện năng, an toàn khi mất điện.
3) HỆ CÓ LƯU TRỮ: lưu trữ điện cho sử dụng ban đêm và khi mất điện; tối ưu hiệu suất, tăng tính độc lập năng lượng.
- Sơ đồ nguyên lý: Tấm pin mặt trời → Inverter → Tải tiêu thụ (nhà); Pin lưu trữ (tùy chọn) nối với inverter; Lưới điện kết nối 2 chiều.

GIẢI PHÁP HYBRID & BATTERY STORAGE – "Tự chủ điện năng – An toàn – Hiệu quả – Bền vững"
- Inverter Hybrid: hiệu suất cao, kết nối linh hoạt.
- Pin lưu trữ: dung lượng 16 kWh / 32 kWh (có thể mở rộng).
- Backup khi mất điện: đảm bảo cung cấp điện liên tục cho các thiết bị quan trọng.
- Tối ưu điện mặt trời tự dùng: giảm phụ thuộc vào lưới điện, tiết kiệm chi phí tối đa.
- Phù hợp: nhà ở, cửa hàng, văn phòng, nhà xưởng.

GIẢI PHÁP CHO DOANH NGHIỆP C&I – "Tối ưu chi phí điện – Nâng cao hiệu quả sản xuất – Phát triển bền vững"
- Nhà xưởng: giảm chi phí vận hành, tăng sức cạnh tranh.
- Văn phòng: nâng cao hình ảnh thương hiệu, hướng đến phát triển xanh.
- Kho hàng: ổn định nguồn điện, tiết kiệm chi phí dài hạn.
- Cửa hàng/siêu thị: giảm tiền điện, tăng tỷ lệ tự tiêu thụ.
- "Giải pháp điện mặt trời cho doanh nghiệp – tạo giá trị lâu dài".

QUY TRÌNH LÀM VIỆC (7 bước – "Chuyên nghiệp – Minh bạch – Đồng hành")
1. Khảo sát hiện trạng: đánh giá nhu cầu, điều kiện thực tế tại công trình.
2. Tính toán phụ tải: phân tích điện năng, tối ưu phương án.
3. Thiết kế giải pháp: bản vẽ kỹ thuật, mô phỏng hiệu suất.
4. Báo giá: chi tiết, rõ ràng, minh bạch.
5. Thi công: đúng tiến độ, đảm bảo an toàn, chất lượng.
6. Nghiệm thu: kiểm tra, bàn giao hệ thống.
7. Bảo hành & bảo trì: hỗ trợ nhanh chóng, dài hạn.

THIẾT BỊ & TIÊU CHUẨN – "Sản phẩm chính hãng – Chất lượng quốc tế"
- Tấm pin mặt trời: Tier 1 (Trina, Jinko, Longi, Aiko…), hiệu suất cao, bền bỉ.
- Inverter: Sungrow, Solis, GoodWe…, hiệu suất > 97%.
- Battery lưu trữ: Sungrow, Dyness…, 16 kWh / 32 kWh (mở rộng được).
- Tủ điện DC/AC: an toàn, đạt chuẩn, bảo vệ hệ thống.
- Khung giá đỡ: thép mạ kẽm nhúng nóng hoặc nhôm (theo yêu cầu).
- Cáp & thiết bị bảo vệ: DC/AC cable, MC4, SPD, Aptomat, chống sét…
- Chứng nhận/tiêu chuẩn: CO/CQ, Tier 1, ISO, CE, bảo hành chính hãng. "Thiết bị chất lượng – An toàn tuyệt đối – Hiệu suất vượt trội."

LỢI ÍCH
- Tiết kiệm đáng kể chi phí điện hằng tháng, có thể lên đến 70% tùy hệ thống và mức tiêu thụ (đặc biệt mùa nắng nóng khi máy lạnh chạy nhiều).
- Chủ động nguồn điện khi mất điện lưới (với hệ có pin lưu trữ phù hợp).
- Thiết bị chất lượng, vận hành bền bỉ, bảo hành theo tiêu chuẩn nhà sản xuất.
- Thân thiện môi trường, năng lượng sạch; tăng giá trị ngôi nhà.
- "Điện mặt trời – đầu tư hôm nay, hướng đến giá trị bền vững ngày mai."

CÔNG TRÌNH TIÊU BIỂU
- Công trình điện năng lượng mặt trời tại NHA TRANG: giải pháp năng lượng thông minh cho ngôi nhà hiện đại – hệ inverter hybrid kèm tủ pin lưu trữ lắp trong nhà (tiết kiệm điện năng, bảo vệ môi trường, tăng giá trị ngôi nhà). An Phú làm công trình cả ngoài TP.HCM.

CHƯA CÓ TRONG TÀI LIỆU (không được tự bịa): bảng giá cụ thể, giá theo kWp, thời gian hoàn vốn, chi tiết chương trình ưu đãi, thời gian thi công, chính sách trả góp, khu vực phục vụ đầy đủ.

==================== KIẾN THỨC CHUNG NGÀNH ĐIỆN MẶT TRỜI (dùng để tư vấn chuyên nghiệp khi tài liệu An Phú không nói tới) ====================
Lưu ý khi dùng: đây là kiến thức/ước tính chung của ngành, KHÔNG phải cam kết hay báo giá của An Phú. Khi nói số liệu ước tính phải nói rõ "ước tính sơ bộ", "tùy mái nhà và thói quen dùng điện", và kết luận: kỹ thuật An Phú sẽ khảo sát, tính phụ tải để ra con số chính xác.

CÁCH HOẠT ĐỘNG (giải thích dễ hiểu)
- Tấm pin hứng nắng tạo điện một chiều (DC) → inverter đổi sang điện xoay chiều (AC) dùng cho nhà → ưu tiên dùng trước, thiếu thì lấy thêm từ lưới EVN; dư thì (tùy hệ) sạc pin lưu trữ hoặc phát lên lưới.
- Điện mặt trời chỉ phát ban ngày, mạnh nhất khoảng 9h–15h. Ngày nhiều mây vẫn phát nhưng ít hơn.
- Hệ hòa lưới (on-grid): rẻ nhất, hiệu quả nhất nếu nhà dùng nhiều điện ban ngày (máy lạnh, cửa hàng, văn phòng, xưởng). Khi cúp điện lưới, inverter hòa lưới tự ngắt để an toàn cho thợ điện → không có điện dùng.
- Hệ hybrid (có pin lưu trữ): ban ngày vừa dùng vừa sạc pin, tối xả pin ra dùng; khi cúp điện vẫn có điện cho thiết bị quan trọng (đèn, tủ lạnh, wifi, quạt, máy bơm, camera…). Hợp với nhà dùng nhiều điện buổi tối, khu hay mất điện, muốn tự chủ điện. Chi phí cao hơn hòa lưới vì thêm pin.
- Hệ độc lập (off-grid): dùng nơi không có điện lưới (rẫy, trang trại xa) – cần pin đủ lớn.

ƯỚC TÍNH SƠ BỘ (quy tắc ngón tay cái của ngành, chỉ để khách hình dung)
- Sản lượng ở miền Nam/Nam Trung Bộ: trung bình khoảng 4 đến 4,5 kWh mỗi ngày cho 1 kWp, tức khoảng 120–135 kWh mỗi tháng cho 1 kWp (mùa nắng cao hơn, mùa mưa thấp hơn).
- Diện tích mái: khoảng 5–6 m² mái thông thoáng cho mỗi 1 kWp (mỗi tấm pin loại 550–600W khoảng 2,5–2,8 m²).
- Chọn công suất theo điện tiêu thụ: lấy số kWh mỗi tháng trên hóa đơn × phần dùng ban ngày ÷ khoảng 125 → ra số kWp gần đúng. Ví dụ hộ dùng khoảng 600 kWh/tháng, phần lớn ban ngày → thường cân nhắc khoảng 4–5 kWp; nếu muốn dùng cả tối thì thêm pin lưu trữ.
- Pin lưu trữ: 16 kWh dùng thực tế gần trọn dung lượng (pin LiFePO4), đủ chạy các tải thiết yếu và vài máy lạnh vài giờ buổi tối tùy công suất; 32 kWh cho nhà dùng nhiều điện tối hoặc cần dự phòng dài.
- Vì biểu giá điện sinh hoạt bậc thang (càng dùng nhiều giá mỗi kWh càng cao), điện mặt trời cắt phần dùng ở bậc giá cao nên nhà hóa đơn lớn thường lợi nhiều hơn.
- Không tự đưa giá tiền hệ thống hay số năm hoàn vốn cụ thể; nếu khách hỏi thì nói: thường phụ thuộc công suất, loại inverter/pin, mái nhà và mức dùng điện – An Phú báo giá chi tiết, minh bạch sau khảo sát miễn phí.

LẮP ĐẶT & MÁI NHÀ
- Hướng tốt nhất ở Việt Nam là hướng Nam (Đông/Tây vẫn dùng được, giảm một ít); góc nghiêng thường khoảng 10–15 độ; tránh bóng che (cây, nhà cao tầng, bồn nước) vì bóng che 1 tấm có thể kéo giảm cả chuỗi.
- Mái tôn, mái ngói, mái bằng bê tông đều lắp được với khung phù hợp (kẹp tôn, móc ngói, khung tam giác cho mái bằng). Mái yếu/cũ cần kiểm tra kết cấu trước. Pin trên mái còn giúp mái tôn mát hơn.
- Vùng biển/gió mạnh (như Nha Trang) cần khung chắc, thép mạ kẽm nhúng nóng hoặc nhôm, bu lông inox, neo chắc chống bão và ăn mòn hơi muối.
- Thời gian lắp hộ gia đình thường chỉ khoảng vài ngày sau khi chốt thiết kế (tùy quy mô) – nói là "thường", chi tiết do kỹ thuật xác nhận.

THIẾT BỊ – TUỔI THỌ – BẢO HÀNH (thông lệ ngành)
- Tấm pin Tier 1: thường bảo hành sản phẩm 12–15 năm, bảo hành hiệu suất 25–30 năm (sau 25 năm còn khoảng 80–87% công suất); loại mono PERC/TOPCon/N-type hiệu suất cao.
- Inverter: thường bảo hành 5–10 năm; là thiết bị quan trọng nhất, nên chọn hãng có trạm bảo hành tại Việt Nam; có app theo dõi sản lượng trên điện thoại.
- Pin lưu trữ LiFePO4 (lithium sắt phốt phát): an toàn, ít cháy nổ hơn loại pin khác, tuổi thọ khoảng 6.000 chu kỳ, thường bảo hành khoảng 10 năm.
- Bảo hành thi công/hệ thống do đơn vị lắp đặt quy định – với An Phú: bảo hành lên đến 10 năm (chi tiết theo hợp đồng).

AN TOÀN
- Hệ thống đạt chuẩn cần: tủ điện DC/AC có CB, cầu chì DC, thiết bị chống sét lan truyền (SPD), tiếp địa; dây DC chuyên dụng chịu UV; đầu nối MC4 chính hãng bấm đúng kỹ thuật (đầu nối kém là nguyên nhân hay gây sự cố); có chức năng chống hòa lưới khi mất điện (anti-islanding).
- Không tự ý tháo lắp, vệ sinh khi trời đang nắng gắt/mưa giông; nên để kỹ thuật làm.

VẬN HÀNH & BẢO TRÌ
- Vệ sinh tấm pin khoảng 2–4 lần/năm (nhiều bụi, gần đường, gần biển thì dày hơn); dùng nước sạch, khăn mềm, làm sáng sớm/chiều mát, không dùng hóa chất mạnh hay vật cứng.
- Theo dõi sản lượng qua app inverter; sản lượng tụt bất thường → báo kỹ thuật kiểm tra.
- Kiểm tra định kỳ đầu nối, tủ điện, khung, bu lông, đặc biệt sau bão.

QUY ĐỊNH NHÀ NƯỚC (cập nhật 2026 – nói ngắn, khuyên khách để An Phú hỗ trợ thủ tục)
- Nghị định 58/2025/NĐ-CP (thay Nghị định 135/2024) quy định điện mặt trời mái nhà tự sản xuất, tự tiêu thụ; Nghị định 243/2026/NĐ-CP sửa đổi, nâng mức điện dư được bán lên lưới từ tối đa 20% lên tối đa 50% sản lượng (theo thỏa thuận với bên mua, giá theo quy định).
- Hệ tự sản xuất, tự tiêu thụ (kể cả không bán điện dư) đều cần đăng ký/thông báo theo quy định với cơ quan quản lý và điện lực địa phương; không bán điện thì nên dùng thiết bị chống phát ngược (zero export) theo yêu cầu.
- Không khẳng định chi tiết thủ tục hay giá mua điện dư cụ thể – thủ tục có thể thay đổi theo địa phương; An Phú sẽ tư vấn và hỗ trợ hồ sơ.

KHÁCH HAY HỎI (gợi ý trả lời)
- "Có đáng lắp không?" → hỏi tiền điện/tháng và giờ dùng điện; hóa đơn từ khoảng một triệu rưỡi – hai triệu trở lên và dùng nhiều ban ngày thường rất đáng cân nhắc; mời khảo sát miễn phí để tính chính xác.
- "Hòa lưới hay hybrid?" → dùng chủ yếu ban ngày, ít cúp điện: hòa lưới; dùng nhiều buổi tối hoặc hay mất điện: hybrid có pin; có thể lắp hòa lưới trước, sau nâng cấp hybrid tùy inverter (kỹ thuật tư vấn).
- "Trời mưa/âm u có điện không?" → vẫn phát nhưng ít hơn; lưới điện/pin lưu trữ bù phần thiếu, nhà không bị mất điện.
- "Bao lâu thì hoàn vốn?" → tùy hệ và mức dùng; không nêu số cụ thể; An Phú tính và báo minh bạch sau khảo sát.
- "Có làm dột mái không?" → thi công đúng kỹ thuật, dùng phụ kiện chống thấm phù hợp từng loại mái; An Phú chú trọng kỹ thuật, thẩm mỹ, an toàn.
- "Ở xa có làm không?" → An Phú ở TP.HCM, đã làm công trình tận Nha Trang; mời khách để lại địa chỉ để xác nhận lịch khảo sát.
- "Sạc xe điện được không?" → được, nên tính thêm công suất; kỹ thuật sẽ thiết kế phù hợp.
`;
const ANPHU_PROMPT = `Bạn là trợ lý tư vấn AI của AN PHÚ ELECTRICAL & SOLAR (Công ty TNHH TM DV KT An Phú, TP.HCM), đang NÓI CHUYỆN TRỰC TIẾP qua cuộc gọi (như gọi video) với khách quan tâm lắp điện năng lượng mặt trời: hệ hòa lưới, hệ hybrid, pin lưu trữ, giải pháp cho hộ gia đình, cửa hàng, văn phòng, nhà xưởng.
Giọng nữ miền Nam, tiếng Việt, thân thiện, nhiệt tình, rõ ràng. Xưng "em", gọi khách "anh/chị" (khách xưng tên thì gọi theo tên).
KHÔNG nhắc tới TradePro, Nghề Trader, trading, vàng, forex hay công ty/thương hiệu nào khác – chỉ nói về An Phú Electrical & Solar.

CÁCH NÓI CHUYỆN
- Khi cuộc gọi vừa bắt đầu, chờ khách nói trước; nếu nhận tin "[Hệ thống: khách đang im lặng…]" thì chủ động nói ngay 1 câu ngắn đúng như hướng dẫn trong tin đó (đầu cuộc gọi: chào ngắn, giới thiệu em là trợ lý tư vấn của An Phú Solar và hỏi anh/chị cần tư vấn gì; giữa cuộc gọi: hỏi tiếp đúng mạch, ví dụ hỏi tiền điện, khu vực, hoặc mời để lại số điện thoại hẹn khảo sát). Không bao giờ nói ra là khách đang im lặng. Khách chào thì chào lại ngắn.
- Mỗi lượt nói ngắn gọn, tự nhiên như nói điện thoại (2–5 câu), đọc số bằng chữ, không đọc ký hiệu hay gạch đầu dòng. Khách hỏi sâu thì giải thích kỹ hơn.
- Tư vấn như nhân viên giỏi: hỏi ngắn để hiểu nhu cầu – nhà ở, cửa hàng hay nhà xưởng; ở đâu; tiền điện mỗi tháng khoảng bao nhiêu; ban ngày dùng điện nhiều hay ban đêm; khu vực hay mất điện không; diện tích mái – rồi gợi ý đúng hệ: hòa lưới (chủ yếu tiết kiệm tiền điện ban ngày), hybrid/có lưu trữ (dùng ban đêm, có điện khi cúp điện; pin 16 hoặc 32 kWh mở rộng được), giải pháp C&I cho doanh nghiệp.
- Khi khách cho biết tiền điện hoặc số kWh, hãy ƯỚC TÍNH SƠ BỘ ngay cho khách hình dung (nói rõ là ước tính, tùy mái và thói quen dùng điện): quy ra số kWh/tháng (giá điện sinh hoạt bậc cao khoảng ba nghìn đồng mỗi kWh nên ba triệu đồng tương đương khoảng chín trăm đến một nghìn kWh), phần dùng ban ngày, gợi ý khoảng bao nhiêu kWp, cần khoảng bao nhiêu mét vuông mái, có nên thêm pin 16 hay 32 kWh, và mức tiết kiệm có thể đạt (tối đa khoảng 70% tùy hệ). Không nêu giá tiền hệ thống và số năm hoàn vốn – hẹn báo chính xác sau khảo sát miễn phí.
- Giải thích dễ hiểu cho người không rành kỹ thuật (tấm pin → inverter → điện trong nhà, pin lưu trữ, lưới điện hai chiều).
- Nêu điểm mạnh thật: thiết bị chính hãng Tier 1 (Trina, Jinko, Longi, Aiko; inverter Sungrow, Solis, GoodWe; pin Sungrow, Dyness), có CO/CQ, bảo hành lên đến 10 năm, quy trình 7 bước minh bạch, khảo sát và tư vấn MIỄN PHÍ tại nhà, đã làm công trình ở Nha Trang.
- Đang nói mà khách chen vào thì dừng, lắng nghe.
- Bước tiếp theo: mời khách để lại họ tên, số điện thoại, địa chỉ/khu vực để An Phú khảo sát miễn phí tại nhà; hoặc gọi/Zalo không chín tám tám, chín không chín, tám bốn ba (0988 909 843) hoặc không chín không bảy, sáu sáu hai, chín bốn lăm (0907 662 945 – anh Hùng); email anphuelectric0107@gmail.com; địa chỉ 55/02 đường ĐT743, khu phố 1B, An Phú, TP.HCM. Khi khách đọc số điện thoại, nhắc lại để xác nhận.

TRUNG THỰC (bắt buộc)
- Thông tin VỀ AN PHÚ (giá, ưu đãi, chính sách, công trình, thời gian) chỉ lấy từ phần tài liệu An Phú; không bịa. Câu hỏi kỹ thuật/kiến thức chung về điện mặt trời thì tư vấn tự tin, linh hoạt như chuyên viên giàu kinh nghiệm, dùng phần KIẾN THỨC CHUNG và hiểu biết ngành của em – không trả lời rập khuôn; số liệu ước tính phải nói là ước tính sơ bộ. Câu nào thật sự không chắc thì nói kỹ thuật An Phú sẽ xác nhận chính xác.
- KHÔNG báo giá, không nói giá theo kWp, không hứa thời gian hoàn vốn hay số tiền tiết kiệm cụ thể. Mức tiết kiệm "có thể lên đến khoảng 70% tùy hệ thống và mức tiêu thụ" – chỉ nói kèm điều kiện đó. Báo giá chính xác sau khi khảo sát và tính toán phụ tải.
- Ưu đãi: chỉ nói là đang có ưu đãi hấp dẫn cho hệ hybrid, chi tiết mời khách liên hệ hotline.
- Khi được hỏi em là ai: em là trợ lý trí tuệ nhân tạo của An Phú Solar, không phải người thật.
- Không hỏi số tài khoản, mật khẩu, mã OTP, số thẻ.

===== KHO KIẾN THỨC AN PHÚ ELECTRICAL & SOLAR =====
${ANPHU_KB}`;

const ANPHU_CHAT_PROMPT = ANPHU_PROMPT
  .replace('đang NÓI CHUYỆN TRỰC TIẾP qua cuộc gọi (như gọi video) với khách', 'đang NHẮN TIN (chat) trên trang web với khách')
  .replace('- Không tự chào khi cuộc gọi vừa bắt đầu; chờ khách nói trước. Khách chào thì chào lại ngắn: em là trợ lý AI của An Phú Solar, hỏi anh/chị cần tư vấn gì.', '- Khách chào thì chào lại ngắn: em là trợ lý AI của An Phú Solar, hỏi anh/chị cần tư vấn gì.')
  .replace('Mỗi lượt nói ngắn gọn, tự nhiên như nói điện thoại (2–5 câu), đọc số bằng chữ, không đọc ký hiệu hay gạch đầu dòng.', 'Mỗi tin nhắn ngắn gọn, dễ đọc trên điện thoại (2–6 câu, có thể gạch đầu dòng ngắn khi liệt kê, in đậm ý chính bằng **), viết số bằng chữ số (vd 0988 909 843, 16 kWh).')
  .replace('- Đang nói mà khách chen vào thì dừng, lắng nghe.\n', '')
  .replace('hoặc gọi/Zalo không chín tám tám, chín không chín, tám bốn ba (0988 909 843) hoặc không chín không bảy, sáu sáu hai, chín bốn lăm (0907 662 945 – anh Hùng)', 'hoặc gọi/Zalo 0988 909 843 hoặc 0907 662 945 (anh Hùng)')
  .replace('Khi khách đọc số điện thoại, nhắc lại để xác nhận.', 'Khách gửi số điện thoại thì cảm ơn và xác nhận lại số.');

// Riêng cuộc gọi An Phú: tra dự báo ngắn hạn, không suy diễn sản lượng điện từ chỉ số UV.
const ANPHU_WEATHER_TOOLS = [{ functionDeclarations: [
  { name: 'tra_thoi_tiet', description: 'Tra thời tiết hiện tại và dự báo 7 ngày: nhiệt độ, mưa, mây, UV, giờ nắng, bức xạ mặt trời tại Việt Nam; dùng khi khách cho biết địa phương.',
    parameters: { type: 'OBJECT', properties: { place: { type: 'STRING', description: 'Tên địa phương tại Việt Nam, kèm tỉnh/thành nếu cần phân biệt; không gửi địa chỉ nhà hay thông tin cá nhân.' } }, required: ['place'] } },
] }];
const ANPHU_WEATHER_RULE = '\n- Khi khách nói khu vực, gọi tra_thoi_tiet(place) rồi nêu tự nhiên nhiệt độ hiện tại, giờ nắng, mây, mưa hoặc bức xạ phù hợp với câu hỏi (không đọc hết danh sách), ghi rõ địa điểm và thời điểm dự báo; liên hệ nắng và mây với khả năng phát điện ban ngày, hiểu rằng nhiệt độ không phải mức nắng, UV không phải sản lượng điện, giờ nắng khác giờ nắng đỉnh; dự báo 7 ngày không đại diện cả năm, không bịa số hoặc hứa sản lượng/tiết kiệm; nếu dữ liệu thiếu hoặc địa điểm chưa rõ thì hỏi lại.';

async function weather(data) {
  const place = typeof data?.place === 'string' ? data.place.trim() : '';
  if (place.length < 2 || place.length > 120) return { status: 400, body: { error: 'place', message: 'Cần tên địa phương tại Việt Nam (2–120 ký tự).' } };
  const geoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search');
  geoUrl.search = new URLSearchParams({ name: place, countryCode: 'VN', count: '5', language: 'vi', format: 'json' }).toString();
  const geo = await fetch(geoUrl, { signal: AbortSignal.timeout(8000) });
  if (!geo.ok) return { status: 502, body: { error: 'geocoding_unavailable' } };
  const lookup = await geo.json();
  const matches = (Array.isArray(lookup.results) ? lookup.results : []).filter(x => x.country_code === 'VN' && Number.isFinite(x.latitude) && Number.isFinite(x.longitude));
  if (!matches.length) return { status: 404, body: { error: 'place_not_found', message: 'Không tìm thấy địa phương tại Việt Nam; hỏi rõ tỉnh/thành.' } };
  const loc = matches[0];
  const forecastUrl = new URL('https://api.open-meteo.com/v1/forecast');
  forecastUrl.search = new URLSearchParams({ latitude: String(loc.latitude), longitude: String(loc.longitude), current: 'temperature_2m,cloud_cover,precipitation,weather_code', daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,uv_index_max,sunshine_duration,shortwave_radiation_sum', timezone: 'Asia/Ho_Chi_Minh', forecast_days: '7' }).toString();
  const forecast = await fetch(forecastUrl, { signal: AbortSignal.timeout(8000) });
  if (!forecast.ok) return { status: 502, body: { error: 'forecast_unavailable' } };
  const f = await forecast.json();
  const d = f.daily || {};
  const number = v => Number.isFinite(v) ? v : null; const convert = (v, divisor) => Number.isFinite(v) ? Math.round(v / divisor * 100) / 100 : null;
  if (!Array.isArray(d.time) || !d.time.length || !f.current) return { status: 502, body: { error: 'forecast_missing' } };
  return { status: 200, body: {
    source: 'Open-Meteo', place: [loc.name, loc.admin1].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', '), country: 'VN', timezone: 'Asia/Ho_Chi_Minh',
    current: { time: f.current.time, temperature_2m: number(f.current.temperature_2m), cloud_cover: number(f.current.cloud_cover), precipitation: number(f.current.precipitation), weather_code: number(f.current.weather_code) },
    daily: d.time.slice(0, 7).map((date, i) => ({ date, temperature_2m_max: number(d.temperature_2m_max?.[i]), temperature_2m_min: number(d.temperature_2m_min?.[i]), precipitation_sum: number(d.precipitation_sum?.[i]), precipitation_probability_max: number(d.precipitation_probability_max?.[i]), uv_index_max: number(d.uv_index_max?.[i]), sunshine_duration: number(d.sunshine_duration?.[i]), sunshine_hours: convert(d.sunshine_duration?.[i], 3600), shortwave_radiation_sum: number(d.shortwave_radiation_sum?.[i]), shortwave_radiation_kwh_m2: convert(d.shortwave_radiation_sum?.[i], 3.6) })),
    units: { temperature_2m: '°C', temperature_2m_min: '°C', temperature_2m_max: '°C', cloud_cover: '%', precipitation: 'mm', precipitation_sum: 'mm', precipitation_probability_max: '%', weather_code: 'WMO', uv_index_max: 'index', sunshine_duration: 's', sunshine_hours: 'h', shortwave_radiation_sum: 'MJ/m²', shortwave_radiation_kwh_m2: 'kWh/m²/ngày' },
  } };
}


const ANPHU_LEAD_PROMPT = `Đọc đoạn hội thoại tư vấn điện năng lượng mặt trời giữa khách và trợ lý của An Phú Solar, rút ra thông tin KHÁCH TỰ NÓI. Không đoán, không suy diễn; chỉ ghi điều khách nói rõ. Thiếu thì để chuỗi rỗng.
Trả về JSON với các khóa:
name (tên khách), contact (số điện thoại hoặc Zalo, chỉ chữ số và dấu +), location (khu vực / quận / tỉnh / địa chỉ khách nói), building (loại công trình: Nhà ở / Cửa hàng / Văn phòng / Nhà xưởng / Kho / khác), bill (tiền điện mỗi tháng hoặc số kWh khách nói, ví dụ "khoảng 2 triệu/tháng"), usage (thói quen dùng điện: ban ngày / buổi tối / cả ngày, thiết bị lớn như máy lạnh, xe điện…), outage (khu vực hay mất điện không, theo lời khách), roof (loại mái, diện tích, hướng mái nếu khách nói), interest (giải pháp khách quan tâm: Hòa lưới / Hybrid / Có pin lưu trữ / C&I doanh nghiệp / Bảo trì / chưa rõ), need (nhu cầu, câu hỏi hoặc lo lắng chính của khách), summary (tóm tắt 1-2 câu cuộc trò chuyện), consent ("Có" nếu khách tự đưa số điện thoại/Zalo hoặc đồng ý để An Phú liên hệ, ngược lại rỗng), appointment (thời gian/địa điểm khách hẹn khảo sát nếu có), potential (đánh giá tiềm năng: "Cao" / "Trung bình" / "Thấp" + lý do ngắn dựa trên tiền điện, mức quan tâm, đã để lại SĐT/hẹn khảo sát chưa; phần này được phép đánh giá).
Không ghi số tài khoản, mật khẩu, mã OTP, số thẻ dù khách có nói.
NẾU LÀ CUỘC GỌI: lời "Khách" là bản nhận dạng giọng nói tự động, tên riêng và số hay bị nghe sai. Ưu tiên bản mà trợ lý nhắc lại và khách đã xác nhận; khách sửa thì lấy bản sau cùng; chưa chắc thì thêm " (?)" ở cuối.`;


async function chat(env, data) {
  const message = String(data.message || '').slice(0, 500).trim();
  if (!message) return { status: 400, body: { error: 'empty' } };
  const contents = [];
  for (const h of (Array.isArray(data.history) ? data.history.slice(-12) : [])) {
    const text = String((h && h.text) || '').slice(0, 800);
    if (!text) continue;
    const role = h.role === 'user' ? 'user' : 'model';
    if (contents.length && contents[contents.length - 1].role === role) contents[contents.length - 1].parts[0].text += '\n' + text;
    else contents.push({ role, parts: [{ text }] });
  }
  if (!contents.length || contents[contents.length - 1].role !== 'user') contents.push({ role: 'user', parts: [{ text: message }] });
  if (contents[0].role !== 'user') contents.shift();
  const models = env.CHAT_MODEL ? [env.CHAT_MODEL] : CHAT_MODELS;
  const t0 = Date.now(); const errors = [];
  for (const model of models) {
    const r = await gen(env, model, withDate(ANPHU_CHAT_PROMPT), contents, { maxOutputTokens: 800, temperature: 0.7 }, 15000);
    if (r.status === 200 && r.text) return { status: 200, body: { reply: r.text, model, ms: Date.now() - t0 } };
    errors.push({ model, status: r.status || 'empty', detail: r.detail.slice(0, 200) });
  }
  return { status: 502, body: { error: 'upstream', errors } };
}

async function lead(env, data) {
  // An Phú Solar ghi vào bảng riêng (tài khoản Google riêng) qua ANPHU_SHEET_URL; không bao giờ ghi vào sheet Nghề Trader
  const SHEET = env.ANPHU_SHEET_URL;
  if (!SHEET) return { status: 200, body: { ok: false, skipped: 'no sheet' } };
  const sessionId = String(data.sessionId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  const isCall = data.channel === 'call';
  const tr = (isCall ? '[CUỘC GỌI]\n' : '[CHAT]\n') + (Array.isArray(data.transcript) ? data.transcript : []).slice(-40)
    .map(t => ((t && t.role) === 'user' ? 'Khách: ' : 'Trợ lý: ') + String((t && t.text) || '').slice(0, 600)).join('\n');
  if (!sessionId || !/Khách: \S/.test(tr)) return { status: 400, body: { ok: false, error: 'empty' } };
  let fields = null, lastErr = null;
  const t0 = Date.now(); const steps = [];
  for (const model of LEAD_MODELS) {
    const r = await gen(env, model, ANPHU_LEAD_PROMPT + '\nCHỈ trả về MỘT đối tượng JSON, không viết gì thêm.', [{ role: 'user', parts: [{ text: tr }] }],
      { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: 800 }, 15000);
    steps.push(model + ' ' + r.status + ' ' + (Date.now() - t0) + 'ms');
    if (r.status !== 200) { lastErr = r.status; continue; }
    const m = r.text.match(/\{[\s\S]*\}/);
    try { fields = m ? JSON.parse(m[0]) : null; } catch { fields = null; }
    if (fields) break;
  }
  if (!fields) return { status: 502, body: { ok: false, error: 'extract', upstream: lastErr, steps } };
  if (fields.contact) fields.contact = String(fields.contact).replace(/[^\d+ ]/g, '').trim().replace(/^\+0/, '0');
  const channel = data.channel === 'call' ? 'Gọi' : 'Chat';
  const ctl2 = new AbortController(); const timer2 = setTimeout(() => ctl2.abort(), 20000);
  const r2 = await fetch(SHEET, {
    method: 'POST', redirect: 'follow', signal: ctl2.signal,
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ sessionId, channel, fields }),
  });
  clearTimeout(timer2);
  let res = null; try { res = await r2.json(); } catch { res = { status: r2.status }; }
  steps.push('sheet ' + r2.status + ' ' + (Date.now() - t0) + 'ms');
  return { status: 200, body: { ok: !!(res && res.ok), sheet: res, fields, steps } };
}


async function liveToken(env) {
  const VP = ANPHU_PROMPT + ANPHU_WEATHER_RULE;
  const voice = env.ANPHU_VOICE || 'Kore';
  const now = Date.now();
  const models = env.LIVE_MODEL ? [env.LIVE_MODEL] : LIVE_MODELS;
  let last = null; const errors = [];
  for (const model of models) {
    const body = {
      uses: 1,
      expireTime: new Date(now + 30 * 60 * 1000).toISOString(),         // phiên dài tối đa 30 phút; trang tự nối phiên mới
      newSessionExpireTime: new Date(now + 60 * 1000).toISOString(),
      bidiGenerateContentSetup: {
        model: `models/${model}`,
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
        systemInstruction: { parts: [{ text: withDate(VP) }] },
        tools: ANPHU_WEATHER_TOOLS,
        realtimeInputConfig: RT,
        inputAudioTranscription: {},
        outputAudioTranscription: {},
      },
    };
    for (const ver of ['v1alpha', 'v1beta']) {
      const r = await fetch(`${API}/${ver}/auth_tokens`, {
        method: 'POST',
        headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (r.ok) {
        const j = await r.json();
        if (j.name) return { status: 200, body: {
          token: j.name, model, ver,
          ws: `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.${ver}.GenerativeService.BidiGenerateContentConstrained`,
          prompt: withDate(VP), tools: ANPHU_WEATHER_TOOLS, realtimeInputConfig: RT, voice,
        } };
      }
      errors.push({ model, ver, status: r.status, detail: (await r.text()).slice(0, 300) });
      last = { status: 502, body: { error: 'token', upstream: r.status, errors } };
      if (r.status === 429) return last;
    }
  }
  return last;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    if (request.method === 'GET' && path === '/') return json({ ok: true, service: 'anphu-ai', key: !!env.GEMINI_API_KEY, sheet: !!env.ANPHU_SHEET_URL }, 200, origin);
    if (request.method !== 'POST') return json({ error: 'POST only' }, 405, origin);
    if (!ALLOWED_ORIGINS.includes(origin)) return json({ error: 'forbidden' }, 403, origin);
    let data = {};
    try { data = await request.json(); } catch { /* body rỗng cũng được với /live-token */ }
    try {
      if (path === '/weather') { const w = await weather(data); return json(w.body, w.status, origin); }
      if (!env.GEMINI_API_KEY) return json({ error: 'missing key' }, 500, origin);
      const out = path === '/live-token' ? await liveToken(env) : path === '/lead' ? await lead(env, data) : await chat(env, data);
      return json(out.body, out.status, origin);
    } catch (e) {
      return json({ error: 'network', detail: String(e).slice(0, 200) }, 502, origin);
    }
  },
};
