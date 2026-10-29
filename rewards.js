/* =============================================================================
   rewards.js — referral reward tiers, streak badges, unlockable themes.
   Referral counts are SERVER-VERIFIED: they live in referrals/{deviceId},
   which only the Cloudflare worker (/api/ref/claim) can write. Streak tiers
   are client-local (localStorage) — accepted low-stakes risk: someone editing
   their own localStorage can only award themselves a cosmetic.
   Bare-specifier module: listed in _headers (max-age=0) + sw.js FORCE_RELOAD.
   ============================================================================= */

import { db, getDeviceId, getStreak, showToast } from "./firebase-config.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

export const REFERRAL_TIERS = [
  { need: 1,  id: "connector",  name: "Connector",     emoji: "🤝", unlock: "Badge next to your nickname" },
  { need: 3,  id: "recruiter",  name: "Recruiter",     emoji: "🧲", unlock: "Nickname colors" },
  { need: 5,  id: "ambassador", name: "Ambassador",    emoji: "🏅", unlock: "Exclusive themes — Aurora & Parashar" },
  { need: 10, id: "legend",     name: "Campus Legend", emoji: "👑", unlock: "Gold profile ring + leaderboard flair" },
];

export const STREAK_TIERS = [
  { need: 3,  id: "onfire",   name: "On Fire",       emoji: "🔥" },
  { need: 7,  id: "master",   name: "Streak Master", emoji: "💎" },
  { need: 14, id: "midnight", name: "Midnight+",     emoji: "🌌", unlock: "Midnight+ theme" },
  { need: 30, id: "ironwill", name: "Iron Will",     emoji: "🏔️" },
];

/* The institute's 10 hostels — 5 South, 5 North. Canonical spellings mirror
   HOSTELS in iit-mandi-knowledge.js (source: infra.iitmandi.ac.in). Keep in
   sync with REF_HOSTELS in _worker.js — the server validates against its copy. */
export const HOSTELS = [
  "Mani Mahesh", "Nako", "Parashar", "Chandrataal", "Renuka",
  "Dashir", "Suvalsar", "Surajtal", "Vyas Kund", "Gauri Kund",
  "Ganga", "Saraswati",
];

/* Names an earlier build offered, mapped to their canonical form. "Rewalsar"
   and "Beas Kund" were never IIT Mandi hostels; they fall through to "" so a
   student who picked one is prompted to choose again rather than scoring for
   a hostel that doesn't exist. */
export const LEGACY_HOSTELS = {
  "Gauri": "Gauri Kund",
  "Manimahesh": "Mani Mahesh",
};

/** Normalize a stored hostel string to its canonical name ("" if unrecognized). */
export function canonicalHostel(name) {
  const n = String(name || "").trim();
  if (HOSTELS.includes(n)) return n;
  return LEGACY_HOSTELS[n] || "";
}

export const NICK_COLORS = ["c1", "c2", "c3", "c4", "c5", "c6"]; // .nick-c1 … .nick-c6

const STATE_KEY = "rewardState_v1";
const STATE_TTL = 10 * 60 * 1000;

/** { activated, hostel, streak } — activated/hostel from Firestore (server-written). */
export async function getRewardState(force = false) {
  const streak = getStreak();
  if (!force) {
    try {
      const raw = JSON.parse(localStorage.getItem(STATE_KEY) || "null");
      if (raw && Date.now() - raw.ts < STATE_TTL) return { ...raw.state, streak };
    } catch (_) {}
  }
  let state = { activated: 0, hostel: "" };
  try {
    const snap = await getDoc(doc(db, "referrals", getDeviceId()));
    if (snap.exists()) {
      const d = snap.data();
      state = { activated: d.activated || 0, hostel: d.hostel || "" };
    }
  } catch (_) {}
  try { localStorage.setItem(STATE_KEY, JSON.stringify({ ts: Date.now(), state })); } catch (_) {}
  return { ...state, streak };
}

export function earnedReferralTiers(activated) {
  return REFERRAL_TIERS.filter(t => activated >= t.need);
}

export function earnedStreakTiers(streak) {
  return STREAK_TIERS.filter(t => streak >= t.need);
}

/** Highest badge to stamp next to the nickname in posts/comments ("" = none). */
export function topBadge(state) {
  const ref = earnedReferralTiers(state.activated).pop();
  const str = earnedStreakTiers(state.streak).pop();
  // Referral badges outrank streak badges — they're the growth incentive.
  return ref?.emoji || str?.emoji || "";
}

/** Whitelist for rendering authorBadge from Firestore (spoof containment). */
export const BADGE_WHITELIST = new Set([
  ...REFERRAL_TIERS.map(t => t.emoji),
  ...STREAK_TIERS.map(t => t.emoji),
]);

export function renderBadge(badge) {
  return badge && BADGE_WHITELIST.has(badge) ? ` <span class="author-badge" title="Earned badge">${badge}</span>` : "";
}

/* Convenience for post/comment create paths (sync — uses cached state only,
   so a fresh unlock appears on the next post after the cache refreshes). */
export function topBadgeCached() {
  try {
    const raw = JSON.parse(localStorage.getItem(STATE_KEY) || "null");
    return topBadge({ activated: raw?.state?.activated || 0, streak: getStreak() });
  } catch (_) { return ""; }
}

/* ── THEMES ──────────────────────────────────────────────────────────────── */

export const REWARD_THEMES = [
  { id: "aurora",       name: "Aurora",    emoji: "🌌", needsReferrals: 5 },
  { id: "parashar",     name: "Parashar",  emoji: "🏔️", needsReferrals: 5 },
  { id: "midnightplus", name: "Midnight+", emoji: "🌃", needsStreak: 14 },
];

export function unlockedThemes(state) {
  return REWARD_THEMES.filter(t =>
    (t.needsReferrals && state.activated >= t.needsReferrals) ||
    (t.needsStreak && state.streak >= t.needsStreak));
}

/** Apply a reward theme (persists via the same localStorage key the theme
    boot snippet on every page reads). Returns false if still locked. */
export function applyRewardTheme(themeId, state) {
  const theme = REWARD_THEMES.find(t => t.id === themeId);
  if (!theme) return false;
  if (!unlockedThemes(state).some(t => t.id === themeId)) {
    showToast("🔒 Locked — check the Rewards tab to see how to earn it", "info");
    return false;
  }
  localStorage.setItem("theme", themeId);
  document.documentElement.setAttribute("data-theme", themeId);
  showToast(`${theme.emoji} ${theme.name} theme applied!`);
  return true;
}

/* ── NICKNAME COLOR ──────────────────────────────────────────────────────── */

export function nickColorClass() {
  const c = localStorage.getItem("nickColor") || "";
  return NICK_COLORS.includes(c) ? `nick-${c}` : "";
}

export function setNickColor(color, state) {
  if (state.activated < 3) {
    showToast("🔒 Invite 3 friends to unlock nickname colors", "info");
    return false;
  }
  if (color && !NICK_COLORS.includes(color)) return false;
  if (color) localStorage.setItem("nickColor", color);
  else localStorage.removeItem("nickColor");
  return true;
}

/* ── HOSTEL (for the hostel-vs-hostel leaderboard) ───────────────────────── */

export async function setHostel(hostel) {
  if (!HOSTELS.includes(hostel)) return false;
  try {
    const resp = await fetch("/api/ref/hostel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: getDeviceId(), hostel })
    });
    if (resp.ok) {
      localStorage.removeItem(STATE_KEY); // force refresh
      showToast(`🏠 Repping ${hostel}!`);
      return true;
    }
  } catch (_) {}
  showToast("Couldn't save hostel — try again", "error");
  return false;
}
