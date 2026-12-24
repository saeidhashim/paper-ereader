'use strict';
const scope = self.registration.scope;
const prefix = `ereader-shell:${scope}:`;
const cacheName = `${prefix}7`;
const shellFiles = ['./index.html','./style.css','./theme.js','./app.js','./manifest.webmanifest','./reader-192.png','./reader-512.png','./paper-grain.png'];
const urls = new Set(shellFiles.map(file => new URL(file, scope).href));
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await Promise.all([...urls].map(async url => {
      const response = await fetch(url, {cache:'reload', redirect:'error'});
      if (!response.ok) throw new Error('Could not cache reader shell');
      await cache.put(url, response);
    }));
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate' && [new URL(scope).pathname, new URL('index.html', scope).pathname].includes(url.pathname) && url.origin === self.location.origin) {
    event.respondWith((async () => (await (await caches.open(cacheName)).match(new URL('index.html', scope))) || fetch(req))());
  } else if (urls.has(url.href)) {
    event.respondWith((async () => (await (await caches.open(cacheName)).match(req)) || fetch(req))());
  }
});
