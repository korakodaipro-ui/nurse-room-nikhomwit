// Build encrypted face database v6 using full InsightFace pipeline:
//   - 2d106det.onnx (106-pt dense landmarks: pupils, eyelids, full eyebrows, nose/nostrils, lips, 33-pt ear-to-ear jaw contour)
//   - w600k_mbf.onnx (ArcFace 512-d WebFace600K) across 3 complementary biometric channels:
//     * d: 3 Inner-Face 512-d embeddings (Flip-TTA canonical, original, indoor-contrast) [eyes, eyebrows, nose, mouth]
//     * w: 1 Wide Whole-Face + Ear-to-Ear 512-d embedding (0.78x Flip-TTA) [both ears, full eyebrows, jaw, chin, eyes, nose, mouth]
//     * u: 1 Upper-Face Masked 512-d embedding (Flip-TTA, y<68) [mask/injury/wide-smile resilience]
//     * g: 18-feature 106-point full-face biometric anatomy (eyes 4, eyebrows 4, nose 4, ear-line/jaw 4, mouth 2)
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
const LM106 = '/home/antigravity/arcface/2d106det.onnx';

const ARC_DST = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];
// Wide 0.78x alignment keeping BOTH ears, full eyebrows, hairline, and full jaw/chin inside 112x112
const ARC_WIDE = ARC_DST.map(([x, y]) => [56 + (x - 56) * 0.78, 54 + (y - 54) * 0.78]);

function ptDist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function l2norm(v) {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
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

async function detect106(lmSess, srcCanvas, box) {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const side = Math.max(box.width, box.height) * 1.5;
  const scale = 192 / side;
  const ac = createCanvas(192, 192);
  const ctx = ac.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 192, 192);
  ctx.setTransform(scale, 0, 0, scale, 96 - cx * scale, 96 - cy * scale);
  ctx.drawImage(srcCanvas, 0, 0);
  const d = ctx.getImageData(0, 0, 192, 192).data;
  const buf = new Float32Array(3 * 192 * 192);
  const stride = 192 * 192;
  for (let i = 0; i < stride; i++) {
    buf[i] = d[i * 4];
    buf[stride + i] = d[i * 4 + 1];
    buf[2 * stride + i] = d[i * 4 + 2];
  }
  const res = await lmSess.run({ [lmSess.inputNames[0]]: new ort.Tensor('float32', buf, [1, 3, 192, 192]) });
  const raw = res[lmSess.outputNames[0]].data;
  const pts = new Array(106);
  for (let i = 0; i < 106; i++) {
    pts[i] = { x: cx + raw[i * 2] * (side / 2), y: cy + raw[i * 2 + 1] * (side / 2) };
  }
  return pts;
}

function get5Pts106(pts) {
  return [
    [pts[38].x, pts[38].y], // left pupil
    [pts[88].x, pts[88].y], // right pupil
    [pts[86].x, pts[86].y], // nose tip
    [pts[52].x, pts[52].y], // left mouth corner
    [pts[61].x, pts[61].y], // right mouth corner
  ];
}

function align112(srcCanvas, pts5, dst, { flip = false, maskLower = false } = {}) {
  const { a, b, tx, ty } = fitSim2D(pts5, dst);
  const c = createCanvas(112, 112);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 112, 112);
  if (flip) {
    ctx.translate(112, 0);
    ctx.scale(-1, 1);
  }
  ctx.transform(a, b, -b, a, tx, ty);
  ctx.drawImage(srcCanvas, 0, 0);
  if (maskLower) {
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
  return l2norm(Float32Array.from(res[sess.outputNames[0]].data));
}

async function embedFlipTTA(sess, srcCanvas, pts5, dst, maskLower = false) {
  const e1 = await embedArcFace(sess, align112(srcCanvas, pts5, dst, { flip: false, maskLower }));
  const e2 = await embedArcFace(sess, align112(srcCanvas, pts5, dst, { flip: true, maskLower }));
  const fused = new Float32Array(512);
  for (let i = 0; i < 512; i++) fused[i] = e1[i] + e2[i];
  return { tta: l2norm(fused), orig: e1 };
}

function encodeVecQ16(vec) {
  const i16 = new Int16Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    const v = Math.round(vec[i] * 30000);
    i16[i] = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
  }
  return Buffer.from(i16.buffer).toString('base64');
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
    // Eyes (0..3)
    ((lEyeW + rEyeW) / 2) / iod,
    ptDist(p[39], p[89]) / iod,
    ptDist(p[35], p[93]) / iod,
    ((lEyeH + rEyeH) / 2) / iod,
    // Eyebrows (4..7)
    ptDist(p[43], p[101]) / iod,
    ptDist(p[46], p[97]) / iod,
    ((ptDist(p[49], le) + ptDist(p[104], re)) / 2) / iod,
    ((ptDist(p[49], p[45]) + ptDist(p[104], p[99])) / 2) / iod,
    // Nose (8..11)
    ptDist(p[72], p[86]) / iod,
    ptDist(eyeMid, p[86]) / iod,
    ptDist(p[77], p[83]) / iod,
    ptDist(p[72], p[80]) / iod,
    // Ear-line & Jaw Contour (12..15)
    ptDist(p[1], p[17]) / iod,   // ear-top to ear-top width
    ptDist(p[12], p[28]) / iod,  // ear-lobe / cheek width
    ptDist(p[16], p[32]) / iod,  // jaw angle width
    ptDist(eyeMid, p[0]) / iod,  // eye-midpoint to chin height
    // Mouth (16..17 — adaptive neutral-only weighting at scan time)
    ptDist(p[52], p[61]) / iod,
    ptDist(p[80], p[71]) / iod,
  ].map((v) => Math.round(v * 1000) / 1000);
}

function adjustCanvas(img, { brightness = 1, contrast = 1 }) {
  const c = createCanvas(img.width, img.height);
  const ctx = c.getContext('2d');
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
  const sess = await ort.InferenceSession.create(ARCFACE);
  const lmSess = await ort.InferenceSession.create(LM106);

  const students = JSON.parse(fs.readFileSync(path.join(SEED, 'students.json'), 'utf8'));
  const rooms = JSON.parse(fs.readFileSync(path.join(SEED, 'rooms.json'), 'utf8'));
  const out = [];
  const fullCentroids = [];
  const wideCentroids = [];
  const upperCentroids = [];
  const geos = [];
  const noPhoto = [];

  for (const s of students) {
    const roomInfo = rooms[String(s.room)] || {};
    const advisor = String(roomInfo.advisor || '').replace(/^ครูที่ปรึกษา\s*/, '').replace(/\s+/g, ' ').trim();
    const png = path.join(__dirname, 'img', s.code + '.png');
    const descs = [];
    const wideDescs = [];
    const upperDescs = [];
    let geo = null;
    let photo = '';

    if (fs.existsSync(png)) {
      const img = await loadImage(png);
      const baseC = adjustCanvas(img, { brightness: 1, contrast: 1 });
      const det = await faceapi.detectSingleFace(baseC, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.28 }));
      if (det) {
        const pts106 = await detect106(lmSess, baseC, det.box);
        const pts5 = get5Pts106(pts106);
        geo = extractAnatomy106(pts106);

        // Channel 1: Canonical Inner-Face 512-d (Flip-TTA + Original + Indoor Contrast)
        const { tta: fTTA, orig: fOrig } = await embedFlipTTA(sess, baseC, pts5, ARC_DST, false);
        const indoorC = adjustCanvas(img, { brightness: 0.90, contrast: 1.14 });
        const fIndoor = await embedArcFace(sess, align112(indoorC, pts5, ARC_DST, { flip: false }));
        descs.push(encodeVecQ16(fTTA), encodeVecQ16(fOrig), encodeVecQ16(fIndoor));
        fullCentroids.push(fTTA);

        // Channel 2: Wide Whole-Face + Ear-to-Ear 512-d (0.78x Flip-TTA)
        const { tta: wTTA } = await embedFlipTTA(sess, baseC, pts5, ARC_WIDE, false);
        wideDescs.push(encodeVecQ16(wTTA));
        wideCentroids.push(wTTA);

        // Channel 3: Upper-Face Eye+Eyebrow Masked 512-d (Flip-TTA)
        const { tta: uTTA } = await embedFlipTTA(sess, baseC, pts5, ARC_DST, true);
        upperDescs.push(encodeVecQ16(uTTA));
        upperCentroids.push(uTTA);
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
      w: wideDescs,
      u: upperDescs,
      g: geo,
    });
  }

  const mean512 = (arr) => {
    const m = new Float32Array(512);
    for (const v of arr) for (let i = 0; i < 512; i++) m[i] += v[i] / arr.length;
    return encodeVecQ16(m);
  };
  const gLen = 18;
  const gMu = new Array(gLen).fill(0), gStd = new Array(gLen).fill(0);
  for (const g of geos) for (let i = 0; i < gLen; i++) gMu[i] += g[i] / geos.length;
  for (const g of geos) for (let i = 0; i < gLen; i++) gStd[i] += (g[i] - gMu[i]) ** 2 / geos.length;
  for (let i = 0; i < gLen; i++) {
    gMu[i] = Math.round(gMu[i] * 10000) / 10000;
    gStd[i] = Math.round(Math.sqrt(Math.max(1e-5, gStd[i])) * 10000) / 10000;
  }

  const dot = (a, b) => { let s = 0; for (let i = 0; i < 512; i++) s += a[i] * b[i]; return s; };
  const allSims = [];
  for (let i = 0; i < fullCentroids.length; i++) {
    for (let j = i + 1; j < fullCentroids.length; j++) {
      const fSim = dot(fullCentroids[i], fullCentroids[j]);
      const wSim = dot(wideCentroids[i], wideCentroids[j]);
      allSims.push(0.68 * fSim + 0.32 * wSim);
    }
  }
  allSims.sort((a, b) => b - a);
  console.log('DB v6 Multi-Zone (106-pt + Flip-TTA + Ear-Wide) impostor stats:',
    'max=', allSims[0].toFixed(3),
    'p99%=', allSims[Math.floor(allSims.length * 0.01)].toFixed(3),
    'median=', allSims[Math.floor(allSims.length * 0.5)].toFixed(3));

  const payload = Buffer.from(JSON.stringify({
    built: new Date().toISOString(),
    v: 6,
    dim: 512,
    enc: 'q16',
    arcMuFull: mean512(fullCentroids),
    arcMuWide: mean512(wideCentroids),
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
    v: 6, iter: 150000, salt: salt.toString('base64'), iv: iv.toString('base64'), data: enc.toString('base64'),
  }));
  console.log('DB v6 built! students:', out.length, 'full:', fullCentroids.length, 'wide:', wideCentroids.length, 'upper:', upperCentroids.length, 'geo18:', geos.length, 'noPhoto:', noPhoto.join(',') || 'none');
})();
