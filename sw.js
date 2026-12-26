// Gör att appen startar utan internet: allt ligger sparat i telefonen, och nätet används bara för att
// hämta en ny version. Den nya börjar gälla först när man trycker på Update på startsidan.
const VERSION = '776a09287a9d';
const FILES = ["./", "app.css", "app.js", "core.js", "fonts/HornPixel-Bold.ttf", "fonts/HornPixel-Regular.ttf", "fonts/HornPixel11-Bold.ttf", "fonts/HornPixel11-Regular.ttf", "fonts/HornPixel12-Bold.ttf", "fonts/HornPixel12-Regular.ttf", "fonts/HornPixel13-Bold.ttf", "fonts/HornPixel13-Regular.ttf", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "lock.js", "manifest.webmanifest", "menu.js", "pyodide/pyodide-lock.json", "pyodide/pyodide.asm.mjs", "pyodide/pyodide.asm.wasm.bin", "pyodide/pyodide.mjs", "pyodide/python_stdlib.zip", "save.js", "screen.js", "sheets.js", "sim.zip", "start.js"];
const CACHE = 'horn-' + VERSION;

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  let done = 0;
  for (const file of FILES) {
    // En fil som redan hämtats (avbruten installation) hämtas inte igen.
    if (!await cache.match(file)) {
      const answer = await fetch(file, {cache: 'no-cache'});
      if (!answer.ok) throw new Error(file + ': ' + answer.status);
      await cache.put(file, answer);
    }
    done += 1;
    for (const page of await self.clients.matchAll({includeUncontrolled: true})) {
      page.postMessage({offline: done / FILES.length});
    }
  }
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) {
    if (/-[0-9a-f]{12}$/.test(name) && name !== CACHE) await caches.delete(name);
  }
  await self.clients.claim();
})()));

self.addEventListener('message', event => {
  if (event.data === 'update') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = event.request.mode === 'navigate' ? './' : event.request;
    return await cache.match(key, {ignoreSearch: true}) || fetch(event.request);
  })());
});
