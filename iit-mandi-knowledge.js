/**
 * iit-mandi-knowledge.js · static facts about IIT Mandi.
 * Local, zero-cost knowledge base for "Ask Campus".
 *
 * Data verified May 2026 against:
 *  - iitmandi.ac.in (official institute pages)
 *  - infra.iitmandi.ac.in/diningarea.php (hostel ↔ dining mapping)
 *  - en.wikipedia.org/wiki/IIT_Mandi (history, schools, alumni, festivals)
 *  - iitmandi.co.in (Student Gymkhana · hostels, clubs)
 *  - library.iitmandi.ac.in (library stats)
 *  - research.iitmandi.ac.in/main/Catalyst (incubator)
 *  - NIRF 2024-25 submission (rankings, faculty/student counts)
 *
 * Edit freely · answerKnowledge() at the bottom routes by keyword only.
 */

export const CAMPUS_FACTS = {
  fullName: "Indian Institute of Technology Mandi",
  short: "IIT Mandi",
  motto: "Scaling the heights!",
  colors: ["Orange", "Green", "Blue"],
  founded: 2009,
  foundationStone: "24 February 2009",
  firstClasses: "27 July 2009 (temporary campus at IIT Roorkee)",
  permanentCampusOpened: "25 April 2015",
  status: "Institute of National Importance (Institutes of Technology Act, 2011)",
  location: "Kamand Valley, Mandi district, Himachal Pradesh, India",
  distanceFromMandi: "~14 km from Mandi town, on the left bank of the Uhl River",
  coordinates: { lat: 31.7754, lng: 76.9863, label: "31°46′18″N 76°59′01″E" },
  area: "538 acres (~218 hectares)",
  altitude: "Approx. 1,100 m above sea level",
  campuses: [
    "Kamand · North Campus (academic blocks, labs, 5 hostels)",
    "Kamand · South Campus (auditorium, sports complex, 5 hostels)",
    "Mandi Town · Transit Campus (administrative office)"
  ],
  website: "https://www.iitmandi.ac.in",
  director: "Prof. Laxmidhar Behera",
  foundingDirector: "Prof. Timothy A. Gonsalves",
  chairman: "Lt. Gen. Kanwal Jeet Singh Dhillon (Retd.)",
  firstRegistrar: "R. C. Sawhney",
  contact: {
    registrar: "+91-1905-267015",
    registrarEmail: "registrar@iitmandi.ac.in",
    general: "info@iitmandi.ac.in"
  }
};

// 10 hostels · 5 North Campus + 5 South Campus.
// Source: infra.iitmandi.ac.in/diningarea.php (authoritative for hostel-campus
// mapping) and iitmandi.co.in/hostel.html (gender). Naming follows the
// "lakes of India" convention used by the institute.
export const HOSTELS = [
  { name: "Mani Mahesh", campus: "South", gender: "Boys" },
  { name: "Nako",        campus: "South", gender: "Boys" },
  { name: "Parashar",    campus: "South", gender: "Boys" },
  { name: "Chandrataal", campus: "South", gender: "Girls" },
  { name: "Renuka",      campus: "South", gender: "Girls" },
  { name: "Dashir",      campus: "North", gender: "Boys" },
  { name: "Suvalsar",    campus: "North", gender: "Boys" },
  { name: "Surajtal",    campus: "North", gender: "Boys" },
  { name: "Vyas Kund",   campus: "North", gender: "Boys" },
  { name: "Gauri Kund",  campus: "North", gender: "Girls" },
  // owner-confirmed 2026-09-28: the far-north hostels of North Campus (Ganga is the farthest); gender not yet confirmed
  { name: "Ganga",       campus: "North", gender: "" },
  { name: "Saraswati",   campus: "North", gender: "" }
];

export const DINING_HALLS = {
  south: ["Cedar", "Maple", "Gulmohar"],
  north: ["Pine", "Oak", "Alder"]
};

// 9 schools as listed on iitmandi.ac.in.
export const DEPARTMENTS = [
  { abbr: "SBBE",  name: "School of Biosciences & Bioengineering" },
  { abbr: "SCEE",  name: "School of Computing & Electrical Engineering" },
  { abbr: "SCENE", name: "School of Civil & Environmental Engineering" },
  { abbr: "SCS",   name: "School of Chemical Sciences" },
  { abbr: "SHSS",  name: "School of Humanities & Social Sciences" },
  { abbr: "SM",    name: "School of Management" },
  { abbr: "SMME",  name: "School of Mechanical & Materials Engineering" },
  { abbr: "SMSS",  name: "School of Mathematical & Statistical Sciences" },
  { abbr: "SPS",   name: "School of Physical Sciences" }
];

// 9 research / innovation centres.
export const RESEARCH_CENTRES = [
  { abbr: "CCE",     name: "Centre for Continuing Education" },
  { abbr: "C4DFED",  name: "Centre for Design & Fabrication of Electronic Devices" },
  { abbr: "CAIR",    name: "Centre for Artificial Intelligence & Robotics" },
  { abbr: "CHCI",    name: "Centre for Human-Computer Interaction" },
  { abbr: "BioX",    name: "BioX Centre" },
  { abbr: "IKSMHA",  name: "Indian Knowledge System & Mental Health Applications Centre" },
  { abbr: "AMRC",    name: "Advanced Materials Research Centre" },
  { abbr: "CQST",    name: "Centre for Quantum Science & Technologies" },
  { abbr: "CPAM",    name: "Centre for Promotion of Additive Manufacturing" }
];

export const PROGRAMS = {
  btech: [
    "Computer Science & Engineering",
    "Data Science & Engineering",
    "Electrical Engineering",
    "Mechanical Engineering",
    "Civil Engineering",
    "Engineering Physics",
    "Mathematics & Computing",
    "Microelectronics & VLSI",
    "Materials Science & Engineering",
    "General Engineering",
    "BS in Chemical Sciences"
  ],
  dual: [
    "B.Tech – M.Tech in Bio-engineering",
    "5-year Integrated MBA: BBA Analytics (Hons) + MBA (Data Science & AI)"
  ],
  mtech: ["CSE", "Communications & Signal Processing", "VLSI", "Energy Systems", "Materials", "Fluid & Thermal", "Structural Engineering", "Biotechnology"],
  msc:   ["Physics", "Chemistry", "Mathematics"],
  ma:    ["Development Studies"],
  ms:    ["Basic Sciences (Research)", "Music & Musopathy (launched July 2024)"],
  phd: {
    summary: "PhD is offered through IIT Mandi's schools and centres, with coursework, comprehensive examination, original research, seminars/workshops, and thesis defence.",
    disciplines: ["CAIR", "SBBE", "SCS", "SCENE", "SCEE", "SHSS", "IKSMHA", "SM", "SMSS", "SMME", "SPS"],
    admissions: "Shortlisting and admission are handled by the respective school/centre through written test and/or interview. Use the latest PhD admission notice for dates, fees, and exact eligibility."
  }
};

export const PHD_RESEARCH_AREAS = [
  { unit: "CAIR", areas: "AI-based robotics, multi-agent robotics, haptics/teleoperation, underwater and medical robotics, core AI, healthcare AI, AI systems, AI for society/environment, drone technology" },
  { unit: "SBBE", areas: "tissue engineering, regenerative medicine, biomaterials, cell and molecular biology, neuroscience, aging, nanomedicine, metabolomics, phytochemistry, computational/systems biology, microbiome and immunology" },
  { unit: "SCS", areas: "flow synthesis, theoretical/computational chemistry, organic and polymer synthesis, applied/polymer chemistry, nanomaterials, electrocatalysis, batteries, renewable energy, catalysis and spectroscopy" },
  { unit: "SCENE", areas: "geotechnical, water resources, environmental and structural engineering" },
  { unit: "SCEE", areas: "theoretical CS, computer systems, intelligent systems, signal processing, communications, power engineering, control/automation, VLSI design and fabrication" },
  { unit: "SHSS", areas: "economics, literature, translation studies, sociology, Himalayan studies, history, development studies and demography" },
  { unit: "IKSMHA", areas: "Indian knowledge systems, mind/body/consciousness, yoga/meditation neuroscience, Ayurveda/Samkhya, performing arts and cognition, cognitive science, human factors, VR/sensors and mental health applications" },
  { unit: "SM", areas: "entrepreneurship, consumer behavior, technology adoption, marketing communication, business analytics, machine learning and AI" },
  { unit: "SMSS", areas: "differential equations, deep learning, control problems, computing, computational finance, mathematical/statistical modelling and related areas" },
  { unit: "SMME", areas: "mechanical design, fluid-thermal engineering, manufacturing, additive manufacturing, composites, solar/energy systems, materials engineering, nanostructures, thin films and materials science" },
  { unit: "SPS", areas: "experimental condensed matter, nanomaterials and quantum transport, soft matter, theoretical atomic physics, quantum optics/nanophotonics, high-energy physics, gravitation and cosmology" }
];

export const IPHD_PHYSICS = {
  overview: "Integrated PhD (I-PhD) Physics awards M.Sc Physics + Ph.D. on successful completion. Selection is through JAM as per the SPS programme page.",
  creditsNote: "I-PhD students should complete at least 80 credits by the end of Sem IV and 89 credits by the end of Sem VI. Fellowship norms can change, so check the latest SPS/admission notice before quoting amounts.",
  semesters: [
    { sem: "Sem 1", courses: ["PH 511 Mathematical Physics (4)", "PH 512 Classical Mechanics (4)", "PH 513 Quantum Mechanics (3)", "PH 514 Electronics (3)", "PH 515P Physics Laboratory (3)", "HS-241 Technical Communications (1)", "PH 516 Research Project I (2)", "PH 517 Research Project II - Winter (4)"] },
    { sem: "Sem 2", courses: ["PH 521 Electromagnetic Theory (4)", "PH 522 Statistical Mechanics (4)", "PH 523 Condensed Matter Physics (3)", "PH 524 Atomic and Molecular Physics (3)", "PH 621 Computational Methods in Physics (4)", "PH 526 Research Project III (3)", "PH 527 Research Project IV - Summer (3)", "Discipline Elective (3)"] },
    { sem: "Sem 3", courses: ["PH 525P Electronics Laboratory Practicum (3)", "PH 614 Seminar and Report (2)", "PH 613 Special Topics in Quantum Mechanics (3)", "PH 615P Mini Thesis-I (3)", "Discipline Elective (3)", "Discipline Elective (3)", "Discipline/Free Elective (3)"] },
    { sem: "Sem 4", courses: ["PH 611P Experimental Research Techniques (4)", "PH 622 Mini Thesis-II (8)", "Discipline Elective (3)", "Discipline Elective (3)"] }
  ]
};

export const FACILITIES = [
  "Central Library · 65,000+ books, 49,000+ e-resources, 24×7 e-access",
  "Health Centre + 2 ambulances (Basic + Advanced Life Support); MoUs with Max Mohali & Fortis Chandigarh",
  "Sports Complex · football, cricket, hockey, athletics ground",
  "Indoor Sports Hall · badminton, table tennis, squash",
  "Swimming Pool",
  "Auditorium (South Campus)",
  "Central Workshop & Maker Space (CEAM)",
  "Computer Centre",
  "Shopping Complex · ATM, salon, stationery, mini-mart (DT)",
  "Campus School, creches, botanical garden, children's parks",
  "Guest House (guesthouse.iitmandi.ac.in)",
  "Won the Green University Award at COP 28 (2023)"
];

// Clubs grouped by society. Source: iitmandi.co.in + Wikipedia.
export const CLUBS = {
  technical: ["KamandPrompt (Programming Club)", "STAC (Astronomy & Science)", "Robotronics (Robotics & Electronics)", "Nirman", "Yantrik", "E-Cell"],
  cultural:  ["Art Geeks (Art)", "Music Club", "UDC (Dance)", "Dramatics", "Designauts (Design)", "ShutterBugs (Photography)", "Perception (Videography)"],
  literary:  ["Debate Club", "Quizzing Club", "Writing Club", "Vivaan (literary magazine)"],
  sports:    ["Football", "Cricket", "Badminton", "Lawn Tennis", "Volleyball", "Basketball", "Hockey", "Athletics", "Chess"],
  research:  ["IITMRC (Research Society)"],
  other:     ["Hiking & Trekking Club (HTC)", "National Service Scheme (NSS)"]
};

export const FESTIVALS = [
  { name: "Exodia",     when: "Early March, 3 days", desc: "Annual techno-cultural fest (started 2012)." },
  { name: "Xpecto",     when: "Annual",             desc: "Science & technology festival; hosts events from all technical clubs." },
  { name: "Rann-Neeti", when: "September, 3 days",  desc: "Annual inter-college sports fest." },
  { name: "AstraX",     when: "Annual",             desc: "Astronomy meet hosted by STAC." },
  { name: "Ruvaan",     when: "Annual (since 2020)", desc: "Literary festival." },
  { name: "FrostHack",  when: "Annual",             desc: "Open hackathon for societal problem-solving." }
];

// Verified May 2026 against NIRF 2025 submission and iitmandi.ac.in directory.
export const STATS = {
  totalStudents: 2343,
  undergrad: 1201,
  postgrad: 602,
  doctoral: 540,
  faculty: 214,
  nirfOverall2025: 26,
  nirfInnovation2025: 9,
  nirfRemark: "NIRF 2025: 26th in Engineering (score 62.08), 9th in Innovation. NIRF 2024: 31st in Engineering.",
  intake2023: { ug: 520, pg: 248 },
  placement2025: {
    label:       "Latest (2025 batch)",
    btechPlaced: "95.04% of the B.Tech batch placed",
    medianUG:    "₹17.00 LPA",
    medianPG:    "₹17.00 LPA",
    recruiters:  215,
    note:        "266 companies hosted in the placement season. 211 UG and 127 PG students placed (NIRF 2026 report)."
  },
  // 2024 figures kept for comparison. Always label as historical when surfacing,
  // so the LLM and cards don't accidentally present old highs as current.
  placement2024: {
    label:    "Historical (2024 batch)",
    highest:  "₹52 LPA (Zomato)",
    avgBtech: "₹22.38 LPA",
    avgCse:   "₹26.55 LPA",
    median:   "₹18.5 LPA",
    ppos:     81,
    recruiters: 192
  },
  catalyst: {
    label: "IIT Mandi Catalyst",
    inaugurated: "15 May 2016",
    note: "First technology business incubator in Himachal Pradesh · 340+ startups incubated, 200+ funded."
  }
};

export const EMERGENCY = {
  securityNorth: ["01905-267209", "9816663003"],
  securitySouth: ["01905-267014", "7807330895"],
  ambulance:     "8628835180",
  antiRagging:   "1800-180-5522",
  healthHours:   "Mon–Sat 9:00–17:30 (Sun/holiday: emergency only, doctor on call)"
};

export const NOTABLE_ALUMNI = [
  { name: "Athar Aamir Khan",  batch: "B.Tech 2010-2014",  note: "AIR 2 in UPSC Civil Services 2015." },
  { name: "Ankush Jindal",     batch: "B.Tech CSE 2017",   note: "Founder, The Solar Labs (first Catalyst-funded startup)." },
  { name: "Siddharth Gargal",  batch: "B.Tech CSE 2017",   note: "Co-founder, The Solar Labs." },
  { name: "Pradeep Seervi",    batch: "GATE 2015 EE topper", note: "AIR 1; DAAD scholar 2014." }
];

export const LIBRARY = {
  url:        "https://library.iitmandi.ac.in/",
  printBooks: 24338,
  eBooks:     40802,
  eResources: 49700,
  notes:      "Central Library covers Engineering, Sciences & Technology; fully automated; 24×7 e-resource access."
};

export const KEY_OFFICES = [
  { name: "Director's Office",       hint: "director" },
  { name: "Dean of Academics",       hint: "dean academics" },
  { name: "Dean of Students",        hint: "dean students" },
  { name: "Dean of Research",        hint: "dean research" },
  { name: "Registrar",               hint: "registrar" },
  { name: "Estate Office",           hint: "estate" },
  { name: "Security Office",         hint: "security" },
  { name: "Hostel Office",           hint: "hostel office" },
  { name: "Medical / Health Centre", hint: "medical" },
  { name: "Catalyst Incubator",      hint: "catalyst" }
];

// Fee structure AY 2026-27 (odd sem), 2026-batch NEW ENTRANTS. Source PDFs
// (Jun 2026) at academics.iitmandi.ac.in/fees — refresh every academic year.
// Mirrored in _worker.js ASK_VERIFIED_FACTS (fee block). Keep in sync.
export const FEES = {
  year: "2026-27 (odd semester, new entrants)",
  source: "https://academics.iitmandi.ac.in/fees",
  perSemester: [
    { program: "B.Tech / BS",                      general: "₹1,01,000", reserved: "₹1,000 (SC/ST/PwD — 100% tuition exemption)" },
    { program: "M.Sc / MA / M.Tech",               general: "₹11,000",   reserved: "₹1,000 (SC/ST/PwD)" },
    { program: "Ph.D / M.Tech(R) / MS(R) / MA(R)", general: "₹11,000",   reserved: "₹1,000 (SC/ST/PwD)" },
    { program: "MBA",                              general: "₹1,70,000", reserved: "₹20,000 (SC/ST/PwD)" },
    { program: "I-MBA",                            general: "₹1,55,000", reserved: "₹30,000 (SC/ST/PwD)" }
  ],
  oneTime: "One-time non-refundable at admission: ₹10,000 (B.Tech/M.Sc/MA/M.Tech/I-MBA), ₹12,500 (Ph.D/research), ₹60,000 (MBA) · plus ₹7,000 refundable deposit",
  firstSemTotals: "First-semester total (institute fee + one-time): B.Tech ₹1,18,000 (SC/ST/PwD ₹18,000) · M.Sc/M.Tech ₹28,000 (₹18,000) · Ph.D ₹30,500 (₹20,500) · MBA ₹2,37,000 (₹87,000)",
  hostelMess: "Hostel & mess per semester (on top): B.Tech/M.Sc/MBA/I-Ph.D — hostel ₹9,600 + mess advance ~₹16,884 · M.Tech/Ph.D — hostel ₹14,400 + mess ~₹24,522 · mess security ₹5,000 one-time refundable · medical cover ₹750/yr · campus amenities ₹5,000/sem",
  concession: "Tuition concession (General/OBC/EWS B.Tech, GOI norms): family income below ₹1 lakh → full tuition remission; ₹1–5 lakh → two-thirds remission. Needs income certificate issued after 1 April of the admission year + notarized affidavit."
};

// Freshers arrival pack. Source: academics.iitmandi.ac.in/orientation +
// students.iitmandi.ac.in/deanstudents (Essentials Guide). 2025-batch pattern;
// exact 2026 dates come via official email. Mirrored in _worker.js. Keep in sync.
export const FRESHERS = {
  sequence: [
    "Online registration, fee payment & document upload on the SAMARTH portal in the week before reporting (link comes by email; missing the deadline can mean seat cancellation)",
    "Report at Kamand campus — hostel allotment, ID card and document verification happen the same day",
    "Orientation ceremony next morning at the Institute Auditorium, North Campus (formal-ish dress; parents welcome)",
    "Classes begin a day or two later · induction programme is compulsory"
  ],
  documents: [
    "Class X & XII marksheets + pass certificates",
    "JoSAA final seat-allotment printout + JEE (Advanced) admit card",
    "Proof of seat-acceptance payment",
    "Medical Fitness Certificate (JoSAA format)",
    "Aadhaar / govt photo ID (+2-5 photocopies) & 6-10 passport photos",
    "Category certificate (OBC-NCL / EWS / SC / ST / PwD), if applicable",
    "Income certificate (issued after 1 April of admission year) + notarized affidavit, if claiming fee concession",
    "Anti-ragging undertaking + joining report (formats on the orientation page)"
  ],
  hostel: "Hostel + room are auto-allotted on reporting day (lists outside the Auditorium) — no choosing, no pre-booking. Temporary mess card issued at the counter; mattresses & blankets are sold by vendors on campus during joining week.",
  packing: [
    "Documents folder (originals + copies + soft copies)",
    "Laptop + charger + mouse, extension board, phone + charger",
    "7-10 days of clothes incl. jackets/hoodies; thermals for Dec-Feb (snow happens)",
    "Rain footwear + umbrella (heavy monsoon Jul-Sep)",
    "Bedsheets, pillow, 2-3 blankets · 2 locks · water bottle · steel plate/cup/spoon · basic medicines",
    "Buy on campus instead: mattress, bucket, toiletries, stationery (supermarket + SBI branch on campus, UPI works everywhere, Amazon/Flipkart deliver)"
  ],
  contacts: "Academics: acadoffice@iitmandi.ac.in (01905-267073) · Hostel/mess: studofficeoa2@iitmandi.ac.in (01905-267016) · Guest house for parents: managergh@iitmandi.ac.in · Campus map: maps.iitmandi.co.in",
  source: "https://academics.iitmandi.ac.in/orientation"
};

// ---------- HTML helpers ----------

function escapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
function listHtml(items) {
  return `<ul class="fact-list">${items.map(i => `<li>${escapeHtml(i)}</li>`).join("")}</ul>`;
}
function sub(label) { return `<h4 class="fact-sub">${escapeHtml(label)}</h4>`; }

// ---------- Answer builders ----------

function aboutHtml() {
  const f = CAMPUS_FACTS;
  return `
    <p>${escapeHtml(f.fullName)} (${escapeHtml(f.short)}) was founded in <strong>${f.founded}</strong> with its foundation stone laid on <strong>${escapeHtml(f.foundationStone)}</strong>. The permanent campus at Kamand opened on <strong>${escapeHtml(f.permanentCampusOpened)}</strong>.</p>
    <p>Motto: <em>"${escapeHtml(f.motto)}"</em> · Status: ${escapeHtml(f.status)}</p>
    <p>Sits in <strong>${escapeHtml(f.location)}</strong>, ${escapeHtml(f.distanceFromMandi)}, spread over ${escapeHtml(f.area)} at ${escapeHtml(f.altitude)}.</p>
    ${listHtml(f.campuses)}
    <p>Director: <strong>${escapeHtml(f.director)}</strong> · Chairman: ${escapeHtml(f.chairman)} · Founding Director: ${escapeHtml(f.foundingDirector)}</p>
    <p>Registrar: <strong>${escapeHtml(f.contact.registrar)}</strong> · <a href="mailto:${escapeHtml(f.contact.registrarEmail)}">${escapeHtml(f.contact.registrarEmail)}</a></p>
  `;
}

function hostelsHtml() {
  const boys = HOSTELS.filter(h => h.gender === "Boys");
  const girls = HOSTELS.filter(h => h.gender === "Girls");
  const fmt = h => `${h.name} · ${h.campus} Campus`;
  return `
    <p>IIT Mandi has <strong>${HOSTELS.length}</strong> hostels · 5 on North Campus and 5 on South Campus. Hostels are named after lakes of India.</p>
    ${sub(`Boys (${boys.length})`)}${listHtml(boys.map(fmt))}
    ${sub(`Girls (${girls.length})`)}${listHtml(girls.map(fmt))}
    ${sub("Dining halls")}
    <p style="margin:4px 0 0">South Campus: ${escapeHtml(DINING_HALLS.south.join(", "))}<br>North Campus: ${escapeHtml(DINING_HALLS.north.join(", "))}</p>
  `;
}

function departmentsHtml() {
  return `
    <p>IIT Mandi is organised into <strong>${DEPARTMENTS.length}</strong> schools (not traditional departments).</p>
    ${listHtml(DEPARTMENTS.map(d => `${d.abbr} · ${d.name}`))}
    <p>It also runs ${RESEARCH_CENTRES.length} research / innovation centres · ask <em>"research centres"</em> to see them.</p>
  `;
}

function researchHtml() {
  return `
    <p>IIT Mandi hosts <strong>${RESEARCH_CENTRES.length}</strong> research and innovation centres:</p>
    ${listHtml(RESEARCH_CENTRES.map(c => `${c.abbr} · ${c.name}`))}
  `;
}

function phdHtml() {
  const p = PROGRAMS.phd;
  const iphd = IPHD_PHYSICS;
  return `
    <p>${escapeHtml(p.summary)}</p>
    ${sub("Ph.D disciplines")}${listHtml(p.disciplines)}
    ${sub("Research areas")}${listHtml(PHD_RESEARCH_AREAS.map(r => `${r.unit}: ${r.areas}`))}
    ${sub("Admission process")}
    <p style="margin:4px 0 0">${escapeHtml(p.admissions)}</p>
    ${sub("Integrated Ph.D Physics")}
    <p style="margin:4px 0 0">${escapeHtml(iphd.overview)} ${escapeHtml(iphd.creditsNote)}</p>
    ${iphd.semesters.map(s => `${sub(s.sem)}${listHtml(s.courses)}`).join("")}
  `;
}

function programsHtml() {
  const p = PROGRAMS;
  return `
    <p>IIT Mandi offers <strong>30+ programs</strong> across B.Tech, M.Tech, M.Sc, M.A, M.S, integrated dual degrees, and Ph.D.</p>
    ${sub(`B.Tech (${p.btech.length} branches)`)}${listHtml(p.btech)}
    ${sub("Dual / Integrated")}${listHtml(p.dual)}
    ${sub("M.Tech specialisations")}${listHtml(p.mtech)}
    ${sub("M.Sc / M.A / M.S")}${listHtml([...p.msc.map(s => `M.Sc · ${s}`), ...p.ma.map(s => `M.A · ${s}`), ...p.ms.map(s => `M.S · ${s}`)])}
    ${sub("Ph.D")}<p style="margin:4px 0 0">${escapeHtml(p.phd.summary)}</p>
    <p style="margin:8px 0 0"><em>Ask "phd research areas" or "iphd physics courses" for the detailed PhD/I-PhD card.</em></p>
  `;
}

function facilitiesHtml() {
  return `<p>Campus facilities at a glance:</p>${listHtml(FACILITIES)}`;
}

function libraryHtml() {
  const l = LIBRARY;
  return `
    <p>The Central Library houses <strong>${l.printBooks.toLocaleString()}</strong> print books, <strong>${l.eBooks.toLocaleString()}</strong> e-books, and access to <strong>${l.eResources.toLocaleString()}+</strong> e-resources.</p>
    <p>${escapeHtml(l.notes)}</p>
    <p><a href="${escapeHtml(l.url)}" target="_blank" rel="noopener">Open library portal ↗</a></p>
  `;
}

function clubsHtml() {
  return `
    <p>Student clubs at IIT Mandi are grouped under <strong>six societies</strong>:</p>
    ${sub("Technical Society")}${listHtml(CLUBS.technical)}
    ${sub("Cultural Society")}${listHtml(CLUBS.cultural)}
    ${sub("Literary Society")}${listHtml(CLUBS.literary)}
    ${sub("Sports Society")}<p style="margin:4px 0 0">${escapeHtml(CLUBS.sports.join(" · "))}</p>
    ${sub("Research Society")}${listHtml(CLUBS.research)}
    ${sub("Other")}${listHtml(CLUBS.other)}
  `;
}

function festivalsHtml() {
  return `
    <p>Major festivals on campus:</p>
    ${listHtml(FESTIVALS.map(f => `${f.name} (${f.when}). ${f.desc}`))}
  `;
}

function statsHtml() {
  const s = STATS;
  const p25 = s.placement2025;
  const p = s.placement2024;
  return `
    <p><strong>Students:</strong> ${s.totalStudents.toLocaleString()} total. ${s.undergrad} UG, ${s.postgrad} PG, ${s.doctoral} PhD.<br>
    <strong>Faculty:</strong> ${s.faculty}.</p>
    <p><strong>Rankings:</strong> ${escapeHtml(s.nirfRemark)}</p>
    ${sub("Placements 2025 (latest)")}
    <p style="margin:4px 0 0"><strong>${escapeHtml(p25.btechPlaced)}</strong>. UG median <strong>${escapeHtml(p25.medianUG)}</strong>, PG median <strong>${escapeHtml(p25.medianPG)}</strong>. ${p25.recruiters} recruiters.<br>${escapeHtml(p25.note)}</p>
    ${sub("Placements 2024 (B.Tech, historical)")}
    <p style="margin:4px 0 0"><em>For comparison, not current.</em> Highest: <strong>${escapeHtml(p.highest)}</strong>. Avg: <strong>${escapeHtml(p.avgBtech)}</strong>. CSE Avg: <strong>${escapeHtml(p.avgCse)}</strong>. Median: <strong>${escapeHtml(p.median)}</strong>.<br>${p.ppos} PPOs, ${p.recruiters} recruiters.</p>
    ${sub(s.catalyst.label)}
    <p style="margin:4px 0 0">${escapeHtml(s.catalyst.note)}</p>
  `;
}

function emergencyHtml() {
  const e = EMERGENCY;
  const linkPhones = arr => arr.map(p => `<a href="tel:${p.replace(/[^\d+]/g, "")}">${escapeHtml(p)}</a>`).join(" · ");
  return `
    ${sub("Security (24×7)")}
    <p style="margin:4px 0 0">North Campus: ${linkPhones(e.securityNorth)}<br>South Campus: ${linkPhones(e.securitySouth)}</p>
    ${sub("Medical / Ambulance")}
    <p style="margin:4px 0 0">Ambulance: <a href="tel:${e.ambulance}">${escapeHtml(e.ambulance)}</a><br>Health Centre hours: ${escapeHtml(e.healthHours)}</p>
    ${sub("Anti-ragging (toll-free, 24×7)")}
    <p style="margin:4px 0 0"><a href="tel:18001805522">${escapeHtml(e.antiRagging)}</a></p>
  `;
}

function alumniHtml() {
  return `
    <p>A few notable IIT Mandi alumni:</p>
    ${listHtml(NOTABLE_ALUMNI.map(a => `${a.name} (${a.batch}) · ${a.note}`))}
  `;
}

function locationHtml() {
  const f = CAMPUS_FACTS;
  const c = f.coordinates;
  return `
    <p>${escapeHtml(f.short)} sits in <strong>${escapeHtml(f.location)}</strong> at ${escapeHtml(f.altitude)}, spread over ${escapeHtml(f.area)}.</p>
    <p>${escapeHtml(f.distanceFromMandi)}. Coordinates: ${escapeHtml(c.label)}.</p>
    <p><a href="https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}(IIT+Mandi+Kamand)" target="_blank" rel="noopener">Open on Google Maps ↗</a></p>
  `;
}

function foundedHtml() {
  const f = CAMPUS_FACTS;
  return `
    <p>${escapeHtml(f.short)} was founded in <strong>${f.founded}</strong>. Foundation stone laid on ${escapeHtml(f.foundationStone)}; first classes held on ${escapeHtml(f.firstClasses)}.</p>
    <p>The permanent Kamand campus opened on <strong>${escapeHtml(f.permanentCampusOpened)}</strong> · IIT Mandi was the first of the second-generation IITs to move to its permanent campus.</p>
  `;
}

function directorHtml() {
  const f = CAMPUS_FACTS;
  return `
    <p>Director: <strong>${escapeHtml(f.director)}</strong>.</p>
    <p>Chairman: ${escapeHtml(f.chairman)} · Founding Director: ${escapeHtml(f.foundingDirector)}.</p>
    <p>Registrar: <strong>${escapeHtml(f.contact.registrar)}</strong> · <a href="mailto:${escapeHtml(f.contact.registrarEmail)}">${escapeHtml(f.contact.registrarEmail)}</a></p>
  `;
}

function officesHtml() {
  return `<p>Key administrative offices (searchable in the directory):</p>${listHtml(KEY_OFFICES.map(o => o.name))}`;
}

function feesHtml() {
  const f = FEES;
  return `
    <p>Institute fee per semester, AY <strong>${escapeHtml(f.year)}</strong>:</p>
    ${listHtml(f.perSemester.map(r => `${r.program}: ${r.general} · ${r.reserved}`))}
    <p>${escapeHtml(f.oneTime)}.</p>
    <p>${escapeHtml(f.firstSemTotals)}.</p>
    ${sub("Hostel, mess & other charges")}
    <p>${escapeHtml(f.hostelMess)}.</p>
    ${sub("Fee concession")}
    <p>${escapeHtml(f.concession)}</p>
    <p>Figures revise every year — official PDFs: <a href="${f.source}" target="_blank" rel="noopener">academics.iitmandi.ac.in/fees ↗</a></p>
  `;
}

function freshersHtml() {
  const f = FRESHERS;
  return `
    ${sub("Joining sequence")}
    ${listHtml(f.sequence)}
    ${sub("Documents to carry")}
    ${listHtml(f.documents)}
    ${sub("Hostel allotment")}
    <p>${escapeHtml(f.hostel)}</p>
    ${sub("What to pack")}
    ${listHtml(f.packing)}
    <p>${escapeHtml(f.contacts)}</p>
    <p>Exact dates for your batch come by official email — also on <a href="${f.source}" target="_blank" rel="noopener">the orientation page ↗</a></p>
  `;
}

// ---------- Router ----------

export function answerKnowledge(q) {
  if (!q) return null;
  const has = (...words) => words.every(w => q.includes(w));
  const any = (...words) => words.some(w => q.includes(w));

  if (any("emergency", "ambulance", "security number", "anti-ragging", "antiragging", "helpline", "ragging")) {
    return { title: "Emergency contacts", html: emergencyHtml(), actions: [] };
  }
  // Fees before hostels so "hostel fees" lands here. \b guards avoid "coffee" → "fee".
  if (/\b(fees?|tuition|fee\s*structure|one\s*time\s*deposit|fee\s*waiver|fee\s*concession)\b/.test(q)) {
    return { title: "Fee structure (2026-27 new entrants)", html: feesHtml(), actions: [{ kind: "ask", ask: "freshers guide", label: "Freshers guide" }] };
  }
  if (/\b(freshers?|freshman|orientation|induction|josaa|samarth|reporting\s*day|allotment|packing|essentials)\b/.test(q)
      || /\bwhat\s*to\s*(bring|pack)\b/.test(q)
      || /\bdocuments?\s*(required|needed|list|to\s*bring|verification)\b/.test(q)) {
    return { title: "Freshers guide: joining IIT Mandi", html: freshersHtml(), actions: [{ kind: "ask", ask: "fee structure", label: "Fee structure" }] };
  }
  if (any("hostel", "hostels", "mess hall", "dining hall")) {
    return { title: "Hostels & dining at IIT Mandi", html: hostelsHtml(), actions: [] };
  }
  if (any("research centre", "research center", "centres", "centers", "lab", "labs", "amrc", "c4dfed", "cair", "iksmha", "bioxc", "cqst")) {
    return { title: "Research & innovation centres", html: researchHtml(), actions: [] };
  }
  if (any("phd", "ph.d", "doctoral", "research scholar", "iphd", "i-phd", "integrated phd")) {
    return { title: "Ph.D and I-Ph.D at IIT Mandi", html: phdHtml(), actions: [{ kind: "ask", ask: "programs", label: "All programs" }] };
  }
  if (any("program", "programs", "programme", "course", "courses", "btech", "b.tech", "mtech", "m.tech", "msc", "m.sc", "branch", "branches", "degree")) {
    return { title: "Academic programs", html: programsHtml(), actions: [] };
  }
  if (any("department", "departments", "school", "schools", "discipline", "disciplines")) {
    return { title: "Schools at IIT Mandi", html: departmentsHtml(), actions: [{ kind: "ask", ask: "research centres", label: "Research centres" }] };
  }
  if (any("library")) {
    return { title: "Central Library", html: libraryHtml(), actions: [] };
  }
  if (any("club", "clubs", "society", "societies", "kamandprompt", "robotronics", "stac", "udc")) {
    return { title: "Student clubs & societies", html: clubsHtml(), actions: [] };
  }
  if (any("fest", "festival", "festivals", "exodia", "xpecto", "rann", "rannneeti", "ruvaan", "frosthack", "astrax")) {
    return { title: "Campus festivals", html: festivalsHtml(), actions: [] };
  }
  if (any("nirf", "ranking", "rank", "placement", "placements", "package", "lpa", "students count", "faculty count", "catalyst", "incubator", "startup")) {
    return { title: "Numbers & rankings", html: statsHtml(), actions: [] };
  }
  if (any("alumni", "alumnus", "famous", "notable")) {
    return { title: "Notable alumni", html: alumniHtml(), actions: [] };
  }
  if (any("facility", "facilities", "sports", "pool", "gym", "swimming")) {
    return { title: "Campus facilities", html: facilitiesHtml(), actions: [] };
  }
  if (any("director")) {
    return {
      title: "Director's Office",
      html: directorHtml(),
      actions: [{ kind: "ask", ask: "director phone", label: "Get director's number" }]
    };
  }
  if (has("where", "is") || any("location", "address", "coordinates", "coords")) {
    return { title: "Where is IIT Mandi?", html: locationHtml(), actions: [] };
  }
  if (any("founded", "established", "started", "foundation", "history")) {
    return { title: "When was IIT Mandi founded?", html: foundedHtml(), actions: [] };
  }
  if (any("office", "offices") && !any("phone", "email")) {
    return { title: "Key administrative offices", html: officesHtml(), actions: [] };
  }
  if (any("about", "tell", "what is", "info", "overview", "motto", "area", "campus")) {
    return {
      title: "About IIT Mandi",
      html: aboutHtml(),
      actions: [
        { kind: "ask", ask: "hostels",         label: "Hostels" },
        { kind: "ask", ask: "schools",         label: "Schools" },
        { kind: "ask", ask: "programs",        label: "Programs" },
        { kind: "ask", ask: "research centres", label: "Research" },
        { kind: "ask", ask: "facilities",      label: "Facilities" },
        { kind: "ask", ask: "festivals",       label: "Festivals" },
        { kind: "ask", ask: "rankings",        label: "Rankings & placements" },
        { kind: "ask", ask: "emergency",       label: "Emergency" }
      ]
    };
  }
  return null;
}
