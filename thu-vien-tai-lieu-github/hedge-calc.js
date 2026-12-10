/*!
 * TradePro AI – Module tính toán phòng hộ (cuộc gọi số 03)
 * Tính bằng code, KHÔNG để mô hình ngôn ngữ tự ước lượng.
 * Mọi kết quả là mô hình lý tưởng (tuyến tính / quyền chọn tại đáo hạn), chưa tính rủi ro cơ sở,
 * ký quỹ, phí giữ lệnh, chênh lệch giá trong nước – quốc tế trừ khi người dùng nhập chi phí.
 * Dùng được cả trên trình duyệt (window.HedgeCalc) và Node (module.exports) để kiểm thử.
 */
(function (root) {
  'use strict';

  // ---------- Đơn vị ----------
  var GRAM_PER = { gram: 1, g: 1, chi: 3.75, luong: 37.5, ounce: 31.1034768, oz: 31.1034768, kg: 1000, tan: 1000000 };
  var UNIT_ALIAS = { 'gam': 'gram', 'chỉ': 'chi', 'lượng': 'luong', 'cây': 'luong', 'troy ounce': 'ounce', 'ounce': 'ounce', 'tấn': 'tan', 'ton': 'tan', 'kilogram': 'kg', 'kilôgam': 'kg' };
  function normUnit(u) {
    u = String(u || '').trim().toLowerCase();
    return UNIT_ALIAS[u] || u;
  }
  function num(x, name) {
    if (x === null || x === undefined || x === '') throw new Error('Thiếu dữ liệu: ' + name);
    var v = typeof x === 'number' ? x : Number(String(x).replace(/[^\d.\-eE]/g, ''));
    if (!isFinite(v)) throw new Error('Giá trị không hợp lệ: ' + name);
    return v;
  }
  /** Quy đổi khối lượng giữa gram, chỉ, lượng, troy ounce, kg, tấn. */
  function convert(value, from, to) {
    var f = normUnit(from), t = normUnit(to);
    if (!GRAM_PER[f] || !GRAM_PER[t]) throw new Error('Đơn vị không hỗ trợ: ' + from + ' → ' + to);
    return num(value, 'giá trị') * GRAM_PER[f] / GRAM_PER[t];
  }

  // ---------- Phòng hộ tuyến tính (SELL / BUY) ----------
  /**
   * p = {
   *   muc_dich: 'nam_giu' (đang có hàng, sợ giảm) | 'thu_mua' (sắp phải mua, sợ tăng),
   *   khoi_luong, gia_hien_tai, gia_tuong_lai,
   *   ty_le_phong_ho (0..1 hoặc 0..100),
   *   chieu: 'SELL' | 'BUY' (mặc định theo mục đích),
   *   gia_vao_phai_sinh, gia_dong_phai_sinh (mặc định = giá hàng thật – mô hình lý tưởng),
   *   hieu_qua (0..1, mặc định 1: phái sinh bù đúng 100% biến động),
   *   chi_phi (mặc định 0), gia_ban_hop_dong (tuỳ chọn, khi đã ký bán trước)
   * }
   */
  function linear(p) {
    var mucDich = p.muc_dich === 'thu_mua' ? 'thu_mua' : 'nam_giu';
    var Q = num(p.khoi_luong, 'khối lượng');
    var P0 = num(p.gia_hien_tai, 'giá hiện tại');
    var P1 = num(p.gia_tuong_lai, 'giá giả định tương lai');
    var r = num(p.ty_le_phong_ho === undefined ? 0 : p.ty_le_phong_ho, 'tỷ lệ phòng hộ');
    if (r > 1) r = r / 100;
    if (r < 0 || r > 1.5) throw new Error('Tỷ lệ phòng hộ phải từ 0% đến 150%');
    var side = String(p.chieu || (mucDich === 'nam_giu' ? 'SELL' : 'BUY')).toUpperCase();
    var E0 = p.gia_vao_phai_sinh === undefined || p.gia_vao_phai_sinh === null ? P0 : num(p.gia_vao_phai_sinh, 'giá vào phái sinh');
    var E1 = p.gia_dong_phai_sinh === undefined || p.gia_dong_phai_sinh === null ? P1 : num(p.gia_dong_phai_sinh, 'giá đóng phái sinh');
    var eff = p.hieu_qua === undefined ? 1 : num(p.hieu_qua, 'hiệu quả');
    if (eff > 1) eff = eff / 100;
    var cost = p.chi_phi ? num(p.chi_phi, 'chi phí') : 0;
    var Qh = Q * r;
    var deriv = (side === 'SELL' ? Qh * (E0 - E1) : Qh * (E1 - E0)) * eff;
    var out = { loai: 'tuyen_tinh', muc_dich: mucDich, chieu: side, khoi_luong: Q, ty_le_phong_ho: r, khoi_luong_phong_ho: Qh,
      gia_hien_tai: P0, gia_tuong_lai: P1, lai_lo_phai_sinh: deriv, chi_phi: cost };
    if (mucDich === 'nam_giu') {
      out.gia_tri_ban_dau = Q * P0;
      out.gia_tri_cuoi = Q * P1;
      out.thay_doi_hang_that = Q * (P1 - P0);
      out.gia_tri_hieu_dung = out.gia_tri_cuoi + deriv - cost;
      out.ket_qua_ket_hop = out.thay_doi_hang_that + deriv - cost;
      out.ket_qua_khong_phong_ho = out.thay_doi_hang_that;
    } else {
      out.chi_phi_mua_ban_dau = Q * P0;
      out.chi_phi_mua_that = Q * P1;
      out.chi_phi_mua_hieu_dung = out.chi_phi_mua_that - deriv + cost;
      if (p.gia_ban_hop_dong !== undefined && p.gia_ban_hop_dong !== null) {
        var S = num(p.gia_ban_hop_dong, 'giá bán hợp đồng');
        out.doanh_thu_hop_dong = Q * S;
        out.loi_nhuan_du_kien = Q * (S - P0);
        out.loi_nhuan_khong_phong_ho = Q * (S - P1);
        out.loi_nhuan_ket_hop = out.loi_nhuan_khong_phong_ho + deriv - cost;
      }
    }
    return out;
  }

  // ---------- Quyền chọn tại đáo hạn ----------
  /**
   * p = { loai_quyen: 'PUT'|'CALL', khoi_luong, gia_thuc_hien, phi_moi_don_vi, gia_dao_han,
   *       gia_hien_tai (tuỳ chọn) }
   * PUT: bảo vệ hàng đang giữ (doanh thu/giá trị hiệu dụng). CALL: giới hạn chi phí thu mua.
   */
  function option(p) {
    var type = String(p.loai_quyen || '').toUpperCase();
    if (type !== 'PUT' && type !== 'CALL') throw new Error('Thiếu loại quyền chọn (PUT hoặc CALL)');
    var Q = num(p.khoi_luong, 'khối lượng');
    var K = num(p.gia_thuc_hien, 'giá thực hiện');
    var prem = num(p.phi_moi_don_vi, 'phí quyền chọn');
    var ST = num(p.gia_dao_han, 'giá tại đáo hạn');
    var intrinsic = type === 'PUT' ? Math.max(K - ST, 0) * Q : Math.max(ST - K, 0) * Q;
    var fee = prem * Q;
    var out = { loai: 'quyen_chon', loai_quyen: type, khoi_luong: Q, gia_thuc_hien: K, phi_moi_don_vi: prem, tong_phi: fee,
      gia_dao_han: ST, gia_tri_noi_tai: intrinsic, ket_qua_rong_quyen_chon: intrinsic - fee };
    if (type === 'PUT') {
      out.gia_tri_hang_that = Q * ST;
      out.gia_tri_hieu_dung = out.gia_tri_hang_that + intrinsic - fee;
      out.gia_san_hieu_dung_moi_don_vi = K - prem;
    } else {
      out.chi_phi_mua_that = Q * ST;
      out.chi_phi_hieu_dung = out.chi_phi_mua_that - intrinsic + fee;
      out.gia_tran_hieu_dung_moi_don_vi = K + prem;
    }
    return out;
  }

  /** Collar: mua PUT giá sàn, bán CALL giá trần. Trả giá bán hiệu dụng mỗi đơn vị (trước phí ròng nếu phi_rong = 0). */
  function collar(p) {
    var floor = num(p.gia_san, 'giá sàn (PUT)'), cap = num(p.gia_tran, 'giá trần (CALL)');
    if (cap < floor) throw new Error('Giá trần phải lớn hơn hoặc bằng giá sàn');
    var ST = num(p.gia_dao_han, 'giá tại đáo hạn');
    var net = p.phi_rong ? num(p.phi_rong, 'phí ròng') : 0;
    var eff = Math.min(Math.max(ST, floor), cap) - net;
    var out = { loai: 'collar', gia_san: floor, gia_tran: cap, gia_dao_han: ST, phi_rong_moi_don_vi: net, gia_ban_hieu_dung: eff };
    if (p.khoi_luong !== undefined) { var Q = num(p.khoi_luong, 'khối lượng'); out.khoi_luong = Q; out.doanh_thu_hieu_dung = eff * Q; }
    return out;
  }

  /** Phòng hộ từng phần theo các mốc giá: muc = [{gia, khoi_luong}], tong_khoi_luong. */
  function staged(p) {
    var total = num(p.tong_khoi_luong, 'tổng khối lượng');
    var levels = (p.muc || []).map(function (m, i) { return { gia: num(m.gia, 'giá mốc ' + (i + 1)), khoi_luong: num(m.khoi_luong, 'khối lượng mốc ' + (i + 1)) }; });
    if (!levels.length) throw new Error('Thiếu các mốc phòng hộ');
    var q = 0, v = 0;
    levels.forEach(function (m) { q += m.khoi_luong; v += m.gia * m.khoi_luong; });
    var out = { loai: 'tung_phan', tong_khoi_luong: total, muc: levels, khoi_luong_da_phong_ho: q, ty_le_phong_ho: q / total,
      gia_binh_quan: v / q, phan_chua_phong_ho: total - q };
    if (p.so_muc_da_thuc_hien !== undefined) {
      var k = Math.max(0, Math.min(levels.length, Math.floor(num(p.so_muc_da_thuc_hien, 'số mốc đã thực hiện'))));
      var qk = levels.slice(0, k).reduce(function (s, m) { return s + m.khoi_luong; }, 0);
      out.khoi_luong_thuc_te_da_phong_ho = qk; out.ty_le_thuc_te = qk / total;
    }
    return out;
  }

  /** Phòng hộ cuốn chiếu: nhu cầu mua tong, đã mua theo từng kỳ → vị thế BUY còn lại = tổng − đã mua. */
  function rolling(p) {
    var total = num(p.tong_nhu_cau, 'tổng nhu cầu');
    var bought = (p.da_mua_tung_ky || []).map(function (x, i) { return num(x, 'kỳ ' + (i + 1)); });
    var acc = 0, rows = [{ ky: 0, da_mua_luy_ke: 0, vi_the_con_lai: total }];
    bought.forEach(function (b, i) { acc += b; rows.push({ ky: i + 1, da_mua_luy_ke: acc, vi_the_con_lai: Math.max(total - acc, 0) }); });
    return { loai: 'cuon_chieu', tong_nhu_cau: total, lich: rows, canh_bao_vuot: acc > total };
  }

  // ---------- Định dạng tiền Việt ----------
  function vnd(x) {
    var s = x < 0 ? '−' : '', a = Math.abs(x);
    if (a >= 1e9) return s + trimZ((a / 1e9).toFixed(3)) + ' tỷ';
    if (a >= 1e6) return s + trimZ((a / 1e6).toFixed(1)) + ' triệu';
    return s + Math.round(a).toLocaleString('vi-VN') + ' đ';
  }
  function trimZ(t) { return t.replace(/\.?0+$/, '').replace('.', ','); }

  /** Bảng hiển thị cho giao diện: [{nhan, gia_tri}] */
  function table(res) {
    var R = [];
    function row(k, v) { if (v !== undefined && v !== null) R.push({ nhan: k, gia_tri: v }); }
    if (res.loai === 'tuyen_tinh') {
      row('Chiều phòng hộ', res.chieu + ' · tỷ lệ ' + Math.round(res.ty_le_phong_ho * 1000) / 10 + '%');
      row('Khối lượng tương ứng', String(Math.round(res.khoi_luong_phong_ho * 1000) / 1000));
      if (res.muc_dich === 'nam_giu') {
        row('Giá trị tài sản ban đầu', vnd(res.gia_tri_ban_dau));
        row('Lãi/lỗ hàng thật', vnd(res.thay_doi_hang_that));
        row('Lãi/lỗ vị thế phái sinh', vnd(res.lai_lo_phai_sinh));
        if (res.chi_phi) row('Chi phí', vnd(-res.chi_phi));
        row('Kết quả kết hợp', vnd(res.ket_qua_ket_hop));
        row('Nếu không phòng hộ', vnd(res.ket_qua_khong_phong_ho));
        row('Giá trị tài sản hiệu dụng', vnd(res.gia_tri_hieu_dung));
      } else {
        row('Chi phí mua theo giá mới', vnd(res.chi_phi_mua_that));
        row('Lãi/lỗ vị thế phái sinh', vnd(res.lai_lo_phai_sinh));
        if (res.chi_phi) row('Chi phí', vnd(res.chi_phi));
        row('Chi phí mua hiệu dụng', vnd(res.chi_phi_mua_hieu_dung));
        if (res.loi_nhuan_ket_hop !== undefined) {
          row('Lợi nhuận nếu không phòng hộ', vnd(res.loi_nhuan_khong_phong_ho));
          row('Lợi nhuận kết hợp', vnd(res.loi_nhuan_ket_hop));
        }
      }
    } else if (res.loai === 'quyen_chon') {
      row('Quyền chọn', res.loai_quyen + ' · giá thực hiện ' + res.gia_thuc_hien.toLocaleString('vi-VN'));
      row('Tổng phí quyền chọn', vnd(res.tong_phi));
      row('Giá trị nội tại tại đáo hạn', vnd(res.gia_tri_noi_tai));
      if (res.loai_quyen === 'PUT') { row('Giá trị hàng thật', vnd(res.gia_tri_hang_that)); row('Tổng giá trị hiệu dụng', vnd(res.gia_tri_hieu_dung)); }
      else { row('Chi phí mua hàng thật', vnd(res.chi_phi_mua_that)); row('Chi phí hiệu dụng', vnd(res.chi_phi_hieu_dung)); }
    } else if (res.loai === 'collar') {
      row('Vùng giá', res.gia_san.toLocaleString('vi-VN') + ' – ' + res.gia_tran.toLocaleString('vi-VN'));
      row('Giá tại đáo hạn', res.gia_dao_han.toLocaleString('vi-VN'));
      row('Giá bán hiệu dụng', res.gia_ban_hieu_dung.toLocaleString('vi-VN'));
      if (res.doanh_thu_hieu_dung !== undefined) row('Doanh thu hiệu dụng', vnd(res.doanh_thu_hieu_dung));
    } else if (res.loai === 'tung_phan') {
      res.muc.forEach(function (m, i) { row('Mốc ' + (i + 1), m.gia.toLocaleString('vi-VN') + ' · ' + m.khoi_luong); });
      row('Tỷ lệ phòng hộ nếu đủ các mốc', Math.round(res.ty_le_phong_ho * 1000) / 10 + '%');
      row('Giá bình quân danh nghĩa', Math.round(res.gia_binh_quan).toLocaleString('vi-VN'));
      row('Phần chưa phòng hộ', String(res.phan_chua_phong_ho));
    } else if (res.loai === 'cuon_chieu') {
      res.lich.forEach(function (x) { row(x.ky === 0 ? 'Ban đầu' : 'Kỳ ' + x.ky, 'đã mua ' + x.da_mua_luy_ke + ' · vị thế còn ' + x.vi_the_con_lai); });
    }
    return R;
  }

  var api = { convert: convert, linear: linear, option: option, collar: collar, staged: staged, rolling: rolling, vnd: vnd, table: table, GRAM_PER: GRAM_PER };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.HedgeCalc = api;
})(typeof window !== 'undefined' ? window : this);
