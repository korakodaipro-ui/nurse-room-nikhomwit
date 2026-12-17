const APP_CACHE = 'nurse-room-v28';
const MODEL_CACHE = 'nurse-models-v1';

// Keep PRECACHE ultra-small (<1 MB) so updates install instantly without choking mobile 4G
const PRECACHE = [
  './',
  './index.html',
  './style.css',
  './app.js',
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
    caches.open(APP_CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k !== APP_CACHE && k !== MODEL_CACHE)
          .map((k) => caches.delete(k)),
      ))
      .then(() => self.clients.claim()),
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

  // Encrypted student DB (5.1 MB): Cache-First Stale-While-Revalidate in persistent MODEL_CACHE
  // Instant <5ms load on returning phones + silent background refresh when DB updates!
  if (url.pathname.includes('/data/students.enc.json')) {
    e.respondWith(
      caches.open(MODEL_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const netTask = fetch(request).then((res) => {
          if (res.ok) cache.put(request, res.clone());
          return res;
        }).catch(() => cached);
        return cached || netTask;
      }),
    );
    return;
  }

  // App shell (index.html, style.css, app.js): fast network-first with 1.5s slow-4G timeout fallback to cache
  e.respondWith(
    caches.open(APP_CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      const netFetch = fetch(request).then((res) => {
        if (res.ok) cache.put(request, res.clone());
        return res;
      });
      if (!cached) return netFetch;
      try {
        return await Promise.race([
          netFetch,
          new Promise((resolve) => setTimeout(() => resolve(cached), 1500)),
        ]);
      } catch {
        return cached;
      }
    }),
  );
});
