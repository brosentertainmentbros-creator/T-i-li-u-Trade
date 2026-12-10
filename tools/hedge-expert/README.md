# Cuộc gọi 03 – Chuyên gia phòng hộ (nhánh phát triển)

## Vận hành
Mở goi-chuyen-gia.html trên HTTPS. Mọi người đồng ý bật micro, anh Tâm nhấn Bắt đầu. Có thể sửa văn bản nhận dạng và nhập câu hỏi. AI không tự chào; khi chế độ giọng nói bật, câu gọi trực tiếp bắt đầu bằng TradePro AI và lời yêu cầu rõ ràng kích hoạt một lượt sau khoảng 2,5 giây không có lời nhận dạng tiếp. Có thể tắt chế độ này và bấm Mời AI trả lời. Dừng AI hủy yêu cầu đang chạy ở phía trình duyệt, khóa phát âm và loại bỏ callback cũ. Kết thúc giải phóng micro và xóa nội dung trong bộ nhớ trang. Không gửi sang hệ thống lead. Bảng tính dùng VND/đơn vị chuẩn hóa; giá giả định không phải giá live.

## Triển khai
Không merge vào main hoặc deploy production trước khi được duyệt. Worker hiện có thêm một route độc lập /hedge-expert; các route cũ giữ nguyên. Cần triển khai worker.js vào Cloudflare Worker hiện có, giữ Secrets hiện hành; hoặc thử trên Worker staging với cấu hình tương ứng. Chỉ sau khi triển khai endpoint và kiểm thử thực tế mới xuất bản frontend. Frontend từ chối mọi reply không có mode hedge-expert (kể cả khi backend cũ trả lời TradePro).

## Giới hạn bản thử nghiệm
- Web Speech API dùng giọng Việt có trên thiết bị; chưa khóa giọng nam miền Nam. Nhận dạng tùy hỗ trợ của trình duyệt, có thể xử lý qua nhà cung cấp nhận dạng. Chỉ gửi văn bản tới backend khi được mời. Không cam kết dịch vụ bên ngoài không lưu dữ liệu.
- Chế độ giọng nói thử nghiệm và điều khiển thủ công; chưa có xác minh người nói, bất kỳ người nào nói đúng câu gọi có thể kích hoạt. Ngắt theo mức âm thanh là thử nghiệm, tiếng loa có thể gây ngắt nhầm; nút Dừng AI luôn có. Không kích hoạt chỉ vì khoảng im lặng hoặc nhắc đến AI.
- Ảnh đại diện tạm là logo hiện có vì chưa có ảnh nhân vật trong repo. Chưa có trang quản trị/RAG hoặc tự động chuyển đổi lot/tiền tệ; bảng nhận dữ liệu chuẩn hóa. Model không có tool calling tự động, nhưng nhận kết quả server tính khi bảng được chọn.
- Backend dùng hạ tầng Gemini chat hiện tại, không mở Gemini Live tự động. Chưa xác nhận quota hay chất lượng voice thật.

## Kiểm thử
Đã kiểm tra cú pháp JS; 6 kiểm thử công thức; 4 xác nhận endpoint với upstream giả lập. Chưa thử microphone, tiếng nói chen, trình duyệt di động, Worker thật, hai cuộc gọi cũ trên production, hay deployment. Không tuyên bố hoàn thành toàn bộ.
