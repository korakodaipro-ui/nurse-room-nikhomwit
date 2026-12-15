/**
 * ระบบบันทึกเข้า-ออกห้องพยาบาล (โรงเรียนนิคมวิทยา) — ตัวเชื่อม Google Sheets
 *
 * วิธีติดตั้ง (ทำครั้งเดียว):
 * 1. เปิด Google Sheet ที่จะใช้บันทึก → เมนู ส่วนขยาย (Extensions) → Apps Script
 * 2. ลบโค้ดเดิมทั้งหมด แล้ววางโค้ดไฟล์นี้ → กดบันทึก
 * 3. กด ทำให้ใช้งานได้ (Deploy) → การทำให้ใช้งานได้รายการใหม่ (New deployment)
 *    - ประเภท: เว็บแอป (Web app)
 *    - เรียกใช้ในฐานะ (Execute as): ฉัน (Me)
 *    - ผู้ที่มีสิทธิ์เข้าถึง (Who has access): ทุกคน (Anyone)
 * 4. กดอนุญาตสิทธิ์ แล้วคัดลอก URL ที่ลงท้ายด้วย /exec ไปวางในหน้า "ตั้งค่า" ของเว็บห้องพยาบาล
 *
 * ถ้าแก้โค้ดภายหลัง ให้ Deploy → Manage deployments → แก้ไข (ดินสอ) → Version: New version
 */

var SHEET_NAME = 'บันทึกห้องพยาบาล';
var HEADERS = [
  'รหัสรายการ', 'วันที่', 'เวลาเข้า', 'เวลาออก', 'ระยะเวลา (นาที)',
  'เลขประจำตัว', 'ชื่อ-สกุล', 'ชั้น', 'ประเภท', 'อาการ/สาเหตุ',
  'ยาที่ได้รับ', 'อุณหภูมิ (°C)', 'ความดัน (mmHg)', 'การส่งต่อ/แจ้ง',
  'หมายเหตุ', 'วิธีระบุตัวตน', 'ความมั่นใจ (%)', 'ผู้บันทึก'
];
var TZ = 'Asia/Bangkok';

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME, 0);
  }
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEADERS);
    sh.getRange(1, 1, 1, HEADERS.length)
      .setFontWeight('bold').setBackground('#0f766e').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.getRange('B:B').setNumberFormat('@');
    sh.getRange('C:D').setNumberFormat('@');
    sh.getRange('F:F').setNumberFormat('@');
  }
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'ping';
  if (action === 'open') return json_({ ok: true, open: listOpen_() });
  if (action === 'today') return json_({ ok: true, rows: listToday_() });
  return json_({ ok: true, sheet: SpreadsheetApp.getActiveSpreadsheet().getName() });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var data = JSON.parse(e.postData.contents);
    var results = [];
    var items = data.batch || [data];
    items.forEach(function (it) {
      if (it.action === 'checkout') results.push(checkout_(it));
      else results.push(add_(it));
    });
    return json_({ ok: true, results: results });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function findRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  return -1;
}

function add_(r) {
  var sh = getSheet_();
  if (findRow_(sh, r.id) > 0) return { id: r.id, status: 'duplicate' };
  sh.appendRow([
    r.id, r.date, r.timeIn, r.timeOut || '', r.duration || '',
    r.code, r.name, r.room, r.type, r.symptom || '',
    r.medicine || '', r.temp || '', r.bp || '', r.referral || '',
    r.note || '', r.method || '', r.confidence || '', r.staff || ''
  ]);
  return { id: r.id, status: 'added' };
}

function checkout_(r) {
  var sh = getSheet_();
  var row = findRow_(sh, r.id);
  if (row < 0) return { id: r.id, status: 'not_found' };
  sh.getRange(row, 4, 1, 2).setValues([[r.timeOut, r.duration]]);
  if (r.note) {
    var cell = sh.getRange(row, 15);
    var old = cell.getValue();
    cell.setValue(old ? old + ' | ' + r.note : r.note);
  }
  return { id: r.id, status: 'checked_out' };
}

function listOpen_() {
  var sh = getSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var vals = sh.getRange(2, 1, last - 1, HEADERS.length).getDisplayValues();
  return vals.filter(function (v) {
    return v[1] === today && String(v[8]).indexOf('นอนพัก') >= 0 && !v[3];
  }).map(function (v) {
    return { id: v[0], date: v[1], timeIn: v[2], code: v[5], name: v[6], room: v[7], type: v[8], symptom: v[9] };
  });
}

function listToday_() {
  var sh = getSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var vals = sh.getRange(2, 1, last - 1, HEADERS.length).getDisplayValues();
  return vals.filter(function (v) { return v[1] === today; }).map(function (v) {
    var o = {};
    HEADERS.forEach(function (h, i) { o[h] = v[i]; });
    return o;
  });
}
