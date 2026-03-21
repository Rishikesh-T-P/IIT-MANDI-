/**
 * notifications.js — IIT Mandi Campus
 * Handles browser push notifications for:
 *  1. Direct messages (DMs)
 *  2. New posts in joined communities
 * Works when the PWA is open or backgrounded. True background push (app fully
 * closed) requires a push server — not implemented here.
 */

import { db, getDeviceId } from "./firebase-config.js";
import {
  collection, collectionGroup, query, where, onSnapshot, Timestamp,
  doc, getDoc, orderBy
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const myId = getDeviceId();

// Seen notification IDs — prevent re-notifying on reload
const shownDmIds      = new Set(JSON.parse(localStorage.getItem("notif_shown")         || "[]"));
const shownPostIds    = new Set(JSON.parse(localStorage.getItem("notif_post_shown")    || "[]"));
const shownCommentIds = new Set(JSON.parse(localStorage.getItem("notif_comment_shown") || "[]"));

/* ── SWIGGY-STYLE COPY ─────────────────────────────────────────────── */

const DM_TITLES = [
  "they actually texted first 👀",
  "don't leave them on read 😬",
  "your inbox just got interesting 💥",
  "someone slid into your chat ✉️",
  "new message — curiosity killed the cat 🐱",
  "psst… they're waiting for you 🫣",
  "ball's in your court now ⚡",
  "new dm — open before it gets awkward 😅",
  "someone is thinking about you 💭",
  "you've got a secret message 🔐",
];

const POST_TITLES = [
  "🔥 r/{sub} just dropped something hot",
  "👀 don't miss this in r/{sub}",
  "💬 r/{sub} is talking — are you listening?",
  "⚡ fresh post alert in r/{sub}!",
  "🚨 r/{sub} just woke up — check it out",
  "🌶️ things are getting spicy in r/{sub}",
  "📢 your community r/{sub} needs your attention",
  "😯 wait till you see what's in r/{sub}",
  "🏔️ r/{sub} has a new post for you",
  "👇 scroll. tap. react. it's waiting in r/{sub}",
];

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/* ── BADGE ─────────────────────────────────────────────────────────── */

function refreshBadge() {
  const count = parseInt(localStorage.getItem("unreadMsgCount") || "0", 10);
  const badge = document.getElementById("msgBadge");
  if (!badge) return;
  if (count > 0) {
    badge.textContent = count > 9 ? "9+" : count;
    badge.style.display = "inline-block";
  } else {
    badge.style.display = "none";
  }
}

/* ── BELL BUTTON UI ────────────────────────────────────────────────── */

function updateBellUI() {
  const btn = document.getElementById("notifToggleBtn");
  if (!btn) return;
  const perm    = "Notification" in window ? Notification.permission : "denied";
  const enabled = localStorage.getItem("notif_enabled") !== "0";

  btn.classList.remove("notif-off", "notif-denied");

  if (perm === "granted" && enabled) {
    btn.textContent = "🔔";
    btn.title = "Notifications ON — tap to turn off";
  } else if (perm === "denied") {
    btn.textContent = "🔕";
    btn.classList.add("notif-off", "notif-denied");
    btn.title = "Notifications blocked — tap for help";
  } else {
    btn.textContent = "🔕";
    btn.classList.add("notif-off");
    btn.title = "Notifications OFF — tap to turn on";
  }
}

/* ── NOTIFICATION TOGGLE (called from HTML onclick) ────────────────── */

let listenersStarted = false;
let _dmUnsub      = null;
let _postUnsub    = null;
let _commentUnsub = null;

window.toggleNotifications = async function() {
  if (!("Notification" in window)) {
    showNotifToast("Your browser doesn't support notifications.", false);
    return;
  }

  const perm    = Notification.permission;
  const enabled = localStorage.getItem("notif_enabled") !== "0";

  if (perm === "denied") {
    // Can't re-prompt — browser blocked it; guide user to fix it manually
    showNotifToast(
      "🔕 Notifications are blocked in your browser settings.\n\nTo fix: tap the 🔒 lock icon in your address bar → Site settings → Notifications → Allow.",
      false,
      6000
    );
    return;
  }

  if (perm === "granted" && enabled) {
    // Turn OFF — just store preference (can't revoke browser permission programmatically)
    localStorage.setItem("notif_enabled", "0");
    updateBellUI();
    showNotifToast("🔕 Notifications turned off.", false);
    return;
  }

  if (perm === "granted" && !enabled) {
    // Turn ON — permission already granted, just re-enable
    localStorage.setItem("notif_enabled", "1");
    updateBellUI();
    if (!listenersStarted) { listenersStarted = true; _dmUnsub = setupMessageListener(); _postUnsub = setupPostListener(); _commentUnsub = setupCommentListener(); }
    showNotifToast("🔔 Notifications turned on! You'll get alerts for new messages, posts and comments.", true);
    return;
  }

  // permission === "default" — haven't asked yet or was dismissed, re-prompt
  try {
    const result = await Notification.requestPermission();
    if (result === "granted") {
      localStorage.setItem("notif_enabled", "1");
      localStorage.removeItem("notif_asked"); // clear so future prompts can show again
      if (!listenersStarted) { listenersStarted = true; _dmUnsub = setupMessageListener(); _postUnsub = setupPostListener(); _commentUnsub = setupCommentListener(); }
      showNotifToast("🔔 Done! You'll now get notified for new messages, posts and comments.", true);
    } else if (result === "denied") {
      showNotifToast("🔕 Notifications blocked. You can enable them from browser settings → 🔒 lock icon.", false, 5000);
    } else {
      showNotifToast("Tap the 🔔 bell again to turn on notifications.", false);
    }
    updateBellUI();
  } catch (_) {}
};

function showNotifToast(msg, success = true, duration = 4000) {
  // Reuse the global showToast if available, otherwise create a simple one
  if (typeof showToast === "function") {
    showToast(msg, success ? "success" : "error");
    return;
  }
  let container = document.getElementById("toastContainer");
  if (!container) {
    container = document.createElement("div");
    container.id = "toastContainer";
    container.className = "toast-container";
    document.body.appendChild(container);
  }
  const t = document.createElement("div");
  t.className = `toast toast-${success ? "success" : "error"}`;
  t.style.cssText = "white-space:pre-line;max-width:320px;font-size:13px;line-height:1.5";
  t.textContent = msg;
  container.appendChild(t);
  requestAnimationFrame(() => setTimeout(() => t.classList.add("show"), 10));
  setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 400); }, duration);
}

/* ── SHOW NOTIFICATION VIA SERVICE WORKER ──────────────────────────── */

function fireWithSW(title, opts) {
  if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.ready
      .then(reg => reg.showNotification(title, opts))
      .catch(() => { try { new Notification(title, opts); } catch (_) {} });
  } else {
    try { new Notification(title, opts); } catch (_) {}
  }
}

/* ── DM NOTIFICATION ───────────────────────────────────────────────── */

/** Suppress notification if user is actively reading this chat */
function isActivelyChattingWith(senderId) {
  if (!senderId) return false;
  try {
    const path = window.location.pathname;
    if (!path.endsWith("/chat.html") && !path.endsWith("/chat")) return false;
    const chatTo = new URLSearchParams(window.location.search).get("to");
    return chatTo === senderId && !document.hidden;
  } catch (_) { return false; }
}

function fireDmNotification(msg, docId) {
  if (isActivelyChattingWith(msg.senderId)) return;
  const sender  = msg.senderNick || "Someone";
  const preview = (msg.message   || "").slice(0, 100);
  const url     = `/chat.html?to=${encodeURIComponent(msg.senderId || "")}&nick=${encodeURIComponent(sender)}`;

  fireWithSW(`💬 ${sender} — ${pick(DM_TITLES)}`, {
    body:     preview || "tap to open the conversation",
    icon:     "/icon.svg",
    badge:    "/icon.svg",
    tag:      "dm-" + (msg.senderId || docId),
    renotify: true,
    vibrate:  [200, 80, 200],
    data:     { url },
  });
}

/* ── POST NOTIFICATION ─────────────────────────────────────────────── */

function firePostNotification(data, docId) {
  const sub     = data.subredditSlug || data.subredditName || "campus";
  const poster  = data.from || "Someone";
  const preview = (data.message || "").slice(0, 100);
  const url     = `/r.html?sub=${encodeURIComponent(sub)}`;

  const title = pick(POST_TITLES).replace("{sub}", `r/${sub}`);

  fireWithSW(title, {
    body:     `${poster}: ${preview || "tap to read"}`,
    icon:     "/icon.svg",
    badge:    "/icon.svg",
    tag:      "post-" + sub,   // group per community — avoids notification spam
    renotify: true,
    vibrate:  [100, 50, 100],
    data:     { url },
  });
}

/* ── PERSIST SEEN IDS ──────────────────────────────────────────────── */

function saveDmIds()      { try { localStorage.setItem("notif_shown",         JSON.stringify([...shownDmIds].slice(-100)));      } catch (_) {} }
function savePostIds()    { try { localStorage.setItem("notif_post_shown",    JSON.stringify([...shownPostIds].slice(-50)));     } catch (_) {} }
function saveCommentIds() { try { localStorage.setItem("notif_comment_shown", JSON.stringify([...shownCommentIds].slice(-100))); } catch (_) {} }

/* ── COMMENT NOTIFICATION ──────────────────────────────────────────── */

const COMMENT_TITLES = [
  "💬 someone replied to your post!",
  "🔔 your post just got a new comment",
  "👀 someone responded in your thread",
  "✉️ new reply on your post",
  "🗣️ your post is getting traction!",
];

function fireCommentNotification(data) {
  const nick    = data.commenterNick || "Someone";
  const preview = data.preview || "tap to view";
  const url     = `/r.html?sub=${encodeURIComponent(data.subredditSlug)}&post=${encodeURIComponent(data.postId)}`;
  fireWithSW(`${nick} — ${pick(COMMENT_TITLES)}`, {
    body:     preview,
    icon:     "/icon.svg",
    badge:    "/icon.svg",
    tag:      "comment-" + data.postId,
    renotify: true,
    vibrate:  [100, 50, 100],
    data:     { url },
  });
}

function setupCommentListener() {
  if (!myId) return null;
  const startAt = Timestamp.fromDate(new Date());
  let isFirst = true;

  return onSnapshot(
    query(
      collection(db, "notifications", myId, "items"),
      where("createdAt", ">", startAt)
    ),
    snap => {
      if (isFirst) {
        isFirst = false;
        snap.forEach(d => shownCommentIds.add(d.id));
        saveCommentIds();
        return;
      }
      snap.docChanges().forEach(change => {
        if (change.type !== "added") return;
        if (shownCommentIds.has(change.doc.id)) return;
        shownCommentIds.add(change.doc.id);
        saveCommentIds();
        fireCommentNotification(change.doc.data());
      });
    },
    () => {}
  );
}

/* ── DM LISTENER ───────────────────────────────────────────────────── */

function setupMessageListener() {
  if (!myId) return null;
  let isFirst = true;

  return onSnapshot(
    query(collection(db, "messages"), where("receiverId", "==", myId), where("read", "==", false)),
    snap => {
      // Update badge
      localStorage.setItem("unreadMsgCount", snap.size.toString());
      refreshBadge();

      if (isFirst) {
        // Seed seen IDs on first load so we don't spam old messages
        isFirst = false;
        snap.forEach(d => shownDmIds.add(d.id));
        saveDmIds();
        return;
      }

      snap.docChanges().forEach(change => {
        if (change.type !== "added") return;
        if (shownDmIds.has(change.doc.id)) return;
        shownDmIds.add(change.doc.id);
        saveDmIds();
        fireDmNotification(change.doc.data(), change.doc.id);
      });
    },
    () => { /* silently fail — badge still works from localStorage cache */ }
  );
}

/* ── COMMUNITY POST LISTENER ───────────────────────────────────────── */

/**
 * One-time migration: users who joined communities before joinedSubSlugs was
 * introduced won't have that key. Backfill slugs from the cached subreddits list.
 */
function ensureJoinedSlugs() {
  if (localStorage.getItem("joinedSubSlugs")) return; // already populated
  try {
    const joinedIds = JSON.parse(localStorage.getItem("joinedSubs") || "[]");
    if (joinedIds.length === 0) { localStorage.setItem("joinedSubSlugs", "[]"); return; }
    const raw = sessionStorage.getItem("iitmandi_subs_v1");
    if (!raw) return; // cache not loaded yet — will populate on next join
    const { data } = JSON.parse(raw);
    const idToSlug = {};
    (data || []).forEach(s => { idToSlug[s.id] = s.slug; });
    const slugs = joinedIds.map(id => idToSlug[id]).filter(Boolean);
    localStorage.setItem("joinedSubSlugs", JSON.stringify(slugs));
  } catch (_) {}
}

function setupPostListener() {
  if (!myId) return null;
  ensureJoinedSlugs();

  // joinedSubSlugs is kept in sync by toggleJoinSub() in subreddit.js
  const slugs = new Set(JSON.parse(localStorage.getItem("joinedSubSlugs") || "[]"));
  if (slugs.size === 0) return null;

  // Only catch posts created from this moment onward — avoids backfill on page load
  const startAt = Timestamp.fromDate(new Date());
  let isFirst = true;

  return onSnapshot(
    query(collectionGroup(db, "posts"), where("createdAt", ">", startAt)),
    snap => {
      if (isFirst) {
        // Safety: mark anything in the initial empty-ish snapshot as seen
        isFirst = false;
        snap.forEach(d => shownPostIds.add(d.id));
        savePostIds();
        return;
      }

      snap.docChanges().forEach(change => {
        if (change.type !== "added") return;
        const data = change.doc.data();
        if (data.authorId === myId) return;                          // own post
        if (!slugs.has(data.subredditSlug)) return;                  // not joined
        if (data.message === "[Removed by moderator]") return;       // removed
        if (shownPostIds.has(change.doc.id)) return;

        shownPostIds.add(change.doc.id);
        savePostIds();
        firePostNotification(data, change.doc.id);
      });
    },
    () => { /* index may not exist yet — silently fail */ }
  );
}

/* ── INIT ──────────────────────────────────────────────────────────── */

async function initNotifications() {
  refreshBadge();
  updateBellUI();

  if (!("Notification" in window)) return;

  const enabled = localStorage.getItem("notif_enabled") !== "0";

  if (Notification.permission === "default" && !localStorage.getItem("notif_asked")) {
    // First-ever visit: ask once
    localStorage.setItem("notif_asked", "1");
    try {
      const perm = await Notification.requestPermission();
      if (perm === "granted") {
        localStorage.setItem("notif_enabled", "1");
        listenersStarted = true;
        _dmUnsub      = setupMessageListener();
        _postUnsub    = setupPostListener();
        _commentUnsub = setupCommentListener();
      }
    } catch (_) {}
    updateBellUI();
  } else if (Notification.permission === "granted" && enabled) {
    listenersStarted = true;
    _dmUnsub      = setupMessageListener();
    _postUnsub    = setupPostListener();
    _commentUnsub = setupCommentListener();
  }
  // If granted but user turned off (notif_enabled="0") — don't start listeners

  // Always check for admin broadcasts (regardless of notif permission)
  checkBroadcast();

  // NOTE: listeners are kept alive when the tab is backgrounded so that
  // notifications can fire while the user is in another app. Idle onSnapshot
  // listeners consume zero Firestore reads (shared WebSocket, no polling).
}

/* ── ADMIN BROADCAST CHECK ─────────────────────────────────────────── */
// 1 Firestore read per page load — checks broadcasts/latest doc.
// Only fires a notification if the broadcast is newer than last seen.

const BROADCAST_TYPES = {
  alert: { emoji: "🚨", color: "#ff4444" },
  event: { emoji: "🎉", color: "#FF4500" },
  info:  { emoji: "📢", color: "#0079d3" },
};

async function checkBroadcast() {
  try {
    const snap = await getDoc(doc(db, "broadcasts", "latest"));
    if (!snap.exists()) return;

    const data = snap.data();
    const ts = data.createdAt?.seconds || 0;
    const lastSeen = parseInt(localStorage.getItem("lastBroadcastTs") || "0");

    if (ts <= lastSeen) return; // already seen this broadcast

    const nowSecs = Math.floor(Date.now() / 1000);
    // Use admin-set expiresAt if present; fall back to 12-hour default
    const expiresAt = data.expiresAt || (ts + 12 * 60 * 60);
    if (nowSecs > expiresAt) return; // broadcast has expired — don't show

    localStorage.setItem("lastBroadcastTs", String(ts));

    const { emoji, color } = BROADCAST_TYPES[data.type] || BROADCAST_TYPES.info;

    // Show as an in-app banner toast regardless of notification permission
    showInAppBroadcast(emoji, data.title, data.message, color);

    // Also fire browser notification if permission granted
    if ("Notification" in window && Notification.permission === "granted"
        && localStorage.getItem("notif_enabled") !== "0") {
      const reg = await navigator.serviceWorker.ready;
      reg.showNotification(`${emoji} ${data.title}`, {
        body: data.message,
        icon: "/icon.svg",
        badge: "/icon.svg",
        tag: "broadcast-" + ts,
        data: { url: "/" }
      });
    }
  } catch (_) { /* silently ignore — never block page load */ }
}

function showInAppBroadcast(emoji, title, message, color) {
  const existing = document.getElementById("broadcastBanner");
  if (existing) existing.remove();

  const banner = document.createElement("div");
  banner.id = "broadcastBanner";
  banner.style.cssText = `
    position:fixed; top:56px; left:50%; transform:translateX(-50%);
    background:#1a1a2e; border:2px solid ${color}; border-radius:10px;
    padding:12px 16px; max-width:400px; width:calc(100vw - 32px);
    z-index:9999; box-shadow:0 4px 20px rgba(0,0,0,.5);
    display:flex; align-items:flex-start; gap:10px;
    animation: slideDown .3s ease;
  `;
  banner.innerHTML = `
    <span style="font-size:22px;line-height:1">${emoji}</span>
    <div style="flex:1;min-width:0">
      <div style="font-weight:700;font-size:14px;color:#fff;margin-bottom:2px">${escapeHtml(title)}</div>
      <div style="font-size:13px;color:#ccc;line-height:1.4">${escapeHtml(message)}</div>
    </div>
    <button onclick="this.parentNode.remove()" style="background:none;border:none;color:#888;font-size:18px;cursor:pointer;padding:0;line-height:1">✕</button>
  `;
  document.body.appendChild(banner);

  // Auto-dismiss after 12 seconds
  setTimeout(() => banner.isConnected && banner.remove(), 12000);
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

initNotifications();
