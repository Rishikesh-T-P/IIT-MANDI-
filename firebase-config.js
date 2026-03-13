import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getFirestore, doc, setDoc, addDoc, collection, increment, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDoo47VhkVWorwUD1v-7oNej2MgWOivMck",
  authDomain: "iit-mandi-valentine.firebaseapp.com",
  projectId: "iit-mandi-valentine",
  storageBucket: "iit-mandi-valentine.firebasestorage.app",
  messagingSenderId: "523586914153",
  appId: "1:523586914153:web:636cd435f9cb80aeae5ff8"
};

const app = initializeApp(firebaseConfig);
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
export async function verifyAdminSession() {
  const token = sessionStorage.getItem("adminToken");
  if (!token || token.length !== 64) return false;
  try {
    const resp = await fetch("/api/admin-auth", {
      headers: { "Authorization": `Bearer ${token}` },
    });
    return resp.ok;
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
  try {
    await setDoc(doc(db, "analytics", "overview"), { totalVisits: increment(1) }, { merge: true });
    await setDoc(doc(db, "analytics", today), { visits: increment(1) }, { merge: true });
  } catch (_) { /* quota errors silently ignored */ }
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
  const token = sessionStorage.getItem("adminToken") || sessionStorage.getItem("modToken") || "";
  try {
    await addDoc(collection(db, "adminLogs"), {
      action,
      targetId: String(targetId || ""),
      targetNickname: String(targetNickname || ""),
      adminToken: token.slice(0, 8), // first 8 chars only — enough for audit, not re-auth
      timestamp: serverTimestamp()
    });
  } catch (_) { /* silently ignored */ }
}

// Kick off daily visit tracking immediately (once per day, non-blocking)
trackVisit().catch(() => {});

export function showToast(message, type = "success") {
  let container = document.getElementById("toastContainer");
  if (!container) {
    container = document.createElement("div");
    container.id = "toastContainer";
    container.className = "toast-container";
    document.body.appendChild(container);
  }
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  requestAnimationFrame(() => setTimeout(() => toast.classList.add("show"), 10));
  setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 400);
  }, 3000);
}
