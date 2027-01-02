const CACHE_NAME = "mivo-static-v92";
const CORE_ASSETS = [
  "/manifest.json?v=6",
  "/icon-192.png?v=3",
  "/icon-512.png?v=3",
  "/apple-touch-icon.png?v=2",
  "/favicon.svg?v=2",
  "/favicon.ico?v=2"
];

const OFFLINE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="theme-color" content="#7c3aed" />
  <title>MIVO - Offline</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:#faf8ff;color:#1f2937;font-family:Roboto,Arial,sans-serif;padding:24px;text-align:center}
    .card{max-width:360px;width:100%;background:#fff;border:1px solid #e9d5ff;border-radius:16px;padding:28px 20px;box-shadow:0 10px 30px rgba(109,40,217,.1)}
    h1{font-size:20px;margin:0 0 8px;color:#4c1d95}
    p{font-size:14px;line-height:1.5;color:#6b7280;margin:0 0 18px}
    button{background:#7c3aed;color:#fff;border:0;border-radius:999px;padding:10px 24px;font-size:14px;font-weight:700;cursor:pointer}
  </style>
</head>
<body>
  <div class="card">
    <h1>No Internet Connection</h1>
    <p>MIVO could not connect right now. Please check your mobile data or Wi-Fi and try again.</p>
    <button onclick="window.location.reload()">Retry</button>
  </div>
</body>
</html>`;

self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(CORE_ASSETS)).catch(() => {})
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(key => key !== CACHE_NAME)
          .map(key => caches.delete(key))
      );
      // Claim clients quietly without forcing a disruptive mid-session page reload
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Only handle same-origin GET requests; never intercept API routes, Supabase, OAuth callbacks, or video streams
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  if (
    url.searchParams.has("code") ||
    url.searchParams.has("error") ||
    url.searchParams.has("error_code") ||
    url.searchParams.has("error_description") ||
    url.searchParams.has("state")
  ) return;

  // Never cache HTML navigations so mobile always boots the latest JS bundle;
  // show a clean offline screen instead of a browser error if network drops completely.
  if (req.mode === "navigate" || url.pathname === "/" || url.pathname === "/index.html") {
    event.respondWith(
      fetch(req, { cache: "no-store" }).catch(
        () =>
          new Response(OFFLINE_HTML, {
            status: 503,
            statusText: "Offline",
            headers: { "Content-Type": "text/html; charset=utf-8" }
          })
      )
    );
    return;
  }

  // Immutable content-hashed Vite bundles (/assets/*): Cache-first so slow mobile users
  // only download JS/CSS once per deploy instead of re-downloading ~1MB on every visit.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(req).then(cached => {
        if (cached) return cached;
        return fetch(req).then(res => {
          if (res && res.ok && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // Manifest must stay fresh so PWA updates propagate promptly
  if (url.pathname === "/manifest.json") {
    event.respondWith(
      fetch(req, { cache: "no-store" })
        .then(res => {
          if (res && res.ok && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => (await caches.match(req)) || new Response("Offline", { status: 503 }))
    );
    return;
  }

  // Static icons, fonts, images: stale-while-revalidate for fast mobile load
  const isStaticAsset = /\.(png|svg|ico|webp|jpg|jpeg|woff2?)$/i.test(url.pathname);
  if (isStaticAsset) {
    event.respondWith(
      caches.match(req).then(cached => {
        const networkPromise = fetch(req)
          .then(res => {
            if (res && res.ok && res.type === "basic") {
              const copy = res.clone();
              caches.open(CACHE_NAME).then(cache => cache.put(req, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => cached || new Response("Offline", { status: 503, statusText: "Offline" }));
        return cached || networkPromise;
      })
    );
    return;
  }

  // Default: network-first with cache fallback
  event.respondWith(
    fetch(req)
      .then(res => res)
      .catch(async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        return new Response("Offline", { status: 503, statusText: "Offline" });
      })
  );
});

// Background Web Push handler (activates when VAPID keys & server sender are configured)
self.addEventListener("push", event => {
  let payload = { title: "MIVO", body: "You have a new notification.", url: "/", tag: "mivo-notif" };
  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = {
        title: parsed.title || payload.title,
        body: parsed.body || payload.body,
        url: parsed.url || (parsed.video_id ? `/?video=${encodeURIComponent(parsed.video_id)}` : "/"),
        tag: parsed.tag || payload.tag
      };
    }
  } catch {
    try {
      const txt = event.data ? event.data.text() : "";
      if (txt) payload.body = txt;
    } catch {}
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icon-192.png?v=3",
      badge: "/icon-192.png?v=3",
      tag: payload.tag,
      data: { url: payload.url }
    })
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          if (targetUrl !== "/" && "navigate" in client) {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
