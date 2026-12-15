import * as faceapi from './lib/face-api.esm.js';

/* ---------- helpers ---------- */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const TZ = 'Asia/Bangkok';
const LS = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};
const dateStr = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const timeStr = (d = new Date()) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const thaiDate = (d = new Date()) => new Intl.DateTimeFormat('th-TH', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(d);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mins = (fromMs, toMs = Date.now()) => Math.max(0, Math.round((toMs - fromMs) / 60000));
const fmtDur = (m) => (m >= 60 ? `${Math.floor(m / 60)} ชม. ${m % 60} นาที` : `${m} นาที`);
let toastTimer;
function toast(msg, kind = '') {
  const t = $('#toast');
  t.textContent = msg; t.className = `toast show ${kind}`;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = 'toast'), 3200);
}
function beep(ok = true) {
  try {
    const a = new (window.AudioContext || window.webkitAudioContext)();
    const o = a.createOscillator(); const g = a.createGain();
    o.frequency.value = ok ? 880 : 300; g.gain.value = 0.08;
    o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + 0.12);
  } catch { /* ignore */ }
}

/* ---------- state ---------- */
const cfg = Object.assign({ url: '', staff: '', thr: 0.45 }, LS.get('nr_cfg', {}));
let students = [];
let byCode = new Map();
let refs = []; // {i, d:Float32Array}
let locked = null; // currently selected student
let lockedInfo = null;
let scanning = true;
let facing = 'user';
let stream = null;
const cooldown = new Map(); // code -> until ms
let candidate = { code: null, n: 0 };

/* ---------- unlock / decrypt ---------- */
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function decryptDb(pin) {
  const res = await fetch('data/students.enc.json', { cache: 'no-cache' });
  const box = await res.json();
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64(box.salt), iterations: box.iter, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt'],
  );
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(box.iv) }, key, b64(box.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

async function unlock(pin, remember) {
  const msg = $('#lockMsg');
  msg.className = 'msg ok'; msg.textContent = 'กำลังเปิดฐานข้อมูล…';
  try {
    const db = await decryptDb(pin);
    students = db.students;
    byCode = new Map(students.map((s) => [s.code, s]));
    refs = [];
    students.forEach((s, i) => s.d.forEach((d) => refs.push({ i, d: Float32Array.from(d) })));
    if (remember) localStorage.setItem('nr_pin', pin); else localStorage.removeItem('nr_pin');
    $('#lock').classList.add('hidden');
    $('#app').classList.remove('hidden');
    startApp();
  } catch (e) {
    console.error(e);
    localStorage.removeItem('nr_pin');
    msg.className = 'msg'; msg.textContent = 'รหัสผ่านไม่ถูกต้อง';
  }
}
$('#lockForm').addEventListener('submit', (e) => { e.preventDefault(); unlock($('#pin').value.trim(), $('#rememberPin').checked); });
const savedPin = localStorage.getItem('nr_pin');
if (savedPin) unlock(savedPin, true);

/* ---------- main ---------- */
let started = false;
async function startApp() {
  if (started) return; started = true;
  setInterval(tick, 1000); tick();
  renderRest(); renderToday(); updateQueueInfo();
  syncOpenFromSheet();
  flushQueue();
  setInterval(flushQueue, 30000);
  window.addEventListener('online', flushQueue);
  if (!cfg.url) setTimeout(() => { toast('ยังไม่ได้ตั้งค่า Google Sheets — กด ⚙ ตั้งค่า', 'bad'); }, 800);
  $('#camStatus').textContent = 'กำลังโหลดโมเดลจำหน้า…';
  try {
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri('models'),
      faceapi.nets.faceLandmark68Net.loadFromUri('models'),
      faceapi.nets.faceRecognitionNet.loadFromUri('models'),
    ]);
  } catch (e) {
    console.error(e);
    $('#camStatus').textContent = 'โหลดโมเดลจำหน้าไม่สำเร็จ — รีเฟรชหน้า หรือใช้ช่องค้นหาแทน';
    return;
  }
  try {
    await startCamera();
    loop();
  } catch (e) {
    console.error(e);
    $('#camStatus').textContent = e && e.name === 'NotAllowedError'
      ? 'ไม่ได้รับอนุญาตให้ใช้กล้อง — กดไอคอนกล้องที่แถบที่อยู่เพื่ออนุญาต'
      : 'ไม่พบกล้อง — ต่อกล้องแล้วรีเฟรช หรือใช้ช่องค้นหาแทน';
  }
}

function tick() {
  const now = new Date();
  $('#clock').textContent = `${thaiDate(now)} ${timeStr(now)}`;
  // update resting durations
  $$('.rest-item .dur').forEach((el) => {
    const m = mins(+el.dataset.start); el.textContent = fmtDur(m); el.classList.toggle('long', m >= 60);
  });
  if (lockedInfo?.open) $('#restDur').textContent = fmtDur(mins(lockedInfo.open.startMs));
}

/* ---------- camera + recognition ---------- */
async function startCamera() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 960 }, height: { ideal: 720 } }, audio: false });
  const v = $('#video');
  v.srcObject = stream;
  await v.play();
  $('.cam-wrap').classList.toggle('mirror', facing === 'user');
  $('#camStatus').textContent = 'พร้อมสแกน — มองกล้องได้เลย';
}
$('#btnFlip').onclick = async () => { facing = facing === 'user' ? 'environment' : 'user'; try { await startCamera(); } catch (e) { toast('สลับกล้องไม่ได้', 'bad'); } };
$('#btnPause').onclick = () => {
  scanning = !scanning;
  $('#btnPause').textContent = scanning ? '⏸ หยุดสแกน' : '▶ เริ่มสแกน';
  $('#camStatus').textContent = scanning ? 'พร้อมสแกน' : 'หยุดสแกนชั่วคราว';
  if (!scanning) clearOverlay();
};

function bestMatch(desc) {
  const best = new Map(); // student idx -> min dist
  for (const r of refs) {
    const d = faceapi.euclideanDistance(desc, r.d);
    const cur = best.get(r.i);
    if (cur === undefined || d < cur) best.set(r.i, d);
  }
  const top = [...best].sort((a, b) => a[1] - b[1]).slice(0, 4);
  const [b1, b2] = top;
  return { s: students[b1[0]], d: b1[1], gap: (b2 ? b2[1] : 9) - b1[1], alts: top.slice(1).filter((x) => x[1] < cfg.thr + 0.08).map((x) => students[x[0]]) };
}

function clearOverlay() { const c = $('#overlay'); c.getContext('2d').clearRect(0, 0, c.width, c.height); }
function drawBox(box, label, color) {
  const v = $('#video'); const c = $('#overlay');
  if (c.width !== v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight; }
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  if (!box) return;
  ctx.lineWidth = 4; ctx.strokeStyle = color;
  ctx.strokeRect(box.x, box.y, box.width, box.height);
  if (!label) return;
  ctx.save();
  const mirror = facing === 'user';
  ctx.font = 'bold 26px Sarabun, sans-serif';
  const w = ctx.measureText(label).width + 20;
  let x = box.x; const y = Math.max(0, box.y - 40);
  if (mirror) { ctx.translate(c.width, 0); ctx.scale(-1, 1); x = c.width - box.x - box.width; }
  ctx.fillStyle = color; ctx.fillRect(x, y, w, 36);
  ctx.fillStyle = '#fff'; ctx.fillText(label, x + 10, y + 27);
  ctx.restore();
}

const detOpts = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
async function loop() {
  const v = $('#video');
  try {
    if (scanning && v.readyState >= 2 && !document.hidden) {
      const det = await faceapi.detectSingleFace(v, detOpts).withFaceLandmarks().withFaceDescriptor();
      if (!det) {
        drawBox(null); candidate = { code: null, n: 0 };
        if (!locked) $('#camStatus').textContent = 'พร้อมสแกน — มองกล้องได้เลย';
      } else {
        const box = det.detection.box;
        const m = bestMatch(det.descriptor);
        const ok = m.s && m.d < cfg.thr && m.gap > 0.04;
        if (ok) {
          const conf = Math.round(Math.max(0, Math.min(1, 1 - m.d / 1.0)) * 100);
          drawBox(box, `${m.s.name.replace(/^(นาย|นางสาว|นาง|เด็กชาย|เด็กหญิง)/, '')} ${conf}%`, '#16a34a');
          if (candidate.code === m.s.code) candidate.n++; else candidate = { code: m.s.code, n: 1 };
          const cool = cooldown.get(m.s.code) || 0;
          if (candidate.n >= 3 && !locked && Date.now() > cool) {
            selectStudent(m.s, { method: 'สแกนหน้า', confidence: conf, dist: m.d, alts: m.alts });
            beep(true);
          }
        } else {
          drawBox(box, 'ไม่รู้จัก', '#f59e0b'); candidate = { code: null, n: 0 };
          if (!locked) $('#camStatus').textContent = 'ยังจำไม่ได้ — ขยับหน้าเข้าใกล้/ตรงกล้อง หรือค้นหาชื่อ';
        }
      }
    }
  } catch (e) { console.warn(e); }
  setTimeout(loop, 250);
}

/* ---------- open (resting) records ---------- */
const getOpen = () => LS.get('nr_open', {});
const setOpen = (o) => LS.set('nr_open', o);
const openFor = (code) => Object.values(getOpen()).find((r) => r.code === code);

/* ---------- selecting a student ---------- */
function selectStudent(s, info) {
  locked = s;
  const open = openFor(s.code);
  lockedInfo = { ...info, open };
  $('#idle').classList.add('hidden');
  $('#studentBox').classList.remove('hidden');
  $('#stPhoto').src = s.photo;
  $('#stName').textContent = s.name;
  $('#stMeta').textContent = `เลขประจำตัว ${s.code} · ม.6/${s.room} เลขที่ ${s.no}`;
  const mt = $('#stMatch');
  if (info.method === 'สแกนหน้า') {
    mt.textContent = `✔ จำหน้าได้ ความมั่นใจ ${info.confidence}% — โปรดตรวจสอบรูปว่าตรงตัว`;
    mt.className = `match ${info.confidence >= 55 ? 'hi' : 'mid'}`;
  } else { mt.textContent = 'เลือกจากการค้นหา'; mt.className = 'match manual'; }
  const alts = info.alts || [];
  $('#altBox').classList.toggle('hidden', !alts.length);
  $('#altList').innerHTML = alts.map((a) => `<button type="button" class="alt" data-code="${a.code}"><img src="${a.photo}" alt=""><span>${esc(a.name)}<br><small class="muted">ม.6/${a.room}</small></span></button>`).join('');
  $('#altList').querySelectorAll('[data-code]').forEach((b) => (b.onclick = () => selectStudent(byCode.get(b.dataset.code), { method: 'สแกนหน้า (แก้ไขโดยครู)', confidence: '' })));
  $('#restingNotice').classList.toggle('hidden', !open);
  if (open) { $('#restSince').textContent = open.timeIn; $('#restDur').textContent = fmtDur(mins(open.startMs)); }
  $('#camStatus').textContent = `พบ: ${s.name}`;
  resetForm();
  if (window.innerWidth < 900) $('#studentBox').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function clearStudent(coolMs = 0) {
  if (locked && coolMs) cooldown.set(locked.code, Date.now() + coolMs);
  locked = null; lockedInfo = null; candidate = { code: null, n: 0 };
  $('#studentBox').classList.add('hidden');
  $('#idle').classList.remove('hidden');
}
$('#btnClear').onclick = () => clearStudent(4000);

function resetForm() {
  $('#recForm').reset();
  $$('.chips button').forEach((b) => b.classList.remove('on'));
  updateFormSections();
}
function updateFormSections() {
  const types = $$('input[name=type]:checked').map((i) => i.value);
  $('#medBox').classList.toggle('hidden', !types.includes('รับยา'));
  $('#vitalBox').classList.toggle('hidden', !types.includes('วัดไข้/ความดัน'));
}
$$('input[name=type]').forEach((i) => i.addEventListener('change', updateFormSections));
$$('.chips').forEach((box) => box.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const input = document.getElementById(box.dataset.target);
  const parts = input.value.split(',').map((x) => x.trim()).filter(Boolean);
  const idx = parts.indexOf(b.textContent);
  if (idx >= 0) { parts.splice(idx, 1); b.classList.remove('on'); } else { parts.push(b.textContent); b.classList.add('on'); }
  input.value = parts.join(', ');
}));

/* ---------- save ---------- */
$('#recForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!locked) return;
  const types = $$('input[name=type]:checked').map((i) => i.value);
  if (!types.length) { toast('กรุณาเลือกว่ามาทำอะไร', 'bad'); return; }
  if (types.includes('นอนพัก') && openFor(locked.code)) { toast('นักเรียนคนนี้นอนพักอยู่แล้ว', 'bad'); return; }
  const now = new Date();
  const resting = types.includes('นอนพัก');
  const rec = {
    action: 'add',
    id: `${now.getTime().toString(36)}-${locked.code}`,
    date: dateStr(now), timeIn: timeStr(now),
    timeOut: resting ? '' : timeStr(now), duration: resting ? '' : 0,
    code: locked.code, name: locked.name, room: `ม.6/${locked.room}`,
    type: types.join(', '),
    symptom: $('#symptom').value.trim(),
    medicine: types.includes('รับยา') ? $('#medicine').value.trim() : '',
    temp: types.includes('วัดไข้/ความดัน') ? $('#temp').value : '',
    bp: types.includes('วัดไข้/ความดัน') ? $('#bp').value.trim() : '',
    referral: $$('input[name=ref]:checked').map((i) => i.value).join(', '),
    note: $('#note').value.trim(),
    method: lockedInfo.method, confidence: lockedInfo.confidence ?? '',
    staff: cfg.staff,
  };
  if (resting) {
    const o = getOpen();
    o[rec.id] = { id: rec.id, code: rec.code, name: rec.name, room: rec.room, timeIn: rec.timeIn, date: rec.date, startMs: now.getTime(), symptom: rec.symptom };
    setOpen(o);
  }
  addToday({ id: rec.id, t: rec.timeIn, code: rec.code, name: rec.name, room: rec.room, text: rec.type + (rec.medicine ? ` · ${rec.medicine}` : '') + (rec.symptom ? ` · ${rec.symptom}` : '') });
  enqueue(rec);
  toast(`บันทึก ${locked.name} แล้ว`, 'ok');
  clearStudent(10000);
  renderRest();
});

function checkout(id) {
  const o = getOpen(); const r = o[id]; if (!r) return;
  const now = new Date();
  const dur = mins(r.startMs, now.getTime());
  delete o[id]; setOpen(o);
  enqueue({ action: 'checkout', id, timeOut: timeStr(now), duration: dur });
  addToday({ id: id + '-out', t: timeStr(now), code: r.code, name: r.name, room: r.room, text: `ออกจากห้องพยาบาล (พัก ${fmtDur(dur)})` });
  toast(`${r.name} ออกจากห้องพยาบาลแล้ว (${fmtDur(dur)})`, 'ok');
  if (locked && locked.code === r.code) clearStudent(10000);
  renderRest();
}
$('#btnCheckoutCurrent').onclick = () => { if (lockedInfo?.open) checkout(lockedInfo.open.id); };

/* ---------- lists ---------- */
function renderRest() {
  const list = Object.values(getOpen()).sort((a, b) => a.startMs - b.startMs);
  $('#restCount').textContent = list.length;
  const box = $('#restList');
  if (!list.length) { box.innerHTML = '<p class="muted empty">ไม่มีนักเรียนนอนพัก</p>'; return; }
  box.innerHTML = list.map((r) => {
    const s = byCode.get(r.code);
    const old = r.date !== dateStr() ? ' <span class="pill pending">ค้างจากวันก่อน</span>' : '';
    return `<div class="rest-item">
      <img src="${s ? s.photo : ''}" alt="">
      <div class="grow"><b>${esc(r.name)}</b>${old}<div class="muted small">${esc(r.room)} · เข้า ${esc(r.timeIn)}${r.symptom ? ' · ' + esc(r.symptom) : ''}</div></div>
      <span class="dur" data-start="${r.startMs}">${fmtDur(mins(r.startMs))}</span>
      <button class="btn success" data-out="${esc(r.id)}">ออก</button></div>`;
  }).join('');
  box.querySelectorAll('[data-out]').forEach((b) => (b.onclick = () => checkout(b.dataset.out)));
}
const todayKey = () => `nr_log_${dateStr()}`;
function addToday(item) { const l = LS.get(todayKey(), []); l.unshift(item); LS.set(todayKey(), l); renderToday(); }
function renderToday() {
  const l = LS.get(todayKey(), []);
  const q = new Set(LS.get('nr_queue', []).map((x) => x.id));
  $('#todayCount').textContent = l.filter((x) => !x.id.endsWith('-out')).length;
  $('#todayList').innerHTML = l.length ? l.map((x) => {
    const pend = q.has(x.id) || q.has(x.id.replace(/-out$/, ''));
    return `<div class="today-item"><span class="t">${esc(x.t)}</span>
      <div><b>${esc(x.name)}</b> <span class="muted">${esc(x.room)}</span><div class="muted small">${esc(x.text)}</div></div>
      <span class="pill ${pend ? 'pending' : 'sent'}">${pend ? 'รอส่ง' : 'ส่งแล้ว'}</span></div>`;
  }).join('') : '<p class="muted empty">ยังไม่มีรายการวันนี้</p>';
}

/* ---------- Google Sheets queue ---------- */
function enqueue(item) { const q = LS.get('nr_queue', []); q.push(item); LS.set('nr_queue', q); renderToday(); flushQueue(); }
let flushing = false;
function setBadge(text, kind) { const b = $('#syncBadge'); b.textContent = text; b.className = `badge ${kind}`; }
function updateQueueInfo() {
  const n = LS.get('nr_queue', []).length;
  $('#queueInfo').textContent = n ? `รอส่ง ${n} รายการ` : '';
  if (!cfg.url) setBadge('ยังไม่เชื่อม Sheets', 'bad');
  else if (n) setBadge(`รอส่ง ${n}`, 'warn');
  else setBadge('✓ เชื่อม Sheets', 'ok');
}
async function flushQueue() {
  updateQueueInfo();
  if (flushing || !cfg.url) return;
  const q = LS.get('nr_queue', []);
  if (!q.length) return;
  flushing = true;
  try {
    const res = await fetch(cfg.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ batch: q }) });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error);
    const sent = new Set(q.map((x) => x.id + x.action));
    LS.set('nr_queue', LS.get('nr_queue', []).filter((x) => !sent.has(x.id + x.action)));
  } catch (e) {
    console.warn('sync failed', e);
    setBadge('ส่งไม่สำเร็จ จะลองใหม่', 'bad');
    flushing = false; renderToday(); return;
  }
  flushing = false; updateQueueInfo(); renderToday();
}
async function syncOpenFromSheet() {
  if (!cfg.url) return;
  try {
    const j = await (await fetch(`${cfg.url}?action=open`)).json();
    if (!j.ok) return;
    const o = getOpen(); let changed = false;
    for (const r of j.open) {
      if (!o[r.id]) {
        const [h, m] = r.timeIn.split(':').map(Number);
        const start = new Date(`${r.date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+07:00`).getTime();
        o[r.id] = { id: r.id, code: r.code, name: r.name, room: r.room, timeIn: r.timeIn, date: r.date, startMs: start, symptom: r.symptom };
        changed = true;
      }
    }
    if (changed) { setOpen(o); renderRest(); }
  } catch (e) { console.warn(e); }
}

/* ---------- manual search ---------- */
$('#search').addEventListener('input', () => {
  const q = $('#search').value.trim().toLowerCase();
  const box = $('#searchResults');
  if (!q) { box.classList.add('hidden'); return; }
  const hits = students.filter((s) => s.name.toLowerCase().includes(q) || s.code.includes(q) || `ม.6/${s.room}` === q).slice(0, 12);
  box.innerHTML = hits.length ? hits.map((s) => `<div class="sr-item" data-code="${s.code}"><img src="${s.photo}" alt=""><div><b>${esc(s.name)}</b><div class="muted small">${s.code} · ม.6/${s.room}</div></div></div>`).join('') : '<div class="sr-item muted">ไม่พบ</div>';
  box.classList.remove('hidden');
  box.querySelectorAll('[data-code]').forEach((el) => (el.onclick = () => {
    selectStudent(byCode.get(el.dataset.code), { method: 'ค้นหาชื่อ' });
    $('#search').value = ''; box.classList.add('hidden');
  }));
});
document.addEventListener('click', (e) => { if (!e.target.closest('.search')) $('#searchResults').classList.add('hidden'); });

/* ---------- settings ---------- */
const dlg = $('#settings');
$('#btnSettings').onclick = () => {
  $('#cfgUrl').value = cfg.url; $('#cfgStaff').value = cfg.staff; $('#cfgThr').value = cfg.thr;
  $('#thrVal').textContent = cfg.thr; $('#testMsg').textContent = '';
  dlg.showModal();
};
$('#cfgThr').oninput = () => ($('#thrVal').textContent = $('#cfgThr').value);
$('#btnSaveCfg').onclick = () => {
  cfg.url = $('#cfgUrl').value.trim(); cfg.staff = $('#cfgStaff').value.trim(); cfg.thr = +$('#cfgThr').value;
  LS.set('nr_cfg', cfg); updateQueueInfo(); flushQueue(); syncOpenFromSheet(); toast('บันทึกการตั้งค่าแล้ว', 'ok');
};
$('#btnTest').onclick = async () => {
  const m = $('#testMsg'); const url = $('#cfgUrl').value.trim();
  m.className = 'msg ok'; m.textContent = 'กำลังทดสอบ…';
  try {
    const j = await (await fetch(url)).json();
    if (!j.ok) throw new Error();
    m.textContent = `✓ เชื่อมต่อสำเร็จ: ${j.sheet}`;
  } catch { m.className = 'msg'; m.textContent = '✕ เชื่อมต่อไม่ได้ — ตรวจ URL และสิทธิ์ "ทุกคน (Anyone)"'; }
};
$('#btnLogout').onclick = () => { localStorage.removeItem('nr_pin'); location.reload(); };
