# Cuộc gọi 03 · TradePro AI — Báo cáo & hướng dẫn

## Cách hoạt động
- Trang `goi-chuyen-gia.html` + `expert-call.js` (gọi video toàn màn hình) + `hedge-calc.js` (tính bằng code).
- Worker `nghetrader-ai` chế độ `expert-live`: giọng nam Charon, kiến thức `tools/expert-kb/`, 2 công cụ tính, ngừng nói ~0,6 giây là AI trả lời. Hai chế độ cũ tạo token giống hệt trước.
- **Mic là công tắc phát biểu:** mic bật → âm thanh gửi tới Gemini, AI nghe và trả lời; mic tắt → không gửi gì, AI không nghe (anh Tâm nói riêng với khách thì tắt mic).
- Nói chen → AI dừng ngay. Nút ■ dừng câu AI đang nói. Phiên hết hạn/rớt mạng → tự nối phiên mới, chỉ gửi ngữ cảnh dạng chữ, không phát lại câu cũ.
- Mở trang là kết nối sẵn phiên AI (chưa bật mic, chưa gửi âm thanh) để bấm gọi là nói được ngay.
- Không ghi âm, không lưu. API key chỉ trong worker.

## Kiểm thử
| Bộ | Kết quả |
|---|---|
| `hedge-calc.test.js` – mọi ví dụ số trong tài liệu | 28/28 |
| `e2e-browser.py` – trình duyệt thật, AI giả lập | 19/19 (gồm video đứng chờ / video nói) |
| So sánh token 2 cuộc gọi cũ | giống hệt |
| Gemini thật: kết nối, không tự chào, trả lời câu hỏi, gọi công cụ đúng số | đạt |

## Hướng dẫn anh Tâm
1. Mở trang bằng Chrome, bấm nút xanh **Gọi TradePro AI**.
2. Mic bật sẵn → cứ hỏi. Nói chuyện riêng với khách → bấm mic (có gạch chéo) để AI không nghe. Muốn hỏi → bấm mic bật lại rồi nói.
3. Bấm nút đỏ để kết thúc.
