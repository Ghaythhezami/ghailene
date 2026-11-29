const CACHE_NAME = "basmat-fan-offline-v1";
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.add(OFFLINE_URL)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith("basmat-fan-offline-") && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    )),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate" || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).catch(async () => {
    const fallback = await caches.match(OFFLINE_URL);
    return fallback || Response.error();
  }));
});

// Take over quickly so push handling updates apply without closing every tab.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Teacher notifications (Web Push / VAPID). While the teacher page is open and visible,
// the WebSocket already shows the alert in the page, so no system notification is needed.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const teacherVisible = windows.some((client) => client.visibilityState === "visible" && new URL(client.url).pathname.startsWith("/admin"));
    if (teacherVisible && !data.force) return;
    await self.registration.showNotification(data.title || "بصمة فن", {
      body: data.body || "",
      tag: data.tag || "basmat-fan",
      renotify: Boolean(data.renotify),
      dir: "rtl",
      lang: "ar",
      icon: "/icons/mr-ghailene-192.png",
      badge: "/icons/mr-ghailene-192.png",
      data: { url: data.url || "/admin" },
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/admin", self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find((client) => new URL(client.url).pathname.startsWith("/admin"));
    if (existing) return existing.focus();
    return self.clients.openWindow(target);
  })());
});
