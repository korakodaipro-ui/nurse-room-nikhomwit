import * as faceapi from './lib/face-api.esm.js';

/* ---------- PWA service worker ---------- */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

/* ---------- DOM & time helpers ---------- */
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const TZ = 'Asia/Bangkok';
const LS = {
  get: (k, d) => {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set: (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* quota */ }
  },
};

const fmtDate = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtTime = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const fmtThaiDate = new Intl.DateTimeFormat('th-TH', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
const dateStr = (d = new Date()) => fmtDate.format(d);
const timeStr = (d = new Date()) => fmtTime.format(d);
const thaiDate = (d = new Date()) => fmtThaiDate.format(d);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mins = (fromMs, toMs = Date.now()) => Math.max(0, Math.round((toMs - fromMs) / 60000));
const fmtDur = (m) => (m >= 60 ? `${Math.floor(m / 60)} ชม. ${m % 60} น.` : `${m} นาที`);
const isMobileLayout = () => window.innerWidth < 1024;

function setUseIcon(el, id) {
  const use = el?.querySelector('use');
  if (use) use.setAttribute('href', `#${id}`);
}

let toastTimer;
function toast(msg, kind = '') {
  const t = $('#toast');
  const icon = kind === 'bad' ? 'i-alert' : 'i-check';
  setUseIcon(t, icon);
  $('span', t).textContent = msg;
  t.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, 3000);
}

let audioCtx = null;
function feedback(ok = true) {
  if (!cfg.sound) return;
  try {
    if (navigator.vibrate) navigator.vibrate(ok ? 22 : [30, 40, 30]);
  } catch { /* ignore */ }
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(ok ? 740 : 320, now);
    if (ok) osc.frequency.exponentialRampToValueAtTime(1046, now + 0.09);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  } catch { /* ignore */ }
}

/* ---------- Config & state ---------- */
const cfg = Object.assign(
  { url: '', staff: '', thr: 0.45, sound: true, lite: false },
  LS.get('nr_cfg', {}),
);

let students = [];
let byCode = new Map();
let refData = new Float32Array(0); // contiguous [N * 128]
let refStudentIdx = new Int32Array(0);
let minSqBuf = new Float32Array(0);

let activeTab = 'scan';
let locked = null;
let lockedInfo = null;
let scanning = true;
let facing = 'user';
let stream = null;
let modelsReady = false;
let cameraReady = false;
const cooldown = new Map(); // code -> timestamp
let candidate = { code: null, n: 0 };
let prevDesc = null;
let prevCenter = null;
let smoothDesc = new Float32Array(128);
let emptyFrames = 0;

/* ---------- Background model preload + shader warmup ---------- */
let modelsPromise = null;
function preloadModels() {
  if (!modelsPromise) {
    modelsPromise = Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri('models'),
      faceapi.nets.faceLandmark68TinyNet.loadFromUri('models'),
      faceapi.nets.faceRecognitionNet.loadFromUri('models'),
    ]).then(async () => {
      modelsReady = true;
      // Warmup tiny offscreen pass when idle so first real frame has zero shader-compile stutter
      const warm = () => {
        try {
          const c = document.createElement('canvas');
          c.width = 64; c.height = 64;
          faceapi.detectSingleFace(c, new faceapi.TinyFaceDetectorOptions({ inputSize: 128, scoreThreshold: 0.9 })).catch(() => {});
        } catch { /* ignore */ }
      };
      if ('requestIdleCallback' in window) window.requestIdleCallback(warm);
      else setTimeout(warm, 80);
    });
  }
  return modelsPromise;
}
// Kick off model download gently right after initial paint
setTimeout(preloadModels, 120);

/* ---------- Unlock & decrypt DB ---------- */
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function decryptDb(pin) {
  const res = await fetch('data/students.enc.json');
  if (!res.ok) throw new Error('fetch_failed');
  const box = await res.json();
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64(box.salt), iterations: box.iter, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(box.iv) }, key, b64(box.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

function indexStudents(list) {
  students = list;
  byCode = new Map();
  let totalVecs = 0;
  for (let i = 0; i < students.length; i++) {
    const s = students[i];
    s._q = `${s.code} ${s.name} ม.6/${s.room} 6/${s.room}`.toLowerCase();
    s._short = s.name.replace(/^(นาย|นางสาว|นาง|เด็กชาย|เด็กหญิง)/, '').trim();
    byCode.set(s.code, s);
    totalVecs += s.d.length;
  }
  refData = new Float32Array(totalVecs * 128);
  refStudentIdx = new Int32Array(totalVecs);
  minSqBuf = new Float32Array(students.length);
  let k = 0;
  for (let i = 0; i < students.length; i++) {
    for (const vec of students[i].d) {
      refData.set(vec, k * 128);
      refStudentIdx[k] = i;
      k++;
    }
  }
}

async function unlock(pin, remember) {
  const msg = $('#lockMsg');
  const btn = $('#btnUnlock');
  if (!pin) return;
  btn.disabled = true;
  msg.className = 'msg ok';
  msg.textContent = 'กำลังตรวจสอบรหัสและเปิดฐานข้อมูล…';
  try {
    const db = await decryptDb(pin);
    indexStudents(db.students);
    if (remember) localStorage.setItem('nr_pin', pin);
    else localStorage.removeItem('nr_pin');
    $('#lock').classList.add('hidden');
    $('#app').classList.remove('hidden');
    msg.textContent = '';
    startApp();
  } catch (e) {
    console.warn(e);
    localStorage.removeItem('nr_pin');
    msg.className = 'msg';
    msg.textContent = e?.message === 'fetch_failed'
      ? 'โหลดฐานข้อมูลไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต'
      : 'รหัสผ่านไม่ถูกต้อง กรุณาลองอีกครั้ง';
    $('#pin').select();
  } finally {
    btn.disabled = false;
  }
}

$('#lockForm').addEventListener('submit', (e) => {
  e.preventDefault();
  unlock($('#pin').value.trim(), $('#rememberPin').checked);
});
const savedPin = localStorage.getItem('nr_pin');
if (savedPin) {
  $('#pin').value = savedPin;
  unlock(savedPin, true);
}

/* ---------- Mobile navigation tabs ---------- */
function switchTab(tab) {
  activeTab = tab;
  $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $$('.view').forEach((v) => v.classList.toggle('active', v.dataset.view === tab));
  if (tab !== 'scan') clearOverlay();
}
$$('.tab').forEach((b) => {
  b.addEventListener('click', () => switchTab(b.dataset.tab));
});

/* ---------- Main lifecycle ---------- */
let started = false;
async function startApp() {
  if (started) return;
  started = true;
  tick();
  setInterval(tick, 1000);
  renderRest();
  renderToday();
  updateQueueInfo();
  syncOpenFromSheet();
  flushQueue();
  setInterval(flushQueue, 30000);
  window.addEventListener('online', flushQueue);

  if (!cfg.url) {
    setTimeout(() => toast('ยังไม่ได้เชื่อมต่อ Google Sheets กดปุ่มตั้งค่าด้านขวาบน', ''), 700);
  }

  setCamStatus('กำลังโหลดโมเดลใบหน้า…', '');
  try {
    await preloadModels();
  } catch (e) {
    console.error(e);
    setCamStatus('โหลดโมเดลไม่สำเร็จ รีเฟรชหรือใช้ช่องค้นหา', 'err');
    return;
  }

  try {
    await startCamera();
    scheduleScan(80);
  } catch (e) {
    console.warn(e);
    cameraReady = false;
    $('#cam').classList.add('no-cam');
    setCamStatus(
      e?.name === 'NotAllowedError' ? 'ไม่ได้รับอนุญาตใช้กล้อง' : 'ไม่พบกล้องใช้งาน',
      'err',
    );
    $('#camHint').textContent = e?.name === 'NotAllowedError'
      ? 'กดไอคอนกล้องที่แถบที่อยู่เพื่ออนุญาต หรือค้นหาชื่อด้านล่าง'
      : 'ค้นหาชื่อหรือเลขประจำตัวในช่องด้านล่างแทนได้';
  }
}

function setCamStatus(text, state = 'live') {
  const box = $('#camStatus');
  $('.txt', box).textContent = text;
  box.className = `cam-status ${state}`.trim();
}

function tick() {
  const now = new Date();
  $('#clock').textContent = `${thaiDate(now)} · ${timeStr(now)}`;
  $$('.rest-item .dur-txt').forEach((el) => {
    const m = mins(+el.dataset.start);
    el.textContent = fmtDur(m);
    el.closest('.dur')?.classList.toggle('long', m >= 60);
  });
  if (lockedInfo?.open) {
    $('#restDur').textContent = fmtDur(mins(lockedInfo.open.startMs));
  }
}

/* ---------- Camera & fast two-stage face recognition ---------- */
const scanCanvas = document.createElement('canvas');
const scanCtx = scanCanvas.getContext('2d', { willReadFrequently: true });

async function startCamera() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  const idealW = cfg.lite ? 640 : 960;
  const idealH = cfg.lite ? 480 : 720;
  stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: idealW }, height: { ideal: idealH } },
    audio: false,
  });
  const v = $('#video');
  v.srcObject = stream;
  await v.play();
  cameraReady = true;
  $('#cam').classList.remove('no-cam');
  $('#cam').classList.toggle('mirror', facing === 'user');
  setCamStatus('พร้อมสแกนใบหน้า', 'live');
  $('#camHint').textContent = 'ให้นักเรียนมองกล้อง ใบหน้าอยู่ในกรอบ';
}

$('#btnFlip').addEventListener('click', async () => {
  facing = facing === 'user' ? 'environment' : 'user';
  prevDesc = null;
  clearOverlay();
  try {
    await startCamera();
  } catch {
    toast('ไม่สามารถสลับกล้องบนอุปกรณ์นี้ได้', 'bad');
  }
});

$('#btnPause').addEventListener('click', () => {
  scanning = !scanning;
  setUseIcon($('#btnPause'), scanning ? 'i-pause' : 'i-play');
  $('#btnPause').setAttribute('aria-label', scanning ? 'หยุดสแกน' : 'เริ่มสแกน');
  $('#cam').classList.toggle('paused', !scanning);
  if (scanning && cameraReady) {
    setCamStatus('พร้อมสแกนใบหน้า', 'live');
  } else {
    setCamStatus('หยุดสแกนชั่วคราว', '');
    clearOverlay();
  }
});

function bestMatch(desc) {
  minSqBuf.fill(1e9);
  const total = refStudentIdx.length;
  for (let k = 0; k < total; k++) {
    const base = k * 128;
    let sum = 0;
    for (let j = 0; j < 128; j += 4) {
      const d0 = desc[j] - refData[base + j];
      const d1 = desc[j + 1] - refData[base + j + 1];
      const d2 = desc[j + 2] - refData[base + j + 2];
      const d3 = desc[j + 3] - refData[base + j + 3];
      sum += d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
    }
    const si = refStudentIdx[k];
    if (sum < minSqBuf[si]) minSqBuf[si] = sum;
  }

  // Extract top 4 students without sorting full array
  const topI = [-1, -1, -1, -1];
  const topD = [1e9, 1e9, 1e9, 1e9];
  for (let i = 0; i < minSqBuf.length; i++) {
    const sq = minSqBuf[i];
    if (sq >= topD[3]) continue;
    let pos = 3;
    while (pos > 0 && sq < topD[pos - 1]) {
      topD[pos] = topD[pos - 1];
      topI[pos] = topI[pos - 1];
      pos--;
    }
    topD[pos] = sq;
    topI[pos] = i;
  }

  const d1 = Math.sqrt(topD[0]);
  const d2 = topI[1] >= 0 ? Math.sqrt(topD[1]) : 9;
  const alts = [];
  for (let p = 1; p < 4; p++) {
    if (topI[p] >= 0 && Math.sqrt(topD[p]) < cfg.thr + 0.08) {
      alts.push(students[topI[p]]);
    }
  }
  return { s: students[topI[0]], d: d1, gap: d2 - d1, alts };
}

function clearOverlay() {
  const c = $('#overlay');
  c.getContext('2d').clearRect(0, 0, c.width, c.height);
  $('#cam').classList.remove('has-face');
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawFaceOverlay(box, label, color) {
  const v = $('#video');
  const c = $('#overlay');
  if (!v.videoWidth) return;
  if (c.width !== v.videoWidth || c.height !== v.videoHeight) {
    c.width = v.videoWidth;
    c.height = v.videoHeight;
  }
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  if (!box) {
    $('#cam').classList.remove('has-face');
    return;
  }
  $('#cam').classList.add('has-face');

  const { x, y, width: w, height: h } = box;
  const corner = Math.max(18, Math.min(34, Math.min(w, h) * 0.22));
  const rad = 12;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(3, Math.round(c.width / 220));
  ctx.lineCap = 'round';

  // Four rounded corner brackets
  const corners = [
    [x, y + corner, x, y, x + corner, y],
    [x + w - corner, y, x + w, y, x + w, y + corner],
    [x, y + h - corner, x, y + h, x + corner, y + h],
    [x + w - corner, y + h, x + w, y + h, x + w, y + h - corner],
  ];
  for (const [x0, y0, cx, cy, x1, y1] of corners) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.arcTo(cx, cy, x1, y1, rad);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  if (label) {
    const mirror = facing === 'user';
    const fontPx = Math.max(16, Math.round(c.width / 38));
    ctx.font = `600 ${fontPx}px "IBM Plex Sans Thai", sans-serif`;
    const padX = Math.round(fontPx * 0.7);
    const pillH = Math.round(fontPx * 1.75);
    const pillW = Math.ceil(ctx.measureText(label).width + padX * 2);
    let px = x + (w - pillW) / 2;
    const py = y > pillH + 14 ? y - pillH - 10 : y + h + 10;

    if (mirror) {
      ctx.translate(c.width, 0);
      ctx.scale(-1, 1);
      px = c.width - x - w + (w - pillW) / 2;
    }
    px = Math.max(8, Math.min(c.width - pillW - 8, px));
    ctx.fillStyle = color;
    roundRectPath(ctx, px, py, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, px + padX, py + pillH / 2 + 1);
  }
  ctx.restore();
}

let scanTimer = null;
function scheduleScan(ms) {
  clearTimeout(scanTimer);
  scanTimer = setTimeout(() => requestAnimationFrame(runScanStep), ms);
}

function shouldPauseInference() {
  if (!scanning || !cameraReady || !modelsReady || document.hidden) return true;
  if ($('#settings').open) return true;
  if (isMobileLayout() && (activeTab !== 'scan' || locked !== null)) return true;
  return false;
}

async function runScanStep() {
  if (shouldPauseInference()) {
    scheduleScan(320);
    return;
  }

  const v = $('#video');
  if (v.readyState < 2 || !v.videoWidth) {
    scheduleScan(200);
    return;
  }

  let nextDelay = cfg.lite ? 250 : 135;
  try {
    // Downscale frame into small offscreen canvas to avoid 720p GPU->CPU pixel readback
    const targetW = cfg.lite ? 224 : 320;
    const scale = v.videoWidth / targetW;
    const targetH = Math.round(v.videoHeight / scale);
    if (scanCanvas.width !== targetW || scanCanvas.height !== targetH) {
      scanCanvas.width = targetW;
      scanCanvas.height = targetH;
    }
    scanCtx.drawImage(v, 0, 0, targetW, targetH);

    const detOpts = new faceapi.TinyFaceDetectorOptions({
      inputSize: cfg.lite ? 160 : 224,
      scoreThreshold: 0.45,
    });

    // Stage 1: Fast face box check first if no face was tracked in previous frame
    let quickBox = null;
    if (!prevCenter) {
      const quick = await faceapi.detectSingleFace(scanCanvas, detOpts);
      if (!quick) {
        emptyFrames++;
        drawFaceOverlay(null);
        candidate = { code: null, n: 0 };
        prevDesc = null;
        if (!locked) {
          setCamStatus('พร้อมสแกนใบหน้า', 'live');
          $('#camHint').textContent = 'ให้นักเรียนมองกล้อง ใบหน้าอยู่ในกรอบ';
        }
        scheduleScan(emptyFrames > 14 ? 380 : 210);
        return;
      }
      quickBox = quick.box;
    }

    // Quality check before running 6.2 MB recognition network
    if (quickBox && quickBox.width < targetW * 0.15) {
      emptyFrames = 0;
      const fullBox = {
        x: quickBox.x * scale,
        y: quickBox.y * scale,
        width: quickBox.width * scale,
        height: quickBox.height * scale,
      };
      drawFaceOverlay(fullBox, 'เข้ามาใกล้อีกนิด', 'hsl(36 90% 45%)');
      $('#camHint').textContent = 'ขยับใบหน้าเข้ามาใกล้กล้องอีกนิด';
      scheduleScan(180);
      return;
    }

    // Stage 2: Landmarks (tiny 76KB net) + 128-d face descriptor
    const det = await faceapi
      .detectSingleFace(scanCanvas, detOpts)
      .withFaceLandmarks(true)
      .withFaceDescriptor();

    if (!det) {
      emptyFrames++;
      prevCenter = null;
      prevDesc = null;
      candidate = { code: null, n: 0 };
      drawFaceOverlay(null);
      scheduleScan(200);
      return;
    }

    emptyFrames = 0;
    const sb = det.detection.box;
    const fullBox = {
      x: sb.x * scale,
      y: sb.y * scale,
      width: sb.width * scale,
      height: sb.height * scale,
    };

    if (sb.width < targetW * 0.15) {
      prevCenter = null;
      prevDesc = null;
      drawFaceOverlay(fullBox, 'เข้ามาใกล้อีกนิด', 'hsl(36 90% 45%)');
      $('#camHint').textContent = 'ขยับใบหน้าเข้ามาใกล้กล้องอีกนิด';
      scheduleScan(170);
      return;
    }

    // Temporal descriptor smoothing across consecutive aligned frames
    const cx = sb.x + sb.width / 2;
    const cy = sb.y + sb.height / 2;
    const raw = det.descriptor;
    let query = raw;
    if (prevDesc && prevCenter && Math.hypot(cx - prevCenter.x, cy - prevCenter.y) < targetW * 0.14) {
      for (let i = 0; i < 128; i++) smoothDesc[i] = raw[i] * 0.65 + prevDesc[i] * 0.35;
      query = smoothDesc;
    }
    prevDesc = Float32Array.from(query);
    prevCenter = { x: cx, y: cy };

    const m = bestMatch(query);
    const ok = m.s && m.d < cfg.thr && m.gap > 0.038;
    if (ok) {
      const conf = Math.round(Math.max(0, Math.min(0.99, 1 - m.d * 0.92)) * 100);
      drawFaceOverlay(fullBox, `${m.s._short} · ${conf}%`, 'hsl(150 62% 32%)');
      $('#camHint').textContent = `พบ ${m.s.name}`;

      if (candidate.code === m.s.code) candidate.n++;
      else candidate = { code: m.s.code, n: 1 };

      const cool = cooldown.get(m.s.code) || 0;
      const needed = cfg.lite ? 2 : 2;
      if (candidate.n >= needed && !locked && Date.now() > cool) {
        selectStudent(m.s, { method: 'สแกนใบหน้า', confidence: conf, dist: m.d, alts: m.alts });
        feedback(true);
      }
    } else {
      candidate = { code: null, n: 0 };
      drawFaceOverlay(fullBox, 'กำลังระบุใบหน้า…', 'hsl(36 90% 44%)');
      if (!locked) {
        $('#camHint').textContent = 'หันหน้าตรงในที่สว่าง หรือค้นหาชื่อด้านล่าง';
      }
    }
  } catch (e) {
    console.warn(e);
    nextDelay = 300;
  }
  scheduleScan(nextDelay);
}

/* ---------- Open (resting) state ---------- */
const getOpen = () => LS.get('nr_open', {});
const setOpen = (o) => LS.set('nr_open', o);
const openFor = (code) => Object.values(getOpen()).find((r) => r.code === code);

/* ---------- Selecting & dismissing a student ---------- */
function selectStudent(s, info) {
  if (!s) return;
  locked = s;
  const open = openFor(s.code);
  lockedInfo = { ...info, open };

  $('#studentBox').classList.remove('hidden');
  $('#sheet').classList.add('open');
  $('#sheet').style.transform = '';
  $('#cam').classList.add('dim');

  $('#stPhoto').src = s.photo;
  $('#stPhoto').alt = s.name;
  $('#stName').textContent = s.name;
  $('#stMeta').textContent = `รหัส ${s.code} · ม.6/${s.room} เลขที่ ${s.no}`;

  const mt = $('#stMatch');
  if (info.method === 'สแกนใบหน้า') {
    mt.innerHTML = `<svg class="ic"><use href="#i-check"/></svg>จำใบหน้าได้ ${info.confidence}% · โปรดตรวจรูป`;
    mt.className = `match ${info.confidence >= 60 ? 'hi' : 'mid'}`;
  } else if (info.method === 'สแกนใบหน้า (ปรับแก้)') {
    mt.innerHTML = `<svg class="ic"><use href="#i-user"/></svg>เลือกจากใบหน้าใกล้เคียง`;
    mt.className = 'match manual';
  } else {
    mt.innerHTML = `<svg class="ic"><use href="#i-search"/></svg>เลือกจากการค้นหา`;
    mt.className = 'match manual';
  }

  const alts = info.alts || [];
  $('#altBox').classList.toggle('hidden', !alts.length);
  $('#altList').innerHTML = alts.map((a) => `
    <button type="button" class="alt" data-code="${esc(a.code)}">
      <img src="${a.photo}" alt="" width="34" height="34">
      <span><b>${esc(a._short || a.name)}</b><br><small>ม.6/${a.room} · ${esc(a.code)}</small></span>
    </button>`).join('');
  $$('#altList [data-code]').forEach((b) => {
    b.addEventListener('click', () => {
      selectStudent(byCode.get(b.dataset.code), { method: 'สแกนใบหน้า (ปรับแก้)', confidence: '' });
    });
  });

  $('#restingNotice').classList.toggle('hidden', !open);
  if (open) {
    $('#restSince').textContent = `${open.timeIn} น.`;
    $('#restDur').textContent = fmtDur(mins(open.startMs));
  }

  if (cameraReady) setCamStatus(`เลือก: ${s._short}`, 'live');
  resetForm();
  $('.sheet-scroll').scrollTop = 0;
}

function clearStudent(coolMs = 0) {
  if (locked && coolMs) cooldown.set(locked.code, Date.now() + coolMs);
  locked = null;
  lockedInfo = null;
  candidate = { code: null, n: 0 };
  prevDesc = null;
  $('#sheet').classList.remove('open');
  $('#sheet').style.transform = '';
  $('#studentBox').classList.add('hidden');
  $('#cam').classList.remove('dim');
  if (cameraReady && scanning) {
    setCamStatus('พร้อมสแกนใบหน้า', 'live');
    $('#camHint').textContent = 'ให้นักเรียนมองกล้อง ใบหน้าอยู่ในกรอบ';
  }
}

$('#btnClear').addEventListener('click', () => clearStudent(4000));
$('#sheetBackdrop').addEventListener('click', () => clearStudent(3500));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && locked && !$('#settings').open) clearStudent(3500);
});

/* ---------- Mobile bottom-sheet swipe-down gesture ---------- */
(() => {
  const sheet = $('#sheet');
  const scroller = $('.sheet-scroll');
  let startY = 0;
  let dy = 0;
  let dragging = false;

  sheet.addEventListener('touchstart', (e) => {
    if (!isMobileLayout() || !locked) return;
    const onHeader = e.target.closest('.sheet-handle, .student');
    if (!onHeader && scroller.scrollTop > 2) return;
    startY = e.touches[0].clientY;
    dy = 0;
    dragging = true;
  }, { passive: true });

  sheet.addEventListener('touchmove', (e) => {
    if (!dragging) return;
    const delta = e.touches[0].clientY - startY;
    if (delta <= 0) {
      dy = 0;
      sheet.style.transform = '';
      return;
    }
    if (scroller.scrollTop > 2 && !e.target.closest('.sheet-handle')) {
      dragging = false;
      return;
    }
    dy = delta;
    sheet.style.transition = 'none';
    sheet.style.transform = `translateY(${dy}px)`;
  }, { passive: true });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    sheet.style.transition = '';
    if (dy > 95) {
      clearStudent(3500);
    } else {
      sheet.style.transform = '';
    }
  };
  sheet.addEventListener('touchend', endDrag, { passive: true });
  sheet.addEventListener('touchcancel', endDrag, { passive: true });
})();

/* ---------- Form interactions & clinical helpers ---------- */
function resetForm() {
  $('#recForm').reset();
  $$('.chips button').forEach((b) => b.classList.remove('on'));
  $('#temp').classList.remove('fever');
  $('#vitalWarn').classList.add('hidden');
  $('#vitalWarn').textContent = '';
  updateFormSections();
}

function updateFormSections() {
  const types = $$('input[name="type"]:checked').map((i) => i.value);
  $('#medBox').classList.toggle('show', types.includes('รับยา'));
  $('#vitalBox').classList.toggle('show', types.includes('วัดไข้/ความดัน'));
}
$$('input[name="type"]').forEach((i) => i.addEventListener('change', updateFormSections));

$$('.chips').forEach((box) => {
  const input = document.getElementById(box.dataset.target);
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const label = b.textContent.trim();
    const parts = input.value.split(',').map((x) => x.trim()).filter(Boolean);
    const idx = parts.indexOf(label);
    if (idx >= 0) {
      parts.splice(idx, 1);
      b.classList.remove('on');
    } else {
      parts.push(label);
      b.classList.add('on');
    }
    input.value = parts.join(', ');
  });
  input.addEventListener('input', () => {
    const parts = new Set(input.value.split(',').map((x) => x.trim()));
    $$('button', box).forEach((b) => b.classList.toggle('on', parts.has(b.textContent.trim())));
  });
});

function checkVitals() {
  const t = parseFloat($('#temp').value);
  const sys = parseInt($('#bpSys').value, 10);
  const dia = parseInt($('#bpDia').value, 10);
  const notes = [];
  let highTemp = false;

  if (!Number.isNaN(t)) {
    if (t >= 38.5) { notes.push(`ไข้สูง (${t.toFixed(1)} °C)`); highTemp = true; }
    else if (t >= 37.5) { notes.push(`มีไข้ต่ำ (${t.toFixed(1)} °C)`); highTemp = true; }
    else if (t < 35.5) { notes.push(`อุณหภูมิต่ำกว่าปกติ (${t.toFixed(1)} °C)`); }
  }
  if (!Number.isNaN(sys) && !Number.isNaN(dia)) {
    if (sys >= 140 || dia >= 90) notes.push(`ความดันสูงกว่าเกณฑ์ (${sys}/${dia} mmHg)`);
    else if (sys < 90 || dia < 60) notes.push(`ความดันต่ำกว่าเกณฑ์ (${sys}/${dia} mmHg)`);
  }

  $('#temp').classList.toggle('fever', highTemp);
  const warn = $('#vitalWarn');
  if (notes.length) {
    warn.innerHTML = `<svg class="ic"><use href="#i-alert"/></svg><span>${esc(notes.join(' · '))}</span>`;
    warn.classList.remove('hidden');
  } else {
    warn.classList.add('hidden');
  }
}

$('#temp').addEventListener('input', checkVitals);
$('#bpSys').addEventListener('input', () => {
  checkVitals();
  if ($('#bpSys').value.length >= 3) $('#bpDia').focus();
});
$('#bpDia').addEventListener('input', checkVitals);

/* ---------- Save & Checkout ---------- */
$('#recForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!locked) return;
  const types = $$('input[name="type"]:checked').map((i) => i.value);
  if (!types.length) {
    toast('กรุณาเลือกรายการที่มาห้องพยาบาลอย่างน้อย 1 อย่าง', 'bad');
    feedback(false);
    return;
  }
  if (types.includes('นอนพัก') && openFor(locked.code)) {
    toast('นักเรียนคนนี้มีชื่อกำลังนอนพักอยู่แล้ว', 'bad');
    feedback(false);
    return;
  }

  const now = new Date();
  const resting = types.includes('นอนพัก');
  const hasVital = types.includes('วัดไข้/ความดัน');
  const sys = $('#bpSys').value.trim();
  const dia = $('#bpDia').value.trim();
  const bpStr = hasVital && (sys || dia) ? `${sys || '-'}/${dia || '-'}` : '';
  const tempStr = hasVital ? $('#temp').value.trim() : '';

  const rec = {
    action: 'add',
    id: `${now.getTime().toString(36)}-${locked.code}`,
    date: dateStr(now),
    timeIn: timeStr(now),
    timeOut: resting ? '' : timeStr(now),
    duration: resting ? '' : 0,
    code: locked.code,
    name: locked.name,
    room: `ม.6/${locked.room}`,
    type: types.join(', '),
    symptom: $('#symptom').value.trim(),
    medicine: types.includes('รับยา') ? $('#medicine').value.trim() : '',
    temp: tempStr,
    bp: bpStr,
    referral: $$('input[name="ref"]:checked').map((i) => i.value).join(', '),
    note: $('#note').value.trim(),
    method: lockedInfo.method,
    confidence: lockedInfo.confidence ?? '',
    staff: cfg.staff,
  };

  if (resting) {
    const o = getOpen();
    o[rec.id] = {
      id: rec.id,
      code: rec.code,
      name: rec.name,
      room: rec.room,
      timeIn: rec.timeIn,
      date: rec.date,
      startMs: now.getTime(),
      symptom: rec.symptom,
    };
    setOpen(o);
  }

  const summaryParts = [rec.type];
  if (rec.symptom) summaryParts.push(rec.symptom);
  if (rec.medicine) summaryParts.push(`ยา: ${rec.medicine}`);
  if (rec.temp) summaryParts.push(`${rec.temp} °C`);
  if (rec.bp) summaryParts.push(`BP ${rec.bp}`);
  if (rec.referral) summaryParts.push(rec.referral);

  addToday({
    id: rec.id,
    t: rec.timeIn,
    code: rec.code,
    name: rec.name,
    room: rec.room,
    text: summaryParts.join(' · '),
    raw: rec,
  });
  enqueue(rec);
  toast(`บันทึกข้อมูล ${locked._short || locked.name} แล้ว`, 'ok');
  clearStudent(9000);
  renderRest();
});

function checkout(id) {
  const o = getOpen();
  const r = o[id];
  if (!r) return;
  const now = new Date();
  const dur = mins(r.startMs, now.getTime());
  delete o[id];
  setOpen(o);
  enqueue({ action: 'checkout', id, timeOut: timeStr(now), duration: dur });
  addToday({
    id: `${id}-out`,
    out: true,
    t: timeStr(now),
    code: r.code,
    name: r.name,
    room: r.room,
    text: `พักทั้งหมด ${fmtDur(dur)}`,
  });
  // Update stored raw record if present today
  const list = LS.get(todayKey(), []);
  const entry = list.find((x) => x.id === id);
  if (entry?.raw) {
    entry.raw.timeOut = timeStr(now);
    entry.raw.duration = dur;
    LS.set(todayKey(), list);
  }

  feedback(true);
  toast(`บันทึกออก ${r.name} (${fmtDur(dur)})`, 'ok');
  if (locked && locked.code === r.code) clearStudent(9000);
  renderRest();
  renderToday();
}

$('#btnCheckoutCurrent').addEventListener('click', () => {
  if (lockedInfo?.open) checkout(lockedInfo.open.id);
});

/* ---------- Lists & statistics ---------- */
function renderRest() {
  const list = Object.values(getOpen()).sort((a, b) => a.startMs - b.startMs);
  $('#restCount').textContent = list.length;
  const tabBadge = $('#tabRestBadge');
  tabBadge.textContent = list.length;
  tabBadge.classList.toggle('hidden', list.length === 0);

  const box = $('#restList');
  if (!list.length) {
    box.innerHTML = `<div class="empty"><svg class="ic"><use href="#i-bed"/></svg><span>ไม่มีนักเรียนนอนพักอยู่ในขณะนี้</span></div>`;
    renderStats();
    return;
  }

  const today = dateStr();
  box.innerHTML = list.map((r) => {
    const s = byCode.get(r.code);
    const m = mins(r.startMs);
    const carry = r.date !== today ? '<span class="tag">ค้างจากวันก่อน</span>' : '';
    return `
      <div class="rest-item" data-student="${esc(r.code)}">
        <img src="${s ? s.photo : ''}" alt="" width="52" height="52">
        <div>
          <div class="nm">${esc(r.name)} ${carry}</div>
          <div class="sub">${esc(r.room)} · เข้า ${esc(r.timeIn)} น.${r.symptom ? ` · ${esc(r.symptom)}` : ''}</div>
        </div>
        <div class="side">
          <span class="dur ${m >= 60 ? 'long' : ''}"><svg class="ic"><use href="#i-clock"/></svg><span class="dur-txt" data-start="${r.startMs}">${fmtDur(m)}</span></span>
          <button class="btn success sm" type="button" data-out="${esc(r.id)}">บันทึกออก</button>
        </div>
      </div>`;
  }).join('');

  $$('[data-out]', box).forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      checkout(b.dataset.out);
    });
  });
  $$('[data-student]', box).forEach((card) => {
    card.addEventListener('click', () => {
      const s = byCode.get(card.dataset.student);
      if (s) selectStudent(s, { method: 'รายการนอนพัก' });
    });
  });
  renderStats();
}

const todayKey = () => `nr_log_${dateStr()}`;
function addToday(item) {
  const l = LS.get(todayKey(), []);
  l.unshift(item);
  LS.set(todayKey(), l);
  renderToday();
}

function renderStats() {
  const l = LS.get(todayKey(), []);
  const visits = l.filter((x) => !x.out && !String(x.id).endsWith('-out'));
  const restingNow = Object.keys(getOpen()).length;
  const medsCount = visits.filter((x) => (x.raw?.type || x.text || '').includes('รับยา')).length;
  $('#stats').innerHTML = `
    <div class="stat"><b>${visits.length}</b><span>รับบริการวันนี้</span></div>
    <div class="stat"><b>${restingNow}</b><span>กำลังนอนพัก</span></div>
    <div class="stat"><b>${medsCount}</b><span>จ่ายยาวันนี้</span></div>`;
}

function renderToday() {
  const l = LS.get(todayKey(), []);
  const qIds = new Set(LS.get('nr_queue', []).map((x) => x.id));
  const visitsCount = l.filter((x) => !x.out && !String(x.id).endsWith('-out')).length;
  const tabBadge = $('#tabTodayBadge');
  tabBadge.textContent = visitsCount;
  tabBadge.classList.toggle('hidden', visitsCount === 0);

  renderStats();

  const box = $('#todayList');
  if (!l.length) {
    box.innerHTML = `<div class="empty"><svg class="ic"><use href="#i-list"/></svg><span>ยังไม่มีรายการบันทึกในวันนี้</span></div>`;
    return;
  }

  box.innerHTML = l.map((x) => {
    const isOut = Boolean(x.out || String(x.id).endsWith('-out'));
    const baseId = String(x.id).replace(/-out$/, '');
    const pend = qIds.has(x.id) || qIds.has(baseId);
    return `
      <div class="today-item ${isOut ? 'out' : ''}">
        <span class="t">${esc(x.t)}</span>
        <div>
          <div class="nm">${esc(x.name)} <span class="muted sm">${esc(x.room)}</span></div>
          <div class="sub">${esc(x.text)}</div>
        </div>
        <span class="st ${pend ? 'pending' : 'sent'}" title="${pend ? 'รอส่งขึ้น Google Sheets' : 'ส่งขึ้น Google Sheets แล้ว'}">
          <svg class="ic"><use href="#${pend ? 'i-clock' : 'i-check'}"/></svg>
        </span>
      </div>`;
  }).join('');
}

/* ---------- CSV export ---------- */
$('#btnExportCsv').addEventListener('click', () => {
  const l = LS.get(todayKey(), []).filter((x) => !x.out && !String(x.id).endsWith('-out')).slice().reverse();
  if (!l.length) {
    toast('ยังไม่มีข้อมูลของวันนี้ให้ส่งออก', 'bad');
    return;
  }
  const cols = ['วันที่', 'เวลาเข้า', 'เวลาออก', 'ระยะเวลา (นาที)', 'เลขประจำตัว', 'ชื่อ-สกุล', 'ชั้น', 'ประเภท', 'อาการ', 'ยาที่ได้รับ', 'อุณหภูมิ (°C)', 'ความดัน (mmHg)', 'การส่งต่อ/แจ้ง', 'หมายเหตุ', 'ผู้บันทึก'];
  const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [cols.map(csvCell).join(',')];
  for (const x of l) {
    const r = x.raw || {};
    rows.push([
      r.date || dateStr(),
      r.timeIn || x.t,
      r.timeOut || '',
      r.duration ?? '',
      r.code || x.code,
      r.name || x.name,
      r.room || x.room,
      r.type || x.text,
      r.symptom || '',
      r.medicine || '',
      r.temp || '',
      r.bp || '',
      r.referral || '',
      r.note || '',
      r.staff || cfg.staff || '',
    ].map(csvCell).join(','));
  }
  const blob = new Blob([`\uFEFF${rows.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `ห้องพยาบาล-นิคมวิทยา-${dateStr()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('ดาวน์โหลดไฟล์ CSV เรียบร้อย', 'ok');
});

/* ---------- Google Sheets offline-resilient queue ---------- */
function enqueue(item) {
  const q = LS.get('nr_queue', []);
  q.push(item);
  LS.set('nr_queue', q);
  renderToday();
  flushQueue();
}

let flushing = false;
function setBadge(text, kind, icon = 'i-cloud') {
  const b = $('#syncBadge');
  setUseIcon(b, icon);
  $('span', b).textContent = text;
  b.className = `sync ${kind}`;
}

function updateQueueInfo() {
  const n = LS.get('nr_queue', []).length;
  if (!cfg.url) setBadge('ยังไม่เชื่อมชีต', 'bad', 'i-cloud-off');
  else if (!navigator.onLine) setBadge(`ออฟไลน์ (${n})`, 'warn', 'i-cloud-off');
  else if (n) setBadge(`รอส่ง ${n}`, 'warn', 'i-refresh');
  else setBadge('ซิงก์แล้ว', 'ok', 'i-cloud');
}

async function flushQueue() {
  updateQueueInfo();
  if (flushing || !cfg.url || !navigator.onLine) return;
  const q = LS.get('nr_queue', []);
  if (!q.length) return;
  flushing = true;
  setBadge(`กำลังส่ง ${q.length}…`, 'warn', 'i-refresh');
  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ batch: q }),
    });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || 'sync_error');
    const sent = new Set(q.map((x) => `${x.id}:${x.action}`));
    LS.set('nr_queue', LS.get('nr_queue', []).filter((x) => !sent.has(`${x.id}:${x.action}`)));
  } catch (e) {
    console.warn('sync failed', e);
    setBadge('ส่งไม่สำเร็จ', 'bad', 'i-alert');
    flushing = false;
    renderToday();
    return;
  }
  flushing = false;
  updateQueueInfo();
  renderToday();
}

async function syncOpenFromSheet() {
  if (!cfg.url || !navigator.onLine) return;
  try {
    const j = await (await fetch(`${cfg.url}?action=open`)).json();
    if (!j.ok || !Array.isArray(j.open)) return;
    const o = getOpen();
    let changed = false;
    for (const r of j.open) {
      if (!o[r.id]) {
        const [h, m] = String(r.timeIn || '08:00').split(':').map(Number);
        const start = new Date(`${r.date}T${String(h || 0).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}:00+07:00`).getTime();
        o[r.id] = {
          id: r.id,
          code: r.code,
          name: r.name,
          room: r.room,
          timeIn: r.timeIn,
          date: r.date,
          startMs: Number.isFinite(start) ? start : Date.now(),
          symptom: r.symptom,
        };
        changed = true;
      }
    }
    if (changed) {
      setOpen(o);
      renderRest();
    }
  } catch (e) {
    console.warn(e);
  }
}

$('#syncBadge').addEventListener('click', () => {
  if (!cfg.url) openSettings();
  else {
    flushQueue();
    syncOpenFromSheet();
    toast('กำลังซิงก์ข้อมูลกับ Google Sheets', '');
  }
});
$('#btnRetry').addEventListener('click', () => {
  if (!cfg.url) {
    openSettings();
    return;
  }
  flushQueue();
  syncOpenFromSheet();
  toast('กำลังซิงก์ข้อมูลอีกครั้ง', '');
});

/* ---------- Instant manual search ---------- */
let searchIdx = -1;
function renderSearch() {
  const raw = $('#search').value;
  $('#btnSearchClear').classList.toggle('hidden', !raw.length);
  const q = raw.trim().toLowerCase();
  const box = $('#searchResults');
  if (!q) {
    box.classList.add('hidden');
    searchIdx = -1;
    return;
  }
  const hits = [];
  for (let i = 0; i < students.length && hits.length < 10; i++) {
    if (students[i]._q.includes(q)) hits.push(students[i]);
  }
  searchIdx = hits.length ? 0 : -1;
  box.innerHTML = hits.length
    ? hits.map((s, idx) => `
      <button type="button" class="sr-item ${idx === 0 ? 'active' : ''}" role="option" data-code="${esc(s.code)}">
        <img src="${s.photo}" alt="" width="42" height="42" loading="lazy">
        <div><b>${esc(s.name)}</b><span class="muted sm">รหัส ${esc(s.code)} · ม.6/${s.room} เลขที่ ${s.no}</span></div>
      </button>`).join('')
    : '<div class="sr-empty">ไม่พบรายชื่อที่ค้นหา</div>';
  box.classList.remove('hidden');

  $$('[data-code]', box).forEach((el) => {
    el.addEventListener('click', () => pickFromSearch(el.dataset.code));
  });
}

function pickFromSearch(code) {
  const s = byCode.get(code);
  if (!s) return;
  $('#search').value = '';
  $('#search').blur();
  $('#btnSearchClear').classList.add('hidden');
  $('#searchResults').classList.add('hidden');
  selectStudent(s, { method: 'ค้นหาชื่อ' });
}

$('#search').addEventListener('input', renderSearch);
$('#search').addEventListener('focus', () => {
  if ($('#search').value.trim()) renderSearch();
});
$('#search').addEventListener('keydown', (e) => {
  const items = $$('#searchResults .sr-item');
  if (!items.length) return;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    searchIdx = (searchIdx + 1) % items.length;
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    searchIdx = (searchIdx - 1 + items.length) % items.length;
  } else if (e.key === 'Enter' && searchIdx >= 0) {
    e.preventDefault();
    pickFromSearch(items[searchIdx].dataset.code);
    return;
  } else if (e.key === 'Escape') {
    $('#searchResults').classList.add('hidden');
    return;
  } else {
    return;
  }
  items.forEach((el, i) => el.classList.toggle('active', i === searchIdx));
  items[searchIdx]?.scrollIntoView({ block: 'nearest' });
});

$('#btnSearchClear').addEventListener('click', () => {
  $('#search').value = '';
  $('#btnSearchClear').classList.add('hidden');
  $('#searchResults').classList.add('hidden');
  $('#search').focus();
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('#searchWrap')) $('#searchResults').classList.add('hidden');
});

/* ---------- Settings dialog ---------- */
const dlg = $('#settings');
function openSettings() {
  $('#cfgUrl').value = cfg.url;
  $('#cfgStaff').value = cfg.staff;
  $('#cfgThr').value = cfg.thr;
  $('#thrVal').textContent = Number(cfg.thr).toFixed(2);
  $('#cfgSound').checked = Boolean(cfg.sound);
  $('#cfgLite').checked = Boolean(cfg.lite);
  $('#testMsg').textContent = '';
  dlg.showModal();
}

$('#btnSettings').addEventListener('click', openSettings);
$('#cfgThr').addEventListener('input', () => {
  $('#thrVal').textContent = Number($('#cfgThr').value).toFixed(2);
});

$('#btnSaveCfg').addEventListener('click', async () => {
  const prevLite = cfg.lite;
  cfg.url = $('#cfgUrl').value.trim();
  cfg.staff = $('#cfgStaff').value.trim();
  cfg.thr = +$('#cfgThr').value;
  cfg.sound = $('#cfgSound').checked;
  cfg.lite = $('#cfgLite').checked;
  LS.set('nr_cfg', cfg);
  updateQueueInfo();
  flushQueue();
  syncOpenFromSheet();
  if (prevLite !== cfg.lite && cameraReady) {
    try { await startCamera(); } catch { /* ignore */ }
  }
  toast('บันทึกการตั้งค่าเรียบร้อย', 'ok');
});

$('#btnTest').addEventListener('click', async () => {
  const m = $('#testMsg');
  const url = $('#cfgUrl').value.trim();
  if (!url) {
    m.className = 'msg';
    m.textContent = 'กรุณาวาง URL ก่อนทดสอบ';
    return;
  }
  m.className = 'msg ok';
  m.textContent = 'กำลังทดสอบ…';
  try {
    const j = await (await fetch(url)).json();
    if (!j.ok) throw new Error();
    m.className = 'msg ok';
    m.textContent = `เชื่อมต่อสำเร็จ: ${j.sheet}`;
  } catch {
    m.className = 'msg';
    m.textContent = 'เชื่อมต่อไม่ได้ โปรดตรวจ URL และสิทธิ์ Anyone';
  }
});

$('#btnLogout').addEventListener('click', () => {
  localStorage.removeItem('nr_pin');
  location.reload();
});
