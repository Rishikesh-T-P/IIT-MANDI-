/**
 * bus-data.js — IIT Mandi Campus Bus Schedule & Academic Calendar
 * Compiled from official Institute Vehicle Schedule (effective 1 August 2026)
 * and Academic Calendar 2026.
 *
 * ALL schedule data is hardcoded — zero Firestore reads for schedule lookups.
 */

/* ── ROUTE STOPS (Mandi → North, official stoppage list w.e.f 01.08.2026) ── */
export const STOPS = [
  "Mandav Complex, Mandi",
  "Bhimakali Temple Bhiuli (near Bridge)",
  "Bus Stop (Old Mandi)",
  "Bus Stop (Victoria Bridge)",
  "Mandi-Kamand-Joginder Crossway",
  "Khaliar (Radha Swami Satsang)",
  "Link Road to Saamwal Village",
  "Bijani Naala",
  "Upper Bijani",
  "Lower Runjh",
  "Upper Runjh",
  "Bade Dhaar (Bahala)",
  "Katindhi",
  "Garpa Guest House Crossway",
  "Old Director's Office",
  "D1 Mess – C1 – South OAT",
  "A9–A11 Bus Stop (new route)",
  "North Campus (A18 Security Post)"
];

/* ── SHUTTLE SCHEDULE (w.e.f 01.08.2026) ───────────────────────────────
   The institute no longer publishes per-bus shuttle timetables. One shuttle
   departs each campus every 15 min on weekdays (Mon–Fri) and every 30 min on
   weekends/holidays, 07:30 → 22:00. Most shuttle slots have no published bus
   letter and carry the generic "Shuttle" chip; the weekday morning departures
   in EXTRA_WD_S2N below additionally run a lettered bus at the same time.
   09:15 South→North and 18:30 North→South run as ordinary departures. They
   were tagged "via old road (extra)" while the South Campus New Bridge was
   under construction; that diversion ended when the new road opened, so the
   tag is gone. The 09:15 entry is still inserted explicitly because the
   weekend grid is 30-min (09:00 / 09:30) and would otherwise not contain it. */
const genSlots = (start, end, step) => {
  const out = [];
  for (let m = parseTime(start); m <= parseTime(end); m += step) out.push({ t: fmtTime(m), b: ["Shuttle"] });
  return out;
};
/* Guarantee a departure exists on a grid, without attaching any note. */
const ensureSlot = (arr, t) => {
  if (arr.some(s => s.t === t)) return;
  arr.push({ t, b: ["Shuttle"] });
  arr.sort((a, b) => parseTime(a.t) - parseTime(b.t));
};

const WD_S2N = genSlots("07:30", "22:00", 15); // South to North, Mon–Fri
const WD_N2S = genSlots("07:30", "22:00", 15); // North to South, Mon–Fri
const WE_S2N = genSlots("07:30", "22:00", 30); // Sat, Sun & Hol
const WE_N2S = genSlots("07:30", "22:00", 30);

ensureSlot(WD_S2N, "09:15");
ensureSlot(WD_N2S, "18:30");
ensureSlot(WE_S2N, "09:15");
ensureSlot(WE_N2S, "18:30");

/* EXTRA morning buses on the weekday South → North grid (institute notice,
   Aug 2026). These run IN ADDITION to the regular interval shuttle at the same
   time — so 09:15 is the shuttle *and* Bus E, two vehicles, not a relabelled
   one. They are appended to the slot's bus list rather than replacing it; the
   15-min grid itself is unchanged. */
const EXTRA_WD_S2N = {
  "09:15": ["E"],
  "09:45": ["F"],
  "10:00": ["C"],
  "10:15": ["F"],
  "10:45": ["F"],
  "11:00": ["C"]
};
/* Append extra buses to a slot, keeping whatever already runs at that time. */
const addBuses = (arr, t, letters) => {
  const row = arr.find(s => s.t === t);
  if (row) { for (const l of letters) if (!row.b.includes(l)) row.b.push(l); }
  else { arr.push({ t, b: ["Shuttle", ...letters] }); arr.sort((a, b) => parseTime(a.t) - parseTime(b.t)); }
};
for (const [t, letters] of Object.entries(EXTRA_WD_S2N)) addBuses(WD_S2N, t, letters);

/* ─────────────────────────────────────────────────────────────────────────
   SUMMER 2026 SCHEDULE (sem-gap)
   Effective 11 May 2026 → 31 Jul 2026 inclusive (window shortened: the new
   Institute Vehicle Schedule takes effect 1 Aug 2026). After 31 Jul the
   interval-based arrays above take over automatically — no manual swap.
   Source: Institute Vehicle Schedule w.e.f 11.05.2026.pdf
   Each row: { t: "HH:MM", b: [bus codes], d: "ms" | "sh" | "all" | "sat" | "monfri" | "satsunhol" }
     ms  = Mon-Sat (excludes Sun & Hol)
     sh  = Sun & Hol
     all = Mon-Sun & Hol
   ───────────────────────────────────────────────────────────────────────── */
const SUMMER_START = "2026-05-11";
const SUMMER_END   = "2026-07-31";

const SUMMER_S2N = [
  // Between South & North Campus — South → North column
  { t: "07:45", b: ["A"], d: "all" },
  { t: "08:15", b: ["A"], d: "all" },
  { t: "08:30", b: ["B"], d: "all" },
  { t: "08:45", b: ["D"], d: "all" },
  { t: "08:45", b: ["E", "F", "G"], d: "ms" },
  { t: "08:45", b: ["E", "F"], d: "sh" },
  { t: "09:15", b: ["I", "J"], d: "ms" },
  { t: "09:15", b: ["A"], d: "sh" },
  { t: "09:45", b: ["K", "M"], d: "ms" },
  { t: "09:45", b: ["B"], d: "sh" },
  { t: "10:15", b: ["I", "J"], d: "ms" },
  { t: "10:15", b: ["A"], d: "sh" },
  { t: "10:45", b: ["K", "M"], d: "ms" },
  { t: "10:45", b: ["B"], d: "sh" },
  { t: "11:15", b: ["I", "J"], d: "ms" },
  { t: "11:15", b: ["E"], d: "sh" },
  { t: "11:45", b: ["K", "M"], d: "ms" },
  { t: "11:45", b: ["A"], d: "sh" },
  { t: "12:15", b: ["E"], d: "sh" },
  { t: "12:45", b: ["A"], d: "all" },
  { t: "13:15", b: ["B"], d: "all" },
  { t: "13:45", b: ["F"], d: "all" },
  { t: "14:15", b: ["E"], d: "all" },
  { t: "14:45", b: ["F"], d: "all" },
  { t: "15:15", b: ["D"], d: "all" },
  { t: "15:45", b: ["C"], d: "ms" },
  { t: "15:45", b: ["F"], d: "sh" },
  { t: "16:15", b: ["D"], d: "all" },
  { t: "16:45", b: ["C"], d: "ms" },
  { t: "16:45", b: ["H"], d: "sh" },
  { t: "17:15", b: ["D"], d: "all" },
  { t: "17:45", b: ["C"], d: "ms" },
  { t: "17:45", b: ["C"], d: "sh" },
  { t: "18:15", b: ["N"], d: "ms" },
  { t: "18:15", b: ["D"], d: "sh" },
  { t: "18:45", b: ["L"], d: "ms" },
  { t: "18:45", b: ["C"], d: "sh" },
  { t: "19:15", b: ["N"], d: "ms" },
  { t: "19:15", b: ["D"], d: "sh" },
  { t: "19:45", b: ["L"], d: "ms" },
  { t: "19:45", b: ["C"], d: "sh" },
  { t: "20:15", b: ["D"], d: "all" },
  { t: "20:45", b: ["C"], d: "all" },
  { t: "21:15", b: ["D"], d: "all" },
  { t: "21:45", b: ["C"], d: "all" },
  { t: "22:00", b: ["D"], d: "all" }
];

const SUMMER_N2S = [
  // Between South & North Campus — North → South column
  { t: "07:45", b: ["H"], d: "all" },
  { t: "08:15", b: ["B"], d: "all" },
  { t: "08:30", b: ["A"], d: "all" },
  { t: "09:00", b: ["B"], d: "all" },
  { t: "09:15", b: ["E"], d: "ms" },
  { t: "09:45", b: ["I", "J"], d: "ms" },
  { t: "09:45", b: ["A"], d: "sh" },
  { t: "10:15", b: ["K", "M"], d: "ms" },
  { t: "10:15", b: ["B"], d: "sh" },
  { t: "10:45", b: ["I", "J"], d: "ms" },
  { t: "10:45", b: ["A"], d: "sh" },
  { t: "11:15", b: ["K", "M"], d: "ms" },
  { t: "11:15", b: ["B"], d: "sh" },
  { t: "11:45", b: ["I", "J"], d: "ms" },
  { t: "11:45", b: ["E"], d: "sh" },
  { t: "12:15", b: ["A", "I", "J"], d: "ms" },
  { t: "12:15", b: ["A"], d: "sh" },
  { t: "12:45", b: ["E"], d: "ms" },
  { t: "12:45", b: ["E"], d: "sh" },
  { t: "13:15", b: ["A"], d: "all" },
  { t: "13:45", b: ["B"], d: "all" },
  { t: "14:15", b: ["F"], d: "all" },
  { t: "14:45", b: ["E"], d: "all" },
  { t: "15:15", b: ["F"], d: "all" },
  { t: "15:45", b: ["D"], d: "all" },
  { t: "16:15", b: ["C"], d: "ms" },
  { t: "16:15", b: ["H"], d: "sh" },
  { t: "16:45", b: ["D"], d: "all" },
  { t: "17:15", b: ["C"], d: "ms" },
  { t: "17:15", b: ["C"], d: "sh" },
  { t: "17:45", b: ["D"], d: "all" },
  { t: "18:15", b: ["L"], d: "ms" },
  { t: "18:15", b: ["C"], d: "sh" },
  { t: "18:45", b: ["N"], d: "ms" },
  { t: "18:45", b: ["D"], d: "sh" },
  { t: "19:15", b: ["L"], d: "ms" },
  { t: "19:15", b: ["C"], d: "sh" },
  { t: "19:45", b: ["N"], d: "ms" },
  { t: "19:45", b: ["D"], d: "sh" },
  { t: "20:15", b: ["C"], d: "ms" },
  { t: "20:15", b: ["C"], d: "sh" },
  { t: "20:45", b: ["D"], d: "all" },
  { t: "21:15", b: ["C"], d: "all" },
  { t: "21:45", b: ["D"], d: "all" }
];

// Mandi ↔ North/South under the summer schedule
const SUMMER_MANDI = [
  { days: "all",       dir: "toNorth", dep: "07:00", arr: "07:45", b: "A" },
  { days: "all",       dir: "toMandi", dep: "07:00", arr: "07:10", b: "E" },
  { days: "monsat",    dir: "toNorth", dep: "08:00", arr: "08:45", b: ["E", "F", "G"] },
  { days: "sunhol",    dir: "toNorth", dep: "08:00", arr: "08:45", b: ["E", "F"] },
  { days: "all",       dir: "toMandi", dep: "09:00", arr: "09:10", b: "F" },
  { days: "all",       dir: "toNorth", dep: "10:00", arr: "10:45", b: "F" },
  { days: "all",       dir: "toMandi", dep: "11:00", arr: "11:10", b: "H" },
  { days: "sunhol",    dir: "toMandi", dep: "11:00", arr: "11:10", b: "D" },
  { days: "all",       dir: "toNorth", dep: "12:00", arr: "12:45", b: "H" },
  { days: "sunhol",    dir: "toNorth", dep: "13:00", arr: "13:45", b: "D" },
  { days: "monsat",    dir: "toMandi", dep: "14:00", arr: "14:10", b: "G" },
  { days: "sunhol",    dir: "toMandi", dep: "14:00", arr: "14:10", b: "C" },
  { days: "sat",       dir: "toMandi", dep: "14:00", arr: "14:10", b: "H" },
  { days: "sat",       dir: "toNorth", dep: "15:00", arr: "15:45", b: "H" },
  { days: "monsat",    dir: "toNorth", dep: "15:15", arr: "16:00", b: "G" },
  { days: "sunhol",    dir: "toNorth", dep: "15:15", arr: "16:00", b: "C" },
  { days: "all",       dir: "toMandi", dep: "16:10", arr: "16:20", b: ["A", "B"] },
  { days: "satsunhol", dir: "toMandi", dep: "17:00", arr: "17:10", b: "E" },
  { days: "all",       dir: "toNorth", dep: "17:10", arr: "17:55", b: ["A", "B"] },
  { days: "monfri",    dir: "toMandi", dep: "17:40", arr: "17:50", b: ["E", "F", "G"] },
  { days: "satsunhol", dir: "toMandi", dep: "17:40", arr: "17:50", b: "F" },
  { days: "all",       dir: "toMandi", dep: "18:00", arr: "18:10", b: "H" },
  { days: "sat",       dir: "toMandi", dep: "18:30", arr: "18:40", b: "G" },
  { days: "all",       dir: "toMandi", dep: "19:00", arr: "19:10", b: "A" },
  { days: "all",       dir: "toNorth", dep: "19:00", arr: "19:45", b: "F" },
  { days: "all",       dir: "toMandi", dep: "20:00", arr: "20:10", b: "F" },
  { days: "all",       dir: "toNorth", dep: "20:00", arr: "20:45", b: "H" },
  { days: "all",       dir: "toNorth", dep: "21:00", arr: "21:45", b: "E" },
  { days: "satsunhol", dir: "toNorth", dep: "21:00", arr: "21:45", b: "G" }
];

/** Returns true if the given ISO date string falls inside the summer override window. */
export function isSummerSchedule(dateStr) {
  const iso = dateStr || (() => {
    const d = new Date();
    const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), dd = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${dd}`;
  })();
  return iso >= SUMMER_START && iso <= SUMMER_END;
}

export const SUMMER_WINDOW = { start: SUMMER_START, end: SUMMER_END };

/** Day classification under the summer (sem-gap) schedule: "ms" (Mon-Sat) or "sh" (Sun & Hol).
 *  IMPORTANT: the summer schedule IS the vacation schedule — the semester-break
 *  window itself is NOT a holiday. Only Sundays and gazetted holidays count. */
export function getSummerDayClass(dateStr) {
  const d = dateStr ? new Date(dateStr + "T12:00:00") : new Date();
  const iso = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  return (d.getDay() === 0 || HOLIDAYS.includes(iso)) ? "sh" : "ms";
}

/** Human labels for the day tags used in schedule rows. */
export const DAY_LABELS = {
  all: "Daily", ms: "Mon–Sat", sh: "Sun & Hol",
  monsat: "Mon–Sat", monfri: "Mon–Fri", sunhol: "Sun & Hol",
  sat: "Sat only", satsunhol: "Sat, Sun & Hol"
};

/* ── MANDI ROUTES (w.e.f 01.08.2026 — buses C, D, E, F only) ───────── */
// dir: "toNorth" = Mandi → North (via South), "toMandi" = North (via South) → Mandi
// dep = departure from origin; arr = South Campus time (per the published table)
const MANDI_ALL = [
  // ── Mandi → North (via South) ──
  { days:"all",       dir:"toNorth", dep:"07:00", arr:"07:45", b:"C" },
  { days:"monsat",    dir:"toNorth", dep:"07:45", arr:"08:30", b:["F","D"] },
  { days:"monsat",    dir:"toNorth", dep:"08:00", arr:"08:45", b:"E" },
  { days:"sunhol",    dir:"toNorth", dep:"08:00", arr:"08:45", b:["E","F"] },
  { days:"satsunhol", dir:"toNorth", dep:"10:10", arr:"10:55", b:"D" },
  { days:"all",       dir:"toNorth", dep:"12:00", arr:"12:45", b:"F" },
  { days:"sunhol",    dir:"toNorth", dep:"13:00", arr:"13:45", b:"D" },
  { days:"monsat",    dir:"toNorth", dep:"15:00", arr:"15:45", b:"E" },
  { days:"sunhol",    dir:"toNorth", dep:"15:10", arr:"15:45", b:"C" },
  { days:"sat",       dir:"toNorth", dep:"15:10", arr:"15:55", b:"F" },
  { days:"all",       dir:"toNorth", dep:"17:10", arr:"17:55", b:["C","D"] },
  { days:"all",       dir:"toNorth", dep:"19:00", arr:"19:45", b:"E" },
  { days:"all",       dir:"toNorth", dep:"20:00", arr:"20:45", b:"F" },
  { days:"satsunhol", dir:"toNorth", dep:"21:00", arr:"21:45", b:"D" },
  { days:"all",       dir:"toNorth", dep:"21:10", arr:"21:55", b:"E" },
  // ── North → Mandi (via South) — arr = South time, Mandi ≈ +45 min ──
  { days:"all",       dir:"toMandi", dep:"06:50", arr:"07:00", b:"F" },
  { days:"all",       dir:"toMandi", dep:"07:00", arr:"07:10", b:"E" },
  { days:"satsunhol", dir:"toMandi", dep:"09:10", arr:"09:20", b:"D" },
  { days:"all",       dir:"toMandi", dep:"11:00", arr:"11:10", b:"F" },
  { days:"sunhol",    dir:"toMandi", dep:"11:00", arr:"11:10", b:"D" },
  { days:"sat",       dir:"toMandi", dep:"14:00", arr:"14:10", b:"F" },
  { days:"monsat",    dir:"toMandi", dep:"14:10", arr:"14:10", b:"E" }, // per PDF (dep == South time)
  { days:"sunhol",    dir:"toMandi", dep:"14:10", arr:"14:10", b:"C" }, // per PDF
  { days:"all",       dir:"toMandi", dep:"16:10", arr:"16:20", b:["C","D"] },
  { days:"satsunhol", dir:"toMandi", dep:"17:00", arr:"17:10", b:"E" },
  { days:"monfri",    dir:"toMandi", dep:"17:40", arr:"17:50", b:["E","F"] },
  { days:"satsunhol", dir:"toMandi", dep:"17:40", arr:"17:50", b:"F" },
  { days:"all",       dir:"toMandi", dep:"18:30", arr:"18:40", b:"C" },
  { days:"all",       dir:"toMandi", dep:"19:00", arr:"19:10", b:"D" },
  { days:"all",       dir:"toMandi", dep:"20:10", arr:"20:10", b:"E" }  // per PDF
];

/* ── Bus E retimed w.e.f 10.08.2026 (Transport Section, city traffic) ──
   North → South → Mandi:  departs 14:10 → 14:00  (South stays 14:10, matching
                           the 10-min North→South leg of every other run)
   Return Mandi → South → North: departs 15:00 → 15:15 (South 15:45 → 16:00)
   Applied against the QUERIED date rather than at module load, so the bus
   page's date preview shows the times that will actually run that day. */
const MANDI_RETIME_FROM = "2026-08-10";
const MANDI_RETIMED_ROWS = [
  { dir: "toMandi", dep: "14:10", b: "E", set: { dep: "14:00", arr: "14:10" } },
  { dir: "toNorth", dep: "15:00", b: "E", set: { dep: "15:15", arr: "16:00" } },
];

/** Apply the 10.08.2026 bus-E retiming, keeping rows ordered by dir then dep. */
function applyMandiRetime(rows) {
  const out = rows.map(r => {
    const hit = MANDI_RETIMED_ROWS.find(x => x.dir === r.dir && x.dep === r.dep && x.b === r.b);
    return hit ? { ...r, ...hit.set } : r;
  });
  const dirOrder = ["toNorth", "toMandi"];
  return out.sort((a, b) =>
    dirOrder.indexOf(a.dir) - dirOrder.indexOf(b.dir) || parseTime(a.dep) - parseTime(b.dep));
}

/* ── LOCAL / CIVIL BUS TIMINGS ─────────────────────────────────────── */

// IIT bus between Mandi town and Kamand (South Campus).
// The new list (derived from the 01.08.2026 Mandi table) takes over on 1 Aug;
// until then the summer-era quick list stays live.
const IIT_SHUTTLE_OLD = {
  mandiToKamand: [
    { t: "07:00" }, { t: "08:00" }, { t: "10:00" },
    { t: "15:15" }, { t: "17:00" }, { t: "19:00" }, { t: "20:00" }, { t: "21:00" }
  ],
  kamandToMandi: [
    { t: "07:00" }, { t: "09:00" }, { t: "11:00" },
    { t: "14:00" }, { t: "16:00" }, { t: "17:00", note: "Sat/Sun only" },
    { t: "17:40" }, { t: "18:00" }, { t: "19:00" }, { t: "20:00" }
  ]
};
const IIT_SHUTTLE_NEW = {
  mandiToKamand: [
    { t: "07:00" }, { t: "07:45", note: "Mon–Sat" }, { t: "08:00" },
    { t: "10:10", note: "Sat/Sun/Hol" }, { t: "12:00" }, { t: "13:00", note: "Sun/Hol" },
    { t: "15:00", note: "Mon–Sat" }, { t: "15:10", note: "Sat/Sun/Hol" }, { t: "17:10" },
    { t: "19:00" }, { t: "20:00" }, { t: "21:00", note: "Sat/Sun/Hol" }, { t: "21:10" }
  ],
  kamandToMandi: [
    { t: "07:00" }, { t: "07:10" }, { t: "09:20", note: "Sat/Sun/Hol" },
    { t: "11:10" }, { t: "14:10" }, { t: "16:20" }, { t: "17:10", note: "Sat/Sun/Hol" },
    { t: "17:50" }, { t: "18:40" }, { t: "19:10" }, { t: "20:10" }
  ]
};
/* Same 10.08.2026 retiming, reflected in the Mandi↔Kamand quick list.
   Only the Mandi departure moves (15:00 → 15:15); the Kamand-side 14:10 is
   unchanged, because bus E still reaches South Campus at 14:10 — it is the
   North departure that moved earlier, not the South one. */
const IIT_SHUTTLE_RETIMED = {
  mandiToKamand: IIT_SHUTTLE_NEW.mandiToKamand.map(s =>
    s.t === "15:00" && s.note === "Mon–Sat" ? { ...s, t: "15:15" } : s),
  kamandToMandi: IIT_SHUTTLE_NEW.kamandToMandi,
};
const todayISO_ = localISO(new Date());
export const IIT_MANDI_SHUTTLE =
  todayISO_ >= MANDI_RETIME_FROM ? IIT_SHUTTLE_RETIMED
  : todayISO_ >= "2026-08-01" ? IIT_SHUTTLE_NEW
  : IIT_SHUTTLE_OLD;

// HRTC buses operating through Kamand.
// Source: official Institute Vehicle Schedule w.e.f 01.08.2026 (HRTC table).
// Return timings from the PDF are expanded into their own rows (from = origin).
// toCutoffMin = minutes from origin to the campus-corridor entry (used by the
// map ghost sim for inbound buses); only set where a defensible estimate exists.
export const HRTC = [
  // Outbound from Mandi (all pass the campus corridor first)
  { from: "Mandi", to: "Kullu",     dep: "06:00", type: "HRTC" },
  { from: "Mandi", to: "Parashar",  dep: "07:45", type: "HRTC" },
  { from: "Mandi", to: "Batheri",   dep: "08:15", type: "HRTC" },
  { from: "Mandi", to: "Jawalapur", dep: "11:30", type: "HRTC" },
  { from: "Mandi", to: "Kandlu",    dep: "13:00", type: "HRTC" },
  { from: "Mandi", to: "Kullu",     dep: "14:00", type: "HRTC" },
  { from: "Mandi", to: "Batheri",   dep: "15:00", type: "HRTC" },
  { from: "Mandi", to: "Doohki",    dep: "17:15", type: "HRTC" },
  // Returns toward Mandi
  { from: "Kullu",    to: "Mandi", dep: "06:40", type: "HRTC", toCutoffMin: 100 },
  { from: "Bajoura",  to: "Mandi", dep: "04:30", type: "HRTC", toCutoffMin: 85 },
  { from: "Parashar", to: "Mandi", dep: "13:30", type: "HRTC" },
  { from: "Batheri",  to: "Mandi", dep: "12:00", type: "HRTC" },
  { from: "Kandlu",   to: "Mandi", dep: "16:15", type: "HRTC" },
  { from: "Batheri",  to: "Mandi", dep: "07:00", type: "HRTC" },
  { from: "Doohki",   to: "Mandi", dep: "06:00", type: "HRTC" }
];

/* ── ACADEMIC CALENDAR 2026 + 2027 ─────────────────────────────────── */
/* Source: Final_Calendar_2026.pdf and Calendar_2027.pdf
   (academics.iitmandi.ac.in/calendar). Grey cells on the PDF = holidays.
   2026 revisions from the institute's live Google Calendar are applied. */
export const HOLIDAYS_2026 = [
  "2026-01-26", // Republic Day
  "2026-03-02", // Holika Dahan (revised; the PDF had 3 Mar)
  "2026-03-21", // Id-ul-Fitr
  "2026-03-26", // Ram Navami
  "2026-03-31", // Mahavir Jayanti
  "2026-04-03", // Good Friday
  "2026-05-01", // Budh Purnima
  "2026-05-27", // Bakrid
  "2026-06-26", // Muharram
  "2026-08-15", // Independence Day
  "2026-08-26", // Milad-un-Nabi
  "2026-09-04", // Janmashtami
  "2026-10-02", // Gandhi Jayanti
  "2026-10-20", // Dussehra
  "2026-11-08", // Diwali
  "2026-11-24", // Guru Nanak Birthday
  "2026-12-25"  // Christmas
];

export const HOLIDAYS_2027 = [
  "2027-01-26", // Republic Day
  "2027-03-10", // Id-ul-Fitr
  "2027-03-23", // Holika Dahan
  "2027-03-26", // Good Friday
  "2027-04-15", // Ram Navami
  "2027-04-19", // Mahavir Jayanti
  "2027-05-17", // Id-ul-Zuha (Bakrid)
  "2027-05-20", // Buddha Purnima
  "2027-06-16", // Muharram
  "2027-08-15", // Independence Day & Milad-un-Nabi
  "2027-08-25", // Janmashtami
  "2027-10-02", // Gandhi Jayanti
  "2027-10-09", // Dussehra
  "2027-10-29", // Diwali
  "2027-11-14", // Guru Nanak Birthday
  "2027-12-25"  // Christmas
];

/** Every institute holiday the app knows about (all calendar years). */
export const HOLIDAYS = [...HOLIDAYS_2026, ...HOLIDAYS_2027];

// Days where a different schedule is followed (e.g., Saturday → Monday schedule)
export const SPECIAL_DAYS = {
  "2026-02-21": "tuesday",  // Sat → Tuesday schedule (compensates 24 Feb; revised)
  "2026-04-04": "monday",   // Saturday follows Monday schedule
  "2026-04-28": "thursday", // Tue → Thursday schedule
  "2026-04-29": "friday",   // Wed → Friday schedule (Last day of teaching)
  "2026-09-12": "thursday", // Sat → Thursday schedule (revised)
  "2026-11-16": "friday",   // Mon → Friday schedule
  "2026-11-23": "friday",   // Mon → Friday schedule
  "2027-11-15": "wednesday",// Mon → Wednesday schedule
  "2027-11-20": "friday"    // Sat → Friday schedule (Last day of teaching)
};

// Mid-semester breaks (no classes but buses may run on holiday schedule)
export const MID_BREAKS = [
  // Odd semester mid break (27 Sep – 4 Oct; weekday class-days run holiday schedule.
  // 27 Sep & 4 Oct are Sundays and 2 Oct is Gandhi Jayanti — already non-teaching.)
  "2026-09-28","2026-09-29","2026-09-30","2026-10-01",
  // 2027 even semester mid break (20–26 Mar; 23 & 26 Mar are holidays)
  "2027-03-22","2027-03-24","2027-03-25",
  // 2027 odd semester mid break (23–29 Oct; 29 Oct is Diwali)
  "2027-10-25","2027-10-26","2027-10-27","2027-10-28"
];

// Vacation periods (buses run on holiday schedule)
export const VACATIONS = {
  odd:   { start: "2026-12-07", end: "2026-12-31" },
  odd2027: { start: "2027-12-08", end: "2027-12-31" }
};

/* ── SCHEDULE HELPER FUNCTIONS ─────────────────────────────────────── */

/** Parse "HH:MM" → minutes since midnight */
export function parseTime(str) {
  const [h, m] = str.split(":").map(Number);
  return h * 60 + m;
}

/** Format minutes since midnight → "HH:MM" */
export function fmtTime(mins) {
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

/** Get local ISO date string (YYYY-MM-DD) without timezone issues */
function localISO(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

/** Determine today's schedule type: "weekday" | "weekend" */
export function getTodayType(dateStr) {
  const d = dateStr ? new Date(dateStr + "T12:00:00") : new Date();
  const iso = localISO(d);
  const dow = d.getDay(); // 0=Sun, 6=Sat

  // Summer window: only Sundays & gazetted holidays are "weekend" days —
  // the vacation itself runs the Mon-Sat summer timetable.
  if (isSummerSchedule(iso)) {
    return getSummerDayClass(iso) === "sh" ? "weekend" : "weekday";
  }

  // Check if it's a holiday
  if (HOLIDAYS.includes(iso)) return "weekend";

  // Check mid-breaks and vacations (treated as holiday schedule)
  if (MID_BREAKS.includes(iso)) return "weekend";
  const inVacation = Object.values(VACATIONS).some(v => iso >= v.start && iso <= v.end);
  if (inVacation) return "weekend";

  // Check special day overrides
  if (SPECIAL_DAYS[iso]) {
    // If the override maps to a weekday name, it's a weekday schedule
    return "weekday";
  }

  // Normal: Sun (0) and Sat (6) = weekend
  return (dow === 0 || dow === 6) ? "weekend" : "weekday";
}

/** Get the day category for Mandi routes filtering */
export function getDayCategory(dateStr) {
  const d = dateStr ? new Date(dateStr + "T12:00:00") : new Date();
  const iso = localISO(d);
  const dow = d.getDay();
  const isHol = HOLIDAYS.includes(iso) || MID_BREAKS.includes(iso);
  const inVac = Object.values(VACATIONS).some(v => iso >= v.start && iso <= v.end);

  if (isHol || inVac) return { isSun: dow === 0, isSat: false, isHol: true, isMon: false, isFri: false };
  return { isSun: dow === 0, isSat: dow === 6, isHol: false, isMon: dow === 1, isFri: dow === 5 };
}

/** Get campus shuttle schedule for today.
 *  Between 11 May 2026 → 31 Jul 2026 the institute runs a different
 *  (sem-gap) schedule — `isSummerSchedule()` swaps the dataset
 *  automatically and the new interval arrays take over on 1 Aug. */
export function getShuttleSchedule(dateStr) {
  if (isSummerSchedule(dateStr)) {
    const cls = getSummerDayClass(dateStr);
    const pick = arr => arr.filter(r => r.d === "all" || r.d === cls);
    return {
      type: "summer",
      dayClass: cls, // "ms" | "sh"
      southToNorth: pick(SUMMER_S2N),
      northToSouth: pick(SUMMER_N2S),
      // Unfiltered tables (with day tags) so the UI can show the full week for planning.
      fullSouthToNorth: SUMMER_S2N,
      fullNorthToSouth: SUMMER_N2S
    };
  }
  const type = getTodayType(dateStr);
  return {
    type,
    southToNorth: type === "weekday" ? WD_S2N : WE_S2N,
    northToSouth: type === "weekday" ? WD_N2S : WE_N2S
  };
}

/** Get Mandi route schedule filtered for today.
 *  Honours the May 11–Jul 31 summer override; falls back to MANDI_ALL after. */
export function getMandiSchedule(dateStr, opts) {
  const d = dateStr ? new Date(dateStr + "T12:00:00") : new Date();
  const iso = localISO(d);
  const dow = d.getDay();
  const summer = isSummerSchedule(dateStr);
  // Under the summer schedule the vacation window is NOT a holiday — only
  // Sundays and gazetted holidays trigger the Sun & Hol rows.
  const isHol = summer
    ? HOLIDAYS.includes(iso)
    : HOLIDAYS.includes(iso) || MID_BREAKS.includes(iso)
      || Object.values(VACATIONS).some(v => iso >= v.start && iso <= v.end);
  const isSat = dow === 6 && !isHol;
  const isSun = dow === 0;

  let source = summer ? SUMMER_MANDI : MANDI_ALL;
  if (!summer && iso >= MANDI_RETIME_FROM) source = applyMandiRetime(source);

  const runs = r => {
    switch (r.days) {
      case "all":       return true;
      case "monfri":    return !isSat && !isSun && !isHol;
      case "monsat":    return !isSun && !isHol;
      case "sunhol":    return isSun || isHol;
      case "sat":       return isSat;
      case "satsunhol": return isSat || isSun || isHol;
      default:          return true;
    }
  };

  // opts.all: return every row (annotated with runsToday) so the UI can
  // render the full week with day badges for planning.
  if (opts && opts.all) return source.map(r => ({ ...r, runsToday: runs(r) }));
  return source.filter(runs);
}

/** Get next N upcoming departures from a given location */
export function getNextBuses(fromLocation, count = 10, dateStr) {
  const now = new Date();
  const currentMins = now.getHours() * 60 + now.getMinutes();
  const sched = getShuttleSchedule(dateStr);
  const mandi = getMandiSchedule(dateStr);

  const upcoming = [];

  if (fromLocation === "south" || fromLocation === "all") {
    sched.southToNorth.forEach(s => {
      const mins = parseTime(s.t);
      if (mins > currentMins) {
        upcoming.push({ time: s.t, mins, buses: s.b, route: "South → North", type: "shuttle" });
      }
    });
  }

  if (fromLocation === "north" || fromLocation === "all") {
    sched.northToSouth.forEach(s => {
      const mins = parseTime(s.t);
      if (mins > currentMins) {
        upcoming.push({ time: s.t, mins, buses: s.b, route: "North → South", type: "shuttle" });
      }
    });
  }

  // Mandi routes
  mandi.forEach(r => {
    const mins = parseTime(r.dep);
    if (mins <= currentMins) return;
    const b = Array.isArray(r.b) ? r.b : [r.b];
    if (r.dir === "toNorth" && (fromLocation === "mandi" || fromLocation === "south" || fromLocation === "all")) {
      upcoming.push({ time: r.dep, mins, buses: b, route: "Mandi → North (via South)", type: "mandi", arrives: r.arr });
    }
    if (r.dir === "toMandi" && (fromLocation === "north" || fromLocation === "all")) {
      upcoming.push({ time: r.dep, mins, buses: b, route: "North → Mandi (via South)", type: "mandi", arrives: r.arr });
    }
  });

  upcoming.sort((a, b) => a.mins - b.mins);
  return upcoming.slice(0, count);
}

/** Latest departure (mins since midnight) from `fromLocation` at or before now.
 *  Mirrors getNextBuses' source selection; used to size the hero progress bar.
 *  Returns null if nothing has departed yet today. */
export function getPrevBusMins(fromLocation, dateStr) {
  const now = new Date();
  const currentMins = now.getHours() * 60 + now.getMinutes();
  const sched = getShuttleSchedule(dateStr);
  const mandi = getMandiSchedule(dateStr);
  let prev = null;
  const consider = mins => { if (mins <= currentMins && (prev === null || mins > prev)) prev = mins; };

  if (fromLocation === "south" || fromLocation === "all") {
    sched.southToNorth.forEach(s => consider(parseTime(s.t)));
  }
  if (fromLocation === "north" || fromLocation === "all") {
    sched.northToSouth.forEach(s => consider(parseTime(s.t)));
  }
  mandi.forEach(r => {
    if (r.dir === "toNorth" && (fromLocation === "mandi" || fromLocation === "south" || fromLocation === "all")) consider(parseTime(r.dep));
    if (r.dir === "toMandi" && (fromLocation === "north" || fromLocation === "all")) consider(parseTime(r.dep));
  });
  return prev;
}

/** Get schedule label for today */
export function getTodayLabel(dateStr) {
  const type = getTodayType(dateStr);
  const d = dateStr ? new Date(dateStr + "T12:00:00") : new Date();
  const iso = localISO(d);
  const dayNames = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
  const dayName = dayNames[d.getDay()];

  // The summer override is announced once via the banner on bus.html, so we
  // intentionally don't append it here to avoid showing "Summer" three times.
  if (isSummerSchedule(iso)) {
    if (HOLIDAYS.includes(iso)) return `${dayName} (Holiday — Sun & Hol Schedule)`;
    return `${dayName} (${getSummerDayClass(iso) === "sh" ? "Sun & Hol" : "Mon–Sat"} Schedule)`;
  }
  if (SPECIAL_DAYS[iso]) {
    return `${dayName} (${SPECIAL_DAYS[iso].charAt(0).toUpperCase() + SPECIAL_DAYS[iso].slice(1)} Schedule)`;
  }
  if (HOLIDAYS.includes(iso)) return `${dayName} (Holiday)`;
  if (MID_BREAKS.includes(iso)) return `${dayName} (Mid-Break)`;
  return `${dayName} (${type === "weekday" ? "Weekday" : "Weekend/Holiday"} Schedule)`;
}
