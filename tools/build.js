// Build encrypted face database v5 using InsightFace ArcFace 512-d (w600k_mbf.onnx).
// Extracts per student:
//  - d: 3 full-face 512-d ArcFace embeddings (original, mirrored, indoor-contrast) as compact base64 Int16
//  - u: 1 upper-face (lower-face neutralized) 512-d ArcFace embedding for smiling/talking/masked/injured patients
//  - g: 6 rigid upper-face cranial geometry ratios
// Usage: node build.js <PIN> <outDir>
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ort = require('onnxruntime-node');
const tf = require('@tensorflow/tfjs-node');
const faceapi = require('@vladmandic/face-api/dist/face-api.node.js');
const { Canvas, Image, ImageData, loadImage, createCanvas } = require('canvas');
faceapi.env.monkeyPatch({ Canvas, Image, ImageData });

const PIN = process.argv[2];
const OUT = process.argv[3];
const SEED = '/home/antigravity/korakodaipro-ui/music2-classroom-nikhomwit/seed';
const MODEL = path.join(__dirname, 'node_modules/@vladmandic/face-api/model');
const ARCFACE = '/home/antigravity/arcface/w600k_mbf.onnx';

const ARC_DST = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];

function ptDist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function ptAvg(pts) {
  let x = 0, y = 0;
  for (const p of pts) { x += p.x; y += p.y; }
  return { x: x / pts.length, y: y / pts.length };
}

function get5Pts(lm) {
  const p = lm.positions;
  const le = ptAvg(p.slice(36, 42));
  const re = ptAvg(p.slice(42, 48));
  return [[le.x, le.y], [re.x, re.y], [p[30].x, p[30].y], [p[48].x, p[48].y], [p[54].x, p[54].y]];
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

function align112(srcCanvas, lm, maskLower = false) {
  const { a, b, tx, ty } = fitSim2D(get5Pts(lm), ARC_DST);
  const c = createCanvas(112, 112);
  const ctx = c.getContext('2d');
  ctx.setTransform(a, b, -b, a, tx, ty);
  ctx.drawImage(srcCanvas, 0, 0);
  if (maskLower) {
    // In canonical 112x112 ArcFace space, nose tip is at y=71.7 -> mask below y=68 for mask/injury/expression invariance
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#dce7ee';
    ctx.fillRect(0, 68, 112, 44);
  }
  return c;
}

async function embedArcFace(sess, aligned112) {
  const data = aligned112.getContext('2d').getImageData(0, 0, 112, 112).data;
  const f = new Float32Array(3 * 112 * 112);
  const stride = 112 * 112;
  for (let i = 0; i < stride; i++) {
    f[i] = (data[i * 4] - 127.5) / 127.5;
    f[stride + i] = (data[i * 4 + 1] - 127.5) / 127.5;
    f[2 * stride + i] = (data[i * 4 + 2] - 127.5) / 127.5;
  }
  const res = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', f, [1, 3, 112, 112]) });
  const out = Float32Array.from(res[sess.outputNames[0]].data);
  let norm = 0;
  for (let i = 0; i < out.length; i++) norm += out[i] * out[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

function encodeVecQ16(vec) {
  const i16 = new Int16Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    const v = Math.round(vec[i] * 30000);
    i16[i] = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
  }
  return Buffer.from(i16.buffer).toString('base64');
}

function extractUpperFaceGeo(lm) {
  const p = lm?.positions;
  if (!p || p.length < 68) return null;
  const lEye = ptAvg(p.slice(36, 42));
  const rEye = ptAvg(p.slice(42, 48));
  const iod = ptDist(lEye, rEye);
  if (iod < 8) return null;
  const eyeMid = { x: (lEye.x + rEye.x) / 2, y: (lEye.y + rEye.y) / 2 };
  const lEyeW = ptDist(p[36], p[39]);
  const rEyeW = ptDist(p[42], p[45]);
  return [
    ((lEyeW + rEyeW) / 2) / iod,
    ptDist(p[39], p[42]) / iod,
    ptDist(p[36], p[45]) / iod,
    ptDist(eyeMid, p[29]) / iod,
    ptDist(p[17], p[26]) / iod,
    ptDist(p[0], p[16]) / iod,
  ].map((v) => Math.round(v * 1000) / 1000);
}

function adjustCanvas(img, { flip = false, brightness = 1, contrast = 1 }) {
  const c = createCanvas(img.width, img.height);
  const ctx = c.getContext('2d');
  if (flip) { ctx.translate(img.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(img, 0, 0);
  if (brightness !== 1 || contrast !== 1) {
    const id = ctx.getImageData(0, 0, c.width, c.height);
    const d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      for (let ch = 0; ch < 3; ch++) {
        const v = ((d[i + ch] - 128) * contrast + 128) * brightness;
        d[i + ch] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
    ctx.putImageData(id, 0, 0);
  }
  return c;
}

(async () => {
  await faceapi.nets.ssdMobilenetv1.loadFromDisk(MODEL);
  await faceapi.nets.faceLandmark68Net.loadFromDisk(MODEL);
  const sess = await ort.InferenceSession.create(ARCFACE);

  const students = JSON.parse(fs.readFileSync(path.join(SEED, 'students.json'), 'utf8'));
  const rooms = JSON.parse(fs.readFileSync(path.join(SEED, 'rooms.json'), 'utf8'));
  const out = [];
  const fullCentroids = [];
  const upperCentroids = [];
  const geos = [];
  const noPhoto = [];

  for (const s of students) {
    const roomInfo = rooms[String(s.room)] || {};
    const advisor = String(roomInfo.advisor || '').replace(/^ครูที่ปรึกษา\s*/, '').replace(/\s+/g, ' ').trim();
    const png = path.join(__dirname, 'img', s.code + '.png');
    const descs = [];
    const upperDescs = [];
    let geo = null;
    let photo = '';

    if (fs.existsSync(png)) {
      const img = await loadImage(png);
      const variants = [
        { flip: false, brightness: 1, contrast: 1 },
        { flip: true, brightness: 1, contrast: 1 },
        { flip: false, brightness: 0.90, contrast: 1.14 },
      ];
      let firstRaw = null;
      const sumF = new Float32Array(512);
      for (const v of variants) {
        const c = adjustCanvas(img, v);
        const det = await faceapi
          .detectSingleFace(c, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.3 }))
          .withFaceLandmarks();
        if (det) {
          const emb = await embedArcFace(sess, align112(c, det.landmarks, false));
          descs.push(encodeVecQ16(emb));
          for (let j = 0; j < 512; j++) sumF[j] += emb[j];
          if (!firstRaw) {
            firstRaw = { c, det };
            geo = extractUpperFaceGeo(det.landmarks);
          }
        }
      }
      if (descs.length) {
        let n = 0; for (let j = 0; j < 512; j++) n += sumF[j] * sumF[j];
        n = Math.sqrt(n) || 1;
        for (let j = 0; j < 512; j++) sumF[j] /= n;
        fullCentroids.push(sumF);
      }
      if (firstRaw) {
        const uEmb = await embedArcFace(sess, align112(firstRaw.c, firstRaw.det.landmarks, true));
        upperDescs.push(encodeVecQ16(uEmb));
        upperCentroids.push(uEmb);
      }
      if (geo) geos.push(geo);
      const thumb = fs.readFileSync(path.join(__dirname, 'img', s.code + '_t.jpg')).toString('base64');
      photo = 'data:image/jpeg;base64,' + thumb;
    } else {
      noPhoto.push(s.code);
    }

    out.push({
      code: s.code,
      no: s.no,
      room: `ม.6/${s.room}`,
      advisor,
      plan: roomInfo.plan || '',
      name: `${s.prefix}${s.first} ${s.last}`,
      photo,
      d: descs,
      u: upperDescs,
      g: geo,
    });
  }

  // Population means (512-d) for mean-centered ArcFace cosine + geoStats
  const mean512 = (arr) => {
    const m = new Float32Array(512);
    for (const v of arr) for (let i = 0; i < 512; i++) m[i] += v[i] / arr.length;
    return encodeVecQ16(m);
  };
  const gMu = new Array(6).fill(0), gStd = new Array(6).fill(0);
  for (const g of geos) for (let i = 0; i < 6; i++) gMu[i] += g[i] / geos.length;
  for (const g of geos) for (let i = 0; i < 6; i++) gStd[i] += (g[i] - gMu[i]) ** 2 / geos.length;
  for (let i = 0; i < 6; i++) {
    gMu[i] = Math.round(gMu[i] * 10000) / 10000;
    gStd[i] = Math.round(Math.sqrt(Math.max(1e-5, gStd[i])) * 10000) / 10000;
  }

  // Diagnostic: check pairwise ArcFace separation across ALL 281 students + 13005 specifically!
  const dot = (a, b) => { let s = 0; for (let i = 0; i < 512; i++) s += a[i] * b[i]; return s; };
  const allSims = [];
  for (let i = 0; i < fullCentroids.length; i++) {
    for (let j = i + 1; j < fullCentroids.length; j++) allSims.push(dot(fullCentroids[i], fullCentroids[j]));
  }
  allSims.sort((a, b) => b - a);
  console.log('ArcFace 512-d impostor stats (39,340 pairs): max=', allSims[0].toFixed(3), 'p99%=', allSims[Math.floor(allSims.length * 0.01)].toFixed(3), 'median=', allSims[Math.floor(allSims.length * 0.5)].toFixed(3));

  const payload = Buffer.from(JSON.stringify({
    built: new Date().toISOString(),
    v: 5,
    dim: 512,
    enc: 'q16',
    arcMuFull: mean512(fullCentroids),
    arcMuUpper: mean512(upperCentroids),
    geoStats: { mu: gMu, std: gStd },
    students: out,
  }));
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(PIN, salt, 150000, 32, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(payload), cipher.final(), cipher.getAuthTag()]);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'students.enc.json'), JSON.stringify({
    v: 5, iter: 150000, salt: salt.toString('base64'), iv: iv.toString('base64'), data: enc.toString('base64'),
  }));
  console.log('DB v5 ArcFace 512-d built! students:', out.length, 'full:', fullCentroids.length, 'upper:', upperCentroids.length, 'noPhoto:', noPhoto.join(',') || 'none');
})();
