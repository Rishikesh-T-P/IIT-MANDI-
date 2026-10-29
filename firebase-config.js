import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getFirestore, doc, setDoc, addDoc, collection, increment, serverTimestamp, getDoc } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDoo47VhkVWorwUD1v-7oNej2MgWOivMck",
  authDomain: "iit-mandi-valentine.firebaseapp.com",
  projectId: "iit-mandi-valentine",
  storageBucket: "iit-mandi-valentine.firebasestorage.app",
  messagingSenderId: "523586914153",
  appId: "1:523586914153:web:636cd435f9cb80aeae5ff8"
};

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function getDeviceId() {
  let id = localStorage.getItem("deviceId");
  // Reject old weak "dev-xxxx" format → generate cryptographically secure UUID
  if (!id || !UUID_RE.test(id)) {
    id = crypto.randomUUID();
    localStorage.setItem("deviceId", id);
  }
  return id;
}

export const nicknames = [
  /* ── Mysterious / Romantic ── */
  "Secret Panda 🐼","Mystery Tiger 🐯","Silent Owl 🦉","Velvet Whisper 🌹",
  "Hidden Heart 💘","Ghost Romeo 👻","Midnight Falcon 🌙","Crimson Soul 🔥",
  "Lost Poet ✍️","Neon Butterfly 🦋","Hidden Storm ⛈️","Shadow Cupid 🏹",
  "Pink Phantom 💗","Wild Wolf 🐺","Scarlet Dream 🌹","Velvet Night 🌙",
  "Blushing Comet ☄️","Golden Sparrow 🕊️","Secret Rose 🌹","Moonlit Wanderer 🌙",
  "Silent Rebel ⚡","Frosted Flame ❄️","Hidden Melody 🎶","Dreamy Nomad 🌌",
  "Crimson Echo 🌹","Mystic Raven 🐦","Velvet Mirage 🌫️","Shy Meteor ☄️",
  "Midnight Whisper 🌃","Silent Phoenix 🔥","Hidden Poet 📜","Secret Comet 💫",
  "Lonely Voyager 🚀","Blush Monarch 👑","Velvet Horizon 🌄","Silent Aurora 🌌",
  "Shadow Orchid 🌺","Mystic Panther 🐾","Golden Mirage 🌅","Silent Wave 🌊",
  "Hidden Lantern 🏮","Scarlet Breeze 🌬️","Dream Walker 🌙","Velvet Shadow 🌑",
  "Secret Flame 🔥","Hidden Falcon 🦅","Lost Moon 🌙","Pink Stardust ✨",
  /* ── IIT / Campus Life ── */
  "Sleepy Engineer 😴","Debug Mode 🐛","Midnight Coder 💻","Tea Addict ☕",
  "Library Ghost 📖","Canteen Regular 🍽️","Hostel Wanderer 🏠","Deadline Dancer 📅",
  "CGPA Worrier 📊","Proxy King 👻","Last Bench Legend 🛋️","Insomniac Genius 🌙",
  "Assignment Ghost 📝","WiFi Hunter 📶","Mess Food Critic 🍛","Night Owl Coder 🦉",
  "Placement Dreamer 💼","Backlog Fighter ⚔️","Seminar Sleeper 😪","Lab Report Hero 🧪",
  "Open Source Explorer 🌐","Stack Overflow Devotee 🙏","Git Pusher 🚀","Terminal Wizard 💻",
  "Circuit Breaker ⚡","Quantum Confused 🔬","Differential Survivor 📐","Exam Eve Studier 📚",
  "Project Procrastinator ⏰","Internship Hunter 🎯","Resume Builder 📋","Meme Historian 😂",
  "Chai Break Champion ☕","Viva Survivor 😰","Marks Hunter 🏹","Attendance Banker 🏦",
  /* ── Nature / Elements ── */
  "Arctic Phoenix 🌨️","Desert Wanderer 🌵","Forest Keeper 🌲","Ocean Dreamer 🌊",
  "Mountain Echo 🏔️","Storm Chaser ⛈️","Sunrise Poet 🌅","Twilight Hunter 🌆",
  "Nebula Rider 🌌","Comet Chaser ☄️","Solar Flare 🔥","Lunar Spirit 🌙",
  "Thunder Whisperer ⚡","Rain Dancer 🌧️","Snow Drifter ❄️","Wind Walker 🌬️",
  "Lava Dreamer 🌋","Fog Wanderer 🌫️","Aurora Seeker 🌈","Dune Rider 🏜️",
  /* ── Mystical / Sci-fi ── */
  "Shadow Alchemist 🔮","Time Weaver ⏳","Dream Architect 🏛️","Code Oracle 👁️",
  "Silent Samurai ⚔️","Ghost Scholar 👻","Mystic Engineer 🔭","Phantom Theorist 💭",
  "Void Walker 🌑","Cosmic Drifter 🚀","Astral Nomad 🌟","Binary Rebel 🖥️",
  "Pixel Prophet 🎮","Data Phantom 💾","Cipher Ghost 🔐","Neural Nomad 🧠",
  "Quantum Ghost ⚛️","Parallel Process 🔄","Logic Wanderer 🧩","Recursive Dream 🔁",
];

export function randomNickname() {
  return nicknames[Math.floor(Math.random() * nicknames.length)];
}

export function getMyNickname() {
  let nick = localStorage.getItem("userNickname");
  if (!nick) {
    nick = nicknames[Math.floor(Math.random() * nicknames.length)];
    localStorage.setItem("userNickname", nick);
  }
  return nick;
}

export function setMyNickname(nick) {
  localStorage.setItem("userNickname", nick.trim());
}

/* Keep for backward compat */
export function getNicknameForSlug() { return getMyNickname(); }

export function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function timeAgo(ts) {
  if (!ts) return "just now";
  const s = Math.floor((Date.now() - ts.seconds * 1000) / 1000);
  if (s < 60) return s + "s ago";
  const m = Math.floor(s / 60);
  if (m < 60) return m + "m ago";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "h ago";
  return Math.floor(h / 24) + "d ago";
}

export async function hashPassword(password) {
  const encoder = new TextEncoder();
  const data = encoder.encode(password + "_iitmandi_salt");
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, "0")).join("");
}

/* ─── SESSION-TOKEN AUTH ───────────────────────────────────────────────
   Instead of storing "true" in sessionStorage (trivially spoofable),
   we store the SHA-256 hash of the password.  The session is only
   valid when the stored hash matches the expected hash (computed from
   the real password at runtime).  Setting sessionStorage manually to
   "true" or any random string no longer grants access.
─────────────────────────────────────────────────────────────────────── */

/**
 * Admin auth — password hash never stored in source code.
 * Verification is delegated to /api/admin-auth (Cloudflare Pages Function)
 * which reads the expected hash from an environment variable set in the
 * Cloudflare Pages dashboard (Settings → Environment Variables → ADMIN_HASH).
 */

/**
 * Attempt admin login.
 * Hashes the entered password, sends it to the CF function for verification.
 * On success the returned token is stored in sessionStorage.
 * Throws on network error; returns false on wrong password.
 */
export async function setAdminSession(password) {
  const h = await hashPassword(password);
  let resp;
  try {
    resp = await fetch("/api/admin-auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passwordHash: h }),
    });
  } catch {
    throw new Error("network_error");
  }
  if (resp.status === 404) throw new Error("function_not_found");
  if (resp.status === 503) throw new Error("env_not_configured");
  if (!resp.ok) return false;
  const { token } = await resp.json();
  sessionStorage.setItem("adminToken", token);
  return true;
}

/**
 * Verify admin session by asking the CF function whether the stored token is valid.
 * Returns false immediately if no token is present (avoids network call).
 */
let adminFirebaseToken = "";
/** Firebase custom token from the last successful verifyAdminSession(), or "". */
export function getAdminFirebaseToken() { return adminFirebaseToken; }

export async function verifyAdminSession() {
  const token = sessionStorage.getItem("adminToken");
  if (!token || token.length !== 64) return false;
  try {
    const resp = await fetch("/api/admin-auth", {
      headers: { "Authorization": `Bearer ${token}` },
    });
    if (!resp.ok) return false;
    // P5-SEC-2: keep the Firebase custom token (if any) for admin.js to sign in with.
    const data = await resp.json().catch(() => ({}));
    adminFirebaseToken = typeof data.firebaseToken === "string" ? data.firebaseToken : "";
    return true;
  } catch {
    // Network unavailable — fall back to false (don't grant access offline)
    return false;
  }
}

/** No-ops kept for any remaining call sites — safe to remove later. */
export function initAdminHashDirect() {}
export async function initAdminHash() {}

/** Set mod session token for a community (hash of modPasswordHash + slug). */
export async function setModSession(subSlug, modPasswordHash) {
  const token = await hashPassword(modPasswordHash + subSlug + "_mod");
  sessionStorage.setItem("modToken_" + subSlug, token);
}

/** Verify mod session — compares stored token against expected derivation. */
export async function verifyModSession(subSlug, modPasswordHash) {
  const token = sessionStorage.getItem("modToken_" + subSlug);
  if (!token || token.length !== 64) return false;
  const expected = await hashPassword(modPasswordHash + subSlug + "_mod");
  return token === expected;
}

/** Clear all auth session tokens. */
export function clearAuthSessions() {
  for (const key of Object.keys(sessionStorage)) {
    if (key === "adminToken" || key.startsWith("modToken_")) {
      sessionStorage.removeItem(key);
    }
  }
}

/* ── CLIENT-SIDE DAILY RATE LIMITS ─────────────────────────────────── */
const DAILY_LIMITS = { post: 20, comment: 50, message: 100, listing: 5, review: 10, randomChat: 30, meetup: 5, cabPool: 5, matrimonyProfile: 3, lostFound: 5 };

/**
 * Returns true if the action is allowed, false if the daily cap is hit.
 * Uses localStorage counters keyed by {action}_{YYYY-MM-DD}.
 */
export function checkDailyLimit(action) {
  const max = DAILY_LIMITS[action];
  if (!max) return true; // unknown action → allow
  const today = new Date().toISOString().slice(0, 10);
  const key = `dlimit_${action}_${today}`;
  const count = parseInt(localStorage.getItem(key) || "0", 10);
  if (count >= max) {
    showToast(`Daily limit reached (${max} ${action}s/day). Try again tomorrow.`, "error");
    return false;
  }
  localStorage.setItem(key, (count + 1).toString());
  return true;
}

/* ── VISIT STREAK ──────────────────────────────────────────────────── */
const STREAK_MILESTONES = [3, 7, 14, 30, 60, 100];

export function updateStreak() {
  const today = new Date().toISOString().slice(0, 10);
  const lastDate = localStorage.getItem("streakLastDate") || "";
  let count = parseInt(localStorage.getItem("streakCount") || "0", 10);

  if (lastDate === today) return count; // already counted today

  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (lastDate === yesterday) {
    count += 1;
  } else {
    count = 1; // streak broken or first visit
  }
  localStorage.setItem("streakLastDate", today);
  localStorage.setItem("streakCount", count.toString());
  if (STREAK_MILESTONES.includes(count)) {
    // Delay so the toast container / listeners exist by the time it fires.
    setTimeout(() => {
      showToast(`🔥 ${count}-day streak! You're on fire.`, "info");
      window.dispatchEvent(new CustomEvent("streak-milestone", { detail: { count } }));
    }, 1200);
  }
  return count;
}

export function getStreak() {
  return parseInt(localStorage.getItem("streakCount") || "0", 10);
}

/* ── ANALYTICS (fire-and-forget — never blocks UI) ─────────────────── */

function todayKey() {
  return new Date().toISOString().slice(0, 10); // "YYYY-MM-DD"
}

/**
 * Called once per device per day on page load.
 * Increments totalVisits on overview doc + visits on daily doc.
 */
export async function trackVisit() {
  const today = todayKey();
  if (localStorage.getItem("lastVisitDate") === today) return;
  localStorage.setItem("lastVisitDate", today);
  // Retention: brand-new device vs returning (trackVisit already runs once/day)
  const isNew = !localStorage.getItem("firstSeen");
  if (isNew) localStorage.setItem("firstSeen", today);
  try {
    await setDoc(doc(db, "analytics", "overview"), { totalVisits: increment(1) }, { merge: true });
    await setDoc(doc(db, "analytics", today), { visits: increment(1) }, { merge: true });
    await setDoc(doc(db, "usageStats", today),
      { [isNew ? "newDevices" : "returningDevices"]: increment(1) }, { merge: true });
  } catch (_) { /* quota errors silently ignored */ }
}

/* ── FEATURE USAGE TRACKING (opens + daily reach) ───────────────────────────
   Powers the admin "Most Used Features" analytics. Increment-only, debounced,
   fire-and-forget. Frequency → usageStats/all + usageStats/{date}; daily reach
   (unique device/day) → usageStats/{date}.u_{key}. */
export const FEATURE_KEYS = {
  busTracker:  { label: "Bus Tracker",    emoji: "🚌" },
  marketplace: { label: "Marketplace",    emoji: "🛒" },
  directory:   { label: "Directory",      emoji: "📞" },
  calendar:    { label: "Calendar",       emoji: "📅" },
  birthday:    { label: "Birthdays",      emoji: "🎂" },
  cabPool:     { label: "Cab Pool",       emoji: "🚕" },
  randomChat:  { label: "Random Chat",    emoji: "🎲" },
  meetup:      { label: "Meetups",        emoji: "🤝" },
  reviews:     { label: "Course Reviews", emoji: "📚" },
  matrimony:   { label: "Campus Hook",    emoji: "💘" },
  midnight:    { label: "Midnight",       emoji: "🌙" },
  dm:          { label: "Messages",       emoji: "💬" },
  papers:      { label: "PYQs",           emoji: "📄" },
  communities: { label: "Communities",    emoji: "🏘️" },
  askCampus:   { label: "Ask Campus",     emoji: "🤖" },
  lostFound:   { label: "Lost & Found",   emoji: "🧳" },
  timetable:   { label: "My Timetable",   emoji: "🗓️" },
  world:       { label: "Campus World",   emoji: "🏔️" },
};

export async function trackFeatureOpen(key) {
  if (!FEATURE_KEYS[key]) return;
  const today = todayKey();
  // ~30s debounce per feature/session so reloads don't inflate "opens"
  const debKey = `fo_deb_${key}`;
  const last = parseInt(sessionStorage.getItem(debKey) || "0", 10);
  if (Date.now() - last < 30000) return;
  sessionStorage.setItem(debKey, String(Date.now()));
  // Daily reach: count this device once per feature per day
  const reachKey = `fo_reach_${key}_${today}`;
  const firstToday = !localStorage.getItem(reachKey);
  if (firstToday) localStorage.setItem(reachKey, "1");
  try {
    await setDoc(doc(db, "usageStats", "all"), { [key]: increment(1) }, { merge: true });
    const daily = { [key]: increment(1) };
    if (firstToday) daily[`u_${key}`] = increment(1);
    await setDoc(doc(db, "usageStats", today), daily, { merge: true });
  } catch (_) { /* ignore */ }
}

/* Search demand tracking — call on a settled/submitted query, not per keystroke. */
export async function trackSearch(term, hadResults = true) {
  const t = String(term || "").trim().toLowerCase();
  if (t.length < 2) return;
  const slug = t.replace(/[^a-z0-9 ]/g, "").trim().replace(/\s+/g, "_").slice(0, 24);
  if (!slug) return;
  const today = todayKey();
  try {
    const update = { total: increment(1), terms: { [slug]: increment(1) } };
    if (!hadResults) update.noResults = increment(1);
    await setDoc(doc(db, "searchStats", today), update, { merge: true });
  } catch (_) { /* ignore */ }
}

/* Notification opt-in/out adoption — once per device. */
export async function trackNotif(state) {
  if (localStorage.getItem("notif_tracked")) return;
  localStorage.setItem("notif_tracked", state);
  const field = state === "enabled" ? "notifEnabled" : "notifDenied";
  try {
    await setDoc(doc(db, "usageStats", "all"), { [field]: increment(1) }, { merge: true });
  } catch (_) { /* ignore */ }
}

/**
 * Increment a per-event counter on both overview and today's daily doc.
 * type: "posts" | "comments" | "messages" | "communities"
 */
export async function trackEvent(type) {
  const today = todayKey();
  try {
    await setDoc(doc(db, "analytics", "overview"), { [type]: increment(1) }, { merge: true });
    await setDoc(doc(db, "analytics", today), { [type]: increment(1) }, { merge: true });
  } catch (_) { /* silently ignored */ }
}

/**
 * Write a moderation action to adminLogs (only called by admin/mod actions).
 * action: "block_user" | "delete_post" | "delete_comment" | "delete_community"
 */
export async function logAdminAction(action, targetId, targetNickname) {
  let token = sessionStorage.getItem("adminToken") || "";
  if (!token) {
    // Try mod tokens (stored per-community as modToken_slug)
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith("modToken_") && sessionStorage.getItem(key)?.length === 64) {
        token = sessionStorage.getItem(key);
        break;
      }
    }
  }
  try {
    await addDoc(collection(db, "adminLogs"), {
      action,
      targetId: String(targetId || ""),
      targetNickname: String(targetNickname || ""),
      adminToken: token,
      timestamp: serverTimestamp()
    });
  } catch (_) { /* silently ignored */ }
}

/* ── REFERRAL GROWTH ─────────────────────────────────────────────────
   Anonymous referral attribution. Every device has a deterministic short
   code = sha256(deviceId).slice(0,8). Links carry ?ref=<code>; the server
   (/api/ref/*) owns all validation and credit — nothing here is trusted. */

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
}

/** This device's referral short code (deterministic, no storage needed). */
export async function getRefCode() {
  return (await sha256Hex(getDeviceId())).slice(0, 8);
}

/** Increment growth counters on usageStats/{today} + usageStats/all. Fire-and-forget. */
export async function trackGrowth(key, n = 1) {
  const today = todayKey();
  try {
    await setDoc(doc(db, "usageStats", "all"), { [key]: increment(n) }, { merge: true });
    await setDoc(doc(db, "usageStats", today), { [key]: increment(n) }, { merge: true });
  } catch (_) { /* ignore */ }
}

const REF_CODE_RE = /^[a-z0-9][a-z0-9-]{3,23}$/i;

/** Capture ?ref=<code> landings + trigger the (server-validated) claim. */
async function refGrowthTick() {
  const deviceId = getDeviceId();
  const myCode = await getRefCode();

  // 1. Landing capture — first ?ref= this device ever sees wins.
  try {
    const code = new URLSearchParams(location.search).get("ref");
    if (code && REF_CODE_RE.test(code) && code !== myCode &&
        !localStorage.getItem("refClaimed") && !localStorage.getItem("pendingRef")) {
      localStorage.setItem("pendingRef", JSON.stringify({ code, ts: Date.now() }));
      fetch("/api/ref/land", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, deviceId })
      }).catch(() => {});
    }
  } catch (_) {}

  // 2. Claim — server enforces the real rules (12h gap / install, one per
  //    device, self-referral, IP caps). Client just picks the trigger moment.
  const tryClaim = async (via) => {
    if (localStorage.getItem("refClaimed")) return;
    let pending = null;
    try { pending = JSON.parse(localStorage.getItem("pendingRef") || "null"); } catch (_) {}
    if (!pending || !pending.code) return;
    try {
      const resp = await fetch("/api/ref/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId, via })
      });
      if (resp.ok) {
        localStorage.setItem("refClaimed", "1");
        localStorage.removeItem("pendingRef");
      } else if (resp.status === 409) {
        // Already claimed / permanently rejected — stop retrying.
        localStorage.setItem("refClaimed", "1");
        localStorage.removeItem("pendingRef");
      } // 425 (too early) → keep pendingRef, retry on a later visit
    } catch (_) {}
  };

  const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone;
  if (standalone) {
    tryClaim("install");
  } else {
    let pending = null;
    try { pending = JSON.parse(localStorage.getItem("pendingRef") || "null"); } catch (_) {}
    if (pending && new Date(pending.ts).toISOString().slice(0, 10) !== todayKey()) {
      tryClaim("second_day");
    }
  }
  window.addEventListener("appinstalled", () => tryClaim("install"));
}

// Kick off daily visit tracking and streak update (once per day, non-blocking)
trackVisit().catch(() => {});
updateStreak();
refGrowthTick().catch(() => {});

export function showToast(message, type = "success") {
  let container = document.getElementById("toastContainer");
  if (!container) {
    container = document.createElement("div");
    container.id = "toastContainer";
    container.className = "toast-container";
    document.body.appendChild(container);
  }
  const icons = { success: "\u2705", error: "\u274C", info: "\u2139\uFE0F" };
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;

  const iconSpan = document.createElement("span");
  iconSpan.className = "toast-icon";
  iconSpan.textContent = icons[type] || icons.info;

  const msgSpan = document.createElement("span");
  msgSpan.textContent = message;

  const progress = document.createElement("div");
  progress.className = "toast-progress";

  toast.appendChild(iconSpan);
  toast.appendChild(msgSpan);
  toast.appendChild(progress);
  container.appendChild(toast);
  requestAnimationFrame(() => setTimeout(() => toast.classList.add("show"), 10));
  setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 400);
  }, 3000);
}

/* ── GLOBAL FILTER SETTING ───────────────────────────────────────────────────
   Reads settings/global from Firestore once per session (cached 5 min).
   Call this at the top of each page that uses containsNSFW().
── */
const FILTER_SETTING_KEY = "iitmandi_filter_v1";
const FILTER_SETTING_TTL = 5 * 60 * 1000; // 5 minutes

export async function loadFilterSetting(setFilterEnabledFn) {
  try {
    const raw = localStorage.getItem(FILTER_SETTING_KEY);
    if (raw) {
      const { ts, enabled } = JSON.parse(raw);
      if (Date.now() - ts < FILTER_SETTING_TTL) {
        setFilterEnabledFn(enabled);
        return;
      }
    }
  } catch (_) {}

  try {
    const snap = await getDoc(doc(db, "settings", "global"));
    const enabled = snap.exists() ? (snap.data().filterEnabled ?? true) : true;
    localStorage.setItem(FILTER_SETTING_KEY, JSON.stringify({ ts: Date.now(), enabled }));
    setFilterEnabledFn(enabled);
  } catch (_) {
    // On error default to filter ON (safe fallback)
    setFilterEnabledFn(true);
  }
}

/* ── FEATURE TOGGLE SETTINGS (marketplace, reviews) ── */
export async function loadFeatureToggle(featureKey, defaultVal = true) {
  const cacheKey = `iitmandi_${featureKey}_v1`;
  try {
    const raw = localStorage.getItem(cacheKey);
    if (raw) {
      const { ts, enabled } = JSON.parse(raw);
      if (Date.now() - ts < FILTER_SETTING_TTL) return enabled;
    }
  } catch (_) {}

  try {
    const snap = await getDoc(doc(db, "settings", "global"));
    const enabled = snap.exists() ? (snap.data()[featureKey] ?? defaultVal) : defaultVal;
    localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), enabled }));
    return enabled;
  } catch (_) {
    return defaultVal;
  }
}
