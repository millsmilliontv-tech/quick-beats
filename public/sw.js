// Quick Beats service worker: offline precache + Web Share Target (POST) receiver.
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const CACHE = 'qb-' + VERSION;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(PRECACHE.map((p) => new Request(p, { cache: 'reload' })))).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('qb-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

function inbox() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('quick-beats-inbox', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files', { autoIncrement: true });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function receiveShare(request) {
  const scope = self.registration.scope;
  try {
    const form = await request.formData();
    const files = form.getAll('files').filter((f) => f && typeof f === 'object' && 'arrayBuffer' in f);
    const items = await Promise.all(files.map(async (f) => ({ name: f.name || 'shared-file', type: f.type || '', data: await f.arrayBuffer() })));
    const db = await inbox();
    await new Promise((res, rej) => {
      const tx = db.transaction('files', 'readwrite');
      for (const it of items) tx.objectStore('files').add(it);
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
    db.close();
    const clients = await self.clients.matchAll({ type: 'window' });
    clients.forEach((c) => c.postMessage({ type: 'shared', count: items.length }));
  } catch (err) {
    console.error('share-target failed', err);
  }
  return Response.redirect(scope + '?share=1', 303);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    e.respondWith(receiveShare(e.request));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (e.request.mode === 'navigate') {
    // Network first for the page (fresh deploys), cache fallback offline.
    e.respondWith(
      fetch(e.request)
        .then((r) => {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put('./', copy));
          return r;
        })
        .catch(() => caches.match('./', { ignoreSearch: true, ignoreVary: true }).then((r) => r || caches.match(e.request, { ignoreSearch: true, ignoreVary: true }))),
    );
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true, ignoreVary: true }).then((r) => r || fetch(e.request)));
});
