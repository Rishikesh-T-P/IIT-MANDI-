const CACHE = "iitmandi-v101";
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
  "/study/grades.html",
  "/study/grades.js",
  "/study/timetable.html",
  "/study/timetable.js",
  "/study/papers.html",
  "/study/papers.js",
  "/study/study.css"
];

self.addEventListener("install", e => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(PRECACHE).catch(() => {}))
  );
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.hostname !== self.location.hostname) return;
  // Never cache /api/* — SSE breaks and presence count must stay fresh.
  if (url.pathname.startsWith("/api/")) return;

  // Network-first: always try to get fresh files, fall back to cache only if offline
  e.respondWith(
    fetch(e.request)
      .then(res => {
        const clone = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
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
