/**
 * bus.js — Campus Bus Tracker
 * Schedule logic (zero Firestore reads), live GPS tracking (minimal writes).
 */

import { db, getDeviceId, showToast, loadFeatureToggle, trackFeatureOpen } from "./firebase-config.js";
trackFeatureOpen("busTracker");
import {
  HRTC, IIT_MANDI_SHUTTLE, parseTime, getTodayType, getShuttleSchedule,
  getMandiSchedule, getNextBuses, getTodayLabel,
  isSummerSchedule, SUMMER_WINDOW
} from "./bus-data.js";
import {
  collection, doc, getDoc, setDoc, addDoc, onSnapshot, serverTimestamp, runTransaction
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { fireWithSW, shouldNotify } from "./notifications-2.js";

/* ── STATE ─────────────────────────────────────────────────────────── */
let currentTab = "next";
let currentLocation = "south";
let schedFilter = "all";
let selectedBus = null;
let gpsWatchId = null;
let gpsSharingActive = false;
let gpsSelectedBus = null;
let liveUnsubscribe = null;
let refreshTimer = null;

const ALL_BUSES = ["A","B","C","D","E","F","G","H"];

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
  const scheduleTag = getTodayType() === "weekday" ? "Mon-Fri" : "Weekend/Holiday";
  document.getElementById("busToday").innerHTML =
    `Today: <strong>${getTodayLabel()}</strong> &mdash; Schedule: ${scheduleTag}`;

  if (summer) {
    const banner = document.createElement("div");
    banner.setAttribute("role", "status");
    banner.style.cssText = "margin:12px 16px;padding:10px 14px;background:var(--accent-bg,rgba(212,112,74,.15));border:1px solid var(--accent);border-radius:10px;font-size:13px;color:var(--text);line-height:1.5";
    banner.innerHTML = `🌞 <strong>Summer schedule active</strong> — ${SUMMER_WINDOW.start} to ${SUMMER_WINDOW.end}. Reverts to the regular schedule the day after.`;
    const today = document.getElementById("busToday");
    today?.parentNode?.insertBefore(banner, today.nextSibling);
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
})();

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
};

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
      if (civilFilter === "m2k") return h.from === "Mandi" && h.to === "Kullu";
      if (civilFilter === "k2m") return h.from === "Kullu" && h.to === "Mandi";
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

    const busNames = bus.buses.join(", ");
    const arriveHtml = bus.arrives ? `<div class="bus-arrives">Arrives ~${bus.arrives}</div>` : "";
    const isFirst = i === 0 && eta > 0;

    const remindKey = `${depMs}`;
    const remindSet = pendingBusReminders.has(remindKey);
    const remindHtml = eta > 6
      ? `<button class="btn-ghost bus-remind-btn${remindSet ? " reminded" : ""}" data-dep="${depMs}" data-name="Bus ${busNames}" data-route="${bus.route}" style="margin-top:6px;padding:4px 12px;font-size:12px" ${remindSet ? "disabled" : ""}>${remindSet ? "🔔 Reminder set ✓" : "🔔 Remind me 5 min before"}</button>`
      : "";

    return `
      <div class="bus-card ${isFirst ? "bus-card-next" : ""}">
        <div class="bus-card-top">
          <span class="bus-eta ${etaClass}" data-dep="${depMs}">${etaText}</span>
          <span class="bus-name">Bus ${busNames}</span>
          <span class="bus-time">${bus.time}</span>
        </div>
        <div class="bus-route">${bus.route}</div>
        ${arriveHtml}
        ${isFirst ? `<div class="bus-countdown" data-dep="${depMs}">${formatCountdown(etaSec)}</div>` : ""}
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
  document.querySelectorAll(".sched-filter").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  renderSchedule();
  scrollToCurrentTime();
};

function renderSchedule() {
  const tbody = document.getElementById("schedBody");
  const sched = getShuttleSchedule();
  const mandi = getMandiSchedule();
  const now = new Date();
  const currentMins = now.getHours() * 60 + now.getMinutes();

  const rows = [];

  // South → North
  if (schedFilter === "all" || schedFilter === "s2n") {
    sched.southToNorth.forEach(s => {
      rows.push({ time: s.t, mins: parseTime(s.t), buses: s.b.join(", "), route: "South → North", tag: "s2n" });
    });
  }

  // North → South
  if (schedFilter === "all" || schedFilter === "n2s") {
    sched.northToSouth.forEach(s => {
      rows.push({ time: s.t, mins: parseTime(s.t), buses: s.b.join(", "), route: "North → South", tag: "n2s" });
    });
  }

  // Mandi routes
  if (schedFilter === "all" || schedFilter === "mandi") {
    mandi.forEach(r => {
      const b = Array.isArray(r.b) ? r.b.join(", ") : r.b;
      const route = r.dir === "toNorth" ? "Mandi → North" : "North → Mandi";
      rows.push({ time: r.dep, mins: parseTime(r.dep), buses: b, route: route + (r.arr ? ` (arr ${r.arr})` : ""), tag: "mandi" });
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

  // Find the current/next row
  let currentIdx = -1;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].mins >= currentMins) { currentIdx = i; break; }
  }

  tbody.innerHTML = rows.map((r, i) => {
    const isPast = r.mins < currentMins;
    const isCurrent = i === currentIdx;
    const cls = isCurrent ? "current" : (isPast ? "past" : "");
    return `<tr class="${cls}">
      <td>${r.time}</td>
      <td>${r.buses}</td>
      <td><span class="sched-route-tag ${r.tag}">${r.route}</span></td>
    </tr>`;
  }).join("");
}

function scrollToCurrentTime() {
  requestAnimationFrame(() => {
    const current = document.querySelector(".sched-table tr.current");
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
      <div class="bus-select-name">🚌 ${b}</div>
      <div class="bus-select-status" id="busStatus_${b}">No data</div>
    </div>`
  ).join("");
}

function initLiveTab() {
  // Listen to all busLive docs for status indicators
  if (liveUnsubscribe) liveUnsubscribe();
  liveUnsubscribe = onSnapshot(collection(db, "busLive"), snap => {
    // Reset all statuses
    ALL_BUSES.forEach(b => {
      const el = document.getElementById(`busStatus_${b}`);
      if (el) { el.textContent = "No data"; el.classList.remove("moving"); }
    });
    snap.forEach(d => {
      const data = d.data();
      const el = document.getElementById(`busStatus_${d.id}`);
      if (el) {
        const ago = data.updatedAt ? timeSince(data.updatedAt) : "unknown";
        if (data.status === "moving") {
          el.textContent = `Moving — ${ago} ago`;
          el.classList.add("moving");
        } else {
          el.textContent = `Last seen: ${ago} ago`;
          el.classList.remove("moving");
        }
      }
    });
    // Update contributor count
    let total = 0;
    snap.forEach(d => { total += d.data().contributorCount || 0; });
    document.getElementById("liveContributors").textContent = `${total} contributor${total !== 1 ? "s" : ""}`;
  });
}

let selectedBusUnsub = null;

window.selectLiveBus = function(busId, card) {
  selectedBus = busId;
  document.querySelectorAll(".bus-select-card").forEach(c => c.classList.remove("active"));
  card.classList.add("active");

  // Unsubscribe previous bus listener
  if (selectedBusUnsub) { selectedBusUnsub(); selectedBusUnsub = null; }

  // Real-time listener for selected bus (updates live as GPS comes in)
  const vizEl = document.getElementById("liveRouteViz");
  const noData = document.getElementById("liveNoData");
  const docRef = doc(db, "busLive", busId);

  selectedBusUnsub = onSnapshot(docRef, (snap) => {
    if (!snap.exists() || !snap.data().lat) {
      vizEl.style.display = "none";
      noData.style.display = "";
      return;
    }
    const data = snap.data();
    // Check if data is stale (> 10 min old)
    const updatedMs = data.updatedAt?.toMillis?.() || 0;
    const isStale = updatedMs && (Date.now() - updatedMs > 600000);
    noData.style.display = "none";
    vizEl.style.display = "";
    renderRouteVisualization(busId, data, isStale);
  }, () => {
    vizEl.style.display = "none";
    noData.style.display = "";
  });
};

function renderRouteVisualization(busId, data, isStale = false) {
  const title = document.getElementById("vizTitle");
  const bar = document.getElementById("routeBar");
  const meta = document.getElementById("routeMeta");

  // Key stops with verified GPS coordinates
  const keyStops = [
    { name: "Mandi",  lat: 31.704669, lng: 76.937069, pct: 0 },
    { name: "Kamand", lat: 31.740000, lng: 76.960000, pct: 35 },
    { name: "South",  lat: 31.770618, lng: 76.983273, pct: 65 },
    { name: "North",  lat: 31.780402, lng: 76.993528, pct: 100 }
  ];

  // Estimate bus position along route
  const busPct = estimateRoutePosition(data.lat, data.lng, keyStops);

  // Determine direction based on position
  let dirLabel;
  if (busPct <= 35) dirLabel = "Near Mandi";
  else if (busPct <= 65) dirLabel = "Mandi ↔ South";
  else dirLabel = "South ↔ North";
  title.textContent = `Bus ${busId} — ${dirLabel}`;

  // Render stops on bar
  let barHtml = "";
  keyStops.forEach(s => {
    const isEnd = s.pct === 0 || s.pct === 100;
    barHtml += `
      <div class="route-stop ${isEnd ? "endpoint" : ""}" style="left:${s.pct}%">
        <span class="route-stop-label">${s.name}</span>
      </div>`;
  });

  // Bus icon
  barHtml += `<div class="route-bus-icon" style="left:${busPct}%">🚌</div>`;
  bar.innerHTML = barHtml;

  // Meta info
  const ago = data.updatedAt ? timeSince(data.updatedAt) : "?";
  const speed = data.speed ? `${Math.round(data.speed)} km/h` : "N/A";
  const confidence = (data.contributorCount || 0) >= 2 ? "Confirmed" : "Approximate";

  const staleTag = isStale ? `<span style="color:#ff4444;font-weight:700">⚠ Stale data</span>` : "";
  meta.innerHTML = `
    <span>Last update: <strong>${ago} ago</strong></span>
    <span>Speed: <strong>${speed}</strong></span>
    <span>Accuracy: <strong>${confidence}</strong></span>
    ${staleTag}
  `;
}

function estimateRoutePosition(lat, lng, keyStops) {
  // Find nearest segment and interpolate
  let minDist = Infinity;
  let bestPct = 50;

  for (let i = 0; i < keyStops.length; i++) {
    const d = haversine(lat, lng, keyStops[i].lat, keyStops[i].lng);
    if (d < minDist) {
      minDist = d;
      bestPct = keyStops[i].pct;
    }
  }

  // Interpolate between nearest two stops
  for (let i = 0; i < keyStops.length - 1; i++) {
    const d1 = haversine(lat, lng, keyStops[i].lat, keyStops[i].lng);
    const d2 = haversine(lat, lng, keyStops[i + 1].lat, keyStops[i + 1].lng);
    const segLen = haversine(keyStops[i].lat, keyStops[i].lng, keyStops[i + 1].lat, keyStops[i + 1].lng);
    if (d1 + d2 < segLen * 1.5) {
      const ratio = d1 / (d1 + d2);
      const pct = keyStops[i].pct + ratio * (keyStops[i + 1].pct - keyStops[i].pct);
      return Math.max(0, Math.min(100, pct));
    }
  }

  return Math.max(0, Math.min(100, bestPct));
}

function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* ── GPS SHARING ───────────────────────────────────────────────────── */
let gpsPanelOpen = false;
let gpsAutoStopTimer = null;
const GPS_AUTO_STOP_MS = 30 * 60 * 1000; // 30 minutes

// Off-bus detection state
let slowReadingsCount = 0;
let lastGpsLat = null;
let lastGpsLng = null;
const SLOW_SPEED_THRESHOLD = 5; // km/h — walking speed
const SLOW_READINGS_TO_STOP = 3; // 3 consecutive slow readings (= ~6 min at 2-min intervals)
const MAX_ROUTE_DISTANCE_KM = 0.8; // 800m from nearest route point = off-route

// Key route waypoints (bus route corridor)
const ROUTE_CORRIDOR = [
  { lat: 31.704669, lng: 76.937069 }, // Mandi
  { lat: 31.720000, lng: 76.948000 }, // Between Mandi & Kamand
  { lat: 31.740000, lng: 76.960000 }, // Kamand
  { lat: 31.755000, lng: 76.970000 }, // Between Kamand & South
  { lat: 31.770618, lng: 76.983273 }, // South Campus
  { lat: 31.775000, lng: 76.988000 }, // Between South & North
  { lat: 31.780402, lng: 76.993528 }  // North Campus
];

window.toggleGpsSharing = function() {
  if (gpsSharingActive) {
    stopGpsSharing();
    return;
  }

  const panel = document.getElementById("gpsSharingPanel");
  const btn = document.getElementById("gpsShareBtn");

  if (gpsPanelOpen) {
    // User tapped Cancel before selecting a bus
    panel.style.display = "none";
    btn.innerHTML = "📍 I'm on a bus — Share my GPS";
    gpsPanelOpen = false;
    return;
  }

  // Show bus selection
  gpsPanelOpen = true;
  panel.style.display = "";
  const selectGrid = document.getElementById("gpsBusSelect");
  selectGrid.innerHTML = ALL_BUSES.map(b =>
    `<button class="loc-btn" onclick="startGpsSharing('${b}', this)">${b}</button>`
  ).join("");
  btn.textContent = "Cancel";
};

window.startGpsSharing = function(busId, btn) {
  if (!navigator.geolocation) {
    showToast("Geolocation not supported on this device", "error");
    return;
  }

  gpsSelectedBus = busId;
  gpsSharingActive = true;
  gpsPanelOpen = false;
  // Reset off-bus detection
  slowReadingsCount = 0;
  lastGpsLat = null;
  lastGpsLng = null;

  const shareBtn = document.getElementById("gpsShareBtn");
  shareBtn.classList.add("sharing");
  shareBtn.innerHTML = `📍 Sharing GPS for Bus ${busId}... <span style="font-weight:400">(tap to stop)</span>`;
  document.getElementById("gpsSharingPanel").style.display = "none";

  // Highlight selected
  document.querySelectorAll("#gpsBusSelect .loc-btn").forEach(b => b.classList.remove("active"));
  btn?.classList.add("active");

  // Send immediately, then every 2 minutes
  sendGpsUpdate();
  gpsWatchId = setInterval(sendGpsUpdate, 120000);

  // Auto-stop after 30 minutes to save battery
  gpsAutoStopTimer = setTimeout(() => {
    showToast("GPS sharing auto-stopped after 30 min to save battery");
    stopGpsSharing();
  }, GPS_AUTO_STOP_MS);

  showToast("GPS sharing started for Bus " + busId);
};

/** Check if user likely got off the bus */
function checkOffBus(lat, lng, speedKmh) {
  // Check 1: Is user far from the bus route corridor?
  let minRouteDist = Infinity;
  for (const wp of ROUTE_CORRIDOR) {
    const d = haversine(lat, lng, wp.lat, wp.lng);
    if (d < minRouteDist) minRouteDist = d;
  }
  if (minRouteDist > MAX_ROUTE_DISTANCE_KM) {
    return "You appear to be off the bus route. GPS sharing stopped.";
  }

  // Check 2: Consecutive slow/stationary readings (walking or standing still)
  if (speedKmh !== null && speedKmh < SLOW_SPEED_THRESHOLD) {
    slowReadingsCount++;
  } else {
    slowReadingsCount = 0; // Reset if bus is moving
  }

  // Check 3: If speed is null (no speed data), use distance between readings
  if (speedKmh === null && lastGpsLat !== null) {
    const movedKm = haversine(lastGpsLat, lastGpsLng, lat, lng);
    // Less than 50m in 2 minutes = basically stationary/walking
    if (movedKm < 0.05) {
      slowReadingsCount++;
    } else {
      slowReadingsCount = 0;
    }
  }

  lastGpsLat = lat;
  lastGpsLng = lng;

  if (slowReadingsCount >= SLOW_READINGS_TO_STOP) {
    return "You seem to have stopped moving. GPS sharing stopped to keep data accurate.";
  }

  return null; // Still on bus
}

function sendGpsUpdate() {
  if (!gpsSelectedBus) return;

  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const deviceId = getDeviceId();
      const { latitude, longitude, accuracy, heading, speed } = pos.coords;
      const speedKmh = speed ? Math.round(speed * 3.6) : null;

      // Off-bus detection — stop sharing if user got off
      const offBusReason = checkOffBus(latitude, longitude, speedKmh);
      if (offBusReason) {
        showToast(offBusReason);
        stopGpsSharing();
        return;
      }

      try {
        // Rate limit: 1 report per 60s per device
        const lastReport = localStorage.getItem("iitmandi_last_gps_report");
        if (lastReport && Date.now() - parseInt(lastReport) < 55000) return;

        // Write individual report
        await addDoc(collection(db, "busReports"), {
          busId: gpsSelectedBus,
          deviceId,
          lat: latitude,
          lng: longitude,
          accuracy: accuracy || null,
          heading: heading || null,
          speed: speedKmh,
          createdAt: serverTimestamp()
        });

        localStorage.setItem("iitmandi_last_gps_report", String(Date.now()));

        // Update aggregated busLive doc
        await updateBusLive(gpsSelectedBus, latitude, longitude, heading, speed);
      } catch (e) {
        console.warn("GPS report failed:", e);
      }
    },
    (err) => {
      if (err.code === 1) {
        showToast("Location permission denied. Please enable it in browser settings.", "error");
        stopGpsSharing();
      }
    },
    { enableHighAccuracy: true, maximumAge: 30000, timeout: 15000 }
  );
}

async function updateBusLive(busId, lat, lng, heading, speed) {
  // Client-side GPS bounds check (matches Firestore rules)
  if (lat < 31.5 || lat > 32.0 || lng < 76.7 || lng > 77.2) {
    console.warn("GPS position outside IIT Mandi region, skipping update");
    return;
  }

  const busRef = doc(db, "busLive", busId);

  try {
    await runTransaction(db, async (tx) => {
      const existing = await tx.get(busRef);
      const now = Date.now();
      let contributorCount = 1;

      if (existing.exists()) {
        const data = existing.data();
        const lastUpdate = data.updatedAt?.toMillis?.() || 0;
        // If last update was within 5 minutes, increment contributors
        if (now - lastUpdate < 300000) {
          contributorCount = Math.min((data.contributorCount || 0) + 1, 20);
        }
      }

      tx.set(busRef, {
        lat, lng,
        heading: heading || null,
        speed: speed ? Math.round(speed * 3.6) : null,
        accuracy: null,
        updatedAt: serverTimestamp(),
        contributorCount,
        status: (speed && speed > 1) ? "moving" : "stopped"
      });
    });
  } catch (e) {
    console.warn("busLive update failed:", e);
  }
}

function stopGpsSharing() {
  gpsSharingActive = false;
  gpsSelectedBus = null;
  if (gpsWatchId) { clearInterval(gpsWatchId); gpsWatchId = null; }
  if (gpsAutoStopTimer) { clearTimeout(gpsAutoStopTimer); gpsAutoStopTimer = null; }

  const btn = document.getElementById("gpsShareBtn");
  btn.classList.remove("sharing");
  btn.innerHTML = "📍 I'm on a bus — Share my GPS";
  document.getElementById("gpsSharingPanel").style.display = "none";
  showToast("GPS sharing stopped");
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
  if (gpsWatchId) clearInterval(gpsWatchId);
  if (gpsAutoStopTimer) clearTimeout(gpsAutoStopTimer);
  if (liveUnsubscribe) liveUnsubscribe();
  if (selectedBusUnsub) selectedBusUnsub();
  if (refreshTimer) clearInterval(refreshTimer);
});
