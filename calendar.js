/* =============================================================
   calendar.js — Campus Calendar
   Month grid + Upcoming view + personal events (localStorage).
   Zero Firestore reads/writes. All data is static (calendar-data.js)
   or per-device (localStorage).
   ============================================================= */

import {
  ACADEMIC_EVENTS_2026,
  HOLIDAYS_2026,
  MID_BREAKS,
  VACATIONS,
  getBuiltInEventsForDate,
  getBuiltInEventsInRange,
  toISO
} from "./calendar-data.js";
import { db, escapeHtml, showToast, trackFeatureOpen } from "./firebase-config.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { fireWithSW, shouldNotify } from "./notifications-2.js";
trackFeatureOpen("calendar");

/* ---------- Constants ---------- */
const LS_KEY = "iitmandi_cal_events";
const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const DOW_SHORT = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const CALENDAR_YEAR = 2026;
const TYPE_ORDER = { class: 0, exam: 1, deadline: 2, academic: 3, event: 4, holiday: 5, festival: 6, break: 7, personal: 8 };
const SHOW_CLASSES_KEY = "iitmandi_cal_show_classes";

/* ---------- Module state ---------- */
let currentYear  = CALENDAR_YEAR;
let currentMonth = 0; // 0-indexed; set to today in boot()
let currentView  = "month"; // "month" | "upcoming"
let selectedDate = null; // ISO string when drawer is open
let editingId    = null; // personal event id being edited
let selectedColor = "#d4704a";

/* ---------- localStorage helpers ---------- */
function loadPersonalEvents() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}
function savePersonalEvents(arr) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(arr)); } catch {}
}
function upsertPersonalEvent(evt) {
  const all = loadPersonalEvents();
  const i = all.findIndex(e => e.id === evt.id);
  if (i >= 0) all[i] = evt; else all.push(evt);
  savePersonalEvents(all);
}
function deletePersonalEvent(id) {
  const all = loadPersonalEvents().filter(e => e.id !== id);
  savePersonalEvents(all);
}
function personalEventsForDate(iso) {
  return loadPersonalEvents().filter(e => e.date === iso);
}

function newEventId() {
  return "evt_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

/* ---------- Date helpers ---------- */
function isoFromYMD(y, m, d) {
  return y + "-" + String(m + 1).padStart(2, "0") + "-" + String(d).padStart(2, "0");
}
function parseISO(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function todayISO() {
  return toISO(new Date());
}
function dayOfWeek(iso) {
  return parseISO(iso).getDay(); // 0=Sun ... 6=Sat
}
function isInVacation(iso) {
  return Object.values(VACATIONS).some(v => iso >= v.start && iso <= v.end);
}

/* ---------- Admin-added events (settings/calendarExtras — updated without a deploy) ---------- */
let adminExtras = [];

async function loadAdminExtras() {
  try {
    const cached = JSON.parse(sessionStorage.getItem("cal_extras_cache") || "null");
    if (cached && Date.now() - cached.ts < 10 * 60 * 1000) {
      adminExtras = cached.events || [];
      return;
    }
    const snap = await getDoc(doc(db, "settings", "calendarExtras"));
    adminExtras = snap.exists() ? (snap.data().events || []) : [];
    sessionStorage.setItem("cal_extras_cache", JSON.stringify({ ts: Date.now(), events: adminExtras }));
  } catch (_) {}
}

function adminEventsForDate(iso) {
  return adminExtras.filter(e => e.date === iso);
}

function adminEventsInRange(startISO, endISO) {
  return adminExtras.filter(e => e.date >= startISO && e.date <= endISO);
}

/* ---------- Timetable classes (lazily loaded, local-only) ----------
   The timetable module is loaded on demand the same way home.js pulls in
   calendar-data. Until it resolves — and for students who never set a
   timetable up — the calendar behaves exactly as it did before. */
let ttStore = null;      // loaded student timetable, or null
let ttBlocksFor = null;  // blocksForDate(iso, store)
let TT_TERM_START = "2026-08-03";
let TT_TERM_END = "2026-11-26";

function showClasses() {
  return localStorage.getItem(SHOW_CLASSES_KEY) !== "0";
}

async function loadTimetable() {
  try {
    const m = await import("./timetable-store.js");
    const store = m.loadStore();
    if (!store.courses.length && !store.events.length) return false;
    ttStore = store;
    ttBlocksFor = m.blocksForDate;
    TT_TERM_START = m.TERM_START;
    TT_TERM_END = m.TERM_END;
    return true;
  } catch (_) {
    return false; // timetable module unavailable — calendar still works
  }
}

/** Class entries for a date, shaped like calendar events. */
function classEventsForDate(iso) {
  if (!ttBlocksFor || !ttStore || !showClasses()) return [];
  let blocks;
  try { blocks = ttBlocksFor(iso, ttStore); } catch { return []; }
  return blocks.map(b => ({
    title: b.code,
    note: [b.name, b.room, b.campus === "N" ? "North Campus" : b.campus === "S" ? "South Campus" : ""]
      .filter(Boolean).join(" · "),
    type: "class",
    time: b.start,
    isClass: true,
  }));
}

/* ---------- Merged events for a given date (classes + built-in + admin + personal) ---------- */
function eventsForDate(iso) {
  const classes = classEventsForDate(iso);
  const builtIn = [...classes, ...getBuiltInEventsForDate(iso), ...adminEventsForDate(iso)];
  const personal = personalEventsForDate(iso).map(p => ({
    title: p.title,
    note: p.note,
    type: "personal",
    time: p.time,
    color: p.color,
    id: p.id,
    isPersonal: true
  }));
  return [...builtIn, ...personal].sort((a, b) => {
    if (a.time && b.time) return a.time.localeCompare(b.time);
    if (a.time) return -1;
    if (b.time) return 1;
    return (TYPE_ORDER[a.type] ?? 99) - (TYPE_ORDER[b.type] ?? 99);
  });
}

/* ---------- Month view render ---------- */
function renderMonth() {
  const grid = document.getElementById("calGrid");
  if (!grid) return;

  document.getElementById("calMonthTitle").textContent =
    MONTH_NAMES[currentMonth] + " " + currentYear;

  // Update prev/next disabled state — restricted to 2026
  document.getElementById("calPrev").disabled =
    (currentYear === CALENDAR_YEAR && currentMonth === 0);
  document.getElementById("calNext").disabled =
    (currentYear === CALENDAR_YEAR && currentMonth === 11);

  const first = new Date(currentYear, currentMonth, 1);
  const startDow = first.getDay(); // 0 = Sun
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const prevMonthDays = new Date(currentYear, currentMonth, 0).getDate();

  const today = todayISO();
  const cells = [];

  // Leading (previous month) blanks
  for (let i = 0; i < startDow; i++) {
    const d = prevMonthDays - startDow + 1 + i;
    cells.push({ iso: null, dayNum: d, outOfMonth: true });
  }
  // Current month
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ iso: isoFromYMD(currentYear, currentMonth, d), dayNum: d, outOfMonth: false });
  }
  // Trailing (next month) — pad to full weeks
  while (cells.length % 7 !== 0) {
    const d = cells.length - daysInMonth - startDow + 1;
    cells.push({ iso: null, dayNum: d, outOfMonth: true });
  }

  grid.innerHTML = cells.map(c => {
    if (c.outOfMonth) {
      return `<div class="cal-cell out-of-month"><span class="cal-date-num">${c.dayNum}</span></div>`;
    }
    const evts = eventsForDate(c.iso);
    const dow = dayOfWeek(c.iso);
    const isWeekend = dow === 0 || dow === 6;
    const isToday = c.iso === today;
    const hasBreak = MID_BREAKS.includes(c.iso);
    const hasVac = isInVacation(c.iso);

    const classes = [
      "cal-cell",
      isWeekend ? "weekend" : "",
      isToday ? "is-today" : "",
      hasBreak ? "has-break" : "",
      hasVac ? "has-vacation" : ""
    ].filter(Boolean).join(" ");

    // Classes collapse into ONE chip — a 5-class weekday would otherwise
    // push every official event out of the cell.
    const classCount = evts.filter(e => e.isClass).length;
    const nonClass = evts.filter(e => !e.isClass);
    const classChip = classCount
      ? `<span class="cal-chip type-class" title="${classCount} class${classCount > 1 ? "es" : ""}">🎓 ${classCount} class${classCount > 1 ? "es" : ""}</span>`
      : "";

    // Desktop: up to 3 chips + "+N more"
    const maxChips = classCount ? 2 : 3;
    const shownChips = nonClass.slice(0, maxChips);
    const moreCount = nonClass.length - shownChips.length;
    const chipsHtml = classChip + shownChips.map(e => {
      const cls = "cal-chip type-" + e.type + (e.isPersonal ? " personal" : "");
      const style = e.isPersonal && e.color ? ` style="background:${escapeHtml(e.color)}"` : "";
      return `<span class="${cls}"${style} title="${escapeHtml(e.title)}">${escapeHtml(e.title)}</span>`;
    }).join("");
    const moreHtml = moreCount > 0 ? `<span class="cal-chip-more">+${moreCount} more</span>` : "";

    // Mobile: dots (one per distinct type, max 4)
    const types = Array.from(new Set(evts.map(e => e.type))).slice(0, 4);
    const dotsHtml = types.map(t =>
      `<span class="cal-dot cal-dot-${t}"></span>`
    ).join("");

    return `
      <div class="${classes}" data-date="${c.iso}" role="button" aria-label="${c.iso} — ${evts.length} events">
        <span class="cal-date-num">${c.dayNum}</span>
        <div class="cal-chips">${chipsHtml}${moreHtml}</div>
        <div class="cal-dots">${dotsHtml}</div>
      </div>
    `;
  }).join("");

  // Today button state
  const tY = new Date().getFullYear();
  const tM = new Date().getMonth();
  document.getElementById("calTodayBtn").disabled =
    (currentYear === tY && currentMonth === tM);
}

/* ---------- Upcoming view render ---------- */
function renderUpcoming() {
  const list = document.getElementById("calUpcomingList");
  if (!list) return;

  const today = new Date();
  const startISO = toISO(today);
  const end = new Date(today);
  end.setDate(end.getDate() + 60);
  const endISO = toISO(end);

  // Collect built-in + admin events in range
  const builtIn = [...getBuiltInEventsInRange(startISO, endISO), ...adminEventsInRange(startISO, endISO)];

  // Collect personal events in range
  const personal = loadPersonalEvents()
    .filter(e => e.date >= startISO && e.date <= endISO)
    .map(e => ({ date: e.date, title: e.title, type: "personal", note: e.note, color: e.color, time: e.time, id: e.id }));

  const all = [...builtIn, ...personal].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.time && b.time) return a.time.localeCompare(b.time);
    return (TYPE_ORDER[a.type] ?? 99) - (TYPE_ORDER[b.type] ?? 99);
  });

  if (all.length === 0) {
    list.innerHTML = `<div class="cal-upcoming-empty">No events in the next 60 days. Add your own with + Add your event on any date.</div>`;
    return;
  }

  // Group by ISO week (Sunday-anchored)
  const weeks = new Map();
  for (const e of all) {
    const d = parseISO(e.date);
    const weekStart = new Date(d);
    weekStart.setDate(d.getDate() - d.getDay());
    const key = toISO(weekStart);
    if (!weeks.has(key)) weeks.set(key, []);
    weeks.get(key).push(e);
  }

  list.innerHTML = Array.from(weeks.entries()).map(([weekStart, evts]) => {
    const wsDate = parseISO(weekStart);
    const weDate = new Date(wsDate); weDate.setDate(wsDate.getDate() + 6);
    const header = `Week of ${wsDate.getDate()} ${MONTH_NAMES[wsDate.getMonth()].slice(0,3)} – ${weDate.getDate()} ${MONTH_NAMES[weDate.getMonth()].slice(0,3)}`;
    const rows = evts.map(e => {
      const d = parseISO(e.date);
      const dow = DOW_SHORT[d.getDay()];
      const style = e.type === "personal" && e.color ? ` style="background:${escapeHtml(e.color)}"` : "";
      const meta = e.time ? escapeHtml(e.time) + (e.note ? " · " + escapeHtml(e.note) : "")
                          : (e.note ? escapeHtml(e.note) : "");
      const typeLabel = e.type.charAt(0).toUpperCase() + e.type.slice(1);
      return `
        <div class="cal-upcoming-row" data-jump="${e.date}" role="button">
          <div class="cal-upcoming-date">
            <div class="cal-upcoming-date-day">${d.getDate()}</div>
            <div class="cal-upcoming-date-dow">${dow}</div>
          </div>
          <div class="cal-upcoming-info">
            <div class="cal-upcoming-title-row">${escapeHtml(e.title)}</div>
            ${meta ? `<div class="cal-upcoming-meta">${meta}</div>` : ""}
          </div>
          <span class="cal-upcoming-chip type-${e.type}"${style}>${escapeHtml(typeLabel)}</span>
        </div>
      `;
    }).join("");
    return `<div class="cal-upcoming-week">
      <div class="cal-upcoming-week-head">${escapeHtml(header)}</div>
      ${rows}
    </div>`;
  }).join("");

  // Apply type colors to chips in upcoming view via CSS class only — but the
  // .cal-upcoming-chip doesn't have type styling unless we reuse .cal-chip rules.
  // Quick inline: map each chip type → background via CSS vars.
  list.querySelectorAll(".cal-upcoming-chip").forEach(el => {
    const cls = Array.from(el.classList).find(c => c.startsWith("type-"));
    if (!cls) return;
    if (el.style.background) return; // personal already styled
    const map = {
      "type-holiday":  "var(--cal-holiday)",
      "type-exam":     "var(--cal-exam)",
      "type-deadline": "var(--cal-deadline)",
      "type-academic": "var(--cal-academic)",
      "type-event":    "var(--cal-event)",
      "type-break":    "var(--cal-break)",
      "type-festival": "var(--cal-festival)"
    };
    if (map[cls]) el.style.background = map[cls];
    if (cls === "type-deadline") el.style.color = "#111";
  });
}

/* ---------- Drawer ---------- */
function openDrawer(iso) {
  selectedDate = iso;
  editingId = null;

  const d = parseISO(iso);
  document.getElementById("calDrawerDate").textContent =
    DOW_SHORT[d.getDay()] + ", " + MONTH_NAMES[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear();

  // Sub-line (weekend / holiday / in-vacation marker)
  const sub = [];
  if (d.getDay() === 0) sub.push("Sunday");
  if (d.getDay() === 6) sub.push("Saturday");
  if (HOLIDAYS_2026.includes(iso)) sub.push("Public Holiday");
  if (MID_BREAKS.includes(iso)) sub.push("Mid Break");
  if (isInVacation(iso)) sub.push("Vacation");
  document.getElementById("calDrawerSub").textContent = sub.join(" · ");

  renderDrawerEvents();

  // Reset form
  resetAddForm();
  document.getElementById("calAddForm").hidden = true;
  document.getElementById("calAddBtn").hidden = false;

  document.getElementById("calDrawerBackdrop").hidden = false;
  document.getElementById("calDrawer").hidden = false;
}

function closeDrawer() {
  selectedDate = null;
  editingId = null;
  document.getElementById("calDrawerBackdrop").hidden = true;
  document.getElementById("calDrawer").hidden = true;
}

function renderDrawerEvents() {
  if (!selectedDate) return;
  const host = document.getElementById("calDrawerEvents");
  const evts = eventsForDate(selectedDate);

  if (evts.length === 0) {
    host.innerHTML = `<div class="cal-drawer-empty">Nothing on this date yet. Tap + to add your own event.</div>`;
    return;
  }

  host.innerHTML = evts.map(e => {
    const stripeColor = e.isPersonal && e.color
      ? e.color
      : `var(--cal-${e.type})`;
    const actions = e.isPersonal
      ? `<div class="cal-drawer-event-actions">
           <button class="cal-icon-btn" data-edit="${escapeHtml(e.id)}" title="Edit" aria-label="Edit">✏️</button>
           <button class="cal-icon-btn danger" data-delete="${escapeHtml(e.id)}" title="Delete" aria-label="Delete">🗑</button>
         </div>`
      : e.isClass
      ? `<div class="cal-drawer-event-actions">
           <a class="cal-icon-btn" href="study/timetable.html" title="From your timetable" aria-label="Open your timetable">🎓</a>
         </div>`
      : `<div class="cal-drawer-event-actions">
           <button class="cal-icon-btn" disabled title="Official calendar — read-only">🔒</button>
         </div>`;
    const timeStr = e.time ? `<strong>${escapeHtml(e.time)}</strong> · ` : "";
    const noteStr = e.note ? `<div class="cal-drawer-event-note">${timeStr}${escapeHtml(e.note)}</div>`
                           : (e.time ? `<div class="cal-drawer-event-note">${timeStr}</div>` : "");
    return `
      <div class="cal-drawer-event ${e.isPersonal ? "personal" : ""}">
        <div class="cal-drawer-event-stripe" style="background:${stripeColor}"></div>
        <div class="cal-drawer-event-body">
          <div class="cal-drawer-event-title">${escapeHtml(e.title)}</div>
          ${noteStr}
        </div>
        ${actions}
      </div>
    `;
  }).join("");
}

/* ---------- Add / edit form ---------- */
function resetAddForm() {
  document.getElementById("calEvtTitle").value = "";
  document.getElementById("calEvtNote").value = "";
  document.getElementById("calEvtTime").value = "";
  selectedColor = "#d4704a";
  document.querySelectorAll("#calColorPicker .cal-swatch").forEach(s => {
    s.classList.toggle("active", s.dataset.color === selectedColor);
  });
}

function beginEdit(id) {
  const evt = loadPersonalEvents().find(e => e.id === id);
  if (!evt) return;
  editingId = id;
  document.getElementById("calEvtTitle").value = evt.title || "";
  document.getElementById("calEvtNote").value = evt.note || "";
  document.getElementById("calEvtTime").value = evt.time || "";
  selectedColor = evt.color || "#d4704a";
  document.querySelectorAll("#calColorPicker .cal-swatch").forEach(s => {
    s.classList.toggle("active", s.dataset.color === selectedColor);
  });
  document.getElementById("calAddForm").hidden = false;
  document.getElementById("calAddBtn").hidden = true;
  document.getElementById("calEvtTitle").focus();
}

function submitForm() {
  const title = document.getElementById("calEvtTitle").value.trim();
  if (!title) {
    showToast("Add a title first.", "error");
    return;
  }
  const note = document.getElementById("calEvtNote").value.trim();
  const time = document.getElementById("calEvtTime").value;
  const color = selectedColor;

  const evt = {
    id: editingId || newEventId(),
    date: selectedDate,
    title: title.slice(0, 80),
    note: note.slice(0, 200),
    time: time || "",
    color,
    createdAt: Date.now()
  };
  upsertPersonalEvent(evt);

  showToast(editingId ? "Event updated." : "Event saved.", "success");
  editingId = null;
  resetAddForm();
  document.getElementById("calAddForm").hidden = true;
  document.getElementById("calAddBtn").hidden = false;

  renderDrawerEvents();
  if (currentView === "month") renderMonth();
  else renderUpcoming();
}

/* ---------- iCal export (.ics for Google/Apple Calendar) ---------- */
function icsEscape(s) {
  return String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/**
 * Recurring VEVENTs for the student's weekly classes.
 * Walks the term day by day: the first date a block occurs seeds the series,
 * every later teaching date is dropped (RRULE covers it), and every date the
 * class does NOT run becomes an EXDATE. That way holidays, mid break and the
 * Nov 16 / 23 "Friday schedule" swaps all come out right without duplicating
 * the calendar rules here.
 */
function classVEvents(stamp) {
  if (!ttStore || !ttBlocksFor) return [];
  const out = [];
  const ICS_DAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

  const start = new Date(TT_TERM_START + "T12:00:00");
  const end = new Date(TT_TERM_END + "T12:00:00");

  // date → Set of "code|start" occurring that day
  const byDate = new Map();
  const seriesDates = new Map(); // key → sorted list of ISO dates

  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const iso = d.getFullYear() + "-" +
      String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0");
    let blocks;
    try { blocks = ttBlocksFor(iso, ttStore); } catch { blocks = []; }
    const keys = new Set();
    for (const b of blocks) {
      const key = `${b.code}|${b.start}|${b.end}|${b.room || ""}`;
      keys.add(key);
      if (!seriesDates.has(key)) seriesDates.set(key, []);
      seriesDates.get(key).push(iso);
    }
    byDate.set(iso, keys);
  }

  let n = 0;
  for (const [key, dates] of seriesDates) {
    if (!dates.length) continue;
    const [code, hhmm, endHm, room] = key.split("|");
    const first = dates[0];
    const firstDow = new Date(first + "T12:00:00").getDay();

    // Every same-weekday date in the term where this class does NOT run.
    const exdates = [];
    for (let d = new Date(first + "T12:00:00"); d <= end; d.setDate(d.getDate() + 7)) {
      const iso = d.getFullYear() + "-" +
        String(d.getMonth() + 1).padStart(2, "0") + "-" +
        String(d.getDate()).padStart(2, "0");
      if (!(byDate.get(iso) || new Set()).has(key)) exdates.push(iso);
    }
    // Dates the class runs on a *different* weekday (schedule swaps) get their
    // own single-occurrence events.
    const offCycle = dates.filter(iso => new Date(iso + "T12:00:00").getDay() !== firstDow);

    const dayStamp = first.replace(/-/g, "");
    const hm = hhmm.replace(":", "") + "00";
    const endStamp = endHm.replace(":", "") + "00";

    lineVEvent(out, {
      uid: `tt-${code}-${hhmm}-${n++}@iitmandiforum`,
      stamp,
      dtstart: `${dayStamp}T${hm}`,
      dtend: `${dayStamp}T${endStamp}`,
      rrule: `FREQ=WEEKLY;BYDAY=${ICS_DAY[firstDow]};UNTIL=${TT_TERM_END.replace(/-/g, "")}T235900`,
      exdates: exdates.map(iso => `${iso.replace(/-/g, "")}T${hm}`),
      summary: code,
      description: room ? `Room ${room}` : "",
    });

    for (const iso of offCycle) {
      const ds = iso.replace(/-/g, "");
      lineVEvent(out, {
        uid: `tt-${code}-${ds}-${n++}@iitmandiforum`,
        stamp,
        dtstart: `${ds}T${hm}`,
        dtend: `${ds}T${endStamp}`,
        summary: code,
        description: room ? `Room ${room}` : "",
      });
    }
  }
  return out;
}

function lineVEvent(out, e) {
  out.push("BEGIN:VEVENT");
  out.push(`UID:${e.uid}`);
  out.push(`DTSTAMP:${e.stamp}`);
  out.push(`DTSTART:${e.dtstart}`);
  out.push(`DTEND:${e.dtend}`);
  if (e.rrule) out.push(`RRULE:${e.rrule}`);
  if (e.exdates && e.exdates.length) {
    // Chunked so no single line grows unreasonably long.
    for (let i = 0; i < e.exdates.length; i += 10) {
      out.push(`EXDATE:${e.exdates.slice(i, i + 10).join(",")}`);
    }
  }
  out.push(`SUMMARY:${icsEscape(e.summary)}`);
  if (e.description) out.push(`DESCRIPTION:${icsEscape(e.description)}`);
  out.push("BEGIN:VALARM");
  out.push("ACTION:DISPLAY");
  out.push(`DESCRIPTION:${icsEscape(e.summary)}`);
  out.push("TRIGGER:-PT10M");
  out.push("END:VALARM");
  out.push("END:VEVENT");
}

function exportICS() {
  const startISO = CALENDAR_YEAR + "-01-01";
  const endISO = CALENDAR_YEAR + "-12-31";
  const builtIn = [...getBuiltInEventsInRange(startISO, endISO), ...adminEventsInRange(startISO, endISO)];
  const personal = loadPersonalEvents().map(e => ({
    date: e.date, title: e.title, note: e.note, time: e.time, type: "personal", id: e.id
  }));
  const all = [...builtIn, ...personal];
  if (!all.length && !ttStore) { showToast("Nothing to export yet.", "error"); return; }

  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//IIT Mandi Campus//Calendar//EN",
    "CALSCALE:GREGORIAN"
  ];
  all.forEach((e, i) => {
    const day = e.date.replace(/-/g, "");
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${e.id || "builtin-" + i}-${day}@iitmandiforum`);
    lines.push(`DTSTAMP:${stamp}`);
    if (e.time) {
      const hm = e.time.replace(":", "");
      lines.push(`DTSTART:${day}T${hm}00`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${day}`);
    }
    lines.push(`SUMMARY:${icsEscape((e.type !== "personal" ? "[IIT Mandi] " : "") + e.title)}`);
    if (e.note) lines.push(`DESCRIPTION:${icsEscape(e.note)}`);
    // Phone-side alarm: 1 day before exams/deadlines, 1 hour before everything else
    lines.push("BEGIN:VALARM");
    lines.push("ACTION:DISPLAY");
    lines.push(`DESCRIPTION:${icsEscape(e.title)}`);
    lines.push(`TRIGGER:${e.type === "exam" || e.type === "deadline" ? "-P1D" : "-PT1H"}`);
    lines.push("END:VALARM");
    lines.push("END:VEVENT");
  });

  // Weekly classes: one recurring VEVENT each, ending on the last teaching day,
  // with every holiday / break / vacation day excluded so an imported calendar
  // doesn't claim you have a lecture on Diwali.
  lines.push(...classVEvents(stamp));

  lines.push("END:VCALENDAR");

  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `iit-mandi-calendar-${CALENDAR_YEAR}.ics`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast("📲 Calendar exported! Open the file to add it to your phone calendar.");
}

/* ---------- Upcoming-deadline reminders (checked on every visit, deduped) ---------- */
function checkUpcomingReminders() {
  try {
    const today = new Date();
    const startISO = toISO(today);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const endISO = toISO(tomorrow);

    const builtIn = [...getBuiltInEventsInRange(startISO, endISO), ...adminEventsInRange(startISO, endISO)]
      .filter(e => e.type === "exam" || e.type === "deadline");
    const personal = loadPersonalEvents()
      .filter(e => e.date >= startISO && e.date <= endISO)
      .map(e => ({ ...e, type: "personal" }));

    const notified = JSON.parse(localStorage.getItem("cal_notified_events") || "[]");
    [...builtIn, ...personal].forEach((e, i) => {
      const key = (e.id || "b" + i) + "_" + e.date;
      if (notified.includes(key)) return;
      notified.push(key);
      const when = e.date === startISO ? "today" : "tomorrow";
      showToast(`📅 ${e.title} is ${when}${e.time ? " at " + e.time : ""}!`);
      if (shouldNotify("tool")) {
        fireWithSW(`📅 ${e.title} — ${when}!`, {
          body: e.note || (e.time ? `At ${e.time}` : "Check your calendar"),
          icon: "/icon.svg",
          badge: "/icon.svg",
          tag: "cal-remind-" + key,
          data: { url: "/calendar.html" },
        });
      }
    });
    localStorage.setItem("cal_notified_events", JSON.stringify(notified.slice(-100)));
  } catch (_) {}
}

/* ---------- View switching ---------- */
function switchView(v) {
  currentView = v;
  document.querySelectorAll(".cal-view-btn").forEach(b => {
    const active = b.dataset.view === v;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.getElementById("calMonthView").hidden = (v !== "month");
  document.getElementById("calUpcomingView").hidden = (v !== "upcoming");
  if (v === "month") renderMonth();
  else renderUpcoming();
}

function jumpToToday() {
  const now = new Date();
  currentYear = now.getFullYear();
  currentMonth = now.getMonth();
  // Clamp to 2026 if out of range
  if (currentYear !== CALENDAR_YEAR) {
    currentYear = CALENDAR_YEAR;
    currentMonth = 0;
  }
  switchView("month");
}

function jumpToDate(iso) {
  const d = parseISO(iso);
  currentYear = d.getFullYear();
  currentMonth = d.getMonth();
  if (currentYear !== CALENDAR_YEAR) {
    currentYear = CALENDAR_YEAR;
    currentMonth = 0;
  }
  switchView("month");
  openDrawer(iso);
}

/* ---------- Swipe (mobile) ---------- */
let swipeDidNavigate = false; // set true when a swipe changed the month, used to suppress the trailing click

function wireSwipe() {
  const area = document.getElementById("calMonthView");
  if (!area) return;
  let startX = 0, startY = 0, startT = 0;
  let active = false;

  area.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) { active = false; return; }
    // Don't swipe when drawer is open.
    if (!document.getElementById("calDrawer").hidden) { active = false; return; }
    active = true;
    swipeDidNavigate = false;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    startT = Date.now();
  }, { passive: true });

  area.addEventListener("touchmove", (e) => {
    if (!active) return;
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;
    // Once movement is clearly horizontal, lock it in and stop browser scroll reset.
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      const grid = document.getElementById("calGrid");
      if (grid) grid.style.transform = `translateX(${Math.max(-100, Math.min(100, dx / 2))}px)`;
    }
  }, { passive: true });

  area.addEventListener("touchend", (e) => {
    const grid = document.getElementById("calGrid");
    if (grid) grid.style.transform = "";
    if (!active) return;
    active = false;
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    const dt = Date.now() - startT;
    // Horizontal swipe: distance > 50px, mostly horizontal, not a slow drag.
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3 && dt < 600) {
      swipeDidNavigate = true;
      if (dx < 0) goNext(dx);
      else goPrev(dx);
      // Clear the flag after the click would have fired.
      setTimeout(() => { swipeDidNavigate = false; }, 350);
    }
  });

  area.addEventListener("touchcancel", () => {
    const grid = document.getElementById("calGrid");
    if (grid) grid.style.transform = "";
    active = false;
  });
}

function animateMonthChange(direction) {
  const grid = document.getElementById("calGrid");
  if (!grid) return;
  const offscreen = direction === "next" ? "-24px" : "24px";
  grid.style.transition = "opacity 0.15s ease, transform 0.15s ease";
  grid.style.opacity = "0";
  grid.style.transform = `translateX(${offscreen})`;
  setTimeout(() => {
    grid.style.transition = "";
    grid.style.transform = "";
    grid.style.opacity = "";
  }, 160);
}

function goPrev(_fromSwipeDx) {
  if (currentYear === CALENDAR_YEAR && currentMonth === 0) return;
  currentMonth--;
  if (currentMonth < 0) { currentMonth = 11; currentYear--; }
  animateMonthChange("prev");
  renderMonth();
}
function goNext(_fromSwipeDx) {
  if (currentYear === CALENDAR_YEAR && currentMonth === 11) return;
  currentMonth++;
  if (currentMonth > 11) { currentMonth = 0; currentYear++; }
  animateMonthChange("next");
  renderMonth();
}

/* ---------- Event wiring (global delegation) ---------- */
function wireEvents() {
  document.getElementById("calPrev").addEventListener("click", goPrev);
  document.getElementById("calNext").addEventListener("click", goNext);
  document.getElementById("calTodayBtn").addEventListener("click", jumpToToday);
  document.querySelectorAll(".cal-view-btn").forEach(b => {
    b.addEventListener("click", () => switchView(b.dataset.view));
  });

  document.getElementById("calDrawerClose").addEventListener("click", closeDrawer);
  document.getElementById("calDrawerBackdrop").addEventListener("click", closeDrawer);

  document.getElementById("calAddBtn").addEventListener("click", () => {
    document.getElementById("calAddForm").hidden = false;
    document.getElementById("calAddBtn").hidden = true;
    document.getElementById("calEvtTitle").focus();
    editingId = null;
    resetAddForm();
  });
  document.getElementById("calCancelBtn").addEventListener("click", () => {
    document.getElementById("calAddForm").hidden = true;
    document.getElementById("calAddBtn").hidden = false;
    editingId = null;
    resetAddForm();
  });
  document.getElementById("calAddForm").addEventListener("submit", (e) => {
    e.preventDefault();
    submitForm();
  });

  document.querySelectorAll("#calColorPicker .cal-swatch").forEach(s => {
    s.addEventListener("click", () => {
      selectedColor = s.dataset.color;
      document.querySelectorAll("#calColorPicker .cal-swatch").forEach(x => {
        x.classList.toggle("active", x === s);
      });
    });
  });

  // Delegate cell clicks + drawer actions + upcoming rows
  document.addEventListener("click", (e) => {
    const cell = e.target.closest(".cal-cell[data-date]");
    if (cell) {
      // Suppress the click that follows a horizontal swipe.
      if (swipeDidNavigate) { swipeDidNavigate = false; return; }
      openDrawer(cell.dataset.date);
      return;
    }
    const edit = e.target.closest("[data-edit]");
    if (edit) {
      beginEdit(edit.dataset.edit);
      return;
    }
    const del = e.target.closest("[data-delete]");
    if (del) {
      if (confirm("Delete this event?")) {
        deletePersonalEvent(del.dataset.delete);
        renderDrawerEvents();
        if (currentView === "month") renderMonth();
        else renderUpcoming();
        showToast("Event deleted.", "info");
      }
      return;
    }
    const jump = e.target.closest("[data-jump]");
    if (jump) {
      jumpToDate(jump.dataset.jump);
      return;
    }
  });

  // ESC closes drawer
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.getElementById("calDrawer").hidden) {
      closeDrawer();
    }
  });

  wireSwipe();
}

/* ---------- Boot ---------- */
function boot() {
  const now = new Date();
  // Anchor to today if we're inside 2026; otherwise open Jan 2026.
  if (now.getFullYear() === CALENDAR_YEAR) {
    currentYear = CALENDAR_YEAR;
    currentMonth = now.getMonth();
  } else {
    currentYear = CALENDAR_YEAR;
    currentMonth = 0;
  }
  wireEvents();
  document.getElementById("calExportBtn")?.addEventListener("click", exportICS);
  resetAddForm();
  switchView("month");
  loadAdminExtras().then(() => {
    if (adminExtras.length) {
      if (currentView === "month") renderMonth();
      else renderUpcoming();
    }
    checkUpcomingReminders();
  });

  // Pull in the student's timetable, then re-render so classes appear.
  loadTimetable().then(ok => {
    if (!ok) return;
    const btn = document.getElementById("calClassesBtn");
    if (btn) {
      btn.hidden = false;
      syncClassesBtn(btn);
      btn.addEventListener("click", () => {
        localStorage.setItem(SHOW_CLASSES_KEY, showClasses() ? "0" : "1");
        syncClassesBtn(btn);
        if (currentView === "month") renderMonth(); else renderUpcoming();
        if (selectedDate) renderDrawerEvents();
      });
    }
    if (currentView === "month") renderMonth(); else renderUpcoming();
  });
}

function syncClassesBtn(btn) {
  const on = showClasses();
  btn.textContent = on ? "🎓 Classes on" : "🎓 Classes off";
  btn.setAttribute("aria-pressed", String(on));
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}
