/**
 * bus.js — Campus Bus Tracker
 * Schedule logic (zero Firestore reads), live GPS tracking (minimal writes).
 */

import { db, showToast, loadFeatureToggle, trackFeatureOpen } from "./firebase-config.js";
trackFeatureOpen("busTracker");
import {
  HRTC, IIT_MANDI_SHUTTLE, parseTime, getTodayType, getShuttleSchedule,
  getMandiSchedule, getNextBuses, getTodayLabel,
  isSummerSchedule, SUMMER_WINDOW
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
let selectedBus = null;
let gpsSharingActive = false;
let gpsSelectedBus = null;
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

/* Live map state — MapLibre GL (3D terrain) */
const MLG = () => window.maplibregl;
let busMap = null, mapReady = false, busLiveChannel = null;
const busRows = {};      // bus_id -> latest bus_live row
const busMarkers = {};   // bus_id -> { marker, el, from, to, start }
let livePurgeTimer = null, liveTickTimer = null, animRAF = null, routeTimer = null, extrapTimer = null;
const OFM = "https://tiles.openfreemap.org/styles/";
const TERRAIN_TILES = "https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png";
let is3D = (() => { try { return localStorage.getItem("bus_map_2d") !== "1"; } catch { return true; } })();
let basemap = (() => { try { return localStorage.getItem("bus_basemap") === "satellite" ? "satellite" : "map"; } catch { return "map"; } })();
const vectorStyle = dark => OFM + (dark ? "dark" : "liberty");
// Free, keyless satellite basemap: ESRI World Imagery + Carto place-name labels.
const SAT_STYLE = () => ({
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    sat: { type: "raster", tileSize: 256, attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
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
  el.className = "bus-stop-pin";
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
    maxPitch: 80, attributionControl: true, antialias: true, fadeDuration: 220,
    dragRotate: true, pitchWithRotate: true, cooperativeGestures: false
  });
  busMap._dark = dark;
  busMap.addControl(new mlg.NavigationControl({ showCompass: true, showZoom: true, visualizePitch: false }), "top-right");
  busMap.addControl(new MapCtrlCluster(), "top-left");
  // smoother finger control on phones: one-finger pan, two-finger pitch/rotate
  try { busMap.touchZoomRotate.enableRotation(); } catch (_) {}
  try { busMap.touchPitch.enable(); } catch (_) {}
  document.getElementById("liveMap").classList.toggle("map3d", is3D);
  wireFollowRelease();

  busMap.on("load", () => {
    addCustomLayers(dark);
    busMap.fitBounds(routeBounds(), { padding: 48, pitch: is3D ? 58 : 0, bearing: is3D ? -18 : 0, duration: 0, maxZoom: 14.5 });
    cinematicFlyIn();
    mapReady = true;
    // (re)draw anything that arrived before the map finished loading
    Object.values(busRows).forEach(applyBusRow);
    renderScheduledBuses();
  });
}

// All our overlays — re-runnable after a basemap setStyle() (which wipes style layers).
// DOM markers (stops/buses/you) persist across setStyle, so stops are created once.
function addCustomLayers(dark) {
  const mlg = MLG();
  // 3D terrain from free AWS DEM (terrarium) + soft hillshade + time-of-day sky
  if (!busMap.getSource("dem")) busMap.addSource("dem", { type: "raster-dem", tiles: [TERRAIN_TILES], encoding: "terrarium", tileSize: 256, maxzoom: 14 });
  if (!busMap.getLayer("hillshade")) busMap.addLayer({ id: "hillshade", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": 0.4, "hillshade-shadow-color": dark ? "#000" : "#5a4634" } });
  applyTimeOfDaySky(dark);
  addBuildings3D(dark);                       // vector-only; no-ops on satellite
  hideBoundaryLines();                        // India map-compliance: drop the international LoC/Aksai-Chin lines

  if (!busMap.getSource("route")) busMap.addSource("route", { type: "geojson", data: routeLineGeoJSON() });
  if (!busMap.getLayer("route-glow")) busMap.addLayer({ id: "route-glow", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ff7a45", "line-width": 13, "line-opacity": 0.20, "line-blur": 5 } });
  if (!busMap.getLayer("route-core")) busMap.addLayer({ id: "route-core", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ff7a45", "line-width": 4.5, "line-opacity": 0.95 } });
  if (!busMap.getLayer("route-pulse")) busMap.addLayer({ id: "route-pulse", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffd9a8", "line-width": 4.5, "line-opacity": 0.9, "line-dasharray": [0, 4, 3] } });
  addRiverFlow(dark);                         // vector-only; no-ops on satellite

  if (!busMap.getSource("trails")) busMap.addSource("trails", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  if (!busMap.getLayer("trails")) busMap.addLayer({ id: "trails", type: "line", source: "trails", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#46d160", "line-width": 5, "line-opacity": 0.55, "line-blur": 2 } }, "route-pulse");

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
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const b = routeBounds();
  busMap.jumpTo({ center: b.getCenter(), zoom: 10.4, pitch: 70, bearing: -40 });
  setTimeout(() => { try { busMap.fitBounds(b, { padding: 48, pitch: 58, bearing: -18, duration: 2600, maxZoom: 14.5, essential: true }); } catch (_) {} }, 200);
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
    ? next.map(n => `<div style="font-size:12px">🕐 <b>${n.time}</b> · Bus ${Array.isArray(n.buses) ? n.buses.join("/") : n.buses} <span style="color:#888">${n.route}</span></div>`).join("")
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
  const liveBit = live ? `🚌 Bus ${live.id} live · <b>${Math.max(1, Math.round(live.eta / 60))} min</b>` : (next[0] ? `next 🕐 <b>${next[0].time}</b> · Bus ${Array.isArray(next[0].buses) ? next[0].buses.join("/") : next[0].buses}` : "no more today");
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
  const opts = { pitch: is3D ? 58 : 0, bearing: is3D ? -18 : 0, duration: animate ? 600 : 0 };
  animate ? busMap.easeTo(opts) : (busMap.setPitch(opts.pitch), busMap.setBearing(opts.bearing));
}

/* ── TRUE 3D BUSES (three.js custom layer; falls back to the DOM SVG bus) ──
   Procedural low-poly bus per active vehicle, positioned from each bus marker's
   live lng/lat, oriented to heading, wheels spun every frame. If three.js or WebGL
   can't init, busMeshEnabled stays false and the DOM buses render as usual. */
let THREELIB = null, busMeshLayerAdded = false, busMeshEnabled = false;
const busMeshes = {};   // key -> { group, wheels, last:[lng,lat], heading }

function busColorHex(kind, conf) {
  return kind === "sched" ? 0x2f7fe0 : conf ? 0x2e9e48 : 0xc8862a;
}
function makeBusMesh(T, colorHex) {
  const g = new T.Group();
  const body = new T.Mesh(new T.BoxGeometry(9, 3.4, 3.6), new T.MeshPhongMaterial({ color: colorHex, shininess: 40 }));
  body.position.z = 2.4; g.add(body);
  const roof = new T.Mesh(new T.BoxGeometry(8.4, 3.0, 0.5), new T.MeshPhongMaterial({ color: colorHex }));
  roof.position.set(0, 0, 4.3); g.add(roof);
  const win = new T.Mesh(new T.BoxGeometry(9.05, 3.65, 1.1), new T.MeshPhongMaterial({ color: 0xbfe3ff, emissive: 0x113355, shininess: 90 }));
  win.position.set(0.4, 0, 3.1); g.add(win);
  const wheels = [], wgeo = new T.CylinderGeometry(1.15, 1.15, 0.7, 16), wmat = new T.MeshPhongMaterial({ color: 0x14161b });
  [[-3, 2.0], [3, 2.0], [-3, -2.0], [3, -2.0]].forEach(([x, y]) => {
    const w = new T.Mesh(wgeo, wmat); w.position.set(x, y, 1.0); g.add(w); wheels.push(w);
  });
  return { group: g, wheels };
}

function ensureBusMeshLayer() {
  if (busMeshLayerAdded || !busMap) return;
  busMeshLayerAdded = true;
  import("https://esm.sh/three@0.160.0").then(T => {
    THREELIB = T;
    const layer = {
      id: "buses-3d", type: "custom", renderingMode: "3d",
      onAdd(map, gl) {
        try {
          this.cam = new T.Camera();
          this.scene = new T.Scene();
          this.scene.add(new T.AmbientLight(0xffffff, 1.0));
          const d = new T.DirectionalLight(0xffffff, 0.8); d.position.set(0, -0.6, 1).normalize(); this.scene.add(d);
          this.renderer = new T.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
          this.renderer.autoClear = false;
        } catch (_) { this.renderer = null; busMeshEnabled = false; }
      },
      render(gl, matrix) {
        if (!this.renderer) return;
        try {
          syncBusMeshes(T, this.scene);
          this.cam.projectionMatrix = new T.Matrix4().fromArray(matrix);
          this.renderer.resetState();
          this.renderer.clearDepth();   // fresh depth each frame → bus always draws cleanly on top
          this.renderer.render(this.scene, this.cam);                          // (fixes 3D flicker vs terrain/buildings)
          if (anyBusMoving()) map.triggerRepaint();
          if (!busMeshEnabled) { busMeshEnabled = true; document.getElementById("liveMap")?.classList.toggle("mesh-mode", is3D); }
        } catch (_) {
          busMeshEnabled = false;
          document.getElementById("liveMap")?.classList.remove("mesh-mode");
        }
      }
    };
    try { busMap.addLayer(layer); } catch (_) { busMeshEnabled = false; }
  }).catch(() => { busMeshEnabled = false; });
}

function meshModelMatrix(T, lng, lat, headingRad) {
  const mc = MLG().MercatorCoordinate.fromLngLat([lng, lat], 0);
  const s = mc.meterInMercatorCoordinateUnits();
  const t = new T.Matrix4().makeTranslation(mc.x, mc.y, mc.z);
  const sc = new T.Matrix4().makeScale(s, -s, s);                 // mercator y points south
  const rz = new T.Matrix4().makeRotationZ(headingRad);
  return t.multiply(sc).multiply(rz);
}
function bearingOf(a, b) { // [lng,lat] → radians, 0 = +x(east)
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}
function syncBusMeshes(T, scene) {
  if (!is3D) {   // 2D mode → DOM buses render instead; keep the 3D scene empty
    Object.keys(busMeshes).forEach(k => { try { scene.remove(busMeshes[k].group); } catch (_) {} delete busMeshes[k]; });
    return;
  }
  const live = Object.entries(busMarkers).map(([id, m]) => ({ key: "L" + id, ll: m.marker.getLngLat(), kind: "live", conf: busRows[id]?.confidence === "confirmed", moving: busRows[id]?.status === "moving", speed: busRows[id]?.speed }));
  const sched = Object.entries(schedMarkers).map(([k, m]) => ({ key: "S" + k, ll: m.marker.getLngLat(), kind: "sched", conf: false, moving: true, speed: 22 }));
  const all = live.concat(sched), seen = new Set();
  all.forEach(b => {
    seen.add(b.key);
    let e = busMeshes[b.key];
    if (!e) { e = makeBusMesh(T, busColorHex(b.kind, b.conf)); e.group.matrixAutoUpdate = false; e.last = [b.ll.lng, b.ll.lat]; e.heading = -Math.PI / 2; scene.add(e.group); busMeshes[b.key] = e; }
    const cur = [b.ll.lng, b.ll.lat];
    if (Math.abs(cur[0] - e.last[0]) + Math.abs(cur[1] - e.last[1]) > 1e-7) { e.heading = bearingOf(e.last, cur); e.last = cur; }
    e.group.matrix.copy(meshModelMatrix(T, cur[0], cur[1], e.heading));
    if (b.moving) { const w = 0.12 * (1 + (b.speed || 22) / 25); e.wheels.forEach(wh => wh.rotation.y += w); }
  });
  Object.keys(busMeshes).forEach(k => { if (!seen.has(k)) { try { scene.remove(busMeshes[k].group); } catch (_) {} delete busMeshes[k]; } });
}
function anyBusMoving() {
  return Object.values(busRows).some(r => r.status === "moving") || Object.keys(schedMarkers).length > 0;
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
    const fs = document.createElement("button"); fs.type = "button"; fs.title = "Fullscreen"; fs.textContent = "⛶"; fs.onclick = toggleFullscreen;
    wrap.append(seg, bm, home, fit, fs);
    this._c = wrap; return wrap;
  }
  onRemove() { this._c?.parentNode?.removeChild(this._c); }
}

/* ── Ambience: time-of-day sky + animated river ───────────────────────── */
function applyTimeOfDaySky(dark) {
  const h = new Date().getHours();
  let sky, horizon, fog;
  if (h >= 6 && h < 8)        { sky = "#9bb7e0"; horizon = "#ffd9a0"; fog = "#ffe8cf"; }   // dawn
  else if (h >= 8 && h < 17)  { sky = dark ? "#0b1020" : "#bfe0ff"; horizon = dark ? "#1a2230" : "#eaf3ff"; fog = dark ? "#0d0f14" : "#ffffff"; } // day
  else if (h >= 17 && h < 20) { sky = "#3a4a78"; horizon = "#ff9e5e"; fog = "#ffcaa0"; }   // golden dusk
  else                        { sky = "#06080f"; horizon = "#10172a"; fog = "#070910"; }   // night
  try { busMap.setSky({ "sky-color": sky, "horizon-color": horizon, "fog-color": fog, "sky-horizon-blend": 0.5, "horizon-fog-blend": 0.5 }); } catch (_) {}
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
    dashI++;
    try { if (busMap.getLayer("river-flow")) busMap.setPaintProperty("river-flow", "line-dasharray", RIVER_FRAMES[dashI % RIVER_FRAMES.length]); } catch (_) {}
    try { if (busMap.getLayer("route-pulse")) busMap.setPaintProperty("route-pulse", "line-dasharray", PULSE_FRAMES[dashI % PULSE_FRAMES.length]); } catch (_) {}
  }, 110);
}

// Rebuild the map after an admin route switch (geometry changed underneath us).
function rebuildBusMap() {
  if (dashTimer) { clearInterval(dashTimer); dashTimer = null; }
  if (busMap) { try { busMap.remove(); } catch (_) {} busMap = null; }
  mapReady = false; followId = null; youMarker = null; myLoc = null;
  busMeshLayerAdded = false; busMeshEnabled = false; flewIn = false;
  Object.keys(busMarkers).forEach(id => { delete busMarkers[id]; });
  Object.keys(schedMarkers).forEach(k => { delete schedMarkers[k]; });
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

/* ── Animated vehicle marker (side-profile bus with revolving wheels) ──────
   One builder for live + scheduled buses. Wheels spin via CSS while `.moving`,
   the body flips to face travel direction, spin speed scales with bus speed.
   Built once on create; updates only toggle classes + the --spin var so the
   wheel animation keeps running smoothly (no innerHTML reset). */
function spinDuration(speedKmh, moving) {
  if (!moving) return "0s";
  const v = Math.max(6, Math.min(60, speedKmh || 22));   // km/h, clamped
  return (0.95 - (v - 6) / 54 * 0.7).toFixed(2) + "s";    // ~0.95s slow … ~0.25s fast
}
function vehHTML(id) {
  return `<span class="veh-glow"></span>
    <span class="veh-shadow"></span>
    <span class="veh-body">
      <span class="veh-windows"></span>
      <span class="veh-id">${id}</span>
    </span>
    <span class="veh-wheel w1"></span><span class="veh-wheel w2"></span>
    <span class="veh-tag"></span>`;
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
    ${bar}<div style="font-size:10px;color:#888;margin-top:3px">Tap the bus to follow it</div></div>`;
}

function applyBusRow(row) {
  if (!row || !row.bus_id) return;
  // a live row always supersedes a local self-rendered bus of the same id
  busRows[row.bus_id] = row;
  updateBusCard(row);
  const mlg = MLG();
  if (!mapReady || !mlg) return;
  const [lat, lng] = pointAtDistance(displayDist(row));
  const st = busVehState(row);
  let m = busMarkers[row.bus_id];
  if (!m) {
    const el = document.createElement("div");
    el.className = st.cls; el.style.setProperty("--spin", st.spin); el.innerHTML = vehHTML(row.bus_id);
    const popup = new mlg.Popup({ offset: 24, closeButton: false }).setHTML(busPopupHtml(row));
    const marker = new mlg.Marker({ element: el, anchor: "center" }).setLngLat([lng, lat]).setPopup(popup).addTo(busMap);
    el.addEventListener("click", () => followBus(row.bus_id));
    busMarkers[row.bus_id] = { id: row.bus_id, marker, el, from: [lat, lng], to: [lat, lng], start: performance.now() };
  } else {
    m.el.className = st.cls; m.el.style.setProperty("--spin", st.spin);   // keep wheels spinning (no innerHTML reset)
    m.marker.getPopup().setHTML(busPopupHtml(row));
    const cur = m.marker.getLngLat();
    m.from = [cur.lat, cur.lng]; m.to = [lat, lng]; m.start = performance.now();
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
      if (followId === m.id) busMap.setCenter([lng, lat]);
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
  if (m && busMap) { const ll = m.marker.getLngLat(); busMap.flyTo({ center: [ll.lng, ll.lat], zoom: Math.max(busMap.getZoom(), 15), pitch: is3D ? 60 : 0, duration: 800 }); }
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
    const near = live.some(ll => haversineM(s.lat, s.lng, ll.lat, ll.lng) < 150);
    s.el.classList.toggle("near", near);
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
    const [lat, lng] = pointAtDistance(displayDist(row));
    const cur = m.marker.getLngLat();
    if (haversineM(cur.lat, cur.lng, lat, lng) < 1) return;   // already there
    const st = busVehState(row);
    m.el.className = st.cls; m.el.style.setProperty("--spin", st.spin);
    m.from = [cur.lat, cur.lng]; m.to = [lat, lng]; m.start = performance.now();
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

function todayMidnightMs() { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }

function computeScheduledTrips(now) {
  const trips = [], mid = todayMidnightMs();
  const SOUTH_D = stopDist("South"), NORTH_D = stopDist("North");
  let sh = {}, mandi = [];
  try { sh = getShuttleSchedule(); } catch (_) {}
  try { mandi = getMandiSchedule(); } catch (_) {}

  const addShuttle = (list, fromD, toD) => (list || []).forEach(e => {
    const dep = mid + parseTime(e.t) * 60000, dur = 15 * 60000;   // 15-min South↔North leg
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

// Smoothly glide scheduled markers between their once-per-second target positions.
function animateSched() {
  if (schedAnimRAF) return;
  const DUR = 1000;
  const step = (t) => {
    let active = false;
    Object.values(schedMarkers).forEach(m => {
      const k = Math.min(1, (t - m.start) / DUR);
      if (k < 1) active = true;
      const lat = m.from[0] + (m.to[0] - m.from[0]) * k, lng = m.from[1] + (m.to[1] - m.from[1]) * k;
      m.marker.setLngLat([lng, lat]);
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
    const cls = schedVehClass(t);
    let m = schedMarkers[t.key];
    if (!m) {
      const el = document.createElement("div");
      el.className = cls; el.style.setProperty("--spin", "0.7s"); el.innerHTML = vehHTML(t.busId);
      const popup = new mlg.Popup({ offset: 18, closeButton: false })
        .setHTML(`<b>🚌 Bus ${t.busId}</b><br><span style="color:#888">scheduled · ${dirArrow(t.dir) || "en route"}</span>`);
      const marker = new mlg.Marker({ element: el, anchor: "center" }).setLngLat([lng, lat]).setPopup(popup).addTo(busMap);
      schedMarkers[t.key] = { marker, el, busId: t.busId, from: [lat, lng], to: [lat, lng], start: performance.now() };
    } else {
      m.el.className = cls;
      const cur = m.marker.getLngLat();
      m.from = [cur.lat, cur.lng]; m.to = [lat, lng]; m.start = performance.now();
    }
  });
  Object.keys(schedMarkers).forEach(k => {
    if (!seen.has(k)) { try { schedMarkers[k].marker.remove(); } catch (_) {} delete schedMarkers[k]; }
  });
  animateSched();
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

/* ── Share the live feature ───────────────────────────────────────────── */
window.shareLive = function() {
  const url = `${location.origin}/bus.html?tab=live`;
  const title = "IIT Mandi — Live Bus Tracking";
  const text = "See campus buses live on a 3D map 🚌";
  if (navigator.share) { navigator.share({ title, text, url }).catch(() => {}); }
  else if (navigator.clipboard?.writeText) { navigator.clipboard.writeText(url).then(() => showToast("📋 Link copied — share it with friends!")); }
  else showToast(url);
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
  if (acceptedPings >= 3) finishContribSession();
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
