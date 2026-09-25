const CACHE = "iitmandi-v127";
const PRECACHE = [
  "/index.html",
  "/r.html",
  "/profile.html",
  "/chat.html",
  "/cab.html",
  "/marketplace.html",
  "/lost.html",
  "/lost.js",
  "/matrimony.html",
  "/admin.html",
  "/reviews.html",
  "/bus.html",
  "/directory.html",
  "/birthday.html",
  "/random.html",
  "/calendar.html",
  "/404.html",
  "/style.css",
  "/calendar.css",
  "/filter.js",
  "/ask-campus.js",
  "/home.js",
  "/subreddit.js",
  "/chat.js",
  "/cab.js",
  "/profile.js",
  "/marketplace.js",
  "/matrimony.js",
  "/reviews.js",
  "/bus.js",
  "/bus-data.js",
  "/bus-geometry-2.js",
  "/directory.js",
  "/directory-data.js",
  "/birthday.js",
  "/random.js",
  "/calendar.js",
  "/calendar-data.js",
  "/meetup.html",
  "/meetup.js",
  "/admin.js",
  "/notifications-2.js",
  "/firebase-config.js",
  "/feed-posts.js",
  "/dm-2.js",
  "/upload.js",
  "/picker.js",
  "/mess-menu-data.js",
  "/share.js",
  "/share-cards.js",
  "/rewards.js",
  "/leaderboard.html",
  "/leaderboard.js",
  "/vendor/qrcode/qrcode.js",
  "/study/grades.html",
  "/study/grades.js",
  "/study/timetable.html",
  "/study/timetable.js",
  "/study/timetable.css",
  "/timetable-data.js",
  "/timetable-store.js",
  "/study/papers.html",
  "/study/papers.js",
  "/study/study.css",
  "/world.html"
];

self.addEventListener("install", e => {
  self.skipWaiting();
  // A failed precache must fail installation; otherwise activation would remove
  // the previous working offline build and strand returning players.
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE)));
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    const older = keys.filter(k => /^iitmandi-v\d+$/.test(k) && k !== CACHE)
      .sort((a, b) => Number(b.slice(10)) - Number(a.slice(10)));
    const keep = new Set([CACHE, older[0]]);
    await Promise.all(keys.filter(k => /^iitmandi-v\d+$/.test(k) && !keep.has(k)).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

// Bare-specifier modules can't be ?v-busted and are served `immutable` by /*.js, so a returning
// device can pin a stale copy for a year. Force these specific ones past the HTTP cache so a
// corrected academic calendar / bus schedule / config actually rolls out.
const FORCE_RELOAD = new Set([
  "/firebase-config.js", "/notifications-2.js", "/dm-2.js",
  "/bus-geometry-2.js", "/bus-route-geometry.js", "/bus-data.js", "/calendar-data.js",
  "/mess-menu-data.js", "/share.js", "/share-cards.js", "/rewards.js",
  "/timetable-data.js", "/timetable-store.js", "/timetable-card.js",
]);

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.hostname !== self.location.hostname) return;
  // Never cache /api/* — SSE breaks and presence count must stay fresh.
  if (url.pathname.startsWith("/api/")) return;

  // Network-first: always try to get fresh files, fall back to cache only if offline.
  // For the bare-import modules, bypass the (immutable) HTTP cache to dislodge stale pins.
  const reloadWorldModule = url.pathname.startsWith("/world/") && !url.search && !url.pathname.startsWith("/world/assets/");
  const req = FORCE_RELOAD.has(url.pathname) || reloadWorldModule ? new Request(e.request.url, { cache: "reload" }) : e.request;
  e.respondWith(
    fetch(req)
      .then(res => {
        const clone = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
        return res;
      })
      .catch(async () => (await caches.match(e.request)) || caches.match(url.pathname, { ignoreSearch: true }))
  );
});

/* ── WEB PUSH — true background notifications (sent by _worker.js via VAPID) ── */
self.addEventListener("push", e => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch (_) {}
  const title = data.title || "IIT Mandi Campus 🏔️";
  e.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: data.tag || "general",
      data: { url: data.url || "/" },
    })
  );
});

/* Re-subscribe if the push service rotates the subscription. */
self.addEventListener("pushsubscriptionchange", e => {
  e.waitUntil((async () => {
    try {
      const oldKey = e.oldSubscription?.options?.applicationServerKey;
      if (!oldKey) return;
      const sub = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: oldKey,
      });
      // deviceId isn't available in SW scope — clients re-sync on next visit;
      // best-effort ping keeps the endpoint fresh under the same key rotation.
      const clientsList = await self.clients.matchAll();
      clientsList.forEach(c => c.postMessage({ type: "push-resubscribed", sub: sub.toJSON() }));
    } catch (_) {}
  })());
});

/* ── NOTIFICATION CLICK — navigate to the chat URL when user taps notification ── */
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = e.notification.data?.url || "/chat.html";
  e.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(clientList => {
        // If app is already open, navigate existing tab
        for (const client of clientList) {
          if ("navigate" in client) {
            return client.navigate(url).then(c => c && c.focus());
          }
        }
        // Otherwise open a new window
        return self.clients.openWindow(url);
      })
  );
});
