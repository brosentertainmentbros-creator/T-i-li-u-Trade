// Kiểm thử module tính toán phòng hộ với TOÀN BỘ ví dụ trong tài liệu cuộc gọi số 03.
// Chạy: node tools/expert-tests/hedge-calc.test.js
const assert = require('assert');
const H = require('../../thu-vien-tai-lieu-github/hedge-calc.js');
let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '→', e.message); } };
const eq = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${msg}: ${a} ≠ ${b}`);
const tr = 1e6, ty = 1e9, KG = 1000; // tấn → kg

console.log('VII. 12 phương pháp phòng hộ hàng hóa');
T('1. Nông sản chưa thu hoạch – giá giảm', () => { const r = H.linear({ muc_dich: 'nam_giu', khoi_luong: 30 * KG, gia_hien_tai: 70000, gia_tuong_lai: 60000, ty_le_phong_ho: 10 / 30 });
  eq(r.gia_tri_ban_dau, 2.1 * ty, 'giá trị ban đầu'); eq(r.thay_doi_hang_that, -300 * tr, 'hàng thật'); eq(r.lai_lo_phai_sinh, 100 * tr, 'SELL'); eq(r.ket_qua_ket_hop, -200 * tr, 'kết hợp'); });
T('1. Nông sản chưa thu hoạch – giá tăng', () => { const r = H.linear({ muc_dich: 'nam_giu', khoi_luong: 30 * KG, gia_hien_tai: 70000, gia_tuong_lai: 80000, ty_le_phong_ho: 10 / 30 });
  eq(r.thay_doi_hang_that, 300 * tr, 'hàng thật'); eq(r.lai_lo_phai_sinh, -100 * tr, 'SELL lỗ'); eq(r.ket_qua_ket_hop, 200 * tr, 'kết hợp'); });
T('2. Hàng tồn kho 100 tấn – giảm/tăng', () => {
  let r = H.linear({ khoi_luong: 100 * KG, gia_hien_tai: 70000, gia_tuong_lai: 60000, ty_le_phong_ho: 0.7 });
  eq(r.gia_tri_ban_dau, 7 * ty, 'tồn kho'); eq(r.thay_doi_hang_that, -1 * ty, 'mất giá'); eq(r.lai_lo_phai_sinh, 700 * tr, 'SELL'); eq(r.ket_qua_ket_hop, -300 * tr, 'thiệt hụt');
  r = H.linear({ khoi_luong: 100 * KG, gia_hien_tai: 70000, gia_tuong_lai: 80000, ty_le_phong_ho: 0.7 });
  eq(r.ket_qua_ket_hop, 300 * tr, 'tăng ròng'); });
T('3. Hợp đồng đã ký chưa đủ hàng – giá thu mua tăng', () => { const r = H.linear({ muc_dich: 'thu_mua', khoi_luong: 100 * KG, gia_hien_tai: 60000, gia_tuong_lai: 100000, ty_le_phong_ho: 0.7, gia_ban_hop_dong: 80000 });
  eq(r.doanh_thu_hop_dong, 8 * ty, 'doanh thu'); eq(r.loi_nhuan_du_kien, 2 * ty, 'LN dự kiến'); eq(r.chi_phi_mua_that, 10 * ty, 'chi phí mua'); eq(r.loi_nhuan_khong_phong_ho, -2 * ty, 'lỗ nếu không PH');
  eq(r.lai_lo_phai_sinh, 2.8 * ty, 'BUY lãi'); eq(r.loi_nhuan_ket_hop, 800 * tr, 'kết hợp'); });
T('3. Hợp đồng đã ký – giá thu mua giảm', () => { const r = H.linear({ muc_dich: 'thu_mua', khoi_luong: 100 * KG, gia_hien_tai: 60000, gia_tuong_lai: 50000, ty_le_phong_ho: 0.7, gia_ban_hop_dong: 80000 });
  eq(r.loi_nhuan_khong_phong_ho, 3 * ty, '3 tỷ nếu không PH'); eq(r.loi_nhuan_ket_hop, 2.3 * ty, 'kết hợp 2,3 tỷ'); });
T('4. Cuốn chiếu 100 tấn / 4 tuần', () => { const r = H.rolling({ tong_nhu_cau: 100, da_mua_tung_ky: [25, 25, 25, 25] });
  assert.deepStrictEqual(r.lich.map(x => x.vi_the_con_lai), [100, 75, 50, 25, 0]); assert.strictEqual(r.canh_bao_vuot, false); });
T('5. Từng phần theo vùng giá cà phê', () => { const r = H.staged({ tong_khoi_luong: 100, muc: [{ gia: 70000, khoi_luong: 20 }, { gia: 75000, khoi_luong: 20 }, { gia: 80000, khoi_luong: 20 }, { gia: 85000, khoi_luong: 20 }], so_muc_da_thuc_hien: 1 });
  eq(r.ty_le_phong_ho, 0.8, '80%'); eq(r.gia_binh_quan, 77500, 'bình quân'); eq(r.phan_chua_phong_ho, 20, 'còn lại'); eq(r.ty_le_thuc_te, 0.2, 'chỉ 20% nếu giảm ngay'); });
T('6. BUY PUT cà phê – giảm/tăng', () => {
  let r = H.option({ loai_quyen: 'PUT', khoi_luong: 30 * KG, gia_thuc_hien: 70000, phi_moi_don_vi: 2000, gia_dao_han: 50000 });
  eq(r.tong_phi, 60 * tr, 'phí'); eq(r.gia_tri_hang_that, 1.5 * ty, 'hàng thật'); eq(r.gia_tri_noi_tai, 600 * tr, 'bù'); eq(r.gia_tri_hieu_dung, 2.04 * ty, 'hiệu dụng');
  r = H.option({ loai_quyen: 'PUT', khoi_luong: 30 * KG, gia_thuc_hien: 70000, phi_moi_don_vi: 2000, gia_dao_han: 90000 });
  eq(r.gia_tri_noi_tai, 0, 'hết giá trị'); eq(r.gia_tri_hieu_dung, 2.64 * ty, 'hiệu dụng'); });
T('7. BUY CALL bảo vệ chi phí thu mua', () => {
  let r = H.option({ loai_quyen: 'CALL', khoi_luong: 100 * KG, gia_thuc_hien: 60000, phi_moi_don_vi: 2000, gia_dao_han: 90000 });
  eq(r.tong_phi, 200 * tr, 'phí'); eq(r.chi_phi_mua_that, 9 * ty, 'mua thật'); eq(r.gia_tri_noi_tai, 3 * ty, 'bù'); eq(r.chi_phi_hieu_dung, 6.2 * ty, 'hiệu dụng');
  r = H.option({ loai_quyen: 'CALL', khoi_luong: 100 * KG, gia_thuc_hien: 60000, phi_moi_don_vi: 2000, gia_dao_han: 40000 });
  eq(r.chi_phi_hieu_dung, 4.2 * ty, 'hiệu dụng khi giảm'); });
T('8. Collar 65.000 – 85.000', () => {
  eq(H.collar({ gia_san: 65000, gia_tran: 85000, gia_dao_han: 50000 }).gia_ban_hieu_dung, 65000, 'giảm');
  eq(H.collar({ gia_san: 65000, gia_tran: 85000, gia_dao_han: 75000 }).gia_ban_hieu_dung, 75000, 'giữa');
  eq(H.collar({ gia_san: 65000, gia_tran: 85000, gia_dao_han: 100000 }).gia_ban_hieu_dung, 85000, 'trần'); });
T('10. Nhiên liệu – hiệu quả 60%', () => { const r = H.linear({ muc_dich: 'thu_mua', khoi_luong: 100000, gia_hien_tai: 20000, gia_tuong_lai: 25000, ty_le_phong_ho: 1, hieu_qua: 0.6 });
  eq(r.chi_phi_mua_ban_dau, 2 * ty, 'ban đầu'); eq(r.chi_phi_mua_that - r.chi_phi_mua_ban_dau, 500 * tr, 'tăng'); eq(r.lai_lo_phai_sinh, 300 * tr, 'bù 300tr'); eq(r.chi_phi_mua_hieu_dung - r.chi_phi_mua_ban_dau, 200 * tr, 'tăng ròng 200tr'); });
T('11. Tỷ giá 1 triệu USD', () => { const r = H.linear({ muc_dich: 'nam_giu', khoi_luong: 1e6, gia_hien_tai: 26000, gia_tuong_lai: 24000, ty_le_phong_ho: 0 });
  eq(r.gia_tri_ban_dau, 26 * ty, '26 tỷ'); eq(r.gia_tri_cuoi, 24 * ty, '24 tỷ'); eq(r.thay_doi_hang_that, -2 * ty, 'chênh 2 tỷ'); });

console.log('VIII. 6 kịch bản vàng vật chất (giá triệu đồng/lượng)');
T('1. 10 lượng sợ giảm – SELL 50%', () => {
  let r = H.linear({ khoi_luong: 10, gia_hien_tai: 150 * tr, gia_tuong_lai: 120 * tr, ty_le_phong_ho: 0.5 });
  eq(r.gia_tri_ban_dau, 1.5 * ty, '1,5 tỷ'); eq(r.gia_tri_cuoi, 1.2 * ty, '1,2 tỷ'); eq(r.lai_lo_phai_sinh, 150 * tr, '150tr'); eq(r.gia_tri_hieu_dung, 1.35 * ty, '1,35 tỷ');
  r = H.linear({ khoi_luong: 10, gia_hien_tai: 150 * tr, gia_tuong_lai: 180 * tr, ty_le_phong_ho: 0.5 }); eq(r.gia_tri_hieu_dung, 1.65 * ty, '1,65 tỷ'); });
T('2. Có tiền sợ mua đỉnh – BUY 50%', () => {
  let r = H.linear({ muc_dich: 'thu_mua', khoi_luong: 10, gia_hien_tai: 150 * tr, gia_tuong_lai: 180 * tr, ty_le_phong_ho: 0.5 });
  eq(r.chi_phi_mua_that, 1.8 * ty, '1,8 tỷ'); eq(r.chi_phi_mua_hieu_dung, 1.65 * ty, '1,65 tỷ');
  r = H.linear({ muc_dich: 'thu_mua', khoi_luong: 10, gia_hien_tai: 150 * tr, gia_tuong_lai: 120 * tr, ty_le_phong_ho: 0.5 }); eq(r.chi_phi_mua_hieu_dung, 1.35 * ty, '1,35 tỷ'); });
T('3. Tiệm vàng 100 lượng – SELL 70', () => {
  let r = H.linear({ khoi_luong: 100, gia_hien_tai: 150 * tr, gia_tuong_lai: 120 * tr, ty_le_phong_ho: 0.7 });
  eq(r.gia_tri_ban_dau, 15 * ty, '15 tỷ'); eq(r.thay_doi_hang_that, -3 * ty, '−3 tỷ'); eq(r.lai_lo_phai_sinh, 2.1 * ty, '2,1 tỷ'); eq(r.ket_qua_ket_hop, -900 * tr, '−900tr');
  r = H.linear({ khoi_luong: 100, gia_hien_tai: 150 * tr, gia_tuong_lai: 180 * tr, ty_le_phong_ho: 0.7 }); eq(r.ket_qua_ket_hop, 900 * tr, '+900tr'); });
T('4. Đơn hàng 100 lượng chưa mua đủ', () => {
  let r = H.linear({ muc_dich: 'thu_mua', khoi_luong: 100, gia_hien_tai: 150 * tr, gia_tuong_lai: 180 * tr, ty_le_phong_ho: 0.7, gia_ban_hop_dong: 160 * tr });
  eq(r.doanh_thu_hop_dong, 16 * ty, '16 tỷ'); eq(r.loi_nhuan_du_kien, 1 * ty, '1 tỷ'); eq(r.loi_nhuan_khong_phong_ho, -2 * ty, '−2 tỷ'); eq(r.lai_lo_phai_sinh, 2.1 * ty, '2,1 tỷ'); eq(r.loi_nhuan_ket_hop, 100 * tr, '+100tr');
  r = H.linear({ muc_dich: 'thu_mua', khoi_luong: 100, gia_hien_tai: 150 * tr, gia_tuong_lai: 180 * tr, ty_le_phong_ho: 1, gia_ban_hop_dong: 160 * tr }); eq(r.loi_nhuan_ket_hop, 1 * ty, '100% giữ 1 tỷ'); });
T('5. Bảo vệ thành quả – phòng hộ tăng dần', () => {
  const r = H.staged({ tong_khoi_luong: 20, muc: [150, 160, 170, 180].map(g => ({ gia: g * tr, khoi_luong: 5 })) });
  eq(r.gia_binh_quan, 165 * tr, '165tr'); eq(r.gia_binh_quan * r.tong_khoi_luong, 3.3 * ty, '3,3 tỷ'); eq(r.ty_le_phong_ho, 1, '100%'); });
T('6. PUT bảo vệ 10 lượng', () => {
  let r = H.option({ loai_quyen: 'PUT', khoi_luong: 10, gia_thuc_hien: 150 * tr, phi_moi_don_vi: 3 * tr, gia_dao_han: 120 * tr });
  eq(r.tong_phi, 30 * tr, 'phí 30tr'); eq(r.gia_tri_noi_tai, 300 * tr, 'bù 300tr'); eq(r.gia_tri_hieu_dung, 1.47 * ty, '1,47 tỷ');
  r = H.option({ loai_quyen: 'PUT', khoi_luong: 10, gia_thuc_hien: 150 * tr, phi_moi_don_vi: 3 * tr, gia_dao_han: 180 * tr }); eq(r.gia_tri_hieu_dung, 1.77 * ty, '1,77 tỷ'); });
T('XI. 20 lượng giảm 10tr, phòng hộ một nửa', () => { const r = H.linear({ khoi_luong: 20, gia_hien_tai: 150 * tr, gia_tuong_lai: 140 * tr, ty_le_phong_ho: 0.5 });
  eq(r.thay_doi_hang_that, -200 * tr, '−200tr'); eq(r.lai_lo_phai_sinh, 100 * tr, '+100tr'); eq(r.ket_qua_ket_hop, -100 * tr, 'còn −100tr'); });

console.log('X. Quy đổi đơn vị');
T('1 lượng = 37,5 g; 1 chỉ = 3,75 g', () => { eq(H.convert(1, 'lượng', 'gram'), 37.5, 'lượng'); eq(H.convert(1, 'chỉ', 'gram'), 3.75, 'chỉ'); eq(H.convert(1, 'luong', 'chi'), 10, '10 chỉ'); });
T('1 lượng ≈ 1,20565 oz; 10 lượng ≈ 12,0565; 100 lượng ≈ 120,5653', () => {
  assert.strictEqual(H.convert(1, 'luong', 'ounce').toFixed(5), '1.20565'); assert.strictEqual(H.convert(10, 'luong', 'ounce').toFixed(4), '12.0565'); assert.strictEqual(H.convert(100, 'luong', 'ounce').toFixed(4), '120.5653'); });
T('kg ↔ tấn ↔ gram', () => { eq(H.convert(1, 'tấn', 'kg'), 1000, 'tấn'); eq(H.convert(2500, 'kg', 'tan'), 2.5, 'kg→tấn'); eq(H.convert(1, 'kg', 'luong'), 1000 / 37.5, 'kg→lượng'); });

console.log('Dữ liệu thiếu / sai');
T('Thiếu giá tương lai → báo lỗi rõ ràng', () => assert.throws(() => H.linear({ khoi_luong: 10, gia_hien_tai: 150 }), /Thiếu dữ liệu: giá giả định tương lai/));
T('Thiếu loại quyền chọn → báo lỗi', () => assert.throws(() => H.option({ khoi_luong: 10 }), /PUT hoặc CALL/));
T('Đơn vị lạ → báo lỗi', () => assert.throws(() => H.convert(1, 'lot', 'gram'), /không hỗ trợ/));
T('Tỷ lệ nhập dạng % (50) tự hiểu là 0,5', () => eq(H.linear({ khoi_luong: 10, gia_hien_tai: 1, gia_tuong_lai: 2, ty_le_phong_ho: 50 }).ty_le_phong_ho, 0.5, '50%'));
T('Cuốn chiếu mua vượt nhu cầu → cảnh báo', () => assert.strictEqual(H.rolling({ tong_nhu_cau: 100, da_mua_tung_ky: [60, 60] }).canh_bao_vuot, true));
T('Bảng hiển thị có đủ dòng so sánh', () => { const rows = H.table(H.linear({ khoi_luong: 10, gia_hien_tai: 150 * tr, gia_tuong_lai: 120 * tr, ty_le_phong_ho: 0.5 })).map(x => x.nhan);
  ['Giá trị tài sản ban đầu', 'Lãi/lỗ hàng thật', 'Lãi/lỗ vị thế phái sinh', 'Kết quả kết hợp', 'Nếu không phòng hộ'].forEach(k => assert.ok(rows.includes(k), k)); });

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
