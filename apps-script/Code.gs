/**
 * ระบบบันทึกเข้า-ออกห้องพยาบาล (โรงเรียนนิคมวิทยา) — ตัวเชื่อม Google Sheets v3
 * รองรับซิงก์เรียลไทม์สองทางระหว่างมือถือและคอมพิวเตอร์ทุกเครื่อง:
 * - บันทึกเข้า/ออก, แก้ไขอาการ/ยา/เตียง, ลบรายการ, ดึงประวัติย้อนหลัง
 * - ซิงก์รายชื่อนักเรียนเพิ่มเติม + ใบหน้า 3 ช่อง (หน้าตรง/กว้าง/ช่วงตา-คิ้ว) + การจำหน้าใหม่
 * - ซิงก์การตั้งค่าห้องพยาบาล (จำนวนเตียง รายการอาการ/ยา บัญชีเจ้าหน้าที่ รหัสนักเรียน)
 *
 * วิธีติดตั้ง (ทำครั้งเดียว):
 * 1. เปิด Google Sheet ที่ต้องการใช้บันทึก -> เมนู ส่วนขยาย (Extensions) -> Apps Script
 * 2. ลบโค้ดเดิมทั้งหมด แล้ววางโค้ดนี้ลงไป -> กดบันทึก
 * 3. กด ทำให้ใช้งานได้ (Deploy) -> การทำให้ใช้งานได้รายการใหม่ (New deployment)
 *    - ประเภท: เว็บแอป (Web app)
 *    - เรียกใช้ในฐานะ (Execute as): ฉัน (Me)
 *    - ผู้ที่มีสิทธิ์เข้าถึง (Who has access): ทุกคน (Anyone)
 * 4. อนุญาตสิทธิ์ แล้วคัดลอก URL ที่ลงท้ายด้วย /exec ไปวางในแท็บ แอดมิน -> ระบบและ Google Sheets
 */

var LOG_SHEET = 'บันทึกห้องพยาบาล';
var STUDENT_SHEET = 'นักเรียนเพิ่มเติม';
var SETTINGS_SHEET = 'ตั้งค่าระบบ';
var TZ = 'Asia/Bangkok';

var LOG_HEADERS = [
  'รหัสรายการ', 'วันที่', 'เวลาเข้า', 'เวลาออก', 'ระยะเวลา (นาที)',
  'เลขประจำตัว', 'ชื่อ-สกุล', 'ชั้น', 'ประเภท', 'อาการ/สาเหตุ',
  'ยาที่ได้รับ', 'อุณหภูมิ (°C)', 'ความดัน (mmHg)', 'การส่งต่อ/แจ้ง',
  'หมายเหตุ', 'วิธีระบุตัวตน', 'ความมั่นใจ (%)', 'ผู้บันทึก',
  'เตียง', 'สถานะตอนออก', 'ครูที่ปรึกษา', 'เวชภัณฑ์ที่ได้รับ', 'ลำดับของวัน'
];

var STUDENT_HEADERS = [
  'เลขประจำตัว', 'ชื่อ-สกุล', 'ชั้น', 'เลขที่', 'ครูที่ปรึกษา',
  'ประวัติแพ้ยา', 'โรคประจำตัว', 'เบอร์ติดต่อฉุกเฉิน',
  'รูปย่อ', 'ข้อมูลใบหน้า', 'ข้อมูลสัดส่วนใบหน้า', 'อัปเดตล่าสุด'
];

function getLogSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(LOG_SHEET);
  if (!sh) sh = ss.insertSheet(LOG_SHEET, 0);
  if (sh.getLastRow() === 0) {
    sh.appendRow(LOG_HEADERS);
    styleHeader_(sh, LOG_HEADERS.length, '#0b5c55');
    sh.getRange('B:D').setNumberFormat('@');
    sh.getRange('F:F').setNumberFormat('@');
  } else if (sh.getLastColumn() < LOG_HEADERS.length) {
    sh.getRange(1, 1, 1, LOG_HEADERS.length).setValues([LOG_HEADERS]);
    styleHeader_(sh, LOG_HEADERS.length, '#0b5c55');
  }
  return sh;
}

function getStudentSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(STUDENT_SHEET);
  if (!sh) sh = ss.insertSheet(STUDENT_SHEET);
  if (sh.getLastRow() === 0) {
    sh.appendRow(STUDENT_HEADERS);
    styleHeader_(sh, STUDENT_HEADERS.length, '#1e3a5f');
    sh.getRange('A:A').setNumberFormat('@');
    sh.getRange('H:H').setNumberFormat('@');
  }
  return sh;
}

function getSettingsSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SETTINGS_SHEET);
  if (!sh) sh = ss.insertSheet(SETTINGS_SHEET);
  if (sh.getLastRow() === 0) {
    sh.appendRow(['คีย์', 'ข้อมูล', 'อัปเดตล่าสุด']);
    styleHeader_(sh, 3, '#334155');
  }
  return sh;
}

function styleHeader_(sh, cols, bg) {
  sh.getRange(1, 1, 1, cols)
    .setFontWeight('bold')
    .setBackground(bg)
    .setFontColor('#ffffff');
  sh.setFrozenRows(1);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  var action = p.action || 'ping';
  if (action === 'sync') {
    var days = Number(p.days || 14);
    return json_({
      ok: true,
      version: 4,
      ts: Date.now(),
      open: listOpen_(),
      rows: listHistory_(days, ''),
      students: listStudents_(),
      settings: getSettings_()
    });
  }
  if (action === 'open') return json_({ ok: true, version: 4, open: listOpen_() });
  if (action === 'today') return json_({ ok: true, version: 4, rows: listHistory_(1, '') });
  if (action === 'history') return json_({ ok: true, version: 4, rows: listHistory_(Number(p.days || 14), p.date || '') });
  if (action === 'students') return json_({ ok: true, version: 5, students: listStudents_() });
  if (action === 'settings') return json_({ ok: true, version: 5, settings: getSettings_() });
  if (action === 'driveList') return json_(driveList_(p.folderId || ''));
  if (action === 'driveFile') return json_(driveFile_(p.fileId || ''));
  return json_({ ok: true, version: 5, sheet: SpreadsheetApp.getActiveSpreadsheet().getName() });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var data = JSON.parse(e.postData.contents);
    var results = [];
    var items = data.batch || [data];
    items.forEach(function (it) {
      if (it.action === 'checkout') results.push(checkout_(it));
      else if (it.action === 'update') results.push(updateLog_(it));
      else if (it.action === 'delete') results.push(deleteLog_(it));
      else if (it.action === 'upsertStudent') results.push(upsertStudent_(it));
      else if (it.action === 'deleteStudent') results.push(deleteStudent_(it));
      else if (it.action === 'saveSettings') results.push(saveSettings_(it));
      else results.push(addLog_(it));
    });
    return json_({ ok: true, version: 4, results: results });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function findRowByCol1_(sh, key) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var vals = sh.getRange(2, 1, last - 1, 1).getDisplayValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][0]) === String(key)) return i + 2;
  }
  return -1;
}

function rowFromLog_(r) {
  return [
    r.id, r.date, r.timeIn, r.timeOut || '', r.duration === '' || r.duration == null ? '' : r.duration,
    r.code, r.name, r.room, r.type, r.symptom || '',
    r.medicine || '', r.temp || '', r.bp || '', r.referral || '',
    r.note || '', r.method || '', r.confidence || '', r.staff || '',
    r.bed || '', r.exitStatus || '', r.advisor || '',
    r.supplies || '', r.seq || ''
  ];
}

function addLog_(r) {
  var sh = getLogSheet_();
  if (findRowByCol1_(sh, r.id) > 0) return { id: r.id, status: 'duplicate' };
  sh.appendRow(rowFromLog_(r));
  return { id: r.id, status: 'added' };
}

function checkout_(r) {
  var sh = getLogSheet_();
  var row = findRowByCol1_(sh, r.id);
  if (row < 0) return { id: r.id, status: 'not_found' };
  sh.getRange(row, 4, 1, 2).setValues([[r.timeOut || '', r.duration === '' || r.duration == null ? '' : r.duration]]);
  if (r.exitStatus) sh.getRange(row, 20).setValue(r.exitStatus);
  if (r.note) {
    var cell = sh.getRange(row, 15);
    var old = cell.getValue();
    cell.setValue(old ? old + ' | ' + r.note : r.note);
  }
  return { id: r.id, status: 'checked_out' };
}

function updateLog_(r) {
  var sh = getLogSheet_();
  var row = findRowByCol1_(sh, r.id);
  if (row < 0) return addLog_(r);
  sh.getRange(row, 1, 1, LOG_HEADERS.length).setValues([rowFromLog_(r)]);
  return { id: r.id, status: 'updated' };
}

function deleteLog_(r) {
  var sh = getLogSheet_();
  var row = findRowByCol1_(sh, r.id);
  if (row < 0) return { id: r.id, status: 'not_found' };
  sh.deleteRow(row);
  return { id: r.id, status: 'deleted' };
}

function listOpen_() {
  var sh = getLogSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var vals = sh.getRange(2, 1, last - 1, LOG_HEADERS.length).getDisplayValues();
  return vals.filter(function (v) {
    return v[1] === today && !v[3];
  }).map(function (v) {
    return {
      id: v[0], date: v[1], timeIn: v[2], code: v[5], name: v[6],
      room: v[7], type: v[8], symptom: v[9], medicine: v[10] || '',
      bed: v[18] || '', advisor: v[20] || '', supplies: v[21] || '', seq: v[22] || ''
    };
  });
}

function listHistory_(days, exactDate) {
  var sh = getLogSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var cutoff = '';
  if (!exactDate) {
    var d = new Date();
    d.setDate(d.getDate() - Math.max(0, (days || 14) - 1));
    cutoff = Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
  }
  var vals = sh.getRange(2, 1, last - 1, LOG_HEADERS.length).getDisplayValues();
  return vals.filter(function (v) {
    if (!v[0]) return false;
    if (exactDate) return v[1] === exactDate;
    return v[1] >= cutoff;
  }).map(function (v) {
    return {
      id: v[0], date: v[1], timeIn: v[2], timeOut: v[3], duration: v[4] === '' ? '' : Number(v[4]),
      code: v[5], name: v[6], room: v[7], type: v[8], symptom: v[9],
      medicine: v[10], temp: v[11], bp: v[12], referral: v[13], note: v[14],
      method: v[15], confidence: v[16], staff: v[17],
      bed: v[18] || '', exitStatus: v[19] || '', advisor: v[20] || '',
      supplies: v[21] || '', seq: v[22] || ''
    };
  });
}

function upsertStudent_(s) {
  var sh = getStudentSheet_();
  var faceBundle = { d: s.d || [], w: s.w || [], u: s.u || [] };
  var rowVals = [
    s.code, s.name, s.room || '', s.no || '', s.advisor || '',
    s.allergy || '', s.chronic || '', s.phone || '',
    s.photo || '', JSON.stringify(faceBundle), JSON.stringify(s.g || null),
    Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm')
  ];
  var row = findRowByCol1_(sh, s.code);
  if (row > 0) sh.getRange(row, 1, 1, STUDENT_HEADERS.length).setValues([rowVals]);
  else sh.appendRow(rowVals);
  return { id: s.code, status: row > 0 ? 'student_updated' : 'student_added' };
}

function deleteStudent_(s) {
  var sh = getStudentSheet_();
  var row = findRowByCol1_(sh, s.code);
  if (row < 0) return { id: s.code, status: 'not_found' };
  sh.deleteRow(row);
  return { id: s.code, status: 'student_deleted' };
}

function listStudents_() {
  var sh = getStudentSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, STUDENT_HEADERS.length).getDisplayValues();
  return vals.filter(function (v) { return !!v[0]; }).map(function (v) {
    var d = [], w = [], u = [], g = null;
    try {
      var parsed = JSON.parse(v[9] || '[]');
      if (Array.isArray(parsed)) {
        d = parsed;
      } else if (parsed && typeof parsed === 'object') {
        d = Array.isArray(parsed.d) ? parsed.d : [];
        w = Array.isArray(parsed.w) ? parsed.w : [];
        u = Array.isArray(parsed.u) ? parsed.u : [];
      }
    } catch (e) {}
    try { g = JSON.parse(v[10] || 'null'); } catch (e) {}
    return {
      code: v[0], name: v[1], room: v[2], no: v[3], advisor: v[4],
      allergy: v[5], chronic: v[6], phone: v[7], photo: v[8],
      d: d, w: w, u: u, g: g, updatedAt: v[11] || '', custom: true
    };
  });
}

function saveSettings_(payload) {
  var sh = getSettingsSheet_();
  var key = 'clinic_v1';
  var obj = {
    beds: payload.beds,
    symptoms: payload.symptoms,
    meds: payload.meds,
    supplies: payload.supplies,
    studentUser: payload.studentUser,
    studentPass: payload.studentPass,
    accounts: payload.accounts,
    updatedAt: payload.updatedAt || Date.now()
  };
  var nowStr = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
  var row = findRowByCol1_(sh, key);
  if (row > 0) sh.getRange(row, 1, 1, 3).setValues([[key, JSON.stringify(obj), nowStr]]);
  else sh.appendRow([key, JSON.stringify(obj), nowStr]);
  return { id: key, status: 'settings_saved' };
}

function getSettings_() {
  var sh = getSettingsSheet_();
  var row = findRowByCol1_(sh, 'clinic_v1');
  if (row < 0) return null;
  try {
    return JSON.parse(sh.getRange(row, 2).getDisplayValue() || 'null');
  } catch (e) {
    return null;
  }
}

/* ---- Google Drive Folder Image Listing & Base64 Fetch (v5) ---- */
function driveList_(folderId) {
  if (!folderId) return { ok: false, error: 'กรุณาระบุ Folder ID ของ Google Drive' };
  try {
    var root = DriveApp.getFolderById(folderId);
    var files = [];
    function walk_(folder, relPath, depth) {
      if (depth > 3 || files.length >= 1500) return;
      var it = folder.getFiles();
      while (it.hasNext() && files.length < 1500) {
        var f = it.next();
        var mime = String(f.getMimeType() || '');
        var name = String(f.getName() || '');
        if (/^image\//i.test(mime) || /\.(jpg|jpeg|png|webp|bmp)$/i.test(name)) {
          files.push({
            id: f.getId(),
            name: name,
            folder: relPath || folder.getName(),
            path: relPath ? (relPath + '/' + name) : (folder.getName() + '/' + name),
            mime: mime || 'image/jpeg'
          });
        }
      }
      var subs = folder.getFolders();
      while (subs.hasNext() && files.length < 1500) {
        var sf = subs.next();
        var nextPath = relPath ? (relPath + '/' + sf.getName()) : sf.getName();
        walk_(sf, nextPath, depth + 1);
      }
    }
    walk_(root, '', 0);
    return {
      ok: true,
      version: 5,
      folderName: root.getName(),
      count: files.length,
      files: files
    };
  } catch (err) {
    return {
      ok: false,
      error: 'ไม่สามารถเข้าถึงโฟลเดอร์ Google Drive ได้ กรุณาตรวจสอบว่าแชร์โฟลเดอร์เป็น "ทุกคนที่มีลิงก์ดูได้" และอนุญาตสิทธิ์ Drive ใน Apps Script แล้ว (' + String(err) + ')'
    };
  }
}

function driveFile_(fileId) {
  if (!fileId) return { ok: false, error: 'missing fileId' };
  try {
    var f = DriveApp.getFileById(fileId);
    var blob = f.getBlob();
    var mime = blob.getContentType() || 'image/jpeg';
    var b64 = Utilities.base64Encode(blob.getBytes());
    return {
      ok: true,
      id: fileId,
      name: f.getName(),
      mime: mime,
      dataUrl: 'data:' + mime + ';base64,' + b64
    };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

