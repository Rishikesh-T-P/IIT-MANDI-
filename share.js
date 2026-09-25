/* =============================================================================
   share.js — WhatsApp-first share sheet + referral links + contextual nudges
   Bare-specifier module (like notifications-2.js): served max-age=0 via
   _headers and force-reloaded by sw.js, so never rename with ?v=.

   Usage:
     import { openShareSheet, maybeNudge, getRefLink } from "./share.js";
     openShareSheet({ context: "bus" });
     maybeNudge("askCampus");
   ============================================================================= */

import { getDeviceId, getRefCode, getStreak, showToast, trackGrowth } from "./firebase-config.js";

const ORIGIN = "https://iitmandiforum.pages.dev";

/* Prefilled messages per context — casual Hinglish, the way links actually get
   forwarded in campus WhatsApp groups. {link} is replaced with the ref link. */
const SHARE_MESSAGES = {
  app:        "Yo! IIT Mandi ka apna app try kiya? 🏔️ Live bus tracking, mess menu, PYQs, anonymous forum, marketplace — sab ek jagah. Install kar le: {link}",
  bus:        "Bus kab aayegi? 🚌 Live location + full timetable yahan dekh: {link}",
  askCampus:  "Campus ka koi bhi sawaal — mess menu, bus, calendar, contacts — AI se puchho, turant jawab 🤖 {link}",
  post:       "Ye post dekh 👀 {link}",
  community:  "Is community mein aaja 🏘️ {link}",
  marketplace:"Campus marketplace pe ye dekha? 🛒 {link}",
  lost:       "Lost & Found — kisi ne dekha ho toh batao 🧳 {link}",
  menu:       "Aaj ka mess menu 🍛 {link}",
  timetable:  "Apna timetable yahan set kar le 🗓️ Next class, free slots, bus hop — sab auto: {link}",
  streak:     "IIT Mandi Campus app pe meri streak dekh 🔥 Tu bhi aaja: {link}",
  reward:     "IIT Mandi Campus app pe rewards mil rahe hain 🎁 Invite karne pe exclusive themes + badges. Aaja: {link}",
};

const CONTEXT_TITLES = {
  app: "Invite your batchmates 🎁",
  bus: "Share the live bus map",
  askCampus: "Share Ask Campus",
  post: "Share this post",
  community: "Share this community",
  marketplace: "Share this listing",
  lost: "Spread the word",
  menu: "Send today's menu",
  timetable: "Share My Timetable",
  streak: "Show off your streak",
  reward: "Invite & earn rewards",
};

/** Referral link that deep-links to the content being shared, not just home. */
export async function getRefLink(path = "/") {
  const code = await getRefCode();
  const url = new URL(path, ORIGIN);
  url.searchParams.set("ref", code);
  return url.toString();
}

/* Register this device's code→deviceId mapping server-side (once). Credit can
   only flow to registered codes, and only the server writes the mapping. */
async function ensureRegistered() {
  if (localStorage.getItem("refRegistered")) return;
  try {
    const resp = await fetch("/api/ref/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: getDeviceId() })
    });
    if (resp.ok) localStorage.setItem("refRegistered", "1");
  } catch (_) {}
}

/* ── SHARE SHEET ─────────────────────────────────────────────────────────── */

let _sheetEl = null;

/**
 * Open the bottom share sheet.
 * @param {object} opts
 *   context — key into SHARE_MESSAGES (default "app")
 *   path    — deep link path+query (default current page path+search sans ref)
 *   text    — override message body ({link} placeholder supported)
 *   title   — override sheet title
 */
export async function openShareSheet(opts = {}) {
  const context = SHARE_MESSAGES[opts.context] ? opts.context : "app";
  let path = opts.path;
  if (!path) {
    const u = new URL(location.href);
    u.searchParams.delete("ref");
    path = u.pathname + u.search;
  }
  ensureRegistered();
  trackGrowth("sharesOpened");

  const link = await getRefLink(path);
  const message = (opts.text || SHARE_MESSAGES[context]).replace("{link}", link);
  const title = opts.title || CONTEXT_TITLES[context] || CONTEXT_TITLES.app;

  closeShareSheet();
  const overlay = document.createElement("div");
  overlay.className = "share-sheet-overlay";
  overlay.innerHTML = `
    <div class="share-sheet" role="dialog" aria-label="Share">
      <div class="share-sheet-handle"></div>
      <h3 class="share-sheet-title">${title}</h3>
      <p class="share-sheet-sub">Invite friends → unlock badges, themes &amp; more 🎁</p>
      <div class="share-sheet-actions">
        <button type="button" class="share-btn share-btn-wa" data-act="whatsapp">
          <span class="share-btn-ico">🟢</span> Share on WhatsApp
        </button>
        <button type="button" class="share-btn" data-act="native">
          <span class="share-btn-ico">📤</span> More apps
        </button>
        <div class="share-sheet-row">
          <button type="button" class="share-btn share-btn-half" data-act="copy">
            <span class="share-btn-ico">📋</span> Copy link
          </button>
          <button type="button" class="share-btn share-btn-half" data-act="qr">
            <span class="share-btn-ico">🔳</span> Show QR
          </button>
        </div>
      </div>
      <button type="button" class="share-sheet-close" data-act="close">Close</button>
    </div>`;

  overlay.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act && e.target === overlay) { closeShareSheet(); return; }
    if (!act) return;
    switch (act) {
      case "whatsapp": {
        trackGrowth("sharesCompleted");
        trackGrowth("sharesWhatsapp");
        const wa = "https://wa.me/?text=" + encodeURIComponent(message);
        window.open(wa, "_blank", "noopener");
        closeShareSheet();
        break;
      }
      case "native": {
        if (navigator.share) {
          try {
            await navigator.share({ title: "IIT Mandi Campus", text: message });
            trackGrowth("sharesCompleted");
          } catch (_) { /* user cancelled */ }
        } else {
          copyText(message);
        }
        closeShareSheet();
        break;
      }
      case "copy": {
        copyText(message);
        trackGrowth("sharesCompleted");
        break;
      }
      case "qr": {
        showQrOverlay(link);
        break;
      }
      case "close": closeShareSheet(); break;
    }
  });

  document.body.appendChild(overlay);
  _sheetEl = overlay;
  requestAnimationFrame(() => overlay.classList.add("open"));
}

export function closeShareSheet() {
  if (!_sheetEl) return;
  const el = _sheetEl;
  _sheetEl = null;
  el.classList.remove("open");
  setTimeout(() => el.remove(), 250);
}

function copyText(text) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(
      () => showToast("📋 Copied — paste it in any group!"),
      () => legacyCopy(text)
    );
  } else legacyCopy(text);
}

function legacyCopy(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand("copy"); showToast("📋 Copied!"); } catch (_) {}
  ta.remove();
}

/* ── QR OVERLAY ──────────────────────────────────────────────────────────── */

let _qrLibPromise = null;
function loadQrLib() {
  if (window.qrcode) return Promise.resolve(window.qrcode);
  if (!_qrLibPromise) {
    _qrLibPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "/vendor/qrcode/qrcode.js";
      s.onload = () => resolve(window.qrcode);
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  return _qrLibPromise;
}

export async function showQrOverlay(link) {
  let svg = "";
  try {
    const qrcode = await loadQrLib();
    const qr = qrcode(0, "M");
    qr.addData(link);
    qr.make();
    svg = qr.createSvgTag({ cellSize: 6, margin: 3, scalable: true });
  } catch (_) {
    showToast("QR generator failed to load", "error");
    return;
  }
  const o = document.createElement("div");
  o.className = "qr-overlay";
  o.innerHTML = `
    <div class="qr-card">
      <div class="qr-box">${svg}</div>
      <div class="qr-caption">📱 Scan to open IIT Mandi Campus<br>
      <span>Screenshot this &amp; post it on your hostel group / notice board</span></div>
      <button type="button" class="share-sheet-close">Close</button>
    </div>`;
  o.addEventListener("click", (e) => {
    if (e.target === o || e.target.closest(".share-sheet-close")) o.remove();
  });
  document.body.appendChild(o);
  trackGrowth("qrShown");
}

/* ── CONTEXTUAL NUDGES ───────────────────────────────────────────────────── */

/* One nudge per 10 days, app-wide across every trigger. IIT Mandi is a closed
   ~2.5k-student campus, not an open funnel: a student runs out of people to
   invite in a couple of weeks, after which a frequent nudge just reads as
   spam. Widened from 3d when the triggers below were broadened from rare
   producer actions (posting, GPS sharing) to the high-traffic viewer paths. */
const NUDGE_MIN_GAP_MS = 10 * 24 * 60 * 60 * 1000;

const NUDGE_COPY = {
  askCampus: "Ask Campus just saved you time 🤖 Send it to your group?",
  bus:       "Thanks for sharing your GPS 🙏 Tell your batch the bus map exists?",
  post:      "Posted! 🎉 Communities grow when you invite people…",
  timetable: "Your timetable's all set 🗓️ Batchmates still screenshotting theirs?",
  busLive:   "Bus map saved you a wait? 🚌 Your batch group would want this.",
  app:       "Enjoying the app? Your batchmates would too 👀",
};

/* Where each trigger's Share button points. Triggers whose name differs from
   their share context (or that deep-link into the feature) are listed here;
   anything absent shares its own context at "/". */
const NUDGE_TARGET = {
  post:      { context: "community" },
  busLive:   { context: "bus",       path: "/bus.html?tab=live" },
  bus:       { context: "bus",       path: "/bus.html?tab=live" },
  timetable: { context: "timetable", path: "/study/timetable.html" },
};

/**
 * Maybe show a small share nudge. Rules: never in the user's first session,
 * at most one nudge per 3 days across all triggers.
 */
export function maybeNudge(trigger = "app") {
  try {
    const firstSeen = localStorage.getItem("firstSeen");
    const today = new Date().toISOString().slice(0, 10);
    if (!firstSeen || firstSeen === today) return; // not on day one
    const last = parseInt(localStorage.getItem("nudge_last") || "0", 10);
    if (Date.now() - last < NUDGE_MIN_GAP_MS) return;
    localStorage.setItem("nudge_last", String(Date.now()));
  } catch (_) { return; }
  renderNudge(trigger);
}

function renderNudge(trigger = "app") {
  const copy = NUDGE_COPY[trigger] || NUDGE_COPY.app;
  const bar = document.createElement("div");
  bar.className = "share-nudge";
  bar.innerHTML = `
    <span class="share-nudge-text">${copy}</span>
    <button type="button" class="share-nudge-btn">Share 📲</button>
    <button type="button" class="share-nudge-x" aria-label="Dismiss">✕</button>`;
  bar.querySelector(".share-nudge-btn").addEventListener("click", () => {
    bar.remove();
    const t = NUDGE_TARGET[trigger] || { context: trigger };
    openShareSheet(t);
  });
  bar.querySelector(".share-nudge-x").addEventListener("click", () => bar.remove());
  document.body.appendChild(bar);
  requestAnimationFrame(() => bar.classList.add("show"));
  setTimeout(() => { bar.classList.remove("show"); setTimeout(() => bar.remove(), 400); }, 12000);
  trackGrowth("nudgeShown");
}

/* ── WEEKLY INVITE REMINDER ──────────────────────────────────────────────────
   For regulars only: once a week, quietly suggest inviting batchmates.
   "Regular" = first seen ≥ 7 days ago and visiting today. Runs on import,
   so it fires on any page that uses the share module (home, communities,
   bus, profile). */
(function weeklyInviteTick() {
  try {
    const firstSeen = localStorage.getItem("firstSeen");
    if (!firstSeen) return;
    if (Date.now() - new Date(firstSeen).getTime() < 7 * 24 * 60 * 60 * 1000) return;
    const last = parseInt(localStorage.getItem("invite_nudge_last") || "0", 10);
    if (Date.now() - last < 7 * 24 * 60 * 60 * 1000) return;
    localStorage.setItem("invite_nudge_last", String(Date.now()));
    const show = () => setTimeout(() => renderNudge("app"), 5000);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", show);
    else show();
  } catch (_) {}
})();

/* ── STREAK CHIP ─────────────────────────────────────────────────────────────
   Pages opt in by placing <button id="streakChip" class="streak-chip"> in the
   nav; this fills it, pulses on milestones, and wires the tap popover. */

const STREAK_STEPS = [3, 7, 14, 30, 60, 100];

export function initStreakChip() {
  const chip = document.getElementById("streakChip");
  if (!chip) return;
  const count = getStreak();
  if (count < 1) return;
  chip.textContent = `🔥 ${count}`;
  chip.style.display = "inline-flex";
  chip.title = `${count}-day visit streak`;

  window.addEventListener("streak-milestone", () => chip.classList.add("milestone"));

  chip.addEventListener("click", () => {
    const existing = document.getElementById("streakPop");
    if (existing) { existing.remove(); return; }
    const next = STREAK_STEPS.find(s => s > count) || count;
    const prev = [...STREAK_STEPS].reverse().find(s => s <= count) || 0;
    const pct = next === count ? 100 : Math.round(((count - prev) / (next - prev)) * 100);
    const pop = document.createElement("div");
    pop.id = "streakPop";
    pop.className = "streak-pop";
    pop.innerHTML = `
      <b>🔥 ${count}-day streak</b><br>
      Visit every day to keep it alive.
      <div class="streak-pop-bar"><div class="streak-pop-fill" style="width:${pct}%"></div></div>
      ${next > count ? `${next - count} day${next - count === 1 ? "" : "s"} to the <b>${next}-day</b> milestone 🏆` : "You've hit every milestone 👑"}
      <div style="margin-top:10px"><button type="button" class="share-nudge-btn" style="width:100%" data-act="brag">Challenge a friend 📲</button></div>`;
    const r = chip.getBoundingClientRect();
    pop.style.top = Math.round(r.bottom + 8) + "px";
    pop.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + "px";
    pop.querySelector('[data-act="brag"]').addEventListener("click", () => {
      pop.remove();
      // Brag with an image card — far more forwardable than a bare link.
      import("./share-cards.js")
        .then(m => m.shareStreakCard(count))
        .catch(() => openShareSheet({ context: "streak" }));
    });
    document.body.appendChild(pop);
    const dismiss = (e) => {
      if (!pop.contains(e.target) && e.target !== chip) { pop.remove(); document.removeEventListener("click", dismiss); }
    };
    setTimeout(() => document.addEventListener("click", dismiss), 0);
  });
}

// Auto-init on pages that ship the chip element.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initStreakChip);
} else {
  initStreakChip();
}
