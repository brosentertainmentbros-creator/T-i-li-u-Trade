/**
 * AN PHÚ SOLAR – nhận thông tin khách từ máy chủ (Cloudflare Worker) và ghi vào bảng "Khách hàng"
 * của Google Sheet "An Phú Solar – Khách hàng" (chủ: tradepro.vtrader@gmail.com; tách riêng khỏi sheet khách Nghề Trader).
 * Mỗi cuộc gọi / cuộc chat là 1 dòng theo Mã phiên. Cột "Trạng thái gọi" và "Ghi chú sale" dành cho nhân viên, không bị ghi đè.
 * Triển khai: Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone.
 * Chỉ máy chủ Cloudflare biết địa chỉ web app này; không dán địa chỉ vào trang web.
 */
var SHEET_ID = '19apTnZ4ZeGaZ4S98ZWQKAiQ71kyzNH5MGD9COqRoPKI'; // Google Sheet "An Phú Solar – Khách hàng"
var HEADERS = ['Mã phiên', 'Bắt đầu', 'Cập nhật', 'Kênh', 'Tên', 'SĐT / Zalo', 'Khu vực / địa chỉ', 'Loại công trình',
  'Tiền điện / tháng', 'Thói quen dùng điện', 'Hay mất điện?', 'Mái nhà', 'Giải pháp quan tâm', 'Nhu cầu / câu hỏi',
  'Tóm tắt', 'Đồng ý liên hệ', 'Hẹn khảo sát', 'Tiềm năng', 'Trạng thái gọi', 'Ghi chú sale'];
var FIELD_COL = { name: 5, contact: 6, location: 7, building: 8, bill: 9, usage: 10, outage: 11, roof: 12, interest: 13, need: 14, summary: 15, consent: 16, appointment: 17, potential: 18 };

function sheet_() {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sh = ss.getSheetByName('Khách hàng') || ss.getSheets()[0];
  if (sh.getName() !== 'Khách hàng') sh.setName('Khách hàng');
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEADERS);
    sh.getRange('F:F').setNumberFormat('@');   // giữ số 0 đầu SĐT
    sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#0b2a5b').setFontColor('#fbbf24');
    sh.setFrozenRows(1);
    sh.setColumnWidths(1, HEADERS.length, 150);
    sh.setColumnWidth(14, 280); sh.setColumnWidth(15, 320);
  }
  return sh;
}

/** Chạy 1 lần trong trình soạn thảo để cấp quyền và tạo dòng tiêu đề. */
function setup() {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  if (ss.getName() !== 'An Phú Solar – Khách hàng') ss.rename('An Phú Solar – Khách hàng');
  sheet_();
  Logger.log('OK: ' + ss.getUrl());
}

function doGet() {
  sheet_();
  return out_({ ok: true, sheet: 'An Phú Solar – Khách hàng' });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var d = JSON.parse(e.postData.contents || '{}');
    if (!d.sessionId || !d.fields) return out_({ ok: false, error: 'bad request' });
    var sh = sheet_(), now = new Date();
    var ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
    var idx = ids.indexOf(String(d.sessionId));
    if (idx < 0) {
      var row = new Array(HEADERS.length).fill('');
      row[0] = String(d.sessionId); row[1] = now; row[2] = now; row[3] = d.channel || '';
      sh.appendRow(row);
      idx = sh.getLastRow() - 2;
    }
    var r = idx + 2;
    var cur = sh.getRange(r, 1, 1, HEADERS.length).getValues()[0];
    cur[2] = now;
    if (d.channel && String(cur[3]).indexOf(d.channel) < 0) cur[3] = cur[3] ? cur[3] + ', ' + d.channel : d.channel;
    Object.keys(FIELD_COL).forEach(function (k) {
      var v = d.fields[k];
      if (v === undefined || v === null) return;
      v = String(v).replace(/[\r\n]+/g, ' ').trim().slice(0, 500);
      if (!v || /^(không rõ|chưa rõ|n\/a|null|none|-)$/i.test(v)) return;
      if (/^[=+\-@]/.test(v)) v = "'" + v;   // chặn công thức độc hại
      cur[FIELD_COL[k] - 1] = v;
    });
    sh.getRange(r, 1, 1, HEADERS.length).setValues([cur]);
    return out_({ ok: true, row: r });
  } catch (err) {
    return out_({ ok: false, error: String(err).slice(0, 200) });
  } finally {
    lock.releaseLock();
  }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
