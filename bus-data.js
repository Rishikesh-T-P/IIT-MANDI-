/**
 * bus-data.js — IIT Mandi Campus Bus Schedule & Academic Calendar
 * Compiled from official Institute Vehicle Schedule (effective 9 March 2026)
 * and Academic Calendar 2026.
 *
 * ALL schedule data is hardcoded — zero Firestore reads for schedule lookups.
 */

/* ── ROUTE STOPS (South → North via road) ─────────────────────────── */
export const STOPS = [
  "Mandav Complex, Mandi",
  "Bhimakali Temple / Bhiuli Bridge",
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
  "The Treat Restaurant Kamand",
  "Ghodafarm",
  "Prashar Road Turning Point",
  "North Campus Bridge (Security Post)",
  "North Campus (CV Raman Guest House)"
];

/* ── WEEKDAY SCHEDULE (Mon–Fri) ────────────────────────────────────── */
const WD_S2N = [ // South to North
  { t:"07:30", b:["C","H"] }, { t:"07:45", b:["A","B"] }, { t:"08:00", b:["C"] },
  { t:"08:15", b:["A"] }, { t:"08:30", b:["B","D"] }, { t:"08:45", b:["E","F","G","A"] },
  { t:"09:15", b:["D","C"] }, { t:"09:30", b:["G","A"] }, { t:"09:45", b:["E","B"] },
  { t:"10:00", b:["A"] }, { t:"10:15", b:["G","C"] }, { t:"10:30", b:["E","H"] },
  { t:"10:45", b:["G","A"] }, { t:"11:00", b:["C"] }, { t:"11:15", b:["E","D"] },
  { t:"11:30", b:["G","B"] }, { t:"11:45", b:["E"] }, { t:"12:00", b:["G"] },
  { t:"12:15", b:["B"] }, { t:"12:30", b:["E"] }, { t:"12:45", b:["A"] },
  { t:"13:15", b:["B","F"] }, { t:"13:30", b:["A","F","B"] }, { t:"13:45", b:["A","H","B"] },
  { t:"14:15", b:["A","H"] }, { t:"14:30", b:["A","B"] }, { t:"14:45", b:["A"] },
  { t:"15:00", b:["B"] }, { t:"15:15", b:["D"] }, { t:"15:30", b:["C"] },
  { t:"15:45", b:["D"] }, { t:"16:15", b:["C"] }, { t:"16:30", b:["D"] },
  { t:"16:45", b:["C"] }, { t:"17:05", b:["F"] }, { t:"17:15", b:["D"] },
  { t:"17:20", b:["G"] }, { t:"17:25", b:["E"] }, { t:"17:30", b:["C","H"] },
  { t:"17:45", b:["D"] }, { t:"18:15", b:["C"] }, { t:"18:30", b:["B","D"] },
  { t:"18:45", b:["C","B"] }, { t:"19:15", b:["D"] }, { t:"19:30", b:["C","B"] },
  { t:"19:45", b:["D"] }, { t:"20:15", b:["C"] }, { t:"20:30", b:["D"] },
  { t:"20:45", b:["C"] }, { t:"21:15", b:["D"] }, { t:"21:30", b:["C"] },
  { t:"22:00", b:["D"] }
];

const WD_N2S = [ // North to South
  { t:"07:45", b:["D","C"] }, { t:"08:00", b:["A"] }, { t:"08:15", b:["B"] },
  { t:"08:30", b:["A","H"] }, { t:"08:45", b:["D"] },
  { t:"09:15", b:["G","E"] }, { t:"09:30", b:["D","C"] }, { t:"09:45", b:["G","A"] },
  { t:"10:15", b:["E","B"] }, { t:"10:30", b:["G","C"] }, { t:"10:45", b:["E","H"] },
  { t:"11:15", b:["G","A"] }, { t:"11:30", b:["E","D"] }, { t:"11:45", b:["G","B"] },
  { t:"12:15", b:["E"] }, { t:"12:30", b:["B"] }, { t:"12:45", b:["E"] },
  { t:"13:15", b:["A"] },
  { t:"14:15", b:["B"] }, { t:"14:45", b:["B"] },
  { t:"15:15", b:["C"] }, { t:"15:30", b:["D"] }, { t:"15:45", b:["C"] },
  { t:"16:15", b:["D"] }, { t:"16:30", b:["C"] }, { t:"16:45", b:["D"] },
  { t:"16:50", b:["F"] }, { t:"16:55", b:["G"] }, { t:"17:05", b:["E"] },
  { t:"17:15", b:["C","H"] }, { t:"17:30", b:["D"] }, { t:"17:45", b:["C"] },
  { t:"18:15", b:["D"] }, { t:"18:30", b:["C"] }, { t:"18:45", b:["D"] },
  { t:"19:15", b:["C","B"] }, { t:"19:30", b:["D"] }, { t:"19:45", b:["C","B"] },
  { t:"20:15", b:["D"] }, { t:"20:30", b:["C"] }, { t:"20:45", b:["D"] },
  { t:"21:00", b:["H"] }, { t:"21:15", b:["C"] }, { t:"21:30", b:["D"] },
  { t:"22:00", b:["C"] }
];

/* ── WEEKEND/HOLIDAY SCHEDULE (Sat, Sun & Hol) ─────────────────────── */
const WE_S2N = [
  { t:"07:45", b:["A"] }, { t:"08:15", b:["A"] }, { t:"08:30", b:["B"] },
  { t:"08:45", b:["E","F","A"] }, { t:"09:15", b:["A"] }, { t:"09:45", b:["B"] },
  { t:"10:15", b:["A"] }, { t:"10:45", b:["B"] }, { t:"11:15", b:["E"] },
  { t:"11:45", b:["A"] }, { t:"12:15", b:["E"] }, { t:"12:45", b:["A"] },
  { t:"13:15", b:["F"] }, { t:"13:45", b:["B"] }, { t:"14:15", b:["E"] },
  { t:"14:45", b:["F"] }, { t:"15:15", b:["D"] }, { t:"15:45", b:["C"] },
  { t:"16:15", b:["D"] }, { t:"16:45", b:["C"] }, { t:"17:15", b:["D"] },
  { t:"17:45", b:["C"] }, { t:"18:15", b:["D"] }, { t:"18:45", b:["C"] },
  { t:"19:15", b:["D"] }, { t:"19:45", b:["C"] }, { t:"20:15", b:["D"] },
  { t:"20:45", b:["C"] }, { t:"21:15", b:["D"] }, { t:"21:45", b:["C"] },
  { t:"22:00", b:["C"] }
];

const WE_N2S = [
  { t:"07:45", b:["H"] }, { t:"08:15", b:["B"] }, { t:"08:30", b:["A"] },
  { t:"09:00", b:["B"] }, { t:"09:15", b:["E"] }, { t:"09:45", b:["A"] },
  { t:"10:15", b:["B"] }, { t:"10:45", b:["A"] }, { t:"11:15", b:["B"] },
  { t:"11:45", b:["E"] }, { t:"12:15", b:["A"] }, { t:"12:45", b:["E"] },
  { t:"13:15", b:["A"] }, { t:"13:45", b:["F"] }, { t:"14:15", b:["B"] },
  { t:"14:45", b:["E"] }, { t:"15:15", b:["F"] }, { t:"15:45", b:["D"] },
  { t:"16:15", b:["C"] }, { t:"16:45", b:["D"] }, { t:"17:15", b:["C"] },
  { t:"17:45", b:["D"] }, { t:"18:15", b:["C"] }, { t:"18:45", b:["D"] },
  { t:"19:15", b:["C"] }, { t:"19:45", b:["D"] }, { t:"20:15", b:["C"] },
  { t:"20:45", b:["D"] }, { t:"21:15", b:["C"] }, { t:"21:45", b:["D"] }
];

/* ─────────────────────────────────────────────────────────────────────────
   SUMMER 2026 SCHEDULE (sem-gap)
   Effective 11 May 2026 → 2 Aug 2026 inclusive. After 2 Aug the original
   weekday/weekend arrays above resume automatically — no manual swap.
   Source: Institute Vehicle Schedule w.e.f 11.05.2026.pdf
   Each row: { t: "HH:MM", b: [bus codes], d: "ms" | "sh" | "all" | "sat" | "monfri" | "satsunhol" }
     ms  = Mon-Sat (excludes Sun & Hol)
     sh  = Sun & Hol
     all = Mon-Sun & Hol
   ───────────────────────────────────────────────────────────────────────── */
const SUMMER_START = "2026-05-11";
const SUMMER_END   = "2026-08-02";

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

/** Filter summer entries by today's day classification. */
function filterSummer(arr, isSat, isSun, isHol) {
  return arr.filter(r => {
    switch (r.d) {
      case "all": return true;
      case "ms":  return !isSun && !isHol;          // Mon-Sat (excluding holidays)
      case "sh":  return isSun || isHol;            // Sun & Hol
      default:    return true;
    }
  }).map(({ t, b }) => ({ t, b }));
}

/* ── MANDI ROUTES ──────────────────────────────────────────────────── */
// dir: "toNorth" = Mandi → North (via South), "toMandi" = North (via South) → Mandi
// dep = departs, arr = arrives at destination
const MANDI_ALL = [
  // Mon-Sun & Hol
  { days:"all",     dir:"toNorth",  dep:"07:00", arr:"07:45", b:"A" },
  { days:"all",     dir:"toMandi",  dep:"07:00", arr:"07:10", b:"E", note:"<< departs North first" },
  { days:"monsat",  dir:"toNorth",  dep:"08:00", arr:"08:45", b:["E","F","G"] },
  { days:"sunhol",  dir:"toNorth",  dep:"08:00", arr:"08:45", b:["E","F"] },
  { days:"all",     dir:"toMandi",  dep:"09:00", arr:"09:10", b:"F" },
  { days:"all",     dir:"toNorth",  dep:"10:00", arr:"10:45", b:"F" },
  { days:"all",     dir:"toMandi",  dep:"11:00", arr:"11:10", b:"H" },
  { days:"sunhol",  dir:"toMandi",  dep:"11:00", arr:"11:10", b:"D" },
  { days:"all",     dir:"toNorth",  dep:"12:00", arr:"12:45", b:"H" },
  { days:"sunhol",  dir:"toNorth",  dep:"13:00", arr:"13:45", b:"D" },
  { days:"monsat",  dir:"toMandi",  dep:"14:00", arr:"14:10", b:"G" },
  { days:"sunhol",  dir:"toMandi",  dep:"14:00", arr:"14:10", b:"C" },
  { days:"sat",     dir:"toMandi",  dep:"14:00", arr:"14:10", b:"H" },
  { days:"monsat",  dir:"toNorth",  dep:"15:15", arr:"16:00", b:"G" },
  { days:"sunhol",  dir:"toNorth",  dep:"15:15", arr:"16:00", b:"C" },
  { days:"sat",     dir:"toNorth",  dep:"15:00", arr:"15:45", b:"H" },
  { days:"all",     dir:"toMandi",  dep:"16:10", arr:"16:20", b:["A","B"] },
  { days:"all",     dir:"toNorth",  dep:"17:10", arr:"17:55", b:["A","B"] },
  { days:"satsunhol", dir:"toMandi", dep:"17:00", arr:"17:10", b:"E" },
  { days:"monfri",  dir:"toMandi",  dep:"17:40", arr:"17:50", b:["E","F","G"] },
  { days:"satsunhol", dir:"toMandi", dep:"17:40", arr:"17:50", b:"F" },
  { days:"all",     dir:"toMandi",  dep:"18:00", arr:"18:10", b:"H" },
  { days:"sat",     dir:"toMandi",  dep:"18:30", arr:"18:40", b:"G" },
  { days:"all",     dir:"toMandi",  dep:"19:00", arr:"19:10", b:"A" },
  { days:"all",     dir:"toNorth",  dep:"19:00", arr:"19:45", b:"F" },
  { days:"all",     dir:"toNorth",  dep:"20:00", arr:"20:45", b:"H" },
  { days:"all",     dir:"toMandi",  dep:"20:00", arr:"20:10", b:"F" },
  { days:"all",     dir:"toNorth",  dep:"21:00", arr:"21:45", b:"E" },
  { days:"satsunhol", dir:"toNorth", dep:"21:00", arr:"21:45", b:"G" }
];

/* ── LOCAL / CIVIL BUS TIMINGS ─────────────────────────────────────── */
// Source: IIT Bus and Civil Private Bus Time Table (bus stop notice board)

// IIT bus between Mandi town and Kamand (South Campus)
export const IIT_MANDI_SHUTTLE = {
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

// HRTC & private civil buses (Mandi ↔ Kullu route, passes through/near campus)
// Source: bus-stop notice board (printed schedule + handwritten additions)
export const HRTC = [
  // Mandi → Kullu
  { from: "Mandi", to: "Kullu", dep: "07:00", type: "HRTC" },
  { from: "Mandi", to: "Kullu", dep: "08:25", type: "Pvt" },
  { from: "Mandi", to: "Kullu", dep: "09:20", type: "HRTC" },
  { from: "Mandi", to: "Kullu", dep: "09:30", type: "HRTC" },
  { from: "Mandi", to: "Kullu", dep: "09:45", type: "Brahma Pvt" },
  { from: "Mandi", to: "Kullu", dep: "11:40", type: "Prasri Pvt" },
  { from: "Mandi", to: "Kullu", dep: "12:15", type: "Brahma Pvt" },
  { from: "Mandi", to: "Kullu", dep: "12:30", type: "HRTC" },
  { from: "Mandi", to: "Kullu", dep: "12:45", type: "HRTC" },
  { from: "Mandi", to: "Kullu", dep: "14:05", type: "HRTC" },
  { from: "Mandi", to: "Kullu", dep: "14:55", type: "HRTC" },
  { from: "Mandi", to: "Kullu", dep: "15:20", type: "HRTC" },
  { from: "Mandi", to: "Kullu", dep: "16:15", type: "HRTC" },
  { from: "Mandi", to: "Kullu", dep: "17:00", type: "Brahma Pvt" },
  { from: "Mandi", to: "Kullu", dep: "17:50", type: "Brahma Pvt" },
  { from: "Mandi", to: "Kullu", dep: "18:10", type: "HRTC" },
  // Kullu → Mandi
  { from: "Kullu", to: "Mandi", dep: "07:45", type: "Brahma Pvt" },
  { from: "Kullu", to: "Mandi", dep: "08:30", type: "HRTC" },
  { from: "Kullu", to: "Mandi", dep: "09:20", type: "Brahma Pvt" },
  { from: "Kullu", to: "Mandi", dep: "09:40", type: "HRTC" },
  { from: "Kullu", to: "Mandi", dep: "11:05", type: "Brahma Pvt" },
  { from: "Kullu", to: "Mandi", dep: "12:30", type: "Prasri Pvt" },
  { from: "Kullu", to: "Mandi", dep: "13:20", type: "HRTC" },
  { from: "Kullu", to: "Mandi", dep: "14:20", type: "Brahma Pvt" },
  { from: "Kullu", to: "Mandi", dep: "15:20", type: "Brahma Pvt" },
  { from: "Kullu", to: "Mandi", dep: "17:20", type: "HRTC" },
  { from: "Kullu", to: "Mandi", dep: "18:05", type: "HRTC" }
];

/* ── ACADEMIC CALENDAR 2026 ────────────────────────────────────────── */
export const HOLIDAYS_2026 = [
  "2026-01-26", // Republic Day
  "2026-03-03", // Holika Dahan
  "2026-03-21", // Id-ul-Fitr
  "2026-03-26", // Ram Navami
  "2026-03-31", // Mahavir Jayanti
  "2026-04-03", // Good Friday
  "2026-04-14", // Ambedkar Jayanti
  "2026-05-01", // Budh Purnima
  "2026-06-27", // Bakrid
  "2026-07-26", // Muharram
  "2026-08-15", // Independence Day
  "2026-08-26", // Milad-un-Nabi
  "2026-09-04", // Janmashtami
  "2026-10-02", // Gandhi Jayanti
  "2026-10-20", // Dussehra
  "2026-11-08", // Diwali
  "2026-11-24", // Guru Nanak Birthday
  "2026-12-25"  // Christmas
];

// Days where a different schedule is followed (e.g., Saturday → Monday schedule)
export const SPECIAL_DAYS = {
  "2026-04-04": "monday",   // Saturday follows Monday schedule
  "2026-04-28": "thursday", // Tue → Thursday schedule
  "2026-04-29": "friday",   // Wed → Friday schedule (Last day of teaching)
  "2026-11-16": "friday",   // Mon → Friday schedule
  "2026-11-23": "friday"    // Mon → Friday schedule
};

// Mid-semester breaks (no classes but buses may run on holiday schedule)
export const MID_BREAKS = [
  // Odd semester mid break (27 Sep – 4 Oct; weekday class-days run holiday schedule.
  // 27 Sep & 4 Oct are Sundays and 2 Oct is Gandhi Jayanti — already non-teaching.)
  "2026-09-28","2026-09-29","2026-09-30","2026-10-01"
];

// Vacation periods (buses run on holiday schedule)
export const VACATIONS = {
  even:  { start: "2026-06-11", end: "2026-07-31" },
  odd:   { start: "2026-12-07", end: "2026-12-31" }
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

  // Check if it's a holiday
  if (HOLIDAYS_2026.includes(iso)) return "weekend";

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
  const isHol = HOLIDAYS_2026.includes(iso) || MID_BREAKS.includes(iso);
  const inVac = Object.values(VACATIONS).some(v => iso >= v.start && iso <= v.end);

  if (isHol || inVac) return { isSun: dow === 0, isSat: false, isHol: true, isMon: false, isFri: false };
  return { isSun: dow === 0, isSat: dow === 6, isHol: false, isMon: dow === 1, isFri: dow === 5 };
}

/** Get campus shuttle schedule for today.
 *  Between 11 May 2026 → 2 Aug 2026 the institute runs a different
 *  (sem-gap) schedule — `isSummerSchedule()` swaps the dataset
 *  automatically and the original arrays come back on/after 3 Aug. */
export function getShuttleSchedule(dateStr) {
  const type = getTodayType(dateStr);
  if (isSummerSchedule(dateStr)) {
    const d = dateStr ? new Date(dateStr + "T12:00:00") : new Date();
    const iso = localISO(d);
    const dow = d.getDay();
    const isHol = HOLIDAYS_2026.includes(iso) || MID_BREAKS.includes(iso)
               || Object.values(VACATIONS).some(v => iso >= v.start && iso <= v.end);
    const isSun = dow === 0;
    const isSat = dow === 6;
    return {
      type: "summer",
      southToNorth: filterSummer(SUMMER_S2N, isSat, isSun, isHol),
      northToSouth: filterSummer(SUMMER_N2S, isSat, isSun, isHol)
    };
  }
  return {
    type,
    southToNorth: type === "weekday" ? WD_S2N : WE_S2N,
    northToSouth: type === "weekday" ? WD_N2S : WE_N2S
  };
}

/** Get Mandi route schedule filtered for today.
 *  Honours the May 11–Aug 2 summer override; falls back to MANDI_ALL after. */
export function getMandiSchedule(dateStr) {
  const d = dateStr ? new Date(dateStr + "T12:00:00") : new Date();
  const iso = localISO(d);
  const dow = d.getDay();
  const isHol = HOLIDAYS_2026.includes(iso) || MID_BREAKS.includes(iso)
             || Object.values(VACATIONS).some(v => iso >= v.start && iso <= v.end);
  const isSat = dow === 6 && !isHol;
  const isSun = dow === 0;

  const source = isSummerSchedule(dateStr) ? SUMMER_MANDI : MANDI_ALL;

  return source.filter(r => {
    switch (r.days) {
      case "all":       return true;
      case "monfri":    return !isSat && !isSun && !isHol;
      case "monsat":    return !isSun && !isHol;
      case "sunhol":    return isSun || isHol;
      case "sat":       return isSat;
      case "satsunhol": return isSat || isSun || isHol;
      default:          return true;
    }
  });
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

/** Get schedule label for today */
export function getTodayLabel(dateStr) {
  const type = getTodayType(dateStr);
  const d = dateStr ? new Date(dateStr + "T12:00:00") : new Date();
  const iso = localISO(d);
  const dayNames = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
  const dayName = dayNames[d.getDay()];

  // The summer override is announced once via the banner on bus.html, so we
  // intentionally don't append it here to avoid showing "Summer" three times.
  if (SPECIAL_DAYS[iso]) {
    return `${dayName} (${SPECIAL_DAYS[iso].charAt(0).toUpperCase() + SPECIAL_DAYS[iso].slice(1)} Schedule)`;
  }
  if (HOLIDAYS_2026.includes(iso)) return `${dayName} (Holiday)`;
  if (MID_BREAKS.includes(iso)) return `${dayName} (Mid-Break)`;
  return `${dayName} (${type === "weekday" ? "Weekday" : "Weekend/Holiday"} Schedule)`;
}
