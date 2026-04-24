/* =============================================================
   calendar-data.js — Academic Calendar 2026 (IIT Mandi)
   Source: Final_Calendar_2026.pdf (institute academic calendar).
   Reuses HOLIDAYS_2026 / SPECIAL_DAYS / MID_BREAKS / VACATIONS
   from bus-data.js — no duplication.
   ============================================================= */

import {
  HOLIDAYS_2026,
  SPECIAL_DAYS,
  MID_BREAKS,
  VACATIONS
} from "./bus-data.js";

export { HOLIDAYS_2026, SPECIAL_DAYS, MID_BREAKS, VACATIONS };

/* Event types used for color-coding in calendar.css:
   "holiday" | "exam" | "deadline" | "academic" | "break" | "event" | "festival" */

export const ACADEMIC_EVENTS_2026 = [
  /* ─── Even Semester 2026 ─── */
  { start: "2026-01-05", title: "Classes begin (Even Sem)", type: "academic", note: "Students report to FA. Add/Drop of courses starts." },
  { start: "2026-01-16", title: "Last date to Add/Drop courses", type: "deadline" },
  { start: "2026-02-09", end: "2026-02-20", title: "Midsem TCF Submission", type: "deadline", note: "Submission window: 9 Feb → 20 Feb." },
  { start: "2026-02-25", title: "Mid Sem A & B", type: "exam" },
  { start: "2026-02-26", title: "Mid Sem C & D", type: "exam" },
  { start: "2026-02-27", title: "Mid Sem E & F", type: "exam" },
  { start: "2026-02-28", title: "Mid Sem G & H", type: "exam" },
  { start: "2026-03-05", end: "2026-03-08", title: "Mid Break", type: "break" },
  { start: "2026-03-14", end: "2026-03-16", title: "Expecto", type: "event", note: "Campus fest. Mar 16 = No Instruction Day." },
  { start: "2026-03-19", title: "Last date for showing/seeing midsem answer sheets", type: "deadline" },
  { start: "2026-03-31", title: "Mahavir Jayanti", type: "festival" },
  { start: "2026-04-01", title: "Last date for Research Proposal submission", type: "deadline", note: "For next semester admission advertisement." },
  { start: "2026-04-11", end: "2026-04-13", title: "Exodia", type: "event", note: "Campus cultural fest. Apr 13 = No Instruction Day." },
  { start: "2026-04-20", title: "Final TCF Submission begins", type: "deadline", note: "Open until 30 April." },
  { start: "2026-04-28", title: "Thursday Schedule", type: "academic" },
  { start: "2026-04-29", title: "Friday Schedule · Last day of Teaching", type: "academic" },
  { start: "2026-05-02", title: "End Sem A", type: "exam" },
  { start: "2026-05-03", title: "End Sem B", type: "exam" },
  { start: "2026-05-04", title: "End Sem C", type: "exam" },
  { start: "2026-05-05", title: "End Sem D", type: "exam" },
  { start: "2026-05-06", title: "End Sem E", type: "exam" },
  { start: "2026-05-07", title: "End Sem F", type: "exam" },
  { start: "2026-05-08", title: "End Sem G", type: "exam" },
  { start: "2026-05-09", title: "End Sem H", type: "exam" },
  { start: "2026-05-15", title: "Last date for showing/seeing endsem answer sheets", type: "deadline" },
  { start: "2026-05-18", title: "Final CCM", type: "academic" },
  { start: "2026-05-19", title: "Grade Submission", type: "deadline" },
  { start: "2026-05-22", title: "Last date for Makeup Exams", type: "deadline" },
  { start: "2026-05-26", title: "Grade submission (makeup exam cases)", type: "deadline" },
  { start: "2026-05-11", title: "Vacation begins for Students", type: "break", note: "Post end-sem vacation. Summer term classes begin 1 June." },
  { start: "2026-05-27", title: "Convocation (Proposed)", type: "event" },

  /* ─── Summer Term 2026 ─── */
  { start: "2026-06-01", title: "Summer Term Classes Begin", type: "academic" },
  { start: "2026-06-11", end: "2026-07-31", title: "Vacation (Even Semester)", type: "break" },
  { start: "2026-07-19", title: "Last day of Teaching — Summer Term", type: "academic" },
  { start: "2026-07-20", end: "2026-07-25", title: "Summer End Sem / Supplementary Exams", type: "exam" },
  { start: "2026-07-30", title: "Grade submission (summer / pending grades)", type: "deadline" },

  /* ─── Odd Semester 2026 ─── */
  { start: "2026-08-03", title: "Classes begin (Odd Sem)", type: "academic", note: "Students report to FA. Add/Drop of courses starts." },
  { start: "2026-09-04", title: "Friday Schedule", type: "academic" },
  { start: "2026-09-14", end: "2026-09-24", title: "Mid Sem TCF Submission", type: "deadline", note: "Submission window: 14 Sep → 24 Sep." },
  { start: "2026-09-18", title: "Last date to Add/Drop courses", type: "deadline" },
  { start: "2026-10-03", end: "2026-10-06", title: "Mid Break", type: "break" },
  { start: "2026-10-09", end: "2026-10-11", title: "RANN-NEETI", type: "event", note: "Campus sports fest. No Instruction Days." },
  { start: "2026-10-23", title: "Mid Sem A & B", type: "exam" },
  { start: "2026-10-24", title: "Mid Sem C & D", type: "exam" },
  { start: "2026-10-25", title: "Mid Sem E & F", type: "exam" },
  { start: "2026-10-26", end: "2026-10-28", title: "Mid Break", type: "break" },
  { start: "2026-10-28", title: "Mid Sem G & H", type: "exam" },
  { start: "2026-11-16", title: "Friday Schedule", type: "academic" },
  { start: "2026-11-17", title: "Final TCF Submission begins", type: "deadline", note: "Open until 28 November." },
  { start: "2026-11-23", title: "Friday Schedule", type: "academic" },
  { start: "2026-11-26", title: "Last day of Teaching", type: "academic" },
  { start: "2026-11-28", title: "End Sem A", type: "exam" },
  { start: "2026-11-29", title: "End Sem B", type: "exam" },
  { start: "2026-11-30", title: "End Sem C", type: "exam" },
  { start: "2026-12-01", title: "End Sem D", type: "exam" },
  { start: "2026-12-02", title: "End Sem E", type: "exam" },
  { start: "2026-12-03", title: "End Sem F", type: "exam" },
  { start: "2026-12-04", title: "End Sem G", type: "exam" },
  { start: "2026-12-05", title: "End Sem H", type: "exam" },
  { start: "2026-12-07", title: "Vacation begins for Students", type: "break" },
  { start: "2026-12-07", end: "2026-12-31", title: "Vacation (Odd Semester)", type: "break" },
  { start: "2026-12-11", title: "Last date for showing/seeing endsem answer sheets", type: "deadline" },
  { start: "2026-12-14", title: "Final CCM", type: "academic" },
  { start: "2026-12-15", title: "Grade Submission", type: "deadline" },
  { start: "2026-12-17", title: "Last date for Makeup Exams", type: "deadline" },
  { start: "2026-12-22", title: "Grade submission (makeup exam cases)", type: "deadline" }
];

/* ─── Holiday labels (for title lookup from ISO date) ─── */
const HOLIDAY_LABELS = {
  "2026-01-26": "Republic Day",
  "2026-03-03": "Holika Dahan",
  "2026-03-21": "Id-ul-Fitr",
  "2026-03-26": "Ram Navami",
  "2026-03-31": "Mahavir Jayanti",
  "2026-04-03": "Good Friday",
  "2026-04-14": "Ambedkar Jayanti",
  "2026-05-01": "Budh Purnima",
  "2026-06-27": "Bakrid",
  "2026-07-26": "Muharram",
  "2026-08-15": "Independence Day",
  "2026-08-26": "Milad-un-Nabi",
  "2026-09-04": "Janmashtami",
  "2026-10-02": "Gandhi Jayanti",
  "2026-10-20": "Dussehra",
  "2026-11-08": "Diwali",
  "2026-11-24": "Guru Nanak Birthday",
  "2026-12-25": "Christmas"
};

const SPECIAL_DAY_LABELS = {
  monday: "Monday Schedule",
  tuesday: "Tuesday Schedule",
  wednesday: "Wednesday Schedule",
  thursday: "Thursday Schedule",
  friday: "Friday Schedule",
  saturday: "Saturday Schedule",
  sunday: "Sunday Schedule"
};

/* ─── Helpers ─── */

/** Local ISO (YYYY-MM-DD) without timezone drift. */
export function toISO(d) {
  return d.getFullYear() + "-" +
    String(d.getMonth() + 1).padStart(2, "0") + "-" +
    String(d.getDate()).padStart(2, "0");
}

function inRange(iso, start, end) {
  if (!end) return iso === start;
  return iso >= start && iso <= end;
}

/**
 * Return every "built-in" event (holidays + bus-data + academic) that
 * covers this date. Shape: { title, type, note? }
 * Personal events are added separately by calendar.js.
 */
export function getBuiltInEventsForDate(iso) {
  const out = [];

  if (HOLIDAYS_2026.includes(iso)) {
    out.push({ title: HOLIDAY_LABELS[iso] || "Holiday", type: "holiday" });
  }

  if (SPECIAL_DAYS[iso]) {
    const key = SPECIAL_DAYS[iso];
    out.push({ title: SPECIAL_DAY_LABELS[key] || (key + " Schedule"), type: "academic" });
  }

  if (MID_BREAKS.includes(iso)) {
    out.push({ title: "Mid Break", type: "break" });
  }

  for (const v of Object.values(VACATIONS)) {
    if (inRange(iso, v.start, v.end)) {
      out.push({ title: "Vacation", type: "break" });
      break;
    }
  }

  for (const e of ACADEMIC_EVENTS_2026) {
    if (inRange(iso, e.start, e.end)) {
      // Avoid duplicate holiday/break entries already added above.
      if (e.type === "holiday" && HOLIDAYS_2026.includes(iso)) continue;
      if (e.type === "break" && MID_BREAKS.includes(iso)) continue;
      out.push({ title: e.title, type: e.type, note: e.note });
    }
  }

  // De-duplicate by (title + type) — vacation/break merges from multiple sources
  const seen = new Set();
  return out.filter(e => {
    const k = e.type + "|" + e.title;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** All built-in events whose start (or range) falls inside [fromISO, toISO]. */
export function getBuiltInEventsInRange(fromISO, toISO_) {
  const hits = [];
  const from = fromISO, to = toISO_;

  // Expand holiday entries
  for (const iso of HOLIDAYS_2026) {
    if (iso >= from && iso <= to) {
      hits.push({ date: iso, title: HOLIDAY_LABELS[iso] || "Holiday", type: "holiday" });
    }
  }

  // Academic events
  for (const e of ACADEMIC_EVENTS_2026) {
    const s = e.start, ed = e.end || e.start;
    if (ed >= from && s <= to) {
      const showDate = s >= from ? s : from;
      hits.push({ date: showDate, title: e.title, type: e.type, note: e.note, start: s, end: ed });
    }
  }

  // Special day overrides
  for (const [iso, label] of Object.entries(SPECIAL_DAYS)) {
    if (iso >= from && iso <= to) {
      hits.push({ date: iso, title: SPECIAL_DAY_LABELS[label] || (label + " Schedule"), type: "academic" });
    }
  }

  hits.sort((a, b) => a.date.localeCompare(b.date));
  return hits;
}
