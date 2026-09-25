/**
 * bus.js — Campus Bus Tracker
 * Schedule logic (zero Firestore reads), live GPS tracking (minimal writes).
 */

import { db, showToast, loadFeatureToggle, trackFeatureOpen } from "./firebase-config.js";
trackFeatureOpen("busTracker");
import {
  HRTC, IIT_MANDI_SHUTTLE, parseTime, getTodayType, getShuttleSchedule,
  getMandiSchedule, getNextBuses, getTodayLabel,
  isSummerSchedule, SUMMER_WINDOW, DAY_LABELS,
  getPrevBusMins, getSummerDayClass
} from "./bus-data.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { getSupabase } from "./supabase-config.js";
import {
  routePath, routeStops, routeTotalLen, snapToRoute, pointAtDistance, etaToStop,
  setActiveRoute, activeRouteId, ROUTE_IDS
} from "./bus-geometry-2.js";
import { fireWithSW, shouldNotify } from "./notifications-2.js";

/* ── STATE ─────────────────────────────────────────────────────────── */
let currentTab = "next";
let currentLocation = "south";
let schedFilter = "all";
let schedPastExpanded = false;   // "Show earlier (N)" expander state (survives re-renders)
let schedPreview = "today";      // "today" | "wk" | "hol" — day-preview toggle
let selectedBus = null;
let gpsSharingActive = false;
let gpsSelectedBus = null;
let refreshTimer = null;

const ALL_BUSES = ["A","B","C","D","E","F","G","H"];

/* Per-letter colored chips — deterministic golden-angle hue so Bus A is the
   same color on the Schedule table, Next Bus cards and the Live selector. */
function busHue(letter) {
  const i = letter.toUpperCase().charCodeAt(0) - 65; // A=0
  return Math.round((i * 137.508 + 18) % 360);       // +18 keeps A off pure red (HRTC's color)
}
function busChipHTML(letter) {
  return `<span class="bus-chip" style="--chip-h:${busHue(letter)}">${letter}</span>`;
}
function busChipsHTML(list) {
  return (list || []).map(b =>
    /^[A-Za-z]$/.test(b) ? busChipHTML(b.toUpperCase()) : `<span class="bus-chip bus-chip-txt">${b}</span>`
  ).join("");
}
/* A slot can carry the unlettered interval shuttle, one or more lettered
   buses, or BOTH — some weekday morning slots run an extra lettered bus
   alongside the shuttle, i.e. two vehicles at the same departure time. */
function isLetter(b) { return /^[A-Za-z]$/.test(b); }
/* "Bus " reads wrong in front of a Shuttle chip, so only prefix when every
   entry in the slot is a bus letter. */
function busPrefix(buses) {
  const list = Array.isArray(buses) ? buses : [buses];
  return list.length && list.every(isLetter) ? "Bus " : "";
}
/* Prose label: "Bus C/D" when all lettered, "Shuttle" for the plain interval
   service, and "Shuttle + Bus E" when an extra runs alongside it. */
function busLabel(buses) {
  const list = Array.isArray(buses) ? buses : [buses];
  const letters = list.filter(isLetter);
  const others = list.filter(b => !isLetter(b));
  if (!letters.length) return others.join("/") || "Shuttle";
  const lettered = `Bus ${letters.join("/")}`;
  return others.length ? `${others.join("/")} + ${lettered}` : lettered;
}

/* ── INIT ──────────────────────────────────────────────────────────── */
(async () => {
  const enabled = await loadFeatureToggle("busTrackerEnabled", true);
  if (!enabled) {
    document.querySelector(".bus-page").innerHTML = `
      <div style="text-align:center;padding:80px 20px">
        <div style="font-size:48px;margin-bottom:16px">🚌</div>
        <h2 style="color:var(--text);margin-bottom:8px">Bus Tracker Disabled</h2>
        <p style="color:var(--text2);font-size:14px">The admin has temporarily disabled the bus tracker.</p>
        <a href="/" class="btn-ghost" style="margin-top:16px;display:inline-block">← Back to Home</a>
      </div>`;
    return;
  }

  // Set today label — keep it to just the day classification. The
  // summer-schedule announcement lives in the banner below so we don't
  // repeat the word "Summer" two or three times in a row.
  const summer = isSummerSchedule();
  const scheduleTag = summer
    ? (getTodayType() === "weekday" ? "Mon–Sat" : "Sun & Holiday")
    : (getTodayType() === "weekday" ? "Mon-Fri" : "Weekend/Holiday");
  document.getElementById("busToday").innerHTML =
    `Today: <strong>${getTodayLabel()}</strong> &mdash; Schedule: ${scheduleTag}`;

  if (summer) {
    const banner = document.createElement("div");
    banner.setAttribute("role", "status");
    banner.className = "summer-banner";
    const daysLeft = Math.max(0, Math.ceil((new Date(SUMMER_WINDOW.end + "T23:59:59") - Date.now()) / 86400000));
    banner.innerHTML = `🌞 <strong>Summer schedule active</strong><span class="sb-count">reverts in ${daysLeft} day${daysLeft === 1 ? "" : "s"}</span>`;
    const today = document.getElementById("busToday");
    today?.parentNode?.insertBefore(banner, today.nextSibling);

    // Summer day classes are Mon–Sat / Sun & Hol, not Weekday / Weekend
    const wkBtn = document.querySelector('#schedPreviewCtl .sp-btn[data-p="wk"]');
    const holBtn = document.querySelector('#schedPreviewCtl .sp-btn[data-p="hol"]');
    if (wkBtn) wkBtn.textContent = "Mon–Sat";
    if (holBtn) holBtn.textContent = "Sun & Hol";
  }

  loadBusNotice();

  renderNextBuses();
  renderSchedule();
  buildBusSelectGrid();

  // Auto-refresh next bus every 15s for snappy feel
  refreshTimer = setInterval(() => {
    if (currentTab === "next") renderNextBuses();
  }, 15000);

  // Live countdown ticker — updates ETAs every second without full re-render
  setInterval(updateCountdowns, 1000);

  // Keep the schedule's "now" divider fresh (never auto-scrolls the user)
  setInterval(() => {
    if (currentTab === "schedule" && schedPreview === "today") renderSchedule();
  }, 60000);

  // Deep link: /bus.html?tab=live (or #live) opens straight into Live.
  const wantTab = new URLSearchParams(location.search).get("tab") || (location.hash === "#live" ? "live" : "");
  if (wantTab === "live") {
    const b = document.querySelector('.bus-tab[data-tab="live"]');
    if (b) switchTab("live", b);
  } else {
    maybeShowLivePromo();   // one-time nudge toward the new Live feature
  }
})();

/* One-time tappable promo for the Live feature (shows once per device). */
function maybeShowLivePromo() {
  try { if (localStorage.getItem("bus_live_promo_seen") === "1") return; } catch (_) {}
  setTimeout(() => {
    if (document.getElementById("livePromo")) return;
    const el = document.createElement("div");
    el.className = "live-promo"; el.id = "livePromo";
    el.innerHTML = `<span style="font-size:18px">🚌</span><span>New: see buses <b>live in 3D</b> — tap to try</span><span class="lp-x">✕</span>`;
    el.addEventListener("click", (e) => {
      const dismiss = e.target.classList.contains("lp-x");
      el.remove();
      if (!dismiss) { const b = document.querySelector('.bus-tab[data-tab="live"]'); if (b) switchTab("live", b); }
    });
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 8000);
    try { localStorage.setItem("bus_live_promo_seen", "1"); } catch (_) {}
  }, 1200);
}

/* One-time nudge toward Ride Mode when the Live map opens (once per device). */
function maybeShowPovPromo() {
  try { if (localStorage.getItem("bus_pov_promo_seen") === "1") return; } catch (_) {}
  setTimeout(() => {
    if (pov || document.getElementById("povPromo")) return;
    const host = document.getElementById("liveMap");
    if (!host) return;
    const el = document.createElement("div");
    el.className = "pov-promo"; el.id = "povPromo";
    el.innerHTML = `<span class="pp-ico">🪟</span>
      <span class="pp-txt"><b>NEW · Ride Mode</b><span>Sit inside the bus — look around 360°, hear the engine, ride the hairpins</span></span>
      <button type="button" class="pp-go">Hop on</button><button type="button" class="pp-x" aria-label="dismiss">✕</button>`;
    const seen = () => { try { localStorage.setItem("bus_pov_promo_seen", "1"); } catch (_) {} };
    el.querySelector(".pp-go").addEventListener("click", () => { seen(); el.remove(); povRideBest(); });
    el.querySelector(".pp-x").addEventListener("click", () => { seen(); el.remove(); });
    host.appendChild(el);
    setTimeout(() => { if (el.isConnected) { seen(); el.remove(); } }, 18000);
  }, 2600);
}

/* ── ADMIN BUS NOTICE (settings/busNotice — schedule changes without a deploy) ── */
async function loadBusNotice() {
  let notice = "";
  try {
    const cached = JSON.parse(sessionStorage.getItem("bus_notice_cache") || "null");
    if (cached && Date.now() - cached.ts < 10 * 60 * 1000) {
      notice = cached.notice || "";
    } else {
      const snap = await getDoc(doc(db, "settings", "busNotice"));
      notice = snap.exists() ? (snap.data().notice || "") : "";
      sessionStorage.setItem("bus_notice_cache", JSON.stringify({ ts: Date.now(), notice }));
    }
  } catch (_) { return; }
  if (!notice) return;
  const banner = document.createElement("div");
  banner.setAttribute("role", "alert");
  banner.style.cssText = "margin:12px 16px;padding:10px 14px;background:rgba(255,68,68,.12);border:1px solid #ff4444;border-radius:10px;font-size:13px;color:var(--text);line-height:1.5";
  banner.textContent = "📢 " + notice;
  const today = document.getElementById("busToday");
  today?.parentNode?.insertBefore(banner, today.nextSibling);
}

/* ── TAB SWITCHING ─────────────────────────────────────────────────── */
window.switchTab = function(tab, btn) {
  currentTab = tab;
  document.querySelectorAll(".bus-tab").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");

  document.getElementById("panelNext").style.display     = tab === "next"     ? "" : "none";
  document.getElementById("panelSchedule").style.display  = tab === "schedule" ? "" : "none";
  document.getElementById("panelCivil").style.display     = tab === "civil"    ? "" : "none";
  document.getElementById("panelLive").style.display      = tab === "live"     ? "" : "none";

  if (tab === "next") renderNextBuses();
  if (tab === "schedule") { renderSchedule(); scrollToCurrentTime(); }
  if (tab === "civil") { renderCivilPanel(); scrollCivilToCurrentTime(); }
  if (tab === "live") initLiveTab();
  if (tab === "live") bumpLiveNudge();
};

/* The GPS-sharing nudge below only reaches contributors, who are a small slice
   of Bus Tracker traffic. Most students just watch the live map — count those
   opens too and suggest sharing on the 3rd, then every 15th. share.js caps the
   actual frequency, so this only ever proposes a moment, never forces one. */
function bumpLiveNudge() {
  try {
    const n = (parseInt(localStorage.getItem("bus_live_views") || "0", 10) || 0) + 1;
    localStorage.setItem("bus_live_views", String(n));
    if (n === 3 || (n > 3 && n % 15 === 0)) {
      setTimeout(() => {
        import("./share.js").then(m => m.maybeNudge("busLive")).catch(() => {});
      }, 4000);
    }
  } catch (_) {}
}

/* ── CIVIL BUSES TAB ───────────────────────────────────────────────── */
let civilFilter = "all";

window.setCivilFilter = function(f, btn) {
  civilFilter = f;
  document.querySelectorAll("#civilFilters .sched-filter").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  renderCivilPanel();
  scrollCivilToCurrentTime();
};

function renderCivilPanel() {
  const tbody = document.getElementById("civilBody");
  if (!tbody) return;
  const now = new Date();
  const currentMins = now.getHours() * 60 + now.getMinutes();

  const rows = HRTC
    .filter(h => {
      if (civilFilter === "m2k") return h.from === "Mandi";
      if (civilFilter === "k2m") return h.to === "Mandi";
      return true;
    })
    .map(h => ({
      time: h.dep,
      mins: parseTime(h.dep),
      operator: h.type || "HRTC",
      route: `${h.from} → ${h.to}`
    }))
    .sort((a, b) => a.mins - b.mins);

  let currentIdx = -1;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].mins >= currentMins) { currentIdx = i; break; }
  }

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="3" style="text-align:center;padding:18px;color:var(--text2)">No buses</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((r, i) => {
    const isPast = r.mins < currentMins;
    const isCurrent = i === currentIdx;
    const cls = isCurrent ? "current" : (isPast ? "past" : "");
    return `<tr class="${cls}"><td>${r.time}</td><td>${r.operator}</td><td>${r.route}</td></tr>`;
  }).join("");
}

function scrollCivilToCurrentTime() {
  const scroll = document.getElementById("civilScroll");
  const current = scroll?.querySelector("tr.current");
  if (current && scroll) {
    scroll.scrollTop = Math.max(0, current.offsetTop - 60);
  }
}

/* ── NEXT BUS TAB ──────────────────────────────────────────────────── */
window.setLocation = function(loc, btn) {
  currentLocation = loc;
  document.querySelectorAll(".loc-btn").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  renderNextBuses();
};

function renderNextBuses() {
  const list = document.getElementById("nextBusList");
  const upcoming = getNextBuses(currentLocation, 12);

  if (upcoming.length === 0) {
    list.innerHTML = `
      <div class="no-more-buses">
        <div class="big-icon">😴</div>
        <p>No more buses today from this location.<br>Check the full schedule for tomorrow's timings.</p>
      </div>`;
    return;
  }

  const now = new Date();
  const currentMins = now.getHours() * 60 + now.getMinutes();

  const nowMs = now.getTime();

  // Gap since the previous departure sizes the hero progress bar (capped 60 min).
  let prevMins = null;
  try { prevMins = getPrevBusMins(currentLocation); } catch (_) {}

  list.innerHTML = upcoming.map((bus, i) => {
    const eta = bus.mins - currentMins;
    let etaClass;
    if (eta <= 0) etaClass = "gone";
    else if (eta <= 10) etaClass = "soon";
    else if (eta <= 30) etaClass = "medium";
    else etaClass = "far";

    // Departure timestamp for live countdown
    const depMs = new Date(now).setHours(Math.floor(bus.mins / 60), bus.mins % 60, 0, 0);
    const etaSec = Math.max(0, Math.floor((depMs - nowMs) / 1000));
    const etaText = eta <= 0 ? "Now" : `${eta} min`;

    const chips = busChipsHTML(bus.buses);
    const arriveHtml = bus.arrives ? `<div class="bus-arrives">Arrives ~${bus.arrives}</div>` : "";
    const isFirst = i === 0 && eta > 0;

    const remindKey = `${depMs}`;
    const remindSet = pendingBusReminders.has(remindKey);
    const remindHtml = eta > 6
      ? `<button class="btn-ghost bus-remind-btn${remindSet ? " reminded" : ""}" data-dep="${depMs}" data-name="${busLabel(bus.buses)}" data-route="${bus.route}" style="margin-top:6px;padding:4px 12px;font-size:12px" ${remindSet ? "disabled" : ""}>${remindSet ? "🔔 Reminder set ✓" : "🔔 Remind me 5 min before"}</button>`
      : "";

    if (isFirst) {
      const windowMins = Math.max(1, Math.min(60, bus.mins - (prevMins != null ? prevMins : bus.mins - 60)));
      const pct = Math.max(0, Math.min(100, (1 - eta / windowMins) * 100));
      // Mini route strip: "South ●──○ North" (parentheticals like "(arr …)" stripped)
      const parts = bus.route.replace(/\(.*?\)/g, "").split("→").map(s => s.trim()).filter(Boolean);
      const routeStrip = parts.length >= 2
        ? `<div class="hero-route"><span>${parts[0]}</span><span class="hr-track"><i class="hr-dot on"></i><i class="hr-line"></i><i class="hr-dot"></i></span><span>${parts[parts.length - 1]}</span></div>`
        : `<div class="bus-route">${bus.route}</div>`;
      return `
      <div class="bus-card bus-hero" style="--i:0">
        <div class="bus-card-top">
          <span class="bus-eta ${etaClass}" data-dep="${depMs}">${etaText}</span>
          <span class="bus-name">${busPrefix(bus.buses)}${chips}</span>
          <span class="bus-time">${bus.time}</span>
        </div>
        <div class="bus-route">${bus.route}</div>
        ${arriveHtml}
        <div class="bus-countdown hero-count" data-dep="${depMs}">${formatCountdown(etaSec)}</div>
        <div class="hero-progress"><div class="hero-progress-fill" data-dep="${depMs}" data-window="${windowMins}" style="width:${pct.toFixed(1)}%"></div></div>
        ${routeStrip}
        ${remindHtml}
      </div>`;
    }

    return `
      <div class="bus-card" style="--i:${Math.min(i, 8)}">
        <div class="bus-card-top">
          <span class="bus-eta ${etaClass}" data-dep="${depMs}">${etaText}</span>
          <span class="bus-name">${busPrefix(bus.buses)}${chips}</span>
          <span class="bus-time">${bus.time}</span>
        </div>
        <div class="bus-route">${bus.route}</div>
        ${arriveHtml}
        ${remindHtml}
      </div>`;
  }).join("");
}

/* ── BUS DEPARTURE REMINDERS (local timers — fire while the app is open/backgrounded) ── */
const pendingBusReminders = new Map();

document.getElementById("nextBusList")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".bus-remind-btn");
  if (!btn || btn.disabled) return;
  const depMs = Number(btn.dataset.dep);
  const fireAt = depMs - 5 * 60 * 1000;
  const delay = fireAt - Date.now();
  if (delay <= 0) { showToast("That bus leaves too soon for a reminder!", "error"); return; }

  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission().catch(() => {});
  }

  const timer = setTimeout(() => {
    pendingBusReminders.delete(String(depMs));
    showToast(`🚌 ${btn.dataset.name} (${btn.dataset.route}) leaves in 5 minutes!`);
    if (shouldNotify("tool")) {
      fireWithSW(`🚌 ${btn.dataset.name} leaves in 5 minutes!`, {
        body: btn.dataset.route,
        icon: "/icon.svg",
        badge: "/icon.svg",
        tag: "bus-remind-" + depMs,
        vibrate: [200, 80, 200],
        data: { url: "/bus.html" },
      });
    }
  }, delay);
  pendingBusReminders.set(String(depMs), timer);
  btn.disabled = true;
  btn.textContent = "🔔 Reminder set ✓";
  showToast("Reminder set — keep the app open in the background.");
});

/* ── SCHEDULE TAB ──────────────────────────────────────────────────── */
window.setSchedFilter = function(f, btn) {
  schedFilter = f;
  schedPastExpanded = false;
  document.querySelectorAll(".sched-filter").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  renderSchedule();
  scrollToCurrentTime();
};

window.toggleSchedPast = function() {
  schedPastExpanded = !schedPastExpanded;
  renderSchedule();
};

window.setSchedPreview = function(mode, btn) {
  schedPreview = mode;
  schedPastExpanded = false;
  document.querySelectorAll("#schedPreviewCtl .sp-btn").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  renderSchedule();
  if (mode === "today") scrollToCurrentTime();
  else { const sc = document.getElementById("schedScroll"); if (sc) sc.scrollTop = 0; }
};

/** Local YYYY-MM-DD of a Date. */
function localIsoOf(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

/** Next calendar date (ISO) whose schedule class matches the preview mode. */
function previewDateStr(mode) {
  if (mode === "today") return undefined;
  const d = new Date();
  for (let i = 0; i < 21; i++) {
    const iso = localIsoOf(d);
    const cls = isSummerSchedule(iso)
      ? (getSummerDayClass(iso) === "sh" ? "hol" : "wk")
      : (getTodayType(iso) === "weekday" ? "wk" : "hol");
    if (cls === mode) return iso;
    d.setDate(d.getDate() + 1);
  }
  return undefined;
}

/** Tint class for a day badge label. */
function dayBadgeClass(label) {
  if (!label) return "";
  if (label === "Daily") return "d-daily";
  if (label === "Sat only") return "d-sat";
  if (label.startsWith("Sun") || label.startsWith("Sat,") || label.startsWith("Wknd")) return "d-sun";
  return "d-week"; // Mon–Sat / Mon–Fri
}

function renderSchedule() {
  const tbody = document.getElementById("schedBody");
  const previewing = schedPreview !== "today";
  const dateStr = previewDateStr(schedPreview);
  const sched = getShuttleSchedule(dateStr);
  const summer = sched.type === "summer";
  // Interval-service note (w.e.f 01.08.2026): shown whenever the rendered day
  // uses the new interval grids — hidden while the summer override is active.
  const noteEl = document.getElementById("schedNote");
  if (noteEl) {
    if (summer) { noteEl.style.display = "none"; }
    else {
      noteEl.style.display = "";
      noteEl.innerHTML = `🚌 Shuttle runs <b>every 15 min on weekdays</b> and <b>every 30 min on weekends & holidays</b>, 07:30–22:00 (w.e.f 1 Aug 2026). Mandi-route buses are lettered C–F. <a href="https://oas.iitmandi.ac.in/instituteprocess/common/login.aspx" target="_blank" rel="noopener">Book a seat ↗</a> (Mandi ↔ Kamand buses only).`;
    }
  }
  // Today mode: full week (annotated) — rows that don't run today are dimmed.
  // Preview mode: exactly that day-type's rows (already filtered), no dimming.
  const mandi = previewing ? getMandiSchedule(dateStr) : getMandiSchedule(undefined, { all: true });
  const now = new Date();
  const currentMins = now.getHours() * 60 + now.getMinutes();

  const rows = [];

  // Shuttle rows. During summer we render the FULL table with day tags
  // ("Daily" / "Mon–Sat" / "Sun & Hol"); outside summer the tables are
  // already day-specific so the badge is just today's schedule type.
  const showFullWeek = summer && !previewing;
  const shuttleBadge = summer ? null : (sched.type === "weekday" ? "Mon–Fri" : "Wknd & Hol");
  const pushShuttle = (list, route, tag) => {
    list.forEach(s => {
      const runsToday = !showFullWeek || s.d === "all" || s.d === sched.dayClass;
      rows.push({
        time: s.t, mins: parseTime(s.t), busList: s.b,
        route: route + (s.note ? " · " + s.note : ""), tag,
        days: summer ? (DAY_LABELS[s.d] || "Daily") : shuttleBadge,
        off: !runsToday
      });
    });
  };

  if (schedFilter === "all" || schedFilter === "s2n") {
    pushShuttle(showFullWeek ? sched.fullSouthToNorth : sched.southToNorth, "South → North", "s2n");
  }

  if (schedFilter === "all" || schedFilter === "n2s") {
    pushShuttle(showFullWeek ? sched.fullNorthToSouth : sched.northToSouth, "North → South", "n2s");
  }

  // Mandi routes — day badges from the timetable's day tags
  if (schedFilter === "all" || schedFilter === "mandi") {
    mandi.forEach(r => {
      const route = r.dir === "toNorth" ? "Mandi → North" : "North → Mandi";
      rows.push({
        time: r.dep, mins: parseTime(r.dep), busList: Array.isArray(r.b) ? r.b : [r.b],
        route: route + (r.arr ? ` (arr ${r.arr})` : ""), tag: "mandi",
        days: DAY_LABELS[r.days] || "Daily",
        off: r.runsToday === false
      });
    });
  }

  // HRTC / civil buses
  if (schedFilter === "all" || schedFilter === "hrtc") {
    HRTC.forEach(h => {
      rows.push({
        time: h.dep, mins: parseTime(h.dep),
        buses: h.type || "HRTC", route: `${h.from} → ${h.to}`, tag: "hrtc"
      });
    });
    // IIT Mandi ↔ Kamand shuttle
    IIT_MANDI_SHUTTLE.mandiToKamand.forEach(s => {
      rows.push({
        time: s.t, mins: parseTime(s.t),
        buses: "IIT Bus", route: `Mandi → Kamand${s.note ? " (" + s.note + ")" : ""}`, tag: "hrtc"
      });
    });
    IIT_MANDI_SHUTTLE.kamandToMandi.forEach(s => {
      rows.push({
        time: s.t, mins: parseTime(s.t),
        buses: "IIT Bus", route: `Kamand → Mandi${s.note ? " (" + s.note + ")" : ""}`, tag: "hrtc"
      });
    });
  }

  // Sort by time
  rows.sort((a, b) => a.mins - b.mins);

  // Find the current/next row (only among buses actually running today).
  // Preview mode has no "now" — skip all the timeline chrome.
  let currentIdx = -1;
  if (!previewing) {
    for (let i = 0; i < rows.length; i++) {
      if (!rows[i].off && rows[i].mins >= currentMins) { currentIdx = i; break; }
    }
  }
  const pastCount = previewing ? 0 : rows.filter(r => r.mins < currentMins).length;
  const collapsePast = !previewing && !schedPastExpanded && pastCount > 0;

  const html = [];
  if (pastCount > 0) {
    html.push(`<tr class="sched-expander"><td colspan="3"><button type="button" class="sched-expander-btn" onclick="toggleSchedPast()">${schedPastExpanded ? "▾ Hide earlier buses" : `▴ Show earlier (${pastCount})`}</button></td></tr>`);
  }
  rows.forEach((r, i) => {
    if (i === currentIdx) {
      const hh = String(now.getHours()).padStart(2, "0"), mm = String(now.getMinutes()).padStart(2, "0");
      html.push(`<tr class="sched-now-row"><td colspan="3"><div class="sched-now-wrap"><span class="sched-now-line"></span><span class="sched-now-pill">now · ${hh}:${mm}</span><span class="sched-now-line"></span></div></td></tr>`);
    }
    const isPast = !previewing && r.mins < currentMins;
    const cls = [
      i === currentIdx ? "current" : "",
      (isPast || r.off) ? "past" : "",
      (isPast && collapsePast) ? "sched-past-hidden" : ""
    ].filter(Boolean).join(" ");
    const badge = r.days
      ? ` <span class="sched-day-badge ${dayBadgeClass(r.days)}${r.off ? " off" : ""}">${r.days}${r.off ? " · not today" : ""}</span>`
      : "";
    html.push(`<tr class="${cls}">
      <td>${r.time}</td>
      <td>${r.busList ? busChipsHTML(r.busList) : r.buses}</td>
      <td><span class="sched-route-tag ${r.tag}">${r.route}</span>${badge}</td>
    </tr>`);
  });
  tbody.innerHTML = html.join("");
}

function scrollToCurrentTime() {
  requestAnimationFrame(() => {
    const current = document.querySelector(".sched-table tr.sched-now-row")
                 || document.querySelector(".sched-table tr.current");
    if (current) {
      current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  });
}

/* ── LIVE TRACKING TAB ─────────────────────────────────────────────── */
function buildBusSelectGrid() {
  const grid = document.getElementById("busSelectGrid");
  grid.innerHTML = ALL_BUSES.map(b =>
    `<div class="bus-select-card" data-bus="${b}" onclick="selectLiveBus('${b}', this)">
      <div class="bus-select-name">🚌 ${busChipHTML(b)}</div>
      <div class="bus-select-status" id="busStatus_${b}">No data</div>
    </div>`
  ).join("");
}

/* Live map state — MapLibre GL (3D terrain) */
const MLG = () => window.maplibregl;
let busMap = null, mapReady = false, busLiveChannel = null;
const busRows = {};      // bus_id -> latest bus_live row
const busMarkers = {};   // bus_id -> { marker, el, from, to, start }
let livePurgeTimer = null, liveTickTimer = null, animRAF = null, routeTimer = null, extrapTimer = null;
const OFM = "https://tiles.openfreemap.org/styles/";
const TERRAIN_TILES = "https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png";
let is3D = (() => { try { return localStorage.getItem("bus_map_2d") !== "1"; } catch { return true; } })();
// Default = satellite (3D terrain + imagery is the wow view). A user's explicit
// 🗺️ Map choice is remembered; everyone else gets satellite.
let basemap = (() => { try { return localStorage.getItem("bus_basemap") === "map" ? "map" : "satellite"; } catch { return "satellite"; } })();
const vectorStyle = dark => OFM + (dark ? "dark" : "liberty");
// Free, keyless satellite basemap: ESRI World Imagery + Carto place-name labels.
const SAT_STYLE = () => ({
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    sat: { type: "raster", tileSize: 256, maxzoom: 17, attribution: "Imagery © Esri, Maxar, Earthstar Geographics",   // rural Himachal has no z18+ tiles — overscale instead of blank white
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"] },
    labels: { type: "raster", tileSize: 256, attribution: "© OpenStreetMap © CARTO",
      tiles: ["https://basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}.png"] }
  },
  layers: [
    { id: "sat", type: "raster", source: "sat" },
    { id: "labels", type: "raster", source: "labels", paint: { "raster-opacity": 0.85 } }
  ]
});

function agoText(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  if (!isFinite(diff)) return "?";
  if (diff < 60000) return "<1 min";
  if (diff < 3600000) return `${Math.floor(diff / 60000)} min`;
  return `${Math.floor(diff / 3600000)}h`;
}
function busAge(row) { return Date.now() - new Date(row.updated_at).getTime(); }

/* ── LIVE-BUS PHASES (handles GPS gaps when a sharer backgrounds/locks the phone) ──
   The browser can't read GPS while the tab is hidden / phone locked, so pings stop. Rather
   than freeze the bus, we DEAD-RECKON it: keep moving along the route at the last/ideal speed
   from the last known point ("estimated"), then fall back to "paused" once it's been too long.
     • live      (<14s old)            — real GPS, shown normally
     • estimated (14s … cap, dir known) — extrapolated on schedule, clearly labelled
     • paused    (cap reached / no dir) — GPS lost, marker stops (don't mislead) */
const EXTRAP_START_MS = 14000;          // begin estimating after ~1.5 missed 10s pings
const EXTRAP_CAP_MS   = 6 * 60 * 1000;  // estimate for at most 6 min, then mark paused
const IDEAL_KMH       = 22;             // assumed speed when GPS is gone (matches scheduled buses)

function busPhase(row) {
  const age = busAge(row);
  if (age < EXTRAP_START_MS) return "live";
  const dirKnown = row.direction === "north" || row.direction === "south";
  if (dirKnown && age < EXTRAP_CAP_MS) return "estimated";
  return "paused";
}
// Extrapolated distance-along while "estimated": advance from the last fix at last/ideal speed.
function displayDist(row) {
  if (busPhase(row) !== "estimated") return row.dist_along;
  const dir = row.direction === "south" ? -1 : 1;
  const kmh = (row.speed && row.speed > 5) ? Math.min(row.speed, 45) : IDEAL_KMH;
  const d = row.dist_along + dir * (kmh / 3.6) * (busAge(row) / 1000);
  return Math.max(0, Math.min(routeTotalLen(), d));
}
function dirArrow(d) { return d === "north" ? "↑ to North" : d === "south" ? "↓ to South" : d === "idle" ? "• at stop" : ""; }

/* ── road-following heading ──────────────────────────────────────────────
   The bus's bearing comes from the ROUTE TANGENT at its snapped distance,
   not from noisy GPS heading — so it steers through every hairpin. */
function routeBearingAt(d, dirSign = 1) {
  const total = routeTotalLen(), eps = 12;   // ~12 m lookahead each way
  const a = pointAtDistance(Math.max(0, d - eps)), b = pointAtDistance(Math.min(total, d + eps));
  const mid = (a[0] + b[0]) / 2 * Math.PI / 180;
  const brg = Math.atan2((b[1] - a[1]) * Math.cos(mid), b[0] - a[0]) * 180 / Math.PI;
  return ((dirSign < 0 ? brg + 180 : brg) + 360) % 360;
}
function lerpAngle(a, b, k) { const d = ((b - a + 540) % 360) - 180; return a + d * k; }
function busDirSign(row) { return row.direction === "south" ? -1 : 1; }
// keep the floating ID chip upright regardless of bus/map rotation
function chipRotation(el, brg) {
  try { el.style.setProperty("--cbrg", ((busMap?.getBearing() || 0) - brg).toFixed(1) + "deg"); } catch (_) {}
}
function syncAllChipRotations() {
  Object.values(busMarkers).forEach(m => { if (m.brg != null) chipRotation(m.el, m.brg); });
  Object.values(schedMarkers).forEach(m => { if (m.brg != null) chipRotation(m.el, m.brg); });
  Object.values(pubMarkers).forEach(m => { if (m.brg != null) chipRotation(m.el, m.brg); });
}
// mesh-mode: the three.js bus IS the vehicle — the flat DOM bus must fully
// disappear (only the floating ID chip stays). Enforced inline from JS, not
// just via the .mesh-mode CSS class, so a stale cached stylesheet can never
// leave both buses visible at once.
function applyDomVehVisibility(el) {
  const want = (is3D && busMeshEnabled) ? "none" : "";
  if (!el.__rigNodes) el.__rigNodes = el.querySelectorAll(".veh-rig, .veh-glow");
  el.__rigNodes.forEach(n => { if (n.style.display !== want) n.style.display = want; });
}
function syncMarkerAlignment() {
  const meshMode = is3D && busMeshEnabled;
  [...Object.values(busMarkers), ...Object.values(schedMarkers), ...Object.values(pubMarkers)].forEach(m => {
    applyDomVehVisibility(m.el);
    try {
      if (typeof m.marker.setRotationAlignment === "function") {
        m.marker.setRotationAlignment(meshMode ? "viewport" : "map");
        m.marker.setPitchAlignment(meshMode ? "viewport" : "map");
        m.marker.setRotation(meshMode ? 0 : (m.brg || 0));
      }
    } catch (_) {}
  });
}

// GeoJSON LineString from a [lat,lng] path (MapLibre wants [lng,lat]).
function routeLineGeoJSON() {
  return { type: "Feature", geometry: { type: "LineString", coordinates: routePath().map(p => [p[1], p[0]]) } };
}
function routeBounds() {
  const mlg = MLG(), b = new mlg.LngLatBounds();
  routePath().forEach(p => b.extend([p[1], p[0]]));
  return b;
}
function stopEl(s) {
  const el = document.createElement("div");
  el.className = "bus-stop-pin stop-" + s.name.toLowerCase();   // per-campus tint
  el.innerHTML = `<span class="bus-stop-dot"></span><span class="bus-stop-name">${s.name}</span>`;
  return el;
}

function initBusMap() {
  const mlg = MLG();
  const host = document.getElementById("liveMap");
  if (mapReady || !mlg || !host || busMap) return;
  const theme = document.documentElement.getAttribute("data-theme");
  const dark = theme === "dark" || theme === "oled";
  const rb = routeBounds(), center = rb.getCenter();
  // Lock the view to the Kamand/Mandi region so students can't pan/zoom out to the wider
  // (internationally-depicted) Kashmir/Tibet borders. Boundary lines are also hidden below.
  const PAD = 0.5;
  const maxB = [[rb.getWest() - PAD, rb.getSouth() - PAD], [rb.getEast() + PAD, rb.getNorth() + PAD]];

  busMap = new mlg.Map({
    container: "liveMap",
    style: basemap === "satellite" ? SAT_STYLE() : vectorStyle(dark),
    center, zoom: 11.4, pitch: is3D ? 58 : 0, bearing: is3D ? -18 : 0,
    minZoom: 9, maxBounds: maxB,
    maxPitch: 85, attributionControl: true, antialias: true, fadeDuration: 220,
    dragRotate: true, pitchWithRotate: true, cooperativeGestures: false
  });
  busMap._dark = dark;
  window.__busMap = busMap;   // debug/console handle (read-only usage)
  busMap.addControl(new mlg.NavigationControl({ showCompass: true, showZoom: true, visualizePitch: false }), "top-right");
  busMap.addControl(new MapCtrlCluster(), "top-left");
  try { busMap.addControl(new mlg.ScaleControl({ maxWidth: 90, unit: "metric" }), "bottom-left"); } catch (_) {}
  // smoother finger control on phones: one-finger pan, two-finger pitch/rotate
  try { busMap.touchZoomRotate.enableRotation(); } catch (_) {}
  try { busMap.touchPitch.enable(); } catch (_) {}
  document.getElementById("liveMap").classList.toggle("map3d", is3D);
  wireFollowRelease();

  // tile-load shimmer: hide raw tile pop-in behind a soft fade
  const shim = document.createElement("div");
  shim.className = "map-shimmer"; host.appendChild(shim);

  // buses keep a pleasant screen size across zooms (inner rig scales, marker transform stays MapLibre's)
  const syncScale = () => host.style.setProperty("--mscale", (0.62 + Math.max(0, Math.min(1, (busMap.getZoom() - 10.5) / 5)) * 0.55).toFixed(3));
  busMap.on("zoom", syncScale); syncScale();
  // keep bus ID chips upright while the map (or the bus) rotates
  busMap.on("rotate", syncAllChipRotations);

  // "🪟 Ride this bus" buttons live inside MapLibre popups → delegate here
  host.addEventListener("click", e => {
    const b = e.target.closest?.(".pov-btn");
    if (!b || !b.dataset.pov) return;
    e.stopPropagation();
    const i = b.dataset.pov.indexOf(":");
    const type = b.dataset.pov.slice(0, i), key = b.dataset.pov.slice(i + 1);
    document.querySelectorAll(".maplibregl-popup").forEach(p => p.remove());
    enterPov(type, key);
  });

  // In 3D the bus body is a WebGL mesh, not a DOM element — taps on it land on
  // the map canvas and used to do nothing. Route any map tap near a bus to that
  // bus's popup (and follow it if it's live), so touching the 3D bus works.
  busMap.on("click", (ev) => {
    if (pov) return;
    // a tap on the marker element itself (or a popup) is already handled by
    // MapLibre — toggling again here would instantly close the popup
    const tgt0 = ev.originalEvent && ev.originalEvent.target;
    if (tgt0 && tgt0.closest && tgt0.closest(".bus-veh, .maplibregl-popup, .bus-stop-pin, .pub-cutoff-pin, .you-marker")) return;
    let best = null, bd = 48;   // px thumb radius
    const consider = (m, liveId) => {
      try {
        const p = busMap.project(m.marker.getLngLat());
        const d = Math.hypot(p.x - ev.point.x, p.y - ev.point.y);
        if (d < bd) { bd = d; best = { m, liveId }; }
      } catch (_) {}
    };
    Object.entries(busMarkers).forEach(([id, m]) => consider(m, id));
    Object.values(schedMarkers).forEach(m => consider(m));
    Object.values(pubMarkers).forEach(m => consider(m));
    if (!best) return;
    try { const pp = best.m.marker.getPopup(); if (pp && !pp.isOpen()) best.m.marker.togglePopup(); } catch (_) {}
    if (best.liveId) followBus(best.liveId);
  });

  busMap.on("load", () => {
    addCustomLayers(dark);
    busMap.fitBounds(routeBounds(), { padding: 48, pitch: is3D ? 58 : 0, bearing: is3D ? -18 : 0, duration: 0, maxZoom: 14.5 });
    cinematicFlyIn();
    mapReady = true;
    shim.classList.add("gone");
    setTimeout(() => shim.remove(), 900);
    // (re)draw anything that arrived before the map finished loading
    Object.values(busRows).forEach(applyBusRow);
    renderScheduledBuses();
    initMapWeather();
  });
}

// All our overlays — re-runnable after a basemap setStyle() (which wipes style layers).
// DOM markers (stops/buses/you) persist across setStyle, so stops are created once.
function addCustomLayers(dark) {
  const mlg = MLG();
  // 3D terrain from free AWS DEM (terrarium) + soft hillshade + time-of-day sky
  if (!busMap.getSource("dem")) busMap.addSource("dem", { type: "raster-dem", tiles: [TERRAIN_TILES], encoding: "terrarium", tileSize: 256, maxzoom: 14 });
  if (!busMap.getLayer("hillshade")) busMap.addLayer({ id: "hillshade", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": 0.55, "hillshade-shadow-color": dark ? "#02030a" : "#4a3626", "hillshade-highlight-color": dark ? "#2a3145" : "#fff7ea" } });
  applyTimeOfDaySky(dark);
  addBuildings3D(dark);                       // vector-only; no-ops on satellite
  hideBoundaryLines();                        // India map-compliance: drop the international LoC/Aksai-Chin lines

  // ── Route "sunset ribbon": dark casing → soft wide glow → gradient core → flow dots.
  // lineMetrics powers the line-gradient (progress along the route drives the color).
  if (!busMap.getSource("route")) busMap.addSource("route", { type: "geojson", lineMetrics: true, data: routeLineGeoJSON() });
  const zw = (a, b) => ["interpolate", ["linear"], ["zoom"], 10, a, 16, b];   // zoom-scaled width
  if (!busMap.getLayer("route-casing")) busMap.addLayer({ id: "route-casing", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": dark ? "#0b0d12" : "#3a2417", "line-width": zw(4.5, 10), "line-opacity": 0.55 } });
  if (!busMap.getLayer("route-glow")) busMap.addLayer({ id: "route-glow", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ff8c42", "line-width": zw(11, 26), "line-opacity": 0.13, "line-blur": 6 } });
  if (!busMap.getLayer("route-core")) busMap.addLayer({ id: "route-core", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: {
    "line-width": zw(2.8, 6.5), "line-opacity": 0.95,
    "line-gradient": ["interpolate", ["linear"], ["line-progress"], 0, "#e8590c", 0.45, "#ff922b", 0.78, "#ffa94d", 1, "#ffc078"]
  } });
  if (!busMap.getLayer("route-pulse")) busMap.addLayer({ id: "route-pulse", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "rgba(255,255,255,.85)", "line-width": zw(1.6, 3.2), "line-opacity": 0.55, "line-dasharray": [0, 4, 3] } });
  // Direction chevrons riding the line (needs glyphs — both styles define them; guarded anyway).
  try {
    if (!busMap.getLayer("route-chevrons")) busMap.addLayer({ id: "route-chevrons", type: "symbol", source: "route",
      layout: { "symbol-placement": "line", "symbol-spacing": 140, "text-field": "›", "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 11, 11, 16, 16], "text-keep-upright": false, "text-allow-overlap": true, "text-ignore-placement": true },
      paint: { "text-color": "#fff", "text-opacity": 0.5, "text-halo-color": "rgba(232,89,12,.6)", "text-halo-width": 1 } });
  } catch (_) {}
  addRiverFlow(dark);                         // vector-only; no-ops on satellite

  // Comet trails behind live buses: gradient tail fading out toward the oldest point.
  if (!busMap.getSource("trails")) busMap.addSource("trails", { type: "geojson", lineMetrics: true, data: { type: "FeatureCollection", features: [] } });
  if (!busMap.getLayer("trails")) busMap.addLayer({ id: "trails", type: "line", source: "trails", layout: { "line-cap": "round", "line-join": "round" }, paint: {
    "line-width": zw(3.5, 6), "line-opacity": 0.75, "line-blur": 1.5,
    "line-gradient": ["interpolate", ["linear"], ["line-progress"], 0, "rgba(43,217,124,0)", 1, "rgba(43,217,124,.85)"]
  } }, "route-pulse");

  // "Energy of the road": a warm spark that periodically streaks along the ribbon.
  if (!busMap.getSource("route-spark")) busMap.addSource("route-spark", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  if (!busMap.getLayer("route-spark-glow")) busMap.addLayer({ id: "route-spark-glow", type: "circle", source: "route-spark", paint: { "circle-color": "#ffd9a8", "circle-radius": 11, "circle-blur": 1.4, "circle-opacity": 0.55 } });
  if (!busMap.getLayer("route-spark")) busMap.addLayer({ id: "route-spark", type: "circle", source: "route-spark", paint: { "circle-color": "#fff4e0", "circle-radius": 3.2, "circle-opacity": 0.95 } });
  startRouteSpark();
  addPublicOverlays();                        // civil-bus corridor + coverage-end pill

  // ── POV-only realistic road (hidden until Ride Mode): asphalt bed +
  //    pale edge underlay + dashed centre line, all zoom-scaled.
  const povVis = pov ? "visible" : "none";
  if (!busMap.getLayer("pov-edge")) busMap.addLayer({ id: "pov-edge", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round", visibility: povVis }, paint: { "line-color": "rgba(235,238,240,.5)", "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 13, 9, 17.5, 50] } });
  if (!busMap.getLayer("pov-asphalt")) busMap.addLayer({ id: "pov-asphalt", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round", visibility: povVis }, paint: { "line-color": "#33373e", "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 13, 8, 17.5, 44] } });
  // tire-wear strips: line-gap-width draws a darker parallel pair where wheels run
  if (!busMap.getLayer("pov-wear")) busMap.addLayer({ id: "pov-wear", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round", visibility: povVis }, paint: { "line-color": "#22252a", "line-opacity": 0.55, "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 13, 1.6, 17.5, 8], "line-gap-width": ["interpolate", ["exponential", 1.6], ["zoom"], 13, 2.2, 17.5, 12] } });
  if (!busMap.getLayer("pov-lane")) busMap.addLayer({ id: "pov-lane", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round", visibility: povVis }, paint: { "line-color": "#f4efd9", "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 13, 0.9, 17.5, 3.6], "line-opacity": 0.85, "line-dasharray": [2.5, 3.5] } });
  // wet-weather sheen down the middle of the asphalt
  if (!busMap.getLayer("pov-gloss")) busMap.addLayer({ id: "pov-gloss", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round", visibility: "none" }, paint: { "line-color": "#cfd8e6", "line-opacity": 0.09, "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 13, 3.2, 17.5, 18] } });
  if (pov) setPovLayers(true);                // basemap switched mid-ride → re-assert

  if (!busMap._stopMarkers) {
    busMap._stopMarkers = routeStops().map(s => {
      const el = stopEl(s);
      el.addEventListener("click", (e) => { e.stopPropagation(); openStopSheet(s.name); });
      const mk = new mlg.Marker({ element: el, anchor: "left" }).setLngLat([s.lng, s.lat]).addTo(busMap);
      return { name: s.name, lat: s.lat, lng: s.lng, el, marker: mk };
    });
  }
  renderTrails();
  applyViewMode(false);
  startDashFlow();
  if (is3D) ensureBusMeshLayer();   // re-add the 3D bus layer (setStyle wipes custom layers)
}

// Map ⇄ Satellite basemap switch (keeps camera; re-adds overlays on the new style).
function setBasemap(next) {
  if (!busMap || basemap === next) return;
  basemap = next;
  try { localStorage.setItem("bus_basemap", next); } catch (_) {}
  const dark = busMap._dark;
  // setStyle wipes all style layers incl. our three.js custom layer — reset so it re-adds
  busMeshLayerAdded = false; busMeshEnabled = false;
  Object.keys(busMeshes).forEach(k => delete busMeshes[k]);
  busMap.setStyle(next === "satellite" ? SAT_STYLE() : vectorStyle(dark));
  busMap.once("style.load", () => addCustomLayers(dark));
  document.getElementById("bmMap")?.classList.toggle("seg-on", next === "map");
  document.getElementById("bmSat")?.classList.toggle("seg-on", next === "satellite");
}

// One gentle cinematic settle into the route when Live first opens.
let flewIn = false;
function cinematicFlyIn() {
  if (flewIn || !is3D) return; flewIn = true;
  if (REDUCED_MOTION()) return;
  // Orbital intro: start low over Mandi town, sweep up the valley along the route,
  // then settle into the fitted view — a ~4.5s terrain flyover.
  const b = routeBounds(), total = routeTotalLen();
  const p0 = pointAtDistance(0), pMid = pointAtDistance(total * 0.55);
  try {
    busMap.jumpTo({ center: [p0[1], p0[0]], zoom: 12.8, pitch: 68, bearing: 25 });
    busMap.easeTo({ center: [pMid[1], pMid[0]], zoom: 12.1, pitch: 66, bearing: -8, duration: 2300, easing: t => t * t * (3 - 2 * t), essential: true });
    setTimeout(() => { try { busMap.fitBounds(b, { padding: 48, pitch: 58, bearing: -18, duration: 2200, maxZoom: 14.5, essential: true }); } catch (_) {} }, 2400);
  } catch (_) {}
}

/* ── SMART STOP TOOLS (tap a stop → next bus, can-I-catch-it, alert, my stop) ── */
const CROWD = { empty: "🟢 Empty", seats: "🟠 Some seats", packed: "🔴 Packed" };
function crowdLabel(c) { return CROWD[c] || ""; }
function locForStop(n) { return n === "Mandi" ? "mandi" : n === "South" ? "south" : "north"; }
function stopAlerts() { try { return JSON.parse(localStorage.getItem("bus_stop_alerts") || "[]"); } catch { return []; } }
function saveStopAlerts(a) { try { localStorage.setItem("bus_stop_alerts", JSON.stringify(a)); } catch (_) {} }
function homeStop() { try { return localStorage.getItem("bus_home_stop") || ""; } catch { return ""; } }

// best (min-ETA) live bus heading toward a stop
function liveEtaToStop(stopName) {
  let best = null;
  Object.values(busRows).forEach(r => {
    if (busAge(r) > 600000) return;
    const eta = etaToStop(r.dist_along, stopName, r.direction === "south" ? -1 : 1);
    if (eta != null && (!best || eta < best.eta)) best = { id: r.bus_id, eta, crowd: r.crowd };
  });
  return best;
}

let stopPopup = null;
function openStopSheet(stopName) {
  const mlg = MLG(); if (!mlg || !busMap) return;
  const s = (busMap._stopMarkers || []).find(x => x.name === stopName) || routeStops().find(x => x.name === stopName);
  if (!s) return;
  let next = []; try { next = getNextBuses(locForStop(stopName), 3); } catch (_) {}
  const live = liveEtaToStop(stopName);
  const home = homeStop(), armed = stopAlerts().includes(stopName);
  let catchTxt = "";
  if (live && myLoc) {
    const d = haversineM(myLoc[0], myLoc[1], s.lat, s.lng), walk = d / 1.3;   // ~1.3 m/s
    const verdict = walk < live.eta - 30 ? "✅ You'll make it easily" : walk < live.eta + 45 ? "🏃 Leave now to catch it!" : "❌ Too late — catch the next one";
    catchTxt = `<div style="margin-top:3px">${verdict} <span style="color:#888">· ${Math.round(d)} m walk</span></div>`;
  }
  const liveTxt = live
    ? `🚌 <b>Bus ${live.id}</b> live · ETA <b>${Math.max(1, Math.round(live.eta / 60))} min</b>${live.crowd ? ` · ${crowdLabel(live.crowd)}` : ""}`
    : `<span style="color:#888">No live bus heading here right now</span>`;
  const nextTxt = next.length
    ? next.map(n => `<div style="font-size:12px">🕐 <b>${n.time}</b> · ${busLabel(n.buses)} <span style="color:#888">${n.route}</span></div>`).join("")
    : `<div style="font-size:12px;color:#888">No more departures today</div>`;
  const bbtn = (on, txt) => `flex:1;font-size:11px;font-weight:700;padding:6px;border-radius:8px;border:1px solid rgba(128,128,128,.4);cursor:pointer;color:${on ? "#fff" : "inherit"};background:${on}`;
  const html = `<div style="font-size:13px;line-height:1.5;min-width:210px">
    <b>🚏 ${stopName} stop</b>
    <div style="margin:5px 0">${liveTxt}</div>${catchTxt}
    <div style="margin:7px 0 3px;border-top:1px solid rgba(128,128,128,.25);padding-top:6px"><b style="font-size:10px;color:#888;letter-spacing:.4px">NEXT DEPARTURES</b></div>
    ${nextTxt}
    <div style="display:flex;gap:6px;margin-top:9px">
      <button onclick="armStopAlert('${stopName}')" style="${bbtn(armed ? "#46d160" : "transparent", "")}">${armed ? "🔔 Alerting" : "🔔 Alert me"}</button>
      <button onclick="setHomeStop('${stopName}')" style="${bbtn(home === stopName ? "var(--accent,#ff7a45)" : "transparent", "")}">${home === stopName ? "⭐ My stop" : "⭐ Set stop"}</button>
    </div></div>`;
  if (stopPopup) { try { stopPopup.remove(); } catch (_) {} }
  stopPopup = new mlg.Popup({ offset: 16, maxWidth: "270px" }).setLngLat([s.lng, s.lat]).setHTML(html).addTo(busMap);
}

window.armStopAlert = function(stopName) {
  const a = stopAlerts(); const i = a.indexOf(stopName);
  if (i >= 0) { a.splice(i, 1); saveStopAlerts(a); showToast(`Alert off for ${stopName}`); openStopSheet(stopName); return; }
  a.push(stopName); saveStopAlerts(a);
  if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
  showToast(`🔔 We'll alert you when a bus is ~5 min from ${stopName}`);
  openStopSheet(stopName);
};
window.setHomeStop = function(stopName) {
  const cur = homeStop();
  try { cur === stopName ? localStorage.removeItem("bus_home_stop") : localStorage.setItem("bus_home_stop", stopName); } catch (_) {}
  renderHomeBanner(); openStopSheet(stopName);
};

// fire a one-shot notification when an armed stop's nearest live bus is within ~5 min
const stopAlertFired = {};
function checkStopAlerts() {
  stopAlerts().forEach(stopName => {
    const live = liveEtaToStop(stopName);
    if (live && live.eta <= 300) {
      const key = stopName + "_" + live.id;
      if (stopAlertFired[key]) return;
      stopAlertFired[key] = Date.now();
      try { fireWithSW(`🚌 Bus ${live.id} ~${Math.max(1, Math.round(live.eta / 60))} min from ${stopName}`, { body: "Head to the stop now.", icon: "/icon-192.png", tag: "bus-" + stopName }); } catch (_) {}
      showToast(`🚌 Bus ${live.id} is ~${Math.max(1, Math.round(live.eta / 60))} min from ${stopName}!`);
      const a = stopAlerts(); const i = a.indexOf(stopName); if (i >= 0) { a.splice(i, 1); saveStopAlerts(a); }
    }
  });
}

function renderHomeBanner() {
  const el = document.getElementById("homeStopBanner"); if (!el) return;
  const hs = homeStop();
  if (!hs) { el.style.display = "none"; return; }
  const live = liveEtaToStop(hs);
  let next = []; try { next = getNextBuses(locForStop(hs), 1); } catch (_) {}
  const liveBit = live ? `🚌 Bus ${live.id} live · <b>${Math.max(1, Math.round(live.eta / 60))} min</b>` : (next[0] ? `next 🕐 <b>${next[0].time}</b> · ${busLabel(next[0].buses)}` : "no more today");
  el.style.display = "";
  el.innerHTML = `⭐ <b>${hs}</b> (your stop): ${liveBit}`;
}

// Add (or no-op if present) the 3D buildings extrusion layer from the OpenMapTiles source.
function addBuildings3D(dark) {
  if (!busMap || busMap.getLayer("buildings-3d")) return;
  if (!busMap.getSource("openmaptiles")) return;  // style not the expected one
  try {
    busMap.addLayer({
      id: "buildings-3d", type: "fill-extrusion", source: "openmaptiles", "source-layer": "building",
      minzoom: 13,
      paint: {
        "fill-extrusion-color": dark ? "#46506b" : "#d7cdbf",
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], ["get", "height"], 6],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], ["get", "min_height"], 0],
        "fill-extrusion-opacity": 0.88
      }
    });
  } catch (_) {}
}

// Toggle 2D (flat, top-down) vs 3D (tilted terrain + buildings).
function applyViewMode(animate) {
  if (!busMap) return;
  try { busMap.setTerrain(is3D ? { source: "dem", exaggeration: 1.35 } : null); } catch (_) {}
  if (busMap.getLayer("buildings-3d")) busMap.setLayoutProperty("buildings-3d", "visibility", is3D ? "visible" : "none");
  if (busMap.getLayer("hillshade")) busMap.setLayoutProperty("hillshade", "visibility", is3D ? "visible" : "none");
  document.getElementById("liveMap")?.classList.toggle("map3d", is3D);
  document.getElementById("seg2d")?.classList.toggle("seg-on", !is3D);
  document.getElementById("seg3d")?.classList.toggle("seg-on", is3D);
  if (is3D) ensureBusMeshLayer();      // lazy-load three.js 3D buses on first 3D view
  document.getElementById("liveMap")?.classList.toggle("mesh-mode", is3D && busMeshEnabled);
  syncMarkerAlignment();
  const opts = { pitch: is3D ? 58 : 0, bearing: is3D ? -18 : 0, duration: animate ? 600 : 0 };
  animate ? busMap.easeTo(opts) : (busMap.setPitch(opts.pitch), busMap.setBearing(opts.bearing));
}

/* ── TRUE 3D BUSES (three.js custom layer; falls back to the DOM SVG bus) ──
   Procedural low-poly bus per active vehicle, positioned from each bus marker's
   live lng/lat, oriented to heading, wheels spun every frame. If three.js or WebGL
   can't init, busMeshEnabled stays false and the DOM buses render as usual. */
let THREELIB = null, busMeshLayerAdded = false, busMeshEnabled = false, meshLights = null;
const busMeshes = {};   // key -> { group, wheels, last:[lng,lat], heading }

function busColorHex(kind, conf) {
  return kind === "public" ? 0xd6336c : kind === "sched" ? 0x2f7fe0 : conf ? 0x2e9e48 : 0xc8862a;
}
function makeBusMesh(T, colorHex) {
  const g = new T.Group();
  const body = new T.Mesh(new T.BoxGeometry(9, 3.4, 3.6), new T.MeshPhongMaterial({ color: colorHex, shininess: 70, specular: 0x666666 }));
  body.position.z = 2.4; g.add(body);
  const roof = new T.Mesh(new T.BoxGeometry(8.4, 3.0, 0.5), new T.MeshPhongMaterial({ color: 0xf2f3f5, shininess: 30 }));
  roof.position.set(0, 0, 4.3); g.add(roof);
  const win = new T.Mesh(new T.BoxGeometry(9.05, 3.65, 1.1), new T.MeshPhongMaterial({ color: 0x1d2b3c, emissive: 0x0a1522, shininess: 120, specular: 0xaaccee }));
  win.position.set(0.4, 0, 3.1); g.add(win);
  // soft dark plate under the bus reads as a contact shadow on the road
  const shadow = new T.Mesh(new T.PlaneGeometry(10.5, 4.6), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
  shadow.position.z = 0.12; g.add(shadow);
  const wheels = [], wgeo = new T.CylinderGeometry(1.15, 1.15, 0.7, 16), wmat = new T.MeshPhongMaterial({ color: 0x14161b, shininess: 10 });
  [[-3, 2.0], [3, 2.0], [-3, -2.0], [3, -2.0]].forEach(([x, y]) => {
    const w = new T.Mesh(wgeo, wmat); w.position.set(x, y, 1.0); g.add(w); wheels.push(w);
  });
  return { group: g, wheels };
}

function ensureBusMeshLayer() {
  if (busMeshLayerAdded || !busMap) return;
  busMeshLayerAdded = true;
  // esm.sh is sometimes unreachable on campus networks — fall back to jsDelivr.
  import("https://esm.sh/three@0.160.0")
    .catch(() => import("https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js"))
    .then(T => {
    THREELIB = T;
    const layer = {
      id: "buses-3d", type: "custom", renderingMode: "3d",
      onAdd(map, gl) {
        try {
          this.cam = new T.Camera();
          this.scene = new T.Scene();
          const amb = new T.AmbientLight(0xffffff, 1.0); this.scene.add(amb);
          const d = new T.DirectionalLight(0xffffff, 0.8); d.position.set(0, -0.6, 1).normalize(); this.scene.add(d);
          meshLights = { amb, dir: d };
          this.renderer = new T.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
          this.renderer.autoClear = false;
        } catch (_) { this.renderer = null; busMeshEnabled = false; }
      },
      render(gl, matrix) {
        if (!this.renderer) return;
        try {
          syncBusMeshes(T, this.scene);
          syncPovEnv(T, this.scene);   // POV roadside pines/poles/barriers
          // fold the local origin back in here (double precision on CPU) so the
          // GPU only ever sees small offsets — kills close-zoom jitter
          const o = meshOriginMC();
          this.cam.projectionMatrix = new T.Matrix4().fromArray(matrix)
            .multiply(new T.Matrix4().makeTranslation(o.x, o.y, o.z));
          this.renderer.resetState();
          this.renderer.clearDepth();   // fresh depth each frame → bus always draws cleanly on top
          this.renderer.render(this.scene, this.cam);                          // (fixes 3D flicker vs terrain/buildings)
          if (anyBusMoving()) busMap.triggerRepaint();   // render(gl,matrix) has no `map` param!
          if (!busMeshEnabled) { busMeshEnabled = true; document.getElementById("liveMap")?.classList.toggle("mesh-mode", is3D); syncMarkerAlignment(); }
        } catch (err) {
          busMeshEnabled = false;
          document.getElementById("liveMap")?.classList.remove("mesh-mode");
          try { syncBusMeshVisibility(null); } catch (_) {}
          syncMarkerAlignment();
          if (!this._warned) { this._warned = true; try { console.warn("[buses-3d] render failed — flat buses shown: " + String(err && err.stack || err)); } catch (_) {} }
        }
      }
    };
    try { busMap.addLayer(layer); } catch (_) { busMeshEnabled = false; }
  }).catch(() => { busMeshEnabled = false; });
}

// A real bus is 9 m — a fraction of a pixel at typical zooms, i.e. INVISIBLE.
// Zoom-compensate so the mesh reads ~26 px long on screen at any zoom (like a
// marker would), shrinking back toward true scale when you zoom right in.
function meshZoomComp(lat) {
  const mpp = 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, busMap.getZoom());  // meters per screen px
  return Math.min(420, Math.max(1, (26 * mpp) / 9));
}
// Local origin for the 3D layer (route center). Mesh positions are stored
// RELATIVE to it and the origin is re-added inside the camera matrix — raw
// mercator coords overflow float32 at close zoom (visible as jitter/breakup).
let meshOrigin = null;
function meshOriginMC() {
  if (!meshOrigin) {
    const c = routeBounds().getCenter();
    meshOrigin = MLG().MercatorCoordinate.fromLngLat([c.lng, c.lat], 0);
  }
  return meshOrigin;
}
function meshModelMatrix(T, lng, lat, headingRad) {
  // sit ON the 3D terrain, not at sea level (roads here are ~1000 m up)
  let elev = 0;
  try { elev = busMap.queryTerrainElevation?.({ lng, lat }) || 0; } catch (_) {}
  const mc = MLG().MercatorCoordinate.fromLngLat([lng, lat], elev);
  const o = meshOriginMC();
  const s = mc.meterInMercatorCoordinateUnits() * meshZoomComp(lat);
  const t = new T.Matrix4().makeTranslation(mc.x - o.x, mc.y - o.y, mc.z - o.z);
  const sc = new T.Matrix4().makeScale(s, -s, s);                 // mercator y points south
  const rz = new T.Matrix4().makeRotationZ(headingRad);
  return t.multiply(sc).multiply(rz);
}
function bearingOf(a, b) { // [lng,lat] → radians, 0 = +x(east)
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}
// Hide the flat SVG bus for EXACTLY the buses whose 3D mesh is in the scene
// this frame (and the ridden bus), show it for everyone else. Driven by the
// actual mesh set — not the busMeshEnabled flag — so no race (basemap switch,
// transient GL error, stale flag) can ever leave both visible at once.
function syncBusMeshVisibility(seen) {
  [
    ...Object.entries(busMarkers).map(([k, m]) => ["L" + k, m]),
    ...Object.entries(schedMarkers).map(([k, m]) => ["S" + k, m]),
    ...Object.entries(pubMarkers).map(([k, m]) => ["P" + k, m]),
  ].forEach(([mk, m]) => {
    const want = seen && (seen.has(mk) || (pov && pov.meshKey === mk)) ? "none" : "";
    if (!m.el.__rigNodes) m.el.__rigNodes = m.el.querySelectorAll(".veh-rig, .veh-glow");
    m.el.__rigNodes.forEach(n => { if (n.style.display !== want) n.style.display = want; });
  });
}
function syncBusMeshes(T, scene) {
  if (!is3D) {   // 2D mode → DOM buses render instead; keep the 3D scene empty
    Object.keys(busMeshes).forEach(k => { try { scene.remove(busMeshes[k].group); } catch (_) {} delete busMeshes[k]; });
    syncBusMeshVisibility(null);
    return;
  }
  const live = Object.entries(busMarkers).map(([id, m]) => ({ key: "L" + id, ll: m.marker.getLngLat(), kind: "live", conf: busRows[id]?.confidence === "confirmed", moving: busRows[id]?.status === "moving", speed: busRows[id]?.speed }));
  const sched = Object.entries(schedMarkers).map(([k, m]) => ({ key: "S" + k, ll: m.marker.getLngLat(), kind: "sched", conf: false, moving: true, speed: 22 }));
  const pub = Object.entries(pubMarkers).map(([k, m]) => ({ key: "P" + k, ll: m.marker.getLngLat(), kind: "public", conf: false, moving: true, speed: PUB_KMH }));
  const all = live.concat(sched, pub), seen = new Set();
  all.forEach(b => {
    if (pov && pov.meshKey === b.key) return;   // you're inside this bus — don't draw it in front of you
    seen.add(b.key);
    let e = busMeshes[b.key];
    if (!e) { e = makeBusMesh(T, busColorHex(b.kind, b.conf)); e.group.matrixAutoUpdate = false; e.last = [b.ll.lng, b.ll.lat]; e.heading = -Math.PI / 2; scene.add(e.group); busMeshes[b.key] = e; }
    const cur = [b.ll.lng, b.ll.lat];
    if (Math.abs(cur[0] - e.last[0]) + Math.abs(cur[1] - e.last[1]) > 1e-7) { e.heading = bearingOf(e.last, cur); e.last = cur; }
    e.group.matrix.copy(meshModelMatrix(T, cur[0], cur[1], e.heading));
    if (b.moving) { const w = 0.12 * (1 + (b.speed || 22) / 25); e.wheels.forEach(wh => wh.rotation.y += w); }
  });
  Object.keys(busMeshes).forEach(k => { if (!seen.has(k)) { try { scene.remove(busMeshes[k].group); } catch (_) {} delete busMeshes[k]; } });
  syncBusMeshVisibility(seen);
}
function anyBusMoving() {
  return Object.values(busRows).some(r => r.status === "moving") || Object.keys(schedMarkers).length > 0;
}

/* ── POV 3D ROADSIDE WORLD — pines, poles, hairpin barriers ───────────────
   Instanced low-poly props placed deterministically along the route (same
   povNoise → same forest every ride). Only lives while riding; a sliding
   window [−150 m, +700 m] around the bus rebuilds when it moves ~60 m.
   3–5 draw calls total. This is what gives the windshield PARALLAX — the
   thing a draped satellite photo can never do. */
let povEnv = null;
function povEnvMake(T) {
  const g = new T.Group();
  const N = (window.innerWidth < 640 ? 150 : 260), P = 16, B = 72;
  const mkGeo = (geo, z) => { geo.rotateX(Math.PI / 2); geo.translate(0, 0, z); return geo; };
  const canopy = new T.InstancedMesh(mkGeo(new T.ConeGeometry(2.7, 7.5, 6), 6.2), new T.MeshPhongMaterial({ color: 0x2c5a33, shininess: 6 }), N);
  const canopy2 = new T.InstancedMesh(mkGeo(new T.ConeGeometry(1.9, 5.2, 6), 10.2), new T.MeshPhongMaterial({ color: 0x3a7343, shininess: 6 }), N);
  const trunks = new T.InstancedMesh(mkGeo(new T.CylinderGeometry(0.35, 0.5, 4.5, 5), 1.8), new T.MeshPhongMaterial({ color: 0x5b4226 }), N);
  const poles = new T.InstancedMesh(mkGeo(new T.CylinderGeometry(0.18, 0.24, 9.5, 5), 4.4), new T.MeshPhongMaterial({ color: 0x46464c }), P);
  const bars = new T.InstancedMesh(mkGeo(new T.BoxGeometry(0.5, 0.5, 1.15), 0.5), new T.MeshPhongMaterial({ color: 0xe9e6da, shininess: 20 }), B);
  // broadleaf blobs (mixed in for variety) + village houses with warm windows
  const L = 44, V = 26;
  const leafs = new T.InstancedMesh(mkGeo(new T.IcosahedronGeometry(2.8, 0), 4.4), new T.MeshPhongMaterial({ color: 0x4d7a38, shininess: 5, flatShading: true }), L);
  const leafTrunks = new T.InstancedMesh(mkGeo(new T.CylinderGeometry(0.3, 0.42, 3, 5), 1.2), new T.MeshPhongMaterial({ color: 0x63482a }), L);
  const houseMat = new T.MeshPhongMaterial({ color: 0xcfc4b2, shininess: 8 });
  const houses = new T.InstancedMesh(mkGeo(new T.BoxGeometry(5.4, 4.4, 3.2), 1.6), houseMat, V);
  const roofs = new T.InstancedMesh(mkGeo(new T.ConeGeometry(3.9, 2.2, 4), 4.2), new T.MeshPhongMaterial({ color: 0x7a4a3a, shininess: 4, flatShading: true }), V);
  const all = [canopy, canopy2, trunks, poles, bars, leafs, leafTrunks, houses, roofs];
  all.forEach(m => { m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.frustumCulled = false; g.add(m); });
  return { group: g, canopy, canopy2, trunks, poles, bars, leafs, leafTrunks, houses, roofs, houseMat, N, P, B, L, V, builtD: null };
}
function povEnvSetInst(T, meshes, idx, lng, lat, scale, rotZ, tmp) {
  let elev = 0;
  try { elev = busMap.queryTerrainElevation?.({ lng, lat }) || 0; } catch (_) {}
  const mc = MLG().MercatorCoordinate.fromLngLat([lng, lat], Math.max(0, elev - 0.6));   // sink 0.6 m into the slope
  const o = meshOriginMC();
  const s = mc.meterInMercatorCoordinateUnits() * scale;
  tmp.makeTranslation(mc.x - o.x, mc.y - o.y, mc.z - o.z)
     .multiply(new T.Matrix4().makeScale(s, -s, s))
     .multiply(new T.Matrix4().makeRotationZ(rotZ));
  meshes.forEach(m => m.setMatrixAt(idx, tmp));
}
function syncPovEnv(T, scene) {
  if (!pov || pov.envD == null) {
    if (povEnv) { try { scene.remove(povEnv.group); } catch (_) {} povEnv = null; }
    return;
  }
  if (!povEnv) { povEnv = povEnvMake(T); scene.add(povEnv.group); }
  const d = pov.envD;
  const isPub = pov.src.type === "pub";
  const pv = isPub ? (pubMarkers[pov.src.key]?.trip?.v || "main") : null;
  const total = isPub ? (pubInit()?.[pv]?.total || 0) : routeTotalLen();
  const ptAt = dd => isPub ? pubPointAt(dd, pv) : pointAtDistance(dd);
  const brgAt = dd => isPub ? pubBearingAt(dd, 1, pv) : routeBearingAt(dd, 1);
  // time-of-day scene light: props/buses shouldn't look noon-lit at 10 pm
  const tod = todBucket();
  if (povEnv.lastTod !== tod && meshLights) {
    povEnv.lastTod = tod;
    try {
      const dark = tod === "night";
      meshLights.dir.color.setHex(dark ? 0x8fa3d6 : (tod === "dusk" || tod === "dawn") ? 0xffc490 : 0xffffff);
      meshLights.dir.intensity = dark ? 0.35 : 0.8;
      meshLights.amb.intensity = dark ? 0.55 : 1.0;
      povEnv.houseMat.emissive.setHex(dark || tod === "dusk" ? 0x4a3210 : 0x000000);   // warm windows
    } catch (_) {}
  }
  // oncoming vehicle mesh follows the physics computed in povFrame
  if (pov.tfc && !povEnv.tMesh) {
    povEnv.tMesh = makeBusMesh(T, pov.tfc.kind === "pub" ? 0xd6336c : 0x2f7fe0);
    povEnv.tMesh.group.matrixAutoUpdate = false;
    scene.add(povEnv.tMesh.group);
  }
  if (!pov.tfc && povEnv.tMesh) { try { scene.remove(povEnv.tMesh.group); } catch (_) {} povEnv.tMesh = null; }
  if (pov.tfc && povEnv.tMesh) {
    const [tla, tln] = ptAt(pov.tfc.d);
    const b = brgAt(pov.tfc.d);
    const [ola, oln] = povOffsetLL(tla, tln, b + 90 * pov.tfc.offSign, 2.6);
    const headBrg = pov.tfc.dir < 0 ? b + 180 : b;
    povEnv.tMesh.group.matrix.copy(meshModelMatrix(T, oln, ola, (90 - headBrg) * Math.PI / 180));
    povEnv.tMesh.wheels.forEach(w => { w.rotation.y += 0.25; });
  }
  if (povEnv.builtD != null && Math.abs(d - povEnv.builtD) < 60) return;
  povEnv.builtD = d;
  const treeM = [povEnv.canopy, povEnv.canopy2, povEnv.trunks];
  const leafM = [povEnv.leafs, povEnv.leafTrunks];
  const houseM = [povEnv.houses, povEnv.roofs];
  const tmp = new T.Matrix4(), zero = new T.Matrix4().makeScale(0, 0, 0);
  const ENV_SCALE = 1.25;                    // near-true scale — camera is low now
  let ti = 0, pi = 0, bi = 0, li = 0, hi = 0;
  for (let dd = d - 150; dd <= d + 700 && total > 0; dd += 25) {
    if (dd < 0 || dd > total) continue;
    const k = Math.floor(dd / 25);
    const n1 = povNoise(k * 1.93 + 3), n2 = povNoise(k * 3.71 + 7), n3 = povNoise(k * 5.13 + 31);
    const [la, ln] = ptAt(dd);
    const brg = brgAt(dd);
    // trees: most steps get one (¼ are broadleaf blobs), some get a pair
    if (n1 < 0.74 && ti < povEnv.N) {
      const side = n2 < 0.5 ? 1 : -1;
      const [tla, tln] = povOffsetLL(la, ln, brg + 90 * side, 7 + n3 * 9);
      if (n3 < 0.28 && li < povEnv.L) povEnvSetInst(T, leafM, li++, tln, tla, ENV_SCALE * (0.8 + n2 * 0.5), n1 * 6.28, tmp);
      else povEnvSetInst(T, treeM, ti++, tln, tla, ENV_SCALE * (0.75 + n2 * 0.6), n1 * 6.28, tmp);
      if (n3 > 0.52 && ti < povEnv.N) {
        const [ula, uln] = povOffsetLL(la, ln, brg - 90 * side, 8 + n1 * 10);
        povEnvSetInst(T, treeM, ti++, uln, ula, ENV_SCALE * (0.7 + n1 * 0.55), n2 * 6.28, tmp);
      }
    }
    // village clusters: a handful of pitched-roof houses set back from the road
    if (k % 34 === 6 && povNoise(k * 2.11 + 13) > 0.42 && hi + 5 <= povEnv.V) {
      const vSide = povNoise(k * 4.7) < 0.5 ? 1 : -1;
      for (let j = 0; j < 5 && hi < povEnv.V; j++) {
        const hd = Math.min(total, dd + j * 17 + povNoise(k + j) * 8);
        const [hla0, hln0] = ptAt(hd);
        const hb = brgAt(hd);
        const [hla, hln] = povOffsetLL(hla0, hln0, hb + 90 * vSide, 18 + povNoise(k * 3 + j) * 22);
        povEnvSetInst(T, houseM, hi++, hln, hla, ENV_SCALE * (0.85 + povNoise(j + k) * 0.3), (hb + povNoise(j * 9) * 40) * Math.PI / 180, tmp);
      }
    }
    // roadside poles every ~150 m, uphill side
    if (k % 6 === 2 && pi < povEnv.P) {
      const [pla, pln] = povOffsetLL(la, ln, brg + 90, 5.4);
      povEnvSetInst(T, [povEnv.poles], pi++, pln, pla, ENV_SCALE, 0, tmp);
    }
    // white crash-barrier blocks on the OUTSIDE of sharp bends
    const dBrg = povAngNorm(brgAt(Math.min(total, dd + 25)) - brg);
    if (Math.abs(dBrg) > 10 && bi + 4 <= povEnv.B) {
      const side = dBrg > 0 ? -1 : 1;
      for (let j = 0; j < 4 && bi < povEnv.B; j++) {
        const jd = Math.min(total, dd + j * 6.5);
        const [bla2, bln2] = ptAt(jd);
        const [ba, bo] = povOffsetLL(bla2, bln2, brgAt(jd) + 90 * side, 4.3);
        povEnvSetInst(T, [povEnv.bars], bi++, bo, ba, ENV_SCALE, brgAt(jd) * Math.PI / 180, tmp);
      }
    }
  }
  for (; ti < povEnv.N; ti++) treeM.forEach(m => m.setMatrixAt(ti, zero));
  for (; pi < povEnv.P; pi++) povEnv.poles.setMatrixAt(pi, zero);
  for (; bi < povEnv.B; bi++) povEnv.bars.setMatrixAt(bi, zero);
  for (; li < povEnv.L; li++) leafM.forEach(m => m.setMatrixAt(li, zero));
  for (; hi < povEnv.V; hi++) houseM.forEach(m => m.setMatrixAt(hi, zero));
  [povEnv.canopy, povEnv.canopy2, povEnv.trunks, povEnv.poles, povEnv.bars, povEnv.leafs, povEnv.leafTrunks, povEnv.houses, povEnv.roofs].forEach(m => { m.instanceMatrix.needsUpdate = true; });
}

function setViewMode(want3d) {
  if (is3D === want3d) return;
  is3D = want3d;
  try { localStorage.setItem("bus_map_2d", is3D ? "0" : "1"); } catch (_) {}
  applyViewMode(true);
}

function goHome() {
  const n = (busMap?._stopMarkers || []).find(s => s.name === "North") || routeStops().find(s => s.name === "North");
  if (n && busMap) busMap.flyTo({ center: [n.lng, n.lat], zoom: 15, pitch: is3D ? 58 : 0, bearing: is3D ? -18 : 0, duration: 1000 });
}
function fitAll() {
  if (!busMap) return;
  const mlg = MLG(), b = new mlg.LngLatBounds();
  routePath().forEach(p => b.extend([p[1], p[0]]));
  Object.values(busMarkers).forEach(m => { const ll = m.marker.getLngLat(); b.extend([ll.lng, ll.lat]); });
  busMap.fitBounds(b, { padding: 48, pitch: is3D ? 58 : 0, duration: 800, maxZoom: 15 });
}
function toggleFullscreen() {
  const host = document.getElementById("liveMap");
  if (!document.fullscreenElement) host?.requestFullscreen?.().then(() => setTimeout(() => busMap?.resize(), 250)).catch(() => {});
  else document.exitFullscreen?.().then(() => setTimeout(() => busMap?.resize(), 250)).catch(() => {});
}

// MapLibre custom control: segmented 2D/3D + home + fit + fullscreen.
class MapCtrlCluster {
  onAdd() {
    const wrap = document.createElement("div");
    wrap.className = "maplibregl-ctrl maplibregl-ctrl-group map-ctrl";
    const seg = document.createElement("div");
    seg.className = "map-seg";
    seg.innerHTML =
      `<button type="button" id="seg2d" title="Flat 2D view"${!is3D ? ' class="seg-on"' : ''}>2D</button>` +
      `<button type="button" id="seg3d" title="Tilted 3D view"${is3D ? ' class="seg-on"' : ''}>3D</button>`;
    seg.querySelector("#seg2d").onclick = () => setViewMode(false);
    seg.querySelector("#seg3d").onclick = () => setViewMode(true);
    const bm = document.createElement("div");
    bm.className = "map-seg";
    bm.innerHTML =
      `<button type="button" id="bmMap" title="Map view"${basemap === "map" ? ' class="seg-on"' : ''}>🗺️</button>` +
      `<button type="button" id="bmSat" title="Satellite view"${basemap === "satellite" ? ' class="seg-on"' : ''}>🛰️</button>`;
    bm.querySelector("#bmMap").onclick = () => setBasemap("map");
    bm.querySelector("#bmSat").onclick = () => setBasemap("satellite");
    const home = document.createElement("button"); home.type = "button"; home.title = "Home — North campus"; home.textContent = "🏠"; home.onclick = goHome;
    const fit = document.createElement("button"); fit.type = "button"; fit.title = "Fit route + buses"; fit.textContent = "🎯"; fit.onclick = fitAll;
    const ride = document.createElement("button"); ride.type = "button"; ride.title = "Ride Mode — sit inside a bus"; ride.textContent = "🪟"; ride.onclick = povRideBest;
    try { if (localStorage.getItem("bus_pov_promo_seen") !== "1") ride.classList.add("ride-new"); } catch (_) {}
    const fs = document.createElement("button"); fs.type = "button"; fs.title = "Fullscreen"; fs.textContent = "⛶"; fs.onclick = toggleFullscreen;
    wrap.append(seg, bm, home, fit, ride, fs);
    this._c = wrap; return wrap;
  }
  onRemove() { this._c?.parentNode?.removeChild(this._c); }
}

/* ── Ambience: time-of-day sky + animated river ───────────────────────── */
function todBucket() {
  const h = new Date().getHours();
  return (h >= 6 && h < 8) ? "dawn" : (h >= 8 && h < 17) ? "day" : (h >= 17 && h < 20) ? "dusk" : "night";
}
function applyTimeOfDaySky(dark) {
  // POV rides use their own sky — at pitch ~84 the whole view sits in the
  // horizon-fog band, and the normal (esp. night) fog blends the world to black.
  if (pov) { applyPovSky(); return; }
  const tod = todBucket();
  let sky, horizon, fog;
  if (tod === "dawn")      { sky = "#9bb7e0"; horizon = "#ffd9a0"; fog = "#ffe8cf"; }
  else if (tod === "day")  { sky = dark ? "#0b1020" : "#bfe0ff"; horizon = dark ? "#1a2230" : "#eaf3ff"; fog = dark ? "#0d0f14" : "#ffffff"; }
  else if (tod === "dusk") { sky = "#3a4a78"; horizon = "#ff9e5e"; fog = "#ffcaa0"; }
  else                     { sky = "#06080f"; horizon = "#10172a"; fog = "#070910"; }
  // Live-weather override: overcast/rain/snow flattens the sky into a moody haze.
  const wk = wxState.kind;
  if (wk === "rain" || wk === "thunder")      { sky = "#3d4654"; horizon = "#5a6373"; fog = "#4a525f"; }
  else if (wk === "snow")                     { sky = "#5d6878"; horizon = "#aeb8c4"; fog = "#c7cfd8"; }
  else if (wk === "fog")                      { sky = "#78818e"; horizon = "#9aa3ae"; fog = "#a8b0ba"; }
  try { busMap.setSky({ "sky-color": sky, "horizon-color": horizon, "fog-color": fog, "sky-horizon-blend": 0.5, "horizon-fog-blend": 0.5 }); } catch (_) {}
  // CSS hooks: headlights at night, vignette strength, weather tint
  const host = document.getElementById("liveMap");
  if (host) {
    host.classList.remove("tod-dawn", "tod-day", "tod-dusk", "tod-night");
    host.classList.add("tod-" + tod);
  }
}
function addRiverFlow(dark) {
  if (!busMap || !busMap.getSource("openmaptiles")) return;
  const WATER = dark ? "#1f5e86" : "#5cb3e6";     // clearly blue
  try {
    // 1) Recolor existing water POLYGONS (the wide Beas renders as a fill, not a line).
    (busMap.getStyle().layers || []).forEach(l => {
      if (l["source-layer"] === "water" && l.type === "fill") {
        try { busMap.setPaintProperty(l.id, "fill-color", WATER); busMap.setPaintProperty(l.id, "fill-opacity", 0.92); } catch (_) {}
      }
    });
    // 2) Blue lines for narrower waterways (streams/canals).
    if (!busMap.getLayer("river-base")) {
      busMap.addLayer({ id: "river-base", type: "line", source: "openmaptiles", "source-layer": "waterway",
        layout: { "line-cap": "round" }, paint: { "line-color": WATER, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.2, 15, 7], "line-opacity": 0.85 } }, "route-glow");
    }
    // 3) Animated lighter "flow" highlight on top of the waterways.
    if (!busMap.getLayer("river-flow")) {
      busMap.addLayer({ id: "river-flow", type: "line", source: "openmaptiles", "source-layer": "waterway",
        layout: { "line-cap": "round" }, paint: { "line-color": dark ? "#9fe0ff" : "#e0f4ff", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.7, 15, 3], "line-opacity": 0.8, "line-dasharray": [0, 3, 5] } }, "route-glow");
    }
  } catch (_) {}
}
// India map-compliance: OpenFreeMap's vector tiles draw the *international* depiction of borders
// (LoC, Aksai Chin, PoK shown as disputed). Free keyless tiles can't render India's official claim,
// so we hide every admin boundary line — a campus 21 km route needs none, and showing a contested
// border to Indian students is worse than showing none. Re-runs after a basemap setStyle().
function hideBoundaryLines() {
  if (!busMap) return;
  try {
    (busMap.getStyle().layers || []).forEach(l => {
      if (l["source-layer"] === "boundary" || /boundary|admin|border|disputed/i.test(l.id)) {
        try { busMap.setLayoutProperty(l.id, "visibility", "none"); } catch (_) {}
      }
    });
  } catch (_) {}
}

// animate the river + route pulse dashes ("ant-march" → flowing motion)
const RIVER_FRAMES = [[0,3,5],[0.5,3,4.5],[1,3,4],[1.5,3,3.5],[2,3,3],[2.5,3,2.5],[3,3,2],[3.5,3,1.5]];
const PULSE_FRAMES = [[0,4,3],[1,4,2],[2,4,1],[3,4,0],[0,1,4,2],[0,2,4,1],[0,3,4,0]];
let dashTimer = null, dashI = 0;
function startDashFlow() {
  if (dashTimer) return;
  dashTimer = setInterval(() => {
    if (document.hidden) return;
    dashI++;
    try { if (busMap.getLayer("river-flow")) busMap.setPaintProperty("river-flow", "line-dasharray", RIVER_FRAMES[dashI % RIVER_FRAMES.length]); } catch (_) {}
    try { if (busMap.getLayer("route-pulse")) busMap.setPaintProperty("route-pulse", "line-dasharray", PULSE_FRAMES[dashI % PULSE_FRAMES.length]); } catch (_) {}
  }, 130);
}

/* ── route spark: a warm light that streaks Mandi→North every ~7s ─────── */
let sparkTimer = null, sparkRAF = null;
const REDUCED_MOTION = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
function startRouteSpark() {
  if (sparkTimer || REDUCED_MOTION()) return;
  const SWEEP = 3200, EVERY = 7000;
  const run = () => {
    if (document.hidden || !busMap || !busMap.getSource("route-spark")) return;
    const t0 = performance.now(), total = routeTotalLen();
    const frame = (t) => {
      const k = (t - t0) / SWEEP;
      const src = busMap.getSource("route-spark");
      if (!src) { sparkRAF = null; return; }
      if (k >= 1) { try { src.setData({ type: "FeatureCollection", features: [] }); } catch (_) {} sparkRAF = null; return; }
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;   // easeInOutQuad
      const [lat, lng] = pointAtDistance(e * total);
      try { src.setData({ type: "Feature", geometry: { type: "Point", coordinates: [lng, lat] } }); } catch (_) {}
      sparkRAF = requestAnimationFrame(frame);
    };
    if (!sparkRAF) sparkRAF = requestAnimationFrame(frame);
  };
  sparkTimer = setInterval(run, EVERY);
  setTimeout(run, 1200);   // first spark soon after load
}

/* ── LIVE WEATHER on the map (Open-Meteo, keyless free tier) ────────────
   Fetch real Kamand conditions → canvas rain/snow over the map + moody sky.
   Any failure = no effect. Shares its 15-min sessionStorage cache with the
   home-page weather card (same key, same endpoint). */
const WX_LAT = 31.78, WX_LNG = 76.99, WX_CACHE_KEY = "wx_kamand_v1", WX_TTL = 15 * 60 * 1000;
const WX_URL = `https://api.open-meteo.com/v1/forecast?latitude=${WX_LAT}&longitude=${WX_LNG}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FKolkata`;
function wxKindOf(code) {
  if (code >= 95) return "thunder";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if (code === 45 || code === 48) return "fog";
  if (code >= 2) return "cloud";
  return "clear";
}
function wxLabelOf(code) {
  const M = { 0: "clear", 1: "mostly clear", 2: "partly cloudy", 3: "overcast", 45: "foggy", 48: "icy fog",
    51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 56: "freezing drizzle", 57: "freezing drizzle",
    61: "light rain", 63: "rain", 65: "heavy rain", 66: "freezing rain", 67: "freezing rain",
    71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains",
    80: "light showers", 81: "showers", 82: "violent showers", 85: "snow showers", 86: "snow showers",
    95: "thunderstorm", 96: "thunderstorm + hail", 99: "thunderstorm + hail" };
  return M[code] || "—";
}
function wxEmojiOf(code, isDay = 1) {
  const k = wxKindOf(code);
  if (k === "thunder") return "⛈";
  if (k === "snow") return "🌨";
  if (k === "rain") return code >= 80 ? "🌧" : "🌦";
  if (k === "fog") return "🌫";
  if (k === "cloud") return code === 3 ? "☁️" : "⛅";
  return isDay ? "☀️" : "🌙";
}
async function fetchWeather() {
  try {
    const c = JSON.parse(sessionStorage.getItem(WX_CACHE_KEY) || "null");
    if (c && Date.now() - c.t < WX_TTL) return c.data;
  } catch (_) {}
  const res = await fetch(WX_URL);
  if (!res.ok) throw new Error("wx " + res.status);
  const data = await res.json();
  try { sessionStorage.setItem(WX_CACHE_KEY, JSON.stringify({ t: Date.now(), data })); } catch (_) {}
  return data;
}

const wxState = { kind: null, code: null, wind: 0, canvas: null, ctx: null, raf: null, parts: [], flashAt: 0 };
function initMapWeather() {
  if (wxState.scheduled) return;   // survives rebuildBusMap re-entry
  wxState.scheduled = true;
  wxRefresh();
}
function wxRefresh() {
  fetchWeather().then(d => {
    const cur = d?.current; if (!cur) return;
    wxState.code = cur.weather_code; wxState.kind = wxKindOf(cur.weather_code); wxState.wind = cur.wind_speed_10m || 0;
    renderWxChip(cur);
    if (busMap) applyTimeOfDaySky(busMap._dark);   // re-tint sky with real conditions
    const host = document.getElementById("liveMap");
    host?.classList.toggle("wx-fog", wxState.kind === "fog");
    if ((wxState.kind === "rain" || wxState.kind === "snow" || wxState.kind === "thunder") && !REDUCED_MOTION()) startWxParticles();
  }).catch(() => {});
  setTimeout(wxRefresh, WX_TTL + 30000);   // refresh every ~15 min
}
function renderWxChip(cur) {
  const host = document.getElementById("liveMap"); if (!host) return;
  let chip = host.querySelector(".map-wx-chip");
  if (!chip) { chip = document.createElement("div"); chip.className = "map-wx-chip"; host.appendChild(chip); }
  chip.textContent = `${wxEmojiOf(cur.weather_code, cur.is_day)} ${Math.round(cur.temperature_2m)}° · ${wxLabelOf(cur.weather_code)}`;
}
function startWxParticles() {
  const host = document.getElementById("liveMap"); if (!host || wxState.canvas) return;
  const cv = document.createElement("canvas");
  cv.className = "map-wx-canvas"; host.appendChild(cv);
  wxState.canvas = cv; wxState.ctx = cv.getContext("2d");
  const mobile = window.innerWidth < 640;
  const heavy = [55, 65, 67, 75, 82, 86, 95, 96, 99].includes(wxState.code);
  const N = wxState.kind === "snow" ? (mobile ? 70 : 120) : (mobile ? 90 : 160) * (heavy ? 1.3 : 0.8);
  const size = () => {
    const dpr = Math.min(1.5, window.devicePixelRatio || 1), r = host.getBoundingClientRect();
    cv.width = r.width * dpr; cv.height = r.height * dpr; wxState.dpr = dpr;
  };
  size(); window.addEventListener("resize", size);
  const rnd = (a, b) => a + Math.random() * (b - a);
  wxState.parts = Array.from({ length: Math.round(N) }, () => ({
    x: Math.random(), y: Math.random(), z: rnd(0.4, 1),
    vy: wxState.kind === "snow" ? rnd(0.35, 0.9) : rnd(4.2, 6.5), sway: rnd(0, Math.PI * 2)
  }));
  const tilt = Math.min(0.45, (wxState.wind || 0) / 40);   // wind tilts rain
  const step = (t) => {
    if (!wxState.canvas) return;
    if (document.hidden) { wxState.raf = requestAnimationFrame(step); return; }
    const { ctx } = wxState, W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    const snow = wxState.kind === "snow";
    ctx.strokeStyle = "rgba(210,225,245,.55)"; ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = wxState.dpr;
    wxState.parts.forEach(p => {
      p.y += p.vy * p.z / 700;
      p.x += snow ? Math.sin(t / 900 + p.sway) * 0.0006 : tilt * p.vy * p.z / 900;
      if (p.y > 1.02) { p.y = -0.02; p.x = Math.random(); }
      if (p.x > 1.02) p.x = -0.02; if (p.x < -0.02) p.x = 1.02;
      const x = p.x * W, y = p.y * H;
      if (snow) { ctx.globalAlpha = 0.4 + p.z * 0.5; ctx.beginPath(); ctx.arc(x, y, (0.9 + p.z * 1.6) * wxState.dpr, 0, 7); ctx.fill(); }
      else { ctx.globalAlpha = 0.25 + p.z * 0.45; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - tilt * 14 * wxState.dpr, y - (8 + p.z * 8) * wxState.dpr); ctx.stroke(); }
    });
    ctx.globalAlpha = 1;
    // occasional lightning flash
    if (wxState.kind === "thunder" && t > wxState.flashAt) {
      host.classList.add("wx-flash");
      setTimeout(() => host.classList.remove("wx-flash"), 180);
      wxState.flashAt = t + 6000 + Math.random() * 5000;
    }
    wxState.raf = requestAnimationFrame(step);
  };
  wxState.raf = requestAnimationFrame(step);
}

// Rebuild the map after an admin route switch (geometry changed underneath us).
function rebuildBusMap() {
  if (dashTimer) { clearInterval(dashTimer); dashTimer = null; }
  if (sparkTimer) { clearInterval(sparkTimer); sparkTimer = null; }
  if (sparkRAF) { cancelAnimationFrame(sparkRAF); sparkRAF = null; }
  if (wxState.raf) { cancelAnimationFrame(wxState.raf); wxState.raf = null; }
  if (wxState.canvas) { try { wxState.canvas.remove(); } catch (_) {} wxState.canvas = null; wxState.ctx = null; wxState.parts = []; }
  if (busMap) { try { busMap.remove(); } catch (_) {} busMap = null; }
  mapReady = false; followId = null; youMarker = null; myLoc = null;
  busMeshLayerAdded = false; busMeshEnabled = false; flewIn = false; meshOrigin = null;
  Object.keys(busMarkers).forEach(id => { delete busMarkers[id]; });
  Object.keys(schedMarkers).forEach(k => { delete schedMarkers[k]; });
  Object.keys(pubMarkers).forEach(k => { delete pubMarkers[k]; });
  PUB = null;
  Object.keys(busTrails).forEach(id => { delete busTrails[id]; });
  Object.keys(busMeshes).forEach(k => { delete busMeshes[k]; });
  initBusMap();
}

// Read the admin-selected active route (cached locally; refreshed from Firestore).
async function loadActiveRoute() {
  try {
    const cached = localStorage.getItem("bus_active_route");
    if (cached && ROUTE_IDS.includes(cached)) setActiveRoute(cached);
  } catch (_) {}
  try {
    const snap = await getDoc(doc(db, "settings", "busRoute"));
    const id = snap.exists() ? snap.data().active : null;
    if (id && ROUTE_IDS.includes(id)) {
      const changed = id !== activeRouteId();
      setActiveRoute(id);
      try { localStorage.setItem("bus_active_route", id); } catch (_) {}
      if (changed && busMap) rebuildBusMap();
    }
  } catch (_) {}
}

async function initLiveTab() {
  buildBusSelectGrid();
  renderContribCard();
  renderHomeBanner();
  await loadActiveRoute();
  initBusMap();
  maybeShowPovPromo();

  // animate scheduled "ideal" buses along the road
  renderScheduledBuses();
  if (schedTimer) clearInterval(schedTimer);
  schedTimer = setInterval(renderScheduledBuses, 1000);

  let supabase;
  try { supabase = getSupabase(); }
  catch (_) {
    const nd = document.getElementById("liveNoData");
    if (nd) { nd.style.display = ""; nd.textContent = "Live tracking is not configured yet."; }
    return;
  }

  Promise.resolve(supabase.rpc("purge_bus_data")).catch(() => {});
  try {
    const { data } = await supabase.from("bus_live").select("*");
    (data || []).forEach(applyBusRow);
  } catch (_) {}

  if (busLiveChannel) { supabase.removeChannel(busLiveChannel); busLiveChannel = null; }
  busLiveChannel = supabase.channel("bus-live")
    .on("postgres_changes", { event: "*", schema: "public", table: "bus_live" }, payload => {
      if (payload.eventType === "DELETE") removeBusRow((payload.old || {}).bus_id);
      else applyBusRow(payload.new);
    })
    .subscribe();

  if (livePurgeTimer) clearInterval(livePurgeTimer);
  livePurgeTimer = setInterval(() => {
    try { Promise.resolve(getSupabase().rpc("purge_bus_data")).catch(() => {}); } catch (_) {}
    sweepStale();
  }, 30000);
  if (liveTickTimer) clearInterval(liveTickTimer);
  liveTickTimer = setInterval(refreshLiveMeta, 5000);
  // dead-reckon buses whose GPS dropped, so they keep gliding on schedule (every ~1.5s)
  if (extrapTimer) clearInterval(extrapTimer);
  extrapTimer = setInterval(extrapolateLiveBuses, 1500);
  // pick up an admin road switch (settings/busRoute) on an already-open tab (~1 min)
  if (routeTimer) clearInterval(routeTimer);
  routeTimer = setInterval(loadActiveRoute, 60000);
}

/* ── Animated vehicle marker (top-down bus that steers along the road) ─────
   One builder for live + scheduled buses. MapLibre rotates the marker element
   (rotationAlignment/pitchAlignment "map") so the bus lies flat on the road in
   2D AND 3D and turns through hairpins; the ID chip counter-rotates via --cbrg
   to stay readable. --spin drives the speed-streak animation while `.moving`.
   Built once on create; updates only toggle classes + CSS vars (no innerHTML reset). */
function spinDuration(speedKmh, moving) {
  if (!moving) return "0s";
  const v = Math.max(6, Math.min(60, speedKmh || 22));   // km/h, clamped
  return (0.95 - (v - 6) / 54 * 0.7).toFixed(2) + "s";    // ~0.95s slow … ~0.25s fast
}
function vehHTML(id) {
  return `<span class="veh-glow"></span>
    <span class="veh-rig">
      <span class="veh-shadow"></span>
      <span class="veh-lights"></span>
      <span class="veh-streaks"><i></i><i></i><i></i></span>
      <svg class="veh-top" viewBox="0 0 30 62" aria-hidden="true">
        <rect class="b-mirror" x="0.2" y="11" width="3.6" height="7" rx="1.6"/>
        <rect class="b-mirror" x="26.2" y="11" width="3.6" height="7" rx="1.6"/>
        <rect class="b-body" x="3" y="1" width="24" height="60" rx="7.5"/>
        <rect class="b-head" x="5.2" y="1.6" width="6" height="2.6" rx="1.3"/>
        <rect class="b-head" x="18.8" y="1.6" width="6" height="2.6" rx="1.3"/>
        <path class="b-windshield" d="M6.4 6.2 h17.2 l-2.4 7.2 h-12.4 z"/>
        <rect class="b-roof" x="7.2" y="16" width="15.6" height="34" rx="4.5"/>
        <rect class="b-hatch" x="11" y="21.5" width="8" height="7" rx="2"/>
        <rect class="b-hatch" x="11" y="36.5" width="8" height="7" rx="2"/>
        <rect class="b-rearwin" x="6.4" y="52" width="17.2" height="5.6" rx="2"/>
        <rect class="b-brake" x="5.2" y="58.4" width="6" height="2.4" rx="1.2"/>
        <rect class="b-brake" x="18.8" y="58.4" width="6" height="2.4" rx="1.2"/>
      </svg>
    </span>
    <span class="veh-chip"><b class="veh-id">${id}</b><span class="veh-tag"></span></span>`;
}
function vehClass(kind, { conf, stale, moving, dir }) {
  return `bus-veh ${kind}` +
    (conf ? " confirmed" : kind === "live" ? " approx" : "") +
    (stale ? " stale" : "") + (moving ? " moving" : "") +
    (dir === "south" ? " face-south" : " face-north");
}
function busVehState(row) {
  const phase = busPhase(row);
  const paused = phase === "paused";
  const moving = phase === "estimated" || (phase === "live" && row.status === "moving");
  return {
    cls: vehClass("live", { conf: row.confidence === "confirmed", stale: paused, moving, dir: row.direction }) + (phase === "estimated" ? " estimated" : ""),
    spin: spinDuration(row.speed || IDEAL_KMH, moving)
  };
}

function busPopupHtml(row) {
  const phase = busPhase(row);
  const dd = displayDist(row);   // extrapolated distance while "estimated"
  const spdVal = phase === "estimated" ? ((row.speed && row.speed > 5) ? row.speed : IDEAL_KMH) : row.speed;
  const spd = spdVal ? `${Math.round(spdVal)} km/h` : "—";
  const conf = row.confidence === "confirmed"
    ? `<b style="color:#46d160">confirmed</b>`
    : `<b style="color:#f0a030">approximate · ${row.contributor_count} source${row.contributor_count === 1 ? "" : "s"}</b>`;
  const next = row.direction === "south" ? "South" : "North";
  const eta = etaToStop(dd, next, row.direction === "south" ? -1 : 1);
  const etaTxt = eta ? `ETA ${next}: <b>${Math.max(1, Math.round(eta / 60))} min</b><br>` : "";
  const pct = Math.max(2, Math.min(100, Math.round(dd / (routeTotalLen() || 1) * 100)));
  const bar = `<div style="margin:5px 0 3px;height:5px;border-radius:3px;background:rgba(128,128,128,.25);overflow:hidden">
      <div style="height:100%;width:${pct}%;background:linear-gradient(90deg,#ff7a45,#ffd9a8);border-radius:3px"></div></div>
    <div style="font-size:10px;color:#888">Mandi → South → North · ${pct}% of route</div>`;
  let toYou = "";
  if (myLoc) {
    const [lat, lng] = pointAtDistance(dd);
    const d = haversineM(myLoc[0], myLoc[1], lat, lng);
    toYou = `<br>📍 <b>${d < 1000 ? Math.round(d) + " m" : (d / 1000).toFixed(1) + " km"}</b> from you`;
  }
  const crowd = row.crowd ? `<br>${crowdLabel(row.crowd)}` : "";
  const head = phase === "paused"
    ? `<b>🚌 Bus ${row.bus_id} — <span style="color:#f0a030">⏸ PAUSED</span></b><br><span style="color:#888">sharer's screen is off or offline</span><br>`
    : phase === "estimated"
    ? `<b>🚌 Bus ${row.bus_id} — <span style="color:#5b9cff">📍 Estimated</span></b><br><span style="color:#888">GPS paused — continuing on schedule</span><br>`
    : `<b>🚌 Bus ${row.bus_id} — LIVE tracked</b><br>${conf}<br>`;
  return `<div style="font-size:13px;line-height:1.5">
    ${head}${dirArrow(row.direction) || "—"} · ${spd}${crowd}<br>
    ${etaTxt}🙏 ${row.contributor_count} sharing · last seen ${agoText(row.updated_at)} ago${toYou}
    ${bar}<div style="font-size:10px;color:#888;margin-top:3px">Tap the bus to follow it</div>
    <button type="button" class="pov-btn" data-pov="live:${row.bus_id}">🪟 Ride this bus</button></div>`;
}

function applyBusRow(row) {
  if (!row || !row.bus_id) return;
  // a live row always supersedes a local self-rendered bus of the same id
  busRows[row.bus_id] = row;
  updateBusCard(row);
  const mlg = MLG();
  if (!mapReady || !mlg) return;
  const dd = displayDist(row);
  const [lat, lng] = pointAtDistance(dd);
  const brg = routeBearingAt(dd, busDirSign(row));
  const st = busVehState(row);
  let m = busMarkers[row.bus_id];
  if (!m) {
    const el = document.createElement("div");
    el.className = st.cls; el.style.setProperty("--spin", st.spin); el.innerHTML = vehHTML(row.bus_id);
    const popup = new mlg.Popup({ offset: 30, closeButton: false }).setHTML(busPopupHtml(row));
    const marker = new mlg.Marker({ element: el, anchor: "center", rotation: brg, rotationAlignment: "map", pitchAlignment: "map" })
      .setLngLat([lng, lat]).setPopup(popup).addTo(busMap);
    el.addEventListener("click", () => followBus(row.bus_id));
    busMarkers[row.bus_id] = { id: row.bus_id, marker, el, from: [lat, lng], to: [lat, lng], start: performance.now(), brg, fromBrg: brg, toBrg: brg };
    chipRotation(el, brg);
    applyDomVehVisibility(el);   // mesh already active → hide the flat bus immediately
  } else {
    m.el.className = st.cls + " maplibregl-marker maplibregl-marker-anchor-center"; m.el.style.setProperty("--spin", st.spin);   // keep streaks animating (no innerHTML reset; keep ML marker classes)
    m.marker.getPopup().setHTML(busPopupHtml(row));
    const cur = m.marker.getLngLat();
    m.from = [cur.lat, cur.lng]; m.to = [lat, lng];
    m.fromBrg = m.brg != null ? m.brg : brg; m.toBrg = brg;
    m.start = performance.now();
    animateMarkers();
  }
  pushTrail(row.bus_id, [lat, lng]);
}

function removeBusRow(busId) {
  if (!busId) return;
  delete busRows[busId];
  const m = busMarkers[busId];
  if (m) { try { m.marker.remove(); } catch (_) {} delete busMarkers[busId]; }
  const el = document.getElementById("busStatus_" + busId);
  if (el) { el.textContent = "No data"; el.classList.remove("moving"); }
}

function animateMarkers() {
  if (animRAF) return;
  const DUR = 1400;
  const step = (t) => {
    let active = false;
    Object.values(busMarkers).forEach(m => {
      const k = Math.min(1, (t - m.start) / DUR);
      if (k < 1) active = true;
      const lat = m.from[0] + (m.to[0] - m.from[0]) * k, lng = m.from[1] + (m.to[1] - m.from[1]) * k;
      m.marker.setLngLat([lng, lat]);
      if (m.toBrg != null) {
        const brg = lerpAngle(m.fromBrg != null ? m.fromBrg : m.toBrg, m.toBrg, k);
        m.brg = (brg + 360) % 360;
        try { m.marker.setRotation(m.brg); } catch (_) {}
        chipRotation(m.el, m.brg);
      }
      if (followId === m.id) {
        // 3D → chase cam: glide behind the bus, camera turning with the road
        if (is3D && !document.hidden) { try { busMap.jumpTo({ center: [lng, lat], bearing: m.brg ?? busMap.getBearing(), pitch: Math.max(busMap.getPitch(), 55) }); } catch (_) {} }
        else busMap.setCenter([lng, lat]);
      }
    });
    updateStopPulses();
    animRAF = active ? requestAnimationFrame(step) : null;
  };
  animRAF = requestAnimationFrame(step);
}

/* ── comet trails behind live buses ───────────────────────────────────── */
const busTrails = {};   // id -> [[lat,lng], …] most-recent last
function pushTrail(id, ll) {
  const arr = busTrails[id] || (busTrails[id] = []);
  const last = arr[arr.length - 1];
  if (last && haversineM(last[0], last[1], ll[0], ll[1]) < 4) return;  // skip jitter
  arr.push(ll);
  if (arr.length > 8) arr.shift();
  renderTrails();
}
function renderTrails() {
  if (!busMap || !busMap.getSource("trails")) return;
  const features = Object.values(busTrails)
    .filter(a => a.length >= 2)
    .map(a => ({ type: "Feature", geometry: { type: "LineString", coordinates: a.map(p => [p[1], p[0]]) } }));
  try { busMap.getSource("trails").setData({ type: "FeatureCollection", features }); } catch (_) {}
}

/* ── tap-to-follow a bus ──────────────────────────────────────────────── */
let followId = null;
function followBus(id) {
  if (followId === id) { followId = null; showToast("Stopped following Bus " + id); return; }
  followId = id;
  const m = busMarkers[id];
  if (m && busMap) {
    const ll = m.marker.getLngLat();
    // 3D → settle into the chase cam (behind the bus, looking down the road)
    busMap.flyTo({ center: [ll.lng, ll.lat], zoom: Math.max(busMap.getZoom(), is3D ? 15.5 : 15), pitch: is3D ? 62 : 0, bearing: is3D && m.brg != null ? m.brg : busMap.getBearing(), duration: 900 });
  }
  showToast("📍 Following Bus " + id + " — tap it again to release");
}
// release follow when the user drags the map
function wireFollowRelease() {
  if (!busMap) return;
  busMap.on("dragstart", () => { if (followId) followId = null; });
}

/* ── stop arrival pulse (a stop glows when a bus is within ~150 m) ─────── */
function updateStopPulses() {
  const stops = busMap?._stopMarkers; if (!stops) return;
  const live = Object.values(busMarkers).map(m => m.marker.getLngLat());
  stops.forEach(s => {
    let best = Infinity;
    live.forEach(ll => { const d = haversineM(s.lat, s.lng, ll.lat, ll.lng); if (d < best) best = d; });
    s.el.classList.toggle("near", best < 150);              // arrival pulse
    s.el.classList.toggle("approach", best >= 150 && best < 400);   // anticipation halo
  });
}

function updateBusCard(row) {
  const el = document.getElementById("busStatus_" + row.bus_id);
  if (!el) return;
  const phase = busPhase(row);
  const crowd = row.crowd ? " · " + crowdLabel(row.crowd) : "";
  if (phase === "paused") {
    el.textContent = `⏸ Paused · last seen ${agoText(row.updated_at)} ago${crowd}`;
    el.classList.remove("moving");
  } else if (phase === "estimated") {
    el.textContent = `📍 Estimated · ${dirArrow(row.direction) || "on schedule"}${crowd}`;
    el.classList.add("moving");
  } else if (row.status === "moving") {
    el.textContent = `${dirArrow(row.direction) || "Moving"} · ${row.confidence}${crowd}`;
    el.classList.add("moving");
  } else {
    el.textContent = `At stop · ${row.confidence}${crowd}`;
    el.classList.remove("moving");
  }
}

function refreshLiveMeta() {
  Object.values(busRows).forEach(updateBusCard);
  Object.entries(busMarkers).forEach(([id, m]) => {
    const p = m.marker.getPopup();
    if (p && p.isOpen() && busRows[id]) p.setHTML(busPopupHtml(busRows[id]));
  });
  const banner = document.getElementById("liveContributors");
  if (banner) {
    const total = Object.values(busRows).reduce((s, r) => s + (busAge(r) < 600000 ? (r.contributor_count || 0) : 0), 0);
    banner.textContent = total > 0 ? `🙏 ${total} sharing now` : "no live buses";
  }
  checkStopAlerts();
  renderHomeBanner();
}

function sweepStale() {
  Object.values(busRows).forEach(r => { if (busAge(r) > 600000) removeBusRow(r.bus_id); });
}

// DEAD-RECKONING tick: while a live bus's GPS is paused (sharer backgrounded / got off but the
// bus keeps going), glide its marker forward along the route at the ideal speed so viewers see it
// continue on schedule instead of frozen. A fresh ping (applyBusRow) snaps it back to reality.
function extrapolateLiveBuses() {
  if (!mapReady) return;
  Object.values(busRows).forEach(row => {
    if (busPhase(row) !== "estimated") return;
    const m = busMarkers[row.bus_id];
    if (!m) return;
    const dd = displayDist(row);
    const [lat, lng] = pointAtDistance(dd);
    const cur = m.marker.getLngLat();
    if (haversineM(cur.lat, cur.lng, lat, lng) < 1) return;   // already there
    const st = busVehState(row);
    m.el.className = st.cls + " maplibregl-marker maplibregl-marker-anchor-center"; m.el.style.setProperty("--spin", st.spin);
    m.from = [cur.lat, cur.lng]; m.to = [lat, lng];
    m.fromBrg = m.brg != null ? m.brg : null; m.toBrg = routeBearingAt(dd, busDirSign(row));
    m.start = performance.now();
    pushTrail(row.bus_id, [lat, lng]);
    animateMarkers();
  });
}

/* ── SCHEDULED ("ideal") BUSES — animated from the timetable ───────────────
   Buses glide along the road per the schedule even when nobody shares GPS.
   The moment someone shares a bus, that letter becomes a LIVE tracked bus and
   its scheduled ghost is hidden. */
const schedMarkers = {};   // key -> { marker, el, busId, from, to, start }
let schedTimer = null, schedAnimRAF = null;
const stopDist = n => (routeStops().find(s => s.name === n) || {}).distAlong || 0;
// South↔North leg duration comes from the ACTIVE route's stop timings:
// old road ≈ 15 min, new shortcut ≈ 7 min.
function shuttleLegMs() {
  const st = routeStops();
  const s = st.find(x => x.name === "South"), n = st.find(x => x.name === "North");
  return (s && n) ? Math.abs(n.durToHere - s.durToHere) * 1000 : 15 * 60000;
}

function todayMidnightMs() { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }

function computeScheduledTrips(now) {
  const trips = [], mid = todayMidnightMs();
  const SOUTH_D = stopDist("South"), NORTH_D = stopDist("North");
  let sh = {}, mandi = [];
  try { sh = getShuttleSchedule(); } catch (_) {}
  try { mandi = getMandiSchedule(); } catch (_) {}

  const addShuttle = (list, fromD, toD) => (list || []).forEach(e => {
    const dep = mid + parseTime(e.t) * 60000, dur = shuttleLegMs();   // route-dependent South↔North leg
    if (now >= dep && now <= dep + dur) {
      const p = (now - dep) / dur, dist = fromD + p * (toD - fromD);
      (e.b || []).forEach(letter => trips.push({ key: `s_${e.t}_${letter}_${fromD}`, busId: letter, dist, dir: toD > fromD ? "north" : "south" }));
    }
  });
  addShuttle(sh.southToNorth, SOUTH_D, NORTH_D);
  addShuttle(sh.northToSouth, NORTH_D, SOUTH_D);

  (mandi || []).forEach(e => {
    const dep = mid + parseTime(e.dep) * 60000, arr = mid + parseTime(e.arr) * 60000;
    if (arr > dep && now >= dep && now <= arr) {
      const p = (now - dep) / (arr - dep);
      const dist = e.dir === "toNorth" ? p * NORTH_D : NORTH_D * (1 - p);
      (Array.isArray(e.b) ? e.b : [e.b]).forEach(letter => trips.push({ key: `m_${e.dep}_${letter}`, busId: letter, dist, dir: e.dir === "toNorth" ? "north" : "south" }));
    }
  });
  return trips;
}

function schedVehClass(t) {
  return vehClass("sched", { conf: false, stale: false, moving: true, dir: t.dir });
}

// Full info card for a scheduled bus — direction, next stop with a live ETA,
// and how it knows (was a bare one-liner; riders thought the tap was broken).
function schedPopupHtml(t) {
  const dirS = t.dir === "south" ? -1 : 1;
  const stops = routeStops();
  const next = dirS > 0 ? stops.find(s => s.distAlong > t.dist + 30) : [...stops].reverse().find(s => s.distAlong < t.dist - 30);
  let eta = null;
  if (next) { try { eta = etaToStop(t.dist, next.name, dirS); } catch (_) {} }
  const nextTxt = next ? `next stop <b>${next.name}</b>${eta ? ` · <b>${Math.max(1, Math.round(eta / 60))} min</b>` : ""}<br>` : "";
  return `<div style="font-size:13px;line-height:1.5">
    <b>🚌 ${t.busId === "Shuttle" ? "Shuttle bus" : "Bus " + t.busId} — Scheduled</b><br>
    ${dirArrow(t.dir) || "en route"} · ~${IDEAL_KMH} km/h (timetable pace)<br>
    ${nextTxt}<span style="color:#888">position estimated from the timetable — nobody is sharing GPS on this bus yet</span><br>
    <button type="button" class="pov-btn" data-pov="sched:${t.key}">🪟 Ride this bus</button></div>`;
}

// Smoothly glide scheduled markers between their once-per-second target positions.
function animateSched() {
  if (schedAnimRAF) return;
  const DUR = 1000;
  const step = (t) => {
    let active = false;
    [...Object.values(schedMarkers), ...Object.values(pubMarkers)].forEach(m => {
      const k = Math.min(1, (t - m.start) / DUR);
      if (k < 1) active = true;
      const lat = m.from[0] + (m.to[0] - m.from[0]) * k, lng = m.from[1] + (m.to[1] - m.from[1]) * k;
      m.marker.setLngLat([lng, lat]);
      if (m.toBrg != null) {
        m.brg = (lerpAngle(m.fromBrg != null ? m.fromBrg : m.toBrg, m.toBrg, k) + 360) % 360;
        try { m.marker.setRotation(m.brg); } catch (_) {}
        chipRotation(m.el, m.brg);
      }
    });
    schedAnimRAF = active ? requestAnimationFrame(step) : null;
  };
  schedAnimRAF = requestAnimationFrame(step);
}

function renderScheduledBuses() {
  const mlg = MLG();
  if (!mapReady || !mlg) return;
  const trips = computeScheduledTrips(Date.now());
  const liveIds = new Set(Object.keys(busRows).filter(id => busAge(busRows[id]) < 600000));
  const seen = new Set();
  trips.forEach(t => {
    if (liveIds.has(t.busId)) return;       // live bus overrides its scheduled ghost
    seen.add(t.key);
    const [lat, lng] = pointAtDistance(t.dist);
    const brg = routeBearingAt(t.dist, t.dir === "south" ? -1 : 1);
    const cls = schedVehClass(t);
    let m = schedMarkers[t.key];
    if (!m) {
      const el = document.createElement("div");
      el.className = cls; el.style.setProperty("--spin", "0.7s"); el.innerHTML = vehHTML(t.busId);
      const popup = new mlg.Popup({ offset: 26, closeButton: false }).setHTML(schedPopupHtml(t));
      const marker = new mlg.Marker({ element: el, anchor: "center", rotation: brg, rotationAlignment: "map", pitchAlignment: "map" })
        .setLngLat([lng, lat]).setPopup(popup).addTo(busMap);
      schedMarkers[t.key] = { marker, el, busId: t.busId, from: [lat, lng], to: [lat, lng], start: performance.now(), brg, fromBrg: brg, toBrg: brg, dist: t.dist, dir: t.dir };
      chipRotation(el, brg);
      applyDomVehVisibility(el);
    } else {
      m.el.className = cls + " maplibregl-marker maplibregl-marker-anchor-center";
      m.dist = t.dist; m.dir = t.dir;
      const cur = m.marker.getLngLat();
      m.from = [cur.lat, cur.lng]; m.to = [lat, lng];
      m.fromBrg = m.brg != null ? m.brg : brg; m.toBrg = brg;
      m.start = performance.now();
      try { const pp = m.marker.getPopup(); if (pp && pp.isOpen()) pp.setHTML(schedPopupHtml(t)); } catch (_) {}
    }
  });
  Object.keys(schedMarkers).forEach(k => {
    if (!seen.has(k)) { try { schedMarkers[k].marker.remove(); } catch (_) {} delete schedMarkers[k]; }
  });
  renderPublicBuses();
  animateSched();
}

/* ── PUBLIC (HRTC) BUSES ─────────────────────────────────────────────────
   HRTC buses through Kamand (Kullu, Parashar, Batheri, Jawalapur, Kandlu,
   Doohki, Bajoura per the 01.08.2026 schedule) share this road up to the
   diversion just past North campus, then continue onward — outside app
   coverage (we show public buses only on the shared corridor).
   Timetable-only ghosts from bus-data.js HRTC[]; berry livery; no live GPS.
   The corridor always uses the OLD road regardless of the admin's active
   route (public buses don't take the campus shortcut). */
const PUB_CUTOFF_LL = [31.784013051883612, 77.00081448880957];
const PUB_KMH = 24;                       // civil buses run a touch faster than the shuttle
// Main-road bypass of the South-campus loop (~1.1 km OSRM trace along the
// actual road): every HRTC bus stays on the main road. [lat,lng]
const PUB_BYPASS = [[31.77542,76.98198],[31.77558,76.98205],[31.7756,76.98236],[31.77568,76.98281],[31.77584,76.98336],[31.77584,76.98349],[31.77588,76.98367],[31.77593,76.98432],[31.77622,76.98539],[31.77632,76.98619],[31.77652,76.98711],[31.77663,76.98757],[31.77658,76.98821],[31.77661,76.98857],[31.77664,76.98873],[31.77674,76.98882],[31.77689,76.9889],[31.77703,76.9888],[31.77706,76.98854],[31.77712,76.98828],[31.77734,76.98799],[31.77756,76.98763],[31.77766,76.98753],[31.77784,76.9875],[31.77809,76.98726],[31.77823,76.98697],[31.77841,76.98675],[31.77859,76.9867],[31.77882,76.98667],[31.77916,76.98671],[31.77965,76.98689]];
// All HRTC ghosts stay on the main corridor — the old Parashari ("Prasri")
// South-gate service is gone from the 01.08.2026 schedule.
const pubVariant = () => "main";
let PUB = null;                           // { main:{path,cum,total,cutoff,cutoffLL}, south:{...} }
function pubBuild(path) {
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + haversineM(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1]));
  let ci = 0, cd = Infinity;
  path.forEach((p, i) => { const d = haversineM(p[0], p[1], PUB_CUTOFF_LL[0], PUB_CUTOFF_LL[1]); if (d < cd) { cd = d; ci = i; } });
  return { path, cum, total: cum[cum.length - 1], cutoff: cum[ci], cutoffLL: path[ci] };
}
function pubInit() {
  if (PUB) return PUB;
  const prev = activeRouteId();
  try {
    setActiveRoute("old");
    const full = routePath().slice();
    const south = routeStops().find(s => /south/i.test(s.name));
    // splice the campus loop out: replace the stretch within 400 m of the
    // South stop with the main-road bypass
    let first = -1, last = -1;
    if (south) full.forEach((p, i) => { if (haversineM(p[0], p[1], south.lat, south.lng) < 400) { if (first < 0) first = i; last = i; } });
    const mainPath = first > 0
      ? full.slice(0, Math.max(1, first - 2)).concat(PUB_BYPASS, full.slice(Math.min(full.length - 1, last + 3)))
      : full;
    PUB = { south: pubBuild(full), main: pubBuild(mainPath) };
  } catch (_) { PUB = null; } finally { try { setActiveRoute(prev); } catch (_) {} }
  return PUB;
}
function pubPointAt(d, v) {
  const p = pubInit(); if (!p) return [0, 0];
  const c = p[v] || p.main;
  d = Math.max(0, Math.min(c.total, d));
  let lo = 0, hi = c.cum.length - 1;
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (c.cum[mid] <= d) lo = mid; else hi = mid; }
  const seg = c.cum[hi] - c.cum[lo] || 1, t = (d - c.cum[lo]) / seg;
  return [c.path[lo][0] + t * (c.path[hi][0] - c.path[lo][0]), c.path[lo][1] + t * (c.path[hi][1] - c.path[lo][1])];
}
function pubBearingAt(d, dirSign = 1, v) {
  const p = pubInit(); if (!p) return 0;
  const c = p[v] || p.main;
  const eps = 12;
  const a = pubPointAt(Math.max(0, d - eps), v), b = pubPointAt(Math.min(c.total, d + eps), v);
  const mid = (a[0] + b[0]) / 2 * Math.PI / 180;
  const brg = Math.atan2((b[1] - a[1]) * Math.cos(mid), b[0] - a[0]) * 180 / Math.PI;
  return ((dirSign < 0 ? brg + 180 : brg) + 360) % 360;
}
// short type tag for the chip: HRTC stays HRTC, every private operator → PVT
function pubTypeTag(type) { return /hrtc/i.test(type || "") ? "HRTC" : "PVT"; }

function computePublicTrips(now) {
  const p = pubInit(); if (!p) return [];
  const mid = todayMidnightMs(), spd = PUB_KMH / 3.6;
  const trips = [];
  (HRTC || []).forEach((e, i) => {
    const v = pubVariant(e), c = p[v];
    const corridorMs = c.cutoff / spd * 1000;
    const dep = mid + parseTime(e.dep) * 60000;
    if (e.from === "Mandi") {
      // precise: departs Mandi at dep, rides our corridor, exits at the diversion
      if (now >= dep && now <= dep + corridorMs) {
        trips.push({ key: `p${i}_${e.dep}`, dist: (now - dep) / 1000 * spd, dir: "north", e, v, est: false });
      }
    } else {
      // toward Mandi: enters at the diversion toCutoffMin after leaving its
      // origin. Rows without an estimate (Parashar/Batheri/Kandlu/Doohki
      // returns) are not ghosted — approach times unknown.
      if (!e.toCutoffMin) return;
      const enter = dep + e.toCutoffMin * 60000;
      if (now >= enter && now <= enter + corridorMs) {
        trips.push({ key: `p${i}_${e.dep}`, dist: c.cutoff - (now - enter) / 1000 * spd, dir: "south", e, v, est: true });
      }
    }
  });
  return trips;
}

const pubMarkers = {};   // key -> { marker, el, busId, from, to, start, brg, fromBrg, toBrg, trip }
function pubPopupHtml(t) {
  const dest = t.dir === "north" ? `${t.e.to} (via campus road)` : `Mandi (from ${t.e.from})`;
  const estNote = t.est
    ? `<br><span style="color:#f0a030">⏱ position estimated from timetable</span>`
    : `<br><span style="color:#888">departed Mandi ${t.e.dep}</span>`;
  const routeNote = t.v === "south"
    ? `🏫 <b>comes in to South Campus gate</b> (Parashari service)`
    : `🛣️ stays on the main road — <b>does NOT enter South Campus</b>`;
  const c = pubInit()?.[t.v || "main"];
  const rem = c ? (t.dir === "north" ? c.cutoff - t.dist : t.dist) : null;
  const remTxt = rem != null ? `<br>📍 <b>${Math.max(0, rem / 1000).toFixed(1)} km</b> ${t.dir === "north" ? "to the Kullu diversion" : "to Mandi"}` : "";
  return `<div style="font-size:13px;line-height:1.5">
    <b>🚍 ${pubTypeTag(t.e.type)} — ${t.e.type}</b><br>
    <span style="color:#d6336c;font-weight:700">Public bus → ${dest}</span>${estNote}<br>
    ${routeNote}${remTxt}<br>
    <span style="color:#888">timetable only · no live GPS · leaves app coverage at the Kullu diversion</span><br>
    <button type="button" class="pov-btn" data-pov="pub:${t.key}">🪟 Ride this bus</button>
  </div>`;
}
function renderPublicBuses() {
  const mlg = MLG();
  if (!mapReady || !mlg || !pubInit()) return;
  const trips = computePublicTrips(Date.now());
  const seen = new Set();
  trips.forEach(t => {
    seen.add(t.key);
    const [lat, lng] = pubPointAt(t.dist, t.v);
    const brg = pubBearingAt(t.dist, t.dir === "south" ? -1 : 1, t.v);
    let m = pubMarkers[t.key];
    if (!m) {
      const el = document.createElement("div");
      el.className = "bus-veh sched public moving";
      el.style.setProperty("--spin", "0.65s");
      el.innerHTML = vehHTML("P");
      const tag = el.querySelector(".veh-tag");
      if (tag) tag.textContent = pubTypeTag(t.e.type);
      const popup = new mlg.Popup({ offset: 26, closeButton: false }).setHTML(pubPopupHtml(t));
      const marker = new mlg.Marker({ element: el, anchor: "center", rotation: brg, rotationAlignment: "map", pitchAlignment: "map" })
        .setLngLat([lng, lat]).setPopup(popup).addTo(busMap);
      pubMarkers[t.key] = { marker, el, busId: "P", from: [lat, lng], to: [lat, lng], start: performance.now(), brg, fromBrg: brg, toBrg: brg, trip: t };
      chipRotation(el, brg);
      applyDomVehVisibility(el);
    } else {
      m.trip = t;
      const cur = m.marker.getLngLat();
      m.from = [cur.lat, cur.lng]; m.to = [lat, lng];
      m.fromBrg = m.brg != null ? m.brg : brg; m.toBrg = brg;
      m.start = performance.now();
      try { const pp = m.marker.getPopup(); if (pp && pp.isOpen()) pp.setHTML(pubPopupHtml(t)); } catch (_) {}
    }
  });
  Object.keys(pubMarkers).forEach(k => {
    if (!seen.has(k)) { try { pubMarkers[k].marker.remove(); } catch (_) {} delete pubMarkers[k]; }
  });
}
// corridor line (steel-blue dashed, under the orange ribbon) + coverage-end pill
function addPublicOverlays() {
  const pAll = pubInit(); if (!pAll || !busMap) return;
  const p = pAll.main;   // the corridor almost every civil bus takes (South-campus bypass)
  const coords = [];
  for (let i = 0; i < p.path.length && p.cum[i] <= p.cutoff; i++) coords.push([p.path[i][1], p.path[i][0]]);
  coords.push([p.cutoffLL[1], p.cutoffLL[0]]);
  if (!busMap.getSource("pub-route")) busMap.addSource("pub-route", { type: "geojson", data: { type: "Feature", geometry: { type: "LineString", coordinates: coords } } });
  if (!busMap.getLayer("pub-route")) busMap.addLayer({ id: "pub-route", type: "line", source: "pub-route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#74c0fc", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.4, 16, 3.2], "line-opacity": 0.5, "line-dasharray": [2.5, 2.5] } }, "route-casing");
  if (!busMap._pubCutoffMarker) {
    const el = document.createElement("div");
    el.className = "pub-cutoff-pin";
    el.innerHTML = `<span class="pub-cutoff-dot"></span><span class="pub-cutoff-name">↗ Kullu · coverage ends</span>`;
    busMap._pubCutoffMarker = new (MLG().Marker)({ element: el, anchor: "left" }).setLngLat([p.cutoffLL[1], p.cutoffLL[0]]).addTo(busMap);
  }
}

/* ── RIDE MODE — first-person POV from inside the bus ────────────────────
   MapLibre 4.7 has no free camera, so street level is faked: zoom ~17.1,
   pitch ~84, camera centered ~38 m ahead of the bus along the LOOK direction
   (bus heading + head-turn offset). The map is the world outside the glass;
   a panoramic CSS/SVG interior strip (1° = 2vw) slides past as you turn your
   head 360°. Works on live buses, scheduled ghosts, public HRTC buses, and a
   "virtual ride" when nothing is on the road (ghost bus at 00:00–04:00). */
let pov = null;
const POV_RADIO_LINES = [
  "📻 Exodia FM — playing: landslide season lo-fi",
  "📻 next stop: maggi point (unofficial)",
  "📻 traffic update: one cow, unbothered",
  "📻 dedication: to everyone who missed the 8am bus",
  "📻 weather: jacket after sunset, always",
  "📻 request line: play 'kamand valley nights' again",
];
const POV_WILD_SPOTS = [5200, 12800, 18700];   // route metres where wildlife may appear

// Swap the stylized map ribbon for the realistic asphalt while riding.
const POV_HIDE_LAYERS = ["route-glow", "route-core", "route-pulse", "route-chevrons", "route-spark", "route-spark-glow", "pub-route", "labels"];   // labels: floating place names inside a windshield kill the illusion
const POV_ROAD_LAYERS = ["pov-edge", "pov-asphalt", "pov-wear", "pov-lane"];
function setPovLayers(on) {
  if (!busMap) return;
  POV_HIDE_LAYERS.forEach(id => { try { if (busMap.getLayer(id)) busMap.setLayoutProperty(id, "visibility", on ? "none" : "visible"); } catch (_) {} });
  POV_ROAD_LAYERS.forEach(id => { try { if (busMap.getLayer(id)) busMap.setLayoutProperty(id, "visibility", on ? "visible" : "none"); } catch (_) {} });
  // rain: lighter wet asphalt + sheen strip
  const wet = /rain|storm|drizzle|shower/i.test(wxState.kind || "");
  try { if (busMap.getLayer("pov-gloss")) busMap.setLayoutProperty("pov-gloss", "visibility", on && wet ? "visible" : "none"); } catch (_) {}
  try { if (busMap.getLayer("pov-asphalt")) busMap.setPaintProperty("pov-asphalt", "line-color", on && wet ? "#3d4149" : "#33373e"); } catch (_) {}
}

function povOffsetLL(lat, lng, brgDeg, meters) {
  const r = brgDeg * Math.PI / 180;
  return [lat + meters * Math.cos(r) / 111320, lng + meters * Math.sin(r) / (111320 * Math.cos(lat * Math.PI / 180))];
}
function povAngNorm(a) { a = ((a + 180) % 360 + 360) % 360 - 180; return a; }
// bearing (°) from point a to point b, both [lat,lng]
function povBrgBetween(a, b) {
  const mid = (a[0] + b[0]) / 2 * Math.PI / 180;
  return (Math.atan2((b[1] - a[1]) * Math.cos(mid), b[0] - a[0]) * 180 / Math.PI + 360) % 360;
}

/* ── v3 motion physics ────────────────────────────────────────────────────
   A real hill bus brakes INTO hairpins, grinds back up through the gears,
   and pulls over at every stop. Curvature is sampled once per route. */
let povCurve = null, povCurveKey = null;
function povCurveInit() {
  const total = routeTotalLen();
  const key = Math.round(total);
  if (povCurve && povCurveKey === key) return povCurve;
  const STEP = 20, n = Math.max(2, Math.floor(total / STEP) + 1);
  const v = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const d = Math.min(total, i * STEP);
    // bearing delta over a 40 m baseline — long enough to shrug off GPS-path
    // jitter, short enough to catch a hairpin
    const kappa = Math.abs(povAngNorm(
      routeBearingAt(Math.min(total, d + 20), 1) - routeBearingAt(Math.max(0, d - 20), 1))) / 40;
    v[i] = 12 + 30 * Math.exp(-kappa * 2.2);               // straight ≈ 42, hairpin ≈ 12 km/h
  }
  povCurve = { step: STEP, v, total };
  povCurveKey = key;
  return povCurve;
}
// curve speed limit at distance d, with braking-distance look-ahead in travel direction
function povSpeedLimit(d, dirSign) {
  const c = povCurveInit(), i = Math.max(0, Math.min(c.v.length - 1, Math.round(d / c.step)));
  let lim = c.v[i];
  for (let j = 1; j <= 5; j++) {                           // look ~100 m down the road
    const k = i + j * (dirSign >= 0 ? 1 : -1);
    if (k < 0 || k >= c.v.length) break;
    lim = Math.min(lim, c.v[k] + j * c.step * 0.14);       // leave room to brake
  }
  return lim;
}
// deterministic value noise keyed to route distance — same bumps every ride,
// exactly like the real road (regulars learn where they are)
function povNoise(x) { const s = Math.sin(x * 12.9898) * 43758.5453; return s - Math.floor(s); }
function povNoiseSm(x) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return povNoise(i) + (povNoise(i + 1) - povNoise(i)) * u; }
// did the bus cross a pothole between prev and cur? (one every ~900±350 m)
function povPotholeAt(a, b) {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  if (hi - lo > 200) return false;                         // teleport/snap — not a bump
  for (let i = Math.max(1, Math.floor(lo / 900)); i <= Math.floor(hi / 900) + 1; i++) {
    const p = i * 900 + (povNoise(i * 7.13) - 0.5) * 700;
    if (p > lo && p <= hi) return true;
  }
  return false;
}

// Current ride target — position/heading/speed/etc., or null when the trip ended.
function povTarget(dtMs) {
  if (!pov) return null;
  const { type, key } = pov.src;
  if (type === "live") {
    const m = busMarkers[key], row = busRows[key];
    if (!m || !row) return null;
    const ll = m.marker.getLngLat();
    return { lat: ll.lat, lng: ll.lng, brg: m.brg || 0, speed: row.speed || (row.status === "moving" ? IDEAL_KMH : 0), moving: busPhase(row) !== "paused" && row.status !== "idle", dist: displayDist(row), dirSign: busDirSign(row), label: row.direction === "south" ? "MANDI" : "NORTH CAMPUS", kind: "iit" };
  }
  if (type === "sched") {
    const m = schedMarkers[key];
    if (!m) return null;
    const ll = m.marker.getLngLat();
    return { lat: ll.lat, lng: ll.lng, brg: m.brg || 0, speed: IDEAL_KMH, moving: true, dist: m.dist ?? null, dirSign: m.dir === "south" ? -1 : 1, label: "CAMPUS SHUTTLE", kind: "iit" };
  }
  if (type === "pub") {
    const m = pubMarkers[key];
    if (!m) return null;
    const ll = m.marker.getLngLat();
    const t = m.trip;
    const cutoff = t ? (pubInit()?.[t.v || "main"]?.cutoff ?? null) : null;
    return { lat: ll.lat, lng: ll.lng, brg: m.brg || 0, speed: PUB_KMH, moving: true, dist: t ? t.dist : null, dirSign: t && t.dir === "south" ? -1 : 1, label: t && t.dir === "north" ? (t.e.to || "KULLU").toUpperCase() : "MANDI", kind: "pub", cutoff };
  }
  // virtual ride v3 — DRIVES like a real hill bus: brakes into hairpins,
  // pulls over at every stop (door, boarding, conductor bell), bounces at ends
  const total = routeTotalLen(), label = pov.ghost ? "GHOST BUS 👻" : "VIRTUAL RIDE";
  const nowT = performance.now();
  if (pov.dwellUntil) {
    if (nowT < pov.dwellUntil) {
      const [lat0, lng0] = pointAtDistance(pov.virtDist);
      return { lat: lat0, lng: lng0, brg: routeBearingAt(pov.virtDist, pov.virtDir), speed: 0, moving: false, boarding: true, dist: pov.virtDist, dirSign: pov.virtDir, label, kind: "iit" };
    }
    pov.dwellUntil = 0;
    povAudioBell();                                        // conductor: ding-ding, chalo!
  }
  const vNow = pov.vKmh || 0;
  let vT = povSpeedLimit(pov.virtDist, pov.virtDir);
  if (pov.cowUntil && nowT < pov.cowUntil) vT = Math.min(vT, 5);   // gau mata has right of way
  // next stop ahead: real braking curve (v = √(2·a·d)), then dwell ~6 s
  const stops = routeStops();
  const next = pov.virtDir > 0 ? stops.find(s => s.distAlong > pov.virtDist + 2)
                               : [...stops].reverse().find(s => s.distAlong < pov.virtDist - 2);
  if (next) {
    const dStop = Math.abs(next.distAlong - pov.virtDist);
    vT = Math.min(vT, 3.6 * Math.sqrt(2.4 * Math.max(0, dStop - 1.5)));
    if (dStop < 2.5) {
      pov.virtDist = next.distAlong; pov.vKmh = 0;
      pov.dwellUntil = nowT + 5200 + povNoise(next.distAlong) * 2500;
      pov.dwellStop = next.name;
      pov.paxFlip = !pov.paxFlip;                          // someone gets on / off
      povAudioHiss(0.7, 0.16);                             // air brakes + door
      const [lat1, lng1] = pointAtDistance(pov.virtDist);
      return { lat: lat1, lng: lng1, brg: routeBearingAt(pov.virtDist, pov.virtDir), speed: 0, moving: false, boarding: true, dist: pov.virtDist, dirSign: pov.virtDir, label, kind: "iit" };
    }
  }
  // integrate: gentle throttle, firmer brakes (km/h per second)
  const dtS = dtMs / 1000;
  pov.vKmh = vT > vNow ? Math.min(vT, vNow + 3.1 * dtS) : Math.max(vT, vNow - 6.2 * dtS);
  pov.virtDist += pov.virtDir * (pov.vKmh / 3.6) * dtS;
  if (pov.virtDist >= total) { pov.virtDist = total; pov.virtDir = -1; }
  if (pov.virtDist <= 0) { pov.virtDist = 0; pov.virtDir = 1; }
  const [lat, lng] = pointAtDistance(pov.virtDist);
  if (window.__povDbg) window.__povDbg({ vT, v: pov.vKmh, d: pov.virtDist, dStop: next ? Math.abs(next.distAlong - pov.virtDist) : -1, lim: povSpeedLimit(pov.virtDist, pov.virtDir), tfc: pov.tfc ? Math.round(pov.tfc.d) : null });
  return { lat, lng, brg: routeBearingAt(pov.virtDist, pov.virtDir), speed: pov.vKmh, moving: pov.vKmh > 0.5, dist: pov.virtDist, dirSign: pov.virtDir, label, kind: "iit" };
}

function povFrame(t) {
  if (!pov) return;
  const dt = pov.lastT ? Math.min(200, t - pov.lastT) : 16;
  pov.lastT = t;
  const tgt = povTarget(dt);
  if (!tgt) { showToast("🚏 Ride ended — the bus finished its trip"); exitPov(); return; }
  // measured speed from actual movement (live/sched/pub rides can't lie about
  // position, so derive their speed from the smoothly-lerped marker itself) —
  // virtual rides carry true physics speed
  if (pov.src.type !== "virtual") {
    if (pov.mPrevLL && dt > 0) {
      const inst = haversineM(pov.mPrevLL[0], pov.mPrevLL[1], tgt.lat, tgt.lng) / (dt / 1000) * 3.6;
      if (inst < 65) pov.mSpeed = (pov.mSpeed == null ? inst : pov.mSpeed * 0.93 + inst * 0.07);
    }
    pov.mPrevLL = [tgt.lat, tgt.lng];
  }
  const realSpeed = pov.src.type === "virtual" ? tgt.speed : (pov.mSpeed != null ? pov.mSpeed : tgt.speed);
  // weight transfer: braking → nose-dive, throttle → squat (smoothed m/s²)
  const accel = ((realSpeed - (pov.lastSpd == null ? realSpeed : pov.lastSpd)) / 3.6) / Math.max(0.001, dt / 1000);
  pov.lastSpd = realSpeed;
  pov.accSm = (pov.accSm || 0) * 0.9 + accel * 0.1;
  const weight = Math.max(-0.9, Math.min(0.45, pov.accSm * 0.55));
  // air-brake hiss once per braking episode
  if (pov.accSm < -0.9 && !pov.hissDone) { pov.hissDone = true; povAudioHiss(); }
  if (pov.accSm > -0.2) pov.hissDone = false;
  // ── STEADICAM ── raw route bearing is jagged (GPS-path noise) and fed
  // straight to the camera it reads as the world jumping around in turns.
  // Smooth it exponentially (frame-rate independent) and cap the yaw rate
  // like a real vehicle; chase the position with a short lag for the same
  // reason. The cabin still steers off the RAW bearing so it feels alive.
  if (pov.camBrg == null) pov.camBrg = tgt.brg;
  // ── ROAD-LOCKED LOOK-AHEAD ── a driver looks at a point ON THE ROAD ahead,
  // not along the bus's instantaneous heading. Aiming at the tangent made
  // hairpins stare off into the valley while the road bent away; aiming at
  // the road point ~30–90 m ahead keeps the asphalt in the windshield all the
  // way around the curve (racing-game chase target).
  let aimBrg = tgt.brg;
  if (tgt.dist != null) {
    const L = Math.max(30, Math.min(90, 22 + realSpeed * 1.3));
    const dirS = tgt.dirSign || 1;
    let pt = null;
    try {
      if (tgt.kind === "pub") pt = pubPointAt(tgt.dist + dirS * L, pubMarkers[pov.src.key]?.trip?.v);
      else pt = pointAtDistance(Math.max(0, Math.min(routeTotalLen(), tgt.dist + dirS * L)));
    } catch (_) {}
    if (pt && Math.abs(pt[0] - tgt.lat) + Math.abs(pt[1] - tgt.lng) > 1e-7) aimBrg = povBrgBetween([tgt.lat, tgt.lng], pt);
  }
  const kB = 1 - Math.exp(-dt / 340);
  let dB = povAngNorm(aimBrg - pov.camBrg) * kB;
  const maxYaw = 65 * dt / 1000;                     // deg/frame cap (~65°/s)
  dB = Math.max(-maxYaw, Math.min(maxYaw, dB));
  pov.camBrg = (pov.camBrg + dB + 360) % 360;
  if (pov.camLat == null) { pov.camLat = tgt.lat; pov.camLng = tgt.lng; }
  const kP = 1 - Math.exp(-dt / 150);
  pov.camLat += (tgt.lat - pov.camLat) * kP;
  pov.camLng += (tgt.lng - pov.camLng) * kP;
  // smooth the head-turn (frame-rate independent)
  pov.look += povAngNorm(pov.lookGoal - pov.look) * (1 - Math.exp(-dt / 95));
  const lookBrg = (pov.camBrg + pov.look + 360) % 360;
  // MapLibre's camera sits cameraToCenterDistance BEHIND the center; naïvely
  // centering near the bus buries the camera in the valley wall behind it and
  // ML's terrain-collision clamp kills the pitch. Instead push the center
  // ahead by exactly that distance so the CAMERA hovers over the bus itself.
  // ── ALTITUDE LOCK ── with terrain on, ML re-bases the camera height on the
  // ground under the map CENTER — which we place ~1.5 km ahead of the bus, so
  // every ridge/ravine the center crossed pumped the whole view up and down
  // (the single biggest "world is jumping" artifact). Freeze ML's per-frame
  // elevation and drive it with the smoothed ground height under the BUS.
  // NB: queryTerrainElevation is RELATIVE to transform.elevation in ML 4.7
  // (it subtracts it) — feeding it back in here was a feedback loop that sank
  // the camera into the mountain. Use the absolute source ML itself uses.
  try {
    let ge = null;
    if (busMap.terrain) ge = busMap.terrain.getElevationForLngLatZoom(new (MLG().LngLat)(tgt.lng, tgt.lat), busMap.transform.tileZoom);
    if (ge == null || !isFinite(ge) || ge < 10) ge = pov.smElev;   // corridor is 700–1300 m; ~0 = DEM not loaded yet
    if (ge == null) {
      // warm-up: DEM tiles not in yet — let ML manage elevation normally
      // rather than pinning the camera at sea level (underground here)
      busMap._elevationFreeze = false;
    } else {
      busMap._elevationFreeze = true;
      ge = Math.max(0, Math.min(4000, ge));          // sanity clamp
      pov.smElev = pov.smElev == null ? ge : pov.smElev + (ge - pov.smElev) * (1 - Math.exp(-dt / 700));
      busMap.transform.elevation = pov.smElev;
    }
  } catch (_) {}
  // speed-based zoom: the world pulls back a touch as the bus opens up —
  // reads as velocity (games fake FOV widening the same way); smoothed so
  // braking/stopping never steps the world scale.
  // Base 18.3 puts the camera ~60 m over the road (vs ~200 m at 16.7) — the
  // altitude lock makes this safe, and it's what finally reads as SITTING IN
  // the bus: asphalt from ~130 m out, trees at eye-catching size.
  const amp = Math.min(1, realSpeed / 42);
  // portrait phones: higher pitch = LOWER camera + nearer first ground (the
  // narrow vertical-FOV frame needs the road, not more sky), tiny zoom-in
  const cw = busMap.getContainer()?.clientWidth || 0, chh = busMap.getContainer()?.clientHeight || 0;
  const portrait = chh > cw * 1.1;
  const zTarget = 18.3 - amp * 0.3 + (pov.zGov || 0) + (portrait ? 0.15 : 0);   // zGov: altitude governor (climb over pinch points)
  pov.smZoom = pov.smZoom == null ? zTarget : pov.smZoom + (zTarget - pov.smZoom) * (1 - Math.exp(-dt / 650));
  const ZOOM = pov.smZoom;
  const h = (busMap.getContainer()?.clientHeight || 760);
  const mpp = 156543.03392 * Math.cos(pov.camLat * Math.PI / 180) / Math.pow(2, ZOOM);
  const slant = (h / 2) * 3.03 * mpp;                       // fov 36.87° → cot(18.4°) ≈ 3.03
  // gentle suspension bob + speed-scaled road vibration + pothole dip + weight
  // transfer, all folded into the camera (reduced-motion users get a calm ride)
  let bob = 0, shakeP = 0, shakeB = 0;
  if (tgt.moving && !REDUCED_MOTION()) {
    bob = Math.sin(t / 420) * (0.05 + 0.1 * amp);           // bob grows with speed
    const q = tgt.dist != null ? tgt.dist : (pov.odo || 0);
    shakeP = (povNoiseSm(q / 1.7) - 0.5) * 0.11 * amp;
    shakeB = (povNoiseSm(q / 2.3 + 99) - 0.5) * 0.07 * amp;   // world stays steady; the CABIN carries the vibration
  }
  const jolt = (pov.joltUntil && t < pov.joltUntil && !REDUCED_MOTION()) ? -0.45 : 0;
  // glance DOWN when looking out the side windows: at 82° the view is nearly
  // horizontal, so sideways you'd only see far terrain — dipping the pitch
  // brings the road streaming past right below the window (straight ahead and
  // straight back stay at full street-level pitch)
  const sideDip = Math.pow(Math.abs(Math.sin(pov.look * Math.PI / 180)), 1.5) * 13;
  // base pitch (no vibration terms) — the CENTER placement uses this so bob,
  // shake and jolts rotate the view but never slide the world sideways
  let basePitch = Math.min(84.5, pov.pitch + (portrait ? 2 : 0)) - sideDip;
  if (pov.pitchGov != null) basePitch = Math.min(basePitch, pov.pitchGov);
  const pitchReq = basePitch + bob + shakeP + jolt + (REDUCED_MOTION() ? 0 : weight);
  const ahead = Math.sin(basePitch * Math.PI / 180) * slant;
  const [cLat, cLng] = povOffsetLL(pov.camLat, pov.camLng, lookBrg, ahead);
  try { busMap.jumpTo({ center: [cLng, cLat], bearing: lookBrg + shakeB, pitch: pitchReq, zoom: ZOOM }); } catch (_) {}
  // pitch governor with hysteresis: when ML's terrain collision clamps us in
  // a valley pinch, follow it down and stay down until the clamp has stopped
  // biting for ~2 s, then climb back slowly (the old eager recovery bounced
  // off the clamp every frame — a visible sawtooth pump)
  let gotPitch = pitchReq;
  try { gotPitch = busMap.getPitch(); } catch (_) {}
  // side glances get their own pitch dip and collide differently — they must
  // not drag the forward-view governors down with them
  const glancing = Math.abs(povAngNorm(pov.look)) > 25;
  if (!glancing && gotPitch < pitchReq - 3) {
    // ALTITUDE governor first: a game chase-cam CLIMBS over a pinch instead of
    // tilting down to a drone view — back the zoom off until the clamp clears
    pov.zGov = Math.max(-1.7, (pov.zGov || 0) - 1.3 * dt / 1000);
    pov.zHold = t + 2500;
    // pitch cap only as a last resort once zoom relief is exhausted
    if (pov.zGov <= -1.69) { pov.pitchGov = Math.min(pov.pitchGov != null ? pov.pitchGov : 90, gotPitch + 1); pov.govHold = t + 2200; }
  } else if (!glancing) {
    if (!pov.zHold || t > pov.zHold) pov.zGov = Math.min(0, (pov.zGov || 0) + 0.25 * dt / 1000);
    if (!pov.govHold || t > pov.govHold) pov.pitchGov = Math.min(88, (pov.pitchGov != null ? pov.pitchGov : 88) + 6 * dt / 1000);
  }
  pov.smPitch = pov.smPitch == null ? gotPitch : pov.smPitch + (gotPitch - pov.smPitch) * (1 - Math.exp(-dt / 450));
  gotPitch = pov.smPitch;
  // steering = smoothed heading delta; drives the wheel, driver's arm, charm,
  // body roll and the auto turn-indicators
  const steer = povAngNorm(tgt.brg - (pov.lastBrg != null ? pov.lastBrg : tgt.brg));
  pov.lastBrg = tgt.brg;
  pov.steer = pov.steer * 0.9 + steer * 6;
  // cow event overrides displayed speed (uncle braked for the cow)
  const shownSpeed = pov.cowUntil && t < pov.cowUntil ? 5 : realSpeed;
  pov.envD = tgt.dist;                       // roadside-world window anchor
  // ── oncoming 3D traffic ── one vehicle at a time drives the road toward
  // you, keeps to its side (left-hand traffic → passes on your right), and
  // whooshes by ~4 m away. Rendered by syncPovEnv; physics lives here.
  if (tgt.dist != null) {
    const dirS = tgt.dirSign || 1;
    if (!pov.tfc && tgt.moving && (!pov.tfcNext || t > pov.tfcNext)) {
      const spawnD = tgt.dist + dirS * 600;
      const totalT = tgt.kind === "pub" ? (pubInit()?.[pubMarkers[pov.src.key]?.trip?.v || "main"]?.total || 0) : routeTotalLen();
      if (spawnD > 50 && spawnD < totalT - 50) {
        pov.tfc = { d: spawnD, dir: -dirS, offSign: dirS, kind: povNoise(Math.floor(t / 777)) < 0.45 ? "pub" : "iit" };
        pov.tfcFlare = false;
      } else pov.tfcNext = t + 30000;
    }
    if (pov.tfc) {
      pov.tfc.d += pov.tfc.dir * (30 / 3.6) * (dt / 1000);
      const rel = (pov.tfc.d - tgt.dist) * dirS;
      if (rel < -130 || pov.tfc.d <= 0) {
        pov.tfc = null;
        pov.tfcNext = t + 70000 + povNoise(t / 1000) * 80000;
      } else if (rel < 80 && !pov.tfcFlare) {
        pov.tfcFlare = true;
        if (pov.el) { pov.el.classList.remove("pov-traffic-on"); void pov.el.offsetWidth; pov.el.classList.add("pov-traffic-on"); setTimeout(() => pov?.el?.classList.remove("pov-traffic-on"), 2600); }
        povAudioHiss(0.9, 0.1);               // pass-by whoosh
      }
    }
  }
  try { busMap.triggerRepaint(); } catch (_) {}   // keep the 3D world rendering every frame
  const el = pov.el;
  if (el) {
    el.style.setProperty("--look", pov.look.toFixed(2));
    el.style.setProperty("--steer", Math.max(-110, Math.min(110, pov.steer * 14)).toFixed(1) + "deg");
    el.style.setProperty("--roll", Math.max(-2.5, Math.min(2.5, pov.steer * -0.32)).toFixed(2) + "deg");
    el.style.setProperty("--speedang", (-105 + Math.max(0, Math.min(60, shownSpeed)) / 60 * 210).toFixed(1) + "deg");
    el.style.setProperty("--horizon", ((82 - Math.min(82, gotPitch)) * 0.35).toFixed(1) + "vh");
    el.classList.toggle("pov-moving", !!tgt.moving);
    const spd = el.querySelector(".pov-speed-num"); if (spd) spd.textContent = Math.round(shownSpeed);
    const clk = el.querySelector(".pov-clock"); if (clk) { const d = new Date(); clk.textContent = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }
    // odometer + slowly draining fuel (refills every ride, like hope on a Monday)
    pov.odo = (pov.odo || 0) + (tgt.moving ? shownSpeed / 3.6 * dt / 1000 : 0);
    const odo = el.querySelector(".pov-odo"); if (odo) odo.textContent = (pov.odo / 1000).toFixed(1) + " km";
    el.style.setProperty("--fuelang", (-52 + Math.max(0.12, 0.86 - (t - (pov.t0 || (pov.t0 = t))) / 900000) * 104).toFixed(1) + "deg");
    // auto turn indicators from sustained steering
    const sig = pov.steer > 1.6 ? "R" : pov.steer < -1.6 ? "L" : null;
    if (sig) { pov.blink = sig; pov.blinkOff = t + 1600; }
    else if (pov.blink && t > pov.blinkOff) pov.blink = null;
    el.classList.toggle("blink-l", pov.blink === "L");
    el.classList.toggle("blink-r", pov.blink === "R");
    povAudioTick(pov.blink != null);
    // sun physics: flare when looking toward the real sun (east dawn, west dusk)
    const hr = new Date().getHours() + new Date().getMinutes() / 60;
    let flare = 0;
    if (hr >= 5.5 && hr <= 19) {
      const az = 90 + (hr - 6) / 12 * 180;             // 6h→E(90°) … 18h→W(270°)
      const align = Math.cos((lookBrg - az) * Math.PI / 180);
      const lowSun = Math.max(0, 1 - Math.abs(hr - 12) < 4 ? 0.25 : 1);  // strongest at dawn/dusk
      flare = Math.max(0, align) ** 3 * (Math.abs(hr - 12) > 4 ? 1 : 0.3);
    }
    el.style.setProperty("--flare", flare.toFixed(2));
    // ── sky bodies live in the WORLD, not on the glass: turn your head and
    //    the sun/moon/stars slide through the windshield accordingly ──
    let sunX = 999, sunY = 60;
    if (hr >= 5.5 && hr <= 19) {
      const az = 90 + (hr - 6) / 12 * 180;
      sunX = povAngNorm(az - lookBrg);
      sunY = Math.max(9, 46 - Math.max(0, Math.sin((hr - 6) / 12 * Math.PI)) * 34);
    }
    el.style.setProperty("--sunx", sunX.toFixed(1));
    el.style.setProperty("--suny", sunY.toFixed(1) + "vh");
    el.style.setProperty("--moonx", povAngNorm(245 - lookBrg).toFixed(1));
    el.style.setProperty("--wdeg", (-lookBrg).toFixed(1));          // star/cloud parallax
    // side-window pass-by pace (poles/trees zip past faster at speed)
    el.style.setProperty("--passdur", Math.max(0.22, 2.8 - shownSpeed * 0.055).toFixed(2) + "s");
    // peripheral speed streaks fade in past ~20 km/h (racing-game speed cue)
    el.style.setProperty("--speedfx", Math.max(0, Math.min(1, (shownSpeed - 20) / 22)).toFixed(2));
    // boarding at a stop (virtual rides): door open, cabin light, HUD notice
    el.classList.toggle("pov-boarding", !!tgt.boarding);
    el.classList.toggle("pov-pax4", !!pov.paxFlip);
    // ── ride HUD: next stop + ETA + progress ──
    if (tgt.dist != null && tgt.kind !== "pub") {
      const stops = routeStops(), dirS = tgt.dirSign || 1;
      const next = dirS > 0 ? stops.find(s => s.distAlong > tgt.dist + 30) : [...stops].reverse().find(s => s.distAlong < tgt.dist - 30);
      const info = el.querySelector(".pov-nextstop");
      if (info) {
        if (tgt.boarding) {
          info.textContent = "🚏 Boarding — " + (pov.dwellStop || "bus stop");
        } else if (next) {
          const eta = etaToStop(tgt.dist, next.name, dirS);
          info.textContent = `⏭ ${next.name} ${eta ? "· " + Math.max(1, Math.round(eta / 60)) + " min" : ""}`;
          // approach announcement + haptic, once per stop
          const dToStop = Math.abs(next.distAlong - tgt.dist);
          if (dToStop < 350 && pov.announced !== next.name) {
            pov.announced = next.name;
            el.classList.add("pov-approach");
            const dest = el.querySelector(".pov-dest"); if (dest) dest.textContent = "NEXT STOP: " + next.name.toUpperCase();
            try { navigator.vibrate?.(30); } catch (_) {}
            setTimeout(() => { el.classList.remove("pov-approach"); }, 4500);
          }
        } else info.textContent = "⏭ last stop ahead";
      }
      const prog = el.querySelector(".pov-prog i");
      if (prog) prog.style.left = (tgt.dist / (routeTotalLen() || 1) * 100).toFixed(1) + "%";
    } else if (tgt.kind === "pub" && tgt.dist != null) {
      const info = el.querySelector(".pov-nextstop");
      const cut = tgt.cutoff || 1;
      if (info) info.textContent = tgt.dirSign > 0 ? `⏭ Kullu diversion · ${Math.max(0, ((cut - tgt.dist) / 1000)).toFixed(1)} km` : `⏭ Mandi · ${(tgt.dist / 1000).toFixed(1)} km`;
      const prog = el.querySelector(".pov-prog i");
      if (prog) prog.style.left = (tgt.dist / cut * 100).toFixed(1) + "%";
    }
    // ── living road events (need dist) ──
    if (tgt.dist != null) {
      const prev = pov.prevDist != null ? pov.prevDist : tgt.dist;
      const crossed = m => (prev < m && tgt.dist >= m) || (prev > m && tgt.dist <= m);
      // km stones
      const stones = tgt.kind === "pub"
        ? [{ d: 2000, l: "MANDI 2" }, { d: 8000, l: "KAMAND 8" }, { d: 16000, l: "KULLU 54" }, { d: 20500, l: "KULLU 49" }]
        : [{ d: 4000, l: "KAMAND 4" }, { d: 10000, l: "KAMAND 10" }, { d: 14500, l: "IIT SOUTH 2" }, { d: 18800, l: "IIT NORTH 2" }];
      const st = stones.find(s => crossed(s.d));
      if (st) {
        const pill = el.querySelector(".pov-stone");
        if (pill) { pill.textContent = st.l; pill.classList.remove("on"); void pill.offsetWidth; pill.classList.add("on"); }
      }
      // potholes — the jolt, the thud, the swinging charm (same spots every ride)
      if (tgt.moving && !REDUCED_MOTION() && povPotholeAt(prev, tgt.dist)) {
        pov.joltUntil = t + 420;
        el.classList.remove("pov-jolt"); void el.offsetWidth; el.classList.add("pov-jolt");
        setTimeout(() => { el.classList.remove("pov-jolt"); }, 460);
        povAudioThud();
      }
      // dhaba board
      if (crossed(9500)) {
        const dh = el.querySelector(".pov-dhaba");
        if (dh) { dh.classList.remove("on"); void dh.offsetWidth; dh.classList.add("on"); }
      }
      // the cow (once per ride, most Himachal thing possible)
      if (!pov.cowDone && crossed(13800)) {
        pov.cowDone = true; pov.cowUntil = t + 5200;
        el.classList.add("pov-cow-on");
        povAudioHorn();
        const r = document.createElement("span"); r.className = "pov-honk"; r.textContent = "PAAM PAAM";
        el.appendChild(r); setTimeout(() => r.remove(), 900);
        setTimeout(() => el.classList.remove("pov-cow-on"), 5600);
      }
      // monkey troop on the parapet (once per ride; honk and they scamper)
      if (!pov.monkeyDone && crossed(pov.monkeyD || 7300)) {
        pov.monkeyDone = true;
        el.classList.add("pov-monkeys-on");
        setTimeout(() => { el.classList.remove("pov-monkeys-on", "pov-monkeys-run"); }, 7000);
      }
      // wildlife (existing spots)
      if (!pov.wildUntil && POV_WILD_SPOTS.some(s => Math.abs(tgt.dist - s) < 60)) {
        pov.wildUntil = t + 4200; el.classList.add("pov-wild-on");
      }
      if (pov.wildUntil && t > pov.wildUntil) { pov.wildUntil = 0; el.classList.remove("pov-wild-on"); }
      // oncoming traffic ghosts (real buses on the corridor, opposite direction)
      if (!pov.trafficUntil || t > pov.trafficUntil + 15000) {
        const others = [];
        Object.values(busRows).forEach(r => { if (busAge(r) < 600000 && ("live:" + r.bus_id) !== (pov.src.type + ":" + pov.src.key)) others.push({ d: displayDist(r), s: busDirSign(r) }); });
        Object.values(schedMarkers).forEach(m => { if (m.dist != null) others.push({ d: m.dist, s: m.dir === "south" ? -1 : 1 }); });
        const oncoming = others.find(o => o.s === -(tgt.dirSign || 1) && Math.abs(o.d - tgt.dist) < 400);
        if (oncoming) {
          pov.trafficUntil = t;
          el.classList.remove("pov-traffic-on"); void el.offsetWidth; el.classList.add("pov-traffic-on");
          setTimeout(() => el.classList.remove("pov-traffic-on"), 2600);
        }
      }
      pov.prevDist = tgt.dist;
    }
  }
  // soft passenger murmur now and then (only audible when sound is on)
  if (tgt.moving && (!pov.murNext || t > pov.murNext)) {
    pov.murNext = t + 20000 + povNoise(t / 1000 + 5) * 22000;
    povAudioMurmur();
  }
  povAudioSpeed(tgt.moving ? shownSpeed : 0);
  pov.raf = requestAnimationFrame(povFrame);
}

/* ── POV soundscape — synthesized, muted by default, created on user tap ── */
let povAu = null;
function povAudioStart() {
  if (povAu) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const master = ctx.createGain(); master.gain.value = 0.14; master.connect(ctx.destination);
    // engine: two detuned saws through a lowpass
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), eg = ctx.createGain(), lp = ctx.createBiquadFilter();
    o1.type = "sawtooth"; o2.type = "sawtooth"; o1.frequency.value = 52; o2.frequency.value = 55.5;
    lp.type = "lowpass"; lp.frequency.value = 240; eg.gain.value = 0.5;
    o1.connect(lp); o2.connect(lp); lp.connect(eg); eg.connect(master);
    o1.start(); o2.start();
    // wind + road noise bed (gain ∝ speed² — the missing layer under the engine)
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const ch = nb.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource(); noise.buffer = nb; noise.loop = true;
    const nbp = ctx.createBiquadFilter(); nbp.type = "bandpass"; nbp.frequency.value = 460; nbp.Q.value = 0.5;
    const ng = ctx.createGain(); ng.gain.value = 0;
    noise.connect(nbp); nbp.connect(ng); ng.connect(master); noise.start();
    // valley echo bus — horn and conductor bell bounce off the hillsides
    const dly = ctx.createDelay(1); dly.delayTime.value = 0.33;
    const fb = ctx.createGain(); fb.gain.value = 0.24;
    const dg = ctx.createGain(); dg.gain.value = 0.3;
    dly.connect(fb); fb.connect(dly); dly.connect(dg); dg.connect(master);
    povAu = { ctx, master, o1, o2, eg, lp, ng, dly, tickOn: false, tickTimer: null };
    // rain on the roof, if it's raining out there
    if (/rain|storm|drizzle|shower/i.test(wxState.kind || "")) {
      const rsrc = ctx.createBufferSource(); rsrc.buffer = nb; rsrc.loop = true; rsrc.playbackRate.value = 1.7;
      const rbp = ctx.createBiquadFilter(); rbp.type = "bandpass"; rbp.frequency.value = 2900; rbp.Q.value = 0.4;
      const rg = ctx.createGain(); rg.gain.value = 0.055;
      rsrc.connect(rbp); rbp.connect(rg); rg.connect(master); rsrc.start();
    }
  } catch (_) { povAu = null; }
}
function povAudioStop() {
  if (!povAu) return;
  try { clearInterval(povAu.tickTimer); povAu.ctx.close(); } catch (_) {}
  povAu = null;
}
function povAudioSpeed(kmh) {
  if (!povAu) return;
  try {
    const s = Math.max(0, Math.min(60, kmh)), now = povAu.ctx.currentTime;
    // 4-speed box: revs climb within a gear, then DROP on the upshift —
    // the sound that makes acceleration feel real
    const G = [[0, 12], [10, 24], [21, 38], [34, 60]];
    let gi = G.length - 1;
    for (let i = 0; i < G.length; i++) if (s <= G[i][1]) { gi = i; break; }
    const f = Math.max(0, Math.min(1, (s - G[gi][0]) / (G[gi][1] - G[gi][0])));
    const base = 44 + f * 52;
    povAu.o1.frequency.setTargetAtTime(base, now, 0.25);
    povAu.o2.frequency.setTargetAtTime(base * 1.07, now, 0.25);
    povAu.lp.frequency.setTargetAtTime(210 + f * 380 + s * 3, now, 0.3);
    povAu.eg.gain.setTargetAtTime(s > 1 ? 0.48 + f * 0.18 : 0.3, now, 0.5);
    if (povAu.ng) povAu.ng.gain.setTargetAtTime(Math.pow(s / 60, 2) * 0.5, now, 0.4);
  } catch (_) {}
}
// pothole thud: pitch-diving sine knock
function povAudioThud() {
  if (!povAu) return;
  try {
    const c = povAu.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(88, c.currentTime);
    o.frequency.exponentialRampToValueAtTime(34, c.currentTime + 0.16);
    g.gain.setValueAtTime(0.5, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.2);
    o.connect(g); g.connect(povAu.master); o.start(); o.stop(c.currentTime + 0.22);
  } catch (_) {}
}
// air brakes / door: filtered noise burst
function povAudioHiss(dur = 0.45, gain = 0.14) {
  if (!povAu) return;
  try {
    const c = povAu.ctx;
    const nb = c.createBuffer(1, c.sampleRate * dur, c.sampleRate);
    const ch = nb.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = nb;
    const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 1800;
    const g = c.createGain(); g.gain.setValueAtTime(gain, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    src.connect(hp); hp.connect(g); g.connect(povAu.master); src.start();
  } catch (_) {}
}
// soft passenger chatter burst — bandpass noise shaped like distant voices
function povAudioMurmur() {
  if (!povAu) return;
  try {
    const c = povAu.ctx, dur = 1.6;
    const nb = c.createBuffer(1, c.sampleRate * dur, c.sampleRate);
    const ch = nb.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = nb;
    const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 260 + Math.random() * 260; bp.Q.value = 2.4;
    const g = c.createGain();
    g.gain.setValueAtTime(0.001, c.currentTime);
    g.gain.linearRampToValueAtTime(0.045, c.currentTime + 0.4);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    src.connect(bp); bp.connect(g); g.connect(povAu.master); src.start();
  } catch (_) {}
}
// conductor's bell: ding-ding (with valley echo), the universal "chalo"
function povAudioBell() {
  if (!povAu) return;
  try {
    const c = povAu.ctx;
    [0, 0.19].forEach(dt => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = "sine"; o.frequency.value = 1245;
      g.gain.setValueAtTime(0.001, c.currentTime + dt);
      g.gain.linearRampToValueAtTime(0.24, c.currentTime + dt + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dt + 0.5);
      o.connect(g); g.connect(povAu.master); if (povAu.dly) g.connect(povAu.dly);
      o.start(c.currentTime + dt); o.stop(c.currentTime + dt + 0.55);
    });
  } catch (_) {}
}
function povAudioTick(on) {
  if (!povAu || povAu.tickOn === on) return;
  povAu.tickOn = on;
  clearInterval(povAu.tickTimer);
  if (on) povAu.tickTimer = setInterval(() => {
    try {
      const c = povAu.ctx, o = c.createOscillator(), g = c.createGain();
      o.type = "square"; o.frequency.value = 1600; g.gain.value = 0.05;
      o.connect(g); g.connect(povAu.master);
      o.start(); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.05); o.stop(c.currentTime + 0.06);
    } catch (_) {}
  }, 480);
}
function povAudioHorn() {
  if (!povAu) return;
  try {
    const c = povAu.ctx;
    [368, 460, 184].forEach((f, i) => {
      const o = c.createOscillator(), g = c.createGain();
      const vol = i === 2 ? 0.2 : 0.38;                    // third voice = low body of a real air horn
      o.type = i === 2 ? "sawtooth" : "triangle"; o.frequency.value = f; g.gain.value = vol;
      o.connect(g); g.connect(povAu.master); if (povAu.dly) g.connect(povAu.dly);   // valley echo
      o.start(); g.gain.setValueAtTime(vol, c.currentTime + 0.34); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.52); o.stop(c.currentTime + 0.55);
    });
  } catch (_) {}
}

function povInteriorHTML(kind) {
  const seatTone = kind === "pub" ? "pov-hrtc" : "pov-iit";
  const decal = kind === "pub" ? "HRTC · HIMACHAL PRADESH" : "IIT MANDI SHUTTLE";
  return `
  <!-- sky bodies sit in the WORLD (outside the rolling cabin): sun/moon/stars
       track real azimuth vs your look direction -->
  <div class="pov-sky">
    <span class="pov-stars"></span>
    <span class="pov-clouds"></span>
    <span class="pov-haze"></span>
    <span class="pov-sun"></span>
    <span class="pov-moon">🌙</span>
    <span class="pov-birds">︿ ︿ ︿</span>
  </div>
  <div class="pov-grade"></div>
  <div class="pov-roll">
  <div class="pov-strip ${seatTone}">
    <!-- rear cabin (wraps at ±180°) -->
    <div class="pov-piece pov-rear" style="--deg:-180"></div>
    <div class="pov-piece pov-side pov-left" style="--deg:-90"><span class="pov-rail"></span><span class="pov-door"><i></i></span><span class="pov-parapet"></span><span class="pov-roadside"><i></i></span></div>
    <div class="pov-piece pov-front" style="--deg:0">
      <div class="pov-header"><span class="pov-signboard">${decal}</span><span class="pov-dest"></span></div>
      <div class="pov-visor"></div>
      <div class="pov-pillar pl"></div><div class="pov-pillar pr"></div>
      <div class="pov-mirror">
        <span class="pov-pass p1"></span><span class="pov-pass p2 sleepy"></span><span class="pov-pass p3"></span><span class="pov-pass p4"></span>
        <span class="pov-mirror-streak"></span>
        <span class="pov-charm">🕉️</span>
      </div>
      <div class="pov-wipers"><i class="w1"></i><i class="w2"></i></div>
      <div class="pov-glass"></div>
      <div class="pov-reflect"></div>
      <div class="pov-flare"></div>
      <div class="pov-motes"><i></i><i></i><i></i><i></i><i></i><i></i></div>
      <div class="pov-drops"><i></i><i></i><i></i><i></i><i></i></div>
      <div class="pov-headlight-pool"></div>
      <div class="pov-tube"></div>
      <div class="pov-rows">
        <span class="pov-seat s1"><i></i></span>
        <span class="pov-seat s2"><i></i></span>
        <span class="pov-seat s3"><i></i></span>
      </div>
      <div class="pov-nearroad"></div>
      <div class="pov-bonnet"></div>
      <div class="pov-cow">🐄</div>
      <div class="pov-monkeys"><span>🐒</span><span>🐒</span><span>🐒</span></div>
      <div class="pov-traffic"><i></i><i></i></div>
      <div class="pov-driver"><span class="pov-driver-arm"></span></div>
      <div class="pov-dash">
        <div class="pov-cluster">
          <div class="pov-dial small fuel" title="fuel"><i class="pov-needle f"></i><small>FUEL</small></div>
          <div class="pov-dial"><i class="pov-needle"></i><b class="pov-speed-num">0</b><small>km/h</small></div>
          <div class="pov-mini">
            <span class="pov-blinker bl">◀</span>
            <span class="pov-clock">--:--</span>
            <span class="pov-blinker br">▶</span>
            <span class="pov-odo">0.0 km</span>
          </div>
        </div>
        <div class="pov-wheel"><button type="button" class="pov-horn" title="horn">📯</button></div>
        <button type="button" class="pov-radio" title="Exodia FM">📻</button>
        <button type="button" class="pov-chai" title="chai">☕</button>
      </div>
    </div>
    <div class="pov-piece pov-side pov-right" style="--deg:90"><span class="pov-rail"></span><span class="pov-parapet"></span><span class="pov-roadside"><i></i></span></div>
    <div class="pov-piece pov-rear" style="--deg:180"></div>
  </div>
  </div>
  <div class="pov-grain"></div>
  <div class="pov-vignette"></div>
  <div class="pov-speedlines"></div>
  <div class="pov-wild">🐐</div>
  <div class="pov-stone"></div>
  <div class="pov-dhaba">🫖 CHAI · MAGGI — 500m</div>
  <div class="pov-radio-ticker"></div>
  <div class="pov-infobar"><span class="pov-nextstop">⏭ …</span><span class="pov-prog"><i></i></span></div>
  <div class="pov-quicklook">
    <button type="button" data-look="-90" title="Look left">⬅</button>
    <button type="button" data-look="0" class="ql-on" title="Look ahead">⬆</button>
    <button type="button" data-look="90" title="Look right">➡</button>
    <button type="button" data-look="180" title="Look back">⟲</button>
  </div>
  <div class="pov-hud">
    <button type="button" class="pov-exit" title="Exit ride">✕</button>
    <button type="button" class="pov-lean" title="Lean out — clean outside view">🤳</button>
    <button type="button" class="pov-gyro" title="Gyro look — move your phone">🧭</button>
    <button type="button" class="pov-sound" title="Engine sound">🔇</button>
    <span class="pov-hint">drag or use arrows to look around 360°</span>
  </div>
  <div class="pov-bars b-top"></div><div class="pov-bars b-bot"></div>`;
}

// Street-level sky: bright horizon band, minimal fog so the valley stays visible
// even at extreme pitch. Night keeps a deep-blue (not black) hour.
function applyPovSky() {
  const tod = todBucket();
  let sky, horizon, fog;
  if (tod === "night")      { sky = "#101a30"; horizon = "#2a3a5c"; fog = "#26344e"; }
  else if (tod === "dusk")  { sky = "#5a6b9e"; horizon = "#ffb27a"; fog = "#e8c8a8"; }
  else if (tod === "dawn")  { sky = "#a8bde0"; horizon = "#ffd9a0"; fog = "#f2e2cc"; }
  else                      { sky = "#9fcaf5"; horizon = "#e8f2ff"; fog = "#f4f8ff"; }
  try { busMap.setSky({ "sky-color": sky, "horizon-color": horizon, "fog-color": fog, "sky-horizon-blend": 0.82, "horizon-fog-blend": 0.24 }); } catch (_) {}
}

function enterPov(type, key) {
  if (pov) exitPov();
  const host = document.getElementById("liveMap");
  if (!host || !busMap) return;
  // first ride = promo fulfilled: kill the nudge card + the pulsing 🪟
  try { localStorage.setItem("bus_pov_promo_seen", "1"); } catch (_) {}
  document.getElementById("povPromo")?.remove();
  document.querySelectorAll(".ride-new").forEach(b => b.classList.remove("ride-new"));
  // remember exactly where the user was
  const c = busMap.getCenter();
  pov = {
    src: { type, key }, look: 0, lookGoal: 0, pitch: 82, steer: 0, lastBrg: null, lastT: 0,
    prevCam: { center: [c.lng, c.lat], zoom: busMap.getZoom(), bearing: busMap.getBearing(), pitch: busMap.getPitch() },
    prevIs3D: is3D, virtDist: 0, virtDir: 1, chaiTaps: 0, honks: [], radioI: -1, wildUntil: 0,
    vKmh: 0, dwellUntil: 0, dwellStop: null, paxFlip: false, mSpeed: null, mPrevD: null, lastSpd: null, accSm: 0,
    ghost: type === "virtual" && (new Date().getHours() < 4),
    meshKey: type === "live" ? "L" + key : type === "sched" ? "S" + key : type === "pub" ? "P" + key : null,
  };
  if (!is3D) { is3D = true; applyViewMode(false); }
  // phones: cap the render pixel ratio while riding — z18 + terrain + three.js
  // at 3× DPR melts mid-range GPUs; 1.8× is visually near-identical
  if (window.innerWidth < 700 && typeof busMap.setPixelRatio === "function") {
    pov.prevDpr = window.devicePixelRatio || 1;
    try { busMap.setPixelRatio(Math.min(pov.prevDpr, 1.8)); } catch (_) { pov.prevDpr = null; }
  }
  // softer relief while riding: exaggerated terrain triggers ML's camera clamp
  try { busMap.setTerrain({ source: "dem", exaggeration: 0.8 }); } catch (_) {}
  setPovLayers(true);                        // stylized ribbon → realistic asphalt
  // hide the ridden bus's own marker (you're inside it)
  const src = type === "live" ? busMarkers[key] : type === "sched" ? schedMarkers[key] : type === "pub" ? pubMarkers[key] : null;
  if (src) { pov.hiddenEl = src.el; src.el.style.visibility = "hidden"; }
  if (type === "virtual") pov.virtDist = window.__povVirtStart != null ? window.__povVirtStart : 6000;   // start mid-valley, scenic S-curves (test hook overridable)
  const tgt = povTarget(16);
  const overlay = document.createElement("div");
  overlay.id = "busPov";
  overlay.className = "pov pov-tod-" + todBucket() + " " + (pov.ghost ? "pov-ghost " : "") + (wxState.kind ? "pov-wx-" + wxState.kind : "");
  overlay.innerHTML = povInteriorHTML(tgt?.kind || "iit");
  host.appendChild(overlay);
  pov.el = overlay;
  const destEl = overlay.querySelector(".pov-dest"); if (destEl && tgt) destEl.textContent = "→ " + tgt.label;
  host.classList.add("pov-mode");
  try { busMap.resize(); } catch (_) {}
  applyPovSky();
  wirePovInput(overlay);
  // one monkey troop per ride, somewhere new every day
  pov.monkeyD = 2500 + povNoise(Math.floor(Date.now() / 86400000)) * 14000;
  showToast(pov.ghost ? "👻 midnight ghost ride… look around" : "🪟 You're on the bus — drag to look around");
  // one-time phone tip: gyro look is the magic most people miss
  try {
    if (window.innerWidth < 700 && localStorage.getItem("bus_pov_gyro_tip") !== "1") {
      localStorage.setItem("bus_pov_gyro_tip", "1");
      setTimeout(() => { if (pov) showToast("🧭 tip: tap 🧭 then move your phone to look around"); }, 5000);
    }
  } catch (_) {}
  pov.raf = requestAnimationFrame(povFrame);
}

function exitPov() {
  if (!pov) return;
  const p = pov; pov = null;
  if (p.raf) cancelAnimationFrame(p.raf);
  // hand elevation control back to MapLibre (was frozen for the altitude lock)
  try { busMap._elevationFreeze = false; busMap.transform.recalculateZoom(busMap.terrain); } catch (_) {}
  if (p.prevDpr) { try { busMap.setPixelRatio(p.prevDpr); } catch (_) {} }
  setPovLayers(false);                       // asphalt → stylized ribbon
  povAudioStop();
  if (p.gyroHandler) window.removeEventListener("deviceorientation", p.gyroHandler);
  if (p.hiddenEl) p.hiddenEl.style.visibility = "";
  try { p.el?.remove(); } catch (_) {}
  const host = document.getElementById("liveMap");
  host?.classList.remove("pov-mode");
  if (!p.prevIs3D) { is3D = false; }
  applyViewMode(false);                                    // restores terrain exaggeration 1.35 (or off in 2D)
  try { busMap.resize(); busMap.jumpTo(p.prevCam); } catch (_) {}
  try { applyTimeOfDaySky(busMap._dark); } catch (_) {}   // restore the normal sky
  document.removeEventListener("keydown", povKeyHandler);
}
function povKeyHandler(e) { if (e.key === "Escape") exitPov(); }

function syncQuickLook(overlay) {
  const g = pov ? pov.lookGoal : 0;
  overlay.querySelectorAll(".pov-quicklook button").forEach(b => {
    b.classList.toggle("ql-on", Math.abs(povAngNorm(g - parseFloat(b.dataset.look))) < 45);
  });
}

function wirePovInput(overlay) {
  let dragging = false, lx = 0, ly = 0, startY = 0, startT = 0, moved = 0;
  const SENS = window.innerWidth < 640 ? -0.5 : -0.35;   // thumb-swipe sweeps naturally on phones
  overlay.addEventListener("pointerdown", e => { dragging = true; lx = e.clientX; ly = e.clientY; startY = e.clientY; startT = performance.now(); moved = 0; overlay.setPointerCapture?.(e.pointerId); });
  overlay.addEventListener("pointermove", e => {
    if (!dragging || !pov) return;
    moved += Math.abs(e.clientX - lx) + Math.abs(e.clientY - ly);
    pov.lookGoal = povAngNorm(pov.lookGoal + (e.clientX - lx) * SENS);
    pov.pitch = Math.max(77, Math.min(84, pov.pitch + (e.clientY - ly) * 0.04));
    lx = e.clientX; ly = e.clientY;
    syncQuickLook(overlay);
  });
  overlay.addEventListener("pointerup", e => {
    dragging = false;
    // fast swipe-down = dismiss (familiar sheet gesture)
    if (e.clientY - startY > 130 && performance.now() - startT < 450) exitPov();
  });
  overlay.addEventListener("pointercancel", () => { dragging = false; });
  overlay.querySelector(".pov-exit")?.addEventListener("click", exitPov);
  overlay.querySelector(".pov-lean")?.addEventListener("click", () => overlay.classList.toggle("pov-leanout"));
  // quick-look snaps (one-thumb friendly)
  overlay.querySelectorAll(".pov-quicklook button").forEach(b => b.addEventListener("click", e => {
    e.stopPropagation();
    if (!pov) return;
    pov.lookGoal = parseFloat(b.dataset.look);
    syncQuickLook(overlay);
  }));
  // gyro look — move the phone to look around (iOS needs a user-gesture permission)
  overlay.querySelector(".pov-gyro")?.addEventListener("click", async e => {
    e.stopPropagation();
    if (!pov) return;
    const btn = e.target;
    if (pov.gyroHandler) {
      window.removeEventListener("deviceorientation", pov.gyroHandler);
      pov.gyroHandler = null; btn.classList.remove("on");
      showToast("🧭 gyro look off");
      return;
    }
    try {
      if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
        const p = await DeviceOrientationEvent.requestPermission();
        if (p !== "granted") { showToast("gyro permission denied"); return; }
      }
      let base = null;
      pov.gyroHandler = ev => {
        if (ev.alpha == null || !pov) return;
        if (base == null) base = ev.alpha;
        pov.lookGoal = povAngNorm(base - ev.alpha);
      };
      window.addEventListener("deviceorientation", pov.gyroHandler);
      btn.classList.add("on");
      showToast("🧭 move your phone to look around");
    } catch (_) { showToast("gyro not available here"); }
  });
  // synthesized soundscape, muted by default, remembered
  const soundBtn = overlay.querySelector(".pov-sound");
  const setSound = on => {
    if (on) { povAudioStart(); soundBtn.textContent = "🔊"; soundBtn.classList.add("on"); }
    else { povAudioStop(); soundBtn.textContent = "🔇"; soundBtn.classList.remove("on"); }
    try { localStorage.setItem("bus_pov_sound", on ? "1" : "0"); } catch (_) {}
  };
  soundBtn?.addEventListener("click", e => { e.stopPropagation(); setSound(!povAu); });
  try { if (localStorage.getItem("bus_pov_sound") === "1") setSound(true); } catch (_) {}
  document.addEventListener("keydown", povKeyHandler);
  // ── easter eggs ──
  overlay.querySelector(".pov-chai")?.addEventListener("click", e => {
    e.stopPropagation();
    if (!pov) return;
    pov.chaiTaps++;
    e.target.classList.remove("jolt"); void e.target.offsetWidth; e.target.classList.add("jolt");
    if (pov.chaiTaps === 5) { pov.chaiTaps = 0; povConfetti(); showToast("chai spilled ☕ driver uncle is not amused"); }
  });
  overlay.querySelector(".pov-horn")?.addEventListener("click", e => {
    e.stopPropagation();
    if (!pov) return;
    povAudioHorn();
    try { navigator.vibrate?.(60); } catch (_) {}
    const r = document.createElement("span"); r.className = "pov-honk"; r.textContent = "PAAM PAAM";
    overlay.appendChild(r); setTimeout(() => r.remove(), 900);
    // honking scatters whoever's around
    if (overlay.classList.contains("pov-monkeys-on")) overlay.classList.add("pov-monkeys-run");
    overlay.classList.add("pov-birds-run"); setTimeout(() => overlay.classList.remove("pov-birds-run"), 2600);
    const now = Date.now();
    pov.honks = pov.honks.filter(h => now - h < 2000); pov.honks.push(now);
    if (pov.honks.length >= 3) { pov.honks = []; busMap?._stopMarkers?.forEach(s => { s.el.classList.remove("hop"); void s.el.offsetWidth; s.el.classList.add("hop"); }); }
  });
  overlay.querySelector(".pov-radio")?.addEventListener("click", e => {
    e.stopPropagation();
    if (!pov) return;
    pov.radioI = (pov.radioI + 1) % POV_RADIO_LINES.length;
    const tk = overlay.querySelector(".pov-radio-ticker");
    if (tk) { tk.textContent = POV_RADIO_LINES[pov.radioI]; tk.classList.remove("on"); void tk.offsetWidth; tk.classList.add("on"); }
  });
}
function povConfetti() {
  const colors = ["#ff922b", "#ffd43b", "#d6336c", "#74c0fc", "#69db7c"];
  for (let i = 0; i < 26; i++) {
    const p = document.createElement("div");
    p.className = "confetti-piece";
    p.style.left = 20 + Math.random() * 60 + "vw";
    p.style.background = colors[i % colors.length];
    p.style.transform = `rotate(${Math.random() * 360}deg)`;
    p.style.transition = `transform ${1 + Math.random()}s ease-in, top ${1 + Math.random()}s ease-in, opacity 1.2s`;
    document.body.appendChild(p);
    requestAnimationFrame(() => { p.style.top = 60 + Math.random() * 35 + "vh"; p.style.opacity = "0"; p.style.transform = `rotate(${360 + Math.random() * 720}deg)`; });
    setTimeout(() => p.remove(), 2400);
  }
}
// Ride the best available bus: followed live → any live → sched → public → virtual.
function povRideBest() {
  if (followId && busMarkers[followId]) return enterPov("live", followId);
  const liveId = Object.keys(busMarkers)[0];
  if (liveId) return enterPov("live", liveId);
  const sk = Object.keys(schedMarkers)[0];
  if (sk) return enterPov("sched", sk);
  const pk = Object.keys(pubMarkers)[0];
  if (pk) return enterPov("pub", pk);
  enterPov("virtual");
}

window.selectLiveBus = function(busId, card) {
  selectedBus = busId;
  document.querySelectorAll(".bus-select-card").forEach(c => c.classList.remove("active"));
  card?.classList.add("active");
  const m = busMarkers[busId];
  if (m && mapReady) {
    const ll = m.marker.getLngLat();
    busMap.flyTo({ center: [ll.lng, ll.lat], zoom: Math.max(busMap.getZoom(), 14.5), pitch: 60, duration: 900 });
    m.marker.togglePopup();
  } else {
    showToast(`No live data for Bus ${busId} yet — be the first to share! 🙏`);
  }
};

/* ── VIEWER: show my location + distance/ETA to nearest bus ────────────── */
let myLoc = null, youMarker = null;
window.toggleMyLocation = function() {
  if (youMarker) { try { youMarker.remove(); } catch (_) {} youMarker = null; myLoc = null; showToast("Hidden your location."); return; }
  if (!navigator.geolocation) { showToast("Geolocation not supported", "error"); return; }
  showToast("Locating you…");
  navigator.geolocation.getCurrentPosition(pos => {
    myLoc = [pos.coords.latitude, pos.coords.longitude];
    const mlg = MLG();
    if (!mlg || !busMap) return;
    const el = document.createElement("div"); el.className = "you-marker";
    el.innerHTML = `<span class="you-ring"></span><span class="you-dot"></span>`;
    youMarker = new mlg.Marker({ element: el, anchor: "center" }).setLngLat([myLoc[1], myLoc[0]]).addTo(busMap);
    busMap.easeTo({ center: [myLoc[1], myLoc[0]], zoom: Math.max(busMap.getZoom(), 13.5), duration: 700 });
    // refresh open popups so "from you" shows
    Object.values(busMarkers).forEach(m => { const p = m.marker.getPopup(); if (p && busRows[m.id]) p.setHTML(busPopupHtml(busRows[m.id])); });
    const n = nearestBusInfo();
    showToast(n ? `Nearest: Bus ${n.id} · ${n.txt} away` : "Your location is set. No live buses right now.");
  }, () => showToast("Couldn't get your location. Check permissions.", "error"), { enableHighAccuracy: true, timeout: 10000 });
};
function nearestBusInfo() {
  if (!myLoc) return null;
  let best = null;
  Object.values(busRows).forEach(r => {
    if (busAge(r) > 600000) return;
    const [lat, lng] = pointAtDistance(r.dist_along);
    const d = haversineM(myLoc[0], myLoc[1], lat, lng);
    if (!best || d < best.d) best = { id: r.bus_id, d };
  });
  if (!best) return null;
  best.txt = best.d < 1000 ? Math.round(best.d) + " m" : (best.d / 1000).toFixed(1) + " km";
  return best;
}

/* ── Share the live feature ── referral share sheet (WhatsApp-first) ──── */
window.shareLive = function() {
  import("./share.js")
    .then(m => m.openShareSheet({ context: "bus", path: "/bus.html?tab=live", title: "Share the live bus map" }))
    .catch(() => {
      const url = `${location.origin}/bus.html?tab=live`;
      if (navigator.share) navigator.share({ title: "IIT Mandi — Live Bus Tracking", url }).catch(() => {});
      else if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(() => showToast("📋 Link copied — share it with friends!"));
    });
};

/* ── Share today's timings as a forwardable image card ─────────────────── */
window.shareBusTimingsCard = function() {
  import("./share-cards.js").then(m => m.shareBusCard()).catch(() => showToast("Couldn't load card renderer", "error"));
};

/* ── small confetti burst (no library) ────────────────────────────────── */
function confettiBurst() {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const colors = ["#46d160", "#ff7a45", "#2f7fe0", "#ffd93b", "#ff5d8f"];
  for (let i = 0; i < 28; i++) {
    const p = document.createElement("div");
    p.className = "confetti-piece";
    p.style.left = (40 + Math.random() * 20) + "vw";
    p.style.background = colors[i % colors.length];
    p.style.transform = `rotate(${Math.random() * 360}deg)`;
    document.body.appendChild(p);
    const dx = (Math.random() - 0.5) * 60, dy = 60 + Math.random() * 30, rot = Math.random() * 720;
    p.animate([
      { transform: `translate(0,0) rotate(0deg)`, opacity: 1 },
      { transform: `translate(${dx}vw, ${dy}vh) rotate(${rot}deg)`, opacity: 0 }
    ], { duration: 1600 + Math.random() * 800, easing: "cubic-bezier(.2,.6,.4,1)" }).onfinish = () => p.remove();
  }
}

/* ── GPS SHARING (server-validated pings; client only sends raw position) ── */
let gpsPanelOpen = false;
let gpsWatch = null, gpsHardStop = null, gpsBackgroundTimer = null, wakeLock = null;

// Keep the screen awake while sharing so the phone doesn't auto-lock and suspend GPS. (Browsers
// can't read location once the tab is hidden / phone is locked — this is the best the web allows;
// the dead-reckoning above bridges any gaps that still happen.)
async function requestWakeLock() {
  try {
    if ("wakeLock" in navigator && document.visibilityState === "visible") {
      wakeLock = await navigator.wakeLock.request("screen");
    }
  } catch (_) { /* not supported / denied — fine, dead-reckoning covers gaps */ }
}
function releaseWakeLock() { try { wakeLock?.release(); } catch (_) {} wakeLock = null; }
let lastSubmitAt = 0, offRouteStreak = 0, stationarySince = 0;
let lastFixLat = null, lastFixLng = null, acceptedPings = 0;
const SUBMIT_INTERVAL = 10000;        // min ms between server submits (server caps 6/60s)
const HARD_CAP_MS = 90 * 60 * 1000;   // covers the ~60-min Mandi→North ride
const OFF_ROUTE_M = 150;
let selfPrevDist = null;              // for deriving the sharer's own direction
let gpsCrowd = "seats";               // how-full selection while sharing
window.setGpsCrowd = function(c, btn) {
  gpsCrowd = c;
  document.querySelectorAll("#gpsCrowdSelect .crowd-btn").forEach(b => b.classList.remove("active"));
  btn?.classList.add("active");
};

// Render the sharer's OWN bus instantly from each raw GPS fix (no server round-trip),
// snapped to the road. Routes through applyBusRow so it shares one marker with — and is
// superseded by — the server-consensus row when that arrives.
function renderSelfBus(lat, lng, speedKmh) {
  if (!mapReady || !gpsSelectedBus) return;
  const snap = snapToRoute(lat, lng);
  if (snap.offRouteM > OFF_ROUTE_M) return;
  let dir = "idle";
  if (selfPrevDist != null) dir = snap.distAlong > selfPrevDist + 5 ? "north" : snap.distAlong < selfPrevDist - 5 ? "south" : "idle";
  selfPrevDist = snap.distAlong;
  applyBusRow({
    bus_id: gpsSelectedBus, dist_along: snap.distAlong,
    lat: snap.snapped[0], lng: snap.snapped[1], speed: speedKmh,
    direction: dir, status: dir === "idle" ? "stopped" : "moving",
    contributor_count: 1, confidence: "approximate", crowd: gpsCrowd,
    updated_at: new Date().toISOString(), _self: true
  });
}

function haversineM(aLat, aLng, bLat, bLng) {
  const R = 6371000, toR = d => d * Math.PI / 180;
  const dLat = toR(bLat - aLat), dLng = toR(bLng - aLng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toR(aLat)) * Math.cos(toR(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function pingerId() {
  let id = localStorage.getItem("bus_pinger_id");
  if (!id) {
    id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2));
    localStorage.setItem("bus_pinger_id", id);
  }
  return id;
}

window.toggleGpsSharing = function() {
  if (gpsSharingActive) { stopGpsSharing("You stopped sharing. Thanks! 🙏"); return; }
  const panel = document.getElementById("gpsSharingPanel");
  const btn = document.getElementById("gpsShareBtn");
  if (gpsPanelOpen) {
    panel.style.display = "none";
    btn.innerHTML = "📍 I'm on a bus — Share my GPS";
    gpsPanelOpen = false;
    return;
  }
  gpsPanelOpen = true;
  panel.style.display = "";
  document.getElementById("gpsBusSelect").innerHTML = ALL_BUSES.map(b =>
    `<button class="loc-btn" onclick="startGpsSharing('${b}', this)">${b}</button>`).join("");
  btn.textContent = "Cancel";
};

function armHardCap() {
  gpsHardStop = setTimeout(() => {
    if (confirm("You've been sharing for 90 minutes. Still on the bus? OK = keep sharing.")) armHardCap();
    else stopGpsSharing("Sharing stopped after 90 minutes.");
  }, HARD_CAP_MS);
}

window.startGpsSharing = function(busId, btn) {
  if (!navigator.geolocation) { showToast("Geolocation not supported on this device", "error"); return; }
  gpsSelectedBus = busId; gpsSharingActive = true; gpsPanelOpen = false;
  offRouteStreak = 0; stationarySince = 0; lastFixLat = null; lastFixLng = null;
  acceptedPings = 0; lastSubmitAt = 0; selfPrevDist = null;

  const shareBtn = document.getElementById("gpsShareBtn");
  shareBtn.classList.add("sharing");
  shareBtn.innerHTML = `📍 Sharing Bus ${busId} — others see you live <span style="font-weight:400">(tap to stop)</span>`;
  document.getElementById("gpsSharingPanel").style.display = "none";
  document.querySelectorAll("#gpsBusSelect .loc-btn").forEach(b => b.classList.remove("active"));
  btn?.classList.add("active");

  gpsWatch = navigator.geolocation.watchPosition(onFix, onGeoErr, { enableHighAccuracy: true, maximumAge: 8000, timeout: 20000 });
  armHardCap();
  requestWakeLock();
  confettiBurst();
  showToast(`📍 Sharing Bus ${busId} — you're now live on the map! 🙏`);
};

function onGeoErr(err) {
  if (err.code === 1) { showToast("Location permission denied. Enable it in browser settings.", "error"); stopGpsSharing(); }
}

async function onFix(pos) {
  if (!gpsSharingActive || !gpsSelectedBus) return;
  const { latitude: lat, longitude: lng, heading, speed } = pos.coords;
  const speedKmh = (speed != null && !isNaN(speed)) ? speed * 3.6 : null;

  // local snap for off-route detection + responsive auto-stop
  const snap = snapToRoute(lat, lng);
  if (snap.offRouteM > OFF_ROUTE_M) {
    offRouteStreak++;
    if (offRouteStreak >= 2) { stopGpsSharing("Looks like you left the bus route — sharing stopped."); return; }
  } else offRouteStreak = 0;

  // stationary auto-stop (moved <40 m), unless near a stop (legit dwell)
  if (lastFixLat != null) {
    const moved = haversineM(lastFixLat, lastFixLng, lat, lng);
    const nearStop = routeStops().some(s => haversineM(s.lat, s.lng, lat, lng) < 120);
    if (moved < 40 && !nearStop) {
      if (!stationarySince) stationarySince = Date.now();
      else if (Date.now() - stationarySince > 8 * 60 * 1000) { stopGpsSharing("You've been stationary off-route — sharing stopped."); return; }
    } else stationarySince = 0;
  }
  lastFixLat = lat; lastFixLng = lng;

  renderSelfBus(lat, lng, speedKmh);   // instant self-view every fix (real-time)

  if (Date.now() - lastSubmitAt < SUBMIT_INTERVAL) return;   // throttle submits
  lastSubmitAt = Date.now();

  try {
    const supabase = getSupabase();
    const { data } = await supabase.rpc("submit_bus_ping", {
      p_bus_id: gpsSelectedBus, p_lat: lat, p_lng: lng, p_pinger_id: pingerId(),
      p_speed: speedKmh, p_heading: (heading != null && !isNaN(heading)) ? heading : null,
      p_crowd: gpsCrowd
    });
    if (data && data.ok) { acceptedPings++; bumpContribPing(); }
    else if (data && data.reason === "off_route") {
      offRouteStreak++;
      if (offRouteStreak >= 2) stopGpsSharing("Off route — sharing stopped.");
    }
  } catch (_) { /* network blip — keep watching, retry next fix */ }
}

function stopGpsSharing(msg) {
  // drop a self-only bus so it doesn't linger with no server backing
  const sid = gpsSelectedBus;
  if (sid && busRows[sid]?._self) removeBusRow(sid);
  selfPrevDist = null;
  gpsSharingActive = false; gpsSelectedBus = null;
  if (gpsWatch != null) { navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; }
  releaseWakeLock();
  if (gpsHardStop) { clearTimeout(gpsHardStop); gpsHardStop = null; }
  if (gpsBackgroundTimer) { clearTimeout(gpsBackgroundTimer); gpsBackgroundTimer = null; }
  const btn = document.getElementById("gpsShareBtn");
  if (btn) { btn.classList.remove("sharing"); btn.innerHTML = "📍 I'm on a bus — Share my GPS"; }
  const panel = document.getElementById("gpsSharingPanel"); if (panel) panel.style.display = "none";
  if (acceptedPings >= 3) {
    finishContribSession();
    // They just helped the whole campus — perfect moment to suggest spreading it.
    setTimeout(() => {
      import("./share.js").then(m => m.maybeNudge("bus")).catch(() => {});
    }, 3000);
  }
  renderContribCard();
  if (msg) showToast(msg);
}

// Battery: pause sharing after 3 min in the background, resume on return.
document.addEventListener("visibilitychange", () => {
  if (!gpsSharingActive) return;
  if (document.hidden) {
    gpsBackgroundTimer = setTimeout(() => {
      if (document.hidden && gpsWatch != null) { navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; }
    }, 3 * 60 * 1000);
  } else {
    if (gpsBackgroundTimer) { clearTimeout(gpsBackgroundTimer); gpsBackgroundTimer = null; }
    if (gpsSharingActive && gpsWatch == null) {
      gpsWatch = navigator.geolocation.watchPosition(onFix, onGeoErr, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
    }
    if (gpsSharingActive) requestWakeLock();   // wake lock auto-releases when hidden — re-acquire
  }
});

/* ── GAMIFICATION (self-contained; localStorage only) ──────────────────── */
function loadContrib() { try { return JSON.parse(localStorage.getItem("bus_contrib") || "{}"); } catch { return {}; } }
function saveContrib(c) { try { localStorage.setItem("bus_contrib", JSON.stringify(c)); } catch (_) {} }
function tierName(r) { return r >= 20 ? "🏆 Route Legend" : r >= 5 ? "🚍 Route Hero" : "🏅 Route Helper"; }
function bumpContribPing() { const c = loadContrib(); c.totalPings = (c.totalPings || 0) + 1; saveContrib(c); }
function finishContribSession() {
  const c = loadContrib();
  c.ridesShared = (c.ridesShared || 0) + 1;
  const today = new Date().toISOString().slice(0, 10);
  if (c.lastShareDate !== today) {
    const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    c.streak = (c.lastShareDate === y) ? (c.streak || 0) + 1 : 1;
    c.lastShareDate = today;
  }
  saveContrib(c);
  showToast(`🎉 Ride shared! ${tierName(c.ridesShared)} · 🔥 ${c.streak || 1}-day streak`);
}
function renderContribCard() {
  const el = document.getElementById("busContribCard");
  if (!el) return;
  const c = loadContrib();
  if (!c.ridesShared) {
    el.innerHTML = `<span style="color:var(--text3)">Share your GPS while riding to earn 🏅 badges and help everyone see the bus live.</span>`;
    return;
  }
  const nextAt = c.ridesShared >= 20 ? null : c.ridesShared >= 5 ? 20 : 5;
  el.innerHTML = `<b>${tierName(c.ridesShared)}</b> · ${c.ridesShared} ride${c.ridesShared === 1 ? "" : "s"} shared · 🔥 ${c.streak || 1}-day streak${nextAt ? ` · <span style="color:var(--text3)">${nextAt - c.ridesShared} more to level up</span>` : ""}`;
}

/* ── COUNTDOWN ─────────────────────────────────────────────────────── */
function formatCountdown(totalSec) {
  if (totalSec <= 0) return "Departing now!";
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `Leaves in ${m}:${String(s).padStart(2, "0")}`;
}

function updateCountdowns() {
  const now = Date.now();
  document.querySelectorAll(".bus-countdown[data-dep]").forEach(el => {
    const dep = parseInt(el.dataset.dep);
    const sec = Math.max(0, Math.floor((dep - now) / 1000));
    el.textContent = formatCountdown(sec);
    if (sec === 0) el.classList.add("departing");
  });
  // Also update ETA badges
  document.querySelectorAll(".bus-eta[data-dep]").forEach(el => {
    const dep = parseInt(el.dataset.dep);
    const min = Math.max(0, Math.ceil((dep - now) / 60000));
    if (min <= 0) el.textContent = "Now";
    else el.textContent = `${min} min`;
  });
  // Hero progress bar fills toward departure
  document.querySelectorAll(".hero-progress-fill[data-dep]").forEach(el => {
    const dep = parseInt(el.dataset.dep), win = (parseInt(el.dataset.window) || 60) * 60000;
    el.style.width = Math.max(0, Math.min(100, (1 - (dep - now) / win) * 100)).toFixed(1) + "%";
  });
}

/* ── HELPERS ────────────────────────────────────────────────────────── */
function timeSince(ts) {
  if (!ts) return "?";
  const ms = ts.toMillis ? ts.toMillis() : (ts.seconds ? ts.seconds * 1000 : ts);
  const diff = Date.now() - ms;
  if (diff < 60000) return "< 1 min";
  if (diff < 3600000) return `${Math.floor(diff / 60000)} min`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h`;
  return `${Math.floor(diff / 86400000)}d`;
}

// Cleanup on page leave
window.addEventListener("beforeunload", () => {
  if (gpsWatch != null) navigator.geolocation.clearWatch(gpsWatch);
  if (gpsHardStop) clearTimeout(gpsHardStop);
  if (gpsBackgroundTimer) clearTimeout(gpsBackgroundTimer);
  if (busLiveChannel) { try { getSupabase().removeChannel(busLiveChannel); } catch (_) {} }
  if (livePurgeTimer) clearInterval(livePurgeTimer);
  if (liveTickTimer) clearInterval(liveTickTimer);
  if (extrapTimer) clearInterval(extrapTimer);
  if (routeTimer) clearInterval(routeTimer);
  if (schedTimer) clearInterval(schedTimer);
  if (refreshTimer) clearInterval(refreshTimer);
  if (animRAF) cancelAnimationFrame(animRAF);
  if (schedAnimRAF) cancelAnimationFrame(schedAnimRAF);
  if (dashTimer) clearInterval(dashTimer);
  if (busMap) { try { busMap.remove(); } catch (_) {} }
});
