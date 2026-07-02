/**
 * notifications-2.js — IIT Mandi Campus
 * Handles browser push notifications for:
 *  1. Direct messages (DMs)
 *  2. Comment replies on your posts
 * Works when the PWA is open or backgrounded. True background push (app fully
 * closed) requires a push server — not implemented here.
 *
 * NOTE: renamed from notifications.js (and dm.js → dm-2.js) to escape the
 * year-immutable HTTP cache after new exports were added. These two modules
 * are imported by bare specifier, so they get the max-age=0 exception in
 * _headers (same posture as firebase-config.js).
 */

import { db, getDeviceId, escapeHtml, trackNotif } from "./firebase-config.js";
import { getSupabase } from "./supabase-config.js";
import { fetchInboxRows, subscribeInbox, subscribeIncomingMessages } from "./dm-2.js";
import {
  collection, query, where, onSnapshot, Timestamp,
  doc, getDoc
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const myId = getDeviceId();
let supabase = null;
try { supabase = getSupabase(); } catch (_) {}

const shownDmIds = new Set(JSON.parse(localStorage.getItem("notif_shown") || "[]"));
const shownCommentIds = new Set(JSON.parse(localStorage.getItem("notif_comment_shown") || "[]"));
const inboxRowsByConversation = new Map();

const DM_TITLES = [
  "they actually texted first 👀",
  "don't leave them on read 😬",
  "your inbox just got interesting 💥",
  "someone slid into your chat ✉️",
  "new message — curiosity killed the cat 🐱",
  "psst... they're waiting for you 🫣",
  "ball's in your court now ⚡",
  "new dm — open before it gets awkward 😅",
  "someone is thinking about you 💭",
  "you've got a secret message 🔐",
];

const COMMENT_TITLES = [
  "💬 someone replied to your post!",
  "🔔 your post just got a new comment",
  "👀 someone responded in your thread",
  "✉️ new reply on your post",
  "🗣️ your post is getting traction!",
];

const RANDOM_CHAT_TITLES = [
  "someone's waiting to chat 👀",
  "a stranger just entered the queue 🎲",
  "random chat has a match waiting!",
  "bored? someone wants to talk 💬",
  "the chat roulette is calling you 🎰",
  "a fellow student is looking for someone 🫣",
  "anonymous chat request incoming ⚡",
  "someone's out there — go say hi 👋",
  "random chat queue just got interesting 🔥",
  "don't let them wait alone 😄",
];

const BROADCAST_TYPES = {
  alert: { emoji: "🚨", color: "#ff4444" },
  event: { emoji: "🎉", color: "#FF4500" },
  info: { emoji: "📢", color: "#0079d3" },
};

let listenersStarted = false;
let dmCleanup = null;
let commentCleanup = null;
let randomCleanup = null;
let cabCleanup = null;
let lastRandomNotifTime = 0;
const RANDOM_NOTIF_COOLDOWN = 300000;

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/* ── NOTIFICATION PREFERENCES (quiet hours, per-type & per-community mutes) ── */
export function getNotifPrefs() {
  try { return JSON.parse(localStorage.getItem("notif_prefs") || "{}"); }
  catch { return {}; }
}

export function saveNotifPrefs(prefs) {
  localStorage.setItem("notif_prefs", JSON.stringify(prefs || {}));
}

function inQuietHours(prefs) {
  if (!prefs.quietEnabled) return false;
  const [sh, sm] = (prefs.quietStart || "23:00").split(":").map(Number);
  const [eh, em] = (prefs.quietEnd || "07:00").split(":").map(Number);
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const start = sh * 60 + (sm || 0);
  const end = eh * 60 + (em || 0);
  // Overnight ranges (e.g. 23:00 → 07:00) wrap past midnight
  return start <= end ? (mins >= start && mins < end) : (mins >= start || mins < end);
}

/**
 * Central gate for every outgoing notification.
 * type: "dm" | "comment" | "random" | "tool" | "broadcast"
 * communitySlug: only for comment notifications.
 * Urgent broadcasts (admin alerts) bypass quiet hours but respect the master toggle.
 */
export function shouldNotify(type, communitySlug, urgent = false) {
  if (localStorage.getItem("notif_enabled") === "0") return false;
  const prefs = getNotifPrefs();
  if (!urgent && inQuietHours(prefs)) return false;
  if (type === "dm" && prefs.muteDm) return false;
  if (type === "comment" && prefs.muteComments) return false;
  if (type === "random" && prefs.muteRandom) return false;
  if (type === "comment" && communitySlug && (prefs.mutedCommunities || []).includes(communitySlug)) return false;
  return true;
}

function saveDmIds() {
  try { localStorage.setItem("notif_shown", JSON.stringify([...shownDmIds].slice(-100))); } catch (_) {}
}

function saveCommentIds() {
  try { localStorage.setItem("notif_comment_shown", JSON.stringify([...shownCommentIds].slice(-100))); } catch (_) {}
}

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

function updateBellUI() {
  const btn = document.getElementById("notifToggleBtn");
  if (!btn) return;
  const perm = "Notification" in window ? Notification.permission : "denied";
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

function showNotifToast(msg, success = true, duration = 4000, clickUrl = null) {
  // Plain (non-actionable) toast → reuse the shared toast if present.
  if (!clickUrl && typeof showToast === "function") {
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
  const toast = document.createElement("div");
  toast.className = `toast toast-${success ? "success" : "error"}`;
  toast.style.cssText = "white-space:pre-line;max-width:320px;font-size:13px;line-height:1.5";
  toast.textContent = msg;
  if (clickUrl) {
    // Make the toast tappable → jump straight into the feature (e.g. the random chat queue).
    toast.style.cursor = "pointer";
    toast.setAttribute("role", "link");
    toast.title = "Tap to open";
    const hint = document.createElement("span");
    hint.textContent = "  Tap to join →";
    hint.style.cssText = "display:block;margin-top:3px;font-weight:700;opacity:.85";
    toast.appendChild(hint);
    toast.addEventListener("click", () => { try { window.location.href = clickUrl; } catch (_) {} });
  }
  container.appendChild(toast);
  requestAnimationFrame(() => setTimeout(() => toast.classList.add("show"), 10));
  setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 400);
  }, duration);
}

function stopNotificationListeners() {
  dmCleanup?.();
  commentCleanup?.();
  randomCleanup?.();
  cabCleanup?.();
  dmCleanup = null;
  commentCleanup = null;
  randomCleanup = null;
  cabCleanup = null;
  listenersStarted = false;
}

export function fireWithSW(title, opts) {
  if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.ready
      .then(reg => reg.showNotification(title, opts))
      .catch(() => { try { new Notification(title, opts); } catch (_) {} });
  } else {
    try { new Notification(title, opts); } catch (_) {}
  }
}

function isActivelyChattingWith(senderId) {
  if (!senderId) return false;
  try {
    const path = window.location.pathname;
    if (!path.endsWith("/chat.html") && !path.endsWith("/chat")) return false;
    const chatTo = new URLSearchParams(window.location.search).get("to");
    return chatTo === senderId && !document.hidden;
  } catch (_) {
    return false;
  }
}

function fireDmNotification(msg, docId) {
  if (!shouldNotify("dm")) return;
  if (isActivelyChattingWith(msg.senderId)) return;
  const sender = msg.senderNick || "Someone";
  const preview = (msg.message || "").slice(0, 100);
  const url = `/chat.html?to=${encodeURIComponent(msg.senderId || "")}&nick=${encodeURIComponent(sender)}`;

  fireWithSW(`💬 ${sender} — ${pick(DM_TITLES)}`, {
    body: preview || "tap to open the conversation",
    icon: "/icon.svg",
    badge: "/icon.svg",
    tag: "dm-" + (msg.senderId || docId),
    renotify: true,
    vibrate: [200, 80, 200],
    data: { url },
  });
}

function fireCommentNotification(data) {
  if (!shouldNotify("comment", data.subredditSlug)) return;
  const nick = data.commenterNick || "Someone";
  const preview = data.preview || "tap to view";
  const url = `/r.html?sub=${encodeURIComponent(data.subredditSlug)}&post=${encodeURIComponent(data.postId)}`;
  fireWithSW(`${nick} — ${pick(COMMENT_TITLES)}`, {
    body: preview,
    icon: "/icon.svg",
    badge: "/icon.svg",
    tag: "comment-" + data.postId,
    renotify: true,
    vibrate: [100, 50, 100],
    data: { url },
  });
}

function updateUnreadCountFromInbox() {
  let total = 0;
  inboxRowsByConversation.forEach(row => {
    total += Number(row?.unread_count || 0);
  });
  localStorage.setItem("unreadMsgCount", String(total));
  refreshBadge();
}

async function primeInboxBadge() {
  if (!supabase || !myId) return;
  const rows = await fetchInboxRows(myId, 200);
  inboxRowsByConversation.clear();
  rows.forEach(row => {
    inboxRowsByConversation.set(row.conversation_id, row);
  });
  updateUnreadCountFromInbox();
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

function setupMessageListener() {
  if (!supabase || !myId) return null;

  primeInboxBadge().catch(() => {});

  const inboxUnsub = subscribeInbox(myId, payload => {
    const nextRow = payload.new || payload.record;
    if (payload.eventType === "DELETE") {
      const oldRow = payload.old || {};
      inboxRowsByConversation.delete(oldRow.conversation_id);
    } else if (nextRow?.conversation_id) {
      inboxRowsByConversation.set(nextRow.conversation_id, nextRow);
    }
    updateUnreadCountFromInbox();
  });

  const incomingUnsub = subscribeIncomingMessages(myId, payload => {
    const row = payload.new || payload.record;
    if (!row?.id || shownDmIds.has(row.id)) return;
    shownDmIds.add(row.id);
    saveDmIds();
    fireDmNotification({
      senderId: row.sender_device_id,
      senderNick: row.sender_nick,
      message: row.message
    }, row.id);
  });

  return () => {
    inboxUnsub?.();
    incomingUnsub?.();
  };
}

function setupRandomQueueListener() {
  if (!supabase) return null;

  const channel = supabase
    .channel("random-queue-notifs")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "random_queue" },
      payload => {
        const row = payload.new || payload.record || {};
        if (!row || row.device_id === myId) return;
        if (row.status !== "waiting") return;

        try {
          if (window.location.pathname.includes("random")) return;
        } catch (_) {}

        if (!shouldNotify("random")) return;

        const now = Date.now();
        if (now - lastRandomNotifTime < RANDOM_NOTIF_COOLDOWN) return;
        lastRandomNotifTime = now;

        const title = pick(RANDOM_CHAT_TITLES);
        showNotifToast(`🎲 ${title}`, true, 6000, "/random.html");
        fireWithSW("🎲 Random Chat", {
          body: title,
          icon: "/icon.svg",
          badge: "/icon.svg",
          tag: "random-chat-queue",
          renotify: true,
          vibrate: [200, 80, 200],
          data: { url: "/random.html" },
        });
      }
    )
    .subscribe();

  return () => { supabase.removeChannel(channel); };
}

function setupCabPoolListener() {
  if (!supabase) return null;

  const getMyPoolIds = () => {
    try { return JSON.parse(localStorage.getItem("my_cab_pool_ids") || "[]"); }
    catch { return []; }
  };

  const onCabPage = () => {
    try { return window.location.pathname.includes("cab"); } catch (_) { return false; }
  };

  const channel = supabase
    .channel("cab-pool-notifs")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "cab_pool_messages" },
      payload => {
        const row = payload.new || payload.record || {};
        if (!row.pool_id || row.sender_device_id === myId) return;
        if (!getMyPoolIds().includes(row.pool_id)) return;
        if (onCabPage() && !document.hidden) return;
        if (!shouldNotify("tool")) return;
        fireWithSW(`🚕 ${row.sender_nick || "Someone"} in your cab pool`, {
          body: (row.message || "").slice(0, 100) || "New message in your cab pool chat",
          icon: "/icon.svg",
          badge: "/icon.svg",
          tag: "cab-msg-" + row.pool_id,
          renotify: true,
          vibrate: [150, 60, 150],
          data: { url: `/cab.html?id=${encodeURIComponent(row.pool_id)}` },
        });
      }
    )
    .on(
      "postgres_changes",
      // Requires cab_pool_participants in the supabase_realtime publication
      // (supabase/notify_addons.sql) — silently a no-op until that runs.
      { event: "INSERT", schema: "public", table: "cab_pool_participants" },
      payload => {
        const row = payload.new || payload.record || {};
        if (!row.pool_id || row.device_id === myId) return;
        if (!getMyPoolIds().includes(row.pool_id)) return;
        if (onCabPage() && !document.hidden) return;
        if (!shouldNotify("tool")) return;
        fireWithSW("🚕 New rider in your cab pool!", {
          body: `${row.nickname || "Someone"} just joined your pool.`,
          icon: "/icon.svg",
          badge: "/icon.svg",
          tag: "cab-join-" + row.pool_id,
          renotify: true,
          vibrate: [150, 60, 150],
          data: { url: `/cab.html?id=${encodeURIComponent(row.pool_id)}` },
        });
      }
    )
    .subscribe();

  return () => { supabase.removeChannel(channel); };
}

window.toggleNotifications = async function() {
  if (!("Notification" in window)) {
    showNotifToast("Your browser doesn't support notifications.", false);
    return;
  }

  const perm = Notification.permission;
  const enabled = localStorage.getItem("notif_enabled") !== "0";

  if (perm === "denied") {
    showNotifToast(
      "🔕 Notifications are blocked in your browser settings.\n\nTo fix: tap the lock icon in your address bar → Site settings → Notifications → Allow.",
      false,
      6000
    );
    return;
  }

  if (perm === "granted" && enabled) {
    localStorage.setItem("notif_enabled", "0");
    stopNotificationListeners();
    updateBellUI();
    showNotifToast("🔕 Notifications turned off.", false);
    return;
  }

  if (perm === "granted" && !enabled) {
    localStorage.setItem("notif_enabled", "1");
    updateBellUI();
    if (!listenersStarted) {
      listenersStarted = true;
      dmCleanup = setupMessageListener();
      commentCleanup = setupCommentListener();
      randomCleanup = setupRandomQueueListener();
      cabCleanup = setupCabPoolListener();
    }
    showNotifToast("🔔 Notifications turned on! You'll get alerts for new messages and comments.", true);
    return;
  }

  try {
    const result = await Notification.requestPermission();
    if (result === "granted") {
      trackNotif("enabled");
      localStorage.setItem("notif_enabled", "1");
      localStorage.removeItem("notif_asked");
      if (!listenersStarted) {
        listenersStarted = true;
        dmCleanup = setupMessageListener();
        commentCleanup = setupCommentListener();
        randomCleanup = setupRandomQueueListener();
        cabCleanup = setupCabPoolListener();
      }
      showNotifToast("🔔 Done! You'll now get notified for new messages and comments.", true);
    } else if (result === "denied") {
      trackNotif("denied");
      showNotifToast("🔕 Notifications blocked. You can enable them from browser settings.", false, 5000);
    } else {
      showNotifToast("Tap the bell again to turn on notifications.", false);
    }
    updateBellUI();
  } catch (_) {}
};

async function checkBroadcast() {
  try {
    const snap = await getDoc(doc(db, "broadcasts", "latest"));
    if (!snap.exists()) return;

    const data = snap.data();
    const ts = data.createdAt?.seconds || 0;
    const lastSeen = parseInt(localStorage.getItem("lastBroadcastTs") || "0", 10);

    if (ts <= lastSeen) return;

    const nowSecs = Math.floor(Date.now() / 1000);
    const expiresAt = data.expiresAt || (ts + 12 * 60 * 60);
    if (nowSecs > expiresAt) return;

    localStorage.setItem("lastBroadcastTs", String(ts));

    const { emoji, color } = BROADCAST_TYPES[data.type] || BROADCAST_TYPES.info;
    showInAppBroadcast(emoji, data.title, data.message, color);

    if ("Notification" in window && Notification.permission === "granted"
        && shouldNotify("broadcast", null, data.type === "alert")) {
      const reg = await navigator.serviceWorker.ready;
      reg.showNotification(`${emoji} ${data.title}`, {
        body: data.message,
        icon: "/icon.svg",
        badge: "/icon.svg",
        tag: "broadcast-" + ts,
        data: { url: "/" }
      });
    }
  } catch (_) {}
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
    <button style="background:none;border:none;color:#fff;font-size:18px;cursor:pointer;padding:0 0 0 4px"
      onclick="this.parentElement.remove()">×</button>
  `;
  document.body.appendChild(banner);

  setTimeout(() => {
    if (banner.parentNode) banner.remove();
  }, 10000);
}

async function initNotifications() {
  refreshBadge();
  updateBellUI();
  primeInboxBadge().catch(() => {});

  if (!("Notification" in window)) {
    checkBroadcast();
    return;
  }

  const enabled = localStorage.getItem("notif_enabled") !== "0";

  if (Notification.permission === "default" && !localStorage.getItem("notif_asked")) {
    localStorage.setItem("notif_asked", "1");
    try {
      const perm = await Notification.requestPermission();
      if (perm === "granted") {
        localStorage.setItem("notif_enabled", "1");
        listenersStarted = true;
        dmCleanup = setupMessageListener();
        commentCleanup = setupCommentListener();
        randomCleanup = setupRandomQueueListener();
        cabCleanup = setupCabPoolListener();
      }
    } catch (_) {}
    updateBellUI();
  } else if (Notification.permission === "granted" && enabled) {
    listenersStarted = true;
    dmCleanup = setupMessageListener();
    commentCleanup = setupCommentListener();
    randomCleanup = setupRandomQueueListener();
    cabCleanup = setupCabPoolListener();
  }

  checkBroadcast();
}

document.addEventListener("DOMContentLoaded", () => {
  initNotifications().catch(() => {});
});
