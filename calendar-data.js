/* =============================================================
   calendar-data.js — Academic Calendar 2026 + 2027 (IIT Mandi)
   Source: Final_Calendar_2026.pdf and Calendar_2027.pdf
   (academics.iitmandi.ac.in/calendar), checked cell by cell, plus the
   institute's live Google Calendar (calendar@iitmandi.ac.in), which carries
   the 2026 revisions made after the PDF was issued (marked "revised").
   Reuses HOLIDAYS / SPECIAL_DAYS / MID_BREAKS / VACATIONS
   from bus-data.js — no duplication.
   ============================================================= */

import {
  HOLIDAYS,
  HOLIDAYS_2026,
  HOLIDAYS_2027,
  SPECIAL_DAYS,
  MID_BREAKS,
  VACATIONS
} from "./bus-data.js";

export { HOLIDAYS, HOLIDAYS_2026, HOLIDAYS_2027, SPECIAL_DAYS, MID_BREAKS, VACATIONS };

/** Calendar years the app has official data for. */
export const CALENDAR_YEARS = [2026, 2027];

/* Event types used for color-coding in calendar.css:
   "holiday" | "exam" | "deadline" | "academic" | "break" | "event" | "festival" */

export const ACADEMIC_EVENTS_2026 = [
  /* ─── Even Semester 2026 ─── */
  { start: "2026-01-05", title: "Classes begin (Even Sem)", type: "academic", note: "Students report to FA. Add/Drop of courses starts." },
  { start: "2026-01-16", title: "Last date to Add/Drop courses", type: "deadline" },
  { start: "2026-02-09", end: "2026-02-20", title: "Midsem TCF Submission", type: "deadline", note: "Submission window: 9 Feb → 20 Feb." },
  { start: "2026-02-21", title: "Tuesday Schedule", type: "academic", note: "Saturday follows Tuesday's timetable, to compensate for 24 Feb (revised)." },
  { start: "2026-02-24", title: "Mid Sem E & F", type: "exam", note: "Moved from 27 Feb (revised)." },
  { start: "2026-02-25", title: "Mid Sem A & B", type: "exam" },
  { start: "2026-02-26", title: "Mid Sem C & D", type: "exam" },
  { start: "2026-02-27", title: "No Instruction Day (Foundation Day)", type: "event", note: "Revised calendar." },
  { start: "2026-02-28", title: "Mid Sem G & H", type: "exam" },
  { start: "2026-03-01", end: "2026-03-08", title: "Mid Break", type: "break" },
  { start: "2026-03-14", end: "2026-03-16", title: "Expecto", type: "event", note: "Campus fest. Mar 16 = No Instruction Day." },
  { start: "2026-03-12", title: "Last date for showing/seeing midsem answer sheets", type: "deadline" },
  { start: "2026-04-01", title: "Last date for Research Proposal submission", type: "deadline", note: "For next semester admission advertisement." },
  { start: "2026-04-11", end: "2026-04-13", title: "Exodia", type: "event", note: "Campus cultural fest. Apr 13 = No Instruction Day." },
  { start: "2026-04-20", title: "Final TCF Submission begins", type: "deadline", note: "Open until 30 April." },
  { start: "2026-04-28", title: "Thursday Schedule", type: "academic" },
  { start: "2026-04-29", title: "Last day of Teaching", type: "academic" },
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

  /* ─── Summer Term 2026 ─── */
  { start: "2026-06-01", title: "Summer Term Classes Begin", type: "academic" },
  { start: "2026-06-20", title: "14th Convocation", type: "event", note: "Revised (the PDF proposed 27 Jun)." },
  { start: "2026-07-17", title: "Last day of Teaching — Summer Term", type: "academic" },
  { start: "2026-07-20", end: "2026-07-24", title: "Summer End Sem / Supplementary Exams", type: "exam" },
  { start: "2026-07-30", title: "Grade submission (summer / pending grades)", type: "deadline" },

  /* ─── Odd Semester 2026 ─── */
  { start: "2026-08-03", title: "Classes begin (Odd Sem)", type: "academic", note: "Students report to FA. Add/Drop of courses starts." },
  { start: "2026-08-14", title: "Last date to Add/Drop courses", type: "deadline" },
  { start: "2026-09-14", end: "2026-09-24", title: "Mid Sem TCF Submission", type: "deadline", note: "Submission window: 14 Sep → 24 Sep." },
  { start: "2026-09-23", title: "Mid Sem A & B", type: "exam" },
  { start: "2026-09-24", title: "Mid Sem C & D", type: "exam" },
  { start: "2026-09-25", title: "Mid Sem E & F", type: "exam" },
  { start: "2026-09-26", title: "Mid Sem G & H", type: "exam" },
  { start: "2026-09-27", end: "2026-10-04", title: "Mid Break", type: "break" },
  { start: "2026-10-01", title: "Last date for Research Proposal submission", type: "deadline", note: "For next semester admission advertisement." },
  { start: "2026-10-07", title: "Last date for showing/seeing midsem answer sheets", type: "deadline" },
  { start: "2026-10-16", end: "2026-10-18", title: "RANN-NEETI", type: "event", note: "Campus sports fest. Oct 16 = No Instruction Day. Revised (the PDF had 9–11 Oct)." },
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

export const ACADEMIC_EVENTS_2027 = [
  /* ─── Even Semester 2027 ─── */
  { start: "2027-01-08", title: "Classes begin (Even Sem)", type: "academic", note: "Students report to FA. Add/Drop of courses starts." },
  { start: "2027-01-15", title: "Last date to Add/Drop courses", type: "deadline" },
  { start: "2027-02-19", end: "2027-02-26", title: "Midsem TCF Submission", type: "deadline", note: "Submission window: 19 Feb → 26 Feb." },
  { start: "2027-03-02", title: "Mid Sem A & B", type: "exam" },
  { start: "2027-03-03", title: "Mid Sem C & D", type: "exam" },
  { start: "2027-03-04", title: "Mid Sem E & F", type: "exam" },
  { start: "2027-03-05", title: "Mid Sem G & H", type: "exam" },
  { start: "2027-03-06", end: "2027-03-07", title: "Mid Sem free / no slot", type: "academic" },
  { start: "2027-03-12", title: "Last date for showing/seeing midsem answer sheets", type: "deadline" },
  { start: "2027-03-13", end: "2027-03-15", title: "Xpecto", type: "event", note: "Campus fest. Mar 15 = No Instruction Day." },
  { start: "2027-03-20", end: "2027-03-26", title: "Mid Break", type: "break" },
  { start: "2027-04-01", title: "Last date for Research Proposal submission", type: "deadline", note: "For next semester admission advertisement." },
  { start: "2027-04-16", end: "2027-04-18", title: "Exodia", type: "event", note: "Campus cultural fest. Apr 16 = No Instruction Day." },
  { start: "2027-04-29", end: "2027-05-06", title: "End Sem TCF Submission", type: "deadline", note: "Submission window: 29 Apr → 6 May." },
  { start: "2027-05-06", title: "Last day of Teaching", type: "academic" },
  { start: "2027-05-08", title: "End Sem A", type: "exam" },
  { start: "2027-05-09", title: "End Sem B", type: "exam" },
  { start: "2027-05-10", title: "End Sem C", type: "exam" },
  { start: "2027-05-11", title: "End Sem D", type: "exam" },
  { start: "2027-05-12", title: "End Sem E", type: "exam" },
  { start: "2027-05-13", title: "End Sem F", type: "exam" },
  { start: "2027-05-14", title: "End Sem G", type: "exam" },
  { start: "2027-05-15", title: "End Sem H", type: "exam" },
  { start: "2027-05-16", title: "End Sem free / no slot", type: "academic" },
  { start: "2027-05-18", title: "End Sem free / no slot", type: "academic" },
  { start: "2027-05-24", title: "Last date for Makeup Exams", type: "deadline" },
  { start: "2027-05-25", title: "Last date for showing/seeing endsem answer sheets", type: "deadline" },
  { start: "2027-05-26", title: "Vacation begins for Students", type: "break" },
  { start: "2027-05-27", title: "CCM", type: "academic" },
  { start: "2027-05-28", title: "Grade Submission", type: "deadline" },

  /* ─── Summer Term 2027 ─── */
  { start: "2027-06-01", title: "Summer Term Classes Begin", type: "academic" },
  { start: "2027-06-15", title: "Convocation week", type: "event" },
  { start: "2027-06-17", end: "2027-06-18", title: "Convocation week", type: "event" },
  { start: "2027-07-16", title: "Last day of Teaching — Summer Term", type: "academic" },
  { start: "2027-07-19", end: "2027-07-23", title: "Summer End Sem / Supplementary Exams", type: "exam" },
  { start: "2027-07-30", title: "Grade submission (summer / pending grades)", type: "deadline" },

  /* ─── Odd Semester 2027 ─── */
  { start: "2027-08-02", title: "Classes begin (Odd Sem)", type: "academic", note: "Students report to FA. Add/Drop of courses starts." },
  { start: "2027-08-06", title: "Last date to Add/Drop courses", type: "deadline" },
  { start: "2027-09-10", end: "2027-09-18", title: "Mid Sem TCF Submission", type: "deadline", note: "Submission window: 10 Sep → 18 Sep." },
  { start: "2027-09-21", title: "Mid Sem A & B", type: "exam" },
  { start: "2027-09-22", title: "Mid Sem C & D", type: "exam" },
  { start: "2027-09-23", title: "Mid Sem E & F", type: "exam" },
  { start: "2027-09-24", title: "Mid Sem G & H", type: "exam" },
  { start: "2027-09-25", end: "2027-09-26", title: "Mid Sem free / no slot", type: "academic" },
  { start: "2027-10-01", title: "Last date for Research Proposal submission", type: "deadline", note: "For next semester admission advertisement." },
  { start: "2027-10-04", title: "Last date for showing/seeing midsem answer sheets", type: "deadline" },
  { start: "2027-10-15", end: "2027-10-17", title: "RANN-NEETI", type: "event", note: "Campus sports fest. Oct 15 = No Instruction Day." },
  { start: "2027-10-23", end: "2027-10-29", title: "Mid Break", type: "break" },
  { start: "2027-11-12", end: "2027-11-19", title: "End Sem TCF Submission", type: "deadline", note: "Submission window: 12 Nov → 19 Nov." },
  { start: "2027-11-20", title: "Last day of Teaching", type: "academic", note: "Saturday — follows Friday schedule." },
  { start: "2027-11-22", title: "End Sem A", type: "exam" },
  { start: "2027-11-23", title: "End Sem B", type: "exam" },
  { start: "2027-11-24", title: "End Sem C", type: "exam" },
  { start: "2027-11-25", title: "End Sem D", type: "exam" },
  { start: "2027-11-26", title: "End Sem E", type: "exam" },
  { start: "2027-11-27", title: "End Sem F", type: "exam" },
  { start: "2027-11-28", title: "End Sem G", type: "exam" },
  { start: "2027-11-29", title: "End Sem H", type: "exam" },
  { start: "2027-11-30", end: "2027-12-01", title: "End Sem free / no slot", type: "academic" },
  { start: "2027-12-06", title: "Last date for Makeup Exams", type: "deadline" },
  { start: "2027-12-07", title: "Last date for showing/seeing endsem answer sheets", type: "deadline" },
  { start: "2027-12-08", title: "Vacation begins for Students", type: "break" },
  { start: "2027-12-08", end: "2027-12-31", title: "Vacation (Odd Semester)", type: "break" },
  { start: "2027-12-09", title: "CCM", type: "academic" },
  { start: "2027-12-10", title: "Grade Submission", type: "deadline" }
];

/* Teaching terms, straight from the two PDFs: classes begin → last day of
   teaching → last end-sem exam. Drives the calendar's "now" summary. */
export const SEMESTERS = [
  { name: "Even Semester 2026", start: "2026-01-05", lastTeaching: "2026-04-29", examsEnd: "2026-05-09" },
  { name: "Summer Term 2026",   start: "2026-06-01", lastTeaching: "2026-07-17", examsEnd: "2026-07-24" },
  { name: "Odd Semester 2026",  start: "2026-08-03", lastTeaching: "2026-11-26", examsEnd: "2026-12-05" },
  { name: "Even Semester 2027", start: "2027-01-08", lastTeaching: "2027-05-06", examsEnd: "2027-05-15" },
  { name: "Summer Term 2027",   start: "2027-06-01", lastTeaching: "2027-07-16", examsEnd: "2027-07-23" },
  { name: "Odd Semester 2027",  start: "2027-08-02", lastTeaching: "2027-11-20", examsEnd: "2027-11-29" }
];

/** Every academic event, all calendar years, in date order. */
export const ACADEMIC_EVENTS = [...ACADEMIC_EVENTS_2026, ...ACADEMIC_EVENTS_2027]
  .sort((a, b) => a.start.localeCompare(b.start));

/* ─── Holiday labels (for title lookup from ISO date) ─── */
const HOLIDAY_LABELS = {
  "2026-01-26": "Republic Day",
  "2026-03-02": "Holika Dahan",
  "2026-03-21": "Id-ul-Fitr",
  "2026-03-26": "Ram Navami",
  "2026-03-31": "Mahavir Jayanti",
  "2026-04-03": "Good Friday",
  "2026-05-01": "Budh Purnima",
  "2026-05-27": "Bakrid",
  "2026-06-26": "Muharram",
  "2026-08-15": "Independence Day",
  "2026-08-26": "Milad-un-Nabi",
  "2026-09-04": "Janmashtami",
  "2026-10-02": "Gandhi Jayanti",
  "2026-10-20": "Dussehra",
  "2026-11-08": "Diwali",
  "2026-11-24": "Guru Nanak Birthday",
  "2026-12-25": "Christmas",
  "2027-01-26": "Republic Day",
  "2027-03-10": "Id-ul-Fitr",
  "2027-03-23": "Holika Dahan",
  "2027-03-26": "Good Friday",
  "2027-04-15": "Ram Navami",
  "2027-04-19": "Mahavir Jayanti",
  "2027-05-17": "Id-ul-Zuha (Bakrid)",
  "2027-05-20": "Buddha Purnima",
  "2027-06-16": "Muharram",
  "2027-08-15": "Independence Day & Milad-un-Nabi",
  "2027-08-25": "Janmashtami",
  "2027-10-02": "Gandhi Jayanti",
  "2027-10-09": "Dussehra",
  "2027-10-29": "Diwali",
  "2027-11-14": "Guru Nanak Birthday",
  "2027-12-25": "Christmas"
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

  if (HOLIDAYS.includes(iso)) {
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

  for (const e of ACADEMIC_EVENTS) {
    if (inRange(iso, e.start, e.end)) {
      // Avoid duplicate holiday/break entries already added above.
      if (e.type === "holiday" && HOLIDAYS.includes(iso)) continue;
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
  for (const iso of HOLIDAYS) {
    if (iso >= from && iso <= to) {
      hits.push({ date: iso, title: HOLIDAY_LABELS[iso] || "Holiday", type: "holiday" });
    }
  }

  // Academic events
  for (const e of ACADEMIC_EVENTS) {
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
