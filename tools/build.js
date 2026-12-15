// Build encrypted face database for the nurse-room web app.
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

(async () => {
  await faceapi.nets.ssdMobilenetv1.loadFromDisk(MODEL);
  await faceapi.nets.faceLandmark68Net.loadFromDisk(MODEL);
  await faceapi.nets.faceRecognitionNet.loadFromDisk(MODEL);
  const students = JSON.parse(fs.readFileSync(path.join(SEED, 'students.json'), 'utf8'));
  const out = [];
  const missing = [];
  for (const s of students) {
    const png = path.join(__dirname, 'img', s.code + '.png');
    if (!fs.existsSync(png)) { missing.push(s.code + ' (no photo)'); continue; }
    const img = await loadImage(png);
    const descs = [];
    for (const flip of [false, true]) {
      const c = createCanvas(img.width, img.height);
      const ctx = c.getContext('2d');
      if (flip) { ctx.translate(img.width, 0); ctx.scale(-1, 1); }
      ctx.drawImage(img, 0, 0);
      const det = await faceapi.detectSingleFace(c, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.3 }))
        .withFaceLandmarks().withFaceDescriptor();
      if (det) descs.push(Array.from(det.descriptor, (v) => Math.round(v * 10000) / 10000));
    }
    if (!descs.length) { missing.push(s.code + ' (no face)'); }
    const thumb = fs.readFileSync(path.join(__dirname, 'img', s.code + '_t.jpg')).toString('base64');
    out.push({
      code: s.code, no: s.no, room: s.room,
      name: `${s.prefix}${s.first} ${s.last}`,
      photo: 'data:image/jpeg;base64,' + thumb,
      d: descs,
    });
  }
  const payload = Buffer.from(JSON.stringify({ built: new Date().toISOString(), students: out }));
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(PIN, salt, 150000, 32, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(payload), cipher.final(), cipher.getAuthTag()]);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'students.enc.json'), JSON.stringify({
    v: 1, iter: 150000, salt: salt.toString('base64'), iv: iv.toString('base64'), data: enc.toString('base64'),
  }));
  console.log('students:', out.length, 'with face:', out.filter((x) => x.d.length).length);
  console.log('missing:', missing.join(', ') || 'none');
})();
