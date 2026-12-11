/**
 * Nhận thông tin khách từ máy chủ Nghề Trader (Cloudflare Worker) và ghi vào Sheet "Khách hàng".
 * Mỗi cuộc trò chuyện là 1 dòng (theo Mã phiên). Thông tin mới chỉ điền vào ô còn trống
 * hoặc ghi đè khi khách nói lại; cột "Trạng thái" và "Ghi chú" dành cho sale, không bao giờ bị ghi đè.
 *
 * Triển khai: Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone.
 * Chỉ máy chủ Cloudflare biết địa chỉ web app này; không dán địa chỉ vào trang web.
 */
var SPREADSHEET_ID = '1YenuLznJUZZtbeBqJNvIC2RBz74QNKDzo5KWua-g754'; // Sheet "Nghề Trader - Khách hàng từ web"
var SHEET_NAME = 'Khách hàng';
var HEADERS = ['Mã phiên', 'Bắt đầu', 'Cập nhật', 'Kênh', 'Tên', 'SĐT / Zalo', 'Tỉnh thành',
  'Kinh nghiệm', 'Thị trường quan tâm', 'Sản phẩm quan tâm', 'Nhu cầu / khó khăn', 'Tóm tắt',
  'Đồng ý liên hệ', 'Trạng thái', 'Ghi chú', 'Vốn dự kiến', 'Đánh giá / kỳ vọng', 'Nhóm khách', 'Tiềm năng'];
/** Chạy hàm này 1 lần trong trình soạn thảo để cấp quyền và tạo dòng tiêu đề. */
function setup() { sheet_(); }

var FIELD_COL = { name: 5, contact: 6, location: 7, experience: 8, markets: 9, interest: 10, need: 11, summary: 12, consent: 13, capital: 16, expectation: 17, segment: 18, potential: 19 };

function sheet_() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEADERS);
    sh.getRange('F:F').setNumberFormat('@'); // giữ số 0 đầu SĐT
    sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#07111f').setFontColor('#f0c874');
    sh.setFrozenRows(1);
    sh.setColumnWidths(1, HEADERS.length, 150);
    sh.setColumnWidth(12, 320);
  }
  // Sheet cũ thiếu cột mới thì bổ sung tiêu đề (không đụng dữ liệu)
  var head = sh.getRange(1, 1, 1, HEADERS.length);
  var cur = head.getValues()[0];
  if (cur.join('|') !== HEADERS.join('|')) {
    head.setValues([HEADERS]).setFontWeight('bold').setBackground('#07111f').setFontColor('#f0c874');
    sh.setColumnWidth(17, 320);
  }
  return sh;
}

function lookup_(phone, sid) {
  // Tra khách cũ theo SĐT: chỉ trả tên + các mục đã biết (không trả chi tiết hồ sơ)
  var want = String(phone).replace(/\D/g, '').replace(/^84/, '0');
  sid = String(sid || '');
  var sh = sheet_(), n = sh.getLastRow() - 1;
  if (want.length >= 9 && n > 0) {
    var rows = sh.getRange(2, 1, n, HEADERS.length).getValues();
    for (var i = rows.length - 1; i >= 0; i--) {
      var ph = String(rows[i][5]).replace(/\D/g, '').replace(/^84/, '0');
      if (ph && ph.slice(-9) === want.slice(-9) && String(rows[i][0]) !== sid) {
        var known = [];
        [[4, 'tên'], [6, 'tỉnh thành'], [7, 'kinh nghiệm'], [8, 'thị trường quan tâm'], [9, 'sản phẩm quan tâm'], [15, 'vốn dự kiến'], [5, 'số điện thoại']].forEach(function (c) { if (String(rows[i][c[0]]).trim()) known.push(c[1]); });
        return { found: true, name: String(rows[i][4]).replace(/\s*\(\?\)$/, ''), known: known };
      }
    }
  }
  return { found: false };
}

function doGet(e) {
  // Tra khách cũ theo SĐT: chỉ trả tên + các mục đã biết (không trả chi tiết hồ sơ)
  if (e && e.parameter && e.parameter.phone) return out_(lookup_(e.parameter.phone, e.parameter.sid));
  sheet_();
  return ContentService.createTextOutput(JSON.stringify({ ok: true, sheet: SHEET_NAME })).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var d = JSON.parse(e.postData.contents || '{}');
    if (d.action === 'lookup') return out_(lookup_(d.phone, d.sid));
    if (!d.sessionId || !d.fields) return out_({ ok: false, error: 'bad request' });
    if (d.brand === 'anphu') return out_(saveRow_(anphuSheet_(), AP_HEADERS, AP_FIELD_COL, d));
    var sh = sheet_();
    var now = new Date();
    var ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
    var idx = ids.indexOf(String(d.sessionId));
    var row;
    if (idx < 0) {
      row = new Array(HEADERS.length).fill('');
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

// ======================= AN PHÚ SOLAR (khách hàng riêng, KHÔNG dùng chung sheet Nghề Trader) =======================
// Bảng "An Phú Solar – Khách hàng" do script tự tạo lần đầu (chạy hàm setupAnPhu trong trình soạn thảo để xem link).
var AP_HEADERS = ['Mã phiên', 'Bắt đầu', 'Cập nhật', 'Kênh', 'Tên', 'SĐT / Zalo', 'Khu vực / địa chỉ', 'Loại công trình',
  'Tiền điện / tháng', 'Thói quen dùng điện', 'Hay mất điện?', 'Mái nhà', 'Giải pháp quan tâm', 'Nhu cầu / câu hỏi',
  'Tóm tắt', 'Đồng ý liên hệ', 'Hẹn khảo sát', 'Tiềm năng', 'Trạng thái gọi', 'Ghi chú sale'];
var AP_FIELD_COL = { name: 5, contact: 6, location: 7, building: 8, bill: 9, usage: 10, outage: 11, roof: 12, interest: 13, need: 14, summary: 15, consent: 16, appointment: 17, potential: 18 };

function anphuSheet_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('ANPHU_SHEET_ID');
  var ss = id ? SpreadsheetApp.openById(id) : null;
  if (!ss) { ss = SpreadsheetApp.create('An Phú Solar – Khách hàng'); props.setProperty('ANPHU_SHEET_ID', ss.getId()); }
  var sh = ss.getSheets()[0];
  if (sh.getName() !== 'Khách hàng') sh.setName('Khách hàng');
  if (sh.getLastRow() === 0) {
    sh.appendRow(AP_HEADERS);
    sh.getRange('F:F').setNumberFormat('@');
    sh.getRange(1, 1, 1, AP_HEADERS.length).setFontWeight('bold').setBackground('#0b2a5b').setFontColor('#fbbf24');
    sh.setFrozenRows(1);
    sh.setColumnWidths(1, AP_HEADERS.length, 150);
    sh.setColumnWidth(14, 280); sh.setColumnWidth(15, 320);
  }
  return sh;
}

/** Chạy 1 lần trong trình soạn thảo: tạo bảng An Phú (nếu chưa có) và in link ra nhật ký. */
function setupAnPhu() { var sh = anphuSheet_(); Logger.log('AN PHU SHEET: ' + sh.getParent().getUrl()); }

function saveRow_(sh, headers, fieldCol, d) {
  var now = new Date();
  var ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
  var idx = ids.indexOf(String(d.sessionId));
  if (idx < 0) {
    var row = new Array(headers.length).fill('');
    row[0] = String(d.sessionId); row[1] = now; row[2] = now; row[3] = d.channel || '';
    sh.appendRow(row);
    idx = sh.getLastRow() - 2;
  }
  var r = idx + 2;
  var cur = sh.getRange(r, 1, 1, headers.length).getValues()[0];
  cur[2] = now;
  if (d.channel && String(cur[3]).indexOf(d.channel) < 0) cur[3] = cur[3] ? cur[3] + ', ' + d.channel : d.channel;
  Object.keys(fieldCol).forEach(function (k) {
    var v = d.fields[k];
    if (v === undefined || v === null) return;
    v = String(v).replace(/[\r\n]+/g, ' ').trim().slice(0, 500);
    if (!v || /^(không rõ|chưa rõ|n\/a|null|none|-)$/i.test(v)) return;
    if (/^[=+\-@]/.test(v)) v = "'" + v;   // chặn công thức độc hại
    cur[fieldCol[k] - 1] = v;
  });
  sh.getRange(r, 1, 1, headers.length).setValues([cur]);
  return { ok: true, row: r };
}
