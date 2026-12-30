/**
 * Google Apps Script cho Bảng xếp hạng Global — VLURHMquiz
 * Dán toàn bộ code này vào Extensions -> Apps Script trong Google Sheet:
 * https://docs.google.com/spreadsheets/d/1biG6ln3UTw07N9YiOnhkEWy6sfYDVKqZvraxoSIU4NE/edit
 * Sau đó chọn Deploy -> New deployment -> Web app:
 *   - Execute as: Me
 *   - Who has access: Anyone
 * Copy URL kết thúc bằng /exec và dán vào GLOBAL_LEADERBOARD_URL trong app.js
 */

var HEADERS = [
  'id',
  'quizId',
  'quizTitle',
  'mode',
  'studentName',
  'studentCode',
  'correctCount',
  'totalQuestions',
  'score10',
  'durationSec',
  'completedAt'
];

function getTargetSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheets()[0];
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
  }
  return sheet;
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    var sheet = getTargetSheet_();
    var lastRow = sheet.getLastRow();
    if (lastRow <= 1) {
      return jsonOut_({ ok: true, records: [] });
    }

    var quizFilter = (e && e.parameter && e.parameter.quizId) ? String(e.parameter.quizId) : '';
    var values = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
    var records = [];

    for (var i = 0; i < values.length; i++) {
      var row = values[i];
      if (!row[1] || !row[4]) continue;
      if (quizFilter && String(row[1]) !== quizFilter) continue;
      records.push({
        id: String(row[0] || ''),
        quizId: String(row[1] || ''),
        quizTitle: String(row[2] || ''),
        mode: String(row[3] || 'exam'),
        studentName: String(row[4] || ''),
        studentCode: String(row[5] || ''),
        correctCount: Number(row[6]) || 0,
        totalQuestions: Number(row[7]) || 0,
        score10: Number(row[8]) || 0,
        durationSec: Number(row[9]) || 0,
        completedAt: row[10] instanceof Date ? row[10].toISOString() : String(row[10] || '')
      });
    }

    return jsonOut_({ ok: true, records: records });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var data = JSON.parse(raw);

    var quizId = String(data.quizId || '').trim();
    var studentName = String(data.studentName || '').trim().slice(0, 80);
    if (!quizId || !studentName) {
      return jsonOut_({ ok: false, error: 'Missing quizId or studentName' });
    }

    var sheet = getTargetSheet_();
    var id = String(data.id || ('rec_' + Date.now()));

    // Tránh ghi trùng id
    var lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === id) {
          return jsonOut_({ ok: true, duplicate: true });
        }
      }
    }

    var score10 = Math.max(0, Math.min(10, Number(data.score10) || 0));
    var totalQuestions = Math.max(1, Number(data.totalQuestions) || 1);
    var correctCount = Math.max(0, Math.min(totalQuestions, Number(data.correctCount) || 0));
    var durationSec = Math.max(1, Number(data.durationSec) || 1);

    sheet.appendRow([
      id,
      quizId,
      String(data.quizTitle || '').slice(0, 140),
      data.mode === 'practice' ? 'practice' : 'exam',
      studentName,
      String(data.studentCode || '').trim().slice(0, 40),
      correctCount,
      totalQuestions,
      score10,
      durationSec,
      String(data.completedAt || new Date().toISOString())
    ]);

    return jsonOut_({ ok: true, id: id });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}
