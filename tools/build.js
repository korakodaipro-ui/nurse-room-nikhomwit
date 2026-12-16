// Build encrypted face database v3 for the nurse-room web app.
// Extracts:
//  - d: 3 full-face augmented 128-d descriptors (original, mirrored, indoor contrast)
//  - u: 1 upper-face (lower-face occluded) 128-d descriptor for smiling/talking/masked/injured patients
//  - g: 6 rigid upper-face cranial geometry ratios (expression- & mouth-movement-invariant)
// Usage: node build.js <PIN> <outDir>
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const tf = require('@tensorflow/tfjs-node');
const faceapi = require('@vladmandic/face-api/dist/face-api.node.js');
const { Canvas, Image, ImageData, loadImage, createCanvas } = require('canvas');
faceapi.env.monkeyPatch({ Canvas, Image, ImageData });

const PIN = process.argv[2];
const OUT = process.argv[3];
const SEED = '/home/antigravity/korakodaipro-ui/music2-classroom-nikhomwit/seed';
const MODEL = path.join(__dirname, 'node_modules/@vladmandic/face-api/model');

function ptDist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function ptAvg(pts) {
  let x = 0, y = 0;
  for (const p of pts) { x += p.x; y += p.y; }
  return { x: x / pts.length, y: y / pts.length };
}

// 6 rigid upper-face ratios anchored on cranial bone (immune to smiling, mouth motion, masks, jaw bandages)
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
  const innerCanthus = ptDist(p[39], p[42]);
  const outerCanthus = ptDist(p[36], p[45]);
  const noseBridge = ptDist(eyeMid, p[29]);
  const browSpan = ptDist(p[17], p[26]);
  const upperFaceW = ptDist(p[0], p[16]);

  return [
    ((lEyeW + rEyeW) / 2) / iod,
    innerCanthus / iod,
    outerCanthus / iod,
    noseBridge / iod,
    browSpan / iod,
    upperFaceW / iod,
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
        let v = ((d[i + ch] - 128) * contrast + 128) * brightness;
        d[i + ch] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
    ctx.putImageData(id, 0, 0);
  }
  return c;
}

// Neutralize lower face below nose bridge to extract an upper-face / mask-robust embedding
function createUpperFaceCanvas(img, lm, box) {
  const c = createCanvas(img.width, img.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const p = lm.positions;
  const maskY = Math.round(p[30].y - (p[30].y - p[29].y) * 0.2);
  const maskX = Math.max(0, Math.round(box.x - box.width * 0.08));
  const maskW = Math.min(c.width - maskX, Math.round(box.width * 1.16));
  const maskH = Math.min(c.height - maskY, Math.round(box.y + box.height - maskY + box.height * 0.14));
  ctx.fillStyle = '#dce7ee';
  ctx.fillRect(maskX, maskY, maskW, maskH);
  return c;
}

(async () => {
  await faceapi.nets.ssdMobilenetv1.loadFromDisk(MODEL);
  await faceapi.nets.faceLandmark68Net.loadFromDisk(MODEL);
  await faceapi.nets.faceRecognitionNet.loadFromDisk(MODEL);

  const students = JSON.parse(fs.readFileSync(path.join(SEED, 'students.json'), 'utf8'));
  const rooms = JSON.parse(fs.readFileSync(path.join(SEED, 'rooms.json'), 'utf8'));
  const out = [];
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
        { flip: false, brightness: 0.92, contrast: 1.12 },
      ];
      let firstDet = null;
      for (const v of variants) {
        const c = adjustCanvas(img, v);
        const det = await faceapi
          .detectSingleFace(c, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.3 }))
          .withFaceLandmarks()
          .withFaceDescriptor();
        if (det) {
          descs.push(Array.from(det.descriptor, (x) => Math.round(x * 10000) / 10000));
          if (!firstDet) {
            firstDet = det;
            geo = extractUpperFaceGeo(det.landmarks);
          }
        }
      }
      if (firstDet) {
        const uc = createUpperFaceCanvas(img, firstDet.landmarks, firstDet.detection.box);
        const udet = await faceapi
          .detectSingleFace(uc, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.2 }))
          .withFaceLandmarks()
          .withFaceDescriptor();
        if (udet) {
          upperDescs.push(Array.from(udet.descriptor, (x) => Math.round(x * 10000) / 10000));
        }
      }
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

  const payload = Buffer.from(JSON.stringify({ built: new Date().toISOString(), v: 3, students: out }));
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(PIN, salt, 150000, 32, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(payload), cipher.final(), cipher.getAuthTag()]);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'students.enc.json'), JSON.stringify({
    v: 3, iter: 150000, salt: salt.toString('base64'), iv: iv.toString('base64'), data: enc.toString('base64'),
  }));
  console.log(
    'students:', out.length,
    'fullFace:', out.filter((x) => x.d.length).length,
    'upperFace:', out.filter((x) => x.u.length).length,
    'geo:', out.filter((x) => x.g).length,
  );
  console.log('no photo:', noPhoto.join(', ') || 'none');
})();
