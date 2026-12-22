'use strict';

const CACHE_NAME = 'comparamaps-v1.0.0';
const CORE_ASSETS = ['./index.html', './manifest.json'];
const OPTIONAL_ASSETS = ['./icon-192.png', './icon-512.png', './icon-maskable-512.png'];

async function toCleanResponse(res) {
  if (!res || !res.redirected) return res;
  const blob = await res.blob();
  return new Response(blob, {
    status: res.status,
    statusText: res.statusText,
    headers: new Headers(res.headers)
  });
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    for (const url of CORE_ASSETS) {
      await cache.add(new Request(url, { cache: 'reload' }));
    }
    const indexRes = await cache.match('./index.html');
    if (indexRes) {
      await cache.put('./', indexRes.clone());
    }
    for (const url of OPTIONAL_ASSETS) {
      await cache.add(new Request(url, { cache: 'reload' })).catch(() => {});
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const hasIndex = Boolean(await cache.match('./index.html', { ignoreSearch: true }));
    if (hasIndex) {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      );
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }

  // No interceptar APIs ni orígenes externos (teselas de Google, Open-Meteo, Nominatim, etc.)
  if (url.origin !== self.location.origin) return;

  // Navegación: offline-first (responde al instante desde caché y refresca en segundo plano)
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached =
        (await cache.match('./index.html', { ignoreSearch: true })) ||
        (await cache.match('./', { ignoreSearch: true })) ||
        (await cache.match('index.html', { ignoreSearch: true })) ||
        (await caches.match('./index.html', { ignoreSearch: true }));

      if (cached) {
        event.waitUntil((async () => {
          try {
            const netRes = await fetch(new Request('./index.html', { cache: 'reload' }));
            if (netRes && netRes.status === 200 && !netRes.redirected) {
              await cache.put('./index.html', netRes.clone());
              await cache.put('./', netRes.clone());
            }
          } catch (_) {
            // Sin conexión: conservar copia local intacta
          }
        })());
        return toCleanResponse(cached);
      }

      try {
        const netRes = await fetch(req);
        if (netRes && netRes.status === 200 && !netRes.redirected) {
          await cache.put('./index.html', netRes.clone());
          await cache.put('./', netRes.clone());
        }
        return toCleanResponse(netRes);
      } catch (_) {
        return new Response('Sin conexión y sin copia local en caché.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  // Estáticos del mismo origen: cache-first con refresco en segundo plano
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached =
      (await cache.match(req, { ignoreSearch: true })) ||
      (await caches.match(req, { ignoreSearch: true }));

    if (cached) {
      event.waitUntil((async () => {
        try {
          const netRes = await fetch(req).catch(() => null);
          if (netRes && netRes.status === 200 && !netRes.redirected) {
            await cache.put(req, netRes.clone());
          }
        } catch (_) {}
      })());
      return toCleanResponse(cached);
    }

    try {
      const netRes = await fetch(req);
      if (netRes && netRes.status === 200 && !netRes.redirected) {
        await cache.put(req, netRes.clone());
      }
      return toCleanResponse(netRes);
    } catch (_) {
      return new Response('Recurso no disponible sin conexión.', {
        status: 504,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});
