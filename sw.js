const APP_CACHE = 'nurse-room-v46';
const MODEL_CACHE = 'nurse-models-v1';

// Keep PRECACHE ultra-small (<1 MB) so updates install instantly without choking mobile 4G
const PRECACHE = [
  './',
  './index.html',
  './style.css?v=43',
  './app.js?v=46',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './lib/ort/ort.wasm.min.mjs',
  './models/tiny_face_detector_model-weights_manifest.json',
  './models/tiny_face_detector_model.bin',
  './models/face_landmark_68_model-weights_manifest.json',
  './models/face_landmark_68_model.bin',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(APP_CACHE).then((c) => Promise.all(
      PRECACHE.map((u) => fetch(u, { cache: 'no-cache' }).then((res) => (res.ok ? c.put(u, res) : null)).catch(() => null)),
    )).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    Promise.all([
      caches.keys().then((keys) => Promise.all(
        keys.filter((k) => k !== APP_CACHE && k !== MODEL_CACHE).map((k) => caches.delete(k)),
      )),
      // Purge obsolete legacy DB files from MODEL_CACHE to save mobile storage
      caches.open(MODEL_CACHE).then((mc) => mc.keys().then((reqs) => Promise.all(
        reqs.filter((r) => r.url.includes('/data/students.enc.json')
          || (r.url.includes('/data/students.enc.bin') && !r.url.includes('v=m1_6_staff_v1'))).map((r) => mc.delete(r)),
      ))).catch(() => {}),
    ]).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.hostname.includes('script.google.com') || url.hostname.includes('googleusercontent.com')) return;

  // Heavy immutable AI models, WASM, and libraries stay in persistent MODEL_CACHE across app updates
  const isModelOrLib = url.pathname.includes('/models/')
    || url.pathname.includes('/lib/')
    || url.hostname.includes('fonts.gstatic.com');
  if (isModelOrLib) {
    e.respondWith(
      caches.match(request).then((hit) => hit || fetch(request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(MODEL_CACHE).then((c) => c.put(request, copy));
        }
        return res;
      })),
    );
    return;
  }

  // Compact encrypted binary student DB: exact versioned URL cache-first in persistent MODEL_CACHE
  if (url.pathname.includes('/data/students.enc.bin')) {
    e.respondWith(
      caches.open(MODEL_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const res = await fetch(request, { cache: 'no-cache' });
        if (res.ok) cache.put(request, res.clone());
        return res;
      }),
    );
    return;
  }

  // App shell (HTML / versioned CSS / JS): network-first bypassing GitHub Pages 10-min HTTP cache on HTML
  const isHtml = request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html');
  e.respondWith(
    caches.open(APP_CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      const netFetch = fetch(isHtml ? new Request(request.url, { cache: 'no-cache' }) : request).then((res) => {
        if (res.ok) cache.put(request, res.clone());
        return res;
      });
      if (!cached) return netFetch;
      try {
        return await Promise.race([
          netFetch,
          new Promise((resolve) => setTimeout(() => resolve(cached), 4000)),
        ]);
      } catch {
        return cached;
      }
    }),
  );
});
