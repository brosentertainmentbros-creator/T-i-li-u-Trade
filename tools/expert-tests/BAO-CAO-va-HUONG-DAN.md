# Cuộc gọi 03 · TradePro AI (tọa đàm) — Báo cáo kiểm thử & hướng dẫn

## Kiến trúc
- Trang `goi-chuyen-gia.html` + `expert-call.js` (điều khiển), `expert-floor.js` (quyền phát biểu, logic thuần), `hedge-calc.js` (tính toán bằng code).
- Worker `nghetrader-ai`: thêm `mode:'expert'` cho `/live-token` (giọng nam Charon, kiến thức `tools/expert-kb/`, 2 công cụ tính). Hai chế độ cũ tạo token **giống hệt từng byte** so với trước.
- Micro KHÔNG gửi lên AI liên tục. Nhận dạng giọng nói chạy trên trình duyệt để nắm ngữ cảnh và nghe câu gọi. Mỗi lần được mời mở **một phiên Gemini Live mới**, gửi ngữ cảnh + câu hỏi dạng chữ, nhận giọng nói, xong lượt thì đóng → không thể tự nói tiếp, không phát lại câu cũ khi mất mạng.
- Quyền tạo phản hồi và quyền phát âm thanh kiểm tra riêng, gắn mã lượt; gói đến muộn của lượt cũ bị bỏ.
- Không lưu lời nói, không ghi âm, không lưu khách vào Sheet. API key chỉ nằm trong worker.

## Kết quả
| Bộ kiểm thử | Kết quả |
|---|---|
| `hedge-calc.test.js` – toàn bộ ví dụ số (12 phương pháp, 6 kịch bản vàng, đơn vị, thiếu dữ liệu) | 28/28 |
| `expert-floor.test.js` – quyền phát biểu (16 câu nói thường không kích hoạt, câu gọi đúng, chờ hết câu, 1 lượt, chen lời, tiếng loa, dừng, kết thúc) | 41/41 |
| `e2e-browser.py` – trình duyệt thật, AI giả lập (tình huống 1–8, 14–17, 20, bảng tính) | 17/17 |
| So sánh token worker cũ/mới cho 2 cuộc gọi cũ | giống hệt |
| Cuộc gọi thật với Gemini | chờ deploy worker (cần anh cho phép) |

## Hướng dẫn nhanh cho anh Tâm
1. Mở trang bằng Chrome (máy tính hoặc Android), bấm **Bắt đầu cuộc gọi**, tick đồng ý bật micro.
2. Cứ nói chuyện với khách bình thường — AI chỉ nghe.
3. Muốn AI nói: gọi **“TradePro ơi…”**, **“Chuyên gia ơi…”**, **“AI ơi…”** (đầu câu) rồi nói hết câu hỏi; hoặc bấm **Mời AI trả lời** ngay sau khi khách hỏi; hoặc gõ câu hỏi vào ô rồi bấm Mời.
4. AI trả lời 1 lượt rồi im. Bấm **Dừng AI** hoặc nói chen để ngắt.
5. “TradePro ơi, cho anh chị xem bảng tính…” → bảng mô phỏng hiện trên màn hình.
6. Xong bấm **Kết thúc cuộc gọi** (micro được tắt hẳn).
Lưu ý: dùng loa ngoài vừa phải, đặt điện thoại/laptop gần người nói; iPhone/Safari có thể nhận giọng kém hơn — khi đó dùng nút Mời + ô gõ.
