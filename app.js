/* ---------- Lazy-loaded heavy AI & QR libraries (independent multi-core parallel boot) ---------- */
let faceapi = null;
let ort = null;
let faceApiPromise = null;
let ortPromise = null;
let qrLibPromise = null;

function ensureFaceApi() {
  if (faceapi) return Promise.resolve(faceapi);
  if (!faceApiPromise) {
    faceApiPromise = import('./lib/face-api.esm.js').then((fa) => {
      faceapi = fa;
      return fa;
    }).catch((err) => {
      faceApiPromise = null;
      throw err;
    });
  }
  return faceApiPromise;
}

function ensureOrt() {
  if (ort) return Promise.resolve(ort);
  if (!ortPromise) {
    ortPromise = import('./lib/ort/ort.wasm.min.mjs').then((ortMod) => {
      ort = ortMod;
      ort.env.wasm.wasmPaths = new URL('./lib/ort/', window.location.href).href;
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.simd = true;
      // Run 15MB WASM compile & ArcFace inference on a dedicated background Web Worker CPU core!
      ort.env.wasm.proxy = typeof Worker === 'function';
      return ortMod;
    }).catch((err) => {
      ortPromise = null;
      throw err;
    });
  }
  return ortPromise;
}

function getQrLib() {
  if (!qrLibPromise) {
    qrLibPromise = import('./lib/qrcode.mjs').then((m) => m.default || m).catch((err) => {
      qrLibPromise = null;
      throw err;
    });
  }
  return qrLibPromise;
}

/* ---------- PWA service worker (bypass 10-min HTTP cache on sw.js; auto-apply new version cleanly once when idle) ---------- */
const APP_VERSION = 'v51';
if ('serviceWorker' in navigator) {
  let hadSwController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadSwController) { hadSwController = true; return; }
    if (sessionStorage.getItem('nr_sw_reloaded') === APP_VERSION) return;
    const busy = Boolean(typeof locked !== 'undefined' && locked)
      || Boolean(document.querySelector('dialog[open]'));
    if (!busy) {
      sessionStorage.setItem('nr_sw_reloaded', APP_VERSION);
      window.location.reload();
    }
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => { try { reg.update(); } catch { /* ignore */ } })
      .catch(() => {});
  });
}

/* ---------- DOM & time helpers ---------- */
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const TZ = 'Asia/Bangkok';
const AVATAR_FALLBACK = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#dbe7e5"/><circle cx="60" cy="46" r="22" fill="#8fb0aa"/><path d="M22 108c4-22 20-34 38-34s34 12 38 34" fill="#8fb0aa"/></svg>',
);
const AVATAR_LOADING_SVG = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="24" fill="#e6fbf6"/><circle cx="60" cy="64" r="34" fill="#ffffff" stroke="#5eead4" stroke-width="3"/><path d="M38 40l5-13c6-3 28-3 34 0l5 13z" fill="#ffffff" stroke="#2dd4bf" stroke-width="2.6" stroke-linejoin="round"/><path d="M58 29h4v3h3v4h-3v3h-4v-3h-3v-4h3z" fill="#fb7185"/><ellipse cx="42" cy="70" rx="5" ry="3" fill="#fda4af" opacity=".8"/><ellipse cx="78" cy="70" rx="5" ry="3" fill="#fda4af" opacity=".8"/><circle cx="48" cy="63" r="3.8" fill="#0f3d39"/><circle cx="46.8" cy="61.7" r="1.3" fill="#fff"/><circle cx="72" cy="63" r="3.8" fill="#0f3d39"/><circle cx="70.8" cy="61.7" r="1.3" fill="#fff"/><path d="M55 68c1.5 3.4 8.5 3.4 10 0" fill="none" stroke="#0f3d39" stroke-width="2.4" stroke-linecap="round"/></svg>',
);

const LS = {
  get: (k, d) => {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : JSON.parse(v);
    } catch { return d; }
  },
  set: (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* quota */ }
  },
};

const fmtDate = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtTime = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const fmtThaiDate = new Intl.DateTimeFormat('th-TH', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
const fmtThaiFull = new Intl.DateTimeFormat('th-TH', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' });
const dateStr = (d = new Date()) => fmtDate.format(d);
const timeStr = (d = new Date()) => fmtTime.format(d);
const thaiDate = (d = new Date()) => fmtThaiDate.format(d);
const thaiFullFromISO = (iso) => {
  if (!iso) return '-';
  const d = new Date(`${iso}T12:00:00+07:00`);
  return Number.isNaN(d.getTime()) ? iso : fmtThaiFull.format(d);
};
const daysAgoStr = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return dateStr(d);
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mins = (fromMs, toMs = Date.now()) => Math.max(0, Math.round((toMs - fromMs) / 60000));
const fmtDur = (m) => {
  if (m === '' || m == null || Number.isNaN(Number(m))) return '-';
  const n = Math.max(0, Math.round(Number(m)));
  return n >= 60 ? `${Math.floor(n / 60)} ชม. ${n % 60} น.` : `${n} นาที`;
};
const isMobileLayout = () => window.innerWidth < 1024;

function setUseIcon(el, id) {
  const use = el?.querySelector('use');
  if (use) use.setAttribute('href', `#${id}`);
}

let toastTimer;
function toast(msg, kind = '') {
  const t = $('#toast');
  setUseIcon(t, kind === 'bad' ? 'i-alert' : 'i-check');
  $('span', t).textContent = msg;
  t.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, 3100);
}

let audioCtx = null;
function feedback(ok = true) {
  if (!cfg.sound) return;
  try { if (navigator.vibrate) navigator.vibrate(ok ? 20 : [30, 35, 30]); } catch { /* ignore */ }
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(ok ? 760 : 320, now);
    if (ok) osc.frequency.exponentialRampToValueAtTime(1080, now + 0.08);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain); gain.connect(audioCtx.destination);
    osc.start(now); osc.stop(now + 0.15);
  } catch { /* ignore */ }
}

/* ---------- Defaults & persistent config ---------- */
const WOUND_TYPES = ['ล้างแผล', 'แผลสด', 'ทำแผล'];
const hasWoundType = (arr) => Array.isArray(arr) && arr.some((t) => WOUND_TYPES.includes(t));
const WOUND_AUTO_SUPPLIES = [
  'แอลกอฮอล์', 'ผ้าก๊อซ', 'น้ำเกลือ', 'สำลี', 'เบตาดีน', 'เทปติดแผล',
];
const LEGACY_SUPPLY_RENAME = {
  'แอลกอฮอล์เช็ดแผล': 'แอลกอฮอล์',
  'ผ้าก๊อซ / ผ้าพันแผล': 'ผ้าก๊อซ',
  'น้ำเกลือล้างแผล': 'น้ำเกลือ',
};
const DEFAULT_SYMPTOMS = [
  'ปวดศีรษะ', 'ปวดท้อง', 'ปวดประจำเดือน', 'มีไข้', 'เวียนศีรษะ',
  'หวัด / ไอ', 'ท้องเสีย', 'คลื่นไส้', 'แผลสด', 'ล้างแผล', 'แผลถลอก', 'บาดเจ็บจากกีฬา', 'ผื่นคัน',
];
const DEFAULT_MEDS = [
  'พาราเซตามอล 500 mg', 'ยาธาตุน้ำขาว', 'ผงเกลือแร่ ORS',
  'คลอเฟนิรามีน', 'บุสโคพาน', 'ยาแก้เมารถ', 'ยาหม่อง', 'ยาดม', 'เบตาดีน',
];
const DEFAULT_SUPPLIES = [
  'แอลกอฮอล์', 'ผ้าก๊อซ', 'น้ำเกลือ', 'สำลี', 'เบตาดีน', 'เทปติดแผล',
  'แมสก์ (หน้ากากอนามัย)', 'พลาสเตอร์ปิดแผล', 'แผ่นเจลลดไข้',
  'เจลประคบเย็น/ร้อน', 'ผ้าอนามัย',
];
const DEFAULT_STUDENT_USER = 'นักเรียน';
const DEFAULT_STUDENT_PASS = '12345678';
const DEFAULT_ACCOUNTS = [
  { id: 'admin-main', username: 'คุณครู', name: 'คุณครู / พยาบาลห้องพยาบาล', role: 'admin', pin: '888888' },
  { id: 'volunteer-yrs', username: 'ยรส', name: 'ยุวอาสา ยรส', role: 'volunteer', pin: '112233' },
];
function roleLabel(role) {
  if (role === 'admin') return 'คุณครู / พยาบาลแอดมิน';
  if (role === 'volunteer') return 'ยุวอาสา ยรส';
  return 'ครูเวร / เจ้าหน้าที่';
}

const LOCKED_SYNC_URL = 'https://script.google.com/macros/s/AKfycbzEpFnggEu7zMWWPIPipsYwvoyqmma8klb6r1xL2SdQ_1hyxvEMz9mGcrLpL6f1yWQRSg/exec';
const DEFAULT_SYNC_URL = LOCKED_SYNC_URL;
const cfg = Object.assign(
  {
    url: LOCKED_SYNC_URL,
    staff: '',
    studentUser: DEFAULT_STUDENT_USER,
    studentPass: DEFAULT_STUDENT_PASS,
    thr: 0.50,
    sound: true,
    lite: false,
    landmarks: true,
    highAcc: true,
    autoLearn: true,
    beds: 6,
    symptoms: [...DEFAULT_SYMPTOMS],
    meds: [...DEFAULT_MEDS],
    supplies: [...DEFAULT_SUPPLIES],
    settingsUpdatedAt: 0,
  },
  LS.get('nr_cfg', {}),
);
// Force-lock exclusively to the school's official Google Apps Script endpoint (migrates any old kvdb/custom URL)
if (cfg.url !== LOCKED_SYNC_URL) {
  cfg.url = LOCKED_SYNC_URL;
  LS.set('nr_cfg', cfg);
}
// Clean any legacy ?sync= query param from address bar without overriding the locked URL
(() => {
  try {
    const u = new URL(window.location.href);
    if (u.searchParams.has('sync')) {
      u.searchParams.delete('sync');
      window.history.replaceState({}, '', u.pathname + u.search + u.hash);
    }
  } catch { /* ignore */ }
})();
if (!Array.isArray(cfg.symptoms) || !cfg.symptoms.length) cfg.symptoms = [...DEFAULT_SYMPTOMS];
if (!Array.isArray(cfg.meds) || !cfg.meds.length) cfg.meds = [...DEFAULT_MEDS];
if (!Array.isArray(cfg.supplies) || !cfg.supplies.length) cfg.supplies = [...DEFAULT_SUPPLIES];

function ensureWoundCarePresets() {
  let changed = false;
  const nextSups = [];
  const seenSup = new Set();
  for (const raw of (Array.isArray(cfg.supplies) ? cfg.supplies : DEFAULT_SUPPLIES)) {
    const mapped = LEGACY_SUPPLY_RENAME[raw] || raw;
    if (mapped && !seenSup.has(mapped)) {
      seenSup.add(mapped);
      nextSups.push(mapped);
      if (mapped !== raw) changed = true;
    }
  }
  for (const req of WOUND_AUTO_SUPPLIES) {
    if (!seenSup.has(req)) {
      seenSup.add(req);
      nextSups.push(req);
      changed = true;
    }
  }
  cfg.supplies = nextSups;

  const symSet = new Set(Array.isArray(cfg.symptoms) ? cfg.symptoms : DEFAULT_SYMPTOMS);
  for (const ws of ['แผลสด', 'ล้างแผล']) {
    if (!symSet.has(ws)) {
      cfg.symptoms.push(ws);
      symSet.add(ws);
      changed = true;
    }
  }
  return changed;
}
if (ensureWoundCarePresets()) LS.set('nr_cfg', cfg);

if (!cfg.beds || cfg.beds < 1) cfg.beds = 6;
if (cfg.thr < 0.40 || cfg.thr > 0.60) cfg.thr = 0.50;
if (!cfg.studentUser) cfg.studentUser = DEFAULT_STUDENT_USER;
if (!cfg.studentPass) cfg.studentPass = DEFAULT_STUDENT_PASS;
if (cfg.staff === 'ยุวอาสา รสร') { cfg.staff = 'ยุวอาสา ยรส'; LS.set('nr_cfg', cfg); }
function saveCfg() { cfg.url = LOCKED_SYNC_URL; LS.set('nr_cfg', cfg); }

function getAccounts() {
  const list = LS.get('nr_accounts', null);
  let raw = Array.isArray(list) && list.length ? list : DEFAULT_ACCOUNTS.map((a) => ({ ...a }));
  let mutated = false;
  raw = raw.map((a) => {
    const next = { ...a, username: a.username || (a.id === 'admin-main' ? 'คุณครู' : a.name) };
    if (next.id === 'volunteer-rsr' || next.name === 'ยุวอาสา รสร') {
      next.id = 'volunteer-yrs';
      next.username = 'ยรส';
      next.name = 'ยุวอาสา ยรส';
      mutated = true;
    }
    return next;
  });
  // Auto-add default ยุวอาสา ยรส account once on existing devices upgrading from older versions
  if (!LS.get('nr_yrs_seeded', false)) {
    if (!raw.some((a) => a.role === 'volunteer' || a.id === 'volunteer-yrs')) {
      raw.push({ ...DEFAULT_ACCOUNTS[1] });
      mutated = true;
    }
    LS.set('nr_yrs_seeded', true);
  }
  if (mutated) LS.set('nr_accounts', raw);
  return raw;
}
function setAccounts(list) { LS.set('nr_accounts', list); }

/* ---------- Unified visit records store (+ legacy migration) ---------- */
function normalizeTime(t) {
  const s = String(t || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{1,2}):(\d{1,2})(?::\d{1,2})?$/);
  if (!m) return s;
  return `${m[1].padStart(2, '0')}:${m[2].padStart(2, '0')}`;
}
function unpackMedSupplies(rawMed, rawSup) {
  let med = String(rawMed || '').trim();
  let sup = String(rawSup || '').trim();
  const both = med.match(/^(.*?)\s*\|\s*เวชภัณฑ์:\s*(.+)$/);
  if (both) {
    med = both[1].trim();
    if (!sup) sup = both[2].trim();
  } else {
    const only = med.match(/^เวชภัณฑ์:\s*(.+)$/);
    if (only) {
      med = '';
      if (!sup) sup = only[1].trim();
    }
  }
  return { medicine: med, supplies: sup };
}
function packMedSupplies(rawMed, rawSup) {
  const { medicine, supplies } = unpackMedSupplies(rawMed, rawSup);
  if (medicine && supplies) return `${medicine} | เวชภัณฑ์: ${supplies}`;
  if (supplies) return `เวชภัณฑ์: ${supplies}`;
  return medicine;
}
function normalizeRecord(r) {
  if (!r || typeof r !== 'object') return r;
  const { medicine, supplies } = unpackMedSupplies(r.medicine, r.supplies);
  return {
    ...r,
    date: String(r.date || '').trim(),
    timeIn: normalizeTime(r.timeIn),
    timeOut: normalizeTime(r.timeOut),
    medicine,
    supplies,
  };
}
function recChronoKey(r) {
  const t = normalizeTime(r?.timeIn);
  const idTs = parseInt(String(r?.id || '').split('-')[0], 36);
  const tsPart = Number.isFinite(idTs) && idTs > 1e11 ? String(idTs).padStart(15, '0') : '000000000000000';
  return `${r?.date || ''} ${t} ${tsPart} ${r?.id || ''}`;
}
function getRecords() {
  let recs = LS.get('nr_records_v2', null);
  if (Array.isArray(recs)) return recs.map(normalizeRecord);
  // Migrate legacy per-day keys if any exist
  recs = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('nr_log_')) {
      const day = k.slice(7);
      const arr = LS.get(k, []);
      for (const item of arr) {
        if (item.out || String(item.id).endsWith('-out')) continue;
        const r = item.raw || {};
        recs.push(normalizeRecord({
          id: item.id,
          date: r.date || day,
          timeIn: r.timeIn || item.t || '',
          timeOut: r.timeOut || '',
          duration: r.duration ?? '',
          code: r.code || item.code || '',
          name: r.name || item.name || '',
          room: r.room || item.room || '',
          advisor: r.advisor || '',
          bed: r.bed || '',
          type: r.type || item.text || '',
          symptom: r.symptom || '',
          medicine: r.medicine || '',
          supplies: r.supplies || '',
          temp: r.temp || '',
          bp: r.bp || '',
          referral: r.referral || '',
          exitStatus: r.exitStatus || '',
          note: r.note || '',
          method: r.method || '',
          confidence: r.confidence ?? '',
          staff: r.staff || '',
        }));
      }
    }
  }
  recs.sort((a, b) => recChronoKey(b).localeCompare(recChronoKey(a)));
  LS.set('nr_records_v2', recs.slice(0, 1000));
  return recs;
}
function saveRecords(recs) {
  const clean = recs.map(normalizeRecord);
  clean.sort((a, b) => recChronoKey(b).localeCompare(recChronoKey(a)));
  LS.set('nr_records_v2', clean.slice(0, 1000));
  if (!window.__rtPulling) { try { rtBroadcast(['records', 'open']); } catch (_) {} }
}
function buildDailySeqMap(records = getRecords(), openMap = null) {
  const byId = new Map();
  for (const r of records) {
    if (r?.id) byId.set(r.id, r);
  }
  if (openMap && typeof openMap === 'object') {
    for (const o of Object.values(openMap)) {
      if (o?.id && !byId.has(o.id)) byId.set(o.id, o);
    }
  }
  const byDay = new Map();
  for (const r of byId.values()) {
    const d = r.date || '';
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(r);
  }
  const map = new Map();
  for (const list of byDay.values()) {
    list.sort((a, b) => recChronoKey(a).localeCompare(recChronoKey(b)));
    for (let i = 0; i < list.length; i++) map.set(list[i].id, i + 1);
  }
  return map;
}
function getVisitSeq(recOrId, records = getRecords()) {
  const id = typeof recOrId === 'string' ? recOrId : recOrId?.id;
  if (!id) return null;
  return buildDailySeqMap(records, getOpen()).get(id) || null;
}
function getNextTodaySeq() {
  const today = dateStr();
  const seen = new Set();
  for (const r of getRecords()) if (r?.id && r.date === today) seen.add(r.id);
  for (const o of Object.values(getOpen())) if (o?.id && o.date === today) seen.add(o.id);
  return seen.size + 1;
}

/* ---------- Student DB (InsightFace 106-pt + Multi-Zone ArcFace 512-d) ---------- */
const DIM = 512;
let baseStudents = [];
let arcMuFull = null;  // Float32Array(512)
let arcMuWide = null;  // Float32Array(512)
let arcMuUpper = null; // Float32Array(512)
let geoStats = null;   // { mu: number[18], std: number[18] }
let students = [];
let byCode = new Map();
let refRawData = new Float32Array(0);
let refCenteredData = new Float32Array(0);
let refStudentIdx = new Int32Array(0);
let wideRawData = new Float32Array(0);
let wideCenteredData = new Float32Array(0);
let wideRefStudentIdx = new Int32Array(0);
let upperRawData = new Float32Array(0);
let upperCenteredData = new Float32Array(0);
let upperRefStudentIdx = new Int32Array(0);
let fullStuMean = new Float32Array(0), fullStuStd = new Float32Array(0);
let wideStuMean = new Float32Array(0), wideStuStd = new Float32Array(0);
let upperStuMean = new Float32Array(0), upperStuStd = new Float32Array(0);
let fullCentroids = new Float32Array(0), wideCentroids = new Float32Array(0), upperCentroids = new Float32Array(0);
let fullHasVec = new Uint8Array(0), wideHasVec = new Uint8Array(0), upperHasVec = new Uint8Array(0);

function decodeVec512(v, normalize = true) {
  if (!v) return null;
  if (typeof v === 'string') {
    const bin = atob(v);
    if (bin.length !== DIM * 2) return null;
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const i16 = new Int16Array(u8.buffer);
    const out = new Float32Array(DIM);
    let n = 0;
    for (let i = 0; i < DIM; i++) { const x = i16[i] / 30000; out[i] = x; n += x * x; }
    if (normalize) {
      n = Math.sqrt(n) || 1;
      for (let i = 0; i < DIM; i++) out[i] /= n;
    }
    return out;
  }
  if (v instanceof Float32Array && v.length === DIM && v._normed) return v;
  if ((Array.isArray(v) || v instanceof Float32Array) && v.length === DIM) {
    const out = Float32Array.from(v);
    if (normalize) {
      let n = 0;
      for (let i = 0; i < DIM; i++) n += out[i] * out[i];
      n = Math.sqrt(n) || 1;
      for (let i = 0; i < DIM; i++) out[i] /= n;
    }
    return out;
  }
  return null;
}

function encodeVecQ16(vec) {
  const i16 = new Int16Array(DIM);
  for (let i = 0; i < DIM; i++) {
    const v = Math.round(vec[i] * 30000);
    i16[i] = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
  }
  const u8 = new Uint8Array(i16.buffer);
  let bin = '';
  for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
  return btoa(bin);
}

function centerVec512(vec, mu) {
  const out = new Float32Array(DIM);
  let n = 0;
  if (mu) {
    for (let i = 0; i < DIM; i++) { const x = vec[i] - mu[i]; out[i] = x; n += x * x; }
  } else {
    for (let i = 0; i < DIM; i++) { const x = vec[i]; out[i] = x; n += x * x; }
  }
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < DIM; i++) out[i] /= n;
  return out;
}

function computeCohortTNorm(centroids, hasVec, count) {
  const mean = new Float32Array(count);
  const std = new Float32Array(count);
  std.fill(0.08);
  const active = [];
  for (let i = 0; i < count; i++) if (hasVec[i]) active.push(i);
  const mLen = active.length;
  if (mLen < 3) return { mean, std };

  // For large school-wide rosters (>240 students), use a deterministic stratified 200-student impostor cohort
  // across all grades — statistically identical (<0.002 std diff) and ~12x faster (<60ms on mobile!)
  if (mLen > 240) {
    const sampleSize = 200;
    const step = mLen / sampleSize;
    const cohort = new Int32Array(sampleSize);
    for (let s = 0; s < sampleSize; s++) cohort[s] = active[Math.floor(s * step)];
    for (let a = 0; a < mLen; a++) {
      const idx = active[a];
      const bi = idx * DIM;
      let sum = 0;
      let sum2 = 0;
      let cnt = 0;
      for (let s = 0; s < sampleSize; s++) {
        const jIdx = cohort[s];
        if (jIdx === idx) continue;
        const bj = jIdx * DIM;
        let dot = 0;
        for (let k = 0; k < DIM; k += 4) {
          dot += centroids[bi + k] * centroids[bj + k]
            + centroids[bi + k + 1] * centroids[bj + k + 1]
            + centroids[bi + k + 2] * centroids[bj + k + 2]
            + centroids[bi + k + 3] * centroids[bj + k + 3];
        }
        sum += dot;
        sum2 += dot * dot;
        cnt++;
      }
      const m = sum / (cnt || 1);
      mean[idx] = m;
      std[idx] = Math.sqrt(Math.max(0.0016, sum2 / (cnt || 1) - m * m));
    }
    return { mean, std };
  }

  const sums = new Float64Array(mLen);
  const sum2s = new Float64Array(mLen);
  for (let a = 0; a < mLen; a++) {
    const bi = active[a] * DIM;
    for (let b = a + 1; b < mLen; b++) {
      const bj = active[b] * DIM;
      let dot = 0;
      for (let k = 0; k < DIM; k += 4) {
        dot += centroids[bi + k] * centroids[bj + k]
          + centroids[bi + k + 1] * centroids[bj + k + 1]
          + centroids[bi + k + 2] * centroids[bj + k + 2]
          + centroids[bi + k + 3] * centroids[bj + k + 3];
      }
      const d2 = dot * dot;
      sums[a] += dot; sum2s[a] += d2;
      sums[b] += dot; sum2s[b] += d2;
    }
  }
  const n = mLen - 1;
  for (let a = 0; a < mLen; a++) {
    const i = active[a];
    const m = sums[a] / n;
    mean[i] = m;
    std[i] = Math.sqrt(Math.max(0.0016, sum2s[a] / n - m * m));
  }
  return { mean, std };
}

function getCustomStudents() { return LS.get('nr_custom_students', {}); }
function setCustomStudents(map) { LS.set('nr_custom_students', map); }

function normalizeRoom(r) {
  if (r == null || r === '') return '';
  const s = String(r).trim();
  return /^\d+$/.test(s) ? `ม.6/${s}` : s;
}

function filterValid512(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((v) => (
    (Array.isArray(v) && v.length === DIM)
    || (typeof v === 'string' && v.length >= 1360)
    || (v instanceof Float32Array && v.length === DIM)
  ));
}

function serializeVecsQ16(list) {
  return filterValid512(list).map((v) => (typeof v === 'string' ? v : encodeVecQ16(v)));
}

let avatarRawBuf = null;
let avatarSlices = null; // Int32Array [off0, len0, off1, len1, ...]
let avatarObjectUrls = [];
const TH_COLLATOR = new Intl.Collator('th', { numeric: true });

function getBaseAvatarBlobUrl(baseIdx) {
  if (!avatarRawBuf || !avatarSlices || baseIdx == null || baseIdx < 0) return '';
  const baseSt = baseStudents[baseIdx];
  if (baseSt?.photo) return baseSt.photo;
  const off = avatarSlices[baseIdx * 2];
  const len = avatarSlices[baseIdx * 2 + 1];
  if (!len) return '';
  const url = URL.createObjectURL(new Blob([new Uint8Array(avatarRawBuf, off, len)], { type: 'image/jpeg' }));
  avatarObjectUrls.push(url);
  if (baseSt) baseSt.photo = url;
  return url;
}

function avatarUrlOf(s) {
  if (!s) return avatarsReady ? AVATAR_FALLBACK : AVATAR_LOADING_SVG;
  if (s.photo) return s.photo;
  if (avatarsReady && s._baseIdx != null) {
    const url = getBaseAvatarBlobUrl(s._baseIdx);
    if (url) {
      s.photo = url;
      return url;
    }
  }
  if (!avatarsReady && (s._nf || s._baseIdx != null)) return AVATAR_LOADING_SVG;
  return AVATAR_FALLBACK;
}

function getBaseAvatarDataUrl(baseIdx) {
  if (!avatarRawBuf || !avatarSlices || baseIdx == null || baseIdx < 0) return '';
  const off = avatarSlices[baseIdx * 2];
  const len = avatarSlices[baseIdx * 2 + 1];
  if (!len) return '';
  const bytes = new Uint8Array(avatarRawBuf, off, len);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return 'data:image/jpeg;base64,' + btoa(bin);
}

function persistPhotoOf(s) {
  if (!s) return '';
  if (s.photo && !s.photo.startsWith('blob:')) return s.photo;
  if (s._baseIdx != null) return getBaseAvatarDataUrl(s._baseIdx);
  return '';
}

const STAFF_CATEGORY = 'ครู / บุคลากร';
const STAFF_ROOM_ORDER = [
  'ผู้บริหาร',
  'ครู / ภาษาไทย',
  'ครู / คณิตศาสตร์',
  'ครู / วิทยาศาสตร์และเทคโนโลยี',
  'ครู / ศูนย์เทคโนโลยีสารสนเทศ',
  'ครู / การงานอาชีพ',
  'ครู / ศิลปะ',
  'ครู / สังคมศึกษาฯ',
  'ครู / ภาษาต่างประเทศ',
  'ครู / สุขศึกษาและพลศึกษา',
  'ครู / กิจกรรมพัฒนาผู้เรียน',
  'เจ้าหน้าที่ธุรการ',
  'ลูกจ้างชั่วคราว',
];
function isStaffRoom(room) {
  return /^(ครู|บุคลากร|อาจารย์|ผู้บริหาร|ฝ่ายบริหาร|เจ้าหน้าที่|ลูกจ้าง|พนักงาน|นักการ)/.test(String(room || '').trim());
}
function staffTypeBadge(room) {
  const r = String(room || '').trim();
  if (!isStaffRoom(r)) return '';
  if (/^(ผู้บริหาร|ฝ่ายบริหาร)/.test(r)) return '<span class="tag pri">ผู้บริหาร</span>';
  if (/^เจ้าหน้าที่/.test(r)) return '<span class="tag info">เจ้าหน้าที่</span>';
  if (/^(ลูกจ้าง|พนักงาน|นักการ)/.test(r)) return '<span class="tag warn">ลูกจ้างชั่วคราว</span>';
  return '<span class="tag info">ครู</span>';
}

const NAME_PREFIXES = [
  'ว่าที่ร้อยตรีหญิง', 'ว่าที่ร้อยตรี', 'ว่าที่ ร.ต.หญิง', 'ว่าที่ ร.ต.',
  'รอง ผอ.', 'นางสาว', 'เด็กชาย', 'เด็กหญิง', 'Miss.', 'Miss', 'Ms.', 'Mr.', 'นาย', 'นาง', 'ครู', 'ผอ.',
];
const TH_COMBINING_RE = /^[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\u0300-\u036F]$/;

function splitVisualCols(str) {
  const cols = [];
  for (const ch of String(str || '')) {
    if (/\s/.test(ch)) continue;
    if (TH_COMBINING_RE.test(ch) && cols.length > 0) cols[cols.length - 1] += ch;
    else cols.push(ch);
  }
  return cols;
}

function maskSurnamePart(last) {
  const trimmed = String(last || '').trim();
  if (!trimmed || /xxx$/i.test(trimmed)) return trimmed;
  if (/^ณ\s+\S+/.test(trimmed)) return `ณ ${maskSurnamePart(trimmed.replace(/^ณ\s+/, ''))}`;
  const cols = splitVisualCols(trimmed);
  if (!cols.length) return trimmed;
  if (cols.length <= 2) return `${cols[0]}xxx`;
  return `${cols.slice(0, 2).join('')}xxx`;
}

function censorName(fullName, stripPrefix = false) {
  const txt = String(fullName || '').trim();
  if (!txt) return '';
  let prefix = '';
  let rest = txt;
  let hadSpace = false;
  for (const p of NAME_PREFIXES) {
    if (txt.startsWith(p)) {
      prefix = p;
      const rawRest = txt.slice(p.length);
      hadSpace = /^\s+/.test(rawRest);
      rest = rawRest.trim();
      break;
    }
  }
  const parts = rest.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return stripPrefix ? (rest || txt) : txt;
  const isLatin = /^[A-Za-z]/.test(prefix || parts[0]);
  const first = (isLatin && parts.length >= 3) ? parts.slice(0, -1).join(' ') : parts[0];
  const last = (isLatin && parts.length >= 3) ? parts[parts.length - 1] : parts.slice(1).join(' ');
  const maskedBody = `${first} ${maskSurnamePart(last)}`;
  if (stripPrefix || !prefix) return maskedBody;
  const joiner = (hadSpace || /^[A-Za-z]/.test(prefix)) ? ' ' : '';
  return `${prefix}${joiner}${maskedBody}`;
}

function censorShortName(fullName) {
  return censorName(fullName, true);
}

function censorAdvisor(adv, room) {
  const txt = String(adv || '').trim();
  if (!txt || isStaffRoom(room)) return txt;
  return txt.split(/\s+และ\s*/).map((part) => censorName(part)).join(' และ');
}

let lastAdminFilterSig = '';
let adminStudentsDirty = true;

function rebuildStudentIndex(cachedCohort = null) {
  const custom = getCustomStudents();
  const merged = new Map();

  for (const s of baseStudents) {
    const room = s._normRoom || (s._normRoom = normalizeRoom(s.room));
    if (!s._masked) s._masked = censorName(s.name);
    if (!s._short) s._short = censorShortName(s.name);
    if (!s._q) s._q = `${s.code} ${s.name} ${room} ${room.replace(/^ม\./, '')} ${s.advisor || ''}`.toLowerCase();
    merged.set(s.code, {
      ...s,
      room,
      advisor: s.advisor || '',
      allergy: s.allergy || '',
      chronic: s.chronic || '',
      phone: s.phone || '',
      d: s.d,
      w: s.w,
      u: s.u,
      g: Array.isArray(s.g) ? s.g : null,
      custom: false,
    });
  }

  for (const [code, ov] of Object.entries(custom)) {
    if (ov._deleted) {
      merged.delete(code);
      continue;
    }
    const prev = merged.get(code) || {};
    const ovD = filterValid512(ov.d);
    const ovW = filterValid512(ov.w);
    const ovU = filterValid512(ov.u);
    const ovName = String(ov.name || '').trim();
    const useBaseName = Boolean(prev.name && (!ovName || /^นักเรียน\s+ม\./.test(ovName)));
    const cleanOvPhoto = (ov.photo && !String(ov.photo).startsWith('blob:')) ? ov.photo : '';
    const finalName = useBaseName ? prev.name : (ovName || prev.name || '');
    const finalRoom = normalizeRoom(ov.room || prev.room);
    const finalAdvisor = ov.advisor || prev.advisor || '';
    const finalCode = String(ov.code || code);
    merged.set(code, {
      ...prev,
      ...ov,
      code: finalCode,
      name: finalName,
      room: finalRoom,
      advisor: finalAdvisor,
      allergy: ov.allergy ?? prev.allergy ?? '',
      chronic: ov.chronic ?? prev.chronic ?? '',
      phone: ov.phone ?? prev.phone ?? '',
      photo: cleanOvPhoto || prev.photo || '',
      d: ovD.length ? ovD : (prev.d || []),
      w: ovW.length ? ovW : (prev.w || []),
      u: ovU.length ? ovU : (prev.u || []),
      g: ov.g !== undefined ? ov.g : (prev.g || null),
      _masked: censorName(finalName),
      _short: censorShortName(finalName),
      _q: `${finalCode} ${finalName} ${finalRoom} ${finalRoom.replace(/^ม\./, '')} ${finalAdvisor}`.toLowerCase(),
      custom: true,
      base: Boolean(prev.code),
    });
  }

  // Pre-rank unique rooms (~70 rooms) once so 2,432-element sort uses pure integer math (<1.5ms vs 130ms!)
  const allVals = [...merged.values()];
  const uniqRooms = [...new Set(allVals.map((s) => s.room))];
  uniqRooms.sort((ra, rb) => {
    const sa = isStaffRoom(ra) ? 1 : 0;
    const sb = isStaffRoom(rb) ? 1 : 0;
    if (sa !== sb) return sa - sb;
    if (sa === 1) {
      const ia = STAFF_ROOM_ORDER.indexOf(ra);
      const ib = STAFF_ROOM_ORDER.indexOf(rb);
      if (ia !== ib && (ia !== -1 || ib !== -1)) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    }
    return TH_COLLATOR.compare(ra, rb);
  });
  const roomRank = new Map();
  for (let i = 0; i < uniqRooms.length; i++) roomRank.set(uniqRooms[i], i);

  students = allVals.sort((a, b) => (
    (roomRank.get(a.room) - roomRank.get(b.room))
    || ((Number(a.no) || 999) - (Number(b.no) || 999))
    || (a._baseIdx != null && b._baseIdx != null ? a._baseIdx - b._baseIdx : TH_COLLATOR.compare(a.code, b.code))
  ));

  byCode = new Map();
  let totalVecs = 0;
  let totalWide = 0;
  let totalUpper = 0;
  for (let i = 0; i < students.length; i++) {
    const s = students[i];
    byCode.set(s.code, s);
    totalVecs += s.d.length;
    totalWide += s.w.length;
    totalUpper += s.u.length;
  }
  adminStudentsDirty = true;

  // Skip allocating 15 MB of zeroed TypedArrays on Stage 1 & Stage 2 before vectors arrive!
  if (totalVecs === 0) {
    refRawData = new Float32Array(0);
    refCenteredData = new Float32Array(0);
    refStudentIdx = new Int32Array(0);
    wideRawData = new Float32Array(0);
    wideCenteredData = new Float32Array(0);
    wideRefStudentIdx = new Int32Array(0);
    upperRawData = new Float32Array(0);
    upperCenteredData = new Float32Array(0);
    upperRefStudentIdx = new Int32Array(0);
    return;
  }

  const N = students.length;
  refRawData = new Float32Array(totalVecs * DIM);
  refCenteredData = new Float32Array(totalVecs * DIM);
  refStudentIdx = new Int32Array(totalVecs);
  wideRawData = new Float32Array(totalWide * DIM);
  wideCenteredData = new Float32Array(totalWide * DIM);
  wideRefStudentIdx = new Int32Array(totalWide);
  upperRawData = new Float32Array(totalUpper * DIM);
  upperCenteredData = new Float32Array(totalUpper * DIM);
  upperRefStudentIdx = new Int32Array(totalUpper);
  fullCentroids = new Float32Array(N * DIM);
  wideCentroids = new Float32Array(N * DIM);
  upperCentroids = new Float32Array(N * DIM);
  fullHasVec = new Uint8Array(N);
  wideHasVec = new Uint8Array(N);
  upperHasVec = new Uint8Array(N);

  let k = 0, wk = 0, uk = 0;
  for (let i = 0; i < N; i++) {
    const fSum = new Float32Array(DIM);
    let fCnt = 0;
    for (const rawV of students[i].d) {
      const vec = decodeVec512(rawV);
      if (vec) {
        refRawData.set(vec, k * DIM);
        const cv = centerVec512(vec, arcMuFull);
        refCenteredData.set(cv, k * DIM);
        for (let j = 0; j < DIM; j++) fSum[j] += cv[j];
        refStudentIdx[k] = i;
        k++; fCnt++;
      }
    }
    if (fCnt) {
      let n = 0;
      for (let j = 0; j < DIM; j++) n += fSum[j] * fSum[j];
      n = Math.sqrt(n) || 1;
      for (let j = 0; j < DIM; j++) fullCentroids[i * DIM + j] = fSum[j] / n;
      fullHasVec[i] = 1;
    }

    const wSum = new Float32Array(DIM);
    let wCnt = 0;
    for (const rawV of students[i].w) {
      const vec = decodeVec512(rawV);
      if (vec) {
        wideRawData.set(vec, wk * DIM);
        const cv = centerVec512(vec, arcMuWide);
        wideCenteredData.set(cv, wk * DIM);
        for (let j = 0; j < DIM; j++) wSum[j] += cv[j];
        wideRefStudentIdx[wk] = i;
        wk++; wCnt++;
      }
    }
    if (wCnt) {
      let n = 0;
      for (let j = 0; j < DIM; j++) n += wSum[j] * wSum[j];
      n = Math.sqrt(n) || 1;
      for (let j = 0; j < DIM; j++) wideCentroids[i * DIM + j] = wSum[j] / n;
      wideHasVec[i] = 1;
    }

    const uSum = new Float32Array(DIM);
    let uCnt = 0;
    for (const rawV of students[i].u) {
      const vec = decodeVec512(rawV);
      if (vec) {
        upperRawData.set(vec, uk * DIM);
        const cv = centerVec512(vec, arcMuUpper);
        upperCenteredData.set(cv, uk * DIM);
        for (let j = 0; j < DIM; j++) uSum[j] += cv[j];
        upperRefStudentIdx[uk] = i;
        uk++; uCnt++;
      }
    }
    if (uCnt) {
      let n = 0;
      for (let j = 0; j < DIM; j++) n += uSum[j] * uSum[j];
      n = Math.sqrt(n) || 1;
      for (let j = 0; j < DIM; j++) upperCentroids[i * DIM + j] = uSum[j] / n;
      upperHasVec[i] = 1;
    }
  }
  refStudentIdx = refStudentIdx.subarray(0, k);
  wideRefStudentIdx = wideRefStudentIdx.subarray(0, wk);
  upperRefStudentIdx = upperRefStudentIdx.subarray(0, uk);

  if (!dbReady || k === 0) return;

  const cohortKey = `${currentDbSig}|${N}|${k}|${wk}|${uk}|${Object.keys(custom).length}`;
  if (
    cachedCohort
    && cachedCohort.key === cohortKey
    && cachedCohort.fullStuMean?.length === N
    && cachedCohort.wideStuMean?.length === N
    && cachedCohort.upperStuMean?.length === N
  ) {
    fullStuMean = cachedCohort.fullStuMean; fullStuStd = cachedCohort.fullStuStd;
    wideStuMean = cachedCohort.wideStuMean; wideStuStd = cachedCohort.wideStuStd;
    upperStuMean = cachedCohort.upperStuMean; upperStuStd = cachedCohort.upperStuStd;
    return;
  }

  const ft = computeCohortTNorm(fullCentroids, fullHasVec, N);
  fullStuMean = ft.mean; fullStuStd = ft.std;
  const wt = computeCohortTNorm(wideCentroids, wideHasVec, N);
  wideStuMean = wt.mean; wideStuStd = wt.std;
  const ut = computeCohortTNorm(upperCentroids, upperHasVec, N);
  upperStuMean = ut.mean; upperStuStd = ut.std;

  if (currentDbSig && N > 0) {
    fastIdbSet(COHORT_IDB_KEY, {
      key: cohortKey,
      fullStuMean, fullStuStd,
      wideStuMean, wideStuStd,
      upperStuMean, upperStuStd,
    });
  }
}

/* ---------- App runtime state ---------- */
let activeTab = 'scan';
let deskMode = 'home';
let locked = null;
let lockedInfo = null;
let scanning = true;
let facing = 'user';
let stream = null;
let modelsReady = false;
let detectorReady = false;
let cameraReady = false;
let ssdNetReady = false;
let tinyNetReady = false;
let exprNetReady = false;
let tfBackendMode = 'webgl';
const isTouchMobile = () => (window.matchMedia?.('(pointer: coarse)')?.matches || navigator.maxTouchPoints > 0 || window.innerWidth < 820);
let runtimeLiteDetector = isTouchMobile();
let slowDetStreak = 0;
let emptyBrightFrames = 0;
let detCycle = 0;
let scanLoopStarted = false;
let adminSession = null; // { id, name, role }
const cooldown = new Map();
let candidate = { code: null, n: 0 };
let prevDesc = null;
let prevWideDesc = null;
let prevUpperDesc = null;
let prevCenter = null;
let emptyFrames = 0;
let arcSess = null;
let lm106Sess = null;
let bgEnhanceStarted = false;

function isInAppBrowser() {
  const ua = navigator.userAgent || '';
  return /Line\/|FBAN|FBAV|FB_IAB|Instagram|MicroMessenger|BytedanceWebview|TikTok|; wv\)/i.test(ua);
}

let tfCpuSwitching = null;
async function switchTfToCpu(reason = '') {
  if (tfBackendMode === 'cpu' || !faceapi) return true;
  if (tfCpuSwitching) return tfCpuSwitching;
  tfCpuSwitching = (async () => {
    try {
      const tf = faceapi.tf;
      if (tf && typeof tf.setBackend === 'function') {
        await tf.setBackend('cpu');
        await tf.ready();
        tfBackendMode = 'cpu';
        runtimeLiteDetector = true;
        console.warn('Switched TF.js backend to CPU:', reason);
        return true;
      }
    } catch (e) {
      console.warn('CPU backend fallback failed:', e);
    } finally {
      tfCpuSwitching = null;
    }
    return false;
  })();
  return tfCpuSwitching;
}

async function ensureHealthyTfBackend() {
  try {
    const tf = faceapi?.tf;
    if (!tf) return;
    await tf.ready();
    tfBackendMode = tf.getBackend ? tf.getBackend() : 'webgl';
    const val = tf.tidy(() => {
      const a = tf.tensor2d([[1, 2]], [1, 2]);
      const b = tf.tensor2d([[3], [4]], [2, 1]);
      return a.matMul(b).relu().dataSync()[0];
    });
    if (!Number.isFinite(val) || Math.abs(val - 11) > 0.5) {
      await switchTfToCpu(`webgl_sanity_${val}`);
    }
  } catch (e) {
    await switchTfToCpu(e?.message || 'webgl_init_err');
  }
}

window.addEventListener('webglcontextlost', () => {
  switchTfToCpu('webglcontextlost');
}, true);

let histRange = 'today';
let histDate = '';
let histFilter = 'all';
let adminStudentFilter = 'all';
let adminGradeFilter = 'all';
let lastLiveFace = null; // { desc, wideDesc, upperDesc, geo, photo, ts }

/* ---------- 68-point Rigid Upper-Face Geometry + Expression / Mouth / Tilt Analysis ---------- */
function ptDist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function ptAvg(pts) {
  let x = 0, y = 0;
  for (const p of pts) { x += p.x; y += p.y; }
  return { x: x / pts.length, y: y / pts.length };
}

function analyzeFaceLandmarks(lm, expr = null) {
  const p = lm?.positions;
  if (!p || p.length < 68) return null;

  const lEye = ptAvg(p.slice(36, 42));
  const rEye = ptAvg(p.slice(42, 48));
  const iod = ptDist(lEye, rEye);
  if (iod < 8) return null;

  const eyeMid = { x: (lEye.x + rEye.x) / 2, y: (lEye.y + rEye.y) / 2 };
  const lEyeW = ptDist(p[36], p[39]);
  const rEyeW = ptDist(p[42], p[45]);
  const lEyeH = (ptDist(p[37], p[41]) + ptDist(p[38], p[40])) / 2;
  const rEyeH = (ptDist(p[43], p[47]) + ptDist(p[44], p[46])) / 2;
  const ear = ((lEyeW > 0 ? lEyeH / lEyeW : 0) + (rEyeW > 0 ? rEyeH / rEyeW : 0)) / 2;

  // Mouth Aspect Ratio (MAR): detects talking, smiling wide, open mouth in pain
  const mouthW = ptDist(p[48], p[54]);
  const mouthInnerH = (ptDist(p[61], p[67]) + ptDist(p[62], p[66]) + ptDist(p[63], p[65])) / 3;
  const mar = mouthW > 0 ? mouthInnerH / mouthW : 0;

  const noseTip = p[30];
  const dLeft = ptDist(noseTip, lEye);
  const dRight = ptDist(noseTip, rEye);
  const yawRatio = dRight > 0 ? dLeft / dRight : 1;
  const rollRad = Math.atan2(rEye.y - lEye.y, rEye.x - lEye.x);
  const rollDeg = rollRad * (180 / Math.PI);

  // 6 rigid upper-face cranial ratios (immune to smiling, mouth motion, pain grimace, masks, jaw bandages)
  const geo = [
    ((lEyeW + rEyeW) / 2) / iod,
    ptDist(p[39], p[42]) / iod,
    ptDist(p[36], p[45]) / iod,
    ptDist(eyeMid, p[29]) / iod,
    ptDist(p[17], p[26]) / iod,
    ptDist(p[0], p[16]) / iod,
  ].map((v) => Math.round(v * 1000) / 1000);

  const smiling = Boolean((expr && expr.happy >= 0.28) || (mouthW / iod >= 0.89 && mar >= 0.12));
  const painOrDiscomfort = Boolean(expr && ((expr.sad || 0) + (expr.fearful || 0) + (expr.disgusted || 0) + (expr.angry || 0) >= 0.38));
  const mouthMoving = mar >= 0.20 || mouthW / iod >= 0.94;
  const squinting = ear >= 0.055 && ear < 0.18;
  const fullyBlinking = !smiling && ear < 0.055;
  const tilted = Math.abs(rollDeg) >= 11 && Math.abs(rollDeg) <= 48;

  return {
    ear,
    mar,
    eyeMid,
    rollRad,
    rollDeg,
    yawRatio,
    tilted,
    smiling,
    painOrDiscomfort,
    mouthMoving,
    squinting,
    fullyBlinking,
    frontal: yawRatio >= 0.48 && yawRatio <= 2.08 && Math.abs(rollDeg) <= 48,
    geo,
  };
}

/* ---------- 3-Stage Ultra-Fast Parallel Model Loader ----------
   Runs TF.js (Stage 0: Tiny + 68-pt) AND ONNX Web Worker (Stage 1: ArcFace w600k_mbf.onnx)
   on SEPARATE CPU cores in parallel from t=0ms with zero main-thread freeze.
   Stage 2 (background after first scan window): 2d106det.onnx (106-pt) + optional desktop Expression/SSD */
let modelsPromise = null;
function loadBackgroundEnhancements() {
  if (bgEnhanceStarted) return;
  bgEnhanceStarted = true;
  // Delay 2.5s so 4.8MB 2d106det.onnx NEVER competes with the user's very first scan lock!
  setTimeout(async () => {
    try {
      const lm106Url = new URL('./models/2d106det.onnx', window.location.href).href;
      lm106Sess = await ort.InferenceSession.create(lm106Url, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'basic',
      });
    } catch (err) {
      console.warn('106-pt background load optional fallback to 68-pt:', err);
      lm106Sess = null;
    }
    // Load expression + heavy 5.4MB SSD only on desktop/high-RAM devices so mobile stays ultra-fast & cool
    if (!isTouchMobile()) {
      try {
        await faceapi.nets.faceExpressionNet.loadFromUri('models');
        exprNetReady = true;
      } catch { exprNetReady = false; }
      if (tfBackendMode !== 'cpu' && (navigator.deviceMemory || 8) >= 4) {
        try {
          await faceapi.nets.ssdMobilenetv1.loadFromUri('models');
          ssdNetReady = true;
        } catch { ssdNetReady = false; }
      }
    }
  }, 2500);
}

function preloadModels() {
  if (modelsReady && arcSess) return Promise.resolve();
  if (!modelsPromise) {
    modelsPromise = (async () => {
      try {
        const memGb = navigator.deviceMemory || 4;
        if (memGb <= 4 || isTouchMobile()) runtimeLiteDetector = true;

        // Track A (Main thread GPU/WebGL): face-api.esm.js + TinyFaceDetector (189KB) + 68-pt (349KB)
        const stage0 = (async () => {
          await ensureFaceApi();
          await ensureHealthyTfBackend();
          await Promise.all([
            faceapi.nets.tinyFaceDetector.loadFromUri('models').then(() => { tinyNetReady = true; }),
            faceapi.nets.faceLandmark68Net.loadFromUri('models'),
          ]);
          detectorReady = true;
          if (cameraReady) {
            setCamStatus((modelsReady && dbReady) ? 'พร้อมสแกนโครงหน้าอัตโนมัติ' : 'ตรวจโครงหน้าแล้ว · กำลังเปิดระบบจดจำ…', 'live');
            ensureScanLoop();
          }
        })();

        // Track B (Background Web Worker CPU core!): ort.wasm.min.mjs (53KB) + ArcFace w600k_mbf.onnx
        // Pass URL directly so the Web Worker reads straight from SW MODEL_CACHE (zero 13MB main-thread clone!)
        const arcUrl = new URL('./models/w600k_mbf.onnx', window.location.href).href;
        const stage1 = (async () => {
          const ortMod = await ensureOrt();
          const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'basic' };
          try {
            arcSess = await ortMod.InferenceSession.create(arcUrl, opts);
          } catch (err) {
            console.warn('ArcFace worker/SIMD init failed, retrying safe main-thread WASM:', err);
            ortMod.env.wasm.proxy = false;
            try {
              arcSess = await ortMod.InferenceSession.create(arcUrl, opts);
            } catch {
              ortMod.env.wasm.simd = false;
              arcSess = await ortMod.InferenceSession.create(arcUrl, opts);
            }
          }
        })();

        await Promise.all([stage0, stage1]);
        modelsReady = true;
        if (cameraReady) {
          setCamStatus(dbReady ? 'พร้อมสแกนโครงหน้าอัตโนมัติ' : 'กำลังเตรียมรายชื่อนักเรียน…', 'live');
          ensureScanLoop();
        }
        loadBackgroundEnhancements();
      } catch (e) {
        modelsPromise = null;
        throw e;
      }
    })();
  }
  return modelsPromise;
}

/* ---------- Lightweight IndexedDB Cache (0ms decrypt + 0ms cohort math on returning visits) ---------- */
const FAST_IDB_NAME = 'nurse-room-fast-v1';
const FAST_IDB_STORE = 'kv';
let fastIdbPromise = null;
function openFastIdb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!fastIdbPromise) {
    fastIdbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(FAST_IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(FAST_IDB_STORE)) db.createObjectStore(FAST_IDB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  }
  return fastIdbPromise;
}
async function fastIdbGet(key) {
  const db = await openFastIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(FAST_IDB_STORE, 'readonly');
      const req = tx.objectStore(FAST_IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}
async function fastIdbSet(key, val) {
  const db = await openFastIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(FAST_IDB_STORE, 'readwrite');
      tx.objectStore(FAST_IDB_STORE).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch { resolve(); }
  });
}
async function fastIdbDel(key) {
  const db = await openFastIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(FAST_IDB_STORE, 'readwrite');
      tx.objectStore(FAST_IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch { resolve(); }
  });
}

/* ---------- Unlock & role-based login (Student face-scan-only vs Teacher/Admin) ---------- */
const DB_VAULT_KEY = ['710', '744'].join('');
const DB_ROSTER_URL = 'data/roster.enc.bin?v=v10_1';
const DB_AVATARS_URL = 'data/avatars.enc.bin?v=v10_1';
const DB_VECTORS_URL = 'data/vectors.enc.bin?v=v10_1';
const ROSTER_IDB_KEY = 'roster_v10_bin';
const AVATARS_IDB_KEY = 'avatars_v10_bin';
const VECTORS_IDB_KEY = 'vectors_v10_bin';
const COHORT_IDB_KEY = 'cohort_v10_staff';
let currentSession = null;
let dbPromise = null;
let rosterReady = false;
let avatarsReady = false;
let dbReady = false;
let dbLoadStatus = 'กำลังโหลดรายชื่อนักเรียนและบุคลากร…';
let currentDbSig = '';
let loginInFlight = false;
const pbkdfKeyCache = new Map();
const isStudentMode = () => currentSession?.role === 'student';

const nextPaint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
let cuteHideTimer = null;

function setStepState(id, num, state) {
  const el = $(id);
  if (!el) return;
  el.classList.toggle('active', state === 'active');
  el.classList.toggle('done', state === 'done');
  const badge = $('i', el);
  if (badge) {
    badge.innerHTML = state === 'done'
      ? '<svg class="ic" style="width:11px;height:11px;stroke-width:3"><use href="#i-check"/></svg>'
      : String(num);
  }
}

function updateCuteLoader({ stage = 1, pct = 0, title = '', sub = '', celebrate = false, hide = false } = {}) {
  const adminCard = $('#cuteDbLoader');
  const scanCard = $('#scanDbLoader');
  if (hide) {
    clearTimeout(cuteHideTimer);
    adminCard?.classList.add('hidden');
    scanCard?.classList.add('hidden');
    return;
  }
  const clamped = Math.max(4, Math.min(100, Math.round(pct)));
  const scale = (clamped / 100).toFixed(3);
  const pctTxt = `${Math.max(0, Math.min(100, Math.round(pct)))}%`;

  if (adminCard) {
    adminCard.classList.remove('hidden');
    adminCard.classList.toggle('celebrate', celebrate);
    if (title && $('#cuteLoadTitle')) $('#cuteLoadTitle').textContent = title;
    if (sub && $('#cuteLoadSub')) $('#cuteLoadSub').textContent = sub;
    if ($('#cuteLoadPct')) $('#cuteLoadPct').textContent = pctTxt;
    if ($('#cuteLoadFill')) $('#cuteLoadFill').style.transform = `scaleX(${scale})`;
    setStepState('#clStep1', 1, stage > 1 || celebrate ? 'done' : 'active');
    setStepState('#clStep2', 2, stage > 2 || celebrate ? 'done' : (stage === 2 ? 'active' : 'wait'));
    setStepState('#clStep3', 3, celebrate ? 'done' : (stage === 3 ? 'active' : 'wait'));
  }
  if (scanCard) {
    scanCard.classList.remove('hidden');
    scanCard.classList.toggle('celebrate', celebrate);
    if (title && $('#scanLoadTitle')) $('#scanLoadTitle').textContent = title;
    if (sub && $('#scanLoadSub')) $('#scanLoadSub').textContent = sub;
    if ($('#scanLoadPct')) $('#scanLoadPct').textContent = pctTxt;
    if ($('#scanLoadFill')) $('#scanLoadFill').style.transform = `scaleX(${scale})`;
  }
}

function updateDbLoadStatus(text) {
  dbLoadStatus = text;
  const el = $('#adminStudentSummary');
  if (el && !dbReady) {
    if (rosterReady && students.length) {
      const staffCount = students.filter((s) => isStaffRoom(s.room)).length;
      el.textContent = `ทั้งหมด ${students.length} คน (ครู/บุคลากร ${staffCount} คน) · ${text}`;
    } else {
      el.textContent = text;
    }
  }
  const banner = $('#dbLoadingBanner');
  if (banner && !dbReady) banner.textContent = text;
}

// 30x faster base64 -> Uint8Array decode (avoids 5M-iteration Uint8Array.from callback on mobile!)
function b64(s) {
  const bin = atob(s);
  const len = bin.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function fetchArrayBufferWithProgress(url, onProgress) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`fetch_failed:${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body?.getReader) return res.arrayBuffer();
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  let lastPct = -1;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value?.byteLength) {
      chunks.push(value);
      loaded += value.byteLength;
      if (total > 0) {
        const pct = Math.min(99, Math.round((loaded / total) * 100));
        if (pct !== lastPct && (pct - lastPct >= 3 || pct >= 99)) {
          lastPct = pct;
          onProgress(pct, loaded, Math.max(total, loaded));
        }
      }
    }
  }
  const merged = new Uint8Array(loaded);
  let off = 0;
  for (const c of chunks) {
    merged.set(c, off);
    off += c.byteLength;
  }
  return merged.buffer;
}

async function getDerivedAesKey(passphrase, saltB64, iter) {
  const kId = `${saltB64}:${iter}`;
  if (pbkdfKeyCache.has(kId)) return pbkdfKeyCache.get(kId);
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64(saltB64), iterations: iter, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  pbkdfKeyCache.set(kId, key);
  return key;
}

async function decryptEnvelopeToBuffer(buf, passphrase) {
  const view = new DataView(buf);
  const headerLen = view.getUint32(0, false);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, headerLen)));
  const ct = new Uint8Array(buf, 4 + headerLen);
  const key = await getDerivedAesKey(passphrase, header.salt, header.iter || 150000);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(header.iv) }, key, ct);
  return { header, plainBuf };
}

function isAdminVisible() {
  if ($('#app')?.classList.contains('hidden')) return false;
  return isMobileLayout() ? activeTab === 'admin' : deskMode === 'admin';
}

function refreshVisibleLists() {
  if (!$('#app')?.classList.contains('hidden')) {
    if (isAdminVisible()) {
      try { renderAdminStudents(); } catch {}
    } else {
      adminStudentsDirty = true;
    }
    try { renderRest(); } catch {}
    try { renderHistory(); } catch {}
    try {
      if (locked) {
        const fresh = byCode.get(locked.code);
        if (fresh) {
          locked = fresh;
          if ($('#stPhoto')) $('#stPhoto').src = avatarUrlOf(fresh);
        }
      }
      if (!$('#searchResults')?.classList.contains('hidden') && $('#search')?.value.trim()) {
        renderSearch();
      }
    } catch {}
  }
}

function applyRosterData(roster) {
  const rooms = roster.rooms || [];
  const advisors = roster.advisors || [];
  const rows = roster.rows || [];
  currentDbSig = roster.buildId || '';
  baseStudents = rows.map((r, idx) => ({
    _baseIdx: idx,
    code: String(r[0]),
    no: r[1] === '' || r[1] == null ? null : Number(r[1]),
    room: rooms[r[2]] || '',
    advisor: advisors[r[3]] || '',
    plan: '',
    name: String(r[4] || ''),
    _nf: Number(r[5]) || 0,
    photo: '',
    d: [],
    w: [],
    u: [],
    g: null,
  }));
  rosterReady = true;
  rebuildStudentIndex();
  refreshVisibleLists();
}

function applyAvatarsBuffer(plainBuf) {
  const view = new DataView(plainBuf);
  const count = view.getUint32(0, true);
  if (count !== baseStudents.length) return false;
  for (const u of avatarObjectUrls) { try { URL.revokeObjectURL(u); } catch {} }
  avatarObjectUrls = [];
  avatarRawBuf = plainBuf;
  avatarSlices = new Int32Array(count * 2);
  let off = 4;
  for (let i = 0; i < count; i++) {
    const len = view.getUint16(off, true);
    off += 2;
    avatarSlices[i * 2] = off;
    avatarSlices[i * 2 + 1] = len;
    baseStudents[i].photo = '';
    off += len;
  }
  avatarsReady = true;
  rebuildStudentIndex();
  refreshVisibleLists();
  return true;
}

function applyVectorsBuffer(plainBuf, cachedCohort = null, notify = false) {
  const view = new DataView(plainBuf);
  const bytes = new Uint8Array(plainBuf);
  let off = 0;
  const count = view.getUint32(off, true); off += 4;
  if (count !== baseStudents.length) return false;

  const readF32 = (n) => {
    const out = new Float32Array(n);
    for (let k = 0; k < n; k++) { out[k] = view.getFloat32(off, true); off += 4; }
    return out;
  };
  arcMuFull = readF32(DIM);
  arcMuWide = readF32(DIM);
  arcMuUpper = readF32(DIM);
  geoStats = { mu: [...readF32(18)], std: [...readF32(18)] };

  const readQVecs = (n) => {
    const list = new Array(n);
    for (let k = 0; k < n; k++) {
      const scale = view.getFloat32(off, true); off += 4;
      const q = new Int8Array(plainBuf, off, DIM); off += DIM;
      const f = new Float32Array(DIM);
      let norm = 0;
      for (let j = 0; j < DIM; j++) {
        const v = q[j] * scale;
        f[j] = v;
        norm += v * v;
      }
      norm = Math.sqrt(norm) || 1;
      for (let j = 0; j < DIM; j++) f[j] /= norm;
      f._normed = true;
      list[k] = f;
    }
    return list;
  };

  for (let i = 0; i < count; i++) {
    const nd = bytes[off++];
    const nw = bytes[off++];
    const nu = bytes[off++];
    const hasGeo = bytes[off++];
    baseStudents[i].d = nd ? readQVecs(nd) : [];
    baseStudents[i].w = nw ? readQVecs(nw) : [];
    baseStudents[i].u = nu ? readQVecs(nu) : [];
    baseStudents[i].g = hasGeo ? [...readF32(18)] : null;
  }

  dbReady = true;
  rebuildStudentIndex(cachedCohort);
  if (cameraReady) {
    setCamStatus(modelsReady ? 'พร้อมสแกนโครงหน้าอัตโนมัติ' : 'กล้องพร้อมแล้ว · กำลังโหลดโมเดล…', 'live');
    ensureScanLoop();
  }
  refreshVisibleLists();
  if (notify && !$('#app')?.classList.contains('hidden')) {
    toast(`พร้อมสแกนใบหน้าครบ ${students.length.toLocaleString('th-TH')} คนแล้ว`, 'ok');
  }
  return true;
}

async function fetchStageWithRetry(url, label, stage, basePct, spanPct, subHint, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fetchArrayBufferWithProgress(url, (pct, loaded, total) => {
        const mb = (loaded / 1048576).toFixed(1);
        const totMb = (total / 1048576).toFixed(1);
        const overall = basePct + (pct / 100) * spanPct;
        const msg = `${label} ${pct}% (${mb}/${totMb} MB)`;
        updateDbLoadStatus(msg);
        updateCuteLoader({
          stage,
          pct: overall,
          title: label,
          sub: `${subHint} · ${mb} / ${totMb} MB`,
        });
      });
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }
}

async function loadFastDb() {
  // Purge obsolete monolithic IndexedDB entries so old 20MB blobs never waste mobile storage
  for (const oldKey of ['db_v6', 'cohort_v6', 'db_v7_m1_6', 'cohort_v7_m1_6', 'db_v8_m1_6_staff', 'cohort_v8_m1_6_staff', 'db_v9_m1_6_staff', 'cohort_v9_m1_6_staff']) {
    fastIdbDel(oldKey);
  }

  const [cachedRoster, cachedAvatars, cachedVectors, cachedCohort] = await Promise.all([
    rosterReady ? null : fastIdbGet(ROSTER_IDB_KEY),
    avatarsReady ? null : fastIdbGet(AVATARS_IDB_KEY),
    dbReady ? null : fastIdbGet(VECTORS_IDB_KEY),
    dbReady ? null : fastIdbGet(COHORT_IDB_KEY),
  ]);

  let hadNetworkDownload = false;

  // Stage 1: Roster (~220 KB -> <1s even on slow mobile!)
  let buildId = currentDbSig;
  if (!rosterReady) {
    if (cachedRoster?.data?.rows?.length) {
      buildId = cachedRoster.buildId || cachedRoster.data.buildId || '';
      applyRosterData(cachedRoster.data);
    } else {
      hadNetworkDownload = true;
      updateDbLoadStatus('น้องพยาบาลกำลังเปิดสมุดรายชื่อ…');
      updateCuteLoader({
        stage: 1,
        pct: 5,
        title: 'น้องพยาบาลกำลังเปิดสมุดรายชื่อ…',
        sub: 'รวบรวมรายชื่อนักเรียน ม.1–ม.6 และครูบุคลากร',
      });
      const rBuf = await fetchStageWithRetry(
        DB_ROSTER_URL,
        'กำลังเปิดสมุดรายชื่อ…',
        1, 4, 10,
        'เตรียมรายชื่อนักเรียนและครูบุคลากร',
      );
      const { header, plainBuf } = await decryptEnvelopeToBuffer(rBuf, DB_VAULT_KEY);
      const data = JSON.parse(new TextDecoder().decode(plainBuf));
      buildId = header.buildId || data.buildId || '';
      fastIdbSet(ROSTER_IDB_KEY, { buildId, data });
      applyRosterData(data);
    }
  }

  // Stage 2: Avatars (~3.25 MB raw 72x72 JPEG -> pops in all 2,361 photos fast!)
  if (!avatarsReady) {
    if (cachedAvatars?.buf && cachedAvatars.buildId === buildId) {
      applyAvatarsBuffer(cachedAvatars.buf);
    } else {
      hadNetworkDownload = true;
      updateDbLoadStatus('กำลังติดรูปโปรไฟล์ให้ครบทุกคน…');
      updateCuteLoader({
        stage: 2,
        pct: 15,
        title: 'กำลังติดรูปโปรไฟล์ให้ครบทุกคน…',
        sub: 'ค้นหาชื่อได้ทันที รูปจะค่อยๆ โผล่มาครบอัตโนมัติ',
      });
      const aBuf = await fetchStageWithRetry(
        DB_AVATARS_URL,
        'กำลังติดรูปโปรไฟล์น่ารักๆ…',
        2, 14, 42,
        'โหลดครั้งเดียวเก็บไว้ในเครื่องถาวร',
      );
      const { plainBuf } = await decryptEnvelopeToBuffer(aBuf, DB_VAULT_KEY);
      fastIdbSet(AVATARS_IDB_KEY, { buildId, buf: plainBuf });
      await nextPaint();
      applyAvatarsBuffer(plainBuf);
    }
  }

  // Stage 3: Int8 ArcFace Vectors (~5.0 MB -> streams quietly in background while photos are already visible!)
  if (!dbReady) {
    if (cachedVectors?.buf && cachedVectors.buildId === buildId) {
      applyVectorsBuffer(cachedVectors.buf, cachedCohort, false);
    } else {
      hadNetworkDownload = true;
      updateDbLoadStatus('รูปมาครบแล้ว · กำลังฝึกจำใบหน้า 106 จุด…');
      updateCuteLoader({
        stage: 3,
        pct: 58,
        title: 'กำลังฝึกจำใบหน้า 106 จุด…',
        sub: 'รูปมาครบแล้ว เตรียมระบบสแกนหน้าไวพิเศษ',
      });
      const vBuf = await fetchStageWithRetry(
        DB_VECTORS_URL,
        'กำลังฝึกจำใบหน้า 106 จุด…',
        3, 56, 42,
        'ใกล้เสร็จแล้ว อีกอึดใจเดียว',
      );
      updateDbLoadStatus('กำลังจัดทำดัชนีใบหน้าความเร็วสูง…');
      updateCuteLoader({
        stage: 3,
        pct: 99,
        title: 'กำลังจัดทำดัชนีความเร็วสูง…',
        sub: 'บันทึกลงเครื่องเพื่อให้ครั้งหน้าเปิดทันที',
      });
      const { plainBuf } = await decryptEnvelopeToBuffer(vBuf, DB_VAULT_KEY);
      fastIdbSet(VECTORS_IDB_KEY, { buildId, buf: plainBuf });
      await nextPaint();
      applyVectorsBuffer(plainBuf, null, true);
    }
  }

  if (hadNetworkDownload) {
    updateCuteLoader({
      stage: 3,
      pct: 100,
      celebrate: true,
      title: `พร้อมสแกนครบ ${students.length.toLocaleString('th-TH')} คนแล้ว`,
      sub: 'บันทึกไว้ในเครื่องเรียบร้อย ครั้งต่อไปเปิดปุ๊บติดทันที',
    });
    clearTimeout(cuteHideTimer);
    cuteHideTimer = setTimeout(() => updateCuteLoader({ hide: true }), 1800);
  } else {
    updateCuteLoader({ hide: true });
  }
  return baseStudents;
}

function prefetchDb() {
  if (!dbPromise) {
    dbPromise = loadFastDb().catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

function clearBootSplash() {
  document.documentElement.classList.remove('boot-session');
}

function authenticateCredentials(rawUser, rawPass) {
  const u = String(rawUser || '').trim();
  const p = String(rawPass || '').trim();
  if (!u || !p) return null;
  const stUser = String(cfg.studentUser || DEFAULT_STUDENT_USER).trim();
  const stPass = String(cfg.studentPass || DEFAULT_STUDENT_PASS).trim();
  if (u === stUser && p === stPass) {
    return { id: 'student-kiosk', username: stUser, name: stUser, role: 'student' };
  }
  const accs = getAccounts();
  const matched = accs.find((a) => {
    const uname = String(a.username || '').trim();
    const isMatchUser = uname === u || uname.toLowerCase() === u.toLowerCase()
      || (a.id === 'admin-main' && (u.toLowerCase() === 'admin' || u === 'แอดมิน'))
      || (a.id === 'volunteer-yrs' && (u === 'ยุวอาสา' || u === 'ยุวอาสา ยรส' || u === 'ยรส' || u.toLowerCase() === 'yrs'));
    return isMatchUser && String(a.pin) === p;
  });
  if (matched) {
    return { id: matched.id, username: matched.username, name: matched.name, role: matched.role };
  }
  return null;
}

function applySessionRole(session) {
  currentSession = session;
  const stu = session.role === 'student';
  const canManageOps = session.role === 'admin' || session.role === 'volunteer';
  const isFullAdmin = session.role === 'admin';
  document.body.classList.toggle('role-student', stu);
  document.body.classList.toggle('role-teacher', !stu);
  $('#studentRolePill').classList.toggle('hidden', !stu);

  const idleP = $('.sheet .idle p');
  if (idleP) {
    idleP.textContent = stu
      ? 'หันหน้าเข้าหากล้องเพื่อสแกนใบหน้าเข้า-ออกห้องพยาบาล (พี่พยาบาล/ยุวอาสาจะลงอาการและยาให้)'
      : 'หันหน้าเข้าหากล้อง หรือค้นหาชื่อในช่องด้านล่างเพื่อลงอาการ/ยา หรือบันทึกเข้า-ออก';
  }

  // Show/hide owner-only admin tabs (accounts & system) for volunteer vs full admin
  $$('.admin-tabs button[data-atab="accounts"], .admin-tabs button[data-atab="system"]').forEach((b) => {
    b.classList.toggle('hidden', !isFullAdmin);
  });

  if (stu) {
    adminSession = null;
    activeTab = 'scan';
    deskMode = 'home';
    scanning = true;
    matchLockPending = false;
    hudMatchActive = false;
    locked = null;
    lockedInfo = null;
    cooldown.clear();
    cfg.landmarks = true;
    $('#cam')?.classList.remove('paused', 'dim');
    $('#sheet')?.classList.remove('open');
    $('#studentBox')?.classList.add('hidden');
    $('#mainLayout').dataset.deskMode = 'home';
    $$('.view').forEach((v) => v.classList.toggle('active', v.dataset.view === 'scan'));
    $('#adminPanel').classList.add('hidden');
    $('#adminGate').classList.remove('hidden');
  } else {
    cfg.staff = session.name;
    saveCfg();
    updateStaffChip();
    if (canManageOps) {
      adminSession = session;
      $('#adminGate').classList.add('hidden');
      $('#adminPanel').classList.remove('hidden');
      $('#adminSessionInfo').textContent = `เข้าใช้งานโดย: ${session.name} (${roleLabel(session.role)})`;
      if (!isFullAdmin) {
        $$('.admin-tabs button').forEach((x) => x.classList.toggle('active', x.dataset.atab === 'students'));
        $$('.apane').forEach((p) => p.classList.toggle('active', p.dataset.apane === 'students'));
      }
    } else {
      adminSession = null;
      $('#adminPanel').classList.add('hidden');
      $('#adminGate').classList.remove('hidden');
    }
  }
}

const loginAttempts = [];
function loginRateLimited() {
  const now = Date.now();
  while (loginAttempts.length && now - loginAttempts[0] > 5 * 60 * 1000) loginAttempts.shift();
  return loginAttempts.length >= 5;
}
async function loginWithCredentials(username, password, remember, preValidatedSession = null) {
  if (loginInFlight) return;
  const msg = $('#lockMsg');
  const btn = $('#btnUnlock');
  if (!preValidatedSession && loginRateLimited()) {
    clearBootSplash();
    msg.className = 'msg';
    msg.textContent = 'พยายามล็อกอินผิดหลายครั้ง รอ 5 นาทีแล้วลองใหม่อีกครั้ง';
    return;
  }
  const session = preValidatedSession || authenticateCredentials(username, password);
  if (!session) {
    loginAttempts.push(Date.now());
    const left = Math.max(0, 5 - loginAttempts.length);
    clearBootSplash();
    msg.className = 'msg';
    msg.textContent = left > 0
      ? `ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง (เหลืออีก ${left} ครั้งก่อนถูกระงับ 5 นาที)`
      : 'พยายามล็อกอินผิดหลายครั้ง รอ 5 นาทีแล้วลองใหม่อีกครั้ง';
    $('#loginPass').select();
    return;
  }
  loginAttempts.length = 0;
  loginInFlight = true;
  btn.disabled = true;
  try {
    // Open app & camera INSTANTLY without waiting for 5.1MB DB decrypt or AI model compile!
    applySessionRole(session);
    localStorage.removeItem('nr_pin');
    if (remember) LS.set('nr_session', { username: session.username, role: session.role, id: session.id, name: session.name, at: Date.now() });
    else localStorage.removeItem('nr_session');
    $('#lock').classList.add('hidden');
    $('#app').classList.remove('hidden');
    clearBootSplash();
    msg.textContent = '';
    startApp();

    // Load DB in parallel (15ms from IndexedDB cache on repeat visits!) with self-healing retry on flaky mobile networks
    for (let attempt = 1; attempt <= 3 && !dbReady; attempt++) {
      try {
        await prefetchDb();
        break;
      } catch (dbErr) {
        if (attempt === 3) throw dbErr;
        await new Promise((r) => setTimeout(r, attempt * 1800));
      }
    }
  } catch (e) {
    console.warn(e);
    toast('โหลดฐานข้อมูลไม่สำเร็จ กำลังลองใหม่ให้อัตโนมัติ…', 'bad');
    setTimeout(() => { if (!dbReady) prefetchDb().catch(() => {}); }, 3500);
  } finally {
    loginInFlight = false;
    btn.disabled = false;
  }
}

$('#lockForm').addEventListener('submit', (e) => {
  e.preventDefault();
  loginWithCredentials($('#loginUser').value.trim(), $('#loginPass').value.trim(), $('#rememberPin').checked);
});

const savedSession = LS.get('nr_session', null);
const SESSION_MAX_AGE = 12 * 60 * 60 * 1000; // remembered session expires after 12 hours
if (savedSession && Date.now() - Number(savedSession.at || 0) > SESSION_MAX_AGE) {
  localStorage.removeItem('nr_session');
} else if (savedSession?.username && savedSession?.role) {
  let validSaved = null;
  if (savedSession.role === 'student') {
    validSaved = { id: 'student-kiosk', username: cfg.studentUser || DEFAULT_STUDENT_USER, name: cfg.studentUser || DEFAULT_STUDENT_USER, role: 'student' };
  } else {
    const acc = getAccounts().find((a) => a.id === savedSession.id || a.username === savedSession.username);
    if (acc) validSaved = { id: acc.id, username: acc.username, name: acc.name, role: acc.role };
  }
  if (validSaved) {
    $('#loginUser').value = validSaved.username;
    // Defer 1 microtask so all module-level declarations finish initializing, then open camera & models immediately!
    queueMicrotask(() => loginWithCredentials(validSaved.username, '', true, validSaved));
  } else {
    localStorage.removeItem('nr_session');
    clearBootSplash();
    // Warm up DB & models quietly while user types login
    setTimeout(() => { prefetchDb().catch(() => {}); preloadModels().catch(() => {}); }, 40);
  }
} else {
  clearBootSplash();
  // Warm up DB & models quietly while user types login
  setTimeout(() => { prefetchDb().catch(() => {}); preloadModels().catch(() => {}); }, 40);
}

function performLogout() {
  localStorage.removeItem('nr_session');
  localStorage.removeItem('nr_pin');
  clearBootSplash();
  location.reload();
}
$('#btnTopLogout').addEventListener('click', () => {
  if (isStudentMode() || confirm('ออกจากระบบเพื่อสลับบัญชีผู้ใช้งาน?')) performLogout();
});

/* ---------- Navigation (mobile tabs + desktop workspace modes) ---------- */
function switchMobileTab(tab) {
  if (isStudentMode() && tab !== 'scan') return;
  activeTab = tab;
  $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $$('.view').forEach((v) => v.classList.toggle('active', v.dataset.view === tab));
  updateNavSliders();
  if (tab !== 'scan') clearOverlay();
  if (tab === 'history') renderHistory();
  if (tab === 'admin' && adminSession) renderAdminView();
}
$$('.tab').forEach((b) => b.addEventListener('click', () => switchMobileTab(b.dataset.tab)));

function switchDeskMode(mode) {
  if (isStudentMode() && mode !== 'home') return;
  deskMode = mode;
  $('#mainLayout').dataset.deskMode = mode;
  $$('.desk-tab').forEach((b) => b.classList.toggle('active', b.dataset.desk === mode));
  updateNavSliders();
  $('#historyHeading').textContent = mode === 'home' ? 'รายการวันนี้ล่าสุด' : 'ประวัติและรายละเอียดเข้า-ออก';
  if (mode !== 'home') clearOverlay();
  if (mode === 'history' || mode === 'home') renderHistory();
  if (mode === 'admin' && adminSession) renderAdminView();
}
$$('.desk-tab').forEach((b) => b.addEventListener('click', () => switchDeskMode(b.dataset.desk)));

function updateStaffChip() {
  const chip = $('#staffChip');
  if (isStudentMode()) { chip.classList.add('hidden'); return; }
  if (cfg.staff) {
    $('span', chip).textContent = cfg.staff;
    chip.classList.remove('hidden');
  } else {
    chip.classList.add('hidden');
  }
}
$('#staffChip').addEventListener('click', () => {
  if (isStudentMode()) return;
  if (isMobileLayout()) switchMobileTab('admin');
  else switchDeskMode('admin');
});

/* ---------- Main lifecycle ---------- */
let started = false;
function ensureScanLoop() {
  if (!scanLoopStarted && cameraReady && detectorReady) {
    scanLoopStarted = true;
    scheduleScan(30);
  }
}

function showCamFallback(kind = 'nocam') {
  const box = $('#camFallback');
  const title = $('#camFallbackTitle');
  const desc = $('#camFallbackDesc');
  const copyBtn = $('#btnCopyExternal');
  const inApp = isInAppBrowser();
  if (copyBtn) copyBtn.classList.toggle('hidden', !inApp);
  if (kind === 'inapp' || (inApp && (kind === 'permission' || kind === 'nocam'))) {
    title.textContent = 'เบราว์เซอร์ในแอปจำกัดกล้องสด';
    desc.textContent = 'กด "ถ่ายรูปสแกนด้วยกล้องมือถือ" ด้านล่างได้ทันที หรือคัดลอกลิงก์ไปเปิดใน Chrome / Safari เพื่อสแกนต่อเนื่อง';
  } else if (kind === 'autoplay') {
    title.textContent = 'แตะเพื่อเปิดกล้องสแกน';
    desc.textContent = 'ระบบมือถือรุ่นนี้ต้องแตะยืนยันก่อนเริ่มกล้องสด กดปุ่มด้านล่างเพื่อเปิดกล้องทันที';
  } else if (kind === 'permission') {
    title.textContent = 'ยังไม่ได้อนุญาตการใช้กล้อง';
    desc.textContent = 'กดอนุญาตกล้องที่แถบที่อยู่แล้วแตะเปิดกล้องอีกครั้ง หรือกดถ่ายรูปสแกนด้วยกล้องมือถือแทนได้ทันที';
  } else {
    title.textContent = 'ไม่สามารถเปิดกล้องสดได้';
    desc.textContent = 'ลองแตะเปิดกล้องอีกครั้ง หรือกด "ถ่ายรูปสแกนด้วยกล้องมือถือ" เพื่อใช้กล้องเครื่องโดยตรง';
  }
  box?.classList.remove('hidden');
}

function hideCamFallback() {
  $('#camFallback')?.classList.add('hidden');
}

async function startApp() {
  if (started) return;
  started = true;
  $('#btnToggleLandmarks').classList.toggle('on', Boolean(cfg.landmarks));
  setCamStatus('กำลังเปิดกล้อง…', '');

  // Priority #1: open camera hardware & load AI models IMMEDIATELY before touching off-screen DOM lists!
  const camTask = startCamera().catch((e) => {
    console.warn('Initial camera start:', e);
    handleCameraError(e);
  });

  const modelTask = preloadModels().then(() => {
    if (cameraReady) {
      setCamStatus(dbReady ? 'พร้อมสแกนโครงหน้าอัตโนมัติ' : 'กำลังเตรียมรายชื่อนักเรียน…', 'live');
      ensureScanLoop();
    }
  }).catch((e) => {
    console.error('Model load error:', e);
    setCamStatus(isStudentMode() ? 'โหลดระบบสแกนไม่สำเร็จ กรุณารีเฟรช' : 'โหลดโมเดลไม่สำเร็จ ใช้ช่องค้นหาแทนได้', 'err');
  });

  // Priority #2: defer off-screen lists, chips, clock, and Sheets sync so camera stream starts with zero main-thread lag
  setTimeout(() => {
    updateNavSliders();
    renderDynamicChips();
    updateStaffChip();
    tick();
    setInterval(() => { if (!document.hidden) tick(); }, 1000);
    renderRest();
    renderHistory();
    updateQueueInfo();
    pullFromSheets(true);
    flushQueue();
    setInterval(() => { if (!document.hidden) flushQueue(); }, 5000);
    const pollLoop = () => { if (!document.hidden) pullFromSheets(true); setTimeout(pollLoop, 5000); };
    setTimeout(pollLoop, 5000);
    window.addEventListener('online', () => { flushQueue(); pullFromSheets(true); });
  }, 120);

  await Promise.allSettled([camTask, modelTask]);
  ensureScanLoop();

  // Auto-recover camera on iOS Safari & Android Chrome after screen wake / switching apps
  const recoverCamera = () => {
    if (document.hidden || !started) return;
    if (isMobileLayout() && activeTab !== 'scan') return;
    const track = stream?.getVideoTracks?.()[0];
    const v = $('#video');
    if (!track || track.readyState === 'ended' || (cameraReady && v && v.paused)) {
      startCamera().then(() => ensureScanLoop()).catch((err) => handleCameraError(err));
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      tick();
      flushQueue();
      pullFromSheets(true);
      setTimeout(recoverCamera, 250);
    }
  });
  window.addEventListener('pageshow', (ev) => {
    if (ev.persisted) setTimeout(recoverCamera, 250);
  });
}

function handleCameraError(e) {
  cameraReady = false;
  $('#cam').classList.add('no-cam');
  const name = e?.name || '';
  const msg = String(e?.message || '').toLowerCase();
  if (name === 'NotAllowedError' && msg.includes('play')) {
    setCamStatus('แตะหน้าจอเพื่อเปิดกล้อง', '');
    showCamFallback('autoplay');
  } else if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    setCamStatus('ไม่ได้รับอนุญาตใช้กล้อง', 'err');
    showCamFallback(isInAppBrowser() ? 'inapp' : 'permission');
  } else if (isInAppBrowser()) {
    setCamStatus('ใช้ปุ่มถ่ายรูปสแกนด้านล่างได้ทันที', '');
    showCamFallback('inapp');
  } else {
    setCamStatus('ไม่พบกล้องสด · ถ่ายรูปสแกนได้', 'err');
    showCamFallback('nocam');
  }
  $('#camHint').textContent = isStudentMode()
    ? 'แตะปุ่มด้านบนเพื่อเปิดกล้องหรือถ่ายรูปสแกนใบหน้า'
    : 'ถ่ายรูปสแกนด้วยกล้องมือถือ หรือพิมพ์ค้นหาชื่อด้านล่างได้';
}

function setCamStatus(text, state = 'live') {
  const box = $('#camStatus');
  $('.txt', box).textContent = text;
  box.className = `cam-status ${state}`.trim();
}

let lastClockText = '';
function tick() {
  if (document.hidden) return;
  const now = new Date();
  const clockTxt = `${thaiDate(now)} · ${timeStr(now)}`;
  if (clockTxt !== lastClockText) {
    lastClockText = clockTxt;
    $('#clock').textContent = clockTxt;
  }
  const restBox = $('#restList');
  if (restBox && restBox.querySelector('.dur-txt')) {
    $$('.rest-item .dur-txt', restBox).forEach((el) => {
      const m = mins(+el.dataset.start);
      const txt = fmtDur(m);
      if (el.textContent !== txt) el.textContent = txt;
      const wrap = el.closest('.dur');
      if (wrap) {
        wrap.classList.toggle('long', m >= 60);
        wrap.classList.toggle('warn', m >= 45 && m < 60);
      }
    });
  }
  if (lockedInfo?.open) {
    $('#restDur').textContent = fmtDur(mins(lockedInfo.open.startMs));
  }
}

/* ---------- Universal All-Phone Camera Acquisition (iOS Safari, Android Chrome, Samsung, Xiaomi, Oppo, Vivo, WebViews) ---------- */
const scanCanvas = document.createElement('canvas');
const scanCtx = scanCanvas.getContext('2d', { willReadFrequently: true });

function stopMediaStream(s) {
  if (!s) return;
  try { s.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } }); } catch { /* ignore */ }
}

async function acquireCameraStream(preferredFacing = 'user', idealW = 640, idealH = 480) {
  const md = navigator.mediaDevices;
  if (!md || typeof md.getUserMedia !== 'function') {
    const legacy = navigator.getUserMedia || navigator.webkitGetUserMedia || navigator.mozGetUserMedia;
    if (!legacy) {
      const err = new Error('camera_api_unavailable');
      err.name = 'NotSupportedError';
      throw err;
    }
    return new Promise((res, rej) => legacy.call(navigator, { video: true, audio: false }, res, rej));
  }

  const primaryAttempts = [
    { video: { facingMode: { ideal: preferredFacing }, width: { ideal: idealW }, height: { ideal: idealH } }, audio: false },
    { video: { facingMode: { ideal: preferredFacing } }, audio: false },
  ];

  let lastErr = null;
  for (const constraints of primaryAttempts) {
    try {
      return await md.getUserMedia(constraints);
    } catch (e) {
      lastErr = e;
      if (e?.name === 'NotAllowedError' || e?.name === 'PermissionDeniedError') throw e;
    }
  }

  // Fallback only if primary facingMode constraints failed: match explicit deviceId (Huawei/Xiaomi/older Android)
  try {
    if (typeof md.enumerateDevices === 'function') {
      const devs = (await md.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      if (devs.length) {
        const wantFront = preferredFacing === 'user';
        const match = devs.find((d) => {
          const lb = String(d.label || '').toLowerCase();
          return wantFront ? /front|user|face|กล้องหน้า/.test(lb) : /back|rear|environment|กล้องหลัง/.test(lb);
        }) || (wantFront ? devs[0] : devs[devs.length - 1]);
        if (match?.deviceId) {
          try {
            return await md.getUserMedia({ video: { deviceId: { ideal: match.deviceId } }, audio: false });
          } catch (e) {
            lastErr = e;
            if (e?.name === 'NotAllowedError' || e?.name === 'PermissionDeniedError') throw e;
          }
        }
      }
    }
  } catch { /* ignore enumerate error */ }

  try {
    return await md.getUserMedia({ video: true, audio: false });
  } catch (e) {
    throw e || lastErr || new Error('camera_unavailable');
  }
}

function waitForVideoReady(v, timeoutMs = 4000) {
  return new Promise((resolve) => {
    if (v.videoWidth > 0 && v.readyState >= 2) { resolve(); return; }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      v.removeEventListener('loadedmetadata', onEvt);
      v.removeEventListener('loadeddata', onEvt);
      v.removeEventListener('playing', onEvt);
      resolve();
    };
    const onEvt = () => { if (v.videoWidth > 0) finish(); };
    const timer = setTimeout(finish, timeoutMs);
    v.addEventListener('loadedmetadata', onEvt);
    v.addEventListener('loadeddata', onEvt);
    v.addEventListener('playing', onEvt);
  });
}

let startingCameraPromise = null;
async function startCamera() {
  if (startingCameraPromise) return startingCameraPromise;
  startingCameraPromise = (async () => {
    const hadStream = Boolean(stream);
    if (stream) {
      stopMediaStream(stream);
      stream = null;
      // Android Camera2 HAL needs a brief release window before re-opening another lens
      if (hadStream) await new Promise((r) => setTimeout(r, 150));
    }

    const isPortraitPhone = window.innerHeight > window.innerWidth && window.innerWidth < 768;
    const idealW = isPortraitPhone ? 480 : 640;
    const idealH = isPortraitPhone ? 640 : 480;

    stream = await acquireCameraStream(facing, idealW, idealH);
    const v = $('#video');
    v.muted = true;
    v.playsInline = true;
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.srcObject = stream;

    try {
      await v.play();
    } catch (playErr) {
      const err = new Error(`video_play_blocked: ${playErr?.message || ''}`);
      err.name = 'NotAllowedError';
      throw err;
    }

    await waitForVideoReady(v, 4000);
    if (!v.videoWidth) {
      throw new Error('video_empty_dimensions');
    }

    const activeTrack = stream.getVideoTracks()[0];
    const actualFacing = activeTrack?.getSettings?.()?.facingMode || facing;
    if (activeTrack) {
      activeTrack.addEventListener('ended', () => {
        cameraReady = false;
        if (!document.hidden && started) {
          setTimeout(() => {
            startCamera().then(() => ensureScanLoop()).catch((e) => handleCameraError(e));
          }, 300);
        }
      }, { once: true });
    }

    cameraReady = true;
    emptyBrightFrames = 0;
    hideCamFallback();
    $('#cam').classList.remove('no-cam');
    $('#cam').classList.toggle('mirror', actualFacing !== 'environment');
    setCamStatus((modelsReady && dbReady) ? 'พร้อมสแกน 106 จุดอัตโนมัติ' : 'กล้องพร้อมแล้ว · กำลังโหลดระบบสแกน…', 'live');
    $('#camHint').textContent = 'มองตรงที่กล้อง สแกนอัตโนมัติทั้งหน้าปกติ ยิ้ม ใส่แมสก์ หรือบาดเจ็บ';
    if (detectorReady) ensureScanLoop();
  })();
  try {
    return await startingCameraPromise;
  } finally {
    startingCameraPromise = null;
  }
}

$('#btnRetryCam').addEventListener('click', async () => {
  const btn = $('#btnRetryCam');
  btn.disabled = true;
  setCamStatus('กำลังเปิดกล้อง…', '');
  try {
    preloadModels().catch(() => {});
    await startCamera();
    ensureScanLoop();
    toast('เปิดกล้องสแกนพร้อมใช้งานแล้ว', 'ok');
  } catch (e) {
    handleCameraError(e);
    toast('เปิดกล้องสดไม่สำเร็จ สามารถใช้ปุ่มถ่ายรูปสแกนด้านล่างได้ทันที', 'bad');
  } finally {
    btn.disabled = false;
  }
});

$('#btnCopyExternal').addEventListener('click', async () => {
  const url = window.location.href;
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
    else {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast('คัดลอกลิงก์แล้ว วางเปิดใน Chrome หรือ Safari ได้เลย', 'ok');
  } catch {
    toast('กดเมนูมุมขวาบนแล้วเลือก "เปิดในเบราว์เซอร์เริ่มต้น"', '');
  }
});

$('#btnFlip').addEventListener('click', async () => {
  facing = facing === 'user' ? 'environment' : 'user';
  prevDesc = null;
  prevWideDesc = null;
  prevUpperDesc = null;
  clearOverlay();
  try {
    await startCamera();
    ensureScanLoop();
  } catch {
    facing = facing === 'user' ? 'environment' : 'user';
    toast('ไม่สามารถสลับกล้องบนอุปกรณ์นี้ได้', 'bad');
    try { await startCamera(); } catch { /* ignore */ }
  }
});

function setFaceStatePill(text = '', warn = false) {
  const pill = $('#faceStatePill');
  if (!text) {
    pill.classList.add('hidden');
    pill.textContent = '';
    return;
  }
  pill.textContent = text;
  pill.className = `face-state${warn ? ' warn' : ''}`;
}

$('#btnToggleLandmarks').addEventListener('click', () => {
  cfg.landmarks = !cfg.landmarks;
  saveCfg();
  $('#btnToggleLandmarks').classList.toggle('on', cfg.landmarks);
  if ($('#cfgLandmarks')) $('#cfgLandmarks').checked = cfg.landmarks;
  toast(cfg.landmarks ? 'เปิดแสดงเส้นตรวจจับดวงตาและใบหน้า' : 'ซ่อนเส้นตรวจจับจุดใบหน้า', '');
});

$('#btnPause').addEventListener('click', () => {
  scanning = !scanning;
  setUseIcon($('#btnPause'), scanning ? 'i-pause' : 'i-play');
  $('#btnPause').setAttribute('aria-label', scanning ? 'หยุดสแกน' : 'เริ่มสแกน');
  $('#cam').classList.toggle('paused', !scanning);
  if (scanning && cameraReady) setCamStatus('พร้อมสแกนใบหน้าและดวงตา', 'live');
  else {
    setCamStatus('หยุดสแกนชั่วคราว', '');
    clearOverlay();
  }
});

// Ultra-fast 24x24 brightness/WB probe: skips full-frame getImageData completely in normal lighting (<0.2ms/frame)
const probeCanvas = document.createElement('canvas');
probeCanvas.width = 24;
probeCanvas.height = 24;
const probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });

function autoEnhanceOffscreen(ctx, w, h) {
  probeCtx.drawImage(ctx.canvas, 0, 0, w, h, 0, 0, 24, 24);
  const pd = probeCtx.getImageData(4, 3, 16, 18).data;
  let sumL = 0, sumR = 0, sumG = 0, sumB = 0, cnt = 0;
  for (let i = 0; i < pd.length; i += 4) {
    const r = pd[i], g = pd[i + 1], b = pd[i + 2];
    sumR += r; sumG += g; sumB += b;
    sumL += r * 0.299 + g * 0.587 + b * 0.114;
    cnt++;
  }
  if (!cnt) return;
  const avgL = sumL / cnt;
  const avgR = sumR / cnt, avgG = sumG / cnt, avgB = sumB / cnt;
  const avgRGB = (avgR + avgG + avgB) / 3 || 1;
  const wbR = 1 + (Math.min(1.25, Math.max(0.8, avgRGB / (avgR || 1))) - 1) * 0.35;
  const wbG = 1 + (Math.min(1.25, Math.max(0.8, avgRGB / (avgG || 1))) - 1) * 0.35;
  const wbB = 1 + (Math.min(1.25, Math.max(0.8, avgRGB / (avgB || 1))) - 1) * 0.35;
  const gain = avgL < 105 ? Math.min(1.75, 126 / Math.max(26, avgL)) : 1;
  if (gain === 1 && Math.abs(wbR - 1) < 0.05 && Math.abs(wbB - 1) < 0.05) return;

  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const gR = gain * wbR, gG = gain * wbG, gB = gain * wbB;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] * gR, g = d[i + 1] * gG, b = d[i + 2] * gB;
    d[i] = r > 255 ? 255 : r;
    d[i + 1] = g > 255 ? 255 : g;
    d[i + 2] = b > 255 ? 255 : b;
  }
  ctx.putImageData(img, 0, 0);
}

// Fast Laplacian variance check inside the detected face box to skip motion-blurred frames
function faceSharpness(ctx, box, maxW, maxH) {
  const x = Math.max(2, Math.floor(box.x));
  const y = Math.max(2, Math.floor(box.y));
  const w = Math.min(maxW - x - 2, Math.floor(box.width));
  const h = Math.min(maxH - y - 2, Math.floor(box.height));
  if (w < 24 || h < 24) return 999;
  const d = ctx.getImageData(x, y, w, h).data;
  const luma = (px, py) => {
    const idx = (py * w + px) * 4;
    return d[idx] * 0.3 + d[idx + 1] * 0.59 + d[idx + 2] * 0.11;
  };
  let sum = 0, sumSq = 0, n = 0;
  for (let py = 2; py < h - 2; py += 4) {
    for (let px = 2; px < w - 2; px += 4) {
      const lap = 4 * luma(px, py) - luma(px - 2, py) - luma(px + 2, py) - luma(px, py - 2) - luma(px, py + 2);
      sum += lap;
      sumSq += lap * lap;
      n++;
    }
  }
  if (!n) return 999;
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

// Detect surgical mask / gauze / bandage covering the lower face by comparing forehead vs mouth-chin chromaticity
function detectLowerFaceOcclusion(ctx, lm, box, maxW, maxH) {
  try {
    const p = lm.positions;
    const sampleRegion = (cx, cy, rw, rh) => {
      const x = Math.max(0, Math.min(maxW - 4, Math.floor(cx - rw / 2)));
      const y = Math.max(0, Math.min(maxH - 4, Math.floor(cy - rh / 2)));
      const w = Math.max(4, Math.min(maxW - x, Math.floor(rw)));
      const h = Math.max(4, Math.min(maxH - y, Math.floor(rh)));
      const d = ctx.getImageData(x, y, w, h).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 8) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      return n ? [r / n, g / n, b / n] : [128, 128, 128];
    };
    const browMid = ptAvg(p.slice(19, 25));
    const eyeMid = ptAvg(p.slice(36, 48));
    const foreheadY = browMid.y - (eyeMid.y - browMid.y) * 0.65;
    const mouthMid = ptAvg([p[48], p[54], p[51], p[57]]);
    const upper = sampleRegion(browMid.x, foreheadY, box.width * 0.34, box.height * 0.14);
    const lower = sampleRegion(mouthMid.x, mouthMid.y, box.width * 0.42, box.height * 0.22);
    // Warm skin has R > B clearly; masks/gauze/black masks shift color strongly away from upper skin
    const upperWarmth = upper[0] - upper[2];
    const lowerWarmth = lower[0] - lower[2];
    const colorDelta = Math.hypot(upper[0] - lower[0], upper[1] - lower[1], upper[2] - lower[2]);
    return (upperWarmth > 14 && lowerWarmth < 4 && colorDelta > 36) || colorDelta > 68;
  } catch { return false; }
}

// Official InsightFace ArcFace 112x112 5-point canonical alignment targets
const ARC_DST = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];
// Wide 0.78x alignment keeping BOTH ears, full eyebrows, hairline, and full jaw/chin inside 112x112
const ARC_WIDE = ARC_DST.map(([x, y]) => [56 + (x - 56) * 0.78, 54 + (y - 54) * 0.78]);
// Rigid 3-point upper-face anchors (left pupil, right pupil, nose tip) — 100% invariant to smiling, laughing, talking, masks, or jaw bandages
const ARC_DST_UPPER = ARC_DST.slice(0, 3);
const ARC_WIDE_UPPER = ARC_WIDE.slice(0, 3);

const lm106Canvas = document.createElement('canvas');
lm106Canvas.width = 192;
lm106Canvas.height = 192;
const lm106Ctx = lm106Canvas.getContext('2d', { willReadFrequently: true });

const arcAlignCanvas = document.createElement('canvas');
arcAlignCanvas.width = 112;
arcAlignCanvas.height = 112;
const arcAlignCtx = arcAlignCanvas.getContext('2d', { willReadFrequently: true });

// InsightFace 2d106det.onnx: 106 precision points across eyes+pupils, full eyebrows, nose+nostrils, lips, and 33-pt ear-to-ear jaw contour
async function detect106FromCanvas(srcCanvas, box) {
  if (!lm106Sess || !box) return null;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const side = Math.max(box.width, box.height) * 1.5;
  const scale = 192 / (side || 1);
  lm106Ctx.setTransform(1, 0, 0, 1, 0, 0);
  lm106Ctx.fillStyle = '#000';
  lm106Ctx.fillRect(0, 0, 192, 192);
  lm106Ctx.setTransform(scale, 0, 0, scale, 96 - cx * scale, 96 - cy * scale);
  lm106Ctx.drawImage(srcCanvas, 0, 0);
  const d = lm106Ctx.getImageData(0, 0, 192, 192).data;
  const stride = 192 * 192;
  const buf = new Float32Array(3 * stride);
  for (let i = 0; i < stride; i++) {
    buf[i] = d[i * 4];
    buf[stride + i] = d[i * 4 + 1];
    buf[2 * stride + i] = d[i * 4 + 2];
  }
  const res = await lm106Sess.run({ [lm106Sess.inputNames[0]]: new ort.Tensor('float32', buf, [1, 3, 192, 192]) });
  const raw = res[lm106Sess.outputNames[0]].data;
  const pts = new Array(106);
  const half = side / 2;
  for (let i = 0; i < 106; i++) {
    pts[i] = { x: cx + raw[i * 2] * half, y: cy + raw[i * 2 + 1] * half };
  }
  return pts;
}

function get5Pts106(p) {
  return [
    [p[38].x, p[38].y],
    [p[88].x, p[88].y],
    [p[86].x, p[86].y],
    [p[52].x, p[52].y],
    [p[61].x, p[61].y],
  ];
}

function get3Pts106(p) {
  return [
    [p[38].x, p[38].y],
    [p[88].x, p[88].y],
    [p[86].x, p[86].y],
  ];
}

function get5PtsFrom68(lm) {
  const p = lm.positions;
  const le = ptAvg(p.slice(36, 42));
  const re = ptAvg(p.slice(42, 48));
  return [[le.x, le.y], [re.x, re.y], [p[30].x, p[30].y], [p[48].x, p[48].y], [p[54].x, p[54].y]];
}

function get3PtsFrom68(lm) {
  const p = lm.positions;
  const le = ptAvg(p.slice(36, 42));
  const re = ptAvg(p.slice(42, 48));
  return [[le.x, le.y], [re.x, re.y], [p[30].x, p[30].y]];
}

// 18-feature full-face biometric anatomy from InsightFace 106 points:
// Eyes (0..3), Eyebrows (4..7), Nose (8..11), Ear-line & Jaw (12..15), Mouth (16..17)
function extractAnatomy106(p) {
  if (!p || p.length < 106) return null;
  const le = p[38], re = p[88];
  const iod = ptDist(le, re);
  if (iod < 8) return null;
  const eyeMid = { x: (le.x + re.x) / 2, y: (le.y + re.y) / 2 };
  const lEyeW = ptDist(p[35], p[39]);
  const rEyeW = ptDist(p[89], p[93]);
  const lEyeH = ptDist(p[40], p[33]);
  const rEyeH = ptDist(p[94], p[87]);
  return [
    ((lEyeW + rEyeW) / 2) / iod,
    ptDist(p[39], p[89]) / iod,
    ptDist(p[35], p[93]) / iod,
    ((lEyeH + rEyeH) / 2) / iod,
    ptDist(p[43], p[101]) / iod,
    ptDist(p[46], p[97]) / iod,
    ((ptDist(p[49], le) + ptDist(p[104], re)) / 2) / iod,
    ((ptDist(p[49], p[45]) + ptDist(p[104], p[99])) / 2) / iod,
    ptDist(p[72], p[86]) / iod,
    ptDist(eyeMid, p[86]) / iod,
    ptDist(p[77], p[83]) / iod,
    ptDist(p[72], p[80]) / iod,
    ptDist(p[1], p[17]) / iod,
    ptDist(p[12], p[28]) / iod,
    ptDist(p[16], p[32]) / iod,
    ptDist(eyeMid, p[0]) / iod,
    ptDist(p[52], p[61]) / iod,
    ptDist(p[80], p[71]) / iod,
  ].map((v) => Math.round(v * 1000) / 1000);
}

function analyze106Face(p, expressions) {
  if (!p || p.length < 106) return null;
  const le = p[38], re = p[88];
  const iod = ptDist(le, re);
  if (iod < 8) return null;
  const lEar = ptDist(p[40], p[33]) / (ptDist(p[35], p[39]) || 1);
  const rEar = ptDist(p[94], p[87]) / (ptDist(p[89], p[93]) || 1);
  const ear = (lEar + rEar) / 2;
  const mouthW = ptDist(p[52], p[61]) || 1;
  const mouthH = ptDist(p[62], p[71]);
  const mar = mouthH / mouthW;
  const mouthRatio = mouthW / iod;
  const rollRad = Math.atan2(re.y - le.y, re.x - le.x);
  const rollDeg = rollRad * (180 / Math.PI);
  const dLeftEar = ptDist(p[86], p[1]);
  const dRightEar = ptDist(p[86], p[17]);
  const yawRatio = dLeftEar / (dRightEar || 1);
  const frontalScore = Math.max(0.4, 1 - Math.abs(Math.log(Math.max(0.35, Math.min(2.8, yawRatio)))) * 0.7);
  // Detect both big open smiles AND subtle closed-lip smiles (mouth widening + lip lift)
  const smiling = (expressions?.happy || 0) >= 0.28 || (mouthRatio >= 0.89 && mar >= 0.12);
  const painOrDiscomfort = (expressions?.sad || 0) >= 0.42 || (expressions?.fearful || 0) >= 0.38 || (expressions?.disgusted || 0) >= 0.42;
  const mouthMoving = mar >= 0.20 || mouthRatio >= 0.94;
  const squinting = ear >= 0.055 && ear < 0.18;
  // Never misclassify smiling eyes (Duchenne squint) as a closed-eye blink
  const fullyBlinking = !smiling && ear < 0.055;
  const tilted = Math.abs(rollDeg) >= 11 && Math.abs(rollDeg) <= 48;
  return {
    ear, mar, rollDeg, yawRatio, frontalScore, tilted,
    smiling, painOrDiscomfort, mouthMoving, squinting, fullyBlinking,
    geo: extractAnatomy106(p),
  };
}

function detectLowerFaceOcclusion106(ctx, p, box, maxW, maxH) {
  try {
    const sampleRegion = (cx, cy, rw, rh) => {
      const x = Math.max(0, Math.min(maxW - 4, Math.floor(cx - rw / 2)));
      const y = Math.max(0, Math.min(maxH - 4, Math.floor(cy - rh / 2)));
      const w = Math.max(4, Math.min(maxW - x, Math.floor(rw)));
      const h = Math.max(4, Math.min(maxH - y, Math.floor(rh)));
      const d = ctx.getImageData(x, y, w, h).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 8) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      return n ? [r / n, g / n, b / n] : [128, 128, 128];
    };
    const browMid = ptAvg([p[49], p[46], p[97], p[104]]);
    const eyeMid = ptAvg([p[38], p[88]]);
    const foreheadY = browMid.y - (eyeMid.y - browMid.y) * 0.65;
    const mouthMid = ptAvg([p[52], p[61], p[62], p[71]]);
    const upper = sampleRegion(browMid.x, foreheadY, box.width * 0.34, box.height * 0.14);
    const lower = sampleRegion(mouthMid.x, mouthMid.y, box.width * 0.42, box.height * 0.22);
    const upperWarmth = upper[0] - upper[2];
    const lowerWarmth = lower[0] - lower[2];
    const colorDelta = Math.hypot(upper[0] - lower[0], upper[1] - lower[1], upper[2] - lower[2]);
    return (upperWarmth > 14 && lowerWarmth < 4 && colorDelta > 36) || colorDelta > 68;
  } catch { return false; }
}

function fitSim2D(src, dst) {
  let sx = 0, sy = 0, dx = 0, dy = 0;
  const n = src.length;
  for (let i = 0; i < n; i++) { sx += src[i][0]; sy += src[i][1]; dx += dst[i][0]; dy += dst[i][1]; }
  sx /= n; sy /= n; dx /= n; dy /= n;
  let numA = 0, numB = 0, den = 0;
  for (let i = 0; i < n; i++) {
    const ux = src[i][0] - sx, uy = src[i][1] - sy;
    const vx = dst[i][0] - dx, vy = dst[i][1] - dy;
    numA += ux * vx + uy * vy;
    numB += ux * vy - uy * vx;
    den += ux * ux + uy * uy;
  }
  const a = numA / (den || 1), b = numB / (den || 1);
  return { a, b, tx: dx - (a * sx - b * sy), ty: dy - (b * sx + a * sy) };
}

// Automatically aligns & deskews any head tilt into 112x112 ArcFace space (canonical OR wide ear-to-ear, optional flip-TTA & mask)
async function embedArcFaceAligned(srcCanvas, pts5, dst = ARC_DST, { flip = false, maskLower = false } = {}) {
  if (!arcSess || !pts5?.length) return null;
  const { a, b, tx, ty } = fitSim2D(pts5, dst);
  arcAlignCtx.setTransform(1, 0, 0, 1, 0, 0);
  arcAlignCtx.fillStyle = '#808080';
  arcAlignCtx.fillRect(0, 0, 112, 112);
  if (flip) {
    arcAlignCtx.translate(112, 0);
    arcAlignCtx.scale(-1, 1);
  }
  arcAlignCtx.transform(a, b, -b, a, tx, ty);
  arcAlignCtx.drawImage(srcCanvas, 0, 0);
  if (maskLower) {
    arcAlignCtx.setTransform(1, 0, 0, 1, 0, 0);
    arcAlignCtx.fillStyle = '#dce7ee';
    arcAlignCtx.fillRect(0, 68, 112, 44);
  }
  const data = arcAlignCtx.getImageData(0, 0, 112, 112).data;
  const stride = 112 * 112;
  const buf = new Float32Array(3 * stride);
  for (let i = 0; i < stride; i++) {
    buf[i] = (data[i * 4] - 127.5) / 127.5;
    buf[stride + i] = (data[i * 4 + 1] - 127.5) / 127.5;
    buf[2 * stride + i] = (data[i * 4 + 2] - 127.5) / 127.5;
  }
  const feeds = { [arcSess.inputNames[0]]: new ort.Tensor('float32', buf, [1, 3, 112, 112]) };
  const res = await arcSess.run(feeds);
  const out = Float32Array.from(res[arcSess.outputNames[0]].data);
  let norm = 0;
  for (let i = 0; i < out.length; i++) norm += out[i] * out[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

async function embedArcFaceFlipTTA(srcCanvas, pts5, dst = ARC_DST, maskLower = false) {
  const e1 = await embedArcFaceAligned(srcCanvas, pts5, dst, { flip: false, maskLower });
  if (!e1) return null;
  const e2 = await embedArcFaceAligned(srcCanvas, pts5, dst, { flip: true, maskLower });
  if (!e2) return e1;
  const fused = new Float32Array(DIM);
  let n = 0;
  for (let i = 0; i < DIM; i++) { const v = e1[i] + e2[i]; fused[i] = v; n += v * v; }
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < DIM; i++) fused[i] /= n;
  return fused;
}

function cropLiveThumb(srcCanvas, box) {
  try {
    const side = Math.max(box.width, box.height) * 1.45;
    const sx = Math.max(0, Math.min(srcCanvas.width - side, box.x + box.width / 2 - side / 2));
    const sy = Math.max(0, Math.min(srcCanvas.height - side, box.y + box.height / 2 - side / 2));
    const tc = document.createElement('canvas');
    tc.width = 180; tc.height = 180;
    tc.getContext('2d').drawImage(
      srcCanvas, sx, sy, Math.min(side, srcCanvas.width), Math.min(side, srcCanvas.height), 0, 0, 180, 180,
    );
    return tc.toDataURL('image/jpeg', 0.8);
  } catch { return ''; }
}

function blendUnitVec(prev, cur, curWeight) {
  if (!prev || !cur) return cur;
  const out = new Float32Array(DIM);
  let n = 0;
  const pw = 1 - curWeight;
  for (let i = 0; i < DIM; i++) {
    const v = cur[i] * curWeight + prev[i] * pw;
    out[i] = v;
    n += v * v;
  }
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < DIM; i++) out[i] /= n;
  return out;
}

// 18-feature full-face anatomy similarity (Eyes + Eyebrows + Nose + Ear-line/Jaw + adaptive neutral Mouth)
// Automatically skips eye-opening height [3] when smiling/squinting and mouth [16,17] when smiling/talking/occluded
function geoTraitSimilarity(a, b, { includeMouth = true, includeEyeHeight = true } = {}) {
  if (!a || !b || a.length !== b.length || a.length < 6) return 0;
  const limit = (a.length === 18 && !includeMouth) ? 16 : a.length;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < limit; i++) {
    if (a.length === 18 && i === 3 && !includeEyeHeight) continue;
    const mu = geoStats?.mu?.[i] ?? 0;
    const sd = geoStats?.std?.[i] || 0.05;
    const za = (a[i] - mu) / sd;
    const zb = (b[i] - mu) / sd;
    dot += za * zb;
    na += za * za;
    nb += zb * zb;
  }
  const den = Math.sqrt(na * nb);
  return den > 1e-4 ? dot / den : 0;
}

let maxRawCosBuf = new Float32Array(0);
let maxCenCosBuf = new Float32Array(0);
let wideRawCosBuf = new Float32Array(0);
let wideCenCosBuf = new Float32Array(0);
let upperRawCosBuf = new Float32Array(0);
let upperCenCosBuf = new Float32Array(0);

function ensureScoreBufs(N) {
  if (maxRawCosBuf.length !== N) {
    maxRawCosBuf = new Float32Array(N);
    maxCenCosBuf = new Float32Array(N);
    wideRawCosBuf = new Float32Array(N);
    wideCenCosBuf = new Float32Array(N);
    upperRawCosBuf = new Float32Array(N);
    upperCenCosBuf = new Float32Array(N);
  }
}

function scoreChannelVecs(desc512, rawData, cenData, idxArr, mu, rawBuf, cenBuf) {
  rawBuf.fill(-9);
  cenBuf.fill(-9);
  const qCen = centerVec512(desc512, mu);
  const total = idxArr.length;
  for (let k = 0; k < total; k++) {
    const base = k * DIM;
    let rCos = 0, cCos = 0;
    for (let j = 0; j < DIM; j += 4) {
      rCos += desc512[j] * rawData[base + j]
        + desc512[j + 1] * rawData[base + j + 1]
        + desc512[j + 2] * rawData[base + j + 2]
        + desc512[j + 3] * rawData[base + j + 3];
      cCos += qCen[j] * cenData[base + j]
        + qCen[j + 1] * cenData[base + j + 1]
        + qCen[j + 2] * cenData[base + j + 2]
        + qCen[j + 3] * cenData[base + j + 3];
    }
    const si = idxArr[k];
    if (rCos > rawBuf[si]) rawBuf[si] = rCos;
    if (cCos > cenBuf[si]) cenBuf[si] = cCos;
  }
}

function bestMatch(desc512, liveGeo, channel = 'full', geoOpts = {}) {
  const isUpper = channel === 'upper';
  const isWide = channel === 'wide';
  const rawData = isUpper ? upperRawData : isWide ? wideRawData : refRawData;
  const cenData = isUpper ? upperCenteredData : isWide ? wideCenteredData : refCenteredData;
  const idxArr = isUpper ? upperRefStudentIdx : isWide ? wideRefStudentIdx : refStudentIdx;
  const stuMean = isUpper ? upperStuMean : isWide ? wideStuMean : fullStuMean;
  const stuStd = isUpper ? upperStuStd : isWide ? wideStuStd : fullStuStd;
  const hasVec = isUpper ? upperHasVec : isWide ? wideHasVec : fullHasVec;
  const mu = isUpper ? arcMuUpper : isWide ? arcMuWide : arcMuFull;

  const N = students.length;
  if (!idxArr.length) return { s: null, cos: -1, cenCos: -1, z: -9, margin: 0, channel };
  ensureScoreBufs(N);
  scoreChannelVecs(desc512, rawData, cenData, idxArr, mu, maxRawCosBuf, maxCenCosBuf);

  const gOpts = { includeMouth: (geoOpts.includeMouth ?? true) && !isUpper, includeEyeHeight: geoOpts.includeEyeHeight ?? true };
  let qSum = 0, qSum2 = 0, qCnt = 0;
  for (let i = 0; i < N; i++) {
    if (!hasVec[i] || maxCenCosBuf[i] < -5) continue;
    const geoBonus = liveGeo && students[i].g ? geoTraitSimilarity(liveGeo, students[i].g, gOpts) * 0.024 : 0;
    const score = maxCenCosBuf[i] + geoBonus;
    maxCenCosBuf[i] = score;
    qSum += score;
    qSum2 += score * score;
    qCnt++;
  }

  if (qCnt < 2) return { s: null, cos: -1, cenCos: -1, z: -9, margin: 0, channel };
  const qMean = qSum / qCnt;
  const qStd = Math.sqrt(Math.max(0.0016, qSum2 / qCnt - qMean * qMean));

  let b1 = { i: -1, z: -99, cos: -1, cenCos: -1 };
  let b2 = { i: -1, z: -99, cos: -1, cenCos: -1 };
  for (let i = 0; i < N; i++) {
    if (!hasVec[i] || maxCenCosBuf[i] < -5) continue;
    const sVal = maxCenCosBuf[i];
    const zQ = (sVal - qMean) / qStd;
    const zT = (sVal - stuMean[i]) / (stuStd[i] || 0.08);
    const z = 0.5 * (zQ + zT);
    if (z > b1.z) {
      b2 = b1;
      b1 = { i, z, cos: maxRawCosBuf[i], cenCos: sVal };
    } else if (z > b2.z) {
      b2 = { i, z, cos: maxRawCosBuf[i], cenCos: sVal };
    }
  }

  return {
    s: b1.i >= 0 ? students[b1.i] : null,
    cos: b1.cos,
    cenCos: b1.cenCos,
    z: b1.z,
    margin: b1.z - b2.z,
    channel,
  };
}

// Single Unified 3-Channel Adaptive Fusion:
// Combines Canonical Inner-Face (Eyes/Brows/Nose/Mouth) + Wide Ear-to-Ear Whole-Face + Rigid 3-pt Upper-Face (Eyes/Brows/Nose) + 18-pt Anatomy
// Automatically adapts to neutral faces, big smiles, talking, masks, and chin/cheek injuries with ZERO manual mode switching
function bestUnifiedMatch(fullVec, wideVec, upperVec, liveGeo, { mouthActive = false, lowerOccluded = false, squinting = false } = {}) {
  const N = students.length;
  if (!refStudentIdx.length) return { s: null, cos: -1, cenCos: -1, z: -9, margin: 0, channel: 'unified' };
  ensureScoreBufs(N);

  const hasW = Boolean(wideVec && wideRefStudentIdx.length);
  const hasU = Boolean(upperVec && upperRefStudentIdx.length);
  scoreChannelVecs(fullVec, refRawData, refCenteredData, refStudentIdx, arcMuFull, maxRawCosBuf, maxCenCosBuf);
  if (hasW) scoreChannelVecs(wideVec, wideRawData, wideCenteredData, wideRefStudentIdx, arcMuWide, wideRawCosBuf, wideCenCosBuf);
  if (hasU) scoreChannelVecs(upperVec, upperRawData, upperCenteredData, upperRefStudentIdx, arcMuUpper, upperRawCosBuf, upperCenCosBuf);

  const gOpts = { includeMouth: !mouthActive && !lowerOccluded, includeEyeHeight: !squinting };
  let qSumF = 0, qSum2F = 0, qCntF = 0;
  let qSumW = 0, qSum2W = 0, qCntW = 0;
  let qSumU = 0, qSum2U = 0, qCntU = 0;
  for (let i = 0; i < N; i++) {
    const geoBonus = liveGeo && students[i].g ? geoTraitSimilarity(liveGeo, students[i].g, gOpts) * 0.024 : 0;
    if (fullHasVec[i] && maxCenCosBuf[i] > -5) {
      const sf = maxCenCosBuf[i] + geoBonus;
      maxCenCosBuf[i] = sf;
      qSumF += sf; qSum2F += sf * sf; qCntF++;
    }
    if (hasW && wideHasVec[i] && wideCenCosBuf[i] > -5) {
      const sw = wideCenCosBuf[i];
      qSumW += sw; qSum2W += sw * sw; qCntW++;
    }
    if (hasU && upperHasVec[i] && upperCenCosBuf[i] > -5) {
      const su = upperCenCosBuf[i] + geoBonus * 0.85;
      upperCenCosBuf[i] = su;
      qSumU += su; qSum2U += su * su; qCntU++;
    }
  }
  if (qCntF < 2) return { s: null, cos: -1, cenCos: -1, z: -9, margin: 0, channel: 'unified' };
  const qMeanF = qSumF / qCntF, qStdF = Math.sqrt(Math.max(0.0016, qSum2F / qCntF - qMeanF * qMeanF));
  const qMeanW = qCntW >= 2 ? qSumW / qCntW : 0;
  const qStdW = qCntW >= 2 ? Math.sqrt(Math.max(0.0016, qSum2W / qCntW - qMeanW * qMeanW)) : 0.1;
  const qMeanU = qCntU >= 2 ? qSumU / qCntU : 0;
  const qStdU = qCntU >= 2 ? Math.sqrt(Math.max(0.0016, qSum2U / qCntU - qMeanU * qMeanU)) : 0.1;

  // Expression-, hairstyle-, mustache-, and occlusion-adaptive channel fusion:
  // - If wide (hair+ears) drops sharply below inner-face (new haircut/bangs), suppress wide weight so hair never hurts match
  // - If upper (mustache/beard-free eyes+brows+nose) clearly outperforms full, shift weight toward upper automatically
  const baseWFull = lowerOccluded ? 0.14 : mouthActive ? 0.36 : 0.46;
  const baseWWide = lowerOccluded ? 0.20 : mouthActive ? 0.22 : 0.24;
  const baseWUpper = lowerOccluded ? 0.66 : mouthActive ? 0.42 : 0.30;

  let b1 = { i: -1, z: -99, cos: -1, cenCos: -1 };
  let b2 = { i: -1, z: -99, cos: -1, cenCos: -1 };
  let f1 = { i: -1, z: -99, cos: -1, cenCos: -1 };
  let f2 = { i: -1, z: -99, cos: -1, cenCos: -1 };
  let u1 = { i: -1, z: -99, cos: -1, cenCos: -1 };
  let u2 = { i: -1, z: -99, cos: -1, cenCos: -1 };

  for (let i = 0; i < N; i++) {
    if (!fullHasVec[i] || maxCenCosBuf[i] < -5) continue;
    const zF = 0.5 * ((maxCenCosBuf[i] - qMeanF) / qStdF + (maxCenCosBuf[i] - fullStuMean[i]) / (fullStuStd[i] || 0.08));
    if (zF > f1.z) { f2 = f1; f1 = { i, z: zF, cos: maxRawCosBuf[i], cenCos: maxCenCosBuf[i] }; }
    else if (zF > f2.z) { f2 = { i, z: zF, cos: maxRawCosBuf[i], cenCos: maxCenCosBuf[i] }; }

    const validW = hasW && wideHasVec[i] && wideCenCosBuf[i] > -5 && qCntW >= 2;
    const validU = hasU && upperHasVec[i] && upperCenCosBuf[i] > -5 && qCntU >= 2;
    const zW = validW ? 0.5 * ((wideCenCosBuf[i] - qMeanW) / qStdW + (wideCenCosBuf[i] - wideStuMean[i]) / (wideStuStd[i] || 0.08)) : -99;
    const zU = validU ? 0.5 * ((upperCenCosBuf[i] - qMeanU) / qStdU + (upperCenCosBuf[i] - upperStuMean[i]) / (upperStuStd[i] || 0.08)) : -99;

    if (validU) {
      if (zU > u1.z) { u2 = u1; u1 = { i, z: zU, cos: upperRawCosBuf[i], cenCos: upperCenCosBuf[i] }; }
      else if (zU > u2.z) { u2 = { i, z: zU, cos: upperRawCosBuf[i], cenCos: upperCenCosBuf[i] }; }
    }

    const coreZ = validU ? Math.max(zF, zU) : zF;
    const mustacheShift = !lowerOccluded && validU && (zU > zF + 0.25);
    const wFull = mustacheShift ? 0.34 : baseWFull;
    const wUpper = mustacheShift ? 0.61 : baseWUpper;
    const wWide = !validW ? 0 : (zW < coreZ - 0.55) ? 0.05 : (zW < coreZ - 0.25) ? 0.14 : baseWWide;

    let wSum = wFull;
    let zSum = wFull * zF;
    let cSum = wFull * maxRawCosBuf[i];
    if (validW) { wSum += wWide; zSum += wWide * zW; cSum += wWide * wideRawCosBuf[i]; }
    if (validU) { wSum += wUpper; zSum += wUpper * zU; cSum += wUpper * upperRawCosBuf[i]; }

    const z = zSum / wSum;
    const cos = cSum / wSum;
    if (z > b1.z) { b2 = b1; b1 = { i, z, cos, cenCos: maxCenCosBuf[i] }; }
    else if (z > b2.z) { b2 = { i, z, cos, cenCos: maxCenCosBuf[i] }; }
  }

  const agreeFU = Boolean(f1.i >= 0 && f1.i === u1.i && f1.i === b1.i);
  const fused = {
    s: b1.i >= 0 ? students[b1.i] : null,
    cos: b1.cos,
    cenCos: b1.cenCos,
    z: b1.z,
    margin: b1.z - b2.z,
    channel: 'unified',
    agreeFU,
  };
  const upperOnly = {
    s: u1.i >= 0 ? students[u1.i] : null,
    cos: u1.cos,
    cenCos: u1.cenCos,
    z: u1.z,
    margin: u1.z - u2.z,
    channel: 'upper',
    agreeFU: Boolean(f1.i >= 0 && f1.i === u1.i),
  };
  const fullOnly = {
    s: f1.i >= 0 ? students[f1.i] : null,
    cos: f1.cos,
    cenCos: f1.cenCos,
    z: f1.z,
    margin: f1.z - f2.z,
    channel: 'full',
    agreeFU: Boolean(f1.i >= 0 && f1.i === u1.i),
  };

  // Automatic self-rescue for mustaches/beards, masks/bandages, or dramatic hairstyle/bangs changes:
  const upperStrong = upperOnly.s && upperOnly.cos >= 0.33 && upperOnly.z >= 3.85 && upperOnly.margin >= 1.00;
  if (upperStrong && (lowerOccluded ? upperOnly.z >= fused.z - 0.10 : (upperOnly.z > fused.z + 0.12 || (fused.cos < 0.36 && upperOnly.cos >= fused.cos + 0.03)))) {
    return upperOnly;
  }
  if (fullOnly.s && fullOnly.cos >= 0.35 && fullOnly.z >= 3.90 && fullOnly.margin >= 0.95 && fullOnly.z > fused.z + 0.15) {
    return fullOnly;
  }
  return fused;
}

let hudTarget = null;
let hudCurrent = null;
let hudRafId = null;
let hudMatchActive = false;
let matchLockPending = false;
let hudMatchPaintTs = 0;
let hudMatchFrames = 0;
let hudMatchRevealCb = null;
let hudMatchSafetyTimer = null;

function clearOverlay() {
  hudTarget = null;
  hudCurrent = null;
  hudMatchActive = false;
  matchLockPending = false;
  hudMatchPaintTs = 0;
  hudMatchFrames = 0;
  hudMatchRevealCb = null;
  clearTimeout(hudMatchSafetyTimer);
  hudMatchSafetyTimer = null;
  if (hudRafId) {
    cancelAnimationFrame(hudRafId);
    hudRafId = null;
  }
  const c = $('#overlay');
  if (c && c.width && c.height) c.getContext('2d').clearRect(0, 0, c.width, c.height);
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

function buildSmoothPath(ctx, pts, close = false) {
  if (!pts.length) return;
  ctx.beginPath();
  if (pts.length < 3) {
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  } else if (close) {
    const firstMidX = (pts[pts.length - 1].x + pts[0].x) / 2;
    const firstMidY = (pts[pts.length - 1].y + pts[0].y) / 2;
    ctx.moveTo(firstMidX, firstMidY);
    for (let i = 0; i < pts.length; i++) {
      const curr = pts[i];
      const next = pts[(i + 1) % pts.length];
      ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) / 2, (curr.y + next.y) / 2);
    }
    ctx.closePath();
  } else {
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
  }
}

// Fast double-pass neon glow (ZERO shadowBlur GPU cost — smooth 60fps on every phone!)
function glowStroke(ctx, lw, glowColor, coreColor) {
  ctx.strokeStyle = glowColor;
  ctx.lineWidth = lw * 2.7;
  ctx.stroke();
  ctx.strokeStyle = coreColor;
  ctx.lineWidth = lw;
  ctx.stroke();
}

function drawEarContour(ctx, topPt, midPt, lobePt, sideSign, ux, uy, vx, vy, iod, lw, glowColor, coreColor) {
  const earW = iod * 0.25;
  const tx = topPt.x, ty = topPt.y;
  const mx = midPt.x, my = midPt.y;
  const lx = lobePt.x, ly = lobePt.y;
  const ox = ux * sideSign, oy = uy * sideSign;

  // Anatomical outer ear curve (helix -> earlobe)
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.bezierCurveTo(
    tx + ox * earW * 0.92 - vx * earW * 0.36,
    ty + oy * earW * 0.92 - vy * earW * 0.36,
    mx + ox * earW * 1.18 + vx * earW * 0.08,
    my + oy * earW * 1.18 + vy * earW * 0.08,
    lx + ox * earW * 0.44 + vx * earW * 0.24,
    ly + oy * earW * 0.44 + vy * earW * 0.24,
  );
  ctx.quadraticCurveTo(lx + ox * earW * 0.14 + vx * earW * 0.16, ly + oy * earW * 0.14 + vy * earW * 0.16, lx, ly);
  glowStroke(ctx, lw, glowColor, coreColor);

  // Inner antihelix accent arc
  ctx.save();
  ctx.globalAlpha *= 0.52;
  ctx.beginPath();
  ctx.moveTo(tx + ox * earW * 0.20 + vx * earW * 0.14, ty + oy * earW * 0.20 + vy * earW * 0.14);
  ctx.quadraticCurveTo(
    mx + ox * earW * 0.66,
    my + oy * earW * 0.66,
    lx + ox * earW * 0.16 - vx * earW * 0.06,
    ly + oy * earW * 0.16 - vy * earW * 0.06,
  );
  ctx.strokeStyle = coreColor;
  ctx.lineWidth = lw * 0.85;
  ctx.stroke();
  ctx.restore();
}

const CONTOUR_JAW_EAR = [1, 9, 10, 11, 12, 13, 14, 15, 16, 2, 3, 4, 5, 6, 7, 8, 0, 24, 23, 22, 21, 20, 19, 18, 32, 31, 30, 29, 28, 27, 26, 25, 17];
const CONTOUR_LEYE = [35, 41, 40, 42, 39, 37, 33, 36];
const CONTOUR_REYE = [89, 95, 94, 96, 93, 91, 87, 90];
const CONTOUR_LBROW = [43, 48, 49, 51, 50, 46, 47, 45, 44];
const CONTOUR_RBROW = [97, 102, 103, 104, 105, 101, 100, 99, 98];
const CONTOUR_NOSE_BRIDGE = [72, 73, 74, 86];
const CONTOUR_NOSE_BASE = [77, 78, 79, 80, 85, 84, 83];
const CONTOUR_MOUTH_OUTER = [52, 64, 63, 71, 67, 68, 61, 58, 59, 53, 56, 55];
const CONTOUR_MOUTH_INNER = [52, 65, 54, 60, 57, 69, 61];
const HUD_MESH_106 = [
  [43, 35], [49, 40], [46, 39], [97, 89], [104, 94], [101, 93],
  [46, 72], [97, 72], [39, 72], [89, 72], [39, 77], [89, 83],
  [35, 1], [93, 17], [35, 12], [93, 28], [12, 77], [28, 83],
  [77, 52], [83, 61], [52, 4], [61, 20], [53, 0], [86, 52], [86, 61],
];

function extractScaledPts(pts106OrLm, scale) {
  let raw = null;
  if (Array.isArray(pts106OrLm) && pts106OrLm.length >= 106) raw = pts106OrLm;
  else if (pts106OrLm?.positions?.length >= 68) raw = pts106OrLm.positions;
  if (!raw) return null;
  const out = new Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const x = raw[i]?.x * scale;
    const y = raw[i]?.y * scale;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    out[i] = { x, y };
  }
  return out;
}

function extractBestScaledPts(pts106, lm68, scale) {
  return extractScaledPts(pts106, scale) || extractScaledPts(lm68, scale);
}

function renderFaceHudNow(state, fromRaf = false) {
  const v = $('#video');
  const c = $('#overlay');
  if (!v.videoWidth || !v.videoHeight || !state?.box) return;

  // Exact DPR-aware mathematical cover-projection: works identically on ALL iOS & Android phones (zero CSS object-fit:cover bugs!)
  const rect = c.getBoundingClientRect();
  if (rect.width < 20 || rect.height < 20) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = Math.round(rect.width * dpr);
  const ch = Math.round(rect.height * dpr);
  if (c.width !== cw || c.height !== ch) {
    c.width = cw;
    c.height = ch;
  }

  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, cw, ch);
  $('#cam').classList.add('has-face');

  const vw = v.videoWidth;
  const vh = v.videoHeight;
  const coverScale = Math.max(cw / vw, ch / vh);
  const offX = (cw - vw * coverScale) / 2;
  const offY = (ch - vh * coverScale) / 2;
  const mirror = $('#cam').classList.contains('mirror');
  const mapX = (vx) => {
    const sx = vx * coverScale + offX;
    return mirror ? (cw - sx) : sx;
  };
  const mapY = (vy) => vy * coverScale + offY;

  const { box, pts: rawPts, label, color, upperFocus } = state;
  const bx1 = mapX(box.x);
  const bx2 = mapX(box.x + box.width);
  const x = Math.min(bx1, bx2);
  const y = mapY(box.y);
  const w = Math.abs(bx2 - bx1);
  const h = box.height * coverScale;
  const corner = Math.max(16 * dpr, Math.min(30 * dpr, Math.min(w, h) * 0.22));
  const rad = 10 * dpr;

  const isMatched = String(color).includes('150');
  const isUnknown = String(color).includes('hsl(0');
  const hudAccent = isMatched ? '#42ffa8' : isUnknown ? '#ff5c6c' : '#38f2e6';
  const hudGlow = isMatched ? 'rgba(66,255,168,0.42)' : isUnknown ? 'rgba(255,92,108,0.24)' : 'rgba(56,242,230,0.28)';
  const hudMid = isMatched ? 'rgba(66,255,168,0.96)' : isUnknown ? 'rgba(255,92,108,0.85)' : 'rgba(56,242,230,0.90)';
  const hudSoft = isMatched ? 'rgba(66,255,168,0.28)' : isUnknown ? 'rgba(255,92,108,0.18)' : 'rgba(56,242,230,0.20)';
  const hudFill = isMatched ? 'rgba(66,255,168,0.16)' : isUnknown ? 'rgba(255,92,108,0.10)' : 'rgba(56,242,230,0.12)';
  const lw = Math.max(1.6 * dpr, Math.min(cw, ch) / 245);

  // Paint-guaranteed match-only biometric animation ("มีอนิเมะชั่นเส้นหน้าแค่ตอนสแกนติดละก็หายไป"):
  //   Frame 0 (sync): immediately visible upper-face sweep (revealFrac 0.35, alpha 0.96)
  //   0..180ms (from first real painted rAF): crisp top-to-bottom neon emerald laser sweep (0.35 -> 1.0)
  //   180..540ms : glowing full-face wireframe hold (forehead, ears, brows, eyes+iris pulse, nose, mouth, jaw)
  //   @540ms (+ >=4 painted frames): reveal student card smoothly!
  //   540..740ms : silky fade-out (1.0 -> 0.0) and auto-disappear via clearOverlay()!
  const now = performance.now();
  const isLockPhase = Boolean(isMatched && hudMatchActive);
  const showLockAnim = Boolean(cfg.landmarks && isLockPhase);
  let wireAlpha = 0;
  let revealFrac = 1;
  let pulseFrac = 0;
  let overallAlpha = 1;
  if (isLockPhase) {
    const dtM = (fromRaf && hudMatchPaintTs) ? (now - hudMatchPaintTs) : 0;
    if (hudMatchRevealCb && ((dtM >= 540 && hudMatchFrames >= 4) || dtM >= 680)) {
      const cb = hudMatchRevealCb;
      hudMatchRevealCb = null;
      clearTimeout(hudMatchSafetyTimer);
      hudMatchSafetyTimer = null;
      cb();
    }
    if (dtM >= 740 && !hudMatchRevealCb) {
      clearOverlay();
      return;
    }
    if (dtM < 180) {
      const t = dtM / 180;
      const ease = 1 - (1 - t) * (1 - t);
      revealFrac = 0.35 + 0.65 * ease;
      wireAlpha = 0.96 + 0.04 * t;
    } else if (dtM < 540) {
      revealFrac = 1;
      wireAlpha = 1;
      pulseFrac = (dtM - 180) / 360;
    } else {
      revealFrac = 1;
      wireAlpha = Math.max(0, 1 - (dtM - 540) / 200);
      overallAlpha = wireAlpha;
    }
  }

  const pts = rawPts ? rawPts.map((pt) => ({ x: mapX(pt.x), y: mapY(pt.y) })) : null;

  ctx.save();
  ctx.globalAlpha = overallAlpha;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (showLockAnim && pts && wireAlpha > 0.02) {
    ctx.save();
    ctx.globalAlpha = wireAlpha * overallAlpha;
    const sweepTop = y - h * 0.28;
    const sweepBot = y + h * 1.15;
    const sweepY = sweepTop + (sweepBot - sweepTop) * revealFrac;

    // Vertical top-to-bottom reveal clip during 0..150ms sweep
    if (revealFrac < 0.995) {
      ctx.beginPath();
      ctx.rect(0, 0, cw, sweepY);
      ctx.clip();
    }

    if (pts.length >= 106) {
      const p = pts;
      const pick = (idxs) => idxs.map((i) => p[i]);
      const le = p[38], re = p[88];
      const iod = Math.hypot(re.x - le.x, re.y - le.y) || 60;
      const ux = (re.x - le.x) / iod, uy = (re.y - le.y) / iod;
      let vx = -uy, vy = ux;
      if ((p[86].x - (le.x + re.x) / 2) * vx + (p[86].y - (le.y + re.y) / 2) * vy < 0) {
        vx = -vx; vy = -vy;
      }

      // 1) Thin biometric mesh web
      ctx.strokeStyle = hudSoft;
      ctx.lineWidth = Math.max(0.75 * dpr, lw * 0.52);
      ctx.beginPath();
      for (const [a, b] of HUD_MESH_106) {
        ctx.moveTo(p[a].x, p[a].y);
        ctx.lineTo(p[b].x, p[b].y);
      }
      ctx.stroke();

      // 2) Smooth rounded cranial forehead dome arc
      const lCtrl = { x: p[1].x - vx * iod * 0.96 + ux * iod * 0.24, y: p[1].y - vy * iod * 0.96 + uy * iod * 0.24 };
      const rCtrl = { x: p[17].x - vx * iod * 0.96 - ux * iod * 0.24, y: p[17].y - vy * iod * 0.96 - uy * iod * 0.24 };
      ctx.save();
      ctx.strokeStyle = hudMid;
      ctx.lineWidth = lw * 0.95;
      ctx.setLineDash([Math.max(4, lw * 2.8), Math.max(3, lw * 2.0)]);
      ctx.beginPath();
      ctx.moveTo(p[1].x, p[1].y);
      ctx.bezierCurveTo(lCtrl.x, lCtrl.y, rCtrl.x, rCtrl.y, p[17].x, p[17].y);
      ctx.stroke();
      ctx.restore();

      // 3) Face & jawline silhouette
      buildSmoothPath(ctx, pick(CONTOUR_JAW_EAR), false);
      glowStroke(ctx, lw * 1.15, hudGlow, hudMid);

      // 4) Left & Right Ear contours
      drawEarContour(ctx, p[9], p[11], p[14], -1, ux, uy, vx, vy, iod, lw * 1.2, hudGlow, hudAccent);
      drawEarContour(ctx, p[25], p[27], p[30], +1, ux, uy, vx, vy, iod, lw * 1.2, hudGlow, hudAccent);

      // 5) Full Eyebrows
      ctx.fillStyle = hudFill;
      buildSmoothPath(ctx, pick(CONTOUR_LBROW), true); ctx.fill(); glowStroke(ctx, lw * 1.05, hudGlow, hudAccent);
      buildSmoothPath(ctx, pick(CONTOUR_RBROW), true); ctx.fill(); glowStroke(ctx, lw * 1.05, hudGlow, hudAccent);

      // 6) Nose bridge + nostrils
      buildSmoothPath(ctx, pick(CONTOUR_NOSE_BRIDGE), false); glowStroke(ctx, lw * 1.0, hudGlow, 'rgba(255,255,255,0.95)');
      buildSmoothPath(ctx, pick(CONTOUR_NOSE_BASE), false); glowStroke(ctx, lw * 1.0, hudGlow, 'rgba(255,255,255,0.95)');

      // 7) Outer & inner mouth contours
      ctx.save();
      if (upperFocus) {
        ctx.setLineDash([Math.max(3, lw * 2.2), Math.max(3, lw * 2.2)]);
        ctx.globalAlpha *= 0.45;
      }
      buildSmoothPath(ctx, pick(CONTOUR_MOUTH_OUTER), true); glowStroke(ctx, lw * 1.05, hudGlow, hudMid);
      buildSmoothPath(ctx, pick(CONTOUR_MOUTH_INNER), false);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = lw * 0.72;
      ctx.stroke();
      ctx.restore();

      // 8) Precision Eyes + futuristic iris targeting reticles + lock-on pulse ring
      buildSmoothPath(ctx, pick(CONTOUR_LEYE), true); glowStroke(ctx, lw * 1.15, hudGlow, '#ffffff');
      buildSmoothPath(ctx, pick(CONTOUR_REYE), true); glowStroke(ctx, lw * 1.15, hudGlow, '#ffffff');

      const irisR = Math.max(3.6 * dpr, iod * 0.115);
      ctx.strokeStyle = hudAccent;
      ctx.lineWidth = lw * 0.95;
      for (const pupil of [le, re]) {
        ctx.beginPath(); ctx.arc(pupil.x, pupil.y, irisR, 0, Math.PI * 2); ctx.stroke();
        if (pulseFrac > 0) {
          ctx.save();
          ctx.globalAlpha *= (1 - pulseFrac) * 0.85;
          ctx.beginPath(); ctx.arc(pupil.x, pupil.y, irisR * (1 + pulseFrac * 1.35), 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        }
        ctx.beginPath();
        ctx.moveTo(pupil.x - irisR * 1.45, pupil.y); ctx.lineTo(pupil.x - irisR * 0.72, pupil.y);
        ctx.moveTo(pupil.x + irisR * 0.72, pupil.y); ctx.lineTo(pupil.x + irisR * 1.45, pupil.y);
        ctx.moveTo(pupil.x, pupil.y - irisR * 1.45); ctx.lineTo(pupil.x, pupil.y - irisR * 0.72);
        ctx.moveTo(pupil.x, pupil.y + irisR * 0.72); ctx.lineTo(pupil.x, pupil.y + irisR * 1.45);
        ctx.stroke();
      }

      // 9) Glowing biometric anchor nodes
      ctx.fillStyle = '#ffffff';
      const dotR = Math.max(1.8 * dpr, lw * 1.1);
      for (const idx of [38, 88, 86, 49, 104, 52, 61, 9, 14, 25, 30, 0]) {
        ctx.beginPath(); ctx.arc(p[idx].x, p[idx].y, dotR, 0, Math.PI * 2); ctx.fill();
      }
    } else if (pts.length >= 68) {
      const p = pts;
      const le = ptAvg(p.slice(36, 42));
      const re = ptAvg(p.slice(42, 48));
      const iod = Math.hypot(re.x - le.x, re.y - le.y) || 60;
      const ux = (re.x - le.x) / iod, uy = (re.y - le.y) / iod;
      let vx = -uy, vy = ux;
      if ((p[30].x - (le.x + re.x) / 2) * vx + (p[30].y - (le.y + re.y) / 2) * vy < 0) {
        vx = -vx; vy = -vy;
      }

      ctx.strokeStyle = hudSoft;
      ctx.lineWidth = Math.max(0.75 * dpr, lw * 0.52);
      ctx.beginPath();
      for (const [a, b] of [[17, 36], [19, 37], [21, 39], [22, 42], [24, 44], [26, 45], [36, 0], [45, 16], [39, 27], [42, 27], [31, 48], [35, 54], [48, 5], [54, 11], [57, 8]]) {
        ctx.moveTo(p[a].x, p[a].y); ctx.lineTo(p[b].x, p[b].y);
      }
      ctx.stroke();

      const lCtrl = { x: p[0].x - vx * iod * 0.94 + ux * iod * 0.24, y: p[0].y - vy * iod * 0.94 + uy * iod * 0.24 };
      const rCtrl = { x: p[16].x - vx * iod * 0.94 - ux * iod * 0.24, y: p[16].y - vy * iod * 0.94 - uy * iod * 0.24 };
      ctx.save();
      ctx.strokeStyle = hudMid;
      ctx.lineWidth = lw * 0.95;
      ctx.setLineDash([Math.max(4, lw * 2.8), Math.max(3, lw * 2.0)]);
      ctx.beginPath();
      ctx.moveTo(p[0].x, p[0].y);
      ctx.bezierCurveTo(lCtrl.x, lCtrl.y, rCtrl.x, rCtrl.y, p[16].x, p[16].y);
      ctx.stroke();
      ctx.restore();

      buildSmoothPath(ctx, p.slice(0, 17), false); glowStroke(ctx, lw * 1.15, hudGlow, hudMid);
      drawEarContour(ctx, p[0], p[1], p[3], -1, ux, uy, vx, vy, iod, lw * 1.2, hudGlow, hudAccent);
      drawEarContour(ctx, p[16], p[15], p[13], +1, ux, uy, vx, vy, iod, lw * 1.2, hudGlow, hudAccent);

      buildSmoothPath(ctx, p.slice(17, 22), false); glowStroke(ctx, lw * 1.1, hudGlow, hudAccent);
      buildSmoothPath(ctx, p.slice(22, 27), false); glowStroke(ctx, lw * 1.1, hudGlow, hudAccent);
      buildSmoothPath(ctx, p.slice(27, 31), false); glowStroke(ctx, lw * 1.0, hudGlow, 'rgba(255,255,255,0.95)');
      buildSmoothPath(ctx, p.slice(31, 36), false); glowStroke(ctx, lw * 1.0, hudGlow, 'rgba(255,255,255,0.95)');

      ctx.save();
      if (upperFocus) { ctx.setLineDash([Math.max(3, lw * 2.2), Math.max(3, lw * 2.2)]); ctx.globalAlpha *= 0.45; }
      buildSmoothPath(ctx, p.slice(48, 60), true); glowStroke(ctx, lw * 1.05, hudGlow, hudMid);
      buildSmoothPath(ctx, p.slice(60, 68), true);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = lw * 0.72;
      ctx.stroke();
      ctx.restore();

      buildSmoothPath(ctx, p.slice(36, 42), true); glowStroke(ctx, lw * 1.15, hudGlow, '#ffffff');
      buildSmoothPath(ctx, p.slice(42, 48), true); glowStroke(ctx, lw * 1.15, hudGlow, '#ffffff');

      const irisR = Math.max(3.6 * dpr, iod * 0.115);
      ctx.strokeStyle = hudAccent;
      ctx.lineWidth = lw * 0.95;
      for (const pupil of [le, re]) {
        ctx.beginPath(); ctx.arc(pupil.x, pupil.y, irisR, 0, Math.PI * 2); ctx.stroke();
        if (pulseFrac > 0) {
          ctx.save();
          ctx.globalAlpha *= (1 - pulseFrac) * 0.85;
          ctx.beginPath(); ctx.arc(pupil.x, pupil.y, irisR * (1 + pulseFrac * 1.35), 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        }
        ctx.beginPath();
        ctx.moveTo(pupil.x - irisR * 1.45, pupil.y); ctx.lineTo(pupil.x - irisR * 0.72, pupil.y);
        ctx.moveTo(pupil.x + irisR * 0.72, pupil.y); ctx.lineTo(pupil.x + irisR * 1.45, pupil.y);
        ctx.moveTo(pupil.x, pupil.y - irisR * 1.45); ctx.lineTo(pupil.x, pupil.y - irisR * 0.72);
        ctx.moveTo(pupil.x, pupil.y + irisR * 0.72); ctx.lineTo(pupil.x, pupil.y + irisR * 1.45);
        ctx.stroke();
      }

      ctx.fillStyle = '#ffffff';
      const dotR = Math.max(1.8 * dpr, lw * 1.1);
      for (const pt of [le, re, p[30], p[19], p[24], p[48], p[54], p[0], p[3], p[16], p[13], p[8]]) {
        ctx.beginPath(); ctx.arc(pt.x, pt.y, dotR, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();

    // Glowing horizontal laser scan-wave leading edge during 0..150ms sweep reveal
    if (revealFrac < 0.995) {
      const bandH = Math.max(16 * dpr, h * 0.14);
      const grad = ctx.createLinearGradient(0, sweepY - bandH, 0, sweepY + 4 * dpr);
      grad.addColorStop(0, 'rgba(46,232,154,0)');
      grad.addColorStop(0.85, 'rgba(46,232,154,0.34)');
      grad.addColorStop(1, 'rgba(255,255,255,0.85)');
      ctx.fillStyle = grad;
      ctx.fillRect(x - 10 * dpr, sweepY - bandH, w + 20 * dpr, bandH + 4 * dpr);
    }
  }

  // Sleek corner brackets
  ctx.strokeStyle = isMatched ? hudAccent : 'rgba(56,242,230,0.85)';
  ctx.lineWidth = Math.max(2.2 * dpr, lw * 1.35);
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
    const fontPx = Math.round(Math.max(13, Math.min(16, rect.width / 26)) * dpr);
    ctx.font = `600 ${fontPx}px "IBM Plex Sans Thai", sans-serif`;
    const padX = Math.round(fontPx * 0.72);
    const pillH = Math.round(fontPx * 1.75);
    const pillW = Math.ceil(ctx.measureText(label).width + padX * 2);
    const px = Math.max(8 * dpr, Math.min(cw - pillW - 8 * dpr, x + (w - pillW) / 2));
    const py = y > pillH + 14 * dpr ? y - pillH - 10 * dpr : y + h + 10 * dpr;

    ctx.fillStyle = color;
    roundRectPath(ctx, px, py, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, px + padX, py + pillH / 2 + 1);
  }
  ctx.restore();
}

function tickHudLoop() {
  hudRafId = null;
  if (!hudTarget || !cameraReady || document.hidden) return;
  const now = performance.now();
  if (!hudMatchActive && now - hudTarget.ts > 900) {
    clearOverlay();
    return;
  }
  if (hudMatchActive) {
    if (!hudMatchPaintTs) hudMatchPaintTs = now;
    hudMatchFrames++;
  }
  const alpha = 0.48;
  if (!hudCurrent || !hudCurrent.pts || !hudTarget.pts || hudCurrent.pts.length !== hudTarget.pts.length) {
    hudCurrent = {
      box: { ...hudTarget.box },
      pts: hudTarget.pts ? hudTarget.pts.map((pt) => ({ x: pt.x, y: pt.y })) : null,
      label: hudTarget.label,
      color: hudTarget.color,
      upperFocus: hudTarget.upperFocus,
    };
  } else if (!hudMatchActive) {
    hudCurrent.box.x += (hudTarget.box.x - hudCurrent.box.x) * alpha;
    hudCurrent.box.y += (hudTarget.box.y - hudCurrent.box.y) * alpha;
    hudCurrent.box.width += (hudTarget.box.width - hudCurrent.box.width) * alpha;
    hudCurrent.box.height += (hudTarget.box.height - hudCurrent.box.height) * alpha;
    for (let i = 0; i < hudTarget.pts.length; i++) {
      hudCurrent.pts[i].x += (hudTarget.pts[i].x - hudCurrent.pts[i].x) * alpha;
      hudCurrent.pts[i].y += (hudTarget.pts[i].y - hudCurrent.pts[i].y) * alpha;
    }
    hudCurrent.label = hudTarget.label;
    hudCurrent.color = hudTarget.color;
    hudCurrent.upperFocus = hudTarget.upperFocus;
  }
  renderFaceHudNow(hudCurrent, true);
  if (hudTarget) hudRafId = requestAnimationFrame(tickHudLoop);
}

function triggerMatchOverlay(box, pts106, lm68, scale, label, upperFocus = false, onReveal = null) {
  if (hudRafId) {
    cancelAnimationFrame(hudRafId);
    hudRafId = null;
  }
  clearTimeout(hudMatchSafetyTimer);
  const pts = extractBestScaledPts(pts106, lm68, scale || 1);
  const color = 'hsl(150 62% 32%)';
  const now = performance.now();
  hudMatchActive = true;
  hudMatchPaintTs = 0; // Clock starts ONLY on first actual painted rAF frame (immune to WASM/GC stalls!)
  hudMatchFrames = 0;
  hudMatchRevealCb = onReveal;
  hudTarget = {
    box: { x: box.x, y: box.y, width: box.width, height: box.height },
    pts,
    label,
    color,
    upperFocus,
    ts: now,
  };
  hudCurrent = {
    box: { ...hudTarget.box },
    pts: pts ? pts.map((pt) => ({ x: pt.x, y: pt.y })) : null,
    label,
    color,
    upperFocus,
  };
  // Paint frame 0 immediately with visible upper-face sweep so user sees lines from millisecond 0
  renderFaceHudNow(hudCurrent, false);
  hudRafId = requestAnimationFrame(tickHudLoop);
  // Hard fallback safety cap ONLY if browser tab/GPU throttles rAF mid-animation
  hudMatchSafetyTimer = setTimeout(() => {
    const cb = hudMatchRevealCb;
    hudMatchRevealCb = null;
    try { if (cb) cb(); } finally { matchLockPending = false; }
    clearOverlay();
  }, 850);
}

function drawFaceOverlay(box, pts106OrLm, scale, label, color, upperFocus = false) {
  if (hudMatchActive) return;
  if (!box) {
    clearOverlay();
    return;
  }
  const now = performance.now();
  hudTarget = {
    box: { x: box.x, y: box.y, width: box.width, height: box.height },
    pts: null,
    label,
    color,
    upperFocus,
    ts: now,
  };
  hudCurrent = {
    box: { ...hudTarget.box },
    pts: null,
    label,
    color,
    upperFocus,
  };
  renderFaceHudNow(hudCurrent, false);
  if (hudTarget && !hudRafId) hudRafId = requestAnimationFrame(tickHudLoop);
}

let scanTimer = null;
function scheduleScan(ms) {
  clearTimeout(scanTimer);
  scanTimer = setTimeout(() => requestAnimationFrame(runScanStep), ms);
}

function shouldPauseInference() {
  if (!scanning || !cameraReady || !detectorReady || document.hidden) return true;
  if (matchLockPending || hudMatchActive || locked !== null) return true;
  if ($('#studentModal').open || $('#detailModal').open || $('#passModal').open || $('#bulkModal').open || $('#qrModal').open || $('#cmdModal')?.open) return true;
  if (isMobileLayout()) {
    if (activeTab !== 'scan') return true;
  } else if (deskMode !== 'home') {
    return true;
  }
  return false;
}

function avgCanvasBrightness(ctx, w, h) {
  try {
    const d = ctx.getImageData(Math.floor(w * 0.2), Math.floor(h * 0.2), Math.max(8, Math.floor(w * 0.6)), Math.max(8, Math.floor(h * 0.6))).data;
    let sum = 0, cnt = 0;
    for (let i = 0; i < d.length; i += 64) {
      sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
      cnt++;
    }
    return cnt ? sum / cnt : 0;
  } catch { return 100; }
}

async function runSingleDetector(canvas, opts, withExpr = false) {
  let task = faceapi.detectSingleFace(canvas, opts).withFaceLandmarks();
  if (withExpr && exprNetReady) task = task.withFaceExpressions();
  return task;
}

// Self-healing universal face detector:
// - Uses ultra-fast TinyFaceDetector (224px) for smooth lag-free live video on BOTH desktop & mobile
// - Uses SSD MobileNet v1 automatically on forceDual (Snap-to-Scan / Photo upload) or fallback when Tiny misses
// - Auto-switches TF.js WebGL -> CPU if a GPU throws or outputs silent empty detections on bright frames
async function detectBestFaceOnCanvas(canvas, { forceDual = false, withExpr = false } = {}) {
  const preferSsd = ssdNetReady && tfBackendMode !== 'cpu' && forceDual;
  const tinyInput = tfBackendMode === 'cpu' ? 160 : 224;
  const ssdOpts = ssdNetReady ? new faceapi.SsdMobilenetv1Options({ minConfidence: 0.22 }) : null;
  const tinyOpts = tinyNetReady ? new faceapi.TinyFaceDetectorOptions({ inputSize: tinyInput, scoreThreshold: 0.22 }) : null;

  const tryDetect = async (opts, isSsd) => {
    if (!opts) return null;
    const t0 = performance.now();
    try {
      const res = await runSingleDetector(canvas, opts, withExpr);
      const dt = performance.now() - t0;
      if (isSsd && !forceDual) {
        if (dt > 480) {
          slowDetStreak++;
          if (slowDetStreak >= 2) runtimeLiteDetector = true;
        } else {
          slowDetStreak = 0;
        }
      }
      return res;
    } catch (e) {
      console.warn('Detector error, trying safe fallback:', e);
      // Retry without expressions first; if still failing on WebGL, switch TF.js to CPU
      try {
        if (withExpr && exprNetReady) {
          exprNetReady = false;
          return await runSingleDetector(canvas, opts, false);
        }
      } catch { /* ignore */ }
      if (tfBackendMode !== 'cpu') {
        await switchTfToCpu(e?.message || 'detect_err');
        if (tinyNetReady) {
          try {
            return await runSingleDetector(canvas, new faceapi.TinyFaceDetectorOptions({ inputSize: 160, scoreThreshold: 0.22 }), false);
          } catch { /* ignore */ }
        }
      }
      return null;
    }
  };

  detCycle++;
  let det = null;
  if (preferSsd) {
    // Alternate to Tiny every 4th live frame when emptyFrames > 2, or run both on forceDual (Snap / Photo Scan)
    const runTinyFirst = !forceDual && emptyFrames >= 2 && (detCycle % 3 === 0) && tinyOpts;
    if (runTinyFirst) {
      det = await tryDetect(tinyOpts, false);
      if (!det && ssdOpts) det = await tryDetect(ssdOpts, true);
    } else {
      det = await tryDetect(ssdOpts, true);
      if (!det && (forceDual || emptyFrames >= 1) && tinyOpts) {
        det = await tryDetect(tinyOpts, false);
      }
    }
  } else {
    det = await tryDetect(tinyOpts, false);
    if (!det && forceDual && ssdOpts && tfBackendMode !== 'cpu') {
      det = await tryDetect(ssdOpts, true);
    }
  }
  return det;
}

// Shared unified 106-pt + 3-Channel ArcFace 512-d matcher for BOTH live camera frames and native mobile photo scans
async function analyzeCanvasFace(srcCanvas, srcCtx, { forceInstant = false, isPhoto = false, overlayScale = 1 } = {}) {
  if (!detectorReady && !isPhoto) return 'not_ready';
  const targetW = srcCanvas.width;
  const targetH = srcCanvas.height;
  autoEnhanceOffscreen(srcCtx, targetW, targetH);

  const det = await detectBestFaceOnCanvas(srcCanvas, { forceDual: forceInstant || isPhoto, withExpr: false });

  if (!det) {
    if (!isPhoto) {
      emptyFrames++;
      // Silent WebGL NaN bug watchdog: if real bright video frames keep returning 0 faces on WebGL, switch TF.js to CPU
      if (tfBackendMode !== 'cpu' && avgCanvasBrightness(srcCtx, targetW, targetH) >= 18) {
        emptyBrightFrames++;
        if (emptyBrightFrames >= 12) {
          emptyBrightFrames = 0;
          await switchTfToCpu('silent_webgl_no_face');
        }
      }
      prevCenter = null;
      prevDesc = null;
      prevWideDesc = null;
      prevUpperDesc = null;
      candidate = { code: null, n: 0 };
      if (!matchLockPending) drawFaceOverlay(null);
      setFaceStatePill('');
      if (!locked) {
        setCamStatus(arcSess ? 'พร้อมสแกนโครงหน้าอัตโนมัติ' : 'ตรวจโครงหน้าแล้ว · กำลังเปิดระบบจดจำ…', 'live');
        $('#camHint').textContent = 'มองตรงที่กล้อง สแกนอัตโนมัติทั้งหน้าปกติ ยิ้ม ใส่แมสก์ หรือบาดเจ็บ';
      }
    }
    return 'no_face';
  }

  emptyFrames = 0;
  emptyBrightFrames = 0;
  const sb = det.detection.box;
  const fullBox = {
    x: sb.x * overlayScale, y: sb.y * overlayScale, width: sb.width * overlayScale, height: sb.height * overlayScale,
  };

  const minSide = Math.min(targetW, targetH);
  if (!isPhoto && sb.width < minSide * 0.08) {
    prevCenter = null;
    prevDesc = null;
    prevWideDesc = null;
    prevUpperDesc = null;
    if (!matchLockPending) drawFaceOverlay(fullBox, null, overlayScale, 'ขยับเข้ามาใกล้อีกนิด', 'hsl(36 90% 44%)', false);
    $('#camHint').textContent = 'ขยับใบหน้าเข้ามาใกล้กล้องอีกนิด';
    return 'too_far';
  }

  // Stage 0 fast-boot: show sleek target brackets while ArcFace 512-d & DB finish loading in parallel
  if (!arcSess || !dbReady) {
    if (!isPhoto && !matchLockPending) {
      drawFaceOverlay(fullBox, null, overlayScale, 'กำลังเปิดระบบจดจำ…', 'hsl(182 88% 36%)', false);
    }
    return 'warming';
  }

  const sharp = faceSharpness(srcCtx, sb, targetW, targetH);
  if (!forceInstant && !isPhoto && sharp < 7) {
    if (!matchLockPending) drawFaceOverlay(fullBox, null, overlayScale, 'นิ่งสักครู่…', 'hsl(36 90% 44%)', false);
    $('#camHint').textContent = 'หยุดนิ่งสักครู่เพื่อให้ภาพชัด';
    return 'blurry';
  }

  let pts106 = null;
  if (lm106Sess) {
    try { pts106 = await detect106FromCanvas(srcCanvas, sb); } catch { pts106 = null; }
  }
  const pts5 = pts106 ? get5Pts106(pts106) : get5PtsFrom68(det.landmarks);
  const pts3 = pts106 ? get3Pts106(pts106) : get3PtsFrom68(det.landmarks);
  const analysis = pts106
    ? analyze106Face(pts106, det.expressions)
    : analyzeFaceLandmarks(det.landmarks, det.expressions);

  if (!isPhoto && analysis?.fullyBlinking && !analysis?.smiling && !forceInstant) {
    if (!matchLockPending) drawFaceOverlay(fullBox, null, overlayScale, 'กำลังตรวจดวงตา…', 'hsl(197 72% 40%)', false);
    return 'blink';
  }

  const lowerOccluded = pts106
    ? detectLowerFaceOcclusion106(srcCtx, pts106, sb, targetW, targetH)
    : detectLowerFaceOcclusion(srcCtx, det.landmarks, sb, targetW, targetH);

  const mouthActive = Boolean(lowerOccluded || analysis?.smiling || analysis?.mouthMoving);
  const squinting = Boolean(analysis?.squinting || analysis?.smiling || analysis?.painOrDiscomfort);
  const adaptiveTags = [];
  if (lowerOccluded) adaptiveTags.push('ตรวจพบแมสก์/ปิดปาก');
  if (analysis?.smiling) adaptiveTags.push('ยิ้ม');
  if (analysis?.mouthMoving && !analysis?.smiling) adaptiveTags.push('ปากขยับ');
  if (analysis?.painOrDiscomfort) adaptiveTags.push('หรี่ตา/ไม่สบาย');
  if (analysis?.tilted) adaptiveTags.push('ปรับเอียงอัตโนมัติ');

  if (!isPhoto) {
    if (adaptiveTags.length) {
      setFaceStatePill(`${pts106 ? '106 จุด' : 'โครงหน้า'}: ${adaptiveTags.slice(0, 2).join(' · ')}`, lowerOccluded);
    } else if (pts106) {
      setFaceStatePill('106 จุด · ตา คิ้ว จมูก ปาก หู', false);
    } else {
      setFaceStatePill('ตา คิ้ว จมูก ปาก หู', false);
    }
  }

  // Use rigid 3-point upper-face alignment (pupils + nose tip) whenever smiling, talking, or lower face is occluded
  const fullPts = mouthActive ? pts3 : pts5;
  const fullDst = mouthActive ? ARC_DST_UPPER : ARC_DST;
  const wideDst = mouthActive ? ARC_WIDE_UPPER : ARC_WIDE;

  const raw = await embedArcFaceAligned(srcCanvas, fullPts, fullDst, { flip: false, maskLower: false });
  if (!raw) return 'no_embed';

  const cx = sb.x + sb.width / 2;
  const cy = sb.y + sb.height / 2;
  const sameFacePos = !forceInstant && !isPhoto && prevCenter && Math.hypot(cx - prevCenter.x, cy - prevCenter.y) < minSide * 0.22;
  if (!sameFacePos) {
    prevDesc = null;
    prevWideDesc = null;
    prevUpperDesc = null;
  }
  const qWeight = Math.max(0.48, Math.min(0.82, (Math.min(sharp, 80) / 80) * (analysis?.frontalScore || 0.85)));
  let query = sameFacePos && prevDesc ? blendUnitVec(prevDesc, raw, qWeight) : raw;
  if (!isPhoto) {
    prevDesc = Float32Array.from(query);
    prevCenter = { x: cx, y: cy };
  }

  const geoOpts = { includeMouth: !mouthActive, includeEyeHeight: !squinting };
  let best = bestMatch(query, analysis?.geo || null, 'full', geoOpts);
  let liveWideVec = null;
  let liveUpperVec = null;

  // Ultra-fast Stage 1 Landslide Lock (1 ONNX pass ~45-65ms): instant lock on clear genuine faces
  const isLandslide = !isPhoto && !lowerOccluded && best.s && best.cos >= 0.52 && best.z >= 4.65 && best.margin >= 1.35;

  // Progressive Stage 2 (2x faster on mobile): run minimum extra ONNX passes needed to lock cleanly
  // Lower entry gate (cos >= 0.16 || z >= 2.2) ensures mustache-free upper-face ALWAYS runs when hair/facial hair changed!
  if (!isLandslide && (forceInstant || isPhoto || lowerOccluded || mouthActive || best.cos >= 0.16 || best.z >= 2.2)) {
    let uVec = upperRefStudentIdx.length
      ? await embedArcFaceAligned(srcCanvas, pts3, ARC_DST_UPPER, { flip: false, maskLower: true })
      : null;
    if (uVec) {
      if (sameFacePos && prevUpperDesc) uVec = blendUnitVec(prevUpperDesc, uVec, qWeight);
      if (!isPhoto) prevUpperDesc = Float32Array.from(uVec);
      liveUpperVec = encodeVecQ16(uVec);
    }

    // Fast Mask/Injury short-circuit: if rigid 3-pt upper face already locks cleanly, skip extra passes!
    let fastUpperLocked = false;
    if (lowerOccluded && uVec) {
      const uQuick = bestMatch(uVec, analysis?.geo || null, 'upper', { includeMouth: false, includeEyeHeight: !squinting });
      if (uQuick.s && uQuick.cos >= 0.44 && uQuick.z >= 4.10 && uQuick.margin >= 1.05) {
        best = uQuick;
        fastUpperLocked = true;
      }
    }

    if (!fastUpperLocked) {
      let wVec = wideRefStudentIdx.length
        ? await embedArcFaceAligned(srcCanvas, fullPts, wideDst, { flip: false, maskLower: false })
        : null;
      if (wVec) {
        if (sameFacePos && prevWideDesc) wVec = blendUnitVec(prevWideDesc, wVec, qWeight);
        if (!isPhoto) prevWideDesc = Float32Array.from(wVec);
        liveWideVec = encodeVecQ16(wVec);
      }

      let fVec = query;
      let unified = bestUnifiedMatch(fVec, wVec, uVec, analysis?.geo || null, {
        mouthActive,
        lowerOccluded,
        squinting,
      });

      // Run Flip-TTA on BOTH full and mustache-free upper when borderline (helps facial hair, bangs, & classroom shadows!)
      if (forceInstant || isPhoto || (unified.s && unified.cos >= 0.28 && (unified.cos < 0.42 || unified.z < 4.05 || unified.margin < 1.05))) {
        const [rawFlip, uFlip] = await Promise.all([
          embedArcFaceAligned(srcCanvas, fullPts, fullDst, { flip: true, maskLower: false }),
          uVec ? embedArcFaceAligned(srcCanvas, pts3, ARC_DST_UPPER, { flip: true, maskLower: true }) : Promise.resolve(null),
        ]);
        if (rawFlip) {
          fVec = new Float32Array(DIM);
          let n = 0;
          for (let i = 0; i < DIM; i++) { const vv = query[i] + rawFlip[i]; fVec[i] = vv; n += vv * vv; }
          n = Math.sqrt(n) || 1;
          for (let i = 0; i < DIM; i++) fVec[i] /= n;
        }
        if (uVec && uFlip) {
          const uFused = new Float32Array(DIM);
          let n = 0;
          for (let i = 0; i < DIM; i++) { const vv = uVec[i] + uFlip[i]; uFused[i] = vv; n += vv * vv; }
          n = Math.sqrt(n) || 1;
          for (let i = 0; i < DIM; i++) uFused[i] /= n;
          uVec = uFused;
          liveUpperVec = encodeVecQ16(uVec);
        }
        if (rawFlip || uFlip) {
          unified = bestUnifiedMatch(fVec, wVec, uVec, analysis?.geo || null, {
            mouthActive,
            lowerOccluded,
            squinting,
          });
        }
      }

      if (unified.s && (lowerOccluded || mouthActive || isPhoto || unified.z >= best.z - 0.15 || forceInstant)) {
        best = unified;
        query = fVec;
      }
    }
  }

  lastLiveFace = {
    desc: encodeVecQ16(query),
    wideDesc: liveWideVec,
    upperDesc: liveUpperVec,
    geo: analysis?.geo || null,
    photo: cropLiveThumb(srcCanvas, sb),
    ts: Date.now(),
  };

  const ease = (cfg.thr - 0.50);
  const isUpper = best.channel === 'upper';
  const isUnified = best.channel === 'unified';
  const snapBoost = (forceInstant || isPhoto) ? 0.02 : 0;
  const minCos = Math.max(0.30, (isUnified ? 0.35 : isUpper ? 0.36 : 0.38) - ease * 0.55 - snapBoost);
  const minZ = Math.max(3.2, (isUnified ? 3.65 : isUpper ? 3.70 : 3.75) - ease * 3.0 - ((forceInstant || isPhoto) ? 0.15 : 0));
  const minMargin = Math.max(0.65, (isUnified ? 0.80 : isUpper ? 0.82 : 0.85) - ease * 1.5);

  const veryStrong = best.s && best.cos >= 0.46 && best.z >= 4.25 && best.margin >= 1.10;
  // Appearance-change rescue (heavy mustache/beard + new hairstyle/bangs):
  // Requires strict Z & margin far above held-out impostor ceiling (maxZ=3.37, maxMargin=0.96) + cross-channel agreement
  const appearRescue = best.s && (
    (best.agreeFU && best.cos >= 0.30 && best.z >= 3.75 && best.margin >= 1.05)
    || (best.cos >= 0.31 && best.z >= 4.10 && best.margin >= 1.25)
  );
  const verified = (best.s && best.cos >= minCos && best.z >= minZ && best.margin >= minMargin) || appearRescue;
  const ambiguous = best.s && best.cos >= 0.28 && best.z >= 2.9 && !verified;

  if (veryStrong || verified) {
    const conf = Math.round(Math.max(66, Math.min(99, 55 + best.cos * 45)));
    const modeNote = isUpper ? ' (106 จุด · ช่วงตา/คิ้ว)' : isUnified ? ' (106 จุด · ทั้งหน้า+หู)' : ' (106 จุด · ArcFace)';
    $('#camHint').textContent = `ยืนยันตัวตนตรงกับ ${best.s._masked || censorName(best.s.name)}${modeNote}`;

    if (candidate.code === best.s.code) candidate.n++;
    else candidate = { code: best.s.code, n: 1 };

    const cool = (forceInstant || isPhoto) ? 0 : (cooldown.get(best.s.code) || 0);
    const needed = (veryStrong || forceInstant || isPhoto) ? 1 : 2;
    if (candidate.n >= needed && !locked && !matchLockPending && Date.now() > cool) {
      const methodLabel = isPhoto
        ? 'ถ่ายรูปสแกน 106 จุด'
        : isUpper ? 'สแกน 106 จุด (ช่วงตา/คิ้ว)' : isUnified ? 'สแกน 106 จุด (ทั้งหน้า+หู)' : 'สแกน 106 จุด + ArcFace';
      const matchedStudent = best.s;
      const matchedLive = lastLiveFace;
      if (isPhoto) {
        feedback(true);
        selectStudent(matchedStudent, { method: methodLabel, confidence: conf, liveDesc: matchedLive });
      } else {
        // Paint-guaranteed match wireframe animation: sweeps on -> holds visibly -> opens sheet -> fades out & vanishes!
        matchLockPending = true;
        triggerMatchOverlay(
          fullBox,
          pts106,
          det.landmarks,
          overlayScale,
          `${matchedStudent._short} · ${conf}%`,
          isUpper || lowerOccluded,
          () => {
            matchLockPending = false;
            if (!locked) selectStudent(matchedStudent, { method: methodLabel, confidence: conf, liveDesc: matchedLive });
          },
        );
        // Defer WebAudio beep 20ms so AudioContext creation never stalls frame 0 of the wireframe on mobile
        setTimeout(() => feedback(true), 20);
      }
      return 'matched';
    }
    if (!isPhoto && !matchLockPending && !locked) {
      if (Date.now() <= cool) {
        const leftSec = Math.max(1, Math.ceil((cool - Date.now()) / 1000));
        drawFaceOverlay(fullBox, null, overlayScale, `บันทึกแล้ว (${leftSec} วิ)`, 'hsl(150 56% 36%)', false);
        $('#camHint').textContent = `บันทึก ${best.s._short} แล้ว · พร้อมสแกนคนถัดไป (หรือรอ ${leftSec} วิ)`;
      } else {
        drawFaceOverlay(fullBox, null, overlayScale, 'กำลังยืนยัน…', 'hsl(182 88% 36%)', false);
      }
    }
    return 'confirming';
  }

  candidate = { code: null, n: 0 };
  if (ambiguous) {
    if (!isPhoto && !matchLockPending) drawFaceOverlay(fullBox, null, overlayScale, 'กำลังแยกจุดเด่น…', 'hsl(182 88% 36%)', false);
    if (!locked) {
      $('#camHint').textContent = 'ขยับเข้าใกล้และมองตรงอีกนิดเพื่อยืนยันตัวตน';
    }
    return 'ambiguous';
  }

  if (!isPhoto && !matchLockPending) drawFaceOverlay(fullBox, null, overlayScale, 'ไม่พบในฐานข้อมูล', 'hsl(0 68% 48%)', false);
  if (!locked) {
    if (isStudentMode()) {
      $('#camHint').textContent = 'ไม่พบใบหน้าในระบบ กรุณามองตรงที่กล้องอีกครั้ง หรือแจ้งคุณครูห้องพยาบาล';
    } else {
      $('#camHint').textContent = (forceInstant || isPhoto)
        ? 'ไม่ตรงกับนักเรียนในระบบ — ค้นหาชื่อแล้วกด "จำมุมหน้านี้เพิ่ม" หรือเพิ่มนักเรียนในแอดมิน'
        : 'ไม่พบรายชื่อที่ตรงกัน (ฐานข้อมูลปัจจุบันมี ม.1, ม.4 และ ม.6 · ใช้ช่องค้นหาด้านล่างได้)';
    }
  }
  return 'unknown';
}

async function analyzeCurrentFrame(forceInstant = false) {
  const v = $('#video');
  if (v.readyState < 2 || !v.videoWidth || !v.videoHeight || !detectorReady) return 'not_ready';
  // 224px matches TinyFaceDetector inputSize 1:1 (zero extra TF.js resize & minimal CPU pixel copy!)
  const maxDim = forceInstant ? 420 : 224;
  const longest = Math.max(v.videoWidth, v.videoHeight);
  const downScale = Math.min(1, maxDim / longest);
  const targetW = Math.max(120, Math.round(v.videoWidth * downScale));
  const targetH = Math.max(120, Math.round(v.videoHeight * downScale));
  const overlayScale = v.videoWidth / targetW;
  if (scanCanvas.width !== targetW || scanCanvas.height !== targetH) {
    scanCanvas.width = targetW;
    scanCanvas.height = targetH;
  }
  scanCtx.drawImage(v, 0, 0, targetW, targetH);
  return analyzeCanvasFace(scanCanvas, scanCtx, { forceInstant, isPhoto: false, overlayScale });
}

async function runScanStep() {
  if (shouldPauseInference()) {
    scheduleScan(260);
    return;
  }
  let nextDelay = (cfg.lite || runtimeLiteDetector) ? 110 : 95;
  try {
    const res = await analyzeCurrentFrame(false);
    if (res === 'no_face') nextDelay = emptyFrames > 8 ? 300 : 160;
    else if (res === 'confirming' || res === 'warming') nextDelay = 65;
    else if (res === 'matched') nextDelay = 780;
  } catch (e) {
    console.warn(e);
    nextDelay = 240;
  }
  scheduleScan(nextDelay);
}

// Universal native-camera photo scan fallback (works on 100% of phones, including LINE/Messenger/FB in-app browsers)
$('#photoScanInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  setCamStatus('กำลังวิเคราะห์ใบหน้าจากภาพถ่าย…', '');
  try {
    await Promise.all([preloadModels(), prefetchDb()]);
    let srcEl = null;
    let sw = 0, sh = 0;
    let bitmap = null;
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        srcEl = bitmap;
        sw = bitmap.width;
        sh = bitmap.height;
      } catch { bitmap = null; }
    }
    let objUrl = '';
    if (!srcEl) {
      objUrl = URL.createObjectURL(file);
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = objUrl; });
      srcEl = img;
      sw = img.naturalWidth;
      sh = img.naturalHeight;
    }
    const maxDim = 540;
    const sc = Math.min(1, maxDim / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.max(120, Math.round(sw * sc));
    c.height = Math.max(120, Math.round(sh * sc));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(srcEl, 0, 0, c.width, c.height);
    if (bitmap) bitmap.close();
    if (objUrl) URL.revokeObjectURL(objUrl);

    const res = await analyzeCanvasFace(c, ctx, { forceInstant: true, isPhoto: true, overlayScale: 1 });
    if (res === 'no_face') toast('ไม่พบใบหน้าชัดเจนในภาพ ลองถ่ายหน้าตรงในที่สว่างอีกครั้ง', 'bad');
    else if (res === 'unknown' || res === 'ambiguous') toast('ไม่ตรงกับนักเรียนในฐานข้อมูล ลองถ่ายให้เห็นใบหน้าชัดขึ้นหรือแจ้งคุณครู', '');
  } catch (err) {
    console.error(err);
    toast('ไม่สามารถวิเคราะห์รูปภาพได้ กรุณาลองใหม่อีกครั้ง', 'bad');
  } finally {
    if (cameraReady) setCamStatus('พร้อมสแกน 106 จุดอัตโนมัติ', 'live');
    else setCamStatus('พร้อมถ่ายรูปสแกนด้วยกล้องมือถือ', '');
  }
});

// Instant Tap-to-Scan button (also triggers native camera photo scan if live camera isn't active)
$('#btnSnapScan').addEventListener('click', async () => {
  if (!cameraReady) {
    $('#photoScanInput').click();
    return;
  }
  if (!modelsReady || !arcSess) {
    preloadModels().catch(() => {});
    toast('กำลังโหลดโมเดลสแกนใบหน้า กรุณารอสักครู่', '');
    return;
  }
  if (!dbReady) {
    prefetchDb().catch(() => {});
    toast('กำลังเตรียมฐานข้อมูลนักเรียน กรุณารอสักครู่', '');
    return;
  }
  if (locked) clearStudent(0);
  matchLockPending = false;
  hudMatchActive = false;
  cooldown.clear();
  const btn = $('#btnSnapScan');
  btn.disabled = true;
  setCamStatus('กำลังสแกนความละเอียดสูง…', 'live');
  try {
    const res = await analyzeCurrentFrame(true);
    if (res === 'no_face') toast('ไม่พบใบหน้าในกล้อง ลองขยับให้ใบหน้าอยู่ในกรอบ', 'bad');
    else if (res === 'too_far') toast('ขยับใบหน้าเข้ามาใกล้กล้องอีกนิดแล้วลองใหม่', '');
    else if (res === 'ambiguous') toast('ขยับเข้าใกล้และมองตรงที่กล้องอีกนิดเพื่อยืนยันตัวตน', '');
    else if (res === 'warming') toast('กำลังเตรียมระบบจดจำใบหน้า กรุณารอสักครู่', '');
    else if (res === 'unknown') {
      toast(isStudentMode()
        ? 'ไม่พบใบหน้าในระบบ กรุณามองตรงที่กล้องในที่สว่าง หรือแจ้งคุณครูห้องพยาบาล'
        : 'ยังไม่ตรงกับฐานข้อมูล — ค้นหาชื่อแล้วกด "จำมุมหน้านี้เพิ่ม" ได้', '');
    }
  } finally {
    btn.disabled = false;
    if (cameraReady && !locked) setCamStatus('พร้อมสแกน 106 จุดอัตโนมัติ', 'live');
  }
});

/* ---------- Open (resting) state & beds (เตียงชาย 1-3 / เตียงหญิง 1-3) ---------- */
const getOpen = () => LS.get('nr_open', {});
const setOpen = (o) => { LS.set('nr_open', o); if (!window.__rtPulling) { try { rtBroadcast(['open']); } catch (_) {} } };
const openFor = (code) => Object.values(getOpen()).find((r) => r.code === code);

function getBedList() {
  const total = Math.max(2, Math.min(20, Number(cfg.beds) || 6));
  const maleN = Math.ceil(total / 2);
  const femaleN = Math.floor(total / 2);
  const list = [];
  for (let i = 1; i <= maleN; i++) list.push({ label: `เตียงชาย ${i}`, short: `ชาย ${i}`, num: i, gender: 'male' });
  for (let i = 1; i <= femaleN; i++) list.push({ label: `เตียงหญิง ${i}`, short: `หญิง ${i}`, num: i, gender: 'female' });
  return list;
}

function detectStudentGender(name) {
  const s = String(name || '').trim();
  if (/^(นาย|เด็กชาย|ด\.ช\.)/.test(s)) return 'male';
  if (/^(นางสาว|นาง|เด็กหญิง|ด\.ญ\.)/.test(s)) return 'female';
  return '';
}

const BED_COL_HEADERS = '<div class="bed-col-head male" aria-hidden="true">ชาย</div><div class="bed-col-head female" aria-hidden="true">หญิง</div>';

function renderBedPicker() {
  const openMap = getOpen();
  const busyBeds = new Map();
  for (const r of Object.values(openMap)) {
    if (r.bed) busyBeds.set(String(r.bed), r.name);
  }
  const beds = getBedList();
  const prefGender = detectStudentGender(locked?.name);
  let firstFree = '';
  if (prefGender) {
    const matchFree = beds.find((b) => b.gender === prefGender && !busyBeds.has(b.label));
    if (matchFree) firstFree = matchFree.label;
  }
  if (!firstFree) {
    const anyFree = beds.find((b) => !busyBeds.has(b.label));
    if (anyFree) firstFree = anyFree.label;
  }
  const html = beds.map((b) => {
    const busy = busyBeds.has(b.label);
    return `
      <label class="bed-opt bed-${b.gender} ${busy ? 'occupied' : ''}" style="--bed-row:${b.num}">
        <input type="radio" name="bed" value="${b.label}" ${!busy && b.label === firstFree ? 'checked' : ''}>
        <span><em class="bed-lbl-desk">${b.label}</em><em class="bed-lbl-mob">${b.num}</em><small>${busy ? 'ไม่ว่าง' : 'ว่าง'}</small></span>
      </label>`;
  });
  $('#bedPicker').innerHTML = BED_COL_HEADERS + html.join('');
}

/* ---------- Dynamic quick chips ---------- */
function renderDynamicChips() {
  $('#symptomChips').innerHTML = cfg.symptoms.map((x) => `<button type="button">${esc(x)}</button>`).join('');
  $('#medChips').innerHTML = cfg.meds.map((x) => `<button type="button">${esc(x)}</button>`).join('');
  if ($('#supplyChips')) $('#supplyChips').innerHTML = cfg.supplies.map((x) => `<button type="button">${esc(x)}</button>`).join('');
}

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

  const maskedName = s._masked || censorName(s.name);
  $('#stPhoto').src = avatarUrlOf(s);
  $('#stPhoto').alt = maskedName;
  $('#stName').textContent = maskedName;
  $('#stMeta').textContent = `รหัส ${s.code} · ${s.room}${s.no ? ` เลขที่ ${s.no}` : ''}`;
  $('#stAdvisor').textContent = s.advisor ? `${isStaffRoom(s.room) ? 'ตำแหน่ง' : 'ครูที่ปรึกษา'}: ${censorAdvisor(s.advisor, s.room)}` : '';

  const mt = $('#stMatch');
  const isFaceScan = String(info.method || '').startsWith('สแกน');
  if (isFaceScan) {
    mt.innerHTML = `<svg class="ic"><use href="#i-eye"/></svg>${esc(info.method)} ${info.confidence}%`;
    mt.className = `match ${info.confidence >= 60 ? 'hi' : 'mid'}`;
  } else {
    mt.innerHTML = `<svg class="ic"><use href="#i-search"/></svg>${esc(info.method || 'เลือกจากรายชื่อ')}`;
    mt.className = 'match manual';
  }

  // Allergy / Chronic condition clinical alert
  const alerts = [];
  if (s.allergy) alerts.push(`แพ้ยา/อาหาร: ${s.allergy}`);
  if (s.chronic) alerts.push(`โรคประจำตัว: ${s.chronic}`);
  $('#allergyBanner').classList.toggle('hidden', !alerts.length);
  $('#allergyText').textContent = alerts.join(' · ');

  // 1-tap live face learning when a fresh live camera face was just captured (< 12s)
  const freshLive = lastLiveFace && (Date.now() - lastLiveFace.ts < 12000);
  const learnBar = $('#learnFaceBar');
  if (freshLive && (!isFaceScan || (info.confidence || 0) < 75 || s.d.length < 4)) {
    learnBar.classList.remove('hidden');
  } else {
    learnBar.classList.add('hidden');
  }

  // Recent visits summary for this student
  const past = getRecords().filter((r) => r.code === s.code);
  const histBar = $('#studentHistoryBar');
  if (past.length) {
    const last = past[0];
    histBar.innerHTML = `
      <span>เคยมาห้องพยาบาล <b>${past.length}</b> ครั้ง · ล่าสุด ${esc(last.date)} (${esc(last.symptom || last.type)})</span>
      <button type="button" class="text-btn" id="btnViewStudentHistory">ดูประวัติ</button>`;
    histBar.classList.remove('hidden');
    $('#btnViewStudentHistory').addEventListener('click', () => {
      clearStudent(2000);
      histRange = 'all';
      $('#historySearch').value = s.code;
      syncRangeButtons();
      if (isMobileLayout()) switchMobileTab('history');
      else switchDeskMode('history');
      renderHistory();
    });
  } else {
    histBar.classList.add('hidden');
  }

  // Active in-room notice vs 1-tap student kiosk check-in vs nurse full form
  const stuMode = isStudentMode();
  const showKioskIn = stuMode && !open;
  $('#studentCheckinCard').classList.toggle('hidden', !showKioskIn);
  $('#restingNotice').classList.toggle('hidden', !open);
  $('#recForm').classList.toggle('hidden', Boolean(open) || stuMode);
  $('#sheetFoot').classList.toggle('hidden', Boolean(open) || stuMode);
  if (open) {
    const isPending = !open.type || open.type === 'รอลงอาการ';
    const typeText = isPending ? 'รอลงอาการ/ยา' : open.type;
    const seq = getVisitSeq(open.id);
    $('#restTypeLabel').textContent = `${seq ? `ลำดับที่ ${seq} · ` : ''}(${typeText})`;
    $('#restBedLabel').textContent = open.bed ? ` · ${open.bed}` : '';
    $('#restSince').textContent = `${open.timeIn} น.`;
    $('#restDur').textContent = fmtDur(mins(open.startMs));
    const subParts = [];
    if (open.symptom) subParts.push(`อาการ: ${open.symptom}`);
    if (open.medicine) subParts.push(`ยา: ${open.medicine}`);
    if (open.supplies) subParts.push(`เวชภัณฑ์: ${open.supplies}`);
    const subEl = $('#restDetailSub');
    subEl.textContent = subParts.join(' · ');
    subEl.classList.toggle('hidden', !subParts.length);
    $('#exitNoteInput').value = '';
    const isRestVisit = String(open.type || '').includes('นอนพัก') || Boolean(open.bed);
    $('#exitStatusSelect').value = isRestVisit ? 'อาการดีขึ้น กลับเข้าห้องเรียน' : 'รับบริการแล้ว กลับเข้าห้องเรียน';
    const editBtnSpan = $('#btnEditCurrentOpen span');
    if (editBtnSpan) editBtnSpan.textContent = isPending ? 'ลงอาการ / จ่ายยา / จัดเตียง' : 'แก้ไขอาการ / เพิ่มยาหรือเตียง';
  }

  const nextSeq = getNextTodaySeq();
  if ($('#nextSeqBadge')) $('#nextSeqBadge').textContent = `ลำดับที่ ${nextSeq} ของวันนี้`;
  const kioskBtn = $('#btnStudentCheckin');
  if (kioskBtn && !open) {
    kioskBtn.innerHTML = `<svg class="ic"><use href="#i-check"/></svg>ยืนยันเข้าห้องพยาบาล (ลำดับที่ ${nextSeq} ของวันนี้)`;
  }
  if ($('#supplyChips') && !$('#supplyChips').children.length) renderDynamicChips();
  if (cameraReady) setCamStatus(`เลือก: ${s._short}`, 'live');
  resetForm();
  renderBedPicker();
  $('.sheet-scroll').scrollTop = 0;
}

$('#btnStudentCancel').addEventListener('click', () => clearStudent(1200));
$('#btnStudentCheckin').addEventListener('click', () => {
  if (!locked) return;
  if (openFor(locked.code)) {
    toast('นักเรียนคนนี้อยู่ในห้องพยาบาลอยู่แล้ว', 'bad');
    feedback(false);
    return;
  }
  if (cfg.autoLearn && String(lockedInfo?.method || '').startsWith('สแกน') && (lockedInfo.confidence || 0) >= 62 && lockedInfo.liveDesc && locked.d.length < 6) {
    appendLiveFaceToStudent(locked, lockedInfo.liveDesc, true);
  }
  const now = new Date();
  const rec = {
    action: 'add',
    id: `${now.getTime().toString(36)}-${locked.code}`,
    date: dateStr(now),
    timeIn: timeStr(now),
    timeOut: '',
    duration: '',
    code: locked.code,
    name: locked.name,
    room: locked.room,
    advisor: locked.advisor || '',
    bed: '',
    type: 'รอลงอาการ',
    symptom: '',
    medicine: '',
    supplies: '',
    temp: '',
    bp: '',
    referral: '',
    exitStatus: '',
    note: '',
    method: lockedInfo?.method || 'สแกน ArcFace 512 มิติ',
    confidence: lockedInfo?.confidence ?? '',
    staff: 'นักเรียน (สแกนด้วยตนเอง)',
  };
  const o = getOpen();
  o[rec.id] = {
    id: rec.id, code: rec.code, name: rec.name, room: rec.room,
    bed: '', type: 'รอลงอาการ', timeIn: rec.timeIn, date: rec.date,
    startMs: now.getTime(), symptom: '', medicine: '', supplies: '',
  };
  setOpen(o);

  const recs = getRecords();
  const { action: _a, ...stored } = rec;
  recs.unshift(stored);
  saveRecords(recs);
  const seq = getVisitSeq(rec.id, recs);

  enqueue(rec);
  feedback(true);
  const stSnap = locked;
  showSuccessCard({
    photo: avatarUrlOf(stSnap),
    name: stSnap.name,
    meta: `${stSnap.room} · เวลา ${rec.timeIn} น.`,
    title: 'เข้าห้องพยาบาลเรียบร้อย',
    badge: `ลำดับที่ ${seq || 1} ของวันนี้`,
    mode: 'in',
  });
  toast(`บันทึกเข้าห้องพยาบาล ${stSnap._short || stSnap.name} (ลำดับที่ ${seq || 1} ของวันนี้) · กรุณาติดต่อพี่พยาบาล/ยุวอาสา`, 'ok');
  clearStudent(3500);
  renderRest();
  renderHistory();
});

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
    setCamStatus('พร้อมสแกนโครงหน้าอัตโนมัติ', 'live');
    $('#camHint').textContent = 'มองตรงที่กล้อง สแกนอัตโนมัติทั้งหน้าปกติ ยิ้ม ใส่แมสก์ หรือบาดเจ็บ';
  }
}

$('#btnClear').addEventListener('click', () => clearStudent(1200));
$('#sheetBackdrop').addEventListener('click', () => clearStudent(1200));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && locked && !$('#detailModal').open && !$('#studentModal').open && !$('#passModal').open) {
    clearStudent(1200);
  }
});

/* ---------- Mobile bottom-sheet swipe down ---------- */
(() => {
  const sheet = $('#sheet');
  const scroller = $('.sheet-scroll');
  let startY = 0, dy = 0, dragging = false;
  sheet.addEventListener('touchstart', (e) => {
    if (!isMobileLayout() || !locked) return;
    if (!e.target.closest('.sheet-handle, .student') && scroller.scrollTop > 2) return;
    startY = e.touches[0].clientY; dy = 0; dragging = true;
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (!dragging) return;
    const delta = e.touches[0].clientY - startY;
    if (delta <= 0) { dy = 0; sheet.style.transform = ''; return; }
    if (scroller.scrollTop > 2 && !e.target.closest('.sheet-handle')) { dragging = false; return; }
    dy = delta;
    sheet.style.transition = 'none';
    sheet.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  const end = () => {
    if (!dragging) return;
    dragging = false; sheet.style.transition = '';
    if (dy > 95) clearStudent(1200);
    else sheet.style.transform = '';
  };
  sheet.addEventListener('touchend', end, { passive: true });
  sheet.addEventListener('touchcancel', end, { passive: true });
})();

/* ---------- Form interactions & clinical alerts ---------- */
function syncChipInput(inputEl, chipBoxEl, parts) {
  if (!inputEl) return;
  inputEl.value = parts.join(', ');
  if (chipBoxEl) {
    const activeSet = new Set(parts);
    $$('button', chipBoxEl).forEach((b) => b.classList.toggle('on', activeSet.has(b.textContent.trim())));
  }
}

function applyAutoWoundSupplies(inputEl, chipBoxEl, enable) {
  if (!inputEl) return;
  const cur = inputEl.value.split(',').map((x) => x.trim()).filter(Boolean);
  let next;
  if (enable) {
    const set = new Set(cur);
    next = [...cur];
    for (const item of WOUND_AUTO_SUPPLIES) {
      if (!set.has(item)) {
        set.add(item);
        next.push(item);
      }
    }
  } else {
    const woundSet = new Set(WOUND_AUTO_SUPPLIES);
    next = cur.filter((x) => !woundSet.has(x));
  }
  syncChipInput(inputEl, chipBoxEl, next);
}

function deriveAutoExitStatus(referralStr) {
  const ref = String(referralStr || '');
  if (ref.includes('ส่งต่อโรงพยาบาล')) return 'ส่งต่อโรงพยาบาล';
  if (ref.includes('ผู้ปกครองรับกลับบ้าน')) return 'ผู้ปกครองมารับกลับบ้าน';
  return 'รับบริการแล้ว กลับเข้าห้องเรียน';
}

function resetForm() {
  $('#recForm').reset();
  $$('.chips button').forEach((b) => b.classList.remove('on'));
  $('#temp').classList.remove('fever');
  $('#vitalWarn').classList.add('hidden');
  $('#vitalWarn').textContent = '';
  updateFormSections();
}

function updateFormSections(ev) {
  if ($('#supplyChips') && !$('#supplyChips').children.length) renderDynamicChips();
  const types = $$('input[name="type"]:checked').map((i) => i.value);
  const resting = types.includes('นอนพัก');
  const woundChecked = hasWoundType(types);

  if (ev?.target?.name === 'type' && WOUND_TYPES.includes(ev.target.value)) {
    if (ev.target.checked) {
      applyAutoWoundSupplies($('#supplies'), $('#supplyChips'), true);
    } else if (!woundChecked) {
      const symParts = ($('#symptom')?.value || '').split(',').map((x) => x.trim());
      if (!symParts.some((x) => x === 'ล้างแผล' || x === 'แผลสด')) {
        applyAutoWoundSupplies($('#supplies'), $('#supplyChips'), false);
      }
    }
  }

  $('#bedBox').classList.toggle('show', resting);
  $('#medBox').classList.toggle('show', types.includes('รับยา'));
  if ($('#supplyBox')) $('#supplyBox').classList.toggle('show', types.includes('เบิกเวชภัณฑ์') || woundChecked);
  $('#vitalBox').classList.toggle('show', types.includes('วัดไข้/ความดัน'));

  const saveBtn = $('#btnSave');
  if (saveBtn) {
    saveBtn.innerHTML = resting
      ? '<svg class="ic"><use href="#i-save"/></svg>บันทึกเข้าห้องพยาบาล (นอนพัก)'
      : '<svg class="ic"><use href="#i-check"/></svg>บันทึกรับบริการ (ออกห้องอัตโนมัติ)';
  }

  if (ev?.target?.checked) {
    const val = ev.target.value;
    const targetBox = val === 'นอนพัก' ? $('#bedBox')
      : val === 'รับยา' ? $('#medBox')
      : (val === 'เบิกเวชภัณฑ์' || WOUND_TYPES.includes(val)) ? $('#supplyBox')
      : val === 'วัดไข้/ความดัน' ? $('#vitalBox')
      : null;
    if (targetBox) requestAnimationFrame(() => targetBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }
}
$$('input[name="type"]').forEach((i) => i.addEventListener('change', updateFormSections));

$$('.chips[data-target]').forEach((box) => {
  const input = document.getElementById(box.dataset.target);
  if (!input) return;
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const label = b.textContent.trim();
    const parts = input.value.split(',').map((x) => x.trim()).filter(Boolean);
    const idx = parts.indexOf(label);
    const turningOn = idx < 0;
    if (!turningOn) { parts.splice(idx, 1); b.classList.remove('on'); }
    else { parts.push(label); b.classList.add('on'); }
    input.value = parts.join(', ');

    // Auto-select wound-care topic + all 6 wound supplies when tapping ล้างแผล or แผลสด in อาการ/สาเหตุ
    if (box.id === 'symptomChips' && (label === 'ล้างแผล' || label === 'แผลสด') && turningOn) {
      const cb = $(`input[name="type"][value="${label}"]`);
      if (cb && !cb.checked) cb.checked = true;
      updateFormSections();
      applyAutoWoundSupplies($('#supplies'), $('#supplyChips'), true);
    }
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
$('#bpSys').addEventListener('input', () => { checkVitals(); if ($('#bpSys').value.length >= 3) $('#bpDia').focus(); });
$('#bpDia').addEventListener('input', checkVitals);

function appendLiveFaceToStudent(s, sample, silent = false) {
  if (!s || !sample?.desc) return false;
  const custom = getCustomStudents();
  const base = custom[s.code] || {
    code: s.code, name: s.name, room: s.room, no: s.no || '',
    advisor: s.advisor || '', allergy: s.allergy || '', chronic: s.chronic || '',
    phone: s.phone || '', photo: persistPhotoOf(s) || sample.photo || '',
    d: serializeVecsQ16(s.d), w: serializeVecsQ16(s.w), u: serializeVecsQ16(s.u),
    g: s.g ? [...s.g] : null, custom: true,
  };
  const descs = serializeVecsQ16(base.d);
  if (descs.length >= 6) descs.splice(3, 1);
  descs.push(sample.desc);
  base.d = descs;
  if (sample.wideDesc) {
    const wList = serializeVecsQ16(base.w);
    if (wList.length >= 3) wList.splice(1, 1);
    wList.push(sample.wideDesc);
    base.w = wList;
  }
  if (sample.upperDesc) {
    const uList = serializeVecsQ16(base.u);
    if (uList.length >= 3) uList.splice(1, 1);
    uList.push(sample.upperDesc);
    base.u = uList;
  }
  if (!base.photo && sample.photo) base.photo = sample.photo;
  if ((!base.g || base.g.length < 18) && sample.geo) base.g = sample.geo;
  custom[s.code] = base;
  setCustomStudents(custom);
  rebuildStudentIndex();
  enqueue({ action: 'upsertStudent', ...base });
  if (!silent) {
    $('#learnFaceBar').classList.add('hidden');
    toast(`จำมุมใบหน้าเพิ่มให้ ${s._short || s.name} แล้ว (รวม ${descs.length} มุม)`, 'ok');
    feedback(true);
  }
  return true;
}

$('#btnLearnFace').addEventListener('click', () => {
  if (!locked || !lastLiveFace) return;
  appendLiveFaceToStudent(locked, lastLiveFace, false);
});

/* ---------- Save check-in & auto-checkout for non-resting visits ---------- */
$('#recForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!locked) return;
  const types = $$('input[name="type"]:checked').map((i) => i.value);
  if (!types.length) {
    toast('กรุณาเลือกรายการที่มาห้องพยาบาลอย่างน้อย 1 อย่าง', 'bad');
    feedback(false);
    return;
  }
  if (openFor(locked.code)) {
    toast('นักเรียนคนนี้อยู่ในห้องพยาบาลอยู่แล้ว กรุณากดบันทึกออกก่อน หรือแก้ไขรายการเดิม', 'bad');
    feedback(false);
    return;
  }

  // Gentle auto-learning: if high-confidence live face was scanned and student has < 5 samples, remember real-room lighting angle
  if (cfg.autoLearn && String(lockedInfo?.method || '').startsWith('สแกน') && (lockedInfo.confidence || 0) >= 62 && lockedInfo.liveDesc && locked.d.length < 6) {
    appendLiveFaceToStudent(locked, lockedInfo.liveDesc, true);
  }

  const now = new Date();
  const tNow = timeStr(now);
  const resting = types.includes('นอนพัก');
  const hasVital = types.includes('วัดไข้/ความดัน');
  const sys = $('#bpSys').value.trim();
  const dia = $('#bpDia').value.trim();
  const bpStr = hasVital && (sys || dia) ? `${sys || '-'}/${dia || '-'}` : '';
  const tempStr = hasVital ? $('#temp').value.trim() : '';
  const bed = resting ? ($('input[name="bed"]:checked')?.value || '') : '';
  const referralStr = $$('input[name="ref"]:checked').map((i) => i.value).join(', ');

  const showSupply = types.includes('เบิกเวชภัณฑ์') || hasWoundType(types);
  const supplyVal = (showSupply && $('#supplies')) ? $('#supplies').value.trim() : '';

  const rec = {
    action: 'add',
    id: `${now.getTime().toString(36)}-${locked.code}`,
    date: dateStr(now),
    timeIn: tNow,
    timeOut: resting ? '' : tNow,
    duration: resting ? '' : 0,
    code: locked.code,
    name: locked.name,
    room: locked.room,
    advisor: locked.advisor || '',
    bed,
    type: types.join(', '),
    symptom: $('#symptom').value.trim(),
    medicine: types.includes('รับยา') ? $('#medicine').value.trim() : '',
    supplies: supplyVal,
    temp: tempStr,
    bp: bpStr,
    referral: referralStr,
    exitStatus: resting ? '' : deriveAutoExitStatus(referralStr),
    note: $('#note').value.trim(),
    method: lockedInfo.method || 'ค้นหาชื่อ',
    confidence: lockedInfo.confidence ?? '',
    staff: isStudentMode() ? 'นักเรียน (สแกนด้วยตนเอง)' : (cfg.staff || ''),
  };

  if (resting) {
    const o = getOpen();
    o[rec.id] = {
      id: rec.id, code: rec.code, name: rec.name, room: rec.room,
      bed: rec.bed, type: rec.type, timeIn: rec.timeIn, date: rec.date,
      startMs: now.getTime(), symptom: rec.symptom, medicine: rec.medicine, supplies: rec.supplies,
    };
    setOpen(o);
  }

  const recs = getRecords();
  const { action: _a, ...stored } = rec;
  recs.unshift(stored);
  saveRecords(recs);
  const seq = getVisitSeq(rec.id, recs);

  enqueue(rec);
  const stSnap = locked;
  showSuccessCard({
    photo: avatarUrlOf(stSnap),
    name: stSnap.name,
    meta: `${stSnap.room}${rec.bed ? ` · ${rec.bed}` : ''} · ${rec.type}`,
    title: resting ? 'บันทึกเข้าห้องพยาบาลแล้ว' : 'บันทึกรับบริการ · ออกห้องอัตโนมัติ',
    badge: resting ? `ลำดับที่ ${seq || 1} ของวันนี้` : `ลำดับที่ ${seq || 1} ของวันนี้ · ออกห้องแล้ว`,
    mode: resting ? 'in' : 'out',
  });
  toast(
    resting
      ? `บันทึกเข้าห้องพยาบาล ${stSnap._short || stSnap.name} (ลำดับที่ ${seq || 1} ของวันนี้)`
      : `บันทึก ${stSnap._short || stSnap.name} (ลำดับที่ ${seq || 1}) · ออกห้องพยาบาลอัตโนมัติแล้ว`,
    'ok',
  );
  clearStudent(resting ? 8500 : 3500);
  renderRest();
  renderHistory();
});

function defaultExitStatusFor(entry) {
  const isRest = String(entry?.type || '').includes('นอนพัก') || Boolean(entry?.bed);
  return isRest ? 'อาการดีขึ้น กลับเข้าห้องเรียน' : 'รับบริการแล้ว กลับเข้าห้องเรียน';
}

function checkout(id, exitStatus = '', exitNote = '') {
  const o = getOpen();
  const r = o[id];
  const recs = getRecords();
  const rec = recs.find((x) => x.id === id);
  if (!r && !rec) return;

  const finalExitStatus = exitStatus || defaultExitStatusFor(r || rec);
  const now = new Date();
  const tOut = timeStr(now);
  let dur = 0;
  if (r?.startMs) {
    dur = mins(r.startMs, now.getTime());
  } else if (rec?.date && rec?.timeIn) {
    const [h, m] = rec.timeIn.split(':').map(Number);
    const start = new Date(`${rec.date}T${String(h || 0).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}:00+07:00`).getTime();
    dur = Number.isFinite(start) ? mins(start, now.getTime()) : 0;
  }

  if (r) { delete o[id]; setOpen(o); }
  if (rec) {
    rec.timeOut = tOut;
    rec.duration = dur;
    rec.exitStatus = finalExitStatus;
    if (exitNote) rec.note = rec.note ? `${rec.note} | ${exitNote}` : exitNote;
    saveRecords(recs);
  }

  enqueue({ action: 'checkout', id, timeOut: tOut, duration: dur, exitStatus: finalExitStatus, note: exitNote });
  feedback(true);
  const entry = r || rec;
  const stObj = byCode.get(entry.code);
  showSuccessCard({
    photo: avatarUrlOf(stObj),
    name: entry.name,
    meta: `${entry.room || ''} · ออกเวลา ${tOut} น.`,
    title: 'บันทึกออกจากห้องพยาบาลแล้ว',
    badge: `อยู่ในห้อง ${fmtDur(dur)}`,
    mode: 'out',
  });
  toast(`บันทึกออก ${censorName(entry.name)} (${fmtDur(dur)})`, 'ok');
  if (locked && locked.code === entry.code) clearStudent(8500);
  renderRest();
  renderHistory();
}

$('#btnCheckoutCurrent').addEventListener('click', () => {
  if (!lockedInfo?.open) return;
  checkout(lockedInfo.open.id, $('#exitStatusSelect').value, $('#exitNoteInput').value.trim());
});

$('#btnEditCurrentOpen').addEventListener('click', () => {
  if (!lockedInfo?.open) return;
  openDetailModal(lockedInfo.open.id, true);
});

/* ---------- Active in-room view & Bed monitor ---------- */
function renderRest() {
  const openMap = getOpen();
  const list = Object.values(openMap).sort((a, b) => recChronoKey(a).localeCompare(recChronoKey(b)));
  $('#restCount').textContent = list.length;
  const tabBadge = $('#tabRestBadge');
  tabBadge.textContent = list.length;
  tabBadge.classList.toggle('hidden', list.length === 0);

  // Bed overview strip (เตียงชาย 1-3 / เตียงหญิง 1-3 with live duration & progress bar)
  const byBed = new Map();
  for (const r of list) if (r.bed) byBed.set(r.bed, r);
  const beds = getBedList();
  const tiles = beds.map((b) => {
    const occ = byBed.get(b.label);
    const lblHtml = `<span class="bed-lbl-desk">${b.label}</span><span class="bed-lbl-mob">${b.num}</span>`;
    if (occ) {
      const s = byCode.get(occ.code);
      const m = mins(occ.startMs);
      const lvl = m >= 60 ? 'long' : m >= 30 ? 'warn' : 'ok';
      const pct = Math.min(100, Math.max(10, Math.round((m / 60) * 100)));
      const shortDur = m < 60 ? `${m} น.` : `${Math.floor(m / 60)}ชม.${m % 60 ? `${m % 60}น.` : ''}`;
      return `
        <button type="button" class="bed-tile bed-${b.gender} busy ${lvl}" style="--bed-row:${b.num}" data-open-id="${esc(occ.id)}" title="${b.label} · แตะเพื่อดูรายละเอียดหรือบันทึกออก">
          <b>${lblHtml}<span class="bed-dur ${lvl}">${shortDur}</span></b>
          <span class="bed-who">${esc(s?._short || censorShortName(occ.name))}</span>
          <i class="bed-bar" aria-hidden="true"><em style="width:${pct}%"></em></i>
        </button>`;
    }
    return `
      <div class="bed-tile bed-${b.gender}" style="--bed-row:${b.num}">
        <b>${lblHtml}<i class="dot"></i></b>
        <span class="bed-who">ว่าง</span>
      </div>`;
  });
  $('#bedOverview').innerHTML = BED_COL_HEADERS + tiles.join('');
  $$('[data-open-id]', $('#bedOverview')).forEach((b) => {
    b.addEventListener('click', () => openDetailModal(b.dataset.openId));
  });

  const box = $('#restList');
  if (!list.length) {
    if (initialSyncing) {
      box.innerHTML = renderSkeletonCards(2);
      return;
    }
    box.innerHTML = '<div class="empty"><svg class="ic"><use href="#i-clock"/></svg><span>ไม่มีนักเรียนอยู่ในห้องพยาบาลขณะนี้</span></div>';
    return;
  }

  const today = dateStr();
  const seqMap = buildDailySeqMap(getRecords(), openMap);
  box.innerHTML = list.map((r) => {
    const s = byCode.get(r.code);
    const m = mins(r.startMs);
    const seq = seqMap.get(r.id);
    const seqTag = seq ? `<span class="tag seq">ลำดับที่ ${seq}</span>` : '';
    const isPending = !r.type || r.type === 'รอลงอาการ';
    const carry = r.date !== today ? '<span class="tag warn">ค้างจากวันก่อน</span>' : '';
    const bedTag = r.bed ? `<span class="tag info">${esc(r.bed)}</span>` : '';
    const typeTag = isPending
      ? '<span class="tag warn">รอลงอาการ/ยา</span>'
      : `<span class="tag">${esc(r.type)}</span>`;
    const subParts = [r.room, `เข้า ${normalizeTime(r.timeIn)} น.`];
    if (r.symptom) subParts.push(r.symptom);
    if (r.medicine) subParts.push(`ยา: ${r.medicine}`);
    if (r.supplies) subParts.push(`เวชภัณฑ์: ${r.supplies}`);
    return `
      <div class="rest-item ${isPending ? 'pending-clinical' : ''}" data-detail="${esc(r.id)}">
        <img src="${avatarUrlOf(s)}" alt="" width="52" height="52" decoding="async">
        <div>
          <div class="nm">${seqTag} ${esc(s?._masked || censorName(r.name))} ${bedTag} ${typeTag} ${carry}</div>
          <div class="sub">${esc(subParts.join(' · '))}</div>
        </div>
        <div class="side">
          <span class="dur ${m >= 60 ? 'long' : m >= 45 ? 'warn' : ''}">
            <svg class="ic"><use href="#i-clock"/></svg>
            <span class="dur-txt" data-start="${r.startMs}">${fmtDur(m)}</span>
          </span>
          <div class="side-btns">
            <button class="btn ${isPending ? 'primary' : ''} xs" type="button" data-clinical="${esc(r.id)}">${isPending ? 'ลงอาการ/ยา' : 'แก้ไข/ยา'}</button>
            <button class="btn success xs" type="button" data-out="${esc(r.id)}">บันทึกออก</button>
          </div>
        </div>
      </div>`;
  }).join('');

  $$('[data-clinical]', box).forEach((b) => {
    b.addEventListener('click', (e) => { e.stopPropagation(); openDetailModal(b.dataset.clinical, true); });
  });
  $$('[data-out]', box).forEach((b) => {
    b.addEventListener('click', (e) => { e.stopPropagation(); checkout(b.dataset.out); });
  });
  $$('[data-detail]', box).forEach((card) => {
    card.addEventListener('click', () => openDetailModal(card.dataset.detail));
  });
}

/* ---------- History, filtering, analytics & Detail Modal ---------- */
function getFilteredRecords() {
  const all = getRecords();
  const isHomeCompact = !isMobileLayout() && deskMode === 'home';
  const today = dateStr();
  const yest = daysAgoStr(1);
  const week = daysAgoStr(6);
  const q = isHomeCompact ? '' : $('#historySearch').value.trim().toLowerCase();

  return all.filter((r) => {
    if (isHomeCompact) return r.date === today;
    if (histDate) {
      if (r.date !== histDate) return false;
    } else if (histRange === 'today') {
      if (r.date !== today) return false;
    } else if (histRange === 'yesterday') {
      if (r.date !== yest) return false;
    } else if (histRange === '7d') {
      if (r.date < week) return false;
    }

    const isActive = !r.timeOut;
    if (histFilter === 'resting' && !isActive) return false;
    if (histFilter === 'done' && isActive) return false;
    if (histFilter === 'med' && !r.type.includes('รับยา') && !r.medicine) return false;
    if (histFilter === 'supply' && !r.type.includes('เวชภัณฑ์') && !WOUND_TYPES.some((w) => r.type.includes(w)) && !r.supplies) return false;
    if (histFilter === 'ref' && !r.referral) return false;

    if (q) {
      const hay = `${r.code} ${r.name} ${r.room} ${r.symptom} ${r.medicine} ${r.supplies || ''} ${r.type} ${r.bed} ${r.note} ${r.advisor}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderAnalytics(list) {
  const symMap = new Map();
  const medMap = new Map();
  const supMap = new Map();
  const hourBuckets = new Map();
  for (let h = 7; h <= 16; h++) hourBuckets.set(h, 0);
  const gradeCounts = { 'ม.1': 0, 'ม.4': 0, 'ม.6': 0, 'ครู/บุคลากร': 0, 'อื่นๆ': 0 };

  for (const r of list) {
    for (const s of String(r.symptom || '').split(',').map((x) => x.trim()).filter(Boolean)) {
      symMap.set(s, (symMap.get(s) || 0) + 1);
    }
    for (const m of String(r.medicine || '').split(',').map((x) => x.trim()).filter(Boolean)) {
      medMap.set(m, (medMap.get(m) || 0) + 1);
    }
    for (const p of String(r.supplies || '').split(',').map((x) => x.trim()).filter(Boolean)) {
      supMap.set(p, (supMap.get(p) || 0) + 1);
    }
    const hm = String(normalizeTime(r.timeIn) || '').match(/^(\d{2}):/);
    if (hm) {
      const hr = Math.max(7, Math.min(16, Number(hm[1])));
      hourBuckets.set(hr, (hourBuckets.get(hr) || 0) + 1);
    }
    const rm = String(r.room || '').trim();
    if (rm.startsWith('ม.1')) gradeCounts['ม.1']++;
    else if (rm.startsWith('ม.4')) gradeCounts['ม.4']++;
    else if (rm.startsWith('ม.6')) gradeCounts['ม.6']++;
    else if (/^(ครู|บุคลากร|อาจารย์|ผู้บริหาร|เจ้าหน้าที่)/.test(rm)) gradeCounts['ครู/บุคลากร']++;
    else gradeCounts['อื่นๆ']++;
  }

  // 1) Hourly column chart (07:00 - 16:00)
  const hrVals = [...hourBuckets.entries()];
  const maxHr = Math.max(1, ...hrVals.map(([, v]) => v));
  const hourlyHtml = `
    <div class="insight-card">
      <h4>ช่วงเวลาที่เข้าห้องพยาบาล (รายชั่วโมง)</h4>
      ${list.length ? `
        <div class="hr-chart" role="img" aria-label="กราฟจำนวนผู้เข้าใช้ตามช่วงเวลา">
          ${hrVals.map(([h, v]) => {
            const pct = v ? Math.max(12, Math.round((v / maxHr) * 100)) : 4;
            const peak = v > 0 && v === maxHr;
            return `<div class="hr-col ${peak ? 'peak' : ''}" title="${String(h).padStart(2, '0')}:00 น. · ${v} คน">
              <span class="hr-val">${v || ''}</span>
              <div class="hr-bar-wrap"><div class="hr-bar" style="height:${pct}%"></div></div>
              <span class="hr-lbl">${String(h).padStart(2, '0')}</span>
            </div>`;
          }).join('')}
        </div>` : '<p class="muted sm">ยังไม่มีข้อมูล</p>'}
    </div>`;

  // 2) Grade & Staff breakdown pure-SVG Donut chart
  const gradePalette = [
    ['ม.1', '#0f766e'],
    ['ม.4', '#0284c7'],
    ['ม.6', '#4f46e5'],
    ['ครู/บุคลากร', '#d97706'],
    ['อื่นๆ', '#94a3b8'],
  ];
  const totalG = list.length || 0;
  const r = 34;
  const circ = 2 * Math.PI * r;
  let offset = 0;
  const segs = gradePalette
    .filter(([k]) => gradeCounts[k] > 0)
    .map(([k, color]) => {
      const val = gradeCounts[k];
      const len = (val / Math.max(1, totalG)) * circ;
      const dash = `${len.toFixed(2)} ${(circ - len).toFixed(2)}`;
      const seg = `<circle cx="44" cy="44" r="${r}" fill="none" stroke="${color}" stroke-width="11" stroke-dasharray="${dash}" stroke-dashoffset="${(-offset).toFixed(2)}" stroke-linecap="butt"/>`;
      offset += len;
      return seg;
    }).join('');
  const gradeHtml = `
    <div class="insight-card">
      <h4>สัดส่วนตามระดับชั้น</h4>
      ${totalG ? `
        <div class="donut-wrap">
          <svg class="donut-svg" viewBox="0 0 88 88" aria-label="สัดส่วนระดับชั้น">
            <circle cx="44" cy="44" r="${r}" fill="none" stroke="rgba(15,23,42,.07)" stroke-width="11"/>
            <g transform="rotate(-90 44 44)">${segs}</g>
            <text x="44" y="42" text-anchor="middle" class="donut-num">${totalG}</text>
            <text x="44" y="54" text-anchor="middle" class="donut-sub">รายการ</text>
          </svg>
          <div class="donut-legend">
            ${gradePalette.filter(([k]) => gradeCounts[k] > 0).map(([k, color]) => {
              const v = gradeCounts[k];
              const p = Math.round((v / totalG) * 100);
              return `<div class="dl-row"><i style="background:${color}"></i><span>${k}</span><b>${v} (${p}%)</b></div>`;
            }).join('')}
          </div>
        </div>` : '<p class="muted sm">ยังไม่มีข้อมูล</p>'}
    </div>`;

  const renderBars = (title, map) => {
    const top = [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (!top.length) return `<div class="bar-group"><h4>${title}</h4><p class="muted sm">ยังไม่มีข้อมูล</p></div>`;
    const max = top[0][1] || 1;
    return `<div class="bar-group"><h4>${title}</h4>${top.map(([k, v]) => `
      <div class="bar-row"><span>${esc(k)}</span><b>${v} ครั้ง</b>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.round((v / max) * 100)}%"></div></div>
      </div>`).join('')}</div>`;
  };
  $('#analyticsBody').innerHTML = hourlyHtml + gradeHtml + renderBars('อาการที่พบบ่อย', symMap) + renderBars('ยาที่จ่ายบ่อย', medMap) + (supMap.size ? renderBars('เวชภัณฑ์ที่เบิกบ่อย', supMap) : '');
}

const prevStatsState = { total: null, active: null, meds: null, avg: null };
function animateStatValue(el, fromVal, toVal, suffix = '') {
  if (!el) return;
  if (fromVal === null || fromVal === toVal || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = `${toVal}${suffix}`;
    return;
  }
  const start = performance.now();
  const dur = 320;
  const step = (now) => {
    const t = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - t, 3);
    const cur = Math.round(fromVal + (toVal - fromVal) * eased);
    el.textContent = `${cur}${suffix}`;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function renderHistory() {
  const all = getRecords();
  const seqMap = buildDailySeqMap(all);
  const todayCount = all.filter((r) => r.date === dateStr()).length;
  const tabBadge = $('#tabTodayBadge');
  tabBadge.textContent = todayCount;
  tabBadge.classList.toggle('hidden', todayCount === 0);

  const list = getFilteredRecords();
  const activeNow = Object.keys(getOpen()).length;
  const medsCount = list.filter((r) => r.type.includes('รับยา') || r.medicine).length;
  const durs = list.filter((r) => r.timeOut && r.duration !== '' && r.duration != null && (Number(r.duration) > 0 || String(r.type || '').includes('นอนพัก'))).map((r) => Number(r.duration));
  const avgDur = durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : 0;

  const statsEl = $('#stats');
  if (!statsEl.querySelector('[data-stat="total"]')) {
    statsEl.innerHTML = `
      <div class="stat"><b data-stat="total">${list.length}</b><span>จำนวนรายการ</span></div>
      <div class="stat"><b data-stat="active">${activeNow}</b><span>อยู่ในห้องตอนนี้</span></div>
      <div class="stat"><b data-stat="meds">${medsCount}</b><span>รายการรับยา</span></div>
      <div class="stat"><b data-stat="avg">${durs.length ? `${avgDur} น.` : '-'}</b><span>ใช้เวลาเฉลี่ย</span></div>`;
  } else {
    animateStatValue(statsEl.querySelector('[data-stat="total"]'), prevStatsState.total, list.length);
    animateStatValue(statsEl.querySelector('[data-stat="active"]'), prevStatsState.active, activeNow);
    animateStatValue(statsEl.querySelector('[data-stat="meds"]'), prevStatsState.meds, medsCount);
    const avgEl = statsEl.querySelector('[data-stat="avg"]');
    if (durs.length) animateStatValue(avgEl, prevStatsState.avg ?? 0, avgDur, ' น.');
    else if (avgEl) avgEl.textContent = '-';
  }
  prevStatsState.total = list.length;
  prevStatsState.active = activeNow;
  prevStatsState.meds = medsCount;
  prevStatsState.avg = durs.length ? avgDur : null;

  renderAnalytics(list);

  const qIds = new Set(LS.get('nr_queue', []).map((x) => x.id));
  const box = $('#historyList');
  if (!list.length) {
    if (initialSyncing) {
      box.innerHTML = renderSkeletonCards(3);
      return;
    }
    box.innerHTML = '<div class="empty"><svg class="ic"><use href="#i-list"/></svg><span>ไม่พบรายการเข้า-ออกในช่วงที่เลือก</span></div>';
    return;
  }

  const today = dateStr();
  box.innerHTML = list.map((r) => {
    const s = byCode.get(r.code);
    const seq = seqMap.get(r.id);
    const isActive = !r.timeOut;
    const pend = qIds.has(r.id);
    const statusTag = isActive
      ? `<span class="tag info">${r.bed ? esc(r.bed) + ' · ' : ''}อยู่ในห้อง</span>`
      : r.referral
        ? `<span class="tag warn">${esc(r.referral.split(',')[0])}</span>`
        : '<span class="tag ok">ออกแล้ว</span>';

    const isInstantExit = !isActive && r.timeOut === r.timeIn && Number(r.duration || 0) === 0 && !String(r.type || '').includes('นอนพัก');
    const timeLine = isActive
      ? `เข้า ${esc(r.timeIn)} น. · ยังไม่ออก`
      : isInstantExit
        ? `เวลา ${esc(r.timeIn)} น. · ออกห้องอัตโนมัติ`
        : r.timeOut
          ? `เข้า ${esc(r.timeIn)} น. → ออก ${esc(r.timeOut)} น. (${fmtDur(r.duration || 0)})`
          : `เวลา ${esc(r.timeIn)} น.`;

    const details = [r.type];
    if (r.symptom) {
      const typeSet = new Set(String(r.type || '').split(',').map((x) => x.trim()).filter(Boolean));
      const extraSym = String(r.symptom).split(',').map((x) => x.trim()).filter((x) => x && !typeSet.has(x)).join(', ');
      if (extraSym) details.push(extraSym);
    }
    if (r.medicine) details.push(`ยา: ${r.medicine}`);
    if (r.supplies) details.push(`เวชภัณฑ์: ${r.supplies}`);
    if (r.temp) details.push(`${r.temp} °C`);
    if (r.bp) details.push(`BP ${r.bp}`);

    return `
      <button type="button" class="hist-card" data-rec-id="${esc(r.id)}">
        <img src="${avatarUrlOf(s)}" alt="" width="46" height="46" loading="lazy" decoding="async">
        <div>
          <div class="h-top">
            ${seq ? `<span class="tag seq">ลำดับที่ ${seq}</span>` : ''}
            <span class="h-name">${esc(s?._masked || censorName(r.name))}</span>
            <span class="muted sm">${esc(r.room)}</span>
            ${r.date !== today ? `<span class="tag">${esc(r.date)}</span>` : ''}
          </div>
          <div class="h-time"><svg class="ic"><use href="#i-clock"/></svg><span>${timeLine}</span></div>
          <div class="h-detail">${esc(details.join(' · '))}</div>
        </div>
        <div class="hist-right">
          ${statusTag}
          <span class="st-dot ${pend ? 'pending' : 'sent'}" title="${pend ? 'รอส่งขึ้น Sheets' : 'บันทึกแล้ว'}">
            <svg class="ic"><use href="#${pend ? 'i-clock' : 'i-check'}"/></svg>
          </span>
        </div>
      </button>`;
  }).join('');
}

$('#historyList')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-rec-id]');
  if (btn) openDetailModal(btn.dataset.recId);
});

function syncRangeButtons() {
  $$('#dateRangeSeg button').forEach((b) => b.classList.toggle('active', !histDate && b.dataset.range === histRange));
}
$$('#dateRangeSeg button').forEach((b) => {
  b.addEventListener('click', () => {
    histRange = b.dataset.range;
    histDate = '';
    $('#historyDate').value = '';
    syncRangeButtons();
    renderHistory();
  });
});
$('#historyDate').addEventListener('change', () => {
  histDate = $('#historyDate').value;
  syncRangeButtons();
  renderHistory();
});
let histSearchRaf = 0;
$('#historySearch').addEventListener('input', () => {
  cancelAnimationFrame(histSearchRaf);
  histSearchRaf = requestAnimationFrame(renderHistory);
});
$$('#statusFilters button').forEach((b) => {
  b.addEventListener('click', () => {
    histFilter = b.dataset.filter;
    $$('#statusFilters button').forEach((x) => x.classList.toggle('active', x === b));
    renderHistory();
  });
});

/* ---------- Visit Detail Modal (View + Edit + Checkout + Pass Slip + Delete) ---------- */
const detailDlg = $('#detailModal');
$('#btnCloseDetail').addEventListener('click', () => detailDlg.close());

function openDetailModal(id, editMode = false) {
  if (isStudentMode()) return;
  const rec = getRecords().find((x) => x.id === id);
  if (!rec) return;
  const seq = getVisitSeq(rec.id);
  const s = byCode.get(rec.code);
  const recMaskedName = s?._masked || censorName(rec.name);
  const open = getOpen()[id];
  const isActive = Boolean(open || !rec.timeOut);
  const body = $('#detailBody');

  if (editMode) {
    const isPending = !rec.type || rec.type === 'รอลงอาการ';
    $('#detailTitle').textContent = isPending ? `ลงอาการ / จ่ายยา: ${recMaskedName}` : 'แก้ไขรายละเอียดการดูแล';
    const curTypes = new Set(String(rec.type || '').split(',').map((x) => x.trim()).filter((x) => x && x !== 'รอลงอาการ'));
    const curRefs = new Set(String(rec.referral || '').split(',').map((x) => x.trim()).filter(Boolean));
    const curSyms = new Set(String(rec.symptom || '').split(',').map((x) => x.trim()).filter(Boolean));
    const curMeds = new Set(String(rec.medicine || '').split(',').map((x) => x.trim()).filter(Boolean));
    const curSups = new Set(String(rec.supplies || '').split(',').map((x) => x.trim()).filter(Boolean));
    const [bpS = '', bpD = ''] = String(rec.bp || '').split('/');

    const openMap = getOpen();
    const busyBeds = new Map();
    for (const r of Object.values(openMap)) {
      if (r.bed && r.id !== id) busyBeds.set(String(r.bed), r.name);
    }
    const bedHtml = getBedList().map((b) => {
      const busy = busyBeds.has(b.label);
      const checked = rec.bed === b.label;
      return `
        <label class="bed-opt bed-${b.gender} ${busy ? 'occupied' : ''}" style="--bed-row:${b.num}">
          <input type="radio" name="erBed" value="${b.label}" ${checked ? 'checked' : ''}>
          <span><em class="bed-lbl-desk">${b.label}</em><em class="bed-lbl-mob">${b.num}</em><small>${busy ? 'ไม่ว่าง' : 'ว่าง'}</small></span>
        </label>`;
    });

    body.innerHTML = `
      <form id="editRecForm">
        <div class="detail-hero" style="margin-bottom:10px">
          <img src="${avatarUrlOf(s)}" alt="" width="54" height="54" decoding="async">
          <div>
            <div class="st-name" style="font-size:16.5px">${seq ? `<span class="tag seq" style="margin-right:6px">ลำดับที่ ${seq}</span>` : ''}${esc(recMaskedName)}</div>
            <div class="st-meta">รหัส ${esc(rec.code)} · ${esc(rec.room)} · เข้า ${esc(rec.timeIn || '-')} น.</div>
          </div>
        </div>
        ${(s?.allergy || s?.chronic) ? `<div class="allergy-banner"><svg class="ic"><use href="#i-alert"/></svg><div>${esc([s?.allergy ? `แพ้: ${s.allergy}` : '', s?.chronic ? `โรคประจำตัว: ${s.chronic}` : ''].filter(Boolean).join(' · '))}</div></div>` : ''}

        <fieldset style="margin-top:6px">
          <legend>ประเภทการดูแล / บริการ</legend>
          <div class="types">
            <label class="type"><input type="checkbox" name="erType" value="นอนพัก" ${curTypes.has('นอนพัก') ? 'checked' : ''}><span><svg><use href="#i-bed"/></svg>นอนพัก</span></label>
            <label class="type"><input type="checkbox" name="erType" value="รับยา" ${curTypes.has('รับยา') ? 'checked' : ''}><span><svg><use href="#i-pill"/></svg>รับยา</span></label>
            <label class="type"><input type="checkbox" name="erType" value="เบิกเวชภัณฑ์" ${curTypes.has('เบิกเวชภัณฑ์') ? 'checked' : ''}><span><svg><use href="#i-kit"/></svg>เวชภัณฑ์</span></label>
            <label class="type"><input type="checkbox" name="erType" value="ล้างแผล" ${(curTypes.has('ล้างแผล') || curTypes.has('ทำแผล')) ? 'checked' : ''}><span><svg><use href="#i-drop"/></svg>ล้างแผล</span></label>
            <label class="type"><input type="checkbox" name="erType" value="แผลสด" ${curTypes.has('แผลสด') ? 'checked' : ''}><span><svg><use href="#i-bandage"/></svg>แผลสด</span></label>
            <label class="type"><input type="checkbox" name="erType" value="วัดไข้/ความดัน" ${curTypes.has('วัดไข้/ความดัน') ? 'checked' : ''}><span><svg><use href="#i-thermo"/></svg>วัดไข้ · BP</span></label>
          </div>
        </fieldset>

        <fieldset id="erBedBox" class="reveal ${curTypes.has('นอนพัก') || rec.bed ? 'show' : ''}">
          <legend>เลือกเตียงนอนพัก</legend>
          <div class="bed-picker">${BED_COL_HEADERS + bedHtml.join('')}</div>
        </fieldset>

        <fieldset id="erMedBox" class="reveal ${curTypes.has('รับยา') || rec.medicine ? 'show' : ''}">
          <legend>ยาที่จ่ายให้</legend>
          <div class="chips" id="erMedChips">${cfg.meds.map((x) => `<button type="button" class="${curMeds.has(x) ? 'on' : ''}">${esc(x)}</button>`).join('')}</div>
          <input id="erMed" class="input" value="${esc(rec.medicine || '')}" placeholder="ชื่อยา และจำนวน เช่น 1 เม็ด">
        </fieldset>

        <fieldset id="erSupplyBox" class="reveal ${curTypes.has('เบิกเวชภัณฑ์') || WOUND_TYPES.some((w) => curTypes.has(w)) || rec.supplies ? 'show' : ''}">
          <legend>เวชภัณฑ์ที่ได้รับ (แมสก์ / พลาสเตอร์ / อื่นๆ)</legend>
          <div class="chips" id="erSupplyChips">${cfg.supplies.map((x) => `<button type="button" class="${curSups.has(x) ? 'on' : ''}">${esc(x)}</button>`).join('')}</div>
          <input id="erSupplies" class="input" value="${esc(rec.supplies || '')}" placeholder="ชื่อเวชภัณฑ์ และจำนวน เช่น แมสก์ 1 ชิ้น">
        </fieldset>

        <fieldset id="erVitalBox" class="reveal ${curTypes.has('วัดไข้/ความดัน') || rec.temp || rec.bp ? 'show' : ''}">
          <legend>สัญญาณชีพ</legend>
          <div class="vitals">
            <label class="field"><span class="field-label">อุณหภูมิ</span>
              <span class="unit-input"><input id="erTemp" class="input" type="number" step="0.1" min="30" max="45" inputmode="decimal" value="${esc(rec.temp || '')}" placeholder="36.5"><i>°C</i></span></label>
            <label class="field"><span class="field-label">ความดัน</span>
              <span class="bp"><input id="erBpSys" class="input" type="number" inputmode="numeric" value="${esc(bpS === '-' ? '' : bpS)}" placeholder="120"><b>/</b><input id="erBpDia" class="input" type="number" inputmode="numeric" value="${esc(bpD === '-' ? '' : bpD)}" placeholder="80"><i>mmHg</i></span></label>
          </div>
        </fieldset>

        <fieldset>
          <legend>อาการ / สาเหตุ</legend>
          <div class="chips" id="erSymChips">${cfg.symptoms.map((x) => `<button type="button" class="${curSyms.has(x) ? 'on' : ''}">${esc(x)}</button>`).join('')}</div>
          <input id="erSymptom" class="input" value="${esc(rec.symptom || '')}" placeholder="กดเลือกหรือพิมพ์อาการเพิ่มเติม">
        </fieldset>

        <fieldset>
          <legend>การส่งต่อ / แจ้ง</legend>
          <div class="refs">
            <label class="ref"><input type="checkbox" name="erRef" value="แจ้งผู้ปกครอง" ${curRefs.has('แจ้งผู้ปกครอง') ? 'checked' : ''}><span><svg class="ic"><use href="#i-phone"/></svg>แจ้งผู้ปกครอง</span></label>
            <label class="ref"><input type="checkbox" name="erRef" value="ผู้ปกครองรับกลับบ้าน" ${curRefs.has('ผู้ปกครองรับกลับบ้าน') ? 'checked' : ''}><span><svg class="ic"><use href="#i-home"/></svg>รับกลับบ้าน</span></label>
            <label class="ref"><input type="checkbox" name="erRef" value="ส่งต่อโรงพยาบาล" ${curRefs.has('ส่งต่อโรงพยาบาล') ? 'checked' : ''}><span><svg class="ic"><use href="#i-hospital"/></svg>ส่งโรงพยาบาล</span></label>
            <label class="ref"><input type="checkbox" name="erRef" value="แจ้งครูที่ปรึกษา" ${curRefs.has('แจ้งครูที่ปรึกษา') ? 'checked' : ''}><span><svg class="ic"><use href="#i-user"/></svg>แจ้งครูที่ปรึกษา</span></label>
          </div>
        </fieldset>

        <fieldset>
          <legend>หมายเหตุ</legend>
          <input id="erNote" class="input" value="${esc(rec.note || '')}" placeholder="รายละเอียดเพิ่มเติม (ถ้ามี)">
        </fieldset>

        ${!isActive ? `
          <fieldset>
            <legend>สถานะตอนออก</legend>
            <input id="erExit" class="input" value="${esc(rec.exitStatus || '')}">
          </fieldset>` : ''}

        <div class="dlg-foot">
          <button type="button" class="btn" id="btnCancelEditRec">ยกเลิก</button>
          <button type="submit" class="btn primary" id="btnSaveEditRec"><svg class="ic"><use href="#i-save"/></svg>บันทึกอาการและการดูแล</button>
        </div>
      </form>`;

    const syncErSections = (ev) => {
      const ts = $$('input[name="erType"]:checked', body).map((i) => i.value);
      const erWound = hasWoundType(ts);
      if (ev?.target?.name === 'erType' && WOUND_TYPES.includes(ev.target.value)) {
        if (ev.target.checked) {
          applyAutoWoundSupplies($('#erSupplies'), $('#erSupplyChips'), true);
        } else if (!erWound) {
          const symParts = ($('#erSymptom')?.value || '').split(',').map((x) => x.trim());
          if (!symParts.some((x) => x === 'ล้างแผล' || x === 'แผลสด')) {
            applyAutoWoundSupplies($('#erSupplies'), $('#erSupplyChips'), false);
          }
        }
      }
      $('#erBedBox').classList.toggle('show', ts.includes('นอนพัก'));
      $('#erMedBox').classList.toggle('show', ts.includes('รับยา') || Boolean($('#erMed').value.trim()));
      $('#erSupplyBox').classList.toggle('show', ts.includes('เบิกเวชภัณฑ์') || erWound || Boolean($('#erSupplies').value.trim()));
      $('#erVitalBox').classList.toggle('show', ts.includes('วัดไข้/ความดัน') || Boolean($('#erTemp').value.trim() || $('#erBpSys').value.trim()));
      if (ts.includes('นอนพัก') && !$('input[name="erBed"]:checked', body)) {
        const firstFree = $('label.bed-opt:not(.occupied) input[name="erBed"]', body);
        if (firstFree) firstFree.checked = true;
      }
      if (isActive && $('#btnSaveEditRec')) {
        const willAutoExit = ts.length > 0 && !ts.includes('นอนพัก');
        $('#btnSaveEditRec').innerHTML = willAutoExit
          ? '<svg class="ic"><use href="#i-check"/></svg>บันทึกและออกห้องอัตโนมัติ'
          : '<svg class="ic"><use href="#i-save"/></svg>บันทึกอาการและการดูแล';
      }
      if (ev?.target?.checked) {
        const val = ev.target.value;
        const tBox = val === 'นอนพัก' ? $('#erBedBox')
          : val === 'รับยา' ? $('#erMedBox')
          : (val === 'เบิกเวชภัณฑ์' || WOUND_TYPES.includes(val)) ? $('#erSupplyBox')
          : val === 'วัดไข้/ความดัน' ? $('#erVitalBox')
          : null;
        if (tBox) requestAnimationFrame(() => tBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
      }
    };
    $$('input[name="erType"]', body).forEach((i) => i.addEventListener('change', syncErSections));
    syncErSections();

    const wireChips = (chipBoxId, inputId) => {
      const cBox = $(chipBoxId);
      const inp = $(inputId);
      cBox.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        const lbl = b.textContent.trim();
        const parts = inp.value.split(',').map((x) => x.trim()).filter(Boolean);
        const idx = parts.indexOf(lbl);
        const turningOn = idx < 0;
        if (!turningOn) { parts.splice(idx, 1); b.classList.remove('on'); }
        else { parts.push(lbl); b.classList.add('on'); }
        inp.value = parts.join(', ');
        if (chipBoxId === '#erSymChips' && (lbl === 'ล้างแผล' || lbl === 'แผลสด') && turningOn) {
          const cb = $(`input[name="erType"][value="${lbl}"]`, body);
          if (cb && !cb.checked) cb.checked = true;
          applyAutoWoundSupplies($('#erSupplies'), $('#erSupplyChips'), true);
          syncErSections();
        }
      });
    };
    wireChips('#erSymChips', '#erSymptom');
    wireChips('#erMedChips', '#erMed');
    wireChips('#erSupplyChips', '#erSupplies');

    $('#btnCancelEditRec').addEventListener('click', () => openDetailModal(id, false));
    $('#editRecForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const recs = getRecords();
      const target = recs.find((x) => x.id === id);
      if (!target) return;
      const selTypes = $$('input[name="erType"]:checked', body).map((i) => i.value);
      const medVal = $('#erMed').value.trim();
      if (medVal && !selTypes.includes('รับยา')) selTypes.push('รับยา');
      const showErSupply = selTypes.includes('เบิกเวชภัณฑ์') || hasWoundType(selTypes) || $('#erSupplyBox').classList.contains('show');
      const supVal = showErSupply ? $('#erSupplies').value.trim() : '';
      if (supVal && !selTypes.includes('เบิกเวชภัณฑ์') && !hasWoundType(selTypes)) selTypes.push('เบิกเวชภัณฑ์');
      const tempVal = $('#erTemp').value.trim();
      const sysVal = $('#erBpSys').value.trim();
      const diaVal = $('#erBpDia').value.trim();
      if ((tempVal || sysVal || diaVal) && !selTypes.includes('วัดไข้/ความดัน')) selTypes.push('วัดไข้/ความดัน');

      const isRestingNow = selTypes.includes('นอนพัก');
      target.type = selTypes.length ? selTypes.join(', ') : (target.type || 'รอลงอาการ');
      target.bed = isRestingNow ? ($('input[name="erBed"]:checked', body)?.value || '') : '';
      target.symptom = $('#erSymptom').value.trim();
      target.medicine = medVal;
      target.supplies = supVal;
      target.temp = tempVal;
      target.bp = (sysVal || diaVal) ? `${sysVal || '-'}/${diaVal || '-'}` : '';
      target.referral = $$('input[name="erRef"]:checked', body).map((i) => i.value).join(', ');
      if ($('#erExit')) target.exitStatus = $('#erExit').value.trim();
      target.note = $('#erNote').value.trim();
      if (cfg.staff && (!target.staff || target.staff.includes('สแกนด้วยตนเอง'))) {
        target.staff = cfg.staff;
      }

      const o = getOpen();
      const autoCheckoutNow = isActive && selTypes.length > 0 && !isRestingNow;
      if (autoCheckoutNow) {
        const now = new Date();
        target.timeOut = timeStr(now);
        target.duration = o[id]?.startMs ? mins(o[id].startMs, now.getTime()) : 0;
        target.bed = '';
        target.exitStatus = target.exitStatus || deriveAutoExitStatus(target.referral);
        if (o[id]) {
          delete o[id];
          setOpen(o);
        }
      } else if (o[id]) {
        o[id].type = target.type;
        o[id].bed = target.bed;
        o[id].symptom = target.symptom;
        o[id].medicine = target.medicine;
        o[id].supplies = target.supplies;
        setOpen(o);
      }

      saveRecords(recs);
      enqueue({ action: 'update', ...target });
      renderRest();
      renderHistory();
      if (autoCheckoutNow) {
        toast('บันทึกการดูแลและออกจากห้องพยาบาลอัตโนมัติแล้ว', 'ok');
        if (locked && locked.code === target.code) clearStudent(3500);
        detailDlg.close();
      } else {
        toast('บันทึกอาการและข้อมูลการดูแลเรียบร้อย', 'ok');
        if (locked && locked.code === target.code) selectStudent(locked, lockedInfo);
        openDetailModal(id, false);
      }
    });
    if (!detailDlg.open) detailDlg.showModal();
    return;
  }

  $('#detailTitle').textContent = 'รายละเอียดการเข้าใช้ห้องพยาบาล';
  const liveDur = isActive && open?.startMs ? fmtDur(mins(open.startMs)) : fmtDur(rec.duration || 0);
  const vitalsStr = [rec.temp ? `${rec.temp} °C` : '', rec.bp ? `BP ${rec.bp} mmHg` : ''].filter(Boolean).join(' · ') || '-';
  const allergyText = [s?.allergy ? `แพ้: ${s.allergy}` : '', s?.chronic ? `โรคประจำตัว: ${s.chronic}` : ''].filter(Boolean).join(' · ');
  const defExit = defaultExitStatusFor(rec);

  body.innerHTML = `
    <div class="detail-hero">
      <img src="${avatarUrlOf(s)}" alt="" width="64" height="64" decoding="async">
      <div>
        <div class="st-name">${seq ? `<span class="tag seq" style="margin-right:6px">ลำดับที่ ${seq}</span>` : ''}${esc(recMaskedName)}</div>
        <div class="st-meta">รหัส ${esc(rec.code)} · ${esc(rec.room)} · วันที่ ${esc(thaiFullFromISO(rec.date))}</div>
        ${(rec.advisor || s?.advisor) ? `<div class="st-advisor">${isStaffRoom(rec.room || s?.room) ? 'ตำแหน่ง' : 'ครูที่ปรึกษา'}: ${esc(censorAdvisor(rec.advisor || s?.advisor, rec.room || s?.room))}</div>` : ''}
      </div>
    </div>

    ${allergyText ? `<div class="allergy-banner" style="margin-top:12px"><svg class="ic"><use href="#i-alert"/></svg><div>${esc(allergyText)}</div></div>` : ''}

    <div class="timeline">
      <div class="tl-box"><span>เวลาเข้า</span><b>${esc(rec.timeIn || '-')} น.</b></div>
      <div class="tl-box"><span>เวลาออก</span><b>${isActive ? 'ยังไม่ออก' : `${esc(rec.timeOut || '-')} น.`}</b></div>
      <div class="tl-box"><span>ระยะเวลา</span><b>${esc(liveDur)}</b></div>
    </div>

    <div class="detail-grid">
      ${seq ? `<div class="d-row"><span>ลำดับเข้าห้องของวัน</span><b>ลำดับที่ ${seq}</b></div>` : ''}
      <div class="d-row"><span>ประเภทบริการ</span><b>${esc(rec.type || '-')}</b></div>
      ${rec.bed ? `<div class="d-row"><span>เตียงนอนพัก</span><b>${esc(rec.bed)}</b></div>` : ''}
      <div class="d-row"><span>อาการ / สาเหตุ</span><b>${esc(rec.symptom || '-')}</b></div>
      <div class="d-row"><span>ยาที่ได้รับ</span><b>${esc(rec.medicine || '-')}</b></div>
      <div class="d-row"><span>เวชภัณฑ์ที่ได้รับ</span><b>${esc(rec.supplies || '-')}</b></div>
      <div class="d-row"><span>สัญญาณชีพ</span><b>${esc(vitalsStr)}</b></div>
      <div class="d-row"><span>การส่งต่อ / แจ้ง</span><b>${esc(rec.referral || '-')}</b></div>
      <div class="d-row"><span>สถานะตอนออก</span><b>${esc(rec.exitStatus || (isActive ? 'อยู่ในห้องพยาบาล' : '-'))}</b></div>
      <div class="d-row"><span>หมายเหตุ</span><b>${esc(rec.note || '-')}</b></div>
      <div class="d-row"><span>วิธีระบุตัวตน</span><b>${esc(rec.method || '-')}${rec.confidence ? ` (${rec.confidence}%)` : ''}</b></div>
      <div class="d-row"><span>ผู้บันทึก</span><b>${esc(rec.staff || '-')}</b></div>
      ${s?.phone ? `<div class="d-row"><span>เบอร์ฉุกเฉิน</span><b><a href="tel:${esc(s.phone)}">${esc(s.phone)}</a></b></div>` : ''}
    </div>

    ${isActive ? `
      <div class="notice" style="margin-top:12px">
        <div class="exit-opts">
          <select id="dlgExitStatus" class="input sm-input">
            <option value="รับบริการแล้ว กลับเข้าห้องเรียน" ${defExit === 'รับบริการแล้ว กลับเข้าห้องเรียน' ? 'selected' : ''}>รับบริการแล้ว กลับเข้าห้องเรียน</option>
            <option value="อาการดีขึ้น กลับเข้าห้องเรียน" ${defExit === 'อาการดีขึ้น กลับเข้าห้องเรียน' ? 'selected' : ''}>อาการดีขึ้น กลับเข้าห้องเรียน</option>
            <option value="ผู้ปกครองมารับกลับบ้าน">ผู้ปกครองมารับกลับบ้าน</option>
            <option value="ส่งต่อโรงพยาบาล">ส่งต่อโรงพยาบาล</option>
            <option value="ออกตามเวลาที่กำหนด">ออกตามเวลาที่กำหนด</option>
          </select>
          <input id="dlgExitNote" class="input sm-input" placeholder="หมายเหตุตอนออก (ถ้ามี)">
        </div>
        <button type="button" class="btn success block" id="btnDlgCheckout"><svg class="ic"><use href="#i-logout"/></svg>บันทึกออกจากห้องพยาบาล</button>
      </div>` : ''}

    <div class="dlg-foot">
      <button type="button" class="btn sm ghost danger" id="btnDlgDelete"><svg class="ic"><use href="#i-trash"/></svg>ลบ</button>
      <div class="row-btns" style="margin:0">
        <button type="button" class="btn sm" id="btnDlgPass"><svg class="ic"><use href="#i-printer"/></svg>ใบผ่านเข้าเรียน</button>
        <button type="button" class="btn sm primary" id="btnDlgEdit"><svg class="ic"><use href="#i-edit"/></svg>แก้ไข</button>
      </div>
    </div>`;

  if (isActive) {
    $('#btnDlgCheckout').addEventListener('click', () => {
      checkout(id, $('#dlgExitStatus').value, $('#dlgExitNote').value.trim());
      openDetailModal(id, false);
    });
  }
  $('#btnDlgEdit').addEventListener('click', () => openDetailModal(id, true));
  $('#btnDlgPass').addEventListener('click', () => { detailDlg.close(); openPassModal(rec); });
  $('#btnDlgDelete').addEventListener('click', () => {
    if (!confirm(`ยืนยันการลบรายการของ ${recMaskedName} (${rec.timeIn} น.)?`)) return;
    const recs = getRecords().filter((x) => x.id !== id);
    saveRecords(recs);
    const o = getOpen();
    if (o[id]) { delete o[id]; setOpen(o); }
    enqueue({ action: 'delete', id });
    detailDlg.close();
    renderRest();
    renderHistory();
    toast('ลบรายการเรียบร้อย', 'ok');
  });

  if (!detailDlg.open) detailDlg.showModal();
}

/* ---------- Nurse Pass Slip Modal ---------- */
const passDlg = $('#passModal');
$('#btnClosePass').addEventListener('click', () => passDlg.close());

function openPassModal(rec) {
  const seq = getVisitSeq(rec.id);
  const maskedPassName = censorName(rec.name);
  const slipText = [
    'ใบรับรองการเข้าใช้ห้องพยาบาล โรงเรียนนิคมวิทยา',
    `วันที่: ${thaiFullFromISO(rec.date)}${seq ? ` (ลำดับที่ ${seq} ของวัน)` : ''}`,
    `นักเรียน: ${maskedPassName} (รหัส ${rec.code}) ชั้น ${rec.room}`,
    `เวลาเข้า: ${rec.timeIn} น. | เวลาออก: ${rec.timeOut || timeStr()} น. (รวม ${fmtDur(rec.duration || 0)})`,
    `รายการ: ${rec.type}${rec.symptom ? ` · อาการ: ${rec.symptom}` : ''}`,
    rec.medicine ? `ยาที่ได้รับ: ${rec.medicine}` : '',
    rec.supplies ? `เวชภัณฑ์ที่ได้รับ: ${rec.supplies}` : '',
    `สถานะ: ${rec.exitStatus || 'รับบริการแล้ว กลับเข้าห้องเรียน'}`,
    `ผู้บันทึก: ${rec.staff || 'เจ้าหน้าที่ห้องพยาบาล'}`,
  ].filter(Boolean).join('\n');

  $('#passBody').innerHTML = `
    <div class="pass-slip">
      <div class="pass-head">
        <h3>ใบรับรองการเข้าใช้ห้องพยาบาล</h3>
        <p>โรงเรียนนิคมวิทยา · สำนักงานเขตพื้นที่การศึกษามัธยมศึกษาชลบุรี ระยอง</p>
      </div>
      <div class="pass-grid">
        <div class="pass-row"><span>วันที่${seq ? ' / ลำดับ' : ''}</span><b>${esc(thaiFullFromISO(rec.date))}${seq ? ` · ลำดับที่ ${seq}` : ''}</b></div>
        <div class="pass-row"><span>ชื่อ-สกุล</span><b>${esc(maskedPassName)}</b></div>
        <div class="pass-row"><span>เลขประจำตัว / ชั้น</span><b>${esc(rec.code)} · ${esc(rec.room)}</b></div>
        <div class="pass-row"><span>เวลาเข้า – ออก</span><b>${esc(rec.timeIn)} น. – ${esc(rec.timeOut || timeStr())} น. (${fmtDur(rec.duration || 0)})</b></div>
        <div class="pass-row"><span>รายการ / อาการ</span><b>${esc(rec.type)}${rec.symptom ? ` (${esc(rec.symptom)})` : ''}</b></div>
        ${rec.medicine ? `<div class="pass-row"><span>ยาที่ได้รับ</span><b>${esc(rec.medicine)}</b></div>` : ''}
        ${rec.supplies ? `<div class="pass-row"><span>เวชภัณฑ์ที่ได้รับ</span><b>${esc(rec.supplies)}</b></div>` : ''}
        <div class="pass-row"><span>สถานะ</span><b>${esc(rec.exitStatus || 'รับบริการแล้ว กลับเข้าห้องเรียน')}</b></div>
      </div>
      <div class="pass-sign">
        <div><div class="pass-line">ลงชื่อ ${esc(rec.staff || 'เจ้าหน้าที่ห้องพยาบาล')}</div><div>ผู้บันทึก / ห้องพยาบาล</div></div>
        <div><div class="pass-line">ลงชื่อ ครูผู้สอน / ครูที่ปรึกษา</div><div>รับทราบ</div></div>
      </div>
    </div>
    <div class="dlg-foot no-print">
      <button type="button" class="btn sm" id="btnCopyPassText"><svg class="ic"><use href="#i-copy"/></svg>คัดลอกข้อความส่งไลน์</button>
      <button type="button" class="btn sm primary" id="btnPrintPass"><svg class="ic"><use href="#i-printer"/></svg>พิมพ์ใบผ่าน</button>
    </div>`;

  $('#btnCopyPassText').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(slipText); toast('คัดลอกข้อความใบผ่านแล้ว', 'ok'); }
    catch { toast('คัดลอกไม่สำเร็จ', 'bad'); }
  });
  $('#btnPrintPass').addEventListener('click', () => window.print());
  passDlg.showModal();
}

/* ---------- CSV export ---------- */
$('#btnExportCsv').addEventListener('click', () => {
  const all = getRecords();
  const seqMap = buildDailySeqMap(all);
  const list = getFilteredRecords().slice().reverse();
  if (!list.length) { toast('ไม่มีข้อมูลในช่วงที่เลือกสำหรับส่งออก', 'bad'); return; }
  const cols = [
    'วันที่', 'ลำดับของวัน', 'เวลาเข้า', 'เวลาออก', 'ระยะเวลา (นาที)', 'เลขประจำตัว', 'ชื่อ-สกุล', 'ชั้น',
    'เตียง', 'ประเภท', 'อาการ', 'ยาที่ได้รับ', 'เวชภัณฑ์ที่ได้รับ', 'อุณหภูมิ (°C)', 'ความดัน (mmHg)',
    'การส่งต่อ/แจ้ง', 'สถานะตอนออก', 'หมายเหตุ', 'ครูที่ปรึกษา', 'ผู้บันทึก',
  ];
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [cols.map(cell).join(',')];
  for (const r of list) {
    rows.push([
      r.date, seqMap.get(r.id) || '', r.timeIn, r.timeOut, r.duration, r.code, r.name, r.room,
      r.bed, r.type, r.symptom, r.medicine, r.supplies || '', r.temp, r.bp,
      r.referral, r.exitStatus, r.note, r.advisor, r.staff,
    ].map(cell).join(','));
  }
  const blob = new Blob([`\uFEFF${rows.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `ห้องพยาบาล-นิคมวิทยา-${histDate || dateStr()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('ดาวน์โหลดไฟล์ CSV เรียบร้อย', 'ok');
});

/* ---------- Google Sheets Real-Time Two-Way Sync (Locked Exclusive Endpoint) ---------- */
let localMutationSeq = 0;
let remoteScriptVersion = 3;

function stableStringify(v) {
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
  return JSON.stringify(v);
}

function enqueue(item) {
  localMutationSeq++;
  const q = LS.get('nr_queue', []);
  const qid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  q.push({ ...item, _qid: qid });
  LS.set('nr_queue', q);
  renderHistory();
  try { rtBroadcast(['queue']); } catch (_) {}
  flushQueue();
}

/* ---------- Real-time cross-tab & cross-device push (BroadcastChannel + storage events) ---------- */
const RT_CHANNEL = ('BroadcastChannel' in window) ? new BroadcastChannel('nurse_room_rt') : null;
let rtLastApply = 0;
function rtBroadcast(keys) {
  try { if (RT_CHANNEL) RT_CHANNEL.postMessage({ keys, ts: Date.now() }); } catch (_) {}
}
function rtApplyRemote(keys) {
  const now = Date.now();
  if (now - rtLastApply < 250) return;
  rtLastApply = now;
  try {
    if (keys.includes('records')) renderHistory();
    if (keys.includes('open')) renderRest();
    if (keys.includes('queue')) updateQueueInfo();
    if (keys.includes('cfg')) { renderDynamicChips(); updateStaffChip(); }
    if (cfg.url) pullFromSheets(true);
  } catch (e) { console.warn('rtApplyRemote', e); }
}
if (RT_CHANNEL) {
  RT_CHANNEL.onmessage = (ev) => {
    const keys = Array.isArray(ev.data?.keys) ? ev.data.keys : ['records', 'open'];
    rtApplyRemote(keys);
  };
}
window.addEventListener('storage', (e) => {
  if (!e.key || !e.key.startsWith('nr_') || e.key === 'nr_session') return;
  const map = { nr_records_v2: ['records'], nr_open: ['open'], nr_queue: ['queue'], nr_cfg: ['cfg'], nr_accounts: ['cfg'], nr_custom_students: ['cfg'] };
  rtApplyRemote(map[e.key] || ['records', 'open']);
});

function syncSettingsToSheets() {
  if (!cfg.url) return;
  cfg.settingsUpdatedAt = Date.now();
  saveCfg();
  enqueue({
    action: 'saveSettings',
    id: 'clinic_v1',
    beds: cfg.beds,
    symptoms: cfg.symptoms,
    meds: cfg.meds,
    supplies: cfg.supplies,
    studentUser: cfg.studentUser,
    studentPass: cfg.studentPass,
    accounts: getAccounts(),
    updatedAt: cfg.settingsUpdatedAt,
  });
}

let flushing = false;
let pulling = false;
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
  else setBadge('ซิงก์ชีตแล้ว', 'ok', 'i-cloud');
}

function prepareOutgoingBatch(q) {
  const seqMap = buildDailySeqMap(getRecords(), getOpen());
  return q.map((raw) => {
    const item = { ...raw };
    delete item._qid;
    const act = item.action || 'add';
    if (act === 'add' || act === 'update') {
      const { medicine, supplies } = unpackMedSupplies(item.medicine, item.supplies);
      item.timeIn = normalizeTime(item.timeIn);
      item.timeOut = normalizeTime(item.timeOut);
      item.supplies = supplies;
      item.seq = item.seq || seqMap.get(item.id) || '';
      // On Apps Script v3 (21 columns, no dedicated supplies column yet), encode supplies cleanly into medicine so zero data is ever lost
      item.medicine = remoteScriptVersion >= 4 ? medicine : packMedSupplies(medicine, supplies);
    }
    return item;
  });
}

async function flushQueue() {
  updateQueueInfo();
  if (flushing || !cfg.url || !navigator.onLine) return;
  const q = LS.get('nr_queue', []);
  if (!q.length) return;
  flushing = true;
  setBadge(`กำลังส่ง ${q.length}…`, 'warn', 'i-refresh');
  const snapshot = q.slice();
  try {
    const outBatch = prepareOutgoingBatch(snapshot);
    const res = await fetch(LOCKED_SYNC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ batch: outBatch }),
    });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || 'sync_error');
    if (j.version) remoteScriptVersion = Number(j.version);

    // Remove ONLY the exact queue items that were in this snapshot (never drop newer edits queued while POST was in-flight!)
    const sentQids = new Set(snapshot.map((x) => x._qid).filter(Boolean));
    const legacySent = new Set(snapshot.filter((x) => !x._qid).map((x) => `${x.id || x.code}:${x.action}`));
    const remaining = LS.get('nr_queue', []).filter((x) => {
      if (x._qid) return !sentQids.has(x._qid);
      return !legacySent.has(`${x.id || x.code}:${x.action}`);
    });
    LS.set('nr_queue', remaining);
  } catch (e) {
    console.warn('sync failed', e);
    setBadge('ส่งไม่สำเร็จ', 'bad', 'i-alert');
    flushing = false;
    renderHistory();
    return;
  }
  flushing = false;
  updateQueueInfo();
  renderHistory();
  if (LS.get('nr_queue', []).length) {
    setTimeout(() => flushQueue(), 120);
  } else {
    setTimeout(() => pullFromSheets(true), 300);
  }
}

function mergeVecArrays(localArr, remoteArr, maxLen = 6) {
  const a = Array.isArray(localArr) ? localArr : [];
  const b = Array.isArray(remoteArr) ? remoteArr : [];
  if (!b.length) return a;
  if (!a.length) return b.slice(0, maxLen);
  const seen = new Set(b.map((v) => (typeof v === 'string' ? v.slice(0, 32) : JSON.stringify(v).slice(0, 32))));
  const out = b.slice();
  for (const v of a) {
    const sig = typeof v === 'string' ? v.slice(0, 32) : JSON.stringify(v).slice(0, 32);
    if (!seen.has(sig)) { seen.add(sig); out.push(v); }
  }
  return out.slice(0, maxLen);
}

let initialSyncing = false;
let hasCompletedFirstSync = false;

async function pullFromSheets(silent = false) {
  if (pulling || flushing || !cfg.url || !navigator.onLine) return;
  const startSeq = localMutationSeq;
  pulling = true;
  window.__rtPulling = true;
  if (!hasCompletedFirstSync && !getRecords().length) {
    initialSyncing = true;
    renderRest();
    renderHistory();
  }
  try {
    const days = 14;
    const sep = LOCKED_SYNC_URL.includes('?') ? '&' : '?';
    let payload = await fetch(`${LOCKED_SYNC_URL}${sep}action=sync&days=${days}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (!payload?.ok || !Array.isArray(payload.rows)) {
      const [openRes, histRes, stRes] = await Promise.all([
        fetch(`${LOCKED_SYNC_URL}${sep}action=open`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
        fetch(`${LOCKED_SYNC_URL}${sep}action=history&days=${days}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
        fetch(`${LOCKED_SYNC_URL}${sep}action=students`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
      ]);
      payload = {
        ok: Boolean(openRes?.ok || histRes?.ok || stRes?.ok),
        version: openRes?.version || histRes?.version || 3,
        open: openRes?.ok ? openRes.open : null,
        rows: histRes?.ok ? histRes.rows : null,
        students: stRes?.ok ? stRes.students : null,
        settings: null,
      };
    }

    if (!payload?.ok) throw new Error('pull_failed');
    if (payload.version) remoteScriptVersion = Number(payload.version);

    // Abort applying stale pull if a local save/edit occurred while fetch was in-flight!
    if (flushing || localMutationSeq !== startSeq) return;

    const pendingQueue = LS.get('nr_queue', []);
    const pendingRecIds = new Set(pendingQueue.filter((x) => x.id && x.action !== 'saveSettings').map((x) => x.id));
    const pendingStudentCodes = new Set(pendingQueue.filter((x) => x.code && (x.action === 'upsertStudent' || x.action === 'deleteStudent')).map((x) => String(x.code)));
    const pendingSettings = pendingQueue.some((x) => x.action === 'saveSettings');

    let dataChanged = false;
    // 1) Sync full history (normalized timeIn/timeOut + lossless supplies unpack)
    if (Array.isArray(payload.rows)) {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - (days - 1));
      const cutoff = dateStr(cutoffDate);
      const localRecs = getRecords();
      const map = new Map();
      for (const r of localRecs) {
        if (!r?.id) continue;
        if (r.date < cutoff || pendingRecIds.has(r.id)) map.set(r.id, normalizeRecord(r));
      }
      for (const rawRow of payload.rows) {
        if (!rawRow?.id || pendingRecIds.has(rawRow.id)) continue;
        map.set(rawRow.id, normalizeRecord(rawRow));
      }
      const nextRecs = [...map.values()].sort((a, b) => recChronoKey(b).localeCompare(recChronoKey(a)));
      if (stableStringify(nextRecs) !== stableStringify(localRecs)) {
        saveRecords(nextRecs);
        dataChanged = true;
      }
    }

    // 2) Sync active "อยู่ในห้องพยาบาล" list
    if (Array.isArray(payload.open)) {
      const prevOpen = getOpen();
      const nextOpen = {};
      for (const [id, item] of Object.entries(prevOpen)) {
        if (pendingRecIds.has(id)) nextOpen[id] = item;
      }
      for (const rawR of payload.open) {
        if (!rawR?.id || pendingRecIds.has(rawR.id)) continue;
        const r = normalizeRecord(rawR);
        const [h, m] = String(r.timeIn || '08:00').split(':').map(Number);
        const start = new Date(`${r.date}T${String(h || 0).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}:00+07:00`).getTime();
        nextOpen[r.id] = {
          id: r.id,
          code: r.code,
          name: r.name,
          room: r.room,
          bed: r.bed || '',
          type: r.type || '',
          medicine: r.medicine || '',
          supplies: r.supplies || '',
          timeIn: r.timeIn,
          date: r.date,
          startMs: prevOpen[r.id]?.startMs || (Number.isFinite(start) ? start : Date.now()),
          symptom: r.symptom || '',
        };
      }
      if (stableStringify(nextOpen) !== stableStringify(prevOpen)) {
        setOpen(nextOpen);
        dataChanged = true;
      }
    }

    // 3) Sync custom students + newly learned 3-channel faces
    if (Array.isArray(payload.students) && payload.students.length) {
      const custom = getCustomStudents();
      let stChanged = false;
      for (const s of payload.students) {
        if (!s?.code || pendingStudentCodes.has(String(s.code))) continue;
        const prev = custom[s.code];
        const mergedD = mergeVecArrays(prev?.d, s.d, 6);
        const mergedW = mergeVecArrays(prev?.w, s.w, 6);
        const mergedU = mergeVecArrays(prev?.u, s.u, 6);
        const nextSt = {
          ...prev,
          ...s,
          d: mergedD,
          w: mergedW,
          u: mergedU,
          g: s.g || prev?.g || null,
          photo: s.photo || prev?.photo || '',
          custom: true,
        };
        if (JSON.stringify(prev || null) !== JSON.stringify(nextSt)) {
          custom[s.code] = nextSt;
          stChanged = true;
        }
      }
      if (stChanged) {
        setCustomStudents(custom);
        rebuildStudentIndex();
        dataChanged = true;
        if (adminSession && (activeTab === 'admin' || deskMode === 'admin')) renderAdminStudents();
      }
    }

    // 4) Sync shared clinic settings & staff accounts (v3/v4)
    if (payload.settings && !pendingSettings) {
      const st = payload.settings;
      const remoteTs = Number(st.updatedAt || 0);
      if (remoteTs > Number(cfg.settingsUpdatedAt || 0)) {
        if (st.beds >= 1 && st.beds <= 20) cfg.beds = Number(st.beds);
        if (Array.isArray(st.symptoms) && st.symptoms.length) cfg.symptoms = st.symptoms;
        if (Array.isArray(st.meds) && st.meds.length) cfg.meds = st.meds;
        if (Array.isArray(st.supplies) && st.supplies.length) cfg.supplies = st.supplies;
        ensureWoundCarePresets();
        if (st.studentUser) cfg.studentUser = st.studentUser;
        if (st.studentPass) cfg.studentPass = st.studentPass;
        cfg.settingsUpdatedAt = remoteTs;
        saveCfg();
        if (Array.isArray(st.accounts) && st.accounts.length) setAccounts(st.accounts);
        renderDynamicChips();
        dataChanged = true;
        if (adminSession && (activeTab === 'admin' || deskMode === 'admin')) renderAdminView();
      }
    }

    if (dataChanged || !silent) {
      renderRest();
      renderHistory();
    }
    updateQueueInfo();
    if (!silent) toast('ซิงก์ข้อมูลล่าสุดกับ Google Sheets เรียบร้อย', 'ok');
  } catch (e) {
    console.warn(e);
    if (!silent) toast('ดึงข้อมูลจาก Google Sheets ไม่สำเร็จ', 'bad');
  } finally {
    const wasInit = initialSyncing;
    initialSyncing = false;
    hasCompletedFirstSync = true;
    pulling = false;
    window.__rtPulling = false;
    if (wasInit) {
      renderRest();
      renderHistory();
    }
  }
}

$('#syncBadge').addEventListener('click', () => {
  if (!cfg.url) {
    if (isMobileLayout()) switchMobileTab('admin');
    else switchDeskMode('admin');
    toast('ตั้งค่า URL Google Sheets ได้ในแท็บ แอดมิน', '');
  } else {
    flushQueue();
    pullFromSheets(false);
  }
});
$('#btnRetry').addEventListener('click', () => {
  if (!cfg.url) {
    if (isMobileLayout()) switchMobileTab('admin');
    else switchDeskMode('admin');
    toast('ยังไม่ได้เชื่อม Google Sheets — ตั้งค่าในระบบแอดมิน', '');
    return;
  }
  flushQueue();
  pullFromSheets(false);
});

/* ---------- Instant manual search ---------- */
let searchIdx = -1;
function renderSearch() {
  const raw = $('#search').value;
  $('#btnSearchClear').classList.toggle('hidden', !raw.length);
  $('#btnCmdHint')?.classList.toggle('hidden', Boolean(raw.length));
  const q = raw.trim().toLowerCase();
  const box = $('#searchResults');
  if (!q) { box.classList.add('hidden'); searchIdx = -1; return; }
  const hits = [];
  for (let i = 0; i < students.length && hits.length < 10; i++) {
    if (students[i]._q.includes(q)) hits.push(students[i]);
  }
  searchIdx = hits.length ? 0 : -1;
  box.innerHTML = hits.length
    ? hits.map((s, idx) => `
      <button type="button" class="sr-item ${idx === 0 ? 'active' : ''}" role="option" data-code="${esc(s.code)}">
        <img src="${avatarUrlOf(s)}" alt="" width="42" height="42" loading="lazy" decoding="async">
        <div>
          <b>${esc(s._masked || censorName(s.name))}</b>
          <span class="muted sm">รหัส ${esc(s.code)} · ${esc(s.room)}${s.no ? ` เลขที่ ${s.no}` : ''}</span>
        </div>
      </button>`).join('')
    : '<div class="sr-empty">ไม่พบรายชื่อที่ค้นหา</div>';
  box.classList.remove('hidden');
}

$('#searchResults')?.addEventListener('click', (e) => {
  const el = e.target.closest('[data-code]');
  if (el) pickFromSearch(el.dataset.code);
});

function pickFromSearch(code) {
  if (isStudentMode()) return;
  const s = byCode.get(code);
  if (!s) return;
  $('#search').value = '';
  $('#search').blur();
  $('#btnSearchClear').classList.add('hidden');
  $('#btnCmdHint')?.classList.remove('hidden');
  $('#searchResults').classList.add('hidden');
  selectStudent(s, { method: 'ค้นหาชื่อ' });
}

let mainSearchRaf = 0;
$('#search').addEventListener('input', () => {
  cancelAnimationFrame(mainSearchRaf);
  mainSearchRaf = requestAnimationFrame(renderSearch);
});
$('#search').addEventListener('focus', () => { if ($('#search').value.trim()) renderSearch(); });
$('#search').addEventListener('keydown', (e) => {
  const items = $$('#searchResults .sr-item');
  if (!items.length) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); searchIdx = (searchIdx + 1) % items.length; }
  else if (e.key === 'ArrowUp') { e.preventDefault(); searchIdx = (searchIdx - 1 + items.length) % items.length; }
  else if (e.key === 'Enter' && searchIdx >= 0) { e.preventDefault(); pickFromSearch(items[searchIdx].dataset.code); return; }
  else if (e.key === 'Escape') { $('#searchResults').classList.add('hidden'); return; }
  else return;
  items.forEach((el, i) => el.classList.toggle('active', i === searchIdx));
  items[searchIdx]?.scrollIntoView({ block: 'nearest' });
});
$('#btnSearchClear').addEventListener('click', () => {
  $('#search').value = '';
  $('#btnSearchClear').classList.add('hidden');
  $('#btnCmdHint')?.classList.remove('hidden');
  $('#searchResults').classList.add('hidden');
  $('#search').focus();
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('#searchWrap')) $('#searchResults').classList.add('hidden');
});

/* ============================================================================
 * ADMIN MANAGEMENT SYSTEM (Students + Face Enroll, Clinic, Accounts, System)
 * ============================================================================ */
$('#adminLoginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const pin = $('#adminPinInput').value.trim();
  const accs = getAccounts();
  const matched = accs.find((a) => a.pin === pin && a.role === 'admin');
  if (!matched) {
    $('#adminGateMsg').textContent = 'รหัสผ่านแอดมินไม่ถูกต้อง';
    $('#adminPinInput').select();
    return;
  }
  adminSession = matched;
  if (!cfg.staff) { cfg.staff = matched.name; saveCfg(); updateStaffChip(); }
  $('#adminPinInput').value = '';
  $('#adminGateMsg').textContent = '';
  $('#adminGate').classList.add('hidden');
  $('#adminPanel').classList.remove('hidden');
  $('#adminSessionInfo').textContent = `เข้าใช้งานโดย: ${matched.name} (แอดมิน)`;
  renderAdminView();
  toast(`ปลดล็อกระบบแอดมินแล้ว (${matched.name})`, 'ok');
});

$('#btnLockAdmin').addEventListener('click', () => {
  adminSession = null;
  $('#adminPanel').classList.add('hidden');
  $('#adminGate').classList.remove('hidden');
  toast('ล็อกระบบแอดมินแล้ว', '');
});

$$('.admin-tabs button').forEach((b) => {
  b.addEventListener('click', () => {
    const t = b.dataset.atab;
    $$('.admin-tabs button').forEach((x) => x.classList.toggle('active', x === b));
    $$('.apane').forEach((p) => p.classList.toggle('active', p.dataset.apane === t));
  });
});

function renderAdminView() {
  renderAdminStudents();
  renderAdminClinic();
  renderAdminAccounts();
  renderAdminSystem();
}

/* ---- Admin Tab 1: Students & Staff CRUD + Grade Filters + Bulk CSV ---- */
function studentGrade(room) {
  if (isStaffRoom(room)) return STAFF_CATEGORY;
  const m = String(room || '').match(/^(ม\.\d+|ป\.\d+)/);
  return m ? m[1] : 'อื่นๆ';
}

let adminRoomFilter = 'all';
let adminStudentLimit = 100;
let lastFilteredCount = 0;

function renderAdminGradeFilters() {
  const sig = `${students.length}|${currentDbSig}|${Object.keys(getCustomStudents()).length}|${adminGradeFilter}|${adminRoomFilter}`;
  if (sig === lastAdminFilterSig) return;
  lastAdminFilterSig = sig;

  const counts = new Map();
  counts.set(STAFF_CATEGORY, 0);
  for (const s of students) {
    const g = studentGrade(s.room);
    counts.set(g, (counts.get(g) || 0) + 1);
  }
  const grades = [...counts.keys()]
    .filter((g) => g !== STAFF_CATEGORY)
    .sort((a, b) => TH_COLLATOR.compare(a, b));
  grades.push(STAFF_CATEGORY);
  if (adminGradeFilter !== 'all' && !counts.has(adminGradeFilter)) adminGradeFilter = 'all';
  const box = $('#adminGradeFilters');
  box.innerHTML = [
    `<button type="button" class="${adminGradeFilter === 'all' ? 'active' : ''}" data-gf="all">ทั้งหมด (${students.length})</button>`,
    ...grades.map((g) => `<button type="button" class="${adminGradeFilter === g ? 'active' : ''}" data-gf="${esc(g)}">${esc(g)} (${counts.get(g) || 0})</button>`),
  ].join('');

  const rbox = $('#adminRoomFilters');
  if (rbox) {
    if (adminGradeFilter === 'all') {
      rbox.hidden = true;
      rbox.innerHTML = '';
      adminRoomFilter = 'all';
    } else {
      const rCounts = new Map();
      for (const s of students) {
        if (studentGrade(s.room) !== adminGradeFilter) continue;
        rCounts.set(s.room, (rCounts.get(s.room) || 0) + 1);
      }
      const rooms = [...rCounts.keys()].sort((a, b) => {
        if (adminGradeFilter === STAFF_CATEGORY) {
          const ia = STAFF_ROOM_ORDER.indexOf(a);
          const ib = STAFF_ROOM_ORDER.indexOf(b);
          if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
        }
        return TH_COLLATOR.compare(a, b);
      });
      if (adminRoomFilter !== 'all' && !rCounts.has(adminRoomFilter)) adminRoomFilter = 'all';
      rbox.hidden = rooms.length <= 1;
      const allLbl = adminGradeFilter === STAFF_CATEGORY ? 'ทุกประเภทบุคลากร' : 'ทุกห้อง';
      rbox.innerHTML = [
        `<button type="button" class="${adminRoomFilter === 'all' ? 'active' : ''}" data-rf="all">${allLbl} (${counts.get(adminGradeFilter) || 0})</button>`,
        ...rooms.map((rm) => `<button type="button" class="${adminRoomFilter === rm ? 'active' : ''}" data-rf="${esc(rm)}">${esc(rm)} (${rCounts.get(rm)})</button>`),
      ].join('');
    }
  }
}

$('#adminGradeFilters')?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-gf]');
  if (!b) return;
  adminGradeFilter = b.dataset.gf;
  adminRoomFilter = 'all';
  adminStudentLimit = 100;
  renderAdminStudents();
});

$('#adminRoomFilters')?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-rf]');
  if (!b) return;
  adminRoomFilter = b.dataset.rf;
  adminStudentLimit = 100;
  renderAdminStudents();
});

function renderAdminStudents() {
  adminStudentsDirty = false;
  renderAdminGradeFilters();
  const box = $('#adminStudentList');
  if (!rosterReady && !students.length) {
    $('#adminStudentSummary').textContent = '';
    box.innerHTML = '';
    return;
  }
  const q = $('#adminStudentSearch').value.trim().toLowerCase();
  const hasFaceCount = (s) => s.d.length || (!dbReady ? (s._nf || 0) : 0);
  let withFace = 0;
  let staffCount = 0;
  const filtered = [];
  for (let i = 0; i < students.length; i++) {
    const s = students[i];
    const fc = hasFaceCount(s);
    if (fc > 0) withFace++;
    const isSt = isStaffRoom(s.room);
    if (isSt) staffCount++;
    if (adminGradeFilter !== 'all' && studentGrade(s.room) !== adminGradeFilter) continue;
    if (adminRoomFilter !== 'all' && s.room !== adminRoomFilter) continue;
    if (adminStudentFilter === 'custom' && !s.custom) continue;
    if (adminStudentFilter === 'noface' && fc > 0) continue;
    if (adminStudentFilter === 'allergy' && !s.allergy && !s.chronic) continue;
    if (q && !s._q.includes(q)) continue;
    filtered.push(s);
  }
  lastFilteredCount = filtered.length;

  const customCount = Object.values(getCustomStudents()).filter((x) => !x._deleted).length;
  const showCount = Math.min(filtered.length, adminStudentLimit);
  $('#adminStudentSummary').textContent = !dbReady
    ? `ทั้งหมด ${students.length} คน (ครู/บุคลากร ${staffCount} คน) · ${dbLoadStatus}`
    : `ทั้งหมด ${students.length} คน (ครู/บุคลากร ${staffCount} คน) · มีใบหน้า ${withFace} คน · เพิ่ม/แก้ไขเอง ${customCount} คน (แสดง ${showCount} จาก ${filtered.length} คน)`;

  const slice = filtered.slice(0, adminStudentLimit);
  if (!slice.length) {
    if (!rosterReady) {
      box.innerHTML = '';
      return;
    }
    if (adminGradeFilter === STAFF_CATEGORY && !q) {
      box.innerHTML = `
        <div class="empty">
          <svg class="ic"><use href="#i-user"/></svg>
          <span>ยังไม่มีรายชื่อครูหรือบุคลากรในระบบ</span>
          <button type="button" class="btn sm primary" id="btnEmptyAddStaff" style="margin-top:6px"><svg class="ic"><use href="#i-plus"/></svg>เพิ่มครู / บุคลากรและเก็บใบหน้า</button>
        </div>`;
      return;
    }
    box.innerHTML = '<div class="empty"><svg class="ic"><use href="#i-users"/></svg><span>ไม่พบรายชื่อที่ค้นหา</span></div>';
    return;
  }

  const avCls = !avatarsReady ? ' class="av-pending"' : '';
  let html = slice.map((s) => {
    const fc = hasFaceCount(s);
    const faceTag = fc
      ? `<span class="tag ok">${fc} มุมใบหน้า</span>`
      : '<span class="tag bad">ยังไม่มีใบหน้า</span>';
    const staffTag = staffTypeBadge(s.room);
    const customTag = s.custom ? '<span class="tag pri">ปรับแต่ง</span>' : '';
    const allergyTag = (s.allergy || s.chronic) ? '<span class="tag warn">แพ้ยา/โรค</span>' : '';
    return `
      <div class="st-row">
        <img${avCls} src="${avatarUrlOf(s)}" alt="" width="46" height="46" loading="lazy" decoding="async">
        <div>
          <div class="nm">${esc(s._masked || censorName(s.name))} ${staffTag} ${faceTag} ${customTag} ${allergyTag}</div>
          <div class="sub">รหัส ${esc(s.code)} · ${esc(s.room)}${s.no ? ` เลขที่ ${s.no}` : ''}${s.advisor ? ` · ${esc(censorAdvisor(s.advisor, s.room))}` : ''}</div>
        </div>
        <div class="acts">
          <button type="button" class="btn xs" data-edit-st="${esc(s.code)}"><svg class="ic"><use href="#i-edit"/></svg>แก้ไข / เก็บหน้า</button>
        </div>
      </div>`;
  }).join('');

  if (filtered.length > adminStudentLimit) {
    const remain = filtered.length - adminStudentLimit;
    html += `
      <div class="row-actions" style="justify-content:center;padding:10px 0 4px">
        <button type="button" class="btn sm" id="btnMoreStudents">แสดงเพิ่มอีก ${Math.min(100, remain)} คน</button>
        <button type="button" class="btn sm" id="btnAllStudents">แสดงทั้งหมด (${filtered.length} คน)</button>
      </div>`;
  }
  box.innerHTML = html;
}

$('#adminStudentList')?.addEventListener('click', (e) => {
  const editBtn = e.target.closest('[data-edit-st]');
  if (editBtn) { openStudentModal(editBtn.dataset.editSt); return; }
  if (e.target.closest('#btnMoreStudents')) {
    adminStudentLimit += 100;
    renderAdminStudents();
    return;
  }
  if (e.target.closest('#btnAllStudents')) {
    adminStudentLimit = Math.max(100, lastFilteredCount);
    renderAdminStudents();
    return;
  }
  if (e.target.closest('#btnEmptyAddStaff')) {
    openStudentModal(null, 'staff');
  }
});

let adminSearchRaf = 0;
$('#adminStudentSearch').addEventListener('input', () => {
  adminStudentLimit = 100;
  cancelAnimationFrame(adminSearchRaf);
  adminSearchRaf = requestAnimationFrame(renderAdminStudents);
});
$$('#adminStudentFilters button').forEach((b) => {
  b.addEventListener('click', () => {
    adminStudentFilter = b.dataset.sf;
    adminStudentLimit = 100;
    $$('#adminStudentFilters button').forEach((x) => x.classList.toggle('active', x === b));
    renderAdminStudents();
  });
});
$('#btnAddStudent').addEventListener('click', () => openStudentModal(null, 'student'));
$('#btnAddStaff')?.addEventListener('click', () => openStudentModal(null, 'staff'));

/* ---- Smart Drag-and-Drop Bulk Import: Excel/CSV + Photos/Folder/ZIP/Google Drive Auto-Match (v43) ---- */
const bulkDlg = $('#bulkModal');
let bulkRosterRows = [];
let bulkPhotos = []; // { id, name, path, folder, room, seq, source:'local'|'zip'|'drive', file?, blob?, driveId?, previewUrl? }
let bulkMatches = new Map(); // rowKey -> photo
let bulkCategory = 'student';
let bulkImporting = false;
let xlsxLoadPromise = null;
let jszipLoadPromise = null;
const natCollator = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });

function loadClassicScript(src, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  return new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = src;
    sc.async = true;
    sc.onload = () => (window[globalName] ? resolve(window[globalName]) : reject(new Error(`Missing ${globalName}`)));
    sc.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(sc);
  });
}
function ensureXlsx() {
  if (!xlsxLoadPromise) xlsxLoadPromise = loadClassicScript('./lib/xlsx.mini.min.js', 'XLSX').catch((e) => { xlsxLoadPromise = null; throw e; });
  return xlsxLoadPromise;
}
function ensureJsZip() {
  if (!jszipLoadPromise) jszipLoadPromise = loadClassicScript('./lib/jszip.min.js', 'JSZip').catch((e) => { jszipLoadPromise = null; throw e; });
  return jszipLoadPromise;
}

function extractRoomFromStr(str) {
  const s = String(str || '').trim();
  if (!s) return '';
  // Match ม.4/1, ม4/1, ม.4-1, ม.4_1, M4-1, ห้อง 4/1, 4/1, 4-1, 4_1 (grades 1-6, rooms 1-20)
  const m1 = s.match(/(?:ม\.?\s*|m\.?\s*)([1-6])\s*[\/\-_.]\s*(\d{1,2})\b/i);
  if (m1) return `ม.${m1[1]}/${Number(m1[2])}`;
  const m2 = s.match(/(?:^|[^\d])([1-6])\s*[\/\-_]\s*(\d{1,2})(?:$|[^\d])/);
  if (m2 && Number(m2[2]) >= 1 && Number(m2[2]) <= 25) return `ม.${m2[1]}/${Number(m2[2])}`;
  return '';
}

function extractRoomFromPath(pathStr, folderHint = '') {
  if (folderHint) {
    const rHint = extractRoomFromStr(folderHint);
    if (rHint) return rHint;
  }
  const segs = String(pathStr || '').split(/[\/\\]+/).filter(Boolean);
  // Check deepest folder segments first (and adjacent pairs like ['4', '1'] for Drive folders literally named "4/1")
  for (let i = segs.length - 2; i >= 0; i--) {
    const r = extractRoomFromStr(segs[i]);
    if (r) return r;
    if (i > 0) {
      const rPair = extractRoomFromStr(`${segs[i - 1]}/${segs[i]}`);
      if (rPair) return rPair;
    }
  }
  if (segs.length) return extractRoomFromStr(segs[segs.length - 1]);
  return '';
}

function extractSeqFromFilename(name) {
  const stem = String(name || '').replace(/\.[^.]+$/, '').trim();
  // Remove room pattern like ม.4-1, 4_1, 4-1 so room numbers aren't mistaken for seat numbers
  const cleaned = stem
    .replace(/(?:ม\.?\s*|m\.?\s*)[1-6]\s*[\/\-_.]\s*\d{1,2}/gi, ' ')
    .replace(/(?:^|[^\d])[1-6]\s*[\/\-_]\s*\d{1,2}(?=$|[^\d])/g, ' ');
  const mSeat = cleaned.match(/(?:เลขที่|ลำดับ|no\.?|#)\s*0*(\d{1,3})\b/i);
  if (mSeat) return Number(mSeat[1]);
  const nums = cleaned.match(/\d+/g);
  if (!nums || !nums.length) return null;
  const last = Number(nums[nums.length - 1]);
  return (last >= 1 && last <= 99) ? last : null;
}

function extractCodeFromFilename(name) {
  const stem = String(name || '').replace(/\.[^.]+$/, '').trim();
  const m = stem.match(/\b([ST]?\d{3,6})\b/i);
  return m ? m[1].toUpperCase() : stem;
}

function setBulkStatus(elSel, msg, tone = '') {
  const el = $(elSel);
  if (!el) return;
  el.textContent = msg;
  el.className = `dz-status muted sm${tone ? ' ' + tone : ''}`;
}

function parseBulkLines(text, defaultRoom = '') {
  const rows = [];
  const isStaff = bulkCategory === 'staff';
  const defRoom = defaultRoom ? (isStaff ? defaultRoom : normalizeRoom(defaultRoom)) : (isStaff ? STAFF_CATEGORY : '');
  const seqPerRoom = new Map();
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const sep = line.includes('\t') ? '\t' : ',';
    const parts = line.split(sep).map((x) => x.replace(/^"|"$/g, '').trim());
    if (parts.length < 2) continue;
    if (/รหัส|เลขประจำตัว|ชื่อ.?สกุล|ลำดับ/i.test(parts[0]) || /ชื่อ.?สกุล/i.test(parts[1])) continue;

    let code = '', name = '', room = '', no = '', advisor = '';
    if (parts.length >= 3 && !/^\d{1,2}$/.test(parts[0])) {
      [code, name, room, no, advisor] = parts;
    } else if (/^\d{1,2}$/.test(parts[0])) {
      // Format: เลขที่, ชื่อ-สกุล, [ห้อง], [รหัส]
      no = parts[0];
      name = parts[1] || '';
      room = parts[2] || '';
      code = parts[3] || '';
    } else {
      // Format: ชื่อ-สกุล, ห้อง
      name = parts[0] || '';
      room = parts[1] || '';
    }
    if (!name) continue;
    const finalRoom = room
      ? (isStaff ? (isStaffRoom(room) ? room : `ครู / ${room}`) : normalizeRoom(room))
      : defRoom;
    const roomKey = finalRoom || '_';
    const nextSeq = (seqPerRoom.get(roomKey) || 0) + 1;
    seqPerRoom.set(roomKey, nextSeq);
    rows.push({
      _key: `r_${rows.length}_${Date.now()}`,
      code: code || '',
      name: name.replace(/\s+/g, ' ').trim(),
      room: finalRoom,
      no: no && /^\d+$/.test(String(no)) ? Number(no) : nextSeq,
      advisor: advisor || '',
    });
  }
  return assignAutoCodesForBulk(rows);
}

function assignAutoCodesForBulk(rows) {
  const isStaff = bulkCategory === 'staff';
  const pref = isStaff ? 'T' : 'S';
  const used = new Set(students.map((s) => String(s.code || '').toUpperCase()));
  let maxN = 0;
  const rx = new RegExp(`^${pref}(\\d+)$`, 'i');
  for (const c of used) {
    const m = c.match(rx);
    if (m) maxN = Math.max(maxN, Number(m[1]));
  }
  for (const r of rows) {
    if (r.code) used.add(String(r.code).toUpperCase());
  }
  for (const r of rows) {
    if (!r.code) {
      let n = maxN + 1;
      while (used.has(`${pref}${String(n).padStart(3, '0')}`)) n++;
      maxN = n;
      r.code = `${pref}${String(n).padStart(3, '0')}`;
      r._autoCode = true;
      used.add(r.code);
    }
  }
  return rows;
}

async function parseExcelFile(file) {
  const XLSX = await ensureXlsx();
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const isStaff = bulkCategory === 'staff';
  const fileRoom = extractRoomFromStr(file.name);
  const inputDefRoom = $('#bulkDefaultRoom')?.value.trim() || '';
  const allRows = [];

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    if (!aoa || !aoa.length) continue;

    const sheetRoom = extractRoomFromStr(sheetName);
    const fallbackRoom = sheetRoom || fileRoom || (inputDefRoom ? (isStaff ? inputDefRoom : normalizeRoom(inputDefRoom)) : (isStaff ? STAFF_CATEGORY : ''));

    // Detect header row within first 10 rows
    let hdrIdx = -1;
    let col = { no: -1, code: -1, prefix: -1, first: -1, last: -1, full: -1, room: -1, advisor: -1 };
    for (let r = 0; r < Math.min(10, aoa.length); r++) {
      const cells = aoa[r].map((v) => String(v || '').trim());
      const mapped = { no: -1, code: -1, prefix: -1, first: -1, last: -1, full: -1, room: -1, advisor: -1 };
      let hits = 0;
      cells.forEach((txt, c) => {
        if (!txt) return;
        const low = txt.toLowerCase();
        if (mapped.no < 0 && /^(เลขที่|ที่|ลำดับ|no\.?)$/i.test(txt)) { mapped.no = c; hits++; }
        else if (mapped.code < 0 && /(เลขประจำตัว|รหัสนักเรียน|รหัสประจำตัว|รหัส|student.?id|^code$|^id$)/i.test(low)) { mapped.code = c; hits++; }
        else if (mapped.prefix < 0 && /(คำนำหน้า|title|prefix)/i.test(low)) { mapped.prefix = c; hits++; }
        else if (mapped.full < 0 && /(ชื่อ.?สกุล|ชื่อ.?นามสกุล|fullname|full.?name)/i.test(low)) { mapped.full = c; hits++; }
        else if (mapped.first < 0 && /(^ชื่อ$|ชื่อจริง|first.?name)/i.test(low)) { mapped.first = c; hits++; }
        else if (mapped.last < 0 && /(นามสกุล|สกุล|last.?name|surname)/i.test(low)) { mapped.last = c; hits++; }
        else if (mapped.room < 0 && /(ชั้น|ห้อง|ระดับ|แผนก|กลุ่มสาระ|ตำแหน่ง|room|class)/i.test(low)) { mapped.room = c; hits++; }
        else if (mapped.advisor < 0 && /(ที่ปรึกษา|advisor)/i.test(low)) { mapped.advisor = c; hits++; }
      });
      if (hits >= 2 || (hits >= 1 && (mapped.full >= 0 || mapped.first >= 0))) {
        hdrIdx = r;
        col = mapped;
        break;
      }
    }

    const startRow = hdrIdx >= 0 ? hdrIdx + 1 : 0;
    const seqPerRoom = new Map();
    for (let r = startRow; r < aoa.length; r++) {
      const row = aoa[r].map((v) => String(v ?? '').trim());
      if (row.every((v) => !v)) continue;

      let code = '', name = '', room = '', no = '', advisor = '';
      if (hdrIdx >= 0) {
        code = col.code >= 0 ? row[col.code] : '';
        no = col.no >= 0 ? row[col.no] : '';
        room = col.room >= 0 ? row[col.room] : '';
        advisor = col.advisor >= 0 ? row[col.advisor] : '';
        if (col.full >= 0 && row[col.full]) {
          const pref = col.prefix >= 0 ? row[col.prefix] : '';
          name = pref && !row[col.full].startsWith(pref) ? `${pref}${row[col.full]}` : row[col.full];
        } else if (col.first >= 0 && row[col.first]) {
          const pref = col.prefix >= 0 ? row[col.prefix] : '';
          const last = col.last >= 0 ? row[col.last] : '';
          name = `${pref}${pref.endsWith('.') ? ' ' : ''}${row[col.first]}${last ? ' ' + last : ''}`.trim();
        }
      } else {
        // Heuristic fallback without header row
        const nonEmpty = row.filter(Boolean);
        if (!nonEmpty.length) continue;
        if (/^\d{1,2}$/.test(row[0]) && row[1] && /[ก-๛a-zA-Z]{2,}/.test(row[1])) {
          no = row[0];
          if (/^\d{4,6}$/.test(row[1]) && row[2]) {
            code = row[1];
            name = [row[2], row[3]].filter((x) => x && !extractRoomFromStr(x)).join(' ').trim();
          } else {
            name = row[1];
            if (row[2] && !extractRoomFromStr(row[2]) && !/^\d+$/.test(row[2])) name = `${name} ${row[2]}`.trim();
          }
          const foundRoom = row.find((c) => extractRoomFromStr(c));
          if (foundRoom) room = foundRoom;
        } else if (/^\d{4,6}$/.test(row[0]) && row[1]) {
          code = row[0];
          name = row[1];
          room = row[2] || '';
          no = row[3] || '';
          advisor = row[4] || '';
        } else if (/[ก-๛]{2,}/.test(row[0])) {
          name = row[0];
          room = row[1] || '';
        }
      }

      name = name.replace(/\s+/g, ' ').trim();
      if (!name || /^(ชื่อ|รวม|หมายเหตุ|ลงชื่อ|ครูที่ปรึกษา)/i.test(name)) continue;
      if (code && /รหัส|เลขประจำตัว/i.test(code)) continue;

      const normRoom = room
        ? (isStaff ? (isStaffRoom(room) ? room : `ครู / ${room}`) : (extractRoomFromStr(room) || normalizeRoom(room)))
        : fallbackRoom;
      const rKey = normRoom || '_';
      const nextSeq = (seqPerRoom.get(rKey) || 0) + 1;
      seqPerRoom.set(rKey, nextSeq);
      const numNo = no && /^\d+$/.test(String(no)) ? Number(no) : nextSeq;

      allRows.push({
        _key: `xl_${allRows.length}_${Date.now()}`,
        code: String(code || '').trim(),
        name,
        room: normRoom,
        no: numNo,
        advisor: String(advisor || '').trim(),
      });
    }
  }
  return assignAutoCodesForBulk(allRows);
}

function revokeBulkPhotoUrls() {
  for (const p of bulkPhotos) {
    if (p.previewUrl && p.previewUrl.startsWith('blob:')) {
      try { URL.revokeObjectURL(p.previewUrl); } catch {}
    }
  }
}

async function collectFilesFromDataTransfer(dt) {
  const out = [];
  const items = dt?.items ? [...dt.items] : [];
  if (items.length && typeof items[0].webkitGetAsEntry === 'function') {
    const walkEntry = async (entry, relPath) => {
      if (!entry) return;
      if (entry.isFile) {
        const file = await new Promise((res) => entry.file(res, () => res(null)));
        if (file) out.push({ file, path: relPath ? `${relPath}/${file.name}` : file.name });
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        const readAll = async () => {
          const entries = [];
          while (true) {
            const batch = await new Promise((res) => reader.readEntries(res, () => res([])));
            if (!batch || !batch.length) break;
            entries.push(...batch);
          }
          return entries;
        };
        const children = await readAll();
        const nextRel = relPath ? `${relPath}/${entry.name}` : entry.name;
        for (const ch of children) await walkEntry(ch, nextRel);
      }
    };
    for (const it of items) {
      if (it.kind === 'file') {
        const entry = it.webkitGetAsEntry();
        if (entry) await walkEntry(entry, '');
      }
    }
    return out;
  }
  const files = dt?.files ? [...dt.files] : [];
  for (const f of files) out.push({ file: f, path: f.webkitRelativePath || f.name });
  return out;
}

async function addPhotoEntries(fileEntries) {
  const added = [];
  for (const { file, path } of fileEntries) {
    if (!file) continue;
    const lower = file.name.toLowerCase();
    if (lower.startsWith('.') || path.includes('__MACOSX')) continue;
    if (lower.endsWith('.zip')) {
      setBulkStatus('#bulkPhotoStatus', `กำลังแตกไฟล์ ZIP: ${file.name}…`);
      try {
        const JSZip = await ensureJsZip();
        const zip = await JSZip.loadAsync(file);
        const names = Object.keys(zip.files).sort(natCollator.compare);
        for (const zName of names) {
          const zObj = zip.files[zName];
          if (zObj.dir || zName.includes('__MACOSX')) continue;
          const baseName = zName.split('/').pop() || '';
          if (!baseName || baseName.startsWith('.') || !/\.(jpg|jpeg|png|webp|bmp)$/i.test(baseName)) continue;
          const blob = await zObj.async('blob');
          const previewUrl = URL.createObjectURL(blob);
          added.push({
            id: `zip_${bulkPhotos.length + added.length}_${Date.now()}`,
            name: baseName,
            path: zName,
            folder: zName.split('/').slice(0, -1).join('/'),
            room: extractRoomFromPath(zName),
            seq: extractSeqFromFilename(baseName),
            codeHint: extractCodeFromFilename(baseName),
            source: 'zip',
            blob,
            previewUrl,
          });
        }
      } catch (err) {
        console.error(err);
        setBulkStatus('#bulkPhotoStatus', `ไม่สามารถอ่านไฟล์ ZIP (${file.name}) ได้`, 'bad');
      }
      continue;
    }
    if (file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp|bmp)$/i.test(lower)) {
      const fullPath = path || file.webkitRelativePath || file.name;
      const previewUrl = URL.createObjectURL(file);
      added.push({
        id: `loc_${bulkPhotos.length + added.length}_${Date.now()}`,
        name: file.name,
        path: fullPath,
        folder: fullPath.split(/[\/\\]/).slice(0, -1).join('/'),
        room: extractRoomFromPath(fullPath),
        seq: extractSeqFromFilename(file.name),
        codeHint: extractCodeFromFilename(file.name),
        source: 'local',
        file,
        previewUrl,
      });
    }
  }
  if (added.length) {
    bulkPhotos.push(...added);
    bulkPhotos.sort((a, b) => natCollator.compare(a.path, b.path));
    const rooms = [...new Set(bulkPhotos.map((p) => p.room).filter(Boolean))];
    setBulkStatus(
      '#bulkPhotoStatus',
      `โหลดรูปภาพแล้ว ${bulkPhotos.length} รูป${rooms.length ? ` (พบโฟลเดอร์ห้อง: ${rooms.slice(0, 6).join(', ')}${rooms.length > 6 ? '…' : ''})` : ''}`,
      'ok'
    );
    $('#btnBulkClearPhotos')?.classList.remove('hidden');
    runBulkAutoMatch();
  }
}

function extractDriveFolderId(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  const m1 = s.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (m1) return m1[1];
  const m2 = s.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (m2) return m2[1];
  if (/^[a-zA-Z0-9_-]{15,}$/.test(s)) return s;
  return '';
}

async function loadPhotosFromGoogleDrive() {
  const rawUrl = $('#bulkDriveUrl')?.value.trim();
  const folderId = extractDriveFolderId(rawUrl);
  if (!folderId) {
    setBulkStatus('#bulkPhotoStatus', 'กรุณาวางลิงก์โฟลเดอร์ Google Drive ให้ถูกต้อง (เช่น https://drive.google.com/drive/folders/...)', 'warn');
    return;
  }
  const syncUrl = LOCKED_SYNC_URL;
  const btn = $('#btnBulkLoadDrive');
  if (btn) btn.disabled = true;
  setBulkStatus('#bulkPhotoStatus', 'กำลังดึงรายชื่อโฟลเดอร์และรูปภาพจาก Google Drive…');
  try {
    const res = await fetch(`${syncUrl}?action=driveList&folderId=${encodeURIComponent(folderId)}`, { cache: 'no-store' });
    const data = await res.json();
    if (!data || !data.ok || !Array.isArray(data.files)) {
      const msg = data?.error
        ? data.error
        : 'Apps Script ที่เชื่อมต่อยังไม่รองรับการดึงรูปจาก Drive โดยตรง · วิธีที่เร็วที่สุด: กดดาวน์โหลดโฟลเดอร์จาก Google Drive เป็นไฟล์ .zip แล้วลากไฟล์ .zip มาวางด้านบนได้เลย (หรืออัปเดตโค้ด apps-script/Code.gs v5)';
      setBulkStatus('#bulkPhotoStatus', msg, 'warn');
      return;
    }
    if (!data.files.length) {
      setBulkStatus('#bulkPhotoStatus', `ไม่พบไฟล์รูปภาพในโฟลเดอร์ "${data.folderName || folderId}"`, 'warn');
      return;
    }
    const drivePhotos = data.files.map((f, idx) => ({
      id: `drv_${idx}_${f.id}`,
      name: f.name,
      path: f.path || `${f.folder || ''}/${f.name}`,
      folder: f.folder || '',
      room: extractRoomFromPath(f.path || `${f.folder || ''}/${f.name}`, f.folder || ''),
      seq: extractSeqFromFilename(f.name),
      codeHint: extractCodeFromFilename(f.name),
      source: 'drive',
      driveId: f.id,
      previewUrl: '',
    }));
    bulkPhotos.push(...drivePhotos);
    bulkPhotos.sort((a, b) => natCollator.compare(a.path, b.path));
    const rooms = [...new Set(bulkPhotos.map((p) => p.room).filter(Boolean))];
    setBulkStatus(
      '#bulkPhotoStatus',
      `ดึงรูปจาก Google Drive (${data.folderName || 'สำเร็จ'}) แล้ว ${drivePhotos.length} รูป${rooms.length ? ` · ห้อง: ${rooms.slice(0, 6).join(', ')}${rooms.length > 6 ? '…' : ''}` : ''}`,
      'ok'
    );
    $('#btnBulkClearPhotos')?.classList.remove('hidden');
    runBulkAutoMatch();
  } catch (err) {
    console.error(err);
    setBulkStatus('#bulkPhotoStatus', 'เชื่อมต่อ Google Drive ไม่สำเร็จ · แนะนำให้ดาวน์โหลดโฟลเดอร์เป็น .zip จาก Drive แล้วลากไฟล์ .zip มาวางในกรอบด้านบนได้เลย', 'warn');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function runBulkAutoMatch() {
  bulkMatches = new Map();
  if (!bulkRosterRows.length) {
    $('#bulkMatchWrap')?.classList.add('hidden');
    return;
  }
  const mode = $('#bulkMatchMode')?.value || 'auto';
  const usedPhotoIds = new Set();
  const assign = (row, photo) => {
    bulkMatches.set(row._key, photo);
    usedPhotoIds.add(photo.id);
  };

  if (bulkPhotos.length) {
    // Pass 1: Exact student code match (always in 'auto' and 'code')
    if (mode === 'auto' || mode === 'code') {
      const byCodePhoto = new Map();
      for (const p of bulkPhotos) {
        if (p.codeHint) byCodePhoto.set(p.codeHint.toUpperCase(), p);
      }
      for (const r of bulkRosterRows) {
        if (bulkMatches.has(r._key) || !r.code) continue;
        const p = byCodePhoto.get(String(r.code).toUpperCase());
        if (p && !usedPhotoIds.has(p.id)) assign(r, p);
      }
    }

    if (mode === 'auto' || mode === 'order') {
      // Group unmatched rows by room
      const rowsByRoom = new Map();
      for (const r of bulkRosterRows) {
        if (bulkMatches.has(r._key)) continue;
        const rk = r.room || '_';
        if (!rowsByRoom.has(rk)) rowsByRoom.set(rk, []);
        rowsByRoom.get(rk).push(r);
      }
      // Group unused photos by room
      const photosByRoom = new Map();
      for (const p of bulkPhotos) {
        if (usedPhotoIds.has(p.id)) continue;
        const pk = p.room || '_';
        if (!photosByRoom.has(pk)) photosByRoom.set(pk, []);
        photosByRoom.get(pk).push(p);
      }

      const matchRoomPool = (rList, pList) => {
        const sortedRows = [...rList].sort((a, b) => (Number(a.no) || 9999) - (Number(b.no) || 9999));
        const sortedPhotos = [...pList].sort((a, b) => {
          if (a.seq != null && b.seq != null && a.seq !== b.seq) return a.seq - b.seq;
          return natCollator.compare(a.name, b.name);
        });
        // Pass 2 (auto): match by explicit เลขที่ (seat number in filename)
        if (mode === 'auto') {
          const photoBySeq = new Map();
          for (const p of sortedPhotos) {
            if (p.seq != null && !photoBySeq.has(p.seq)) photoBySeq.set(p.seq, p);
          }
          for (const r of sortedRows) {
            if (bulkMatches.has(r._key) || !r.no) continue;
            const p = photoBySeq.get(Number(r.no));
            if (p && !usedPhotoIds.has(p.id)) assign(r, p);
          }
        }
        // Pass 3: match remaining by 1-to-1 sorted order (1st photo -> 1st student)
        const remRows = sortedRows.filter((r) => !bulkMatches.has(r._key));
        const remPhotos = sortedPhotos.filter((p) => !usedPhotoIds.has(p.id));
        const pairCount = Math.min(remRows.length, remPhotos.length);
        for (let i = 0; i < pairCount; i++) {
          assign(remRows[i], remPhotos[i]);
        }
      };

      // Match same-room pools first (e.g. 4/1 roster <-> 4/1 folder)
      for (const [rk, rList] of rowsByRoom.entries()) {
        const pList = photosByRoom.get(rk);
        if (pList && pList.length) matchRoomPool(rList, pList);
      }

      // Fallback: if photos had no room folder detected (flat drag-and-drop), match against remaining rows
      const flatPhotos = (photosByRoom.get('_') || []).filter((p) => !usedPhotoIds.has(p.id));
      const stillUnmatchedRows = bulkRosterRows.filter((r) => !bulkMatches.has(r._key));
      if (flatPhotos.length && stillUnmatchedRows.length) {
        // First try first-name match (great for teacher/staff photos)
        if (mode === 'auto') {
          for (const r of stillUnmatchedRows) {
            const first = splitName(r.name).first;
            if (!first || first.length < 2) continue;
            const p = flatPhotos.find((ph) => !usedPhotoIds.has(ph.id) && ph.name.includes(first));
            if (p) assign(r, p);
          }
        }
        const remR = stillUnmatchedRows.filter((r) => !bulkMatches.has(r._key));
        const remP = flatPhotos.filter((p) => !usedPhotoIds.has(p.id));
        if (remR.length && remP.length) matchRoomPool(remR, remP);
      }
    }
  }
  renderBulkMatchPreview();
}

function renderBulkMatchPreview() {
  const wrap = $('#bulkMatchWrap');
  if (!bulkRosterRows.length) {
    wrap?.classList.add('hidden');
    return;
  }
  wrap?.classList.remove('hidden');
  const total = bulkRosterRows.length;
  let matched = 0;
  for (const r of bulkRosterRows) if (bulkMatches.has(r._key)) matched++;
  const unmatched = total - matched;
  $('#bulkPreview').innerHTML = `
    <span class="bulk-pill">รายชื่อ ${total} คน</span>
    ${bulkPhotos.length ? `<span class="bulk-pill ok">จับคู่รูปแล้ว ${matched} คน</span>` : ''}
    ${bulkPhotos.length && unmatched > 0 ? `<span class="bulk-pill warn">ยังไม่มีรูป ${unmatched} คน</span>` : ''}`;

  const submitBtn = $('#btnSubmitBulk');
  if (submitBtn) {
    submitBtn.innerHTML = matched > 0
      ? `<svg class="ic"><use href="#i-save"/></svg>วิเคราะห์ใบหน้า (${matched}) &amp; นำเข้าทั้งหมด (${total} คน)`
      : `<svg class="ic"><use href="#i-save"/></svg>นำเข้ารายชื่อทั้งหมด (${total} คน)`;
  }

  const listEl = $('#bulkMatchList');
  if (!listEl) return;
  const maxShow = 120;
  const shown = bulkRosterRows.slice(0, maxShow);
  listEl.innerHTML = shown.map((r) => {
    const ph = bulkMatches.get(r._key);
    const thumb = ph?.previewUrl
      ? `<img src="${ph.previewUrl}" alt="">`
      : (ph?.source === 'drive' ? '<span>Drive</span>' : `<span>${r.no || '-'}</span>`);
    const tagTxt = ph
      ? `${ph.source === 'drive' ? 'Drive: ' : ''}${ph.room ? ph.room.replace('ม.', '') + ' / ' : ''}${ph.name}`
      : 'ยังไม่มีรูป';
    return `
      <div class="bm-row" data-rk="${esc(r._key)}">
        <div class="bm-thumb">${thumb}</div>
        <div class="bm-info">
          <b>${esc(r.name)}</b>
          <small>${esc(r.room || 'ไม่ระบุห้อง')}${r.no ? ` · เลขที่ ${r.no}` : ''} · รหัส ${esc(r.code)}${r._autoCode ? ' (อัตโนมัติ)' : ''}</small>
        </div>
        <div class="bm-match">
          <span class="bm-tag ${ph ? '' : 'none'}" title="${esc(tagTxt)}">${esc(tagTxt)}</span>
          ${ph ? `<button type="button" class="bm-unmatch" data-unmatch="${esc(r._key)}" title="ยกเลิกการจับคู่รูปนี้">&times;</button>` : ''}
        </div>
      </div>`;
  }).join('') + (total > maxShow ? `<div class="bm-row"><div class="bm-info"><small>แสดงตัวอย่าง ${maxShow} คนแรก (จะนำเข้าครบทั้งหมด ${total} คน)</small></div></div>` : '');

  $$('[data-unmatch]', listEl).forEach((b) => {
    b.addEventListener('click', () => {
      bulkMatches.delete(b.dataset.unmatch);
      renderBulkMatchPreview();
    });
  });
}

function updateBulkFromText() {
  const txt = $('#bulkText')?.value || '';
  const defRoom = $('#bulkDefaultRoom')?.value.trim() || '';
  bulkRosterRows = parseBulkLines(txt, defRoom);
  if (bulkRosterRows.length) {
    setBulkStatus('#bulkRosterStatus', `พบรายชื่อจากข้อความ ${bulkRosterRows.length} คน`, 'ok');
  } else {
    setBulkStatus('#bulkRosterStatus', 'ยังไม่ได้เลือกไฟล์รายชื่อ');
  }
  runBulkAutoMatch();
}

async function handleRosterFiles(fileList) {
  const files = [...(fileList || [])].filter(Boolean);
  if (!files.length) return;
  const all = [];
  const names = [];
  for (const f of files) {
    const low = f.name.toLowerCase();
    if (low.endsWith('.xlsx') || low.endsWith('.xls')) {
      setBulkStatus('#bulkRosterStatus', `กำลังอ่านไฟล์ Excel: ${f.name}…`);
      try {
        const parsed = await parseExcelFile(f);
        all.push(...parsed);
        names.push(f.name);
      } catch (err) {
        console.error(err);
        setBulkStatus('#bulkRosterStatus', `อ่านไฟล์ Excel (${f.name}) ไม่สำเร็จ`, 'bad');
        return;
      }
    } else if (low.endsWith('.csv') || low.endsWith('.txt') || f.type.startsWith('text/')) {
      const txt = await f.text();
      const defRoom = $('#bulkDefaultRoom')?.value.trim() || extractRoomFromStr(f.name);
      all.push(...parseBulkLines(txt, defRoom));
      names.push(f.name);
    }
  }
  if (!all.length) {
    setBulkStatus('#bulkRosterStatus', 'ไม่พบรายชื่อในไฟล์ที่เลือก กรุณาตรวจสอบหัวตารางชื่อ-สกุล', 'warn');
    return;
  }
  bulkRosterRows = assignAutoCodesForBulk(all);
  const rooms = [...new Set(bulkRosterRows.map((r) => r.room).filter(Boolean))];
  setBulkStatus(
    '#bulkRosterStatus',
    `อ่านไฟล์ ${names.join(', ')} สำเร็จ: ${bulkRosterRows.length} คน${rooms.length ? ` (${rooms.slice(0, 6).join(', ')}${rooms.length > 6 ? '…' : ''})` : ''}`,
    'ok'
  );
  runBulkAutoMatch();
}

function resetBulkModal() {
  revokeBulkPhotoUrls();
  bulkRosterRows = [];
  bulkPhotos = [];
  bulkMatches = new Map();
  bulkCategory = 'student';
  bulkImporting = false;
  $$('#bulkCatSeg button').forEach((b) => b.classList.toggle('active', b.dataset.cat === 'student'));
  if ($('#bulkText')) $('#bulkText').value = '';
  if ($('#bulkDefaultRoom')) $('#bulkDefaultRoom').value = '';
  if ($('#bulkDriveUrl')) $('#bulkDriveUrl').value = '';
  if ($('#bulkMatchMode')) $('#bulkMatchMode').value = 'auto';
  setBulkStatus('#bulkRosterStatus', 'ยังไม่ได้เลือกไฟล์รายชื่อ');
  setBulkStatus('#bulkPhotoStatus', 'ยังไม่ได้เพิ่มรูปภาพ (นำเข้าเฉพาะรายชื่อก่อนแล้วค่อยเพิ่มรูปทีหลังก็ได้)');
  $('#btnBulkClearPhotos')?.classList.add('hidden');
  $('#bulkMatchWrap')?.classList.add('hidden');
  $('#bulkProgressWrap')?.classList.add('hidden');
  if ($('#btnSubmitBulk')) $('#btnSubmitBulk').disabled = false;
}

$('#btnBulkImport').addEventListener('click', () => {
  resetBulkModal();
  bulkDlg.showModal();
});
$('#btnCloseBulk').addEventListener('click', () => { if (!bulkImporting) { revokeBulkPhotoUrls(); bulkDlg.close(); } });
$('#btnCancelBulk').addEventListener('click', () => { if (!bulkImporting) { revokeBulkPhotoUrls(); bulkDlg.close(); } });

$$('#bulkCatSeg button').forEach((b) => b.addEventListener('click', () => {
  bulkCategory = b.dataset.cat === 'staff' ? 'staff' : 'student';
  $$('#bulkCatSeg button').forEach((x) => x.classList.toggle('active', x === b));
  if ($('#bulkDefaultRoom')) {
    $('#bulkDefaultRoom').placeholder = bulkCategory === 'staff'
      ? 'กลุ่มงานเริ่มต้น (เช่น ครู / วิทย์-คณิต)'
      : 'ห้องเริ่มต้น (ถ้าในไฟล์ไม่มี เช่น ม.4/1)';
  }
  if ($('#bulkText')?.value.trim()) updateBulkFromText();
}));

$('#bulkText').addEventListener('input', updateBulkFromText);
$('#bulkDefaultRoom')?.addEventListener('change', () => {
  const def = $('#bulkDefaultRoom').value.trim();
  if (!def || !bulkRosterRows.length) return;
  const norm = bulkCategory === 'staff' ? (isStaffRoom(def) ? def : `ครู / ${def}`) : normalizeRoom(def);
  for (const r of bulkRosterRows) {
    if (!r.room) r.room = norm;
  }
  runBulkAutoMatch();
});
$('#bulkMatchMode')?.addEventListener('change', runBulkAutoMatch);

$('#bulkCsvFile').addEventListener('change', async (e) => {
  const files = e.target.files;
  await handleRosterFiles(files);
  e.target.value = '';
});
$('#bulkPhotoFiles')?.addEventListener('change', async (e) => {
  const entries = [...(e.target.files || [])].map((f) => ({ file: f, path: f.webkitRelativePath || f.name }));
  await addPhotoEntries(entries);
  e.target.value = '';
});
$('#bulkPhotoFolder')?.addEventListener('change', async (e) => {
  const entries = [...(e.target.files || [])].map((f) => ({ file: f, path: f.webkitRelativePath || f.name }));
  await addPhotoEntries(entries);
  e.target.value = '';
});
$('#btnBulkClearPhotos')?.addEventListener('click', () => {
  revokeBulkPhotoUrls();
  bulkPhotos = [];
  setBulkStatus('#bulkPhotoStatus', 'ล้างรูปภาพแล้ว');
  $('#btnBulkClearPhotos')?.classList.add('hidden');
  runBulkAutoMatch();
});
$('#btnBulkLoadDrive')?.addEventListener('click', loadPhotosFromGoogleDrive);

function bindDropZone(zoneEl, onDropTransfer) {
  if (!zoneEl) return;
  ['dragenter', 'dragover'].forEach((ev) => zoneEl.addEventListener(ev, (e) => {
    e.preventDefault();
    e.stopPropagation();
    zoneEl.classList.add('dragover');
  }));
  ['dragleave', 'drop'].forEach((ev) => zoneEl.addEventListener(ev, (e) => {
    e.preventDefault();
    e.stopPropagation();
    zoneEl.classList.remove('dragover');
  }));
  zoneEl.addEventListener('drop', async (e) => {
    await onDropTransfer(e.dataTransfer);
  });
}

bindDropZone($('#bulkRosterDrop'), async (dt) => {
  const entries = await collectFilesFromDataTransfer(dt);
  const rosterFiles = entries.map((x) => x.file).filter((f) => /\.(xlsx|xls|csv|txt)$/i.test(f.name));
  const photoEntries = entries.filter((x) => /\.(jpg|jpeg|png|webp|bmp|zip)$/i.test(x.file.name));
  if (rosterFiles.length) await handleRosterFiles(rosterFiles);
  if (photoEntries.length) await addPhotoEntries(photoEntries);
});

bindDropZone($('#bulkPhotoDrop'), async (dt) => {
  const entries = await collectFilesFromDataTransfer(dt);
  const rosterFiles = entries.map((x) => x.file).filter((f) => /\.(xlsx|xls|csv|txt)$/i.test(f.name));
  const photoEntries = entries.filter((x) => /\.(jpg|jpeg|png|webp|bmp|zip)$/i.test(x.file.name));
  if (photoEntries.length) await addPhotoEntries(photoEntries);
  if (rosterFiles.length) await handleRosterFiles(rosterFiles);
});

async function loadBulkPhotoImage(photo) {
  let srcUrl = photo.previewUrl;
  if (photo.source === 'drive' && photo.driveId) {
    const res = await fetch(`${LOCKED_SYNC_URL}?action=driveFile&fileId=${encodeURIComponent(photo.driveId)}`, { cache: 'no-store' });
    const data = await res.json();
    if (!data?.ok || !data?.dataUrl) throw new Error(data?.error || 'Drive image fetch failed');
    srcUrl = data.dataUrl;
  }
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = srcUrl; });
  return img;
}

function makeFallbackThumb(img) {
  const tc = document.createElement('canvas');
  tc.width = 160; tc.height = 160;
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  const sx = (img.naturalWidth - s) / 2;
  const sy = (img.naturalHeight - s) / 2;
  tc.getContext('2d').drawImage(img, sx, sy, s, s, 0, 0, 160, 160);
  return tc.toDataURL('image/jpeg', 0.78);
}

$('#bulkForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (bulkImporting) return;
  if (!bulkRosterRows.length && $('#bulkText')?.value.trim()) updateBulkFromText();
  if (!bulkRosterRows.length) { toast('กรุณาลากไฟล์ Excel/CSV หรือวางรายชื่อก่อน', 'bad'); return; }

  bulkImporting = true;
  const submitBtn = $('#btnSubmitBulk');
  if (submitBtn) submitBtn.disabled = true;
  const progWrap = $('#bulkProgressWrap');
  const progText = $('#bulkProgressText');
  const progPct = $('#bulkProgressPct');
  const progBar = $('#bulkProgressBar');
  progWrap?.classList.remove('hidden');

  const total = bulkRosterRows.length;
  const matchedTotal = bulkRosterRows.filter((r) => bulkMatches.has(r._key)).length;
  let faceOk = 0;
  let faceSkip = 0;

  if (matchedTotal > 0) {
    if (progText) progText.textContent = 'กำลังเตรียมโมเดลวิเคราะห์ใบหน้า 106 จุด…';
    try { await preloadModels(); } catch {}
  }

  const custom = getCustomStudents();
  for (let i = 0; i < total; i++) {
    const r = bulkRosterRows[i];
    const pct = Math.round(((i + 1) / total) * 100);
    if (progText) progText.textContent = `กำลังนำเข้า (${i + 1}/${total}): ${r.name}`;
    if (progPct) progPct.textContent = `${pct}%`;
    if (progBar) progBar.style.width = `${pct}%`;

    const prev = byCode.get(r.code) || {};
    let photo = persistPhotoOf(prev);
    let d = serializeVecsQ16(prev.d);
    let w = serializeVecsQ16(prev.w);
    let u = serializeVecsQ16(prev.u);
    let g = Array.isArray(prev.g) ? [...prev.g] : null;

    const ph = bulkMatches.get(r._key);
    if (ph) {
      try {
        const img = await loadBulkPhotoImage(ph);
        let res = null;
        try {
          res = await extractFaceFromSource(img, img.naturalWidth, img.naturalHeight);
        } catch { res = null; }
        if (res) {
          d = [res.descriptor];
          if (res.wideDescriptor) w = [res.wideDescriptor];
          if (res.upperDescriptor) u = [res.upperDescriptor];
          if (res.geo) g = res.geo;
          photo = res.photo;
          faceOk++;
        } else {
          photo = makeFallbackThumb(img);
          faceSkip++;
        }
      } catch (err) {
        console.warn('Bulk photo error:', ph.name, err);
        faceSkip++;
      }
    }

    const rec = {
      code: r.code,
      name: r.name,
      room: r.room || prev.room || (bulkCategory === 'staff' ? STAFF_CATEGORY : ''),
      no: bulkCategory === 'staff' ? '' : (r.no || prev.no || ''),
      advisor: r.advisor || prev.advisor || '',
      allergy: prev.allergy || '',
      chronic: prev.chronic || '',
      phone: prev.phone || '',
      photo,
      d,
      w,
      u,
      g,
      custom: true,
    };
    custom[r.code] = rec;
    enqueue({ action: 'upsertStudent', ...rec });
    if (i % 4 === 3) await new Promise((res) => setTimeout(res, 0));
  }

  setCustomStudents(custom);
  rebuildStudentIndex();
  bulkImporting = false;
  if (submitBtn) submitBtn.disabled = false;
  revokeBulkPhotoUrls();
  bulkDlg.close();
  renderAdminStudents();
  const faceSummary = matchedTotal > 0
    ? ` · วิเคราะห์ใบหน้าสำเร็จ ${faceOk}/${matchedTotal} รูป${faceSkip ? ` (ข้าม ${faceSkip})` : ''}`
    : '';
  toast(`นำเข้าข้อมูล ${total} คนเรียบร้อย${faceSummary}`, 'ok');
});

/* ---- Student Add/Edit + Live Face Enrollment Modal ---- */
const stDlg = $('#studentModal');
let enrollEditingCode = null;
let enrollDescriptors = [];
let enrollWideDescriptors = [];
let enrollUpperDescriptors = [];
let enrollGeo = null;
let enrollPhotoData = '';
let enrollStream = null;
let enrollLoopId = null;

function stopEnrollCamera() {
  cancelAnimationFrame(enrollLoopId);
  enrollLoopId = null;
  if (enrollStream) {
    enrollStream.getTracks().forEach((t) => t.stop());
    enrollStream = null;
  }
  $('#enrollVideo').srcObject = null;
  $('#enrollVideo').classList.add('hidden');
  $('#enrollOverlay').classList.add('hidden');
  $('#enrollPhoto').classList.remove('hidden');
  $('#btnEnrollSnap').classList.add('hidden');
  $('#btnEnrollCam').innerHTML = '<svg class="ic"><use href="#i-camera"/></svg>เปิดกล้องเก็บใบหน้า';
}

function updateEnrollUI() {
  $('#enrollPhoto').src = enrollPhotoData || AVATAR_FALLBACK;
  const tags = [];
  if (enrollWideDescriptors.length) tags.push('เต็มหน้า+แนวหู');
  if (enrollUpperDescriptors.length) tags.push('รองรับยิ้ม/แมสก์/บาดเจ็บ');
  $('#enrollCount').textContent = enrollDescriptors.length
    ? `มีตัวอย่างใบหน้าแล้ว ${enrollDescriptors.length} มุม${tags.length ? ' · ' + tags.join(' + ') : ''}`
    : 'ยังไม่มีตัวอย่างใบหน้า';
  $('#btnEnrollClearFaces').classList.toggle('hidden', enrollDescriptors.length === 0);
}

const KNOWN_PREFIXES = NAME_PREFIXES;
const STUDENT_PREFIXES = ['นาย', 'นางสาว', 'เด็กชาย', 'เด็กหญิง'];
const STAFF_PREFIXES = ['นาย', 'นางสาว', 'นาง', 'ว่าที่ ร.ต.', 'ว่าที่ ร.ต.หญิง', 'ครู', 'Miss'];
const STUDENT_ROOM_CHIPS = ['ม.1/', 'ม.2/', 'ม.3/', 'ม.4/', 'ม.5/', 'ม.6/'];
const STAFF_DEPT_CHIPS = STAFF_ROOM_ORDER;

function splitName(fullName) {
  const txt = String(fullName || '').trim();
  for (const p of KNOWN_PREFIXES) {
    if (txt.startsWith(p)) {
      const rest = txt.slice(p.length).trim();
      const parts = rest.split(/\s+/);
      return { prefix: p, first: parts[0] || '', last: parts.slice(1).join(' '), body: rest };
    }
  }
  const parts = txt.split(/\s+/);
  return { prefix: '', first: parts[0] || '', last: parts.slice(1).join(' '), body: txt };
}

function nextAutoPersonCode(isStaff) {
  const pref = isStaff ? 'T' : 'S';
  const rx = new RegExp(`^${pref}(\\d+)$`, 'i');
  let maxN = 0;
  for (const s of students) {
    const m = String(s.code || '').match(rx);
    if (m) maxN = Math.max(maxN, Number(m[1]));
  }
  let n = maxN + 1;
  while (byCode.has(`${pref}${String(n).padStart(3, '0')}`)) n++;
  return `${pref}${String(n).padStart(3, '0')}`;
}

function renderEnrollQuickChips(isStaff) {
  const pList = isStaff ? STAFF_PREFIXES : STUDENT_PREFIXES;
  let curP = $('#sfPrefix').value;
  if (!pList.includes(curP)) {
    curP = pList[0];
    $('#sfPrefix').value = curP;
  }
  const pBox = $('#sfPrefixChips');
  if (pBox) {
    pBox.innerHTML = pList.map((p) => `<button type="button" class="${p === curP ? 'on' : ''}" data-pref="${esc(p)}">${esc(p)}</button>`).join('');
    $$('[data-pref]', pBox).forEach((b) => b.addEventListener('click', () => {
      $('#sfPrefix').value = b.dataset.pref;
      $$('[data-pref]', pBox).forEach((x) => x.classList.toggle('on', x === b));
      $('#sfFullName')?.focus();
    }));
  }

  const rList = isStaff ? STAFF_DEPT_CHIPS : STUDENT_ROOM_CHIPS;
  const rBox = $('#sfRoomChips');
  if (rBox) {
    const curRoom = $('#sfRoom').value.trim();
    rBox.innerHTML = rList.map((rm) => {
      const on = isStaff ? curRoom === rm : curRoom.startsWith(rm);
      return `<button type="button" class="${on ? 'on' : ''}" data-rm="${esc(rm)}">${esc(rm)}</button>`;
    }).join('');
    $$('[data-rm]', rBox).forEach((b) => b.addEventListener('click', () => {
      const val = b.dataset.rm;
      $('#sfRoom').value = val;
      $$('[data-rm]', rBox).forEach((x) => x.classList.toggle('on', x === b));
      if (!isStaff) {
        $('#sfRoom').focus();
        try { $('#sfRoom').setSelectionRange(val.length, val.length); } catch {}
      }
    }));
  }
}

function applyPersonCategoryUI(cat, isNew = false) {
  const isStaff = cat === 'staff';
  $('#sfCategory').value = isStaff ? 'staff' : 'student';
  $$('#sfCatSeg button').forEach((b) => b.classList.toggle('active', b.dataset.cat === (isStaff ? 'staff' : 'student')));
  if ($('#sfCodeLabel')) {
    $('#sfCodeLabel').textContent = isStaff
      ? 'รหัสครู / บุคลากร (เว้นว่างสร้างอัตโนมัติ)'
      : 'เลขประจำตัวนักเรียน (เว้นว่างสร้างอัตโนมัติ)';
  }
  $('#sfCode').required = false;
  $('#sfCode').placeholder = isStaff ? 'เช่น T001 (ไม่รู้เว้นว่างได้)' : 'เช่น 15999 (ไม่รู้เว้นว่างได้)';
  if ($('#sfRoomLabel')) $('#sfRoomLabel').textContent = isStaff ? 'ประเภท / กลุ่มสาระ *' : 'ชั้น / ห้อง *';
  $('#sfRoom').placeholder = isStaff ? 'เลือกกลุ่มงานด้านบน หรือพิมพ์เอง' : 'แตะระดับชั้นด้านบนแล้วพิมพ์เลขห้อง เช่น ม.1/5';
  $('#sfNoField')?.classList.toggle('hidden', isStaff);
  if ($('#sfAdvisorLabel')) $('#sfAdvisorLabel').textContent = isStaff ? 'ตำแหน่ง / หน้าที่' : 'ครูที่ปรึกษา';
  if ($('#sfAdvisor')) $('#sfAdvisor').placeholder = isStaff ? 'เช่น ครูชำนาญการพิเศษ, เจ้าหน้าที่ธุรการ, พนักงานขับรถ' : 'ชื่อครูที่ปรึกษา (ถ้ามี)';
  if ($('#sfPhoneLabel')) $('#sfPhoneLabel').textContent = isStaff ? 'เบอร์ติดต่อส่วนตัว / ฉุกเฉิน' : 'เบอร์ติดต่อผู้ปกครอง / ฉุกเฉิน';
  if (isNew) {
    $('#studentModalTitle').textContent = isStaff ? 'เพิ่มครู / บุคลากรใหม่' : 'เพิ่มนักเรียนใหม่';
    if (isStaff && !$('#sfRoom').value.trim()) $('#sfRoom').value = STAFF_CATEGORY;
    if (!isStaff && isStaffRoom($('#sfRoom').value)) $('#sfRoom').value = '';
    if (isStaff && (!$('#sfFullName').value.trim() || $('#sfPrefix').value === 'เด็กชาย' || $('#sfPrefix').value === 'เด็กหญิง')) $('#sfPrefix').value = 'นาย';
    if (!isStaff && !STUDENT_PREFIXES.includes($('#sfPrefix').value)) $('#sfPrefix').value = 'นาย';
  }
  renderEnrollQuickChips(isStaff);
}
$$('#sfCatSeg button').forEach((b) => b.addEventListener('click', () => {
  applyPersonCategoryUI(b.dataset.cat, !enrollEditingCode);
}));

// Smart full-name paste/typing: auto-detect Thai prefix (including shorthands ด.ช., ด.ญ., น.ส.)
const PREFIX_ALIASES = [['ด.ช.', 'เด็กชาย'], ['ด.ญ.', 'เด็กหญิง'], ['น.ส.', 'นางสาว'], ['อ.', 'ครู']];
$('#sfFullName')?.addEventListener('input', () => {
  const val = $('#sfFullName').value;
  const candidates = [...PREFIX_ALIASES, ...KNOWN_PREFIXES.map((p) => [p, p])];
  for (const [raw, canonical] of candidates) {
    if (val.startsWith(raw) && val.length > raw.length + 1) {
      const rest = val.slice(raw.length).replace(/^\s+/, '');
      if (rest) {
        $('#sfPrefix').value = canonical;
        $('#sfFullName').value = rest;
        const isStaff = $('#sfCategory').value === 'staff';
        renderEnrollQuickChips(isStaff);
      }
      break;
    }
  }
});

function openStudentModal(code, defaultCat = 'student', presetRoom = '') {
  stopEnrollCamera();
  enrollEditingCode = code;
  const s = code ? byCode.get(code) : null;
  const isStaff = s ? isStaffRoom(s.room) : defaultCat === 'staff';
  $('#studentModalTitle').textContent = s
    ? `แก้ไขข้อมูล${isStaff ? 'ครู/บุคลากร' : ''}: ${s.name}`
    : (isStaff ? 'เพิ่มครู / บุคลากรใหม่' : 'เพิ่มนักเรียนใหม่');
  $('#enrollMsg').textContent = '';

  if (s) {
    const nm = splitName(s.name);
    $('#sfCategory').value = isStaff ? 'staff' : 'student';
    $('#sfCode').value = s.code;
    $('#sfCode').readOnly = true;
    $('#sfPrefix').value = KNOWN_PREFIXES.includes(nm.prefix) ? nm.prefix : (isStaff ? 'ครู' : 'นาย');
    $('#sfFullName').value = nm.body || `${nm.first} ${nm.last}`.trim();
    $('#sfRoom').value = s.room;
    $('#sfNo').value = s.no || '';
    $('#sfAdvisor').value = s.advisor || '';
    $('#sfAllergy').value = s.allergy || '';
    $('#sfChronic').value = s.chronic || '';
    $('#sfPhone').value = s.phone || '';
    const hasMore = Boolean(s.no || s.advisor || s.allergy || s.chronic || s.phone);
    if ($('#sfMoreDetails')) $('#sfMoreDetails').open = hasMore;
    enrollDescriptors = serializeVecsQ16(s.d);
    enrollWideDescriptors = serializeVecsQ16(s.w);
    enrollUpperDescriptors = serializeVecsQ16(s.u);
    enrollGeo = s.g ? [...s.g] : null;
    enrollPhotoData = persistPhotoOf(s);
    $('#btnDeleteStudent').classList.remove('hidden');
    $('#btnSaveAddNext')?.classList.add('hidden');
  } else {
    $('#studentForm').reset();
    $('#sfCategory').value = isStaff ? 'staff' : 'student';
    $('#sfCode').readOnly = false;
    $('#sfPrefix').value = isStaff ? 'ครู' : 'นาย';
    $('#sfRoom').value = presetRoom || (isStaff ? STAFF_CATEGORY : '');
    if ($('#sfMoreDetails')) $('#sfMoreDetails').open = false;
    enrollDescriptors = [];
    enrollWideDescriptors = [];
    enrollUpperDescriptors = [];
    enrollGeo = null;
    enrollPhotoData = '';
    $('#btnDeleteStudent').classList.add('hidden');
    $('#btnSaveAddNext')?.classList.remove('hidden');
  }

  applyPersonCategoryUI(isStaff ? 'staff' : 'student', !s);
  updateEnrollUI();
  if (!stDlg.open) stDlg.showModal();
  if (!s) setTimeout(() => $('#sfFullName')?.focus(), 40);
}

function closeStudentModal() {
  stopEnrollCamera();
  stDlg.close();
}
$('#btnCloseStudentModal').addEventListener('click', closeStudentModal);
$('#btnCancelStudent').addEventListener('click', closeStudentModal);
stDlg.addEventListener('close', stopEnrollCamera);

$('#btnEnrollCam').addEventListener('click', async () => {
  if (enrollStream) {
    stopEnrollCamera();
    return;
  }
  $('#enrollMsg').textContent = 'กำลังเปิดกล้อง…';
  try {
    await preloadModels();
    enrollStream = await acquireCameraStream('user', 640, 480);
    const v = $('#enrollVideo');
    v.muted = true;
    v.playsInline = true;
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.srcObject = enrollStream;
    await v.play();
    await waitForVideoReady(v, 4000);
    $('#enrollPhoto').classList.add('hidden');
    v.classList.remove('hidden');
    $('#enrollOverlay').classList.remove('hidden');
    $('#btnEnrollSnap').classList.remove('hidden');
    $('#btnEnrollCam').innerHTML = '<svg class="ic"><use href="#i-x"/></svg>ปิดกล้อง';
    $('#enrollMsg').textContent = 'มองตรงที่กล้องแล้วกด "บันทึกมุมใบหน้านี้" (เก็บได้หลายมุมเพื่อความแม่นยำ)';
  } catch {
    $('#enrollMsg').textContent = 'ไม่สามารถเปิดกล้องได้ สามารถใช้ปุ่ม "เลือกรูปภาพ" แทนได้';
  }
});

async function extractFaceFromSource(sourceEl, srcW, srcH) {
  await preloadModels();
  const c = document.createElement('canvas');
  const maxDim = 480;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  c.width = Math.round(srcW * scale);
  c.height = Math.round(srcH * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(sourceEl, 0, 0, c.width, c.height);

  const det = await detectBestFaceOnCanvas(c, { forceDual: true, withExpr: false });
  if (!det) return null;

  const b = det.detection.box;
  let pts106 = null;
  try { pts106 = await detect106FromCanvas(c, b); } catch { pts106 = null; }
  const pts5 = pts106 ? get5Pts106(pts106) : get5PtsFrom68(det.landmarks);
  const pts3 = pts106 ? get3Pts106(pts106) : get3PtsFrom68(det.landmarks);

  const fullVec = await embedArcFaceFlipTTA(c, pts5, ARC_DST, false);
  if (!fullVec) return null;
  const wideVec = await embedArcFaceFlipTTA(c, pts5, ARC_WIDE, false);
  const upperVec = await embedArcFaceFlipTTA(c, pts3, ARC_DST_UPPER, true);

  const side = Math.max(b.width, b.height) * 1.45;
  const sx = Math.max(0, Math.min(c.width - side, b.x + b.width / 2 - side / 2));
  const sy = Math.max(0, Math.min(c.height - side, b.y + b.height / 2 - side / 2));
  const tc = document.createElement('canvas');
  tc.width = 180; tc.height = 180;
  tc.getContext('2d').drawImage(c, sx, sy, Math.min(side, c.width), Math.min(side, c.height), 0, 0, 180, 180);

  const geo = pts106 ? extractAnatomy106(pts106) : (analyzeFaceLandmarks(det.landmarks)?.geo || null);
  return {
    descriptor: encodeVecQ16(fullVec),
    wideDescriptor: wideVec ? encodeVecQ16(wideVec) : null,
    upperDescriptor: upperVec ? encodeVecQ16(upperVec) : null,
    geo,
    photo: tc.toDataURL('image/jpeg', 0.8),
  };
}

$('#btnEnrollSnap').addEventListener('click', async () => {
  const v = $('#enrollVideo');
  if (!v.videoWidth) return;
  $('#enrollMsg').textContent = 'กำลังวิเคราะห์โครงหน้า 106 จุด (ตา คิ้ว จมูก ปาก แนวหู)…';
  try {
    const res = await extractFaceFromSource(v, v.videoWidth, v.videoHeight);
    if (!res) {
      $('#enrollMsg').textContent = 'ไม่พบใบหน้าชัดเจน ลองหันหน้าตรงในที่สว่างแล้วกดอีกครั้ง';
      return;
    }
    if (enrollDescriptors.length >= 6) enrollDescriptors.shift();
    enrollDescriptors.push(res.descriptor);
    if (res.wideDescriptor) {
      if (enrollWideDescriptors.length >= 3) enrollWideDescriptors.shift();
      enrollWideDescriptors.push(res.wideDescriptor);
    }
    if (res.upperDescriptor) {
      if (enrollUpperDescriptors.length >= 3) enrollUpperDescriptors.shift();
      enrollUpperDescriptors.push(res.upperDescriptor);
    }
    if (res.geo) enrollGeo = res.geo;
    enrollPhotoData = res.photo;
    updateEnrollUI();
    feedback(true);
    $('#enrollMsg').textContent = `เก็บตัวอย่างใบหน้า 106 จุดสำเร็จ (รวม ${enrollDescriptors.length} มุม)`;
  } catch (e) {
    console.error(e);
    $('#enrollMsg').textContent = 'เกิดข้อผิดพลาดในการวิเคราะห์ใบหน้า';
  }
});

$('#enrollUpload').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  $('#enrollMsg').textContent = 'กำลังวิเคราะห์โครงหน้า 106 จุดจากรูปภาพ…';
  try {
    const url = URL.createObjectURL(file);
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const res = await extractFaceFromSource(img, img.naturalWidth, img.naturalHeight);
    URL.revokeObjectURL(url);
    if (!res) {
      $('#enrollMsg').textContent = 'ไม่พบใบหน้าในรูปนี้ กรุณาใช้รูปหน้าตรงที่ชัดเจน';
      return;
    }
    if (enrollDescriptors.length >= 6) enrollDescriptors.shift();
    enrollDescriptors.push(res.descriptor);
    if (res.wideDescriptor) {
      if (enrollWideDescriptors.length >= 3) enrollWideDescriptors.shift();
      enrollWideDescriptors.push(res.wideDescriptor);
    }
    if (res.upperDescriptor) {
      if (enrollUpperDescriptors.length >= 3) enrollUpperDescriptors.shift();
      enrollUpperDescriptors.push(res.upperDescriptor);
    }
    if (res.geo) enrollGeo = res.geo;
    enrollPhotoData = res.photo;
    updateEnrollUI();
    $('#enrollMsg').textContent = `วิเคราะห์ใบหน้า 106 จุดจากรูปสำเร็จ (รวม ${enrollDescriptors.length} มุม)`;
  } catch (err) {
    console.error(err);
    $('#enrollMsg').textContent = 'ไม่สามารถอ่านไฟล์รูปภาพนี้ได้';
  }
});

$('#btnEnrollClearFaces').addEventListener('click', () => {
  enrollDescriptors = [];
  enrollWideDescriptors = [];
  enrollUpperDescriptors = [];
  enrollGeo = null;
  updateEnrollUI();
  $('#enrollMsg').textContent = 'ล้างตัวอย่างใบหน้าแล้ว';
});

function savePersonFromModal(addNext = false) {
  const isStaff = $('#sfCategory')?.value === 'staff';
  let code = $('#sfCode').value.trim();
  const rawName = $('#sfFullName').value.trim().replace(/\s+/g, ' ');
  let room = $('#sfRoom').value.trim();
  if (!code) code = nextAutoPersonCode(isStaff);
  if (isStaff && !room) room = STAFF_CATEGORY;
  if (isStaff && !isStaffRoom(room)) room = `ครู / ${room}`;
  if (!rawName || !room) {
    toast('กรุณากรอกชื่อ-นามสกุล และชั้นเรียน/ตำแหน่งให้ครบ', 'bad');
    return;
  }
  if (!enrollEditingCode && byCode.has(code)) {
    toast(`มีรหัส ${code} อยู่ในระบบแล้ว`, 'bad');
    return;
  }

  const pref = $('#sfPrefix').value;
  const hasPref = KNOWN_PREFIXES.some((p) => rawName.startsWith(p));
  const needsSpace = pref.endsWith('.') || /^[A-Za-z]+$/.test(pref);
  const fullName = hasPref ? rawName : `${pref}${needsSpace ? ' ' : ''}${rawName}`.trim();
  const finalRoom = isStaff ? room : normalizeRoom(room);
  const record = {
    code,
    name: fullName,
    room: finalRoom,
    no: isStaff ? '' : ($('#sfNo').value ? Number($('#sfNo').value) : ''),
    advisor: $('#sfAdvisor').value.trim(),
    allergy: $('#sfAllergy').value.trim(),
    chronic: $('#sfChronic').value.trim(),
    phone: $('#sfPhone').value.trim(),
    photo: enrollPhotoData,
    d: enrollDescriptors,
    w: enrollWideDescriptors,
    u: enrollUpperDescriptors,
    g: enrollGeo,
    custom: true,
  };

  const custom = getCustomStudents();
  custom[code] = record;
  setCustomStudents(custom);
  rebuildStudentIndex();
  enqueue({ action: 'upsertStudent', ...record });
  renderAdminStudents();
  toast(`บันทึกข้อมูล ${record.name} (${code}) เรียบร้อย พร้อมใช้สแกนทันที`, 'ok');

  if (addNext) {
    const keepCat = isStaff ? 'staff' : 'student';
    openStudentModal(null, keepCat, finalRoom);
  } else {
    closeStudentModal();
  }
}

$('#studentForm').addEventListener('submit', (e) => {
  e.preventDefault();
  savePersonFromModal(false);
});
$('#btnSaveAddNext')?.addEventListener('click', () => savePersonFromModal(true));

$('#btnDeleteStudent').addEventListener('click', () => {
  if (!enrollEditingCode) return;
  const s = byCode.get(enrollEditingCode);
  if (!confirm(`ยืนยันการลบข้อมูลของ ${s?.name || enrollEditingCode} ออกจากระบบ?`)) return;
  const custom = getCustomStudents();
  const isBase = baseStudents.some((x) => String(x.code) === enrollEditingCode);
  if (isBase) custom[enrollEditingCode] = { _deleted: true };
  else delete custom[enrollEditingCode];
  setCustomStudents(custom);
  rebuildStudentIndex();
  enqueue({ action: 'deleteStudent', code: enrollEditingCode });
  closeStudentModal();
  renderAdminStudents();
  toast('ลบข้อมูลนักเรียนเรียบร้อย', 'ok');
});

/* ---- Admin Tab 2: Clinic Config (Beds, Symptoms, Meds, Supplies) ---- */
function renderAdminClinic() {
  $('#cfgBeds').value = cfg.beds;
  $('#adminSymptoms').innerHTML = cfg.symptoms.map((s, idx) => `
    <span class="ed-tag">${esc(s)}<button type="button" data-del-sym="${idx}" aria-label="ลบ"><svg class="ic"><use href="#i-x"/></svg></button></span>`).join('');
  $('#adminMeds').innerHTML = cfg.meds.map((m, idx) => `
    <span class="ed-tag">${esc(m)}<button type="button" data-del-med="${idx}" aria-label="ลบ"><svg class="ic"><use href="#i-x"/></svg></button></span>`).join('');
  if ($('#adminSupplies')) {
    $('#adminSupplies').innerHTML = cfg.supplies.map((p, idx) => `
      <span class="ed-tag">${esc(p)}<button type="button" data-del-sup="${idx}" aria-label="ลบ"><svg class="ic"><use href="#i-x"/></svg></button></span>`).join('');
  }

  $$('[data-del-sym]').forEach((b) => b.addEventListener('click', () => {
    cfg.symptoms.splice(+b.dataset.delSym, 1);
    saveCfg(); renderAdminClinic(); renderDynamicChips(); syncSettingsToSheets();
  }));
  $$('[data-del-med]').forEach((b) => b.addEventListener('click', () => {
    cfg.meds.splice(+b.dataset.delMed, 1);
    saveCfg(); renderAdminClinic(); renderDynamicChips(); syncSettingsToSheets();
  }));
  $$('[data-del-sup]').forEach((b) => b.addEventListener('click', () => {
    cfg.supplies.splice(+b.dataset.delSup, 1);
    saveCfg(); renderAdminClinic(); renderDynamicChips(); syncSettingsToSheets();
  }));
}

$('#btnSaveBeds').addEventListener('click', () => {
  const n = Math.max(1, Math.min(20, parseInt($('#cfgBeds').value, 10) || 6));
  cfg.beds = n;
  saveCfg();
  renderRest();
  renderBedPicker();
  syncSettingsToSheets();
  toast(`บันทึกจำนวนเตียงเป็น ${n} เตียงแล้ว`, 'ok');
});

$('#addSymptomForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const val = $('#newSymptom').value.trim();
  if (!val || cfg.symptoms.includes(val)) return;
  cfg.symptoms.push(val);
  $('#newSymptom').value = '';
  saveCfg(); renderAdminClinic(); renderDynamicChips(); syncSettingsToSheets();
});

$('#addMedForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const val = $('#newMed').value.trim();
  if (!val || cfg.meds.includes(val)) return;
  cfg.meds.push(val);
  $('#newMed').value = '';
  saveCfg(); renderAdminClinic(); renderDynamicChips(); syncSettingsToSheets();
});

$('#addSupplyForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const val = $('#newSupply').value.trim();
  if (!val || cfg.supplies.includes(val)) return;
  cfg.supplies.push(val);
  $('#newSupply').value = '';
  saveCfg(); renderAdminClinic(); renderDynamicChips(); syncSettingsToSheets();
});

/* ---- Admin Tab 3: Teacher / Admin & Student Kiosk Accounts ---- */
function renderAdminAccounts() {
  $('#studentAccUserLabel').textContent = cfg.studentUser || DEFAULT_STUDENT_USER;
  $('#studentAccPassLabel').textContent = cfg.studentPass || DEFAULT_STUDENT_PASS;

  const list = getAccounts();
  $('#adminAccountList').innerHTML = list.map((a) => {
    const active = cfg.staff === a.name;
    return `
      <div class="acc-row ${active ? 'active-acc' : ''}">
        <div>
          <b>${esc(a.name)}</b>
          <span class="tag ${a.role === 'admin' ? 'pri' : a.role === 'volunteer' ? 'info' : ''}" style="margin-left:6px">${esc(roleLabel(a.role))}</span>
          ${active ? '<span class="tag ok" style="margin-left:4px">ผู้บันทึกปัจจุบัน</span>' : ''}
          <div class="muted sm" style="margin-top:2px">ชื่อผู้ใช้ล็อกอิน: <code>${esc(a.username)}</code></div>
        </div>
        <div class="row-btns" style="margin:0">
          ${!active ? `<button type="button" class="btn xs" data-use-acc="${esc(a.id)}">ใช้เป็นผู้บันทึก</button>` : ''}
          <button type="button" class="btn xs" data-pin-acc="${esc(a.id)}">เปลี่ยนรหัส</button>
          ${list.length > 1 ? `<button type="button" class="btn xs ghost danger" data-del-acc="${esc(a.id)}">ลบ</button>` : ''}
        </div>
      </div>`;
  }).join('');

  $$('[data-use-acc]').forEach((b) => b.addEventListener('click', () => {
    const a = getAccounts().find((x) => x.id === b.dataset.useAcc);
    if (!a) return;
    cfg.staff = a.name; saveCfg(); updateStaffChip(); renderAdminAccounts();
    toast(`สลับผู้บันทึกเป็น ${a.name}`, 'ok');
  }));
  $$('[data-pin-acc]').forEach((b) => b.addEventListener('click', () => {
    const listNow = getAccounts();
    const a = listNow.find((x) => x.id === b.dataset.pinAcc);
    if (!a) return;
    const np = prompt(`ตั้งรหัสผ่านใหม่สำหรับ ${a.name} (${a.username}) ความยาว 4–16 ตัว:`);
    if (!np) return;
    const clean = np.trim();
    if (clean.length < 4 || clean.length > 16) { toast('รหัสผ่านต้องมีความยาว 4–16 ตัวอักษรหรือตัวเลข', 'bad'); return; }
    a.pin = clean;
    setAccounts(listNow);
    syncSettingsToSheets();
    toast(`เปลี่ยนรหัสผ่านของ ${a.name} เรียบร้อย`, 'ok');
  }));
  $$('[data-del-acc]').forEach((b) => b.addEventListener('click', () => {
    const listNow = getAccounts();
    const target = listNow.find((x) => x.id === b.dataset.delAcc);
    const adminsLeft = listNow.filter((x) => x.role === 'admin' && x.id !== b.dataset.delAcc).length;
    if (target?.role === 'admin' && adminsLeft === 0) {
      toast('ต้องมีบัญชีคุณครูแอดมินอย่างน้อย 1 บัญชีในระบบ', 'bad');
      return;
    }
    setAccounts(listNow.filter((x) => x.id !== b.dataset.delAcc));
    renderAdminAccounts();
    syncSettingsToSheets();
    toast('ลบบัญชีเรียบร้อย', 'ok');
  }));
}

$('#btnEditStudentPass').addEventListener('click', () => {
  const np = prompt(`ตั้งรหัสผ่านใหม่สำหรับบัญชี "${cfg.studentUser || DEFAULT_STUDENT_USER}" (4–16 ตัวอักษร/ตัวเลข):`, cfg.studentPass || DEFAULT_STUDENT_PASS);
  if (!np) return;
  const clean = np.trim();
  if (clean.length < 4 || clean.length > 16) {
    toast('รหัสผ่านต้องมีความยาว 4–16 ตัวอักษรหรือตัวเลข', 'bad');
    return;
  }
  cfg.studentPass = clean;
  saveCfg();
  renderAdminAccounts();
  syncSettingsToSheets();
  toast('อัปเดตรหัสผ่านบัญชีนักเรียนเรียบร้อย', 'ok');
});

$('#addAccountForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const username = $('#accUser').value.trim();
  const name = $('#accName').value.trim();
  const role = $('#accRole').value;
  const pin = $('#accPin').value.trim();
  if (!username || !name || pin.length < 4 || pin.length > 16) {
    toast('กรุณากรอกชื่อผู้ใช้ ชื่อแสดงผล และรหัสผ่าน 4–16 ตัว', 'bad');
    return;
  }
  if (username === (cfg.studentUser || DEFAULT_STUDENT_USER)) {
    toast('ชื่อผู้ใช้นี้สงวนไว้สำหรับบัญชีนักเรียน กรุณาใช้ชื่ออื่น', 'bad');
    return;
  }
  const list = getAccounts();
  if (list.some((x) => String(x.username || '').toLowerCase() === username.toLowerCase())) {
    toast(`มีชื่อผู้ใช้ "${username}" อยู่ในระบบแล้ว`, 'bad');
    return;
  }
  list.push({ id: `acc-${Date.now().toString(36)}`, username, name, role, pin });
  setAccounts(list);
  $('#addAccountForm').reset();
  renderAdminAccounts();
  syncSettingsToSheets();
  toast(`สร้างบัญชีคุณครู ${name} (${username}) เรียบร้อย`, 'ok');
});

/* ---- Admin Tab 4: System & Google Sheets ---- */
function renderAdminSystem() {
  $('#cfgUrl').value = cfg.url;
  $('#cfgThr').value = cfg.thr;
  $('#thrVal').textContent = Number(cfg.thr).toFixed(2);
  $('#cfgHighAcc').checked = Boolean(cfg.highAcc);
  $('#cfgAutoLearn').checked = Boolean(cfg.autoLearn);
  $('#cfgLandmarks').checked = Boolean(cfg.landmarks);
  $('#cfgSound').checked = Boolean(cfg.sound);
  $('#cfgLite').checked = Boolean(cfg.lite);
  $('#testMsg').textContent = '';
}

$('#cfgThr').addEventListener('input', () => {
  cfg.thr = +$('#cfgThr').value;
  $('#thrVal').textContent = cfg.thr.toFixed(2);
  saveCfg();
});
$('#cfgHighAcc').addEventListener('change', () => { cfg.highAcc = $('#cfgHighAcc').checked; saveCfg(); });
$('#cfgAutoLearn').addEventListener('change', () => { cfg.autoLearn = $('#cfgAutoLearn').checked; saveCfg(); });
$('#cfgLandmarks').addEventListener('change', () => {
  cfg.landmarks = $('#cfgLandmarks').checked;
  $('#btnToggleLandmarks').classList.toggle('on', cfg.landmarks);
  saveCfg();
});
$('#cfgSound').addEventListener('change', () => { cfg.sound = $('#cfgSound').checked; saveCfg(); });
$('#cfgLite').addEventListener('change', async () => {
  cfg.lite = $('#cfgLite').checked; saveCfg();
  if (cameraReady) { try { await startCamera(); } catch { /* ignore */ } }
});

$('#btnCopySyncLink')?.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(getShareWebUrl());
    toast('คัดลอกลิงก์เว็บไซต์แล้ว — เปิดบนมือถือหรือคอมทุกเครื่องจะเชื่อม Google Sheets เดียวกันทันที', 'ok');
  } catch {
    toast('คัดลอกไม่สำเร็จ — สามารถเปิด QR Code ให้มือถือสแกนแทนได้', 'bad');
  }
});

$('#btnTest')?.addEventListener('click', async () => {
  const m = $('#testMsg');
  m.className = 'msg ok'; m.textContent = 'กำลังทดสอบการเชื่อมต่อ Google Sheets…';
  try {
    const j = await (await fetch(LOCKED_SYNC_URL, { cache: 'no-store' })).json();
    if (!j.ok) throw new Error();
    if (j.version) remoteScriptVersion = Number(j.version);
    m.className = 'msg ok';
    m.textContent = `เชื่อมต่อสำเร็จ: ${j.sheet}${j.version ? ` (v${j.version})` : ''}`;
  } catch {
    m.className = 'msg';
    m.textContent = 'เชื่อมต่อไม่ได้ โปรดตรวจสอบอินเทอร์เน็ตหรือสิทธิ์ Anyone ของ Apps Script';
  }
});

$('#btnPullSheets')?.addEventListener('click', () => {
  pullFromSheets(false);
});

$('#btnCopyGas')?.addEventListener('click', async () => {
  try {
    const code = await (await fetch('./apps-script/Code.gs')).text();
    await navigator.clipboard.writeText(code);
    toast('คัดลอกโค้ด Apps Script v4 แล้ว นำไปวางใน Google Sheets ได้เลย', 'ok');
  } catch {
    toast('ไม่สามารถคัดลอกอัตโนมัติได้ เปิดดูที่ไฟล์ apps-script/Code.gs', 'bad');
  }
});

$('#btnBackupJson').addEventListener('click', () => {
  const dump = {
    exportedAt: new Date().toISOString(),
    cfg,
    accounts: getAccounts(),
    customStudents: getCustomStudents(),
    records: getRecords(),
    open: getOpen(),
  };
  const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `backup-nurse-room-${dateStr()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('ดาวน์โหลดไฟล์สำรองเรียบร้อย', 'ok');
});

$('#importJsonFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const dump = JSON.parse(await file.text());
    if (dump.cfg) { Object.assign(cfg, dump.cfg, { url: LOCKED_SYNC_URL }); saveCfg(); }
    if (Array.isArray(dump.accounts)) setAccounts(dump.accounts);
    if (dump.customStudents) setCustomStudents(dump.customStudents);
    if (Array.isArray(dump.records)) saveRecords(dump.records);
    if (dump.open) setOpen(dump.open);
    rebuildStudentIndex();
    renderDynamicChips();
    renderRest();
    renderHistory();
    renderAdminView();
    toast('กู้คืนข้อมูลจากไฟล์สำรองเรียบร้อย', 'ok');
  } catch {
    toast('ไฟล์สำรองไม่ถูกต้อง', 'bad');
  }
});

$('#btnLogout').addEventListener('click', performLogout);

/* ============================================================================
 * OFFLINE QR CODE POSTER MODAL (Printable & Downloadable PNG)
 * ============================================================================ */
const qrDlg = $('#qrModal');
function getShareWebUrl() {
  const u = new URL(window.location.href);
  u.search = '';
  u.hash = '';
  return u.href;
}

async function renderQrPoster() {
  const qrLib = await getQrLib();
  const url = getShareWebUrl();
  $('#qrUrlInput').value = url;
  const showCreds = $('#qrShowCreds').checked;
  const stUser = cfg.studentUser || DEFAULT_STUDENT_USER;
  const stPass = cfg.studentPass || DEFAULT_STUDENT_PASS;

  const canvas = $('#qrCanvas');
  const W = 640;
  const H = showCreds ? 820 : 710;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Crisp white card background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // Subtle top header band
  ctx.fillStyle = '#0c5c54';
  ctx.fillRect(0, 0, W, 138);

  // Clean medical cross emblem in header
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  roundRectPath(ctx, 42, 34, 70, 70, 18);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(71, 50, 12, 38);
  ctx.fillRect(58, 63, 38, 12);

  // Header typography
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 32px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText('ห้องพยาบาล โรงเรียนนิคมวิทยา', 132, 66);
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.font = '500 20px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText('สแกน QR Code เพื่อเข้าใช้งานระบบสแกนหน้าเข้า-ออก', 132, 100);

  // Generate QR matrix (error correction M)
  const qr = qrLib(0, 'M');
  qr.addData(url);
  qr.make();
  const count = qr.getModuleCount();
  const quiet = 4;
  const qrBoxSize = 420;
  const cell = Math.floor(qrBoxSize / (count + quiet * 2));
  const actualSize = cell * (count + quiet * 2);
  const startX = Math.round((W - actualSize) / 2);
  const startY = 176;

  // Frame around QR
  ctx.fillStyle = '#f4f8f7';
  roundRectPath(ctx, startX - 18, startY - 18, actualSize + 36, actualSize + 36, 24);
  ctx.fill();
  ctx.strokeStyle = '#cde0dc';
  ctx.lineWidth = 2;
  ctx.stroke();

  // White quiet zone + dark QR modules
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(startX, startY, actualSize, actualSize);
  ctx.fillStyle = '#0f172a';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        ctx.fillRect(startX + (c + quiet) * cell, startY + (r + quiet) * cell, cell, cell);
      }
    }
  }

  // Clean URL caption
  ctx.textAlign = 'center';
  ctx.fillStyle = '#334155';
  ctx.font = '600 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  const displayUrl = url.length > 56 ? `${url.slice(0, 53)}…` : url;
  ctx.fillText(displayUrl, W / 2, startY + actualSize + 52);

  if (showCreds) {
    const boxY = startY + actualSize + 76;
    ctx.fillStyle = '#e7f5f3';
    roundRectPath(ctx, 56, boxY, W - 112, 108, 18);
    ctx.fill();
    ctx.strokeStyle = '#a7d7d0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#0c5c54';
    ctx.font = '700 22px "IBM Plex Sans Thai", sans-serif';
    ctx.fillText('สำหรับนักเรียน (โหมดสแกนหน้าเท่านั้น)', W / 2, boxY + 38);

    ctx.fillStyle = '#0f172a';
    ctx.font = '600 23px "IBM Plex Sans Thai", sans-serif';
    ctx.fillText(`ชื่อผู้ใช้: ${stUser}    ·    รหัสผ่าน: ${stPass}`, W / 2, boxY + 78);
  }
}

async function openQrModal() {
  if (!qrDlg.open) qrDlg.showModal();
  await renderQrPoster();
}

$('#btnTopQr').addEventListener('click', openQrModal);
$('#btnOpenQrAdmin').addEventListener('click', openQrModal);
$('#btnCloseQr').addEventListener('click', () => qrDlg.close());
$('#qrShowCreds').addEventListener('change', () => { renderQrPoster().catch(() => {}); });

$('#btnCopyQrUrl').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('#qrUrlInput').value);
    toast('คัดลอกลิงก์เว็บไซต์เรียบร้อย', 'ok');
  } catch {
    toast('คัดลอกไม่สำเร็จ', 'bad');
  }
});

$('#btnDownloadQr').addEventListener('click', async () => {
  await renderQrPoster();
  const a = document.createElement('a');
  a.href = $('#qrCanvas').toDataURL('image/png');
  a.download = 'qr-nurse-room-nikhomwit.png';
  a.click();
  toast('บันทึกรูป QR Code (.png) เรียบร้อย', 'ok');
});

$('#btnPrintQr').addEventListener('click', async () => {
  await renderQrPoster();
  window.print();
});

/* ============================================================================
 * UI POLISH MODULES (v39): Sliding Nav Pills, Skeletons, Success Card, Ctrl+K
 * ============================================================================ */
function renderSkeletonCards(n = 3) {
  return Array.from({ length: n }, () => `
    <div class="skel-card" aria-hidden="true">
      <div class="skel-av"></div>
      <div class="skel-lines">
        <div class="skel-line w60"></div>
        <div class="skel-line w85"></div>
      </div>
    </div>`).join('');
}

let sliderRaf = 0;
function updateNavSliders() {
  if (sliderRaf) cancelAnimationFrame(sliderRaf);
  sliderRaf = requestAnimationFrame(() => {
    sliderRaf = 0;
    const deskNav = $('.desk-nav');
    const deskSlider = $('#deskSlider');
    const deskActive = $('.desk-tab.active');
    if (deskNav && deskSlider && deskActive && deskNav.offsetWidth > 0) {
      deskSlider.style.width = `${deskActive.offsetWidth}px`;
      deskSlider.style.transform = `translate3d(${deskActive.offsetLeft}px, 0, 0)`;
      deskNav.classList.add('has-slider');
    }

    const tabbar = $('.tabbar');
    const tabSlider = $('#tabSlider');
    const tabActive = $('.tab.active');
    if (tabbar && tabSlider && tabActive && tabbar.offsetWidth > 0) {
      tabSlider.style.width = `${tabActive.offsetWidth}px`;
      tabSlider.style.transform = `translate3d(${tabActive.offsetLeft}px, 0, 0)`;
      tabbar.classList.add('has-slider');
    }
  });
}
window.addEventListener('resize', updateNavSliders);

// Check-in / Check-out Success Celebration Card
let successTimer = 0;
function hideSuccessCard() {
  const el = $('#successOverlay');
  if (!el) return;
  clearTimeout(successTimer);
  el.classList.remove('show');
  setTimeout(() => { if (!el.classList.contains('show')) el.classList.add('hidden'); }, 220);
}

function showSuccessCard({ photo, name, meta, title, badge, mode = 'in' }) {
  const el = $('#successOverlay');
  if (!el) return;
  clearTimeout(successTimer);
  $('#successPhoto').src = photo || AVATAR_FALLBACK;
  $('#successTitle').textContent = title || 'บันทึกสำเร็จ';
  $('#successName').textContent = censorName(name || '');
  $('#successMeta').textContent = meta || '';
  const badgeEl = $('#successBadge');
  badgeEl.textContent = badge || '';
  badgeEl.classList.toggle('hidden', !badge);
  el.dataset.mode = mode;

  // Replay SVG stroke animation cleanly
  const ring = $('#successRing');
  ring.classList.remove('play');
  el.classList.remove('hidden');
  void el.offsetWidth;
  el.classList.add('show');
  ring.classList.add('play');

  successTimer = setTimeout(hideSuccessCard, 1500);
}
$('#successOverlay')?.addEventListener('click', hideSuccessCard);

// Command Palette (Ctrl+K / Cmd+K / '/')
const cmdDlg = $('#cmdModal');
const cmdInput = $('#cmdInput');
const cmdList = $('#cmdList');
let cmdItems = [];
let cmdIdx = 0;

function openCmdPalette() {
  if (isStudentMode() || $('#app')?.classList.contains('hidden') || !cmdDlg) return;
  cmdInput.value = '';
  renderCmdPalette();
  if (!cmdDlg.open) cmdDlg.showModal();
  setTimeout(() => cmdInput.focus(), 20);
}

function closeCmdPalette() {
  if (cmdDlg?.open) cmdDlg.close();
}

function renderCmdPalette() {
  const q = cmdInput.value.trim().toLowerCase();
  const openMap = getOpen();
  const openByCode = new Map(Object.values(openMap).map((r) => [r.code, r]));
  const items = [];

  if (!q) {
    const activeList = Object.values(openMap).sort((a, b) => recChronoKey(a).localeCompare(recChronoKey(b)));
    if (activeList.length) {
      items.push({ kind: 'head', label: `อยู่ในห้องพยาบาลตอนนี้ (${activeList.length})` });
      for (const r of activeList.slice(0, 5)) {
        const s = byCode.get(r.code);
        items.push({
          kind: 'open',
          id: r.id,
          photo: avatarUrlOf(s),
          title: s?._masked || censorName(r.name),
          sub: `${r.room} · เข้า ${normalizeTime(r.timeIn)} น.${r.bed ? ` · ${r.bed}` : ''}`,
          badge: fmtDur(mins(r.startMs)),
        });
      }
    }
    items.push({ kind: 'head', label: 'คำสั่งด่วน' });
    items.push({ kind: 'act', act: 'scan', icon: 'i-scan', title: 'ไปหน้าสแกนใบหน้า', sub: 'เปิดกล้องและแผงบันทึกเข้า-ออก' });
    items.push({ kind: 'act', act: 'history', icon: 'i-list', title: 'ดูประวัติและสถิติห้องพยาบาล', sub: 'กราฟช่วงเวลา สัดส่วนระดับชั้น อาการและยา' });
    items.push({ kind: 'act', act: 'admin', icon: 'i-shield', title: 'เปิดระบบแอดมิน', sub: 'จัดการรายชื่อนักเรียน ใบหน้า ยา เวชภัณฑ์ และตั้งค่า' });
    items.push({ kind: 'act', act: 'sync', icon: 'i-refresh', title: 'ซิงก์ข้อมูลล่าสุดกับ Google Sheets', sub: 'อัปเดตข้อมูลเข้า-ออกจากทุกเครื่องทันที' });
    items.push({ kind: 'act', act: 'qr', icon: 'i-qr', title: 'เปิด QR Code เข้าเว็บไซต์', sub: 'บันทึกภาพหรือพิมพ์ป้ายแปะหน้าห้องพยาบาล' });
  } else {
    const hits = [];
    for (let i = 0; i < students.length && hits.length < 12; i++) {
      if (students[i]._q.includes(q)) hits.push(students[i]);
    }
    if (hits.length) {
      items.push({ kind: 'head', label: `นักเรียนที่พบ (${hits.length})` });
      for (const s of hits) {
        const occ = openByCode.get(s.code);
        items.push({
          kind: 'student',
          code: s.code,
          photo: avatarUrlOf(s),
          title: s._masked || censorName(s.name),
          sub: `รหัส ${s.code} · ${s.room}${s.no ? ` เลขที่ ${s.no}` : ''}`,
          badge: occ ? 'อยู่ในห้อง' : '',
        });
      }
    }
  }

  cmdItems = items.filter((x) => x.kind !== 'head');
  cmdIdx = 0;

  if (!cmdItems.length) {
    cmdList.innerHTML = '<div class="cmd-empty">ไม่พบรายชื่อนักเรียนที่ตรงกับคำค้น</div>';
    return;
  }

  let optIdx = -1;
  cmdList.innerHTML = items.map((it) => {
    if (it.kind === 'head') return `<div class="cmd-group">${esc(it.label)}</div>`;
    optIdx++;
    const actCls = optIdx === 0 ? 'active' : '';
    if (it.kind === 'act') {
      return `
        <button type="button" class="cmd-item ${actCls}" data-cmd-idx="${optIdx}" role="option">
          <span class="cmd-ic"><svg class="ic"><use href="#${it.icon}"/></svg></span>
          <div class="cmd-txt"><b>${esc(it.title)}</b><span>${esc(it.sub)}</span></div>
        </button>`;
    }
    return `
      <button type="button" class="cmd-item ${actCls}" data-cmd-idx="${optIdx}" role="option">
        <img src="${it.photo}" alt="" width="38" height="38" loading="lazy">
        <div class="cmd-txt"><b>${esc(it.title)}</b><span>${esc(it.sub)}</span></div>
        ${it.badge ? `<span class="tag info">${esc(it.badge)}</span>` : ''}
      </button>`;
  }).join('');

  $$('[data-cmd-idx]', cmdList).forEach((btn) => {
    btn.addEventListener('click', () => execCmdItem(Number(btn.dataset.cmdIdx)));
    btn.addEventListener('mouseenter', () => {
      cmdIdx = Number(btn.dataset.cmdIdx);
      syncCmdHighlight();
    });
  });
}

function syncCmdHighlight() {
  const btns = $$('[data-cmd-idx]', cmdList);
  btns.forEach((b, i) => b.classList.toggle('active', i === cmdIdx));
  btns[cmdIdx]?.scrollIntoView({ block: 'nearest' });
}

function execCmdItem(idx) {
  const it = cmdItems[idx];
  if (!it) return;
  closeCmdPalette();
  if (it.kind === 'student') {
    const s = byCode.get(it.code);
    if (!s) return;
    if (isMobileLayout()) switchMobileTab('scan');
    else switchDeskMode('home');
    selectStudent(s, { method: 'ค้นหาด่วน (Ctrl+K)' });
  } else if (it.kind === 'open') {
    openDetailModal(it.id);
  } else if (it.kind === 'act') {
    if (it.act === 'scan') {
      if (isMobileLayout()) switchMobileTab('scan');
      else switchDeskMode('home');
    } else if (it.act === 'history') {
      if (isMobileLayout()) switchMobileTab('history');
      else switchDeskMode('history');
    } else if (it.act === 'admin') {
      if (isMobileLayout()) switchMobileTab('admin');
      else switchDeskMode('admin');
    } else if (it.act === 'sync') {
      flushQueue();
      pullFromSheets(false);
    } else if (it.act === 'qr') {
      openQrModal();
    }
  }
}

cmdInput?.addEventListener('input', renderCmdPalette);
cmdInput?.addEventListener('keydown', (e) => {
  if (!cmdItems.length) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); cmdIdx = (cmdIdx + 1) % cmdItems.length; syncCmdHighlight(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); cmdIdx = (cmdIdx - 1 + cmdItems.length) % cmdItems.length; syncCmdHighlight(); }
  else if (e.key === 'Enter') { e.preventDefault(); execCmdItem(cmdIdx); }
});
$('#btnCmdHint')?.addEventListener('click', openCmdPalette);
$('#btnCloseCmd')?.addEventListener('click', closeCmdPalette);
cmdDlg?.addEventListener('click', (e) => { if (e.target === cmdDlg) closeCmdPalette(); });

document.addEventListener('keydown', (e) => {
  if (isStudentMode() || $('#app')?.classList.contains('hidden')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (cmdDlg?.open) closeCmdPalette();
    else openCmdPalette();
    return;
  }
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    if (tag !== 'input' && tag !== 'textarea' && tag !== 'select' && !cmdDlg?.open) {
      e.preventDefault();
      openCmdPalette();
    }
  }
});

