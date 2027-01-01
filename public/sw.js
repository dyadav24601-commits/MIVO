const CACHE_NAME = "mivo-static-v88";
const CORE_ASSETS = [
  "/manifest.json?v=6",
  "/icon-192.png?v=3",
  "/icon-512.png?v=3",
  "/apple-touch-icon.png?v=2",
  "/favicon.svg?v=2",
  "/favicon.ico?v=2"
];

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

  // Never cache HTML navigations or root shell so mobile always boots the latest JS bundle
  if (req.mode === "navigate" || url.pathname === "/" || url.pathname === "/index.html") {
    event.respondWith(fetch(req, { cache: "no-store" }));
    return;
  }

  // Network-first so web browsers and Android WebView always get the latest UI immediately
  event.respondWith(
    fetch(req, { cache: "no-store" })
      .then(res => {
        if (res && res.ok && res.type === "basic") {
          const isStaticAsset =
            /\.(png|svg|ico|webp|jpg|jpeg|json|css|js|woff2?)$/i.test(url.pathname);
          if (isStaticAsset) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy)).catch(() => {});
          }
        }
        return res;
      })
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
      icon: "/icon-192.png?v=2",
      badge: "/icon-192.png?v=2",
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

