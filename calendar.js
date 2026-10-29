/* =============================================================
   calendar.js — Academic Calendar (2026 + 2027)
   Month grid + agenda + "now" summary + personal events (localStorage).
   Zero Firestore writes. Official data is static (calendar-data.js);
   personal events are per-device (localStorage).
   ============================================================= */

import {
  CALENDAR_YEARS,
  HOLIDAYS,
  MID_BREAKS,
  SEMESTERS,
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
const FILTER_KEY = "iitmandi_cal_filter";
const SHOW_CLASSES_KEY = "iitmandi_cal_show_classes";
const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const MONTH_SHORT = MONTH_NAMES.map(m => m.slice(0, 3));
const DOW_SHORT = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const DOW_LONG = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const MIN_YEAR = CALENDAR_YEARS[0];
const MAX_YEAR = CALENDAR_YEARS[CALENDAR_YEARS.length - 1];
const RANGE_START = MIN_YEAR + "-01-01";
const RANGE_END = MAX_YEAR + "-12-31";
const TYPE_ORDER = { class: 0, exam: 1, deadline: 2, academic: 3, event: 4, holiday: 5, festival: 6, break: 7, personal: 8 };
const TYPE_LABEL = {
  exam: "Exam", holiday: "Holiday", festival: "Holiday", deadline: "Deadline",
  academic: "Academic", event: "Event", break: "Break", personal: "Your event", class: "Class"
};
const FILTERS = [
  { id: "all",      label: "All" },
  { id: "exam",     label: "Exams",     types: ["exam"] },
  { id: "holiday",  label: "Holidays",  types: ["holiday", "festival"] },
  { id: "deadline", label: "Deadlines", types: ["deadline"] },
  { id: "event",    label: "Fests & events", types: ["event"] },
  { id: "break",    label: "Breaks",    types: ["break"] },
  { id: "academic", label: "Academic",  types: ["academic"] },
  { id: "mine",     label: "Mine",      types: ["personal", "class"] }
];
const REDUCED_MOTION = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* One stroke icon set (24-unit grid, drawn at 20px, currentColor). */
const svg = (d, extra = "") =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;
const ICONS = {
  chevL:    svg('<path d="M15 6l-6 6 6 6"/>'),
  chevR:    svg('<path d="M9 6l6 6-6 6"/>'),
  more:     svg('<circle cx="5.5" cy="12" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/><circle cx="18.5" cy="12" r="1.1" fill="currentColor"/>'),
  plus:     svg('<path d="M12 5v14M5 12h14"/>'),
  close:    svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  download: svg('<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>'),
  cap:      svg('<path d="M3 9.5L12 5l9 4.5-9 4.5-9-4.5z"/><path d="M7 11.5v4c0 1.4 2.2 2.5 5 2.5s5-1.1 5-2.5v-4"/>'),
  doc:      svg('<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20V3.5z"/><path d="M14 3.5V8h4M9.5 12.5h5M9.5 16h5"/>'),
  edit:     svg('<path d="M4.5 19.5l1-4L16 5a1.4 1.4 0 0 1 2 0l1 1a1.4 1.4 0 0 1 0 2L8.5 18.5l-4 1z"/>'),
  trash:    svg('<path d="M5 7h14M10 7V5h4v2M7 7l1 12.5h8L17 7"/>'),
  link:     svg('<path d="M14 5h5v5M19 5l-8 8M17 14v5H5V7h5"/>')
};

/* ---------- Module state ---------- */
let currentYear  = MIN_YEAR;
let currentMonth = 0;        // 0-indexed; set to today in boot()
let currentView  = "month";  // "month" | "upcoming"
let selectedDate = null;     // ISO string when the day sheet is open
let editingId    = null;     // personal event id being edited
let selectedColor = "#d4704a";
let activeFilter = "all";

/* ---------- Storage helpers (every access guarded) ---------- */
function lsGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function lsSet(key, value) {
  try { localStorage.setItem(key, value); } catch {}
}

function loadPersonalEvents() {
  try {
    const raw = lsGet(LS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}
function savePersonalEvents(arr) {
  lsSet(LS_KEY, JSON.stringify(arr));
}
function upsertPersonalEvent(evt) {
  const all = loadPersonalEvents();
  const i = all.findIndex(e => e.id === evt.id);
  if (i >= 0) all[i] = evt; else all.push(evt);
  savePersonalEvents(all);
}
function deletePersonalEvent(id) {
  savePersonalEvents(loadPersonalEvents().filter(e => e.id !== id));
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
function addDaysISO(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}
function daysBetween(fromISO, toISO_) {
  return Math.round((parseISO(toISO_) - parseISO(fromISO)) / 86400000);
}
function dayOfWeek(iso) {
  return parseISO(iso).getDay();
}
function isInVacation(iso) {
  return Object.values(VACATIONS).some(v => iso >= v.start && iso <= v.end);
}
function clampISO(iso) {
  return iso < RANGE_START ? RANGE_START : iso > RANGE_END ? RANGE_END : iso;
}
/** "Sat, 28 Nov" */
function fmtShort(iso) {
  const d = parseISO(iso);
  return DOW_SHORT[d.getDay()] + ", " + d.getDate() + " " + MONTH_SHORT[d.getMonth()];
}
/** "28 Nov" */
function fmtDayMonth(iso) {
  const d = parseISO(iso);
  return d.getDate() + " " + MONTH_SHORT[d.getMonth()];
}
/** "28 Nov – 5 Dec" (year only when the range crosses one) */
function fmtRange(a, b) {
  if (a.slice(0, 4) !== b.slice(0, 4)) return fmtDayMonth(a) + " " + a.slice(0, 4) + " – " + fmtDayMonth(b) + " " + b.slice(0, 4);
  return fmtDayMonth(a) + " – " + fmtDayMonth(b);
}
/** Relative label for a date seen from today. */
function relLabel(iso, today = todayISO()) {
  const n = daysBetween(today, iso);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n === -1) return "Yesterday";
  if (n < 0) return -n + " days ago";
  if (n < 14) return "In " + n + " days";
  if (n < 63) return "In " + Math.round(n / 7) + " weeks";
  return "In " + Math.round(n / 30.4) + " months";
}

/* ---------- Filters ---------- */
function filterDef(id = activeFilter) {
  return FILTERS.find(f => f.id === id) || FILTERS[0];
}
function passes(e) {
  const f = filterDef();
  return !f.types || f.types.includes(e.type);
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
   Loaded on demand the same way home.js pulls in calendar-data. Until it
   resolves — and for students who never set a timetable up — the calendar
   simply shows the official dates. */
let ttStore = null;      // loaded student timetable, or null
let ttBlocksFor = null;  // blocksForDate(iso, store)
let TT_TERM_START = "2026-08-03";
let TT_TERM_END = "2026-11-26";

function showClasses() {
  return lsGet(SHOW_CLASSES_KEY) !== "0";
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

/* ---------- Merged events for a date (classes + built-in + admin + personal) ---------- */
function eventsForDate(iso) {
  const builtIn = [...classEventsForDate(iso), ...getBuiltInEventsForDate(iso), ...adminEventsForDate(iso)];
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

/** Every event in [from, to] as list rows (built-in ranges appear once). */
function listEventsInRange(from, to) {
  const builtIn = [...getBuiltInEventsInRange(from, to), ...adminEventsInRange(from, to)];
  const personal = loadPersonalEvents()
    .filter(e => e.date >= from && e.date <= to)
    .map(e => ({ date: e.date, title: e.title, type: "personal", note: e.note, color: e.color, time: e.time, id: e.id }));
  return [...builtIn, ...personal]
    .filter(passes)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      if (a.time && b.time) return a.time.localeCompare(b.time);
      return (TYPE_ORDER[a.type] ?? 99) - (TYPE_ORDER[b.type] ?? 99);
    });
}

/* ---------- Spans (soft band behind multi-day periods) ---------- */
function bandKey(iso, evts) {
  if (evts.some(e => e.type === "exam") && passesType("exam")) return "exam";
  if ((MID_BREAKS.includes(iso) || evts.some(e => e.title === "Mid Break")) && passesType("break")) return "break";
  if (evts.some(e => e.type === "event") && passesType("event")) return "event";
  if ((isInVacation(iso) || evts.some(e => /^Vacation/.test(e.title))) && passesType("break")) return "vac";
  return "";
}
function passesType(type) {
  const f = filterDef();
  return !f.types || f.types.includes(type);
}

/* ---------- Header ---------- */
function renderHeader() {
  const agenda = currentView === "upcoming";
  document.getElementById("calMonthTitle").innerHTML = agenda
    ? `Agenda<span class="y">${MIN_YEAR}–${String(MAX_YEAR).slice(2)}</span>`
    : `${MONTH_NAMES[currentMonth]}<span class="y">${currentYear}</span>`;
  document.getElementById("calPrev").hidden = agenda;
  document.getElementById("calNext").hidden = agenda;

  document.getElementById("calPrev").disabled = (currentYear === MIN_YEAR && currentMonth === 0);
  document.getElementById("calNext").disabled = (currentYear === MAX_YEAR && currentMonth === 11);

  const now = new Date();
  const todayInRange = CALENDAR_YEARS.includes(now.getFullYear());
  const onTodayMonth = currentYear === now.getFullYear() && currentMonth === now.getMonth();
  document.getElementById("calTodayBtn").hidden = !todayInRange || (onTodayMonth && currentView === "month");

  document.querySelectorAll("#calYearSeg .cal-seg-btn").forEach(b => {
    const on = Number(b.dataset.year) === currentYear;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
}

/* ---------- Filters bar ---------- */
function renderFilters() {
  const host = document.getElementById("calFilters");
  host.innerHTML = FILTERS.map(f => {
    const dot = f.types ? `<i class="t-${f.id === "mine" ? "personal" : f.types[0]}"></i>` : "";
    const on = f.id === activeFilter;
    return `<button type="button" class="cal-chip${on ? " on" : ""}" data-filter="${f.id}" aria-pressed="${on}">${dot}${escapeHtml(f.label)}</button>`;
  }).join("");
}

/* ---------- Month view ---------- */
function renderMonth() {
  const grid = document.getElementById("calGrid");
  if (!grid) return;
  renderHeader();

  const first = new Date(currentYear, currentMonth, 1);
  const startDow = first.getDay();
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const today = todayISO();

  // Events + span keys for every day of the month (computed once).
  const days = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = isoFromYMD(currentYear, currentMonth, d);
    const evts = eventsForDate(iso);
    days.push({ iso, d, evts, band: bandKey(iso, evts) });
  }

  const cells = [];
  for (let i = 0; i < startDow; i++) cells.push(`<div class="cal-cell blank" aria-hidden="true"></div>`);

  days.forEach((day, i) => {
    const { iso, d, evts, band } = day;
    const dow = (startDow + i) % 7;
    const shown = evts.filter(passes);
    const cls = ["cal-cell"];
    if (dow === 0 || dow === 6) cls.push("weekend");
    if (HOLIDAYS.includes(iso)) cls.push("holiday");
    if (iso === today) cls.push("is-today");
    else if (iso < today) cls.push("past");
    if (iso === selectedDate) cls.push("is-selected");

    let bandAttr = "";
    if (band) {
      const prev = days[i - 1], next = days[i + 1];
      if (!prev || prev.band !== band || dow === 0) cls.push("band-start");
      if (!next || next.band !== band || dow === 6) cls.push("band-end");
      bandAttr = ` data-band="${band}"`;
    }

    // Phone: one dot per distinct type (max 3). Desktop: up to 3 tags.
    const types = [...new Set(shown.map(e => e.type))].slice(0, 3);
    const dots = types.map(t => `<span class="cal-dot t-${t}"></span>`).join("");

    const classCount = shown.filter(e => e.isClass).length;
    const nonClass = shown.filter(e => !e.isClass);
    const maxTags = classCount ? 2 : 3;
    const tags = nonClass.slice(0, maxTags).map(e => {
      const style = e.isPersonal && e.color ? ` style="--c:${escapeHtml(e.color)}"` : "";
      return `<span class="cal-tag t-${e.type}"${style}>${escapeHtml(e.title)}</span>`;
    });
    if (classCount) tags.unshift(`<span class="cal-tag t-class">${classCount} class${classCount > 1 ? "es" : ""}</span>`);
    const more = nonClass.length - Math.min(nonClass.length, maxTags);

    const dateLabel = DOW_LONG[dow] + ", " + d + " " + MONTH_NAMES[currentMonth] + " " + currentYear;
    const evLabel = shown.length ? " — " + shown.slice(0, 3).map(e => e.title).join(", ") + (shown.length > 3 ? ", and more" : "") : "";

    cells.push(
      `<button type="button" class="${cls.join(" ")}"${bandAttr} data-date="${iso}" role="gridcell" aria-label="${escapeHtml(dateLabel + evLabel)}">` +
        `<span class="cal-num">${d}</span>` +
        `<span class="cal-dots">${dots}</span>` +
        `<span class="cal-chips">${tags.join("")}${more > 0 ? `<span class="cal-tag-more">+${more} more</span>` : ""}</span>` +
      `</button>`
    );
  });
  while (cells.length % 7 !== 0) cells.push(`<div class="cal-cell blank" aria-hidden="true"></div>`);

  grid.innerHTML = cells.join("");
  renderMonthList();
}

/* ---------- Event row (month list + agenda) ---------- */
function rowHTML(e, today, sameDayAsPrev) {
  const s = e.start || e.date;
  const end = e.end || e.date;
  const d = parseISO(e.date);
  const style = e.type === "personal" && e.color ? ` style="--c:${escapeHtml(e.color)}"` : "";
  const meta = [];
  if (end !== s) meta.push(fmtRange(s, end));
  if (e.time) meta.push(escapeHtml(e.time));
  if (e.note) meta.push(escapeHtml(e.note));
  const ongoing = s < today && end >= today;
  const rel = ongoing ? "Ongoing" : relLabel(e.date, today);
  const soon = ongoing || (e.date >= today && daysBetween(today, e.date) <= 1);
  const past = end < today;
  const cls = ["cal-row"];
  if (past) cls.push("is-past");
  if (e.date === today) cls.push("is-today");
  if (sameDayAsPrev) cls.push("same-day");
  return `
    <button type="button" class="${cls.join(" ")}" data-jump="${e.date}">
      <span class="cal-row-date"><span class="cal-row-day">${d.getDate()}</span><span class="cal-row-dow">${DOW_SHORT[d.getDay()]}</span></span>
      <span class="cal-bar t-${e.type}"${style}></span>
      <span class="cal-row-main">
        <span class="cal-row-title">${escapeHtml(e.title)}</span>
        ${meta.length ? `<span class="cal-row-meta">${meta.join(" · ")}</span>` : ""}
      </span>
      <span class="cal-row-rel${soon ? " soon" : ""}">${past ? "" : rel}</span>
    </button>`;
}

function rowsHTML(list, today) {
  return list.map((e, i) => rowHTML(e, today, i > 0 && list[i - 1].date === e.date)).join("");
}

/* ---------- "This month" list ---------- */
function renderMonthList() {
  const host = document.getElementById("calMonthAgenda");
  const head = document.getElementById("calMonthListHead");
  if (!host) return;
  const from = isoFromYMD(currentYear, currentMonth, 1);
  const to = isoFromYMD(currentYear, currentMonth, new Date(currentYear, currentMonth + 1, 0).getDate());
  const list = listEventsInRange(from, to);
  const f = filterDef();
  head.textContent = (f.types ? f.label : "Events") + " in " + MONTH_NAMES[currentMonth];
  host.innerHTML = list.length
    ? rowsHTML(list, todayISO())
    : `<div class="cal-empty">${f.types ? "No " + escapeHtml(f.label.toLowerCase()) + " this month." : "Nothing scheduled this month."}</div>`;
}

/* ---------- Agenda view: today → end of the published calendar ---------- */
function renderUpcoming() {
  renderHeader();
  const list = document.getElementById("calUpcomingList");
  if (!list) return;
  const today = todayISO();
  const from = clampISO(today);
  const all = listEventsInRange(from, RANGE_END);

  if (!all.length) {
    list.innerHTML = `<div class="cal-empty">Nothing left on the published calendar${activeFilter !== "all" ? " for this filter" : ""}.</div>`;
    return;
  }

  const groups = new Map();
  for (const e of all) {
    const key = e.date.slice(0, 7);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  list.innerHTML = Array.from(groups.entries()).map(([ym, evts]) => {
    const [y, m] = ym.split("-").map(Number);
    return `<h3 class="cal-agenda-month" data-ym="${ym}">${MONTH_NAMES[m - 1]}<span>${y}</span></h3>${rowsHTML(evts, today)}`;
  }).join("") +
  `<div class="cal-agenda-end">End of the published calendar (${MAX_YEAR}). Source: <a href="https://academics.iitmandi.ac.in/calendar" target="_blank" rel="noopener">academics.iitmandi.ac.in</a></div>`;
}

/* ---------- "Now" summary ---------- */
function renderNow() {
  const host = document.getElementById("calNow");
  if (!host) return;
  const today = todayISO();
  if (today > RANGE_END) { host.innerHTML = ""; return; }

  const sem = SEMESTERS.find(s => today >= s.start && today <= s.examsEnd);
  let eyebrow, phase, left = "", progress = null, ends = null;

  if (sem && today <= sem.lastTeaching) {
    const week = Math.floor(daysBetween(sem.start, today) / 7) + 1;
    const toGo = daysBetween(today, sem.lastTeaching);
    eyebrow = sem.name;
    phase = "Week " + week;
    left = toGo === 0 ? "<b>Last day</b> of teaching" : `<b>${toGo}</b> day${toGo === 1 ? "" : "s"} to last class`;
    progress = daysBetween(sem.start, today) / Math.max(1, daysBetween(sem.start, sem.lastTeaching));
    ends = [fmtDayMonth(sem.start), fmtDayMonth(sem.lastTeaching)];
  } else if (sem) {
    const toGo = daysBetween(today, sem.examsEnd);
    eyebrow = sem.name;
    phase = "End-semester exams";
    left = toGo === 0 ? "<b>Last</b> exam day" : `<b>${toGo}</b> day${toGo === 1 ? "" : "s"} left`;
    progress = daysBetween(sem.lastTeaching, today) / Math.max(1, daysBetween(sem.lastTeaching, sem.examsEnd));
    ends = [fmtDayMonth(addDaysISO(sem.lastTeaching, 1)), fmtDayMonth(sem.examsEnd)];
  } else {
    const next = SEMESTERS.find(s => s.start > today);
    eyebrow = "Between terms";
    phase = next ? next.name.replace(/ \d{4}$/, "") + " begins " + fmtShort(next.start) : "Break";
    if (next) left = relLabel(next.start, today);
  }

  const upcoming = getBuiltInEventsInRange(today, RANGE_END);
  const nextExam = upcoming.find(e => e.type === "exam" && e.date >= today);
  const nextHoliday = upcoming.find(e => e.type === "holiday" && e.date >= today);
  const nextCard = (label, type, e) => e ? `
    <button type="button" class="cal-next" data-jump="${e.date}">
      <span class="cal-next-label"><span class="cal-dot t-${type}"></span>${label}</span>
      <span class="cal-next-title">${escapeHtml(e.title)}</span>
      <span class="cal-next-when">${fmtDayMonth(e.date)} · ${relLabel(e.date, today)}</span>
    </button>` : "";

  const pct = progress == null ? null : Math.max(0, Math.min(1, progress));
  host.innerHTML = `
    <div class="cal-now-top">
      <div>
        <div class="cal-eyebrow">${escapeHtml(eyebrow)}</div>
        <div class="cal-now-phase">${escapeHtml(phase)}</div>
      </div>
      ${left ? `<div class="cal-now-left">${left}</div>` : ""}
    </div>
    ${pct == null ? "" : `
      <div class="cal-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct * 100)}" aria-label="Term progress"><i style="width:${(pct * 100).toFixed(1)}%"></i></div>
      <div class="cal-progress-ends"><span>${ends[0]}</span><span>${ends[1]}</span></div>`}
    ${nextExam || nextHoliday ? `<div class="cal-now-next">${nextCard("Next exam", "exam", nextExam)}${nextCard("Next holiday", "holiday", nextHoliday)}</div>` : ""}
  `;
}

/* ---------- Day sheet ---------- */
function openDrawer(iso) {
  selectedDate = iso;
  editingId = null;
  const d = parseISO(iso);
  document.getElementById("calDrawerDate").textContent =
    d.getDate() + " " + MONTH_NAMES[d.getMonth()] + " " + d.getFullYear();

  const sub = [escapeHtml(DOW_LONG[d.getDay()])];
  if (HOLIDAYS.includes(iso)) sub.push(`<span class="hol">Institute holiday</span>`);
  if (MID_BREAKS.includes(iso)) sub.push("Mid break");
  if (isInVacation(iso)) sub.push("Vacation");
  if (iso === todayISO()) sub.push("Today");
  document.getElementById("calDrawerSub").innerHTML = sub.join(" · ");

  renderDrawerEvents();
  resetAddForm();
  document.getElementById("calAddForm").hidden = true;
  document.getElementById("calAddBtn").hidden = false;

  const drawer = document.getElementById("calDrawer");
  drawer.style.translate = "";
  document.getElementById("calDrawerBackdrop").hidden = false;
  drawer.hidden = false;
  document.body.style.overflow = "hidden";
  markSelected();
  document.getElementById("calDrawerClose").focus({ preventScroll: true });
}

function closeDrawer() {
  const was = selectedDate;
  selectedDate = null;
  editingId = null;
  document.getElementById("calDrawerBackdrop").hidden = true;
  document.getElementById("calDrawer").hidden = true;
  document.body.style.overflow = "";
  markSelected();
  if (was) document.querySelector(`.cal-cell[data-date="${was}"]`)?.focus({ preventScroll: true });
}

function markSelected() {
  document.querySelectorAll(".cal-cell.is-selected").forEach(c => c.classList.remove("is-selected"));
  if (selectedDate) document.querySelector(`.cal-cell[data-date="${selectedDate}"]`)?.classList.add("is-selected");
}

function renderDrawerEvents() {
  if (!selectedDate) return;
  const host = document.getElementById("calDrawerEvents");
  const evts = eventsForDate(selectedDate);

  if (!evts.length) {
    host.innerHTML = `<div class="cal-drawer-empty">Nothing on the calendar for this day.</div>`;
    return;
  }

  host.innerHTML = evts.map(e => {
    const style = e.isPersonal && e.color ? ` style="--c:${escapeHtml(e.color)}"` : "";
    const actions = e.isPersonal
      ? `<div class="cal-ev-actions">
           <button type="button" class="cal-icon-btn" data-edit="${escapeHtml(e.id)}" aria-label="Edit event">${ICONS.edit}</button>
           <button type="button" class="cal-icon-btn danger" data-delete="${escapeHtml(e.id)}" aria-label="Delete event">${ICONS.trash}</button>
         </div>`
      : e.isClass
      ? `<div class="cal-ev-actions"><a class="cal-icon-btn" href="study/timetable.html" aria-label="Open your timetable">${ICONS.link}</a></div>`
      : `<span class="cal-ev-src">Official</span>`;
    const time = e.time ? `<b>${escapeHtml(e.time)}</b>` : "";
    const note = e.note || time
      ? `<div class="cal-ev-note">${time}${time && e.note ? " · " : ""}${e.note ? escapeHtml(e.note) : ""}</div>`
      : "";
    return `
      <div class="cal-ev t-${e.type}"${style}>
        <span class="cal-bar"></span>
        <div>
          <div class="cal-ev-type">${escapeHtml(TYPE_LABEL[e.type] || e.type)}</div>
          <div class="cal-ev-title">${escapeHtml(e.title)}</div>
          ${note}
        </div>
        ${actions}
      </div>`;
  }).join("");
}

/* Drag the sheet down to dismiss (phones). */
function wireSheetDrag() {
  const drawer = document.getElementById("calDrawer");
  const handles = [document.getElementById("calDrawerGrip"), drawer.querySelector(".cal-drawer-head")];
  let startY = 0, dy = 0, dragging = false;

  const onStart = (e) => {
    if (window.innerWidth >= 900 || e.touches.length !== 1) return;
    if (e.target.closest("button, a, input, textarea")) return;
    dragging = true; dy = 0;
    startY = e.touches[0].clientY;
    drawer.classList.add("dragging");
  };
  const onMove = (e) => {
    if (!dragging) return;
    dy = Math.max(0, e.touches[0].clientY - startY);
    drawer.style.translate = `0 ${dy}px`;
  };
  const onEnd = () => {
    if (!dragging) return;
    dragging = false;
    drawer.classList.remove("dragging");
    if (dy > 90) { drawer.style.translate = ""; closeDrawer(); return; }
    drawer.classList.add("settling");
    drawer.style.translate = "";
    setTimeout(() => drawer.classList.remove("settling"), 240);
  };
  handles.forEach(h => {
    h.addEventListener("touchstart", onStart, { passive: true });
    h.addEventListener("touchmove", onMove, { passive: true });
    h.addEventListener("touchend", onEnd);
    h.addEventListener("touchcancel", onEnd);
  });
}

/* ---------- Add / edit form ---------- */
function resetAddForm() {
  document.getElementById("calEvtTitle").value = "";
  document.getElementById("calEvtNote").value = "";
  document.getElementById("calEvtTime").value = "";
  selectedColor = "#d4704a";
  syncSwatches();
}
function syncSwatches() {
  document.querySelectorAll("#calColorPicker .cal-swatch").forEach(s => {
    const on = s.dataset.color === selectedColor;
    s.classList.toggle("active", on);
    s.setAttribute("aria-checked", on ? "true" : "false");
    s.setAttribute("role", "radio");
  });
}
function showAddForm() {
  editingId = null;
  resetAddForm();
  document.getElementById("calAddForm").hidden = false;
  document.getElementById("calAddBtn").hidden = true;
  document.getElementById("calEvtTitle").focus();
}
function hideAddForm() {
  editingId = null;
  resetAddForm();
  document.getElementById("calAddForm").hidden = true;
  document.getElementById("calAddBtn").hidden = false;
}

function beginEdit(id) {
  const evt = loadPersonalEvents().find(e => e.id === id);
  if (!evt) return;
  editingId = id;
  document.getElementById("calEvtTitle").value = evt.title || "";
  document.getElementById("calEvtNote").value = evt.note || "";
  document.getElementById("calEvtTime").value = evt.time || "";
  selectedColor = evt.color || "#d4704a";
  syncSwatches();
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
  const wasEditing = !!editingId;

  upsertPersonalEvent({
    id: editingId || newEventId(),
    date: selectedDate,
    title: title.slice(0, 80),
    note: note.slice(0, 200),
    time: time || "",
    color: selectedColor,
    createdAt: Date.now()
  });

  showToast(wasEditing ? "Event updated." : "Event saved.", "success");
  hideAddForm();
  renderDrawerEvents();
  rerender();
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

  const byDate = new Map();      // date → Set of "code|start" occurring that day
  const seriesDates = new Map(); // key → sorted list of ISO dates

  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const iso = toISO(d);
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
      const iso = toISO(d);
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
  const builtIn = [...getBuiltInEventsInRange(RANGE_START, RANGE_END), ...adminEventsInRange(RANGE_START, RANGE_END)];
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
    "CALSCALE:GREGORIAN",
    "X-WR-CALNAME:IIT Mandi Academic Calendar"
  ];
  all.forEach((e, i) => {
    const day = e.date.replace(/-/g, "");
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${e.id || "builtin-" + i}-${day}@iitmandiforum`);
    lines.push(`DTSTAMP:${stamp}`);
    if (e.time) {
      lines.push(`DTSTART:${day}T${e.time.replace(":", "")}00`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${day}`);
      // Multi-day official periods (mid break, TCF windows…) keep their span.
      if (e.end && e.end !== e.date) lines.push(`DTEND;VALUE=DATE:${addDaysISO(e.end, 1).replace(/-/g, "")}`);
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
  a.download = `iit-mandi-calendar-${MIN_YEAR}-${MAX_YEAR}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  showToast("Calendar exported. Open the file to add it to your phone's calendar.");
}

/* ---------- Upcoming-deadline reminders (checked on every visit, deduped) ---------- */
function checkUpcomingReminders() {
  try {
    const startISO = todayISO();
    const endISO = addDaysISO(startISO, 1);

    const builtIn = [...getBuiltInEventsInRange(startISO, endISO), ...adminEventsInRange(startISO, endISO)]
      .filter(e => e.type === "exam" || e.type === "deadline");
    const personal = loadPersonalEvents()
      .filter(e => e.date >= startISO && e.date <= endISO)
      .map(e => ({ ...e, type: "personal" }));

    const notified = JSON.parse(lsGet("cal_notified_events") || "[]");
    [...builtIn, ...personal].forEach((e, i) => {
      const key = (e.id || "b" + i) + "_" + e.date;
      if (notified.includes(key)) return;
      notified.push(key);
      const when = e.date === startISO ? "today" : "tomorrow";
      showToast(`${e.title} is ${when}${e.time ? " at " + e.time : ""}.`);
      if (shouldNotify("tool")) {
        fireWithSW(`${e.title} — ${when}`, {
          body: e.note || (e.time ? `At ${e.time}` : "Check your calendar"),
          icon: "/icon.svg",
          badge: "/icon.svg",
          tag: "cal-remind-" + key,
          data: { url: "/calendar.html" },
        });
      }
    });
    lsSet("cal_notified_events", JSON.stringify(notified.slice(-100)));
  } catch (_) {}
}

/* ---------- Views & navigation ---------- */
function rerender() {
  if (currentView === "month") renderMonth();
  else { renderUpcoming(); renderMonthList(); }
}

function switchView(v) {
  currentView = v;
  document.querySelectorAll(".cal-view-btn").forEach(b => {
    const active = b.dataset.view === v;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.getElementById("calMonthView").hidden = (v !== "month");
  document.getElementById("calUpcomingView").hidden = (v !== "upcoming");
  document.getElementById("calMonthListWrap").hidden = (v !== "month");
  rerender();
}

function setMonth(y, m, direction) {
  if (y < MIN_YEAR) { y = MIN_YEAR; m = 0; }
  if (y > MAX_YEAR) { y = MAX_YEAR; m = 11; }
  const changed = y !== currentYear || m !== currentMonth;
  currentYear = y;
  currentMonth = m;
  if (currentView !== "month") switchView("month");
  else renderMonth();
  if (changed && direction) animateMonth(direction);
}

function jumpToToday() {
  const now = new Date();
  setMonth(now.getFullYear(), now.getMonth(), null);
}

/** Year switch: the current month in the current year, otherwise January. */
function jumpToYear(y) {
  if (currentView === "upcoming") {
    // Agenda: scroll to that year's first month instead of switching views.
    currentYear = y;
    renderHeader();
    const head = document.querySelector(`.cal-agenda-month[data-ym^="${y}-"]`);
    if (head) {
      const offset = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-h")) || 52) +
        document.getElementById("calHead").offsetHeight;
      window.scrollTo({ top: head.getBoundingClientRect().top + window.scrollY - offset + 1, behavior: REDUCED_MOTION ? "auto" : "smooth" });
    }
    return;
  }
  if (y === currentYear) return;
  const now = new Date();
  const m = y === now.getFullYear() ? now.getMonth() : 0;
  setMonth(y, m, y > currentYear ? "next" : "prev");
}

function jumpToDate(iso) {
  const d = parseISO(clampISO(iso));
  setMonth(d.getFullYear(), d.getMonth(), null);
  openDrawer(toISO(d));
}

function goPrev() {
  if (currentYear === MIN_YEAR && currentMonth === 0) return false;
  const m = currentMonth === 0 ? 11 : currentMonth - 1;
  const y = currentMonth === 0 ? currentYear - 1 : currentYear;
  setMonth(y, m, "prev");
  return true;
}
function goNext() {
  if (currentYear === MAX_YEAR && currentMonth === 11) return false;
  const m = currentMonth === 11 ? 0 : currentMonth + 1;
  const y = currentMonth === 11 ? currentYear + 1 : currentYear;
  setMonth(y, m, "next");
  return true;
}

function animateMonth(direction) {
  const grid = document.getElementById("calGrid");
  if (!grid || REDUCED_MOTION || !grid.animate) return;
  const from = direction === "next" ? "18px" : "-18px";
  grid.animate(
    [{ opacity: 0, transform: `translateX(${from})` }, { opacity: 1, transform: "translateX(0)" }],
    { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" }
  );
}

/* ---------- Swipe (phones): left = next month, right = previous ---------- */
let swipeDidNavigate = false; // suppresses the click that trails a swipe

function wireSwipe() {
  const area = document.getElementById("calMonthView");
  const grid = document.getElementById("calGrid");
  if (!area || !grid) return;
  let startX = 0, startY = 0, startT = 0;
  let active = false, horizontal = false;

  const reset = (animate) => {
    if (animate && !REDUCED_MOTION) {
      grid.style.transition = "transform .2s cubic-bezier(.2,.8,.2,1)";
      setTimeout(() => { grid.style.transition = ""; }, 220);
    }
    grid.style.transform = "";
  };

  area.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1 || !document.getElementById("calDrawer").hidden) { active = false; return; }
    active = true;
    horizontal = false;
    swipeDidNavigate = false;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    startT = Date.now();
  }, { passive: true });

  area.addEventListener("touchmove", (e) => {
    if (!active) return;
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;
    // Lock in once the gesture is clearly horizontal; vertical scrolls pass through.
    if (!horizontal && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3) horizontal = true;
    if (horizontal) {
      // Rubber-band at the ends of the published range.
      const atEdge = (dx > 0 && currentYear === MIN_YEAR && currentMonth === 0) ||
                     (dx < 0 && currentYear === MAX_YEAR && currentMonth === 11);
      const shift = atEdge ? dx / 6 : dx / 2.5;
      grid.style.transform = `translateX(${Math.max(-90, Math.min(90, shift))}px)`;
    }
  }, { passive: true });

  area.addEventListener("touchend", (e) => {
    if (!active) return;
    active = false;
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    const dt = Date.now() - startT;
    // Horizontal swipe: > 50px, mostly horizontal, not a slow drag.
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3 && dt < 600) {
      grid.style.transform = "";
      const moved = dx < 0 ? goNext() : goPrev();
      if (!moved) reset(true);
      swipeDidNavigate = true;
      setTimeout(() => { swipeDidNavigate = false; }, 350);
    } else {
      reset(true);
    }
  });

  area.addEventListener("touchcancel", () => { active = false; reset(true); });
}

/* ---------- Overflow menu ---------- */
function setMenu(open) {
  const menu = document.getElementById("calMenu");
  const btn = document.getElementById("calMoreBtn");
  menu.hidden = !open;
  btn.setAttribute("aria-expanded", open ? "true" : "false");
  if (open) menu.querySelector(".cal-menu-item:not([hidden])")?.focus({ preventScroll: true });
}

function syncClassesBtn(btn) {
  btn.setAttribute("aria-checked", String(showClasses()));
}

/* ---------- Event wiring ---------- */
function wireEvents() {
  document.querySelectorAll("[data-icon]").forEach(el => {
    if (ICONS[el.dataset.icon]) el.insertAdjacentHTML("afterbegin", ICONS[el.dataset.icon]);
  });

  document.getElementById("calPrev").addEventListener("click", goPrev);
  document.getElementById("calNext").addEventListener("click", goNext);
  document.getElementById("calTodayBtn").addEventListener("click", jumpToToday);
  document.querySelectorAll(".cal-view-btn").forEach(b => {
    b.addEventListener("click", () => switchView(b.dataset.view));
  });
  document.querySelectorAll("#calYearSeg .cal-seg-btn").forEach(b => {
    b.addEventListener("click", () => jumpToYear(Number(b.dataset.year)));
  });

  document.getElementById("calFilters").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-filter]");
    if (!chip) return;
    activeFilter = chip.dataset.filter;
    lsSet(FILTER_KEY, activeFilter);
    renderFilters();
    rerender();
  });

  document.getElementById("calMoreBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    setMenu(document.getElementById("calMenu").hidden);
  });
  document.getElementById("calExportBtn").addEventListener("click", () => { setMenu(false); exportICS(); });

  document.getElementById("calDrawerClose").addEventListener("click", closeDrawer);
  document.getElementById("calDrawerBackdrop").addEventListener("click", closeDrawer);
  document.getElementById("calAddBtn").addEventListener("click", showAddForm);
  document.getElementById("calCancelBtn").addEventListener("click", hideAddForm);
  document.getElementById("calAddForm").addEventListener("submit", (e) => {
    e.preventDefault();
    submitForm();
  });
  document.getElementById("calFab").addEventListener("click", () => {
    const now = new Date();
    const onTodayMonth = currentYear === now.getFullYear() && currentMonth === now.getMonth();
    const target = selectedDate || (onTodayMonth ? todayISO() : isoFromYMD(currentYear, currentMonth, 1));
    jumpToDate(target);
    showAddForm();
  });

  document.querySelectorAll("#calColorPicker .cal-swatch").forEach(s => {
    s.addEventListener("click", () => {
      selectedColor = s.dataset.color;
      syncSwatches();
    });
  });

  // Delegated: day cells, personal-event actions, list rows, "next" cards.
  document.addEventListener("click", (e) => {
    const menu = document.getElementById("calMenu");
    if (!menu.hidden && !e.target.closest(".cal-menu-wrap")) setMenu(false);

    const cell = e.target.closest(".cal-cell[data-date]");
    if (cell) {
      if (swipeDidNavigate) { swipeDidNavigate = false; return; }
      openDrawer(cell.dataset.date);
      return;
    }
    const edit = e.target.closest("[data-edit]");
    if (edit) { beginEdit(edit.dataset.edit); return; }
    const del = e.target.closest("[data-delete]");
    if (del) {
      if (confirm("Delete this event?")) {
        deletePersonalEvent(del.dataset.delete);
        renderDrawerEvents();
        rerender();
        showToast("Event deleted.", "info");
      }
      return;
    }
    const jump = e.target.closest("[data-jump]");
    if (jump) jumpToDate(jump.dataset.jump);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!document.getElementById("calMenu").hidden) { setMenu(false); document.getElementById("calMoreBtn").focus(); return; }
      if (!document.getElementById("calDrawer").hidden) closeDrawer();
      return;
    }
    // Arrow keys page months when nothing else wants them.
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && currentView === "month" &&
        document.getElementById("calDrawer").hidden && !e.target.closest("input, textarea, select, [role=menu]")) {
      if (e.key === "ArrowLeft") goPrev(); else goNext();
    }
  });

  wireSwipe();
  wireSheetDrag();
  wireStickyHead();
}

/* Keep the agenda's sticky month headers just under the sticky toolbar,
   and draw a hairline under the toolbar once content scrolls beneath it. */
function wireStickyHead() {
  const head = document.getElementById("calHead");
  if (!head) return;
  const setH = () => document.documentElement.style.setProperty("--cal-head-h", head.offsetHeight + "px");
  setH();
  if (window.ResizeObserver) new ResizeObserver(setH).observe(head);
  else window.addEventListener("resize", setH);

  const onScroll = () => {
    const navH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-h")) || 52;
    const sticky = getComputedStyle(head).position === "sticky";
    head.classList.toggle("is-stuck", sticky && head.getBoundingClientRect().top <= navH + 0.5 && window.scrollY > 8);
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
}

/* ---------- Boot ---------- */
function boot() {
  const saved = lsGet(FILTER_KEY);
  if (saved && FILTERS.some(f => f.id === saved)) activeFilter = saved;

  const now = new Date();
  if (now.getFullYear() < MIN_YEAR) { currentYear = MIN_YEAR; currentMonth = 0; }
  else if (now.getFullYear() > MAX_YEAR) { currentYear = MAX_YEAR; currentMonth = 11; }
  else { currentYear = now.getFullYear(); currentMonth = now.getMonth(); }

  wireEvents();
  renderFilters();
  renderNow();
  resetAddForm();
  switchView("month");

  // Deep link: calendar.html#2027-03-02 opens that day.
  const hash = decodeURIComponent(location.hash.slice(1));
  if (/^\d{4}-\d{2}-\d{2}$/.test(hash)) jumpToDate(hash);

  loadAdminExtras().then(() => {
    if (adminExtras.length) rerender();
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
        lsSet(SHOW_CLASSES_KEY, showClasses() ? "0" : "1");
        syncClassesBtn(btn);
        rerender();
        if (selectedDate) renderDrawerEvents();
      });
    }
    rerender();
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}
