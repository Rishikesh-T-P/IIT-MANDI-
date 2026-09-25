/* =============================================================
   timetable-store.js — the student's own timetable

   Owns everything that depends on BOTH the official schedule
   (timetable-data.js) and the student's picks (localStorage):
   meeting resolution, teaching-day rules, the commute hop engine
   and "what's next". Shared by study/timetable.js (the UI),
   calendar.js, home.js and timetable-card.js so the resolution
   logic exists exactly once.

   Imported by bare specifier → registered in _headers
   (max-age=0, must-revalidate) and sw.js FORCE_RELOAD.
   ============================================================= */

import {
  COURSES, IC_COURSES, TT_META,
  findCourse, meetingsFor, officialMeetingsFor, batchInfoFor, isUnscheduled,
  campusOfRoom, toMin, fromMin, levelOf,
} from "./timetable-data.js";
import { HOLIDAYS_2026, SPECIAL_DAYS, MID_BREAKS, VACATIONS } from "./bus-data.js";
import { getShuttleSchedule } from "./bus-data.js";

export const STORE_KEY = "iitmandi_tt_v2";
const LEGACY_KEY = "iitmandi_timetable_v1";

/* Term bounds — from the 2026 academic calendar (odd sem). */
export const TERM_START = "2026-08-03";   // classes begin
export const TERM_END = "2026-11-26";     // last day of teaching

/* Minutes to walk to/from a bus stop at each end of a campus hop. */
export const WALK_BUFFER = 5;
/* North↔South ride time, derived from the published schedule at build time. */
export const RIDE_MINS = TT_META.rideMins || 10;

const DAY_NAME_TO_NUM = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
};

/* ─────────────────────────── store ─────────────────────────── */

function emptyStore() {
  return {
    v: 2,
    profile: { program: "", depts: [], year: "", branch: "", stay: "", hostel: "" },
    courses: [],
    events: [],
    remind: { on: false, lead: 10 },
    updated: 0,
  };
}

/** Pull the old hand-typed v1 grid forward as custom weekly events. */
function migrateLegacy(store) {
  let legacy;
  try { legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || "[]"); }
  catch { return store; }
  if (!Array.isArray(legacy) || !legacy.length) return store;
  if (store.events.some(e => e.fromV1)) return store;

  for (const it of legacy) {
    if (!it || !it.start || !it.end) continue;
    store.events.push({
      id: "v1_" + (it.id || Math.random().toString(36).slice(2)),
      title: it.course || "Class",
      day: Number(it.day) || 1,
      start: it.start,
      end: it.end,
      room: it.room || "",
      note: "",
      repeat: "weekly",
      fromV1: true,
    });
  }
  // The v1 key is deliberately left in place so a rollback loses nothing.
  return store;
}

export function loadStore() {
  let raw;
  try { raw = JSON.parse(localStorage.getItem(STORE_KEY) || "null"); } catch { raw = null; }
  if (!raw || typeof raw !== "object") return migrateLegacy(emptyStore());
  const base = emptyStore();
  const store = {
    ...base,
    ...raw,
    profile: { ...base.profile, ...(raw.profile || {}) },
    remind: { ...base.remind, ...(raw.remind || {}) },
    courses: Array.isArray(raw.courses) ? raw.courses : [],
    events: Array.isArray(raw.events) ? raw.events : [],
  };

  // The old single-meeting override (`manual`, unscheduled courses only) became
  // a general per-course meeting list. Fold it forward so students who already
  // set a time keep it. `manual` is left in place so a rollback loses nothing.
  for (const entry of store.courses) {
    if (!Array.isArray(entry.meetings) && entry.manual && entry.manual.day) {
      entry.meetings = [{
        day: Number(entry.manual.day),
        start: entry.manual.start,
        end: entry.manual.end,
        room: entry.room || "",
      }];
    }
    if (Array.isArray(entry.meetings)) {
      entry.meetings = entry.meetings
        .filter(m => m && m.day && m.start && m.end)
        .map(m => ({ day: Number(m.day), start: m.start, end: m.end, room: m.room || "" }));
      if (!entry.meetings.length) delete entry.meetings;
    }
  }
  return store;
}

/** True when the student has replaced this course's official times. */
export function hasEditedTimes(entry) {
  return !!(entry && Array.isArray(entry.meetings) && entry.meetings.length);
}

export function saveStore(store) {
  store.updated = Date.now();
  try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); }
  catch (_) { /* quota — nothing useful to do */ }
  return store;
}

export function hasSetup(store) {
  const p = store && store.profile;
  return !!(p && p.program && p.year && p.stay);
}

/* ─────────────────────────── colour ─────────────────────────── */

/** Stable hue index (0–9) for a course code — same colour all term. */
export function hueIndexFor(code) {
  const s = String(code || "");
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 10;
}

const HUES = [200, 262, 152, 22, 330, 48, 178, 288, 8, 96];

/** Raw HSL hue angle, for canvas rendering where CSS vars aren't available. */
export function hueAngleFor(code) {
  return HUES[hueIndexFor(code)];
}

/* ─────────────────────────── day rules ─────────────────────────── */

export function toISODate(d) {
  return d.getFullYear() + "-" +
    String(d.getMonth() + 1).padStart(2, "0") + "-" +
    String(d.getDate()).padStart(2, "0");
}

function inVacation(iso) {
  return Object.values(VACATIONS).some(v => iso >= v.start && iso <= v.end);
}

/**
 * What schedule does this date actually run?
 * → { day, teaching, reason, label, overridden }
 *   day        1–5 = Mon–Fri schedule to display (0 = none)
 *   teaching   false when there are no classes at all
 *   reason     "holiday" | "break" | "vacation" | "weekend" | "before-term" | "after-term"
 *   overridden set when SPECIAL_DAYS remaps the weekday (e.g. Mon → Friday)
 */
export function dayInfoFor(iso) {
  const d = new Date(iso + "T12:00:00");
  const dow = d.getDay();

  if (iso < TERM_START) {
    return { day: 0, teaching: false, reason: "before-term", label: "Classes haven't started yet" };
  }
  if (iso > TERM_END) {
    return { day: 0, teaching: false, reason: "after-term", label: "Teaching is over for this term" };
  }
  if (HOLIDAYS_2026.includes(iso)) {
    return { day: 0, teaching: false, reason: "holiday", label: "Public holiday" };
  }
  if (MID_BREAKS.includes(iso)) {
    return { day: 0, teaching: false, reason: "break", label: "Mid break" };
  }
  if (inVacation(iso)) {
    return { day: 0, teaching: false, reason: "vacation", label: "Vacation" };
  }

  // A special day runs a *different* weekday's schedule (e.g. 16 Nov → Friday).
  const special = SPECIAL_DAYS[iso];
  if (special) {
    const mapped = DAY_NAME_TO_NUM[String(special).toLowerCase()];
    if (mapped >= 1 && mapped <= 5) {
      const names = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
      return {
        day: mapped, teaching: true, reason: "special",
        overridden: true,
        label: `${names[mapped]} schedule today`,
      };
    }
  }

  if (dow === 0 || dow === 6) {
    return { day: 0, teaching: false, reason: "weekend", label: dow === 0 ? "Sunday" : "Saturday" };
  }
  return { day: dow, teaching: true, reason: "", label: "" };
}

/* ─────────────────────────── meetings ─────────────────────────── */

/** Options a stored course entry contributes to meetingsFor(). */
function optsFor(entry, store) {
  const info = batchInfoFor(store.profile.branch);
  const year = Number(store.profile.year) || 0;
  return {
    fourth: !!entry.fourth,
    room: entry.room || "",
    meetings: entry.meetings,
    manual: entry.manual,
    batch: info ? info.lec : undefined,
    gfxBatch: info ? info.gfx : undefined,
    labGroup: entry.labGroup || (info ? (year <= 1 ? info.lab1 : info.lab3) : undefined),
  };
}

/**
 * Every weekly block the student has, from both enrolled courses and their
 * own events. → [{ code, name, day, start, end, room, campus, kind, ... }]
 */
export function allBlocks(store) {
  const out = [];

  for (const entry of store.courses) {
    const course = findCourse(entry.code);
    if (!course) continue;
    for (const m of meetingsFor(course, optsFor(entry, store))) {
      out.push({
        code: course.code,
        name: course.name,
        faculty: course.faculty || "",
        credits: course.credits || 0,
        day: m.day,
        start: m.start,
        end: m.end,
        room: m.room,
        campus: m.campus || campusOfRoom(m.room),
        kind: m.kind,
        optional: m.optional,
        hue: hueIndexFor(course.code),
        isCourse: true,
      });
    }
  }

  for (const e of store.events) {
    if (e.repeat === "once") continue; // dated events are added per-date
    if (!e.day || !e.start || !e.end) continue;
    out.push({
      code: e.title,
      name: e.note || "",
      day: Number(e.day),
      start: e.start,
      end: e.end,
      room: e.room || "",
      campus: campusOfRoom(e.room),
      kind: "custom",
      hue: hueIndexFor(e.title),
      eventId: e.id,
      isCourse: false,
    });
  }

  return out.sort((a, b) => a.day - b.day || toMin(a.start) - toMin(b.start));
}

/**
 * Blocks that actually happen on a given date — weekday resolution, holiday
 * suppression and one-off dated events included.
 */
export function blocksForDate(iso, store = loadStore()) {
  const info = dayInfoFor(iso);
  const out = [];

  if (info.teaching && info.day) {
    for (const b of allBlocks(store)) {
      if (b.day === info.day) out.push({ ...b });
    }
  }

  // One-off dated events show regardless of the teaching calendar — a guide
  // meeting on a holiday is still a guide meeting.
  for (const e of store.events) {
    if (e.repeat !== "once" || e.date !== iso) continue;
    out.push({
      code: e.title,
      name: e.note || "",
      day: info.day,
      start: e.start,
      end: e.end,
      room: e.room || "",
      campus: campusOfRoom(e.room),
      kind: "custom",
      hue: hueIndexFor(e.title),
      eventId: e.id,
      isCourse: false,
      once: true,
    });
  }

  out.sort((a, b) => toMin(a.start) - toMin(b.start));
  return out;
}

/** Pairs of blocks that overlap in time on the same day. */
export function findConflicts(blocks) {
  const clash = new Set();
  for (let i = 0; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      const a = blocks[i], b = blocks[j];
      if (a.day !== b.day) continue;
      if (toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end)) {
        clash.add(keyOf(a)); clash.add(keyOf(b));
      }
    }
  }
  return clash;
}

export const keyOf = b => `${b.code}|${b.day}|${b.start}`;

/* ─────────────────────────── commute ─────────────────────────── */

export const STAY_CAMPUS = { north: "N", south: "S" };
export const CAMPUS_NAME = { N: "North", S: "South" };

/**
 * Latest shuttle departing `from` at or before `byMin` on `iso`.
 * The institute no longer publishes shuttle bus letters (bus-data generates
 * them as the generic "Shuttle"), so we return the row as-is and let callers
 * label honestly — only Mandi routes carry real letters.
 */
function lastShuttleBefore(from, byMin, iso) {
  let sched;
  try { sched = getShuttleSchedule(iso); } catch { return null; }
  if (!sched) return null;
  const rows = from === "S" ? sched.southToNorth : sched.northToSouth;
  if (!Array.isArray(rows) || !rows.length) return null;

  let best = null;
  for (const r of rows) {
    const m = toMin(r.t);
    if (m <= byMin && (!best || m > toMin(best.t))) best = r;
  }
  return best;
}

/**
 * Campus switches for a day, including home → first class and last class →
 * home. Each hop knows when you must leave and which shuttle gets you there.
 */
export function planHops(blocks, stay, iso) {
  const hops = [];
  const home = STAY_CAMPUS[stay] || null;
  const located = blocks.filter(b => b.campus === "N" || b.campus === "S");
  if (!located.length) return hops;

  // Each leg carries its predecessor block (null = coming from home), so the
  // available gap needs no index arithmetic over a differently-shaped array.
  const legs = [];
  if (home) legs.push({ from: home, prev: null, to: located[0] });
  for (let i = 1; i < located.length; i++) {
    legs.push({ from: located[i - 1].campus, prev: located[i - 1], to: located[i] });
  }

  for (const leg of legs) {
    const toCampus = leg.to.campus;
    if (!leg.from || leg.from === toCampus) continue;

    const startMin = toMin(leg.to.start);

    // Time actually available since the previous class let out.
    const gap = leg.prev ? startMin - toMin(leg.prev.end) : null;

    // Overlapping blocks are a timetable CLASH, not a commute — the student
    // can't attend both regardless of buses, and the clash badge already says
    // so. Emitting a hop here would show a nonsensical negative gap.
    if (gap !== null && gap < 0) continue;

    const leaveBy = startMin - RIDE_MINS - WALK_BUFFER;
    const bus = lastShuttleBefore(leg.from, leaveBy, iso);

    let risk = "ok";
    if (gap != null) {
      const need = RIDE_MINS + WALK_BUFFER;
      if (gap < need) risk = "impossible";
      else if (gap < need + WALK_BUFFER * 2) risk = "tight";
    }
    if (!bus && risk === "ok") risk = "no-bus";

    hops.push({
      from: leg.from,
      to: toCampus,
      fromHome: !leg.prev,
      prev: leg.prev,
      block: leg.to,
      leaveBy,
      leaveByStr: fromMin(Math.max(0, leaveBy)),
      departure: bus ? bus.t : null,
      departureNote: bus && bus.note ? bus.note : "",
      rideMins: RIDE_MINS,
      gap,
      risk,
    });
  }
  return hops;
}

/**
 * Would adding `course` create a campus switch the student cannot physically
 * make? Returns the worst offending pair, or null.
 */
export function commuteRiskOf(course, store) {
  const entryOpts = { fourth: false };
  const candidate = meetingsFor(course, entryOpts);
  if (!candidate.length) return null;

  const existing = allBlocks(store);
  let worst = null;

  for (const m of candidate) {
    const campus = m.campus || campusOfRoom(m.room);
    if (campus !== "N" && campus !== "S") continue;
    for (const b of existing) {
      if (b.day !== m.day) continue;
      if (!b.campus || b.campus === campus) continue;

      const mStart = toMin(m.start), mEnd = toMin(m.end);
      const bStart = toMin(b.start), bEnd = toMin(b.end);
      // Only adjacent-in-time pairs matter; overlaps are a plain clash.
      const gap = mStart >= bEnd ? mStart - bEnd : (bStart >= mEnd ? bStart - mEnd : null);
      if (gap == null || gap > 60) continue;

      const need = RIDE_MINS + WALK_BUFFER;
      const risk = gap < need ? "impossible" : (gap < need + WALK_BUFFER * 2 ? "tight" : null);
      if (!risk) continue;
      if (!worst || risk === "impossible") {
        worst = { risk, gap, other: b, from: b.campus, to: campus, day: m.day };
      }
    }
  }
  return worst;
}

/* ─────────────────────────── now / next ─────────────────────────── */

/**
 * What the student needs to know right now.
 * → { current, next, hop, dayInfo, blocks, minsToNext, minsToLeave }
 */
export function nextUp(store = loadStore(), now = new Date()) {
  const iso = toISODate(now);
  const dayInfo = dayInfoFor(iso);
  const blocks = blocksForDate(iso, store);
  const hops = planHops(blocks, store.profile.stay, iso);
  const mins = now.getHours() * 60 + now.getMinutes();

  let current = null, next = null;
  for (const b of blocks) {
    const s = toMin(b.start), e = toMin(b.end);
    if (mins >= s && mins < e) { current = b; break; }
  }
  for (const b of blocks) {
    if (toMin(b.start) > mins) { next = b; break; }
  }

  const hop = next ? hops.find(h => h.block === next || (h.block && h.block.code === next.code && h.block.start === next.start)) : null;

  return {
    iso, dayInfo, blocks, hops, current, next, hop,
    minsToNext: next ? toMin(next.start) - mins : null,
    minsToLeave: hop ? hop.leaveBy - mins : null,
    minsLeftInCurrent: current ? toMin(current.end) - mins : null,
  };
}

/**
 * The next class across the coming week — used by the home page, which must
 * still say something useful on a Saturday.
 */
export function nextClassAnyDay(store = loadStore(), now = new Date(), horizonDays = 7) {
  const start = new Date(now);
  for (let i = 0; i <= horizonDays; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    const iso = toISODate(d);
    const blocks = blocksForDate(iso, store);
    if (!blocks.length) continue;
    const mins = i === 0 ? now.getHours() * 60 + now.getMinutes() : -1;
    for (const b of blocks) {
      if (toMin(b.start) > mins) {
        return { block: b, iso, daysAhead: i, today: i === 0 };
      }
    }
  }
  return null;
}

/* ─────────────────────────── misc ─────────────────────────── */

export function creditTotal(store) {
  let total = 0;
  for (const entry of store.courses) {
    const c = findCourse(entry.code);
    if (c) total += Number(c.credits) || 0;
  }
  return Math.round(total * 10) / 10;
}

/** Suggested credit target, where the institute defines one. */
export function creditTarget(program) {
  const p = String(program || "").toLowerCase();
  if (p === "mtech-r") return { min: 15, note: "MTech-R needs 15 credits incl. Research Methodology" };
  if (p === "phd" || p === "i-phd") return { min: 12, note: "PhD needs 12 credits incl. Research Methodology" };
  return null;
}

/** Default level filter for a year of study. */
export function defaultLevels(program, year) {
  const p = String(program || "").toLowerCase();
  const y = Number(year) || 0;
  if (/phd/.test(p)) return [5, 6];
  if (/mtech|msc|^ma$|mba/.test(p) && !/dual|honors/.test(p)) return [5, 6];
  if (y >= 1 && y <= 4) return [y];
  return [5, 6];
}

export function isUnscheduledEntry(entry) {
  const c = findCourse(entry.code);
  return !!c && isUnscheduled(c) && !hasEditedTimes(entry);
}

/** Meetings for a stored entry, honouring the student's edits. */
export function meetingsForEntry(entry, store) {
  const c = findCourse(entry.code);
  if (!c) return [];
  return meetingsFor(c, optsFor(entry, store));
}

/** Official meetings for a stored entry, ignoring the student's edits. */
export function officialMeetingsForEntry(entry, store) {
  const c = findCourse(entry.code);
  if (!c) return [];
  return officialMeetingsFor(c, optsFor(entry, store));
}

export {
  findCourse, meetingsFor, officialMeetingsFor, toMin, fromMin, levelOf,
  isUnscheduled, COURSES, IC_COURSES,
};
