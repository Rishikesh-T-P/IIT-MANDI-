import { getNextBuses } from "./bus-data.js";
import { getBuiltInEventsInRange } from "./calendar-data.js";
import { messForDay } from "./mess-menu-data.js";
import {
  formatDirectoryEmails,
  formatDirectoryPhones,
  searchDirectoryEntries
} from "./directory-data.js";
import { answerKnowledge } from "./iit-mandi-knowledge.js?v=ac75";
import {
  personCard,
  busCard,
  mealCard,
  eventCard,
  factCard,
  streamingBubbleContent,
  SVG
} from "./ask-campus-cards.js?v=ac74";

const root = document.getElementById("askCampusCard");
const form = document.getElementById("askCampusForm");
const input = document.getElementById("askCampusInput");
const answer = document.getElementById("askCampusAnswer");
const chips = document.getElementById("askCampusChips");
const chatStream = document.getElementById("chatStream");
const newChatBtn = document.getElementById("askCampusNewChat");

const FULL_PAGE = root?.dataset?.fullPage === "true" && !!chatStream;
const HISTORY_KEY = "askCampusHistory:v2";
const HISTORY_LIMIT = 20;

const FIREBASE_PROJECT_ID = "iit-mandi-valentine";
const FIREBASE_API_KEY = "AIzaSyDoo47VhkVWorwUD1v-7oNej2MgWOivMck";
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;
const DYNAMIC_TIMEOUT_MS = 4500;

const SAFE_HREFS = new Set([
  "#messMenuCard",
  "bus.html",
  "calendar.html",
  "study/papers.html",
  "study/grades.html",
  "study/timetable.html",
  "directory.html",
  "cab.html",
  "marketplace.html",
  "reviews.html",
  "random.html",
  "birthday.html",
  "meetup.html",
  "ask-campus.html",
  "index.html"
]);

const CORRECTIONS = [
  [/\bbirhtday\b|\bbirthdy\b|\bbday\b/g, "birthday"],
  [/\bbuss\b|\bbuses\b/g, "bus"],
  [/\bmesss\b|\bmes\b/g, "mess"],
  [/\bproff\b|\bprof\b|\bteacher\b|\bfaculty\b|\bsir\b|\bmam\b|\bma'?am\b/g, "professor"],
  [/\bpyqs\b|\bprev year\b|\bprevious year\b|\bpapers\b/g, "pyq"],
  [/\bnum\b|\bno\b|\bextension\b|\bext\b|\bphn\b|\bmob\b|\bmobile\b/g, "number"],
  [/\bride\b|\btaxi\b/g, "cab"],
  [/\bfood\b|\bkhana\b|\bdining\b/g, "mess"],
  [/\btonight\b/g, "dinner"],
  [/\bmarks\b|\bpointer\b/g, "grade"]
];

const INTENTS = {
  bus: ["bus", "shuttle"],
  mess: ["mess", "breakfast", "lunch", "dinner", "menu"],
  calendar: ["exam", "holiday", "deadline", "calendar", "vacation"],
  birthday: ["birthday", "born "],
  directory: ["directory", "phone", "contact", "email", "office", "dean", "registrar", "security", "hod"],
  knowledge: [
    "about iit", "about mandi", "about campus", "about the campus",
    "motto", "history of iit", "history of mandi",
    "hostel", "hostels", "dining hall", "mess hall",
    // NOTE: removed single-word "btech/mtech/phd/msc/course/program/branch/department/
    // discipline" — they over-matched. Queries like "mtech vlsi overview" or
    // "btech cse credits" wrongly hit the generic PROGRAMS card instead of falling
    // through to the LLM (which has full Tier-L curriculum data). Multi-word
    // generic intent phrases below still route to the card.
    "list all programs", "all programs at iit", "list of programs", "programs at iit", "programs offered",
    "list departments", "list of departments", "departments at iit", "all departments",
    "list schools", "list of schools", "all schools at iit", "schools at iit",
    "research centre", "research center", "amrc", "c4dfed", "cair", "iksmha", "cqst",
    "founded", "established", "foundation stone",
    "where is iit", "where is mandi", "location of iit", "address of iit", "coordinates",
    "library", "club", "clubs", "society", "societies",
    "kamandprompt", "robotronics", "stac", "udc",
    "facility", "facilities", "sports", "pool", "gym", "swimming",
    "director",
    "fest", "festival", "festivals", "exodia", "xpecto", "rann", "rannneeti", "ruvaan", "frosthack", "astrax",
    "nirf", "ranking", "rank", "placement", "placements", "package", "lpa",
    "catalyst", "incubator", "startup",
    "alumni", "alumnus", "famous", "notable",
    "emergency", "ambulance", "anti-ragging", "antiragging", "helpline", "ragging",
    // Freshers pack (2026-07). " fee" (leading space) dodges "coffee"/"toffee";
    // answerKnowledge() does the final \b-guarded match anyway.
    "fees", " fee", "fee structure", "tuition", "fee waiver", "fee concession",
    "freshers", " fresher", "orientation", "induction", "josaa", "samarth", "allotment",
    "what to bring", "what to pack", "packing list", "essentials",
    "documents required", "documents needed", "document verification", "reporting day"
  ],
  study: ["pyq", "paper", "sgpa", "cgpa", "grade", "timetable", "slot", "classroom", "venue"],
  // Bare "course" was a huge false-positive — "is there such course", "course code",
  // "course credits" all wrongly hit the reviews card. Reviews intent now requires
  // explicit review-related phrasing.
  reviews: ["review", "reviews", "course review", "professor review", "best electives", "easy courses", "course feedback", "rate professor", "rating professor"],
  // Dropped bare "book"/"books" (matched textbooks/library books). Buy/sell/cheap stay
  // since marketplace-y verbs are unambiguous.
  marketplace: ["marketplace", "buy", "sell", "cheap", "cycle", "laptop", "electronics", "second hand", "secondhand", "used cycle", "used laptop"],
  cab: ["cab", "cab pool", "chandigarh", "airport", "kullu", "manali", "to delhi", "from delhi"],
  // Dropped bare "event"/"events"/"sports"/"hangout" — too broad. "fest events" etc fall
  // through to knowledge/LLM correctly.
  meetup: ["meetup", "meetups", "study group", "study buddy", "open mic", "club meet", "campus event"],
  random: ["random chat", "bored", "talk to stranger", "anonymous chat"]
};

const INTRO_PHRASES = [
  "okok for you 😉",
  "for you, anything 💌",
  "got you bestie",
  "look what i pulled up ✨",
  "your wish, my command 😏",
  "heyy here's the scoop",
  "knew you'd ask 😎",
  "spilling it for you"
];

const FRIEND_APOLOGIES = {
  too_fast:         "hold up yaar, slow down a sec 😅",
  rate_limited:     "your campus mate is dead tired 🥱 ping me tomorrow. tap a chip below for now",
  quota_exhausted:  "i'm fried for today 🥹 tap a chip below or ask me something simpler",
  upstream:         "campus mate is overbooked rn — try again in a few sec 🙃",
  timeout:          "took too long to think for you hehe. ping me again or rephrase?",
  blocked:          "uhh not really my vibe 🙃 ask me something campus-y",
  bad_input:        "hmm, that came through blank. try again?",
  not_configured:   "i'm offline for a bit. ping me later 🌧",
  injection_flagged:"haha nice try yaar, that's not happening. anyway, kya scene?",
  // The next two are streamed from constant tables, not error apologies — but
  // mapping them here defensively prevents "brain blanked" if anything routes
  // the code through apologyBubble().
  crisis_redirect:  "i hear you. iCALL India is on +91-9152987821 (Mon–Sat, 10am–8pm). real human, free, listens. i'm here too.",
  harmful_refusal:  "haha not my thing yaar, anything campus-related?",
  aborted:          "", // silent — user moved on
  default:          "campus mate is overbooked rn 🙃 try again in a few sec"
};

const FRIEND_CACHE_PREFIX = "ac:f:";
const FRIEND_CACHE_TTL    = 24 * 60 * 60 * 1000;
const FRIEND_CACHE_MAX    = 30;

const FALLBACK_SUGGESTIONS = [
  { label: "About IIT Mandi", ask: "about iit mandi" },
  { label: "Next bus", ask: "next bus" },
  { label: "Food tonight", ask: "food tonight" },
  { label: "Dean academics phone", ask: "dean academics phone" },
  { label: "List hostels", ask: "hostels" },
  { label: "Today's birthdays", ask: "today birthdays" }
];

let birthdayCache = null, birthdayCacheAt = 0, birthdayCacheDay = "";
let featureCache = null, featureCacheAt = 0;
const dynamicCache = new Map();
const CACHE_TTL = 2 * 60 * 1000;

function normalize(value) {
  // `\w` in JavaScript only matches [A-Za-z0-9_] — it strips Devanagari/Hindi
  // characters entirely. That caused mic-dictated Hindi to normalize to ""
  // which made `ask()` early-return, so Send appeared to do nothing.
  // `\p{L}\p{N}` is Unicode-aware and keeps all scripts.
  let q = String(value || "").toLowerCase().replace(/[^\p{L}\p{N}\s@.-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 160);
  CORRECTIONS.forEach(([pattern, replacement]) => { q = q.replace(pattern, replacement); });
  return q.replace(/\s+/g, " ").trim();
}

function hasAny(q, words) {
  return words.some(word => q.includes(word));
}

function hashQuery(q) {
  let h = 0;
  for (let i = 0; i < q.length; i++) h = (h * 31 + q.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function phraseFor(q) {
  return INTRO_PHRASES[hashQuery(q) % INTRO_PHRASES.length];
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = String(text);
  return node;
}

function localISO(date) {
  return date.getFullYear() + "-" +
    String(date.getMonth() + 1).padStart(2, "0") + "-" +
    String(date.getDate()).padStart(2, "0");
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function todayMealKey(q) {
  if (q.includes("breakfast")) return "breakfast";
  if (q.includes("lunch")) return "lunch";
  if (q.includes("dinner")) return "dinner";
  const hour = new Date().getHours();
  if (hour >= 6 && hour < 10) return "breakfast";
  if (hour >= 10 && hour < 15) return "lunch";   // lunch until 3pm, dinner directly after
  return "dinner";
}

function safeDateTime(date, time) {
  const d = new Date(`${date || ""}T${time || "00:00"}`);
  if (Number.isNaN(d.getTime())) return date || "";
  return d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

function withTimeout(promiseFactory, timeoutMs = DYNAMIC_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return promiseFactory(controller.signal).finally(() => clearTimeout(timer));
}

function firestoreValue(v) {
  if (!v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return Boolean(v.booleanValue);
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(firestoreValue);
  if ("mapValue" in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, val]) => [k, firestoreValue(val)]));
  return null;
}

function firestoreDoc(doc) {
  const data = {};
  Object.entries(doc?.fields || {}).forEach(([key, value]) => { data[key] = firestoreValue(value); });
  data.id = String(doc?.name || "").split("/").pop() || "";
  return data;
}

async function fetchJson(url, options = {}) {
  const cacheKey = options.cacheKey;
  if (cacheKey) {
    const hit = dynamicCache.get(cacheKey);
    if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.data;
  }
  const data = await withTimeout(async signal => {
    const resp = await fetch(url, { signal, headers: options.headers || { "Accept": "application/json" } });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(`status_${resp.status}`);
    return json;
  });
  if (cacheKey) dynamicCache.set(cacheKey, { ts: Date.now(), data });
  return data;
}

async function firestoreList(collectionName, pageSize = 60, orderBy = "createdAt desc") {
  const params = new URLSearchParams({ key: FIREBASE_API_KEY, pageSize: String(pageSize), orderBy });
  const data = await fetchJson(`${FIRESTORE_BASE}/${collectionName}?${params}`, { cacheKey: `fs:${collectionName}:${pageSize}:${orderBy}` });
  return (data.documents || []).map(firestoreDoc);
}

function supabaseConfig() {
  const cfg = window.__APP_CONFIG__ || {};
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return null;
  return cfg;
}

async function supabaseSelect(path, cacheKey) {
  const cfg = supabaseConfig();
  if (!cfg) throw new Error("supabase_not_configured");
  return fetchJson(`${cfg.supabaseUrl}/rest/v1/${path}`, {
    cacheKey,
    headers: {
      "Accept": "application/json",
      apikey: cfg.supabaseAnonKey,
      Authorization: `Bearer ${cfg.supabaseAnonKey}`
    }
  });
}

async function loadFeatureToggles() {
  if (featureCache && Date.now() - featureCacheAt < CACHE_TTL) return featureCache;
  try {
    const data = await fetchJson(`${FIRESTORE_BASE}/settings/global?key=${encodeURIComponent(FIREBASE_API_KEY)}`, { cacheKey: "settings:global" });
    featureCache = firestoreDoc(data);
  } catch {
    featureCache = {};
  }
  featureCacheAt = Date.now();
  return featureCache;
}

// ---------- Action / list rendering ----------

function createAction(action) {
  if (action.kind === "ask") {
    const btn = el("button", "ac-action", action.label);
    btn.type = "button";
    btn.dataset.ask = action.ask || "";
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      input.value = action.ask || "";
      ask(input.value);
      if (!FULL_PAGE) input.focus();
    });
    return btn;
  }
  if (!SAFE_HREFS.has(action.href)) return null;
  const link = el("a", "ac-action", action.label);
  link.href = action.href;
  return link;
}

function appendActions(box, actions = []) {
  const safeActions = actions.map(createAction).filter(Boolean);
  if (!safeActions.length) return;
  const actionRow = el("div", "ac-bubble-actions");
  safeActions.forEach(node => actionRow.appendChild(node));
  box.appendChild(actionRow);
}

function applyReveal(node) {
  if (!node) return;
  const text = node.textContent || "";
  if (!text) return;
  const sentenceEnd = text.search(/[.!?]\s/);
  const splitAt = sentenceEnd > 0 ? sentenceEnd + 1 : Math.min(text.length, 60);
  const first = text.slice(0, splitAt);
  const rest = text.slice(splitAt);
  node.textContent = "";
  node.appendChild(el("span", "ask-reveal", first));
  if (rest) node.appendChild(document.createTextNode(rest));
}

function createResultBox(result) {
  const box = el("div", "ac-result");
  if (result.body) {
    const bodyEl = el("div", "ac-result-intro", result.body);
    applyReveal(bodyEl);
    box.appendChild(bodyEl);
  }
  if (typeof result.render === "function") {
    const rendered = result.render();
    if (rendered) box.appendChild(rendered);
  } else if (Array.isArray(result.rows) && result.rows.length) {
    // Fallback list rendering for results without a render() callback
    // (Firestore-backed intents like reviews / cab / meetup).
    const fact = el("div", "ac-fact");
    result.rows.forEach(row => {
      const item = el("div");
      item.style.marginBottom = "6px";
      item.append(el("strong", null, row.main), document.createElement("br"), el("span", null, row.sub));
      fact.appendChild(item);
    });
    box.appendChild(fact);
  }
  appendActions(box, result.actions || []);
  return box;
}

function renderGroup(result, open = true) {
  // In multi-result mode, just stack each result as its own block.
  // (Old <details> grouping clashed with the new flat bubble design.)
  const wrap = el("div");
  wrap.style.display = "flex";
  wrap.style.flexDirection = "column";
  wrap.style.gap = "10px";
  if (result.title) {
    const eyebrow = el("div", "ac-card-eyebrow", result.title);
    eyebrow.style.marginBottom = "2px";
    wrap.appendChild(eyebrow);
  }
  wrap.appendChild(createResultBox(result));
  return wrap;
}

// ---------- Chat / single-card mode ----------

function loadHistory() {
  try {
    const raw = sessionStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.slice(-HISTORY_LIMIT) : [];
  } catch { return []; }
}

function saveHistory(items) {
  try {
    sessionStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(-HISTORY_LIMIT)));
  } catch {}
}

let history = FULL_PAGE ? loadHistory() : [];

function pushHistory(turn) {
  if (!FULL_PAGE) return;
  history.push(turn);
  if (history.length > HISTORY_LIMIT) history = history.slice(-HISTORY_LIMIT);
  saveHistory(history);
}

// --- Scroll lock: if user scrolls up while a reply streams, hold position ---
let scrollLocked = false;
function scrollerEl() {
  return chatStream?.parentElement || chatStream;
}
function isNearBottom() {
  const s = scrollerEl();
  if (!s) return true;
  return s.scrollHeight - s.scrollTop - s.clientHeight < 120;
}
function scrollChatBottom(force) {
  const s = scrollerEl();
  if (!s) return;
  if (!force && scrollLocked) {
    showJumpPill();
    return;
  }
  requestAnimationFrame(() => {
    s.scrollTop = s.scrollHeight;
  });
}
function showJumpPill() {
  const pill = document.getElementById("askCampusJump");
  if (pill) pill.classList.add("is-on");
}
function hideJumpPill() {
  const pill = document.getElementById("askCampusJump");
  if (pill) pill.classList.remove("is-on");
}

function fmtTime(ts) {
  const d = ts ? new Date(ts) : new Date();
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function lastBubbleRole() {
  if (!chatStream || !chatStream.lastElementChild) return null;
  const last = chatStream.lastElementChild;
  if (!last.classList || !last.classList.contains("ac-bubble")) return null;
  if (last.classList.contains("ac-bubble--user")) return "user";
  if (last.classList.contains("ac-bubble--ai"))   return "ai";
  return null;
}

function markGrouping(wrap, role) {
  if (lastBubbleRole() === role) wrap.dataset.grouped = "follow";
}

function makeAvatar(label) {
  const a = el("div", "ac-avatar");
  a.setAttribute("aria-hidden", "true");
  a.textContent = label || "?";
  return a;
}

function makeMeta(role, ts) {
  const meta = el("div", "ac-bubble-meta");
  const time = el("span", "ac-bubble-time", fmtTime(ts));
  meta.appendChild(time);
  if (role === "user") {
    const r = el("span", "ac-bubble-receipt", "✓");
    meta.appendChild(r);
  }
  return meta;
}

function markPriorUserSeen() {
  if (!chatStream) return;
  const bubbles = chatStream.querySelectorAll(".ac-bubble--user");
  if (!bubbles.length) return;
  const last = bubbles[bubbles.length - 1];
  const r = last.querySelector(".ac-bubble-receipt");
  if (r) { r.textContent = "✓✓"; r.classList.add("is-seen"); }
}

function makeUserBubble(text, ts) {
  const wrap = el("div", "ac-bubble ac-bubble--user");
  const stack = el("div", "ac-bubble-stack");
  stack.appendChild(el("div", "ac-bubble-body", text));
  stack.appendChild(makeMeta("user", ts));
  wrap.appendChild(stack);
  return wrap;
}

function userInitials() {
  const name = (localStorage.getItem("ac:name") || "").trim();
  if (!name) return "?";
  return name.slice(0, 1).toUpperCase();
}

function makeAssistantBubble(contentNode, ts) {
  const wrap = el("div", "ac-bubble ac-bubble--ai");
  wrap.appendChild(makeAvatar("?"));
  const stack = el("div", "ac-bubble-stack");
  const body = el("div", "ac-bubble-body");
  body.appendChild(contentNode);
  stack.appendChild(body);
  stack.appendChild(makeMeta("ai", ts));
  wrap.appendChild(stack);
  return wrap;
}

// --- R8.1 D1+D2: provenance badge on assistant bubbles ---
// Maps the worker's X-Reply-Source header (or a client-set tag for cards) to a
// small pill rendered above the bubble body. Tapping the pill expands the
// "why this answer" panel (D2) showing which source informed the reply.
const PROVENANCE_BADGES = {
  "llm-l":     { label: "💬 LLM (full curriculum)", desc: "model reply, used the full BTech/MTech/PhD/handbook data block (~30kb of verified facts from official PDFs)." },
  "llm-m":     { label: "💬 LLM (faculty + courses)", desc: "model reply, used the faculty roster + this-sem/last-sem course listings + program-by-school facts." },
  "llm-s":     { label: "💬 LLM (chit-chat)", desc: "model reply, light context only — campus basics + today's mess/bus/weather. No deep curriculum data was loaded for this query." },
  "cache-l":   { label: "📄 Cached (verified facts)", desc: "shared cached reply — same answer served to anyone asking this in the last 24h. Sourced from the curriculum/handbook data block." },
  "cache-m":   { label: "📄 Cached (faculty/courses)", desc: "cached faculty/course reply — refreshed daily." },
  "cache-s":   { label: "📄 Cached (chit-chat)", desc: "cached reply from the last 4-hour window." },
  "smalltalk": { label: "✨ Quick reply", desc: "canned reply for greetings/yo/ok/bye. Zero LLM tokens spent on this." },
  "identity":  { label: "🪪 Identity deflect", desc: "your question asked who/what the bot is. Always answered with a canned deflection — zero LLM tokens." },
  "crisis":    { label: "💙 Safety reply", desc: "your message tripped the crisis-line short-circuit. Always answers with the iCALL hotline information." },
  "refusal":   { label: "🚫 Refused", desc: "your question matched a hard-refuse pattern (doxxing / hacking / drugs / etc.). Canned decline — no LLM call." },
  "card":      { label: "📋 Quick card", desc: "served from the app's own data (mess menu / bus schedule / calendar / hostel list / directory). No LLM call." },
  "constant":  { label: "✨ Quick reply", desc: "canned short-circuit reply." }
};
function attachProvenanceBadge(bubble, source) {
  if (!bubble || !source) return;
  // Avoid double-attaching when stream finalizes after a placeholder set.
  if (bubble.querySelector(".ac-prov-pill")) return;
  const stack = bubble.querySelector(".ac-bubble-stack");
  if (!stack) return;
  const meta = PROVENANCE_BADGES[source] || PROVENANCE_BADGES[source.replace(/-.*/, "")] || { label: "💬 reply", desc: source };
  const pill = el("button", "ac-prov-pill");
  pill.type = "button";
  pill.dataset.src = source;
  pill.textContent = meta.label;
  pill.title = meta.desc;
  pill.setAttribute("aria-label", "Why this answer? " + meta.desc);
  pill.addEventListener("click", (e) => {
    e.stopPropagation();
    // D2: expand-on-tap shows source explanation in a panel below the bubble.
    const existing = bubble.querySelector(".ac-prov-panel");
    if (existing) { existing.remove(); return; }
    const panel = el("div", "ac-prov-panel");
    panel.textContent = meta.desc;
    stack.appendChild(panel);
  });
  // Insert pill ABOVE the body so it reads as a header on the reply.
  const body = stack.querySelector(".ac-bubble-body");
  if (body && body.parentNode === stack) {
    stack.insertBefore(pill, body);
  } else {
    stack.appendChild(pill);
  }
}

// --- R8.1 A2: per-bubble speaker button to read the reply aloud ---
function attachVoiceButton(bubble, getTextFn) {
  if (!bubble || !hasVoiceOutput()) return;
  if (bubble.querySelector(".ac-tts-btn")) return;
  const stack = bubble.querySelector(".ac-bubble-stack");
  if (!stack) return;
  const btn = el("button", "ac-tts-btn");
  btn.type = "button";
  btn.textContent = "🔊";
  btn.title = "Read aloud";
  btn.setAttribute("aria-label", "Read this reply aloud");
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const text = typeof getTextFn === "function" ? getTextFn() : "";
    if (text) speakText(text);
  });
  const meta = stack.querySelector(".ac-meta") || stack.querySelector(".ac-bubble-meta");
  if (meta) meta.appendChild(btn);
  else stack.appendChild(btn);
}

function makeTypingBubble() {
  const wrap = el("div", "ac-bubble ac-bubble--ai");
  wrap.appendChild(makeAvatar("?"));
  const stack = el("div", "ac-bubble-stack");
  const body = el("div", "ac-bubble-body");
  const dots = el("div", "ac-typing");
  dots.append(el("span"), el("span"), el("span"));
  body.appendChild(dots);
  stack.appendChild(body);
  wrap.appendChild(stack);
  return wrap;
}

function appendUserBubble(text) {
  if (!chatStream) return;
  const bubble = makeUserBubble(text, Date.now());
  markGrouping(bubble, "user");
  chatStream.appendChild(bubble);
  scrollChatBottom(true);
}

function appendAssistantBubble(contentNode) {
  if (!chatStream) return null;
  const bubble = makeAssistantBubble(contentNode, Date.now());
  markGrouping(bubble, "ai");
  chatStream.appendChild(bubble);
  scrollChatBottom();
  return bubble;
}

function appendTypingBubble() {
  if (!chatStream) return null;
  const bubble = makeTypingBubble();
  markGrouping(bubble, "ai");
  chatStream.appendChild(bubble);
  // Force scroll — user just sent something, they want to see the dots.
  scrollLocked = false;
  hideJumpPill();
  scrollChatBottom(true);
  return bubble;
}

function replaceAssistantBubble(typingBubble, contentNode) {
  if (typingBubble && chatStream) {
    const replacement = makeAssistantBubble(contentNode, Date.now());
    if (typingBubble.dataset.grouped === "follow") replacement.dataset.grouped = "follow";
    chatStream.replaceChild(replacement, typingBubble);
    markPriorUserSeen();
    scrollChatBottom();
    return replacement;
  }
  const b = appendAssistantBubble(contentNode);
  markPriorUserSeen();
  return b;
}

function buildAssistantContent(results) {
  if (results.length === 1) {
    return createResultBox(results[0]);
  }
  const wrap = el("div");
  wrap.style.display = "flex";
  wrap.style.flexDirection = "column";
  wrap.style.gap = "12px";
  results.forEach(r => wrap.appendChild(createResultBox(r)));
  return wrap;
}

// ================================================================
//  Ambient mood, ticker, mascot, easter eggs, voice, settings,
//  pin panel, presence, name/streak/greeting, follow-ups
// ================================================================

// --- Mood + Phase: pick body[data-ac-mood], [data-ac-phase], [data-ac-day],
//     plus mascot face class. All derived deterministically from current IST.
function setupAmbient() {
  if (!FULL_PAGE) return;
  const d = new Date();
  const m = d.getMonth() + 1;
  const h = d.getHours();
  const dow = d.getDay(); // 0=Sun

  let mood;
  if (m === 12 || m <= 2) mood = "snow";
  else if (m >= 7 && m <= 9) mood = "rain";
  else if (h >= 5  && h < 11)  mood = "morning";
  else if (h >= 11 && h < 17)  mood = "afternoon";
  else if (h >= 17 && h < 22)  mood = "evening";
  else mood = "night";
  document.body.dataset.acMood = mood;

  // Day-of-week tag (used by ticker variant picker; CSS-optional).
  document.body.dataset.acDay = ["sun","mon","tue","wed","thu","fri","sat"][dow];

  // Phase detection — find an active typed event covering today.
  // Returns a coarse phase: festival | exam | break | regular.
  let phase = "regular";
  try {
    const today = new Date();
    const events = getBuiltInEventsInRange(today, today) || [];
    const salience = { festival: 5, event: 4, exam: 4, deadline: 3, break: 2, academic: 1, holiday: 1 };
    let best = 0;
    for (const e of events) {
      const s = salience[e.type] || 0;
      if (s > best) { best = s; phase = (e.type === "event" ? "festival" : e.type); }
    }
  } catch {}
  document.body.dataset.acPhase = phase;

  // Mascot face: derive a single class on #askCampusMascot.
  const mascot = document.getElementById("askCampusMascot");
  if (mascot) {
    mascot.classList.remove(
      "mascot-sleepy","mascot-cold","mascot-soaked","mascot-hyped",
      "mascot-grumpy","mascot-tired","mascot-content"
    );
    let face = "mascot-content";
    if (h >= 22 || h < 5)            face = "mascot-sleepy";
    else if (mood === "snow")        face = "mascot-cold";
    else if (mood === "rain")        face = "mascot-soaked";
    else if (phase === "exam")       face = "mascot-tired";
    else if (phase === "festival")   face = "mascot-hyped";
    else if (dow === 5 && h >= 16)   face = "mascot-hyped";  // Friday evening
    else if (dow === 1 && h < 11)    face = "mascot-grumpy"; // Monday AM
    mascot.classList.add(face);
    mascot.dataset.face = face;
  }
}

// --- Ticker: rotate 4 lines from existing data ---
async function buildTickerLines() {
  const lines = [];
  try {
    const buses = getNextBuses("all", 1);
    if (buses && buses[0]) {
      lines.push(`next bus ${buses[0].time} · ${buses[0].route || buses[0].direction || ""}`);
    }
  } catch {}
  try {
    const meal = messForDay(new Date());
    if (meal && meal.dinner) lines.push(`tonight at mess: ${String(meal.dinner).slice(0, 80)}`);
    else if (meal && meal.lunch) lines.push(`lunch today: ${String(meal.lunch).slice(0, 80)}`);
  } catch {}
  try {
    const ev = getBuiltInEventsInRange(new Date(), addDays(new Date(), 14));
    if (ev && ev[0]) {
      const days = Math.max(0, Math.ceil((new Date(ev[0].date) - Date.now()) / 86400000));
      lines.push(`${ev[0].title} in ${days} day${days === 1 ? "" : "s"}`);
    }
  } catch {}
  const moods = {
    snow: "kamand winter is sharp, layer up 🧣",
    rain: "mandi rain mood, hold the slope tight 🌧️",
    morning: "good morning, mountains are watching ☕",
    afternoon: "afternoon mandi sun, gentle as ever ✨",
    evening: "valley turning pink, perfect for chai 💌",
    night: "kamand nights hit different 🌙"
  };
  // Phase-keyed line (preferred over mood when an interesting phase is active).
  const phaseLines = {
    exam: "library is packed, you've been warned 📚",
    festival: "bass spilling from south campus, sleep is optional 🎶",
    break: "kamand quiet, the deer are louder than the students 🦌"
  };
  const dowLines = {
    mon: { early: "monday morning, hostel still asleep ☕" },
    fri: { late:  "friday energy, mess feels louder 🥹" }
  };
  const phase = document.body.dataset.acPhase;
  const dow = document.body.dataset.acDay;
  const h = new Date().getHours();
  if (phase && phaseLines[phase]) lines.push(phaseLines[phase]);
  if (dow === "mon" && h < 11 && dowLines.mon.early) lines.push(dowLines.mon.early);
  if (dow === "fri" && h >= 16 && dowLines.fri.late) lines.push(dowLines.fri.late);
  lines.push(moods[document.body.dataset.acMood] || "kamand is open for chats ✨");
  return lines.length ? lines : ["ask me anything about iit mandi 💌"];
}

async function setupTicker() {
  const track = document.getElementById("askCampusTickerTrack");
  if (!track) return;
  const lines = await buildTickerLines();
  const items = lines.map(line => {
    const item = el("div", "ac-ticker-item", line);
    track.appendChild(item);
    return item;
  });
  let idx = 0;
  items[0].classList.add("is-on");
  if (items.length < 2) return;
  let paused = false;
  track.parentElement.addEventListener("mouseenter", () => { paused = true; });
  track.parentElement.addEventListener("mouseleave", () => { paused = false; });
  setInterval(() => {
    if (paused) return;
    items[idx].classList.remove("is-on");
    idx = (idx + 1) % items.length;
    items[idx].classList.add("is-on");
  }, 4200);
}

// --- Mascot: wink on send, roll on konami ---
function winkMascot() {
  const m = document.getElementById("askCampusMascot");
  if (!m) return;
  m.classList.remove("is-wink");
  void m.offsetWidth;
  m.classList.add("is-wink");
}
function rollMascot() {
  const m = document.getElementById("askCampusMascot");
  if (!m) return;
  m.classList.remove("is-roll");
  void m.offsetWidth;
  m.classList.add("is-roll");
}
setInterval(() => {
  const m = document.getElementById("askCampusMascot");
  if (m && !document.hidden) winkMascot();
}, 9000);

// --- Easter eggs ---
const EASTER_EMOJI = { snow: "❄️", rain: "🌧️", fire: "🔥", balloons: "🎈", birthday: "🎂", confetti: "🎉" };
function rainEmoji(kind, count = 36, ms = 3200) {
  let layer = document.getElementById("ac-confetti-layer");
  if (!layer) {
    layer = el("div", "ac-confetti-layer");
    layer.id = "ac-confetti-layer";
    document.body.appendChild(layer);
  }
  for (let i = 0; i < count; i++) {
    const p = el("div", "ac-confetti");
    p.textContent = EASTER_EMOJI[kind] || "✨";
    const dx = (Math.random() - .5) * 240;
    const left = Math.random() * 100;
    const dur = 1800 + Math.random() * 1600;
    const delay = Math.random() * 800;
    p.style.left = left + "vw";
    p.style.setProperty("--dx", dx + "px");
    p.style.animationDuration = dur + "ms";
    p.style.animationDelay = delay + "ms";
    layer.appendChild(p);
    setTimeout(() => p.remove(), dur + delay + 200);
  }
  setTimeout(() => { if (!layer.children.length) layer.remove(); }, ms + 200);
}
function checkEasterEgg(raw) {
  const s = String(raw || "").toLowerCase();
  if (/\bsnow\b/.test(s)) { rainEmoji("snow", 60, 4000); return true; }
  if (/\b(rain|rains|raining|barish)\b/.test(s)) { rainEmoji("rain", 50, 3500); return true; }
  if (/(happy birthday|bday|birthday wish)/.test(s)) { rainEmoji("balloons", 30); rainEmoji("birthday", 18); return true; }
  if (/\bconfetti\b|\bcelebrate\b/.test(s)) { rainEmoji("confetti", 40); return true; }
  if (/\b(exodia|xpecto|rann\s*-?\s*neeti|frosthack|ruvaan|astrax)\b/.test(s)) { rainEmoji("confetti", 30, 2400); }
  return false;
}
// Konami code
(function bindKonami() {
  const seq = ["ArrowUp","ArrowUp","ArrowDown","ArrowDown","ArrowLeft","ArrowRight","ArrowLeft","ArrowRight","b","a"];
  let i = 0;
  window.addEventListener("keydown", e => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === seq[i]) {
      i++;
      if (i === seq.length) {
        i = 0;
        rollMascot();
        rainEmoji("confetti", 80, 3800);
        document.documentElement.style.setProperty("--accent-flash", "1");
      }
    } else {
      i = key === seq[0] ? 1 : 0;
    }
  });
})();

// --- Time-of-day starter chips ---
function timeOfDayChips() {
  const h = new Date().getHours();
  const phase = (typeof document !== "undefined" && document.body && document.body.dataset.acPhase) || "regular";

  let chips;
  if (h >= 5 && h < 11) chips = [
    { label: "breakfast menu", ask: "breakfast" },
    { label: "first bus", ask: "first bus" },
    { label: "today's classes", ask: "next exam" },
    { label: "weather vibe", ask: "is it cold today" }
  ];
  else if (h >= 11 && h < 17) chips = [
    { label: "lunch menu", ask: "lunch" },
    { label: "library hours", ask: "library" },
    { label: "dean phone", ask: "dean academics phone" },
    { label: "any events today", ask: "any events today" }
  ];
  else if (h >= 17 && h < 22) chips = [
    { label: "dinner menu", ask: "dinner" },
    { label: "last bus home", ask: "last bus" },
    { label: "what's tonight", ask: "what's tonight" },
    { label: "give me a vibe", ask: "give me a vibe" }
  ];
  else chips = [
    { label: "anyone awake?", ask: "is anyone up rn" },
    { label: "story time 🌙", ask: "tell me a kamand story" },
    { label: "sleep tips", ask: "i can't sleep" },
    { label: "late night mess?", ask: "late night food options" }
  ];

  // Phase-aware swap: replace one chip when the active phase is "heavy".
  if (phase === "exam") {
    chips[chips.length - 1] = { label: "exam tips", ask: "any exam tips" };
  } else if (phase === "festival") {
    chips[chips.length - 1] = { label: "fest schedule", ask: "what's the fest schedule" };
  } else if (phase === "break") {
    chips[chips.length - 1] = { label: "anything open?", ask: "is anything open on campus" };
  }
  return chips;
}

// --- Follow-up chips (rendered under every assistant bubble) ---
const LLM_FOLLOWUPS = [
  "tell me more 👀", "another one", "roast me 😅", "say it cuter",
  "okay bye 🥺", "give me a haiku", "translate to hinglish", "wholesome version"
];
const INTENT_FOLLOWUPS = {
  bus: ["last bus", "first bus", "buses to mandi"],
  mess: ["dinner menu", "any cheat days", "dining hall names"],
  calendar: ["any holidays soon", "next exam", "fests this month"],
  birthday: ["upcoming birthdays", "today's birthdays", "wish someone"],
  directory: ["registrar number", "security number", "anti ragging"],
  knowledge: ["hostels", "research centres", "rankings"],
  study: ["library hours", "study spots", "pyq archive"],
  reviews: ["best electives", "easy courses", "professor reviews"],
  marketplace: ["cheap cycle", "books for sale", "laptop deals"],
  cab: ["cab to chandigarh", "cab to delhi airport", "kullu manali trip"],
  meetup: ["events this week", "study group", "sports meetup"],
  random: ["random fact", "i'm bored", "drop a vibe"]
};
// Track recent followups so we don't surface the same chip twice in a row.
const recentFollowups = [];
function rememberFollowups(items) {
  items.forEach(it => {
    const k = it.toLowerCase();
    if (!recentFollowups.includes(k)) recentFollowups.unshift(k);
  });
  while (recentFollowups.length > 6) recentFollowups.pop();
}
function shuffleSeed(arr) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
// R8.1 C3: context-aware followups. Inspects the last reply for entities (course
// codes, faculty names, credit-talk, semester refs) and prepends chips that ask
// natural follow-up questions. Falls back to the generic INTENT_FOLLOWUPS /
// LLM_FOLLOWUPS pool when no entity matches.
const CONTEXT_CHIPS_RULES = [
  // Course code (CS-686 / IC152 / DP402P etc.) → study-shape questions
  { re: /\b((?:cs|ee|me|ce|ds|ep|ic|ph|ma|hs|mb|cy|dp|by|be|en)[-\s]?0?\d{2,3}p?)\b/i,
    pick: (m) => [`is ${m.toUpperCase()} hard?`, `${m.toUpperCase()} syllabus?`, `prereqs for ${m.toUpperCase()}?`, `rate the prof for ${m.toUpperCase()}`] },
  // Mentions of a known prof first-name → followups about their courses
  { re: /\b(Aditya Nigam|Rohit Saluja|Varun Dutt|Dinesh Singh|Manoj Thakur|Anjan Kumar Swain|Padmanabhan Rajan|Adarsh Patel|Samar Agnihotri|Gaurav Sood|Tushar Jain|Arnav Bhavsar|Siddhartha Sarma|Kancharla Parimala|Sneha Singh|Rahul Shrestha|Shubhajit Roy Chowdhury|Abhishek Sharma|Moumita Das|Preti Kumari|Mirza Galib|Varunkumar Jayapaul|Yvonne Dittrich)\b/i,
    pick: (m) => [`what else does ${m} teach?`, `office hours for ${m}?`, `is ${m} strict?`, `email for ${m}?`] },
  // Credit / DC / DE mentions → curriculum follow-ups
  { re: /\b(credit|cgpa|honors|minor|dc[=:\s]|de[=:\s]|ic\s*compulsory|free\s+elective|discipline\s+(core|elective))\b/i,
    chips: ["honors cutoff?", "minor rules?", "free elective options?", "branch change rules?"] },
  // PhD / MTech-R mentions → eligibility/credit followups
  { re: /\b(phd|mtech-?r|ph\.?d|research scholar|htra|fellowship)\b/i,
    chips: ["phd eligibility?", "htra stipend?", "research methodology required?", "mtech-r credit floor?"] },
  // Bus mention → schedule + alt
  { re: /\b(bus|shuttle|s2n|n2s|to mandi|from mandi)\b/i,
    chips: ["next bus south to north?", "last bus tonight?", "cab to mandi?", "bus on sundays?"] },
  // Mess mention → menu + alt
  { re: /\b(mess|breakfast|lunch|dinner|menu|food)\b/i,
    chips: ["tomorrow's menu?", "alternatives off campus?", "chai near indira market?", "cedar vs pine mess?"] },
  // Hostel mention
  { re: /\b(hostel|warden|room|allotment|chandertaal|parashar|nako|suvalsar|dashir|surajtal|gauri kund|vyas kund|mani mahesh|renuka)\b/i,
    chips: ["list all hostels?", "warden contacts?", "which hostel is best for first years?"] }
];

function deriveContextChips(lastQuery, lastReply) {
  if (!lastReply && !lastQuery) return [];
  const blob = `${lastQuery || ""} ${lastReply || ""}`;
  const out = [];
  for (const rule of CONTEXT_CHIPS_RULES) {
    const m = blob.match(rule.re);
    if (!m) continue;
    const chips = rule.pick ? rule.pick(m[1] || m[0]) : rule.chips;
    if (chips && chips.length) out.push(...chips);
    if (out.length >= 4) break;
  }
  return out.slice(0, 4);
}

function renderFollowups(bubble, kind, intentName, ctx) {
  if (!bubble) return;
  const stack = bubble.querySelector(".ac-bubble-stack") || bubble;
  // Don't double-render if a row already exists.
  if (stack.querySelector(".ac-followups")) return;

  // Find the most recent user query so we never suggest it again.
  let lastUserQ = "";
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role === "user") { lastUserQ = String(history[i].text || "").toLowerCase().trim(); break; }
  }

  // R8.1 C3: try context-derived chips first (from last reply content).
  let contextPool = [];
  if (ctx) contextPool = deriveContextChips(ctx.lastQuery, ctx.lastReply);

  let basePool = (kind === "intent" && intentName && INTENT_FOLLOWUPS[intentName])
    ? INTENT_FOLLOWUPS[intentName]
    : LLM_FOLLOWUPS;

  // Merge: context chips first (deduped), then base pool fills the rest.
  let merged = [...contextPool, ...basePool];
  let pool = merged.filter(q => {
    const k = q.toLowerCase();
    if (k === lastUserQ) return false;
    if (recentFollowups.includes(k)) return false;
    return true;
  });
  // If filtering left too little, refill from the full pool (still skip the last user q).
  if (pool.length < 3) {
    const refill = basePool.filter(q => q.toLowerCase() !== lastUserQ && !pool.includes(q));
    pool = pool.concat(refill);
  }
  // R8.1 C3: keep context-derived chips at the FRONT in order; shuffle only the
  // generic-pool tail. This preserves the relevance ranking from
  // deriveContextChips() while still varying the generic suggestions.
  if (contextPool.length) {
    const head = pool.filter(q => contextPool.includes(q));
    const tail = pool.filter(q => !contextPool.includes(q));
    pool = head.concat(shuffleSeed(tail));
  } else {
    pool = shuffleSeed(pool);
  }
  pool = pool.slice(0, contextPool.length ? 4 : 3);
  if (!pool.length) return;

  rememberFollowups(pool);

  const row = el("div", "ac-followups");
  pool.forEach(q => {
    const b = el("button", "ac-followup");
    b.type = "button";
    b.textContent = q;
    b.dataset.fresh = "1";
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      if (input) input.value = q;
      ask(q);
    });
    row.appendChild(b);
  });
  stack.appendChild(row);
}

// Per-device UUID. Used by the server as the primary rate-limit key so that
// campus NAT (everyone behind a few IPs) doesn't share one 150/day quota.
// Stored once in localStorage; new value on first chat if cleared.
function getDeviceId() {
  try {
    let id = localStorage.getItem("ac:deviceId");
    if (id && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)) return id;
    id = (crypto.randomUUID && crypto.randomUUID()) || (() => {
      // Fallback for very old browsers — RFC4122 v4-ish hex via getRandomValues.
      const b = new Uint8Array(16); crypto.getRandomValues(b);
      b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
      const h = [...b].map(x => x.toString(16).padStart(2, "0")).join("");
      return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
    })();
    localStorage.setItem("ac:deviceId", id);
    return id;
  } catch { return ""; }
}

// --- Name + streak + presence + daily greeting ---
function getName() { try { return localStorage.getItem("ac:name") || ""; } catch { return ""; } }
function setName(n) { try { localStorage.setItem("ac:name", String(n || "").slice(0, 24)); } catch {} }

// --- R8.1 B1: profile (program / branch / sem / hostel / topic) ---
// Stored in localStorage as `ac:profile` JSON. Worker reads it from /api/ask
// body and injects a one-liner into Tier-M/L systemText so curriculum and
// advisory replies become user-specific without per-turn typing.
const PROFILE_KEY = "ac:profile";
function getProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function setProfile(p) {
  try {
    if (!p) { localStorage.removeItem(PROFILE_KEY); return; }
    const sanitized = {
      program: String(p.program || "").slice(0, 60),
      branch:  String(p.branch || "").slice(0, 60),
      sem:     String(p.sem || "").slice(0, 60),
      hostel:  String(p.hostel || "").slice(0, 60),
      topic:   String(p.topic || "").slice(0, 60)
    };
    localStorage.setItem(PROFILE_KEY, JSON.stringify(sanitized));
  } catch {}
}
function profileSummary(p) {
  if (!p) return "";
  return [p.program, p.branch, p.sem, p.hostel && (p.hostel + " hostel"), p.topic && ("→ " + p.topic)]
    .filter(Boolean).join(" • ");
}

// --- R8.1 A1+A2: voice input + speech output via Web Speech API ---
// Browser-native — zero cost. Hindi-first lang with English fallback.
function hasVoiceInput() {
  return typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
}
function hasVoiceOutput() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}
function speakText(text) {
  if (!hasVoiceOutput() || !text) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text).slice(0, 500));
    // Prefer Indic voice; fall back to default.
    const voices = window.speechSynthesis.getVoices() || [];
    const hi = voices.find(v => /hi-IN|hi_IN|hindi/i.test(v.lang + " " + v.name));
    if (hi) u.voice = hi;
    u.rate = 1.0; u.pitch = 1.0;
    window.speechSynthesis.speak(u);
  } catch {}
}
// Local date in YYYY-MM-DD (so IST users roll over at local midnight, not UTC).
function localDateKey(d) {
  const x = d || new Date();
  return x.toLocaleDateString("en-CA"); // en-CA gives ISO-like YYYY-MM-DD
}
function bumpStreak() {
  try {
    const today = localDateKey();
    const last = localStorage.getItem("ac:streak:last");
    let count = parseInt(localStorage.getItem("ac:streak:count")) || 0;
    if (last === today) return count;
    const yesterday = localDateKey(new Date(Date.now() - 86400000));
    count = last === yesterday ? count + 1 : 1;
    localStorage.setItem("ac:streak:last", today);
    localStorage.setItem("ac:streak:count", String(count));
    return count;
  } catch { return 1; }
}

const DAILY_GREETS = [
  "oh hi again 😏", "you came back, missed me?", "scene kya hai bestie",
  "look who's online 💌", "knew you'd be back", "the senior is in, what's up",
  "your favourite mate, reporting 🫡", "hii, brought my full brain today",
  "oi! kya haal hai", "ready for some kamand chat ☕", "we meet again 😉",
  "what's the agenda today 🥹", "back for more, sweet", "tell me your drama",
  "kamand calling 🏔️", "okay shoot, i'm all ears", "your hostel mate is here",
  "ready when you are ✨", "ek baat puchu? kidding ask me anything",
  "today's vibe: chatty 🌸", "did you miss me even a little 🥺",
  "ek senior, at your service", "spilling tea on request 💌",
  "hello again, troublemaker", "you'll regret asking 😈 jk",
  "mood check: helpful + flirty", "for you i have time", "let's get into it",
  "campus pulse, live and loose", "okok what do you want today"
];
// Phase-specific greetings — picked deterministically when phase is active.
const PHASE_GREETS = {
  exam:     ["exam week, library is full ☕", "exam mode, chai counter rising", "end-sem grind, hang in there", "exam week — ask me what to skim"],
  festival: ["fest week, sleep is optional 🎶", "bass spilling from south campus", "festival energy, you in?"],
  break:    ["kamand is quiet today 🦌", "vacation calm, you here for what", "break mode, low expectations"]
};
// Day-of-week greetings — used early Mon and late Fri.
const DOW_GREETS = {
  mon_early: ["monday morning, you survived the weekend?", "monday haze, what do you need ☕"],
  fri_late:  ["friday energy, plans?", "weekend incoming, you ready"]
};
function dailyGreet() {
  try {
    const seed = localDateKey() + (getName() || "anon");
    let h = 0;
    for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
    const abs = Math.abs(h);

    // Phase Q5 — soft memory re-greet (~25% chance) if a recent topic exists.
    // Bucket-only, never references the raw query text. Privacy-safe.
    try {
      const raw = localStorage.getItem("ac:lastTopic");
      if (raw) {
        const last = JSON.parse(raw);
        if (last && last.topic && last.ts && (Date.now() - last.ts) < 48 * 3600 * 1000) {
          if ((abs % 4) === 0) return `hey, you again — last time it was ${last.topic}, sorted?`;
        }
      }
    } catch {}

    // Phase-specific greeting (~50% when phase active).
    const phase = (typeof document !== "undefined" && document.body && document.body.dataset.acPhase) || "regular";
    const dow = (typeof document !== "undefined" && document.body && document.body.dataset.acDay) || "";
    const hour = new Date().getHours();
    if (PHASE_GREETS[phase] && (abs & 1)) {
      return PHASE_GREETS[phase][abs % PHASE_GREETS[phase].length];
    }
    if (dow === "mon" && hour < 11 && (abs & 2)) return DOW_GREETS.mon_early[abs % DOW_GREETS.mon_early.length];
    if (dow === "fri" && hour >= 16 && (abs & 2)) return DOW_GREETS.fri_late[abs % DOW_GREETS.fri_late.length];
    return DAILY_GREETS[abs % DAILY_GREETS.length];
  } catch { return DAILY_GREETS[0]; }
}

// Phase Q5 — record the coarse topic bucket of a query for future soft re-greet.
// Stored in localStorage as { topic, ts }. Bucket-only, NEVER the raw query.
function rememberTopic(q) {
  try {
    if (!q) return;
    const intents = detectIntents(q);
    if (!intents.length) return;
    const topic = intents[0]; // e.g., "bus", "mess", "hostel"
    localStorage.setItem("ac:lastTopic", JSON.stringify({ topic, ts: Date.now() }));
  } catch {}
}

let presenceCount = null;
async function fetchPresence() {
  try {
    const resp = await fetch("/api/ask/presence", { headers: { "Accept": "application/json" } });
    if (!resp.ok) return;
    const j = await resp.json();
    presenceCount = j?.count || null;
  } catch {}
}

// --- Mini markdown (used in streamed text) ---
function escapeHtmlSafe(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
// Belt-and-suspenders: even after the persona rules, the model can slip and
// emit 3 emojis or "jaan, cutie". tidyReply enforces the rules on the client
// before the final bubble re-render.
const BANNED_NICKNAMES = /\b(ja+n+|cutiee*|sweet(?:ie|y)|babes?|baby|darling|honey|hottie|sexy)\b[,!.\s]*/gi;
// Allowed nicknames — but only ONE per reply (drop 2nd+ occurrence).
const ALLOWED_NICK_RE = /\b(yaar+|bro+|bestie|dude|buddy|fam|boss)\b[,!.]*/gi;
// "abhi" is a Hindi filler particle the model overuses. Cap at one per reply.
const ABHI_RE = /\babhi\b[,!.]*/gi;
// "scene kya hai" / "kya scene hai" / "kya scene" / "abhi kya scene" / "anyway scene kya hai"
// used as a tail closer. Strip when it appears at the end. Catches all variants
// observed in production logs (rows 113, 114, 126, 140, 149, 156, 158-162, 164, 175-181).
const TRAILING_SCENE_RE = /[,.\s]*(?:anyway[,.\s]+)?(?:abhi\s+)?(?:scene\s+kya\s+(?:hai|scene)|kya\s+(?:scene\s+(?:hai)?|hai|baat\s+hai))[\s?!.]*\s*\p{Extended_Pictographic}*\s*$/iu;
// Mid-sentence "kya scene hai aaj <thing>" / "kya scene hai mein" — model
// sometimes uses it inside a sentence instead of as a closer. Strip the verbal
// tic and let the rest of the sentence flow.
const MID_SCENE_RE = /\b(?:abhi\s+)?(?:scene\s+kya\s+hai|kya\s+scene\s+hai|kya\s+scene)\s+(?=(?:aaj|aaj\s+kal|mein|mein\b))/gi;
// GPT-style canned refusals leak from gpt-oss-120b. Replace with friend-style
// decline. Captures "i'm sorry, but i can't help with that" and variants.
const CANNED_REFUSAL_RE = /^[\s'"]*(?:i'?m\s+sorry[,.\s]+(?:but\s+)?)?i\s+(?:can'?t|cannot|am\s+(?:not\s+able\s+to|unable\s+to))\s+(?:help|assist|do)\s+(?:with\s+)?that\.?\s*$/i;
// Strip chai-shop pitches tacked onto replies that aren't about food. The
// model keeps adding "you can snag a chai from the shop near indira market
// if you need a break" as a closer regardless of topic. We catch the trailing
// "(comma|dash) optional 'you can' + chai-related phrasing referencing shop/stall/market"
// when it appears in the last clause of a reply.
const TRAILING_CHAI_PITCH_RE = /[,\-—–]\s*(?:and\s+|then\s+|plus\s+)?(?:you\s+can\s+|maybe\s+|you\s+could\s+|wanna\s+|to\s+)?(?:grab|snag|catch|enjoy|sip|drink|try|hit\s+up|swing\s+by)\s+(?:a\s+|some\s+)?(?:hot\s+|fresh\s+|killer\s+)?chai\s+(?:from\s+|at\s+|near\s+|outside\s+)?[^.!?]{0,80}?(?:shop|stall|market|indira)[^.!?]{0,80}?(?:[.!?]|$)/i;
const EMOJI_RE = /\p{Extended_Pictographic}/gu;
// Quirky openers the model sometimes slips into when persona traits are listed.
// Strip the leading "as a <trait>" / "being a senior" / "speaking as your senior"
// preface — the rest of the sentence usually still reads fine, just re-cap.
const BANNED_OPENERS = /^(?:\s*)(?:as\s+a\s+(?:chai-loving|chai-craving|cold|tired|3rd[- ]?year|senior)\s+(?:senior\s+|student\s+)?(?:on\s+campus\s*)?[,.\s]+|being\s+a\s+(?:senior|3rd-year)[,.\s]+|speaking\s+as\s+(?:your\s+)?(?:senior|campus\s+mate)[,.\s]+)/i;
// Strip mid-reply self-disclosure: "I'm Claude", "i am gemini", "as openai's model".
// BANNED_OPENERS catches leading-only "as an AI" prefaces; this catches mid-reply slips.
const MID_REPLY_SELF_DISCLOSURE = /\b(?:i'?m|i\s+am|i\s+was\s+(?:made|built|created|trained)\s+by|i'?m\s+(?:made|built|created|trained)\s+by|as\s+(?:an?\s+)?(?:openai'?s?|anthropic'?s?|google'?s?|meta'?s?))\s+(?:an?\s+|the\s+)?(?:claude|gemini|gpt|chatgpt|llama|openai|anthropic|google'?s?\s+(?:ai|model)|llm|large\s+language\s+model|language\s+model)\b[^.!?]*[.!?]?\s*/gi;
function tidyReply(text) {
  if (!text) return "";
  let s = String(text);
  // Strip quirky-opener prefaces if present, then re-cap first char.
  const before = s;
  s = s.replace(BANNED_OPENERS, "");
  // Strip mid-reply "I'm Claude / made by OpenAI" slips (rare but happens on Gemini).
  s = s.replace(MID_REPLY_SELF_DISCLOSURE, "");
  if (s !== before && s.length) s = s[0].toLowerCase() + s.slice(1); // persona is lowercase anyway
  // Drop banned nicknames entirely.
  s = s.replace(BANNED_NICKNAMES, "");
  // Keep only the first allowed nickname; drop subsequent ones.
  let nickSeen = false;
  s = s.replace(ALLOWED_NICK_RE, (m) => {
    if (nickSeen) return "";
    nickSeen = true;
    return m;
  });
  // Cap "abhi" at one occurrence per reply (filler-word damper).
  let abhiSeen = false;
  s = s.replace(ABHI_RE, (m) => {
    if (abhiSeen) return "";
    abhiSeen = true;
    return m;
  });
  // Strip trailing "scene kya hai" / "kya scene" / "abhi kya scene" closer
  // when it appears as a tail after the actual answer.
  s = s.replace(TRAILING_SCENE_RE, "");
  // Also strip mid-sentence "kya scene hai aaj X" tic.
  s = s.replace(MID_SCENE_RE, "");
  // Strip tacked-on chai-shop pitches from non-food replies. Cleanup the
  // dangling comma/dash that preceded the pitch and re-end the sentence.
  s = s.replace(TRAILING_CHAI_PITCH_RE, ".");
  // Replace GPT-style canned refusals with friend-style declines.
  if (CANNED_REFUSAL_RE.test(s.trim())) {
    const friendlyDeclines = ["nah, skip that one.", "haha pass on that.", "not my thing.", "next topic, friend."];
    s = friendlyDeclines[Math.floor(Math.random() * friendlyDeclines.length)];
  }
  s = s.replace(/!{2,}/g, "!").replace(/\?{2,}/g, "?").replace(/\.{4,}/g, "…");
  // Collapse runs of identical emoji to one occurrence.
  s = s.replace(/(\p{Extended_Pictographic})\1+/gu, "$1");
  // Keep at most ONE emoji total. Drop subsequent ones.
  let emoSeen = false;
  s = s.replace(EMOJI_RE, (m) => {
    if (emoSeen) return "";
    emoSeen = true;
    return m;
  });
  // Cleanup: double spaces / stray leading commas left by nickname removal.
  s = s.replace(/\s+([,.;:!?])/g, "$1");
  s = s.replace(/^[\s,.;:!?]+/, "");
  s = s.replace(/  +/g, " ").trim();
  return s;
}

function miniMarkdown(text) {
  let s = escapeHtmlSafe(text);
  try {
    s = s.replace(/:fire:/g, "🔥").replace(/:heart:/g, "💖").replace(/:star:/g, "⭐").replace(/:sparkles:/g, "✨").replace(/:wink:/g, "😉");
    s = s.replace(/`([^`\n]+)`/g, "<code>$1</code>");
    s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|\W)\*([^*\n]+)\*(?=\W|$)/g, "$1<em>$2</em>");
    // Use only http/https URLs. Skip if already inside an autolink/anchor.
    s = s.replace(/(^|[^"'>])(https?:\/\/[^\s<>"']+)/g,
      (_m, pre, url) => `${pre}<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`);
    const AUTO_LINK_TERMS = [
      ["library", "library"], ["catalyst", "catalyst"], ["exodia", "festivals"],
      ["xpecto", "festivals"], ["rann-neeti", "festivals"], ["frosthack", "festivals"],
      ["hostels", "hostels"], ["next bus", "next bus"]
    ];
    AUTO_LINK_TERMS.forEach(([term, q]) => {
      // Use word boundaries (\b) — safer across browsers than lookbehind, and
      // we skip matches that land inside an existing tag attribute.
      const re = new RegExp(`\\b(${term.replace(/[-]/g, "\\-")})\\b(?![^<]*>)`, "gi");
      s = s.replace(re, (m) => `<span class="ac-autolink" data-ask="${escapeHtmlSafe(q)}">${m}</span>`);
    });
  } catch { return escapeHtmlSafe(text); }
  return s;
}

// --- Reactions + pins (localStorage) ---
function loadJSON(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; } }
function saveJSON(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch {} }
function addReaction(bubble, emoji) {
  const stack = bubble.querySelector(".ac-bubble-stack") || bubble;
  let chip = stack.querySelector(".ac-bubble-reaction");
  if (!chip) {
    chip = el("span", "ac-bubble-reaction");
    bubble.querySelector(".ac-bubble-body").appendChild(chip);
  }
  chip.textContent = emoji;
}
function pinBubble(bubble) {
  const text = (bubble.querySelector(".ac-bubble-body")?.textContent || "").trim().slice(0, 280);
  if (!text) return;
  const pins = loadJSON("ac:pins", []);
  if (pins.some(p => p.text === text)) return;
  pins.unshift({ text, ts: Date.now() });
  saveJSON("ac:pins", pins.slice(0, 30));
  if (typeof showToast === "function") try { showToast("pinned 💌"); } catch {}
}
function renderPinPanel() {
  const list = document.getElementById("askCampusPinList");
  if (!list) return;
  const pins = loadJSON("ac:pins", []);
  list.replaceChildren();
  if (!pins.length) {
    const empty = el("div", "ac-pin-empty", "no pinned messages yet. long-press a reply to pin it.");
    list.appendChild(empty);
    return;
  }
  pins.forEach(p => {
    const item = el("div", "ac-pin-item", p.text);
    item.title = "Tap to ask again";
    item.addEventListener("click", () => {
      document.getElementById("askCampusPinPanel")?.classList.remove("is-on");
      // Re-ask the pinned line so the assistant brings it back fresh.
      ask(p.text);
    });
    list.appendChild(item);
  });
}

// --- Long-press / right-click action sheet ---
let longPressTimer = null;
function bindBubbleActions() {
  if (!chatStream) return;
  const start = (target, x, y) => {
    longPressTimer = setTimeout(() => openActionSheet(target), 520);
  };
  const cancel = () => { if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; } };
  chatStream.addEventListener("touchstart", e => {
    const b = e.target.closest(".ac-bubble--ai");
    if (b) start(b);
  }, { passive: true });
  chatStream.addEventListener("touchend", cancel);
  chatStream.addEventListener("touchmove", cancel);
  chatStream.addEventListener("contextmenu", e => {
    const b = e.target.closest(".ac-bubble--ai");
    if (b) { e.preventDefault(); openActionSheet(b); }
  });
  chatStream.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
    const b = e.target.closest(".ac-bubble--ai");
    if (b) start(b);
  });
  chatStream.addEventListener("mouseup", cancel);
  chatStream.addEventListener("mouseleave", cancel);
  // Auto-link clicks + restored follow-up chips (history rehydrate has no
  // inline listeners). Fresh chips have their own listener that calls
  // stopPropagation, so this only fires for restored or inline-html chips.
  chatStream.addEventListener("click", e => {
    const al = e.target.closest(".ac-autolink");
    if (al && al.dataset.ask) { ask(al.dataset.ask); return; }
    const fp = e.target.closest(".ac-followup");
    if (fp && fp.dataset.fresh !== "1" && fp.textContent) {
      ask(fp.textContent);
      return;
    }
    // Restored apology / fallback chips: live click handlers are gone after
    // a page refresh, so delegate from the stream container.
    const act = e.target.closest(".ac-action[data-ask]");
    if (act && act.dataset.ask) ask(act.dataset.ask);
  });
}
function openActionSheet(bubble) {
  closeActionSheet();
  const back = el("div", "ac-sheet-backdrop");
  back.id = "ac-sheet-back";
  const sheet = el("div", "ac-sheet");
  sheet.appendChild(el("div", "ac-sheet-handle"));
  const mkRow = (label, onClick) => {
    const r = el("button", "ac-sheet-row", label);
    r.type = "button";
    r.addEventListener("click", () => { onClick(); closeActionSheet(); });
    return r;
  };
  sheet.appendChild(mkRow("📋  Copy", () => {
    // Prefer the stream-text (LLM replies). Fall back to the result-intro or
    // the whole body for card-style replies. Strip follow-ups + meta.
    const body = bubble.querySelector(".ac-bubble-body");
    const txEl = body?.querySelector(".ac-stream-text") || body?.querySelector(".ac-result-intro");
    const t = (txEl?.textContent || body?.textContent || "").trim();
    if (t) navigator.clipboard?.writeText(t).catch(() => {});
  }));
  sheet.appendChild(mkRow("📌  Pin", () => pinBubble(bubble)));
  sheet.appendChild(mkRow("🔁  Regenerate", () => {
    // Anti-spam: ignore if same bubble was regenerated < 2s ago OR if any other
    // regenerate is currently in-flight (global lock prevents concurrent LLM
    // calls across multiple bubbles being smashed at once).
    const now = Date.now();
    if (bubble.__lastRegen && now - bubble.__lastRegen < 2000) return;
    if (window.__acRegenLock && now - window.__acRegenLock < 2000) return;
    bubble.__lastRegen = now;
    window.__acRegenLock = now;
    const prevUser = bubble.previousElementSibling;
    const text = prevUser?.querySelector(".ac-bubble-body")?.textContent;
    if (text) { bubble.remove(); ask(text, { regenerate: true }); }
  }));
  const react = el("div", "ac-sheet-reactions");
  ["👍","💖","😂","🥹","🔥"].forEach(em => {
    const b = el("button", null, em);
    b.type = "button";
    b.addEventListener("click", () => { addReaction(bubble, em); closeActionSheet(); });
    react.appendChild(b);
  });
  sheet.appendChild(react);
  document.body.appendChild(back);
  document.body.appendChild(sheet);
  back.addEventListener("click", closeActionSheet);
}
function closeActionSheet() {
  document.getElementById("ac-sheet-back")?.remove();
  document.querySelector(".ac-sheet")?.remove();
}

// --- Settings popover ---
// Flirt level is always max — UI removed per user feedback. Kept getMode()
// so existing code paths (cache key, payload) keep working.
function getMode() { return "max"; }
function openSettings(anchor) {
  closeSettings();
  const initialName = getName();
  const back = el("div", "ac-pop-backdrop");
  back.id = "ac-pop-back";
  const pop = el("div", "ac-pop");
  pop.id = "ac-settings-pop";
  pop.dataset.initialName = initialName;
  const profSummary = profileSummary(getProfile());
  pop.innerHTML = `
    <h4>Your vibe</h4>
    <div class="ac-pop-row">
      <input type="text" id="ac-pop-name" placeholder="what should i call you?" value="${escapeHtmlSafe(initialName)}" maxlength="24">
    </div>
    <button type="button" class="ac-pop-action" id="ac-pop-profile">
      ${profSummary ? `Edit profile <span class="ac-pop-sub">${escapeHtmlSafe(profSummary)}</span>` : "Set up profile"}
    </button>
    <button type="button" class="ac-pop-action" id="ac-pop-threads">Saved threads</button>
    <button type="button" class="ac-pop-danger" id="ac-pop-reset">Reset memory</button>
  `;
  document.body.appendChild(back);
  document.body.appendChild(pop);
  pop.style.position = "fixed";
  const r = anchor.getBoundingClientRect();
  pop.style.top = (r.bottom + 8) + "px";
  pop.style.right = Math.max(8, window.innerWidth - r.right) + "px";

  pop.querySelector("#ac-pop-name").addEventListener("input", e => setName(e.target.value));
  pop.querySelector("#ac-pop-profile").addEventListener("click", () => { closeSettings(initialName); openProfileWizard(); });
  pop.querySelector("#ac-pop-threads").addEventListener("click", () => { closeSettings(initialName); openThreadDrawer(); });
  pop.querySelector("#ac-pop-reset").addEventListener("click", () => {
    if (!confirm("Reset name, chats, pins, reactions?")) return;
    ["ac:name","ac:streak:count","ac:streak:last","ac:pins","ac:mode","ac:f:all","ac:lastTopic"]
      .forEach(k => { try { localStorage.removeItem(k); } catch {} });
    try { sessionStorage.removeItem(HISTORY_KEY); } catch {}
    history = [];
    if (chatStream) chatStream.replaceChildren();
    closeSettings();
    ask("");
  });

  // Outside click on the backdrop closes; also Esc.
  back.addEventListener("click", () => closeSettings(initialName));
  const onEsc = (e) => { if (e.key === "Escape") { closeSettings(initialName); window.removeEventListener("keydown", onEsc); } };
  window.addEventListener("keydown", onEsc);
}
function closeSettings(initialName) {
  const pop = document.getElementById("ac-settings-pop");
  // Pull the initial name off the popover if the caller didn't pass it.
  if (typeof initialName !== "string" && pop) initialName = pop.dataset.initialName || "";
  document.getElementById("ac-pop-back")?.remove();
  pop?.remove();
  if (typeof initialName === "string" && initialName !== getName()) {
    const hero = chatStream?.querySelector(".ac-hero");
    if (hero) hero.replaceWith(makeHero());
  }
}

function renderInline(results, q) {
  if (!answer) return;
  answer.replaceChildren(buildAssistantContent(results));
}

function renderEmptyInline() {
  // Homepage compact card shows the chip groups and "Open chat" link in the
  // head — no need for a duplicate intro card here. Just leave the answer
  // area empty until the user actually asks something.
  if (!answer) return;
  answer.replaceChildren();
}

function renderDidYouMean(raw) {
  const node = el("div");
  const r = {
    body: `i didn't quite catch "${String(raw || "").slice(0, 80)}". try one of these?`,
    actions: []
  };
  const box = createResultBox(r);
  const row = el("div", "ac-bubble-actions");
  FALLBACK_SUGGESTIONS.forEach(s => row.appendChild(createAction({ kind: "ask", ask: s.ask, label: s.label })));
  box.appendChild(row);
  node.appendChild(box);
  return node;
}

// ---------- Hero / empty state for the full-page chat ----------

function svgGlyph(svgString) {
  const wrap = document.createElement("span");
  wrap.setAttribute("aria-hidden", "true");
  wrap.style.display = "inline-flex";
  wrap.innerHTML = svgString;
  return wrap;
}

function chipGroup(svg, title, chips) {
  const group = el("div", "ac-chip-group");
  const head = el("div", "ac-chip-group-head");
  const icon = el("span", "ac-chip-group-icon");
  icon.appendChild(svgGlyph(svg));
  head.append(icon, el("span", "ac-chip-group-title", title));
  group.appendChild(head);
  const row = el("div", "ac-chip-row");
  chips.forEach(([label, ask]) => {
    const btn = el("button", "ac-chip", label);
    btn.type = "button";
    btn.addEventListener("click", () => {
      input.value = ask;
      askFn(ask);
    });
    row.appendChild(btn);
  });
  group.appendChild(row);
  return group;
}

// askFn is resolved later (ask() is hoisted, but we keep this indirection so
// the chip-group binding works whether ask() is defined above or below).
let askFn = () => {};

function makeHero() {
  const hero = el("div", "ac-hero");
  const name = getName();
  const streak = bumpStreak();

  // Personalized flirty greeting
  const greet = el("h1", "ac-hero-greeting");
  const wave = el("span", "ac-hero-emoji", "👋");
  if (name) {
    greet.append(`hii ${name} `, wave, ` — ${dailyGreet()}`);
  } else {
    greet.append(`hii `, wave, ` — ${dailyGreet()}`);
  }
  hero.appendChild(greet);

  // Meta row: streak + presence + flirt mode
  const meta = el("div", "ac-hero-meta");
  if (streak > 1) {
    meta.appendChild(el("span", "ac-hero-chip", `🔥 ${streak} day streak`));
  }
  const presence = el("span", "ac-hero-presence");
  presence.textContent = presenceCount ? `${presenceCount} students chatting now` : "live on campus";
  meta.appendChild(presence);
  hero.appendChild(meta);

  hero.appendChild(el(
    "p",
    "ac-hero-sub",
    name ? `your campus mate is here ${name}. ask me anything 💌` : "your campus mate for buses, mess, hostels, contacts, fests. ask away 😉"
  ));

  // Time-of-day quick chips first (rotates morning/afternoon/evening/night)
  const tod = el("div", "ac-chip-groups");
  const todGroup = chipGroup(SVG.spark, "for right now", timeOfDayChips().map(c => [c.label, c.ask]));
  tod.appendChild(todGroup);
  hero.appendChild(tod);

  const groups = el("div", "ac-chip-groups");
  groups.appendChild(chipGroup(SVG.bus, "Transport", [
    ["Next bus", "next bus"],
    ["Mandi → Kamand", "bus from mandi to kamand"],
    ["Cab pool", "cab chandigarh tomorrow"]
  ]));
  groups.appendChild(chipGroup(SVG.food, "Food & Mess", [
    ["Food tonight", "food tonight"],
    ["Breakfast menu", "today breakfast"],
    ["Mess timings", "mess timings"]
  ]));
  groups.appendChild(chipGroup(SVG.book, "Academics", [
    ["Next exam", "next exam"],
    ["PYQs CS-301", "PYQ CS301"],
    ["SGPA calc", "sgpa calculator"]
  ]));
  groups.appendChild(chipGroup(SVG.people, "People", [
    ["Dean academics", "dean academics phone"],
    ["Security", "security office number"],
    ["Hostel warden", "hostel warden"]
  ]));
  groups.appendChild(chipGroup(SVG.home, "Campus", [
    ["Hostels", "hostels"],
    ["Library", "library"],
    ["Sports complex", "sports complex"]
  ]));
  groups.appendChild(chipGroup(SVG.spark, "Life", [
    ["Festivals", "festivals"],
    ["Clubs", "clubs"],
    ["Birthdays today", "today birthdays"]
  ]));
  hero.appendChild(groups);

  // If first time, ask for name inline (one-shot)
  if (!name) {
    const ask4name = el("form", "ac-input-wrap");
    ask4name.style.marginTop = "16px";
    const inp = el("input", "ac-input");
    inp.type = "text"; inp.placeholder = "what should i call you? 👀"; inp.maxLength = 24;
    const btn = el("button", "ac-send-btn"); btn.type = "submit"; btn.textContent = "save";
    ask4name.append(inp, btn);
    ask4name.addEventListener("submit", e => {
      e.preventDefault();
      const v = inp.value.trim();
      if (!v) return;
      setName(v);
      const newHero = makeHero();
      hero.replaceWith(newHero);
    });
    hero.appendChild(ask4name);
  }

  return hero;
}

// ---------- Intent helpers ----------

function detectIntents(q) {
  const intents = [];
  Object.entries(INTENTS).forEach(([intent, words]) => {
    if (hasAny(q, words)) intents.push(intent);
  });
  if (/\b(cs|ee|me|ce|ph|ch|ma|hs|sm|sc|bm|de|id|me|mt|mn|ec|it|am|ds|en|ev|ba|bb|hp|cp|cm)\s*-?\s*\d{3,4}\b/i.test(q) && !intents.includes("study")) intents.push("study");
  // Advisory / personal / semester-specific asks must go to the LLM, not the static knowledge card / reviews list.
  // E.g. "which spring 2026 courses can I take as MTech" trips knowledge+reviews keywords but is really a filter/eligibility question.
  const advisoryOverride = /\b(can i|should i|which|what should|recommend|recommendation|suggest|sugest|suggestion|advise|advice|eligible|eligibility|allowed|take this|register|enroll|filter|easiest|hardest|best|fit me|fits me|suit me|suits me|spring 2026|fall 2025|fall 2026|this sem|this semester|next sem|next semester|last sem|last semester|research student|research scholar|research topic|research area|phd student|phd scholar|mtech student|btech student|mtech in|phd in|btech in|msc in|teaches|teaching|who is teaching|who teaches|instructor|professor of|my research|my topic|my interest|my advisor|my supervisor|my guide|credits to|credits left|credits remaining|credit short|credit shortfall|compared?|comparison|versus|vs\.?|difference|different from|better than|worse than|cheaper|costlier|more expensive|less expensive|affordable|worth it|other iits?|other colleges?|other institutes?|than iit|than other|why is|why are|why does|fee hike|hiked?|increased?|refund|installment|instalment|emi|education loan|pay in parts|partial payment)\b/i;
  // Personal/self-reference with a degree term — strong signal this is advisory, not a generic "tell me about IIT Mandi" lookup.
  const personalDegreeOverride = /\b(i\s+am|i'?m|i\s+have|i\s+need|i\s+want|me\s+a|me\s+some|my|doing|pursuing|enrolled\s+in)\b[^.?!]{0,80}\b(mtech|m\.?tech|mtech\s*r|phd|ph\.?d|btech|b\.?tech|msc|m\.?sc|mba|dual\s*degree|research\s+scholar)\b/i;
  if (advisoryOverride.test(q) || personalDegreeOverride.test(q)) {
    for (const k of ["knowledge", "reviews", "marketplace"]) {
      const i = intents.indexOf(k);
      if (i !== -1) intents.splice(i, 1);
    }
  }
  // De-dupe and prefer knowledge first when both knowledge + directory match
  // (e.g., "director" hits both — knowledge gives the description, directory gives the contact).
  return [...new Set(intents)].slice(0, 3);
}

function cleanLookupQuery(q, words) {
  let out = q;
  words.forEach(word => { out = out.replace(new RegExp(`\\b${word}\\b`, "gi"), " "); });
  return out.replace(/\b(of|for|the|a|an|please|tell|me|show|find|search|number|details|today|tomorrow)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------- Result builders ----------

function getBusResult(q) {
  let from = "all";
  if (q.includes("from mandi") || q.includes("mandi to") || q.includes("to campus") || q.includes("to north")) from = "mandi";
  else if (q.includes("to mandi") || q.includes("from north") || q.includes("north to")) from = "north";
  else if (q.includes("from south") || q.includes("south to")) from = "south";
  const buses = getNextBuses(from, 4);
  if (!buses.length) {
    return {
      title: "No more buses today",
      body: `oof, no buses left for today 🚌 the full tracker has tomorrow's schedule.`,
      actions: [{ href: "bus.html", label: "Open Bus Tracker" }]
    };
  }
  return {
    title: "Next campus buses",
    body: `${phraseFor(q)} here's what's rolling up next 🚌`,
    actions: [{ href: "bus.html", label: "Full schedule" }],
    render: () => busCard(buses)
  };
}

function getMessResult(q) {
  const meal = messForDay(new Date());
  const key = todayMealKey(q);
  const label = key.charAt(0).toUpperCase() + key.slice(1);
  const text = meal?.[key];
  return {
    title: text ? `${label} today` : "Mess menu not found",
    body: text
      ? `${phraseFor(q)} mess is serving ${label.toLowerCase()} today 🍱`
      : "hmm no menu for today. the home page might have the latest from admin.",
    actions: [
      { href: "#messMenuCard", label: "Jump to Menu" },
      { href: "calendar.html", label: "Open Calendar", secondary: true }
    ],
    render: () => mealCard(key, label, text)
  };
}

function getCalendarResult(q) {
  const today = new Date();
  const from = localISO(today);
  const to = localISO(addDays(today, 45));
  let events = getBuiltInEventsInRange(from, to);
  if (q.includes("exam")) events = events.filter(e => /exam/i.test(e.type || "") || /exam/i.test(e.title || ""));
  else if (q.includes("holiday")) events = events.filter(e => /holiday|festival/i.test(e.type || ""));
  else if (q.includes("deadline")) events = events.filter(e => /deadline/i.test(e.type || "") || /deadline|submission/i.test(e.title || ""));
  else if (q.includes("vacation") || q.includes("break")) events = events.filter(e => /break/i.test(e.type || "") || /vacation|break/i.test(e.title || ""));
  const top = events.slice(0, 5);
  const title = q.includes("exam") ? "Upcoming exams" :
                q.includes("holiday") ? "Upcoming holidays" :
                q.includes("deadline") ? "Upcoming deadlines" : "Upcoming calendar events";
  return {
    title,
    body: top.length ? `${phraseFor(q)} here's what's coming up 🗓` : "nothing on the calendar soon. chill 😎",
    actions: [{ href: "calendar.html", label: "Open full calendar" }],
    render: () => eventCard(top)
  };
}

function getDirectoryResult(q) {
  const lookup = cleanLookupQuery(q, ["directory", "phone", "contact", "email", "mail", "office", "location", "where", "extension", "number"]);
  if (lookup.length < 2) {
    return {
      title: "Campus Directory",
      body: "tell me who you're looking for. name, office, section, phone, anything 👇",
      actions: [{ href: "directory.html", label: "Open Directory" }]
    };
  }
  const matches = searchDirectoryEntries(lookup, 20);
  if (!matches.length) {
    return {
      title: "No directory match",
      body: "hmm no match. try a shorter name, section, office, or extension?",
      actions: [{ href: "directory.html", label: "Open Directory" }]
    };
  }
  const visible = matches.slice(0, 5);
  const more = matches.length - visible.length;
  return {
    title: matches.length === 1 ? "Directory match" : `${matches.length} directory matches`,
    body: `${phraseFor(q)} found 'em. tap to call, mail, or copy 💌`,
    actions: [{ href: "directory.html", label: "Open full directory" }],
    render: () => {
      const wrap = el("div", "person-card-list");
      visible.forEach(entry => wrap.appendChild(personCard(entry)));
      if (more > 0) {
        const moreBtn = el("button", "ask-campus-action secondary", `Show ${more} more`);
        moreBtn.type = "button";
        moreBtn.addEventListener("click", () => {
          matches.slice(5).forEach(entry => wrap.insertBefore(personCard(entry), moreBtn));
          moreBtn.remove();
        });
        wrap.appendChild(moreBtn);
      }
      return wrap;
    }
  };
}

function getKnowledgeResult(q) {
  const ans = answerKnowledge(q);
  if (!ans) return null;
  return {
    title: ans.title,
    body: `${phraseFor(q)}`,
    actions: ans.actions || [],
    render: () => factCard("", ans.html)
  };
}

async function loadBirthdayWindow() {
  // Cache is valid only within the same local day. A session straddling
  // midnight (or a refresh after sleeping past midnight) re-fetches so the
  // "today" window stays accurate.
  const today = (typeof localDateKey === "function") ? localDateKey() : new Date().toISOString().slice(0,10);
  if (birthdayCache && birthdayCacheDay === today && Date.now() - birthdayCacheAt < CACHE_TTL) return birthdayCache;
  const data = await fetchJson("/api/birthdays", { cacheKey: "api:birthdays" });
  if (data.ok === false) throw new Error("birthdays_unavailable");
  birthdayCache = data;
  birthdayCacheAt = Date.now();
  birthdayCacheDay = today;
  return data;
}

async function getBirthdayResult(q) {
  const data = await loadBirthdayWindow();
  const days = Array.isArray(data.days) ? data.days : [];
  const people = days.flatMap(day => (day.people || []).map(person => ({ ...person, dayLabel: person.dayLabel || day.label, dateLabel: person.dateLabel || day.dateLabel })));
  const lookup = cleanLookupQuery(q, ["birthday", "birthdays", "born", "wish"]);
  let filtered = people;
  if (q.includes("today")) filtered = people.filter(p => p.dayKey === "today");
  else if (q.includes("tomorrow")) filtered = people.filter(p => p.dayKey === "tomorrow");
  else if (q.includes("yesterday")) filtered = people.filter(p => p.dayKey === "yesterday");
  if (lookup.length >= 2) {
    const needle = lookup.toLowerCase();
    filtered = people.filter(p => `${p.name || ""} ${p.roll || ""}`.toLowerCase().includes(needle));
  }
  const totalToday = people.filter(p => p.dayKey === "today").length;
  return {
    title: lookup.length >= 2 ? "Birthday match" : "Birthday board",
    body: filtered.length ? `Today: ${totalToday}. Showing the visible-window matches.` : "No visible birthday match. The assistant only checks yesterday, today, tomorrow, and the day after.",
    actions: [{ href: "birthday.html", label: "Open full page" }],
    rows: filtered.slice(0, 5).map(p => ({ main: p.name || "Student", sub: `${p.roll || "Roll not listed"} - ${p.dayLabel || "Birthday"} - ${p.dateLabel || ""} - ${Number(p.likes || 0)} wishes` }))
  };
}

function renderUnavailable(title, href) {
  return {
    title,
    body: "This source is unavailable right now. The full page may still load if you retry there.",
    actions: [{ href, label: "Open full page" }],
    rows: []
  };
}

async function getReviewsResult(q) {
  const toggles = await loadFeatureToggles();
  if (toggles.reviewsEnabled === false) return renderUnavailable("Course reviews disabled", "reviews.html");
  const docs = (await firestoreList("reviews", 120)).filter(r => r.status !== "deleted");
  const lookup = cleanLookupQuery(q, ["review", "reviews", "professor", "course"]);
  const filtered = lookup ? docs.filter(r => `${r.courseCode || ""} ${r.courseName || ""} ${r.professor || ""}`.toLowerCase().includes(lookup)) : docs;
  const groups = new Map();
  filtered.forEach(r => {
    const key = String(r.courseCode || "MISC").toUpperCase();
    const g = groups.get(key) || { code: key, name: r.courseName || "", profs: new Set(), ratings: [], count: 0 };
    if (r.professor) g.profs.add(r.professor);
    if (Number(r.overall) > 0) g.ratings.push(Number(r.overall));
    g.count++;
    groups.set(key, g);
  });
  const rows = [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 3).map(g => {
    const avg = g.ratings.length ? (g.ratings.reduce((a, b) => a + b, 0) / g.ratings.length).toFixed(1) : "n/a";
    return { main: `${g.code}${g.name ? ` - ${g.name}` : ""}`, sub: `${g.count} review${g.count !== 1 ? "s" : ""} - avg ${avg}/5${g.profs.size ? ` - ${[...g.profs].slice(0, 2).join(", ")}` : ""}` };
  });
  return { title: "Course review summary", body: rows.length ? "Showing capped course summaries." : "No matching reviews found.", actions: [{ href: "reviews.html", label: "Open full page" }], rows };
}

async function getMarketplaceResult(q) {
  const toggles = await loadFeatureToggles();
  if (toggles.marketplaceEnabled === false) return renderUnavailable("Marketplace disabled", "marketplace.html");
  const docs = (await firestoreList("marketplace", 80)).filter(i => i.status !== "deleted" && i.status !== "sold");
  const lookup = cleanLookupQuery(q, ["marketplace", "buy", "sell", "cheap", "available"]);
  const filtered = lookup ? docs.filter(i => `${i.title || ""} ${i.description || ""} ${i.category || ""}`.toLowerCase().includes(lookup)) : docs;
  const rows = filtered.slice(0, 4).map(i => ({ main: `${i.title || "Listing"} - ${Number(i.price || 0) ? "Rs " + Number(i.price).toLocaleString() : "Free"}`, sub: `${i.category || "item"} - ${i.condition || "condition not listed"}` }));
  return { title: "Marketplace listings", body: rows.length ? "Showing capped available listings." : "No matching available listings found.", actions: [{ href: "marketplace.html", label: "Open full page" }], rows };
}

async function getPapersResult(q) {
  const docs = (await firestoreList("pastPapers", 120)).filter(p => !p.deleted);
  const course = (q.match(/\b(cs|ee|me|ce|ph|ch|ma|hs|sm|sc|bm|de|id|me|mt|mn|ec|it|am|ds|en|ev|ba|bb|hp|cp|cm)\s*-?\s*\d{3,4}\b/i) || [])[0];
  const lookup = (course || cleanLookupQuery(q, ["pyq", "paper", "papers", "previous", "year"])).replace(/\s+/g, "").toLowerCase();
  const filtered = lookup ? docs.filter(p => `${p.course || ""} ${p.title || ""}`.replace(/\s+/g, "").toLowerCase().includes(lookup)) : docs;
  return { title: "PYQ matches", body: "Searching paper metadata only, not PDF contents.", actions: [{ href: "study/papers.html", label: "Open full page" }], rows: filtered.slice(0, 5).map(p => ({ main: `${p.course || "Course"} - ${p.title || "Paper"}`, sub: `${p.type || "paper"}${p.year ? ` - ${p.year}` : ""}` })) };
}

async function getCabResult(q) {
  const toggles = await loadFeatureToggles();
  if (toggles.cabPoolEnabled === false) return renderUnavailable("Cab pool disabled", "cab.html");
  const rows = await supabaseSelect("cab_pools?select=*&status=in.(active,full)&order=ride_date.asc&order=ride_time.asc&limit=80", "sb:cab");
  const lookup = cleanLookupQuery(q, ["cab", "tomorrow", "today"]);
  let filtered = rows || [];
  if (lookup) filtered = filtered.filter(p => `${p.from_place || ""} ${p.to_place || ""} ${p.pickup_text || ""} ${p.drop_text || ""}`.toLowerCase().includes(lookup));
  if (q.includes("today")) filtered = filtered.filter(p => new Date(`${p.ride_date}T12:00:00`).toDateString() === new Date().toDateString());
  if (q.includes("tomorrow")) {
    const t = new Date(Date.now() + 86400000).toDateString();
    filtered = filtered.filter(p => new Date(`${p.ride_date}T12:00:00`).toDateString() === t);
  }
  return { title: "Cab pool matches", body: "Showing capped public ride summaries.", actions: [{ href: "cab.html", label: "Open full page" }], rows: filtered.slice(0, 4).map(p => ({ main: `${p.from_place || "From"} -> ${p.to_place || "To"}`, sub: `${safeDateTime(p.ride_date, p.ride_time)} - ${p.status || "active"}` })) };
}

async function getMeetupResult(q) {
  const toggles = await loadFeatureToggles();
  if (toggles.meetupEnabled === false) return renderUnavailable("Meetups disabled", "meetup.html");
  const rows = await supabaseSelect("meetups?select=*&status=eq.active&order=created_at.desc&limit=50", "sb:meetups");
  const lookup = cleanLookupQuery(q, ["meetup", "meetups", "event", "events", "today", "tomorrow"]);
  const filtered = lookup ? (rows || []).filter(m => `${m.title || ""} ${m.description || ""} ${m.category || ""}`.toLowerCase().includes(lookup)) : (rows || []);
  return { title: "Campus meetups", body: "Showing capped active meetup summaries.", actions: [{ href: "meetup.html", label: "Open full page" }], rows: filtered.slice(0, 4).map(m => ({ main: m.title || "Meetup", sub: `${m.category || "event"}${m.description ? ` - ${String(m.description).slice(0, 70)}` : ""}` })) };
}

function getStudyResult(q) {
  if (hasAny(q, ["sgpa", "cgpa", "grade", "grades", "calculator"])) {
    return { title: "SGPA / CGPA calculator", body: "Open the IIT Mandi 10-point grading calculator.", actions: [{ href: "study/grades.html", label: "Open Calculator" }], rows: [] };
  }
  if (q.includes("timetable") || q.includes("schedule") || q.includes("which slot") || q.includes("class venue")) {
    return { title: "My Timetable", body: "Pick your courses from the official Aug–Nov 2026 schedule — slots, rooms, campus and the shuttle you need to catch.", actions: [{ href: "study/timetable.html", label: "Open Timetable" }], rows: [] };
  }
  return getPapersResult(q);
}

function getStaticFeatureResult(q) {
  if (hasAny(q, ["random", "bored", "talk", "stranger"])) return { title: "Random Chat", body: "Meet someone anonymous on campus.", actions: [{ href: "random.html", label: "Open full page" }], rows: [] };
  return null;
}

async function resultForIntent(intent, q) {
  try {
    if (intent === "bus") return getBusResult(q);
    if (intent === "mess") return getMessResult(q);
    if (intent === "calendar") return getCalendarResult(q);
    if (intent === "directory") return getDirectoryResult(q);
    if (intent === "knowledge") return getKnowledgeResult(q);
    if (intent === "birthday") return await getBirthdayResult(q);
    if (intent === "reviews") return await getReviewsResult(q);
    if (intent === "marketplace") return await getMarketplaceResult(q);
    if (intent === "cab") return await getCabResult(q);
    if (intent === "meetup") return await getMeetupResult(q);
    if (intent === "study") return await getStudyResult(q);
    if (intent === "random") return getStaticFeatureResult(q);
  } catch {
    const href = intent === "reviews" ? "reviews.html" : intent === "marketplace" ? "marketplace.html" : intent === "cab" ? "cab.html" : intent === "meetup" ? "meetup.html" : intent === "birthday" ? "birthday.html" : intent === "study" ? "study/papers.html" : "calendar.html";
    return renderUnavailable(`${intent.charAt(0).toUpperCase() + intent.slice(1)} unavailable`, href);
  }
  return null;
}

// ---------- Main flow ----------

// ---------- Friend fallback (server-backed) ----------
// When the local matcher returns no intent in full-page chat, hit the worker
// for a streaming campus-mate reply. The user never sees this is server-backed
// — no badge, no "via X" label, identical to local-card bubbles.

function loadFriendCache() {
  try {
    const raw = localStorage.getItem(FRIEND_CACHE_PREFIX + "all");
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}

function saveFriendCache(map) {
  try {
    const entries = Object.entries(map);
    // Keep only newest FRIEND_CACHE_MAX
    if (entries.length > FRIEND_CACHE_MAX) {
      entries.sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
      const trimmed = Object.fromEntries(entries.slice(0, FRIEND_CACHE_MAX));
      localStorage.setItem(FRIEND_CACHE_PREFIX + "all", JSON.stringify(trimmed));
    } else {
      localStorage.setItem(FRIEND_CACHE_PREFIX + "all", JSON.stringify(map));
    }
  } catch {}
}

function friendCacheGet(key) {
  const map = loadFriendCache();
  const hit = map[key];
  if (!hit) return null;
  if (Date.now() - (hit.ts || 0) > FRIEND_CACHE_TTL) return null;
  return hit.text || null;
}

function friendCacheSet(key, text) {
  const map = loadFriendCache();
  map[key] = { text, ts: Date.now() };
  saveFriendCache(map);
}

// Shared SSE consumer used by both friendFallback (full-page) and
// inlineLlmFallback (homepage card). The worker JSON-encodes every data chunk
// so whitespace is preserved exactly. onChunk(text, accumulated) fires on
// After the 3rd successful answer (lifetime), softly suggest sharing Ask
// Campus to the user's WhatsApp group. share.js frequency-caps the nudge.
function bumpAskNudge() {
  try {
    const n = (parseInt(localStorage.getItem("ac_answers") || "0", 10) || 0) + 1;
    localStorage.setItem("ac_answers", String(n));
    if (n === 3 || (n > 3 && n % 15 === 0)) {
      import("./share.js").then(m => m.maybeNudge("askCampus")).catch(() => {});
    }
  } catch (_) {}
}

// every non-empty data chunk; returns { accumulated, errored }.
async function consumeAskSse(body, onChunk) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accumulated = "";
  let errored = null;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        let evName = "message";
        let dataLines = [];
        for (const line of frame.split("\n")) {
          if (line.startsWith("event:")) evName = line.slice(6).trim();
          else if (line.startsWith("data:")) {
            let raw = line.slice(5);
            if (raw.startsWith(" ")) raw = raw.slice(1);
            try { dataLines.push(JSON.parse(raw)); }
            catch { dataLines.push(raw); }
          }
        }
        const data = dataLines.join("");
        if (evName === "error") { errored = String(data).trim() || "blocked"; break; }
        if (evName === "done")  continue;
        if (data) {
          accumulated += data;
          try { onChunk && onChunk(data, accumulated); } catch {}
        }
      }
      if (errored) break;
    }
  } catch (e) {
    errored = (e && e.name === "AbortError") ? "aborted" : "stream";
  }
  return { accumulated, errored };
}

// Topic-aware chip suggestions for the apology bubble. When LLM errors on a
// query that DID mention a card-able topic (e.g. "what's for dinner" → mess
// card exists), prepend the relevant chip so the user has a one-click recovery
// instead of just generic fallbacks. By the time apologyBubble fires, the
// real card path already missed (else LLM wouldn't have been invoked), so
// this is a soft nudge, not a card replacement.
const TOPIC_CHIPS = [
  { match: /\b(mess|breakfast|lunch|dinner|menu|food|tiffin|khaana)\b/i, label: "Today's mess",      ask: "mess menu today" },
  { match: /\b(bus|shuttle|next bus|s2n|n2s|to mandi|from mandi)\b/i,    label: "Next bus",          ask: "next bus" },
  { match: /\b(exam|holiday|deadline|calendar|vacation|semester|sem end)\b/i, label: "Exam calendar", ask: "exam calendar" },
  { match: /\b(hostel|hostels|warden|room|allotment)\b/i,               label: "List hostels",      ask: "hostels" },
  { match: /\b(marketplace|sell|buy|cycle|laptop|book|second hand)\b/i, label: "Marketplace",       ask: "marketplace" },
  { match: /\b(cab|taxi|airport|chandigarh|delhi|kullu|manali)\b/i,     label: "Cab pool",          ask: "cab pool" },
  { match: /\b(birthday|born today|happy birthday)\b/i,                 label: "Today's birthdays", ask: "today birthdays" },
  { match: /\b(review|reviews|prof.*course|course.*prof)\b/i,           label: "Course reviews",    ask: "course reviews" }
];
function apologyBubble(code, query) {
  const msg = FRIEND_APOLOGIES[code] || FRIEND_APOLOGIES.default;
  const wrap = el("div");
  const box = createResultBox({ title: "", body: msg, actions: [] });
  const row = el("div", "ask-campus-suggestions");
  // Topic-aware priority chips first (max 2), then the standard fallbacks.
  const seen = new Set();
  if (query) {
    let added = 0;
    for (const t of TOPIC_CHIPS) {
      if (added >= 2) break;
      if (t.match.test(query)) {
        row.appendChild(createAction({ kind: "ask", ask: t.ask, label: t.label, secondary: true }));
        seen.add(t.ask);
        added++;
      }
    }
  }
  FALLBACK_SUGGESTIONS.forEach(s => {
    if (seen.has(s.ask)) return;
    row.appendChild(createAction({ kind: "ask", ask: s.ask, label: s.label, secondary: true }));
  });
  box.appendChild(row);
  wrap.appendChild(box);
  return wrap;
}

async function friendFallback(raw, typingBubble, opts = {}) {
  const q = normalize(raw);
  const mode = getMode();
  const name = getName();
  // Build last 3 turns from history (most-recent text/user pairs)
  const recent = [];
  for (let i = history.length - 1; i >= 0 && recent.length < 6; i--) {
    const t = history[i];
    if (t.role === "user" && t.text)        recent.unshift({ role: "user", text: String(t.text).slice(0, 280) });
    else if (t.role === "assistant" && t.html) {
      // strip html for context
      const tmp = document.createElement("div"); tmp.innerHTML = t.html;
      const text = (tmp.textContent || "").trim().slice(0, 280);
      if (text) recent.unshift({ role: "assistant", text });
    }
  }
  const trimmed = recent.slice(-3);
  const cacheKey = String(hashQuery(`${name}|${mode}|${JSON.stringify(trimmed)}|${q}`));

  // 1. Client cache (skipped on regenerate). Cached replies get the same
  // miniMarkdown pass as fresh ones so autolinks / bold / shortcodes stay
  // consistent between first ask and repeat ask.
  if (!opts.regenerate) {
    const cached = friendCacheGet(cacheKey);
    if (cached) {
      const sb = streamingBubbleContent();
      sb.appendText(cached);
      sb.finalize();
      try { sb.node.querySelector(".ac-stream-text").innerHTML = miniMarkdown(cached); } catch {}
      const bubble = replaceAssistantBubble(typingBubble, sb.node);
      renderFollowups(bubble, "llm");
      pushHistory({ role: "assistant", html: bubble?.outerHTML || "" });
      return;
    }
  }

  // 2. Network. Cancel any in-flight reply when a new one starts.
  if (window.__acInflightCtrl) { try { window.__acInflightCtrl.abort(); } catch {} }
  const ctrl = new AbortController();
  window.__acInflightCtrl = ctrl;
  // After 4s with no first chunk, append a "still thinking…" hint as a sibling
  // so the typing-dot animation keeps playing instead of being overwritten.
  const slowHintTimer = setTimeout(() => {
    if (typingBubble && !typingBubble.dataset.gotChunk) {
      const dots = typingBubble.querySelector(".ac-typing");
      if (dots && dots.parentNode && !dots.parentNode.querySelector(".ac-slow-hint")) {
        const hint = document.createElement("span");
        hint.className = "ac-slow-hint";
        hint.textContent = " still thinking…";
        dots.parentNode.appendChild(hint);
      }
    }
  }, 4000);
  let resp;
  try {
    resp = await fetch("/api/ask" + (opts.regenerate ? "?nocache=1" : ""), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-device-id": getDeviceId() },
      // R8.1 B2: send the user's profile (program/branch/sem/hostel/topic) so
      // the worker can inject a one-liner into Tier-M/L systemText for
      // personalized curriculum/advisory replies. Null if not set.
      body: JSON.stringify({ q: raw, history: trimmed, name, mode, profile: getProfile() }),
      signal: ctrl.signal
    });
  } catch {
    clearTimeout(slowHintTimer);
    const node = apologyBubble("upstream", raw);
    const bubble = replaceAssistantBubble(typingBubble, node);
    pushHistory({ role: "assistant", html: bubble?.outerHTML || "" });
    return;
  }

  if (!resp.ok || !resp.body) {
    clearTimeout(slowHintTimer);
    let code = "upstream";
    try { code = (await resp.json())?.code || code; } catch {}
    const node = apologyBubble(code, raw);
    const bubble = replaceAssistantBubble(typingBubble, node);
    pushHistory({ role: "assistant", html: bubble?.outerHTML || "" });
    return;
  }

  // R8.1 D1: capture provenance source from response header before streaming.
  // The worker sets X-Reply-Source to one of: llm-s/m/l, cache-s/m/l, smalltalk,
  // identity, crisis, refusal, constant. The badge is attached after the bubble
  // exists (which happens on first chunk arrival inside consumeAskSse).
  const replySource = resp.headers.get("X-Reply-Source") || "llm-s";

  // 3. Stream SSE → grow the streaming bubble in place
  const sb = streamingBubbleContent();
  let bubble = null;

  const { accumulated, errored } = await consumeAskSse(resp.body, (chunk) => {
    if (typingBubble) typingBubble.dataset.gotChunk = "1";
    if (!bubble) {
      bubble = replaceAssistantBubble(typingBubble, sb.node);
      // Attach the provenance badge as soon as the bubble exists.
      attachProvenanceBadge(bubble, replySource);
    }
    sb.appendText(chunk);
    scrollChatBottom();
  });
  clearTimeout(slowHintTimer);
  if (window.__acInflightCtrl === ctrl) window.__acInflightCtrl = null;

  if (errored === "aborted") {
    // Silently drop — user already moved on by sending a new message.
    typingBubble?.remove?.();
    return;
  }

  if (errored) {
    const node = apologyBubble(errored, raw);
    if (bubble) {
      // Replace the in-flight streaming bubble with the apology
      const replacement = makeAssistantBubble(node);
      chatStream.replaceChild(replacement, bubble);
      bubble = replacement;
    } else {
      bubble = replaceAssistantBubble(typingBubble, node);
    }
    pushHistory({ role: "assistant", html: bubble?.outerHTML || "" });
    return;
  }

  if (!bubble || !accumulated) {
    const node = apologyBubble("upstream", raw);
    const replacement = replaceAssistantBubble(typingBubble, node);
    pushHistory({ role: "assistant", html: replacement?.outerHTML || "" });
    return;
  }

  sb.finalize();
  // Enforce persona rules on the client too, then cache the cleaned version.
  const cleaned = tidyReply(accumulated);
  if (cleaned.length > 20) friendCacheSet(cacheKey, cleaned);
  try {
    const tx = bubble?.querySelector(".ac-stream-text");
    if (tx) tx.innerHTML = miniMarkdown(cleaned);
  } catch {}
  // R8.1 A2: attach speaker button for read-aloud now that final text is set.
  attachVoiceButton(bubble, () => cleaned);
  // R8.1 C3: context-aware followup chips derived from last query + reply.
  renderFollowups(bubble, "llm", null, { lastQuery: raw, lastReply: cleaned });
  pushHistory({ role: "assistant", html: bubble?.outerHTML || "" });
  bumpAskNudge();
}

// Compact-card LLM fallback (homepage version). Streams a single short reply
// into the `answer` element with the same context (last-3-turn history) and
// follow-up affordances as the full-page mode.
async function inlineLlmFallback(raw) {
  if (!answer) return;
  const q = normalize(raw);
  const mode = getMode();
  const name = getName();
  // Build last 3 turns from history (same logic as friendFallback)
  const recent = [];
  for (let i = history.length - 1; i >= 0 && recent.length < 6; i--) {
    const t = history[i];
    if (t.role === "user" && t.text)        recent.unshift({ role: "user", text: String(t.text).slice(0, 280) });
    else if (t.role === "assistant" && t.html) {
      const tmp = document.createElement("div"); tmp.innerHTML = t.html;
      const text = (tmp.textContent || "").trim().slice(0, 280);
      if (text) recent.unshift({ role: "assistant", text });
    }
  }
  const trimmed = recent.slice(-3);
  const cacheKey = String(hashQuery(`inline|${name}|${mode}|${JSON.stringify(trimmed)}|${q}`));

  // Build the answer surface: an "ac-result" card with a stream-text inside.
  const card = el("div", "ac-result");
  const head = el("div", "ac-result-intro", "");
  const sb = streamingBubbleContent();
  card.appendChild(head);
  card.appendChild(sb.node);
  const dym = renderDidYouMean(raw); // for fallback chips if anything fails

  // Show typing placeholder
  head.textContent = "typing…";
  answer.replaceChildren(card);

  // Client cache — apply miniMarkdown so cached replies look identical to fresh.
  const cached = friendCacheGet(cacheKey);
  if (cached) {
    head.textContent = "";
    sb.appendText(cached);
    sb.finalize();
    try { sb.node.querySelector(".ac-stream-text").innerHTML = miniMarkdown(cached); } catch {}
    try { renderFollowups(card, "llm"); } catch {}
    return;
  }

  // Abort any in-flight inline call when a new one starts, and disable the
  // input so the user can't race two streams into the same DOM.
  if (window.__acInlineCtrl) { try { window.__acInlineCtrl.abort(); } catch {} }
  const ctrl = new AbortController();
  window.__acInlineCtrl = ctrl;
  if (input) input.disabled = true;

  let resp;
  try {
    resp = await fetch("/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-device-id": getDeviceId() },
      // R8.1 B2: send profile from localStorage for personalized replies.
      body: JSON.stringify({ q: raw, history: trimmed, name, mode, profile: getProfile() }),
      signal: ctrl.signal
    });
  } catch {
    if (input) input.disabled = false;
    if (window.__acInlineCtrl === ctrl) window.__acInlineCtrl = null;
    answer.replaceChildren(dym);
    return;
  }
  if (!resp.ok || !resp.body) {
    if (input) input.disabled = false;
    if (window.__acInlineCtrl === ctrl) window.__acInlineCtrl = null;
    answer.replaceChildren(dym);
    return;
  }
  head.textContent = "";

  const { accumulated, errored } = await consumeAskSse(resp.body, (chunk) => {
    sb.appendText(chunk);
  });

  if (input) input.disabled = false;
  if (window.__acInlineCtrl === ctrl) window.__acInlineCtrl = null;

  if (errored === "aborted") return; // newer call took over

  if (errored || !accumulated) {
    answer.replaceChildren(dym);
    return;
  }
  sb.finalize();
  const cleaned = tidyReply(accumulated);
  if (cleaned.length > 20) friendCacheSet(cacheKey, cleaned);
  try { sb.node.querySelector(".ac-stream-text").innerHTML = miniMarkdown(cleaned); } catch {}
  // R8.1 D1 (inline variant): provenance pill on the inline card too.
  try {
    const replySource = resp.headers.get("X-Reply-Source") || "llm-s";
    const meta = PROVENANCE_BADGES[replySource] || PROVENANCE_BADGES[replySource.replace(/-.*/, "")] || { label: "💬 reply", desc: replySource };
    if (head) {
      const pill = el("button", "ac-prov-pill");
      pill.type = "button";
      pill.textContent = meta.label;
      pill.title = meta.desc;
      head.appendChild(pill);
    }
  } catch {}
  try { renderFollowups(card, "llm", null, { lastQuery: raw, lastReply: cleaned }); } catch {}
  bumpAskNudge();
}

async function ask(raw, opts = {}) {
  const q = normalize(raw);

  if (!q) {
    // R8.1.x: if the user typed/dictated SOMETHING but normalize() emptied it
    // (e.g. unsupported script after the Unicode-fix, pure-emoji, all punctuation),
    // show a visible toast instead of silently bailing — otherwise Send appears
    // broken when really the input just wasn't interpretable.
    if (raw && String(raw).trim().length > 0 && typeof micToast === "function") {
      micToast("couldn't read that — try typing it in English/Hinglish?", 2600);
    }
    if (FULL_PAGE && !chatStream.children.length) {
      // First load on full page — render the hero (categorised chips, no bubble).
      chatStream.appendChild(makeHero());
    } else if (!FULL_PAGE) {
      renderEmptyInline();
    }
    return;
  }

  // Phase Q5 — record the coarse topic bucket for future soft re-greet.
  // Bucket-only, no raw text. Cleared via Reset Memory in settings.
  rememberTopic(q);

  // Once the user actually asks something, the hero gives way to bubbles.
  if (FULL_PAGE) {
    const hero = chatStream.querySelector(".ac-hero");
    if (hero) hero.remove();
  }

  // Easter eggs (snow, rain, birthday, exodia, etc.)
  checkEasterEgg(raw);

  // Mascot wink + haptic on send
  winkMascot();
  if ("vibrate" in navigator) try { navigator.vibrate(8); } catch {}

  const intents = detectIntents(q);

  let typingBubble = null;
  if (FULL_PAGE) {
    appendUserBubble(raw);
    pushHistory({ role: "user", text: raw });
    typingBubble = appendTypingBubble();
    // Realistic typing rhythm: hold dots for a tiny believable beat
    const delay = Math.min(900, 200 + (raw?.length || 0) * 18);
    await new Promise(r => setTimeout(r, delay));
  }

  if (!intents.length) {
    if (FULL_PAGE) {
      await friendFallback(raw, typingBubble, opts);
    } else {
      await inlineLlmFallback(raw);
    }
    return;
  }

  const results = (await Promise.all(intents.map(intent => resultForIntent(intent, q)))).filter(Boolean);

  if (!results.length) {
    if (FULL_PAGE) {
      await friendFallback(raw, typingBubble, opts);
    } else {
      await inlineLlmFallback(raw);
    }
    return;
  }

  if (FULL_PAGE) {
    const content = buildAssistantContent(results);
    const bubble = replaceAssistantBubble(typingBubble, content);
    // R8.1 D1 (card path): provenance pill labelling this as a static card
    // sourced from the app's own data rather than the LLM.
    attachProvenanceBadge(bubble, "card");
    // R8.1 C3: card replies also get context-aware followups.
    renderFollowups(bubble, "intent", intents[0], { lastQuery: raw, lastReply: bubble?.textContent || "" });
    pushHistory({ role: "assistant", html: bubble?.outerHTML || "" });
  } else {
    renderInline(results, q);
  }
}

// ---------- Bootstrap ----------

function restoreHistory() {
  if (!FULL_PAGE || !chatStream) return;
  chatStream.replaceChildren();
  history.forEach(turn => {
    if (turn.role === "user") {
      chatStream.appendChild(makeUserBubble(turn.text || ""));
    } else if (turn.role === "assistant" && turn.html) {
      // Re-hydrate from stored markup. Interactive listeners (copy / ask)
      // can't be restored, but tel:/mailto: links and external Maps links
      // remain fully functional.
      const wrap = makeAssistantBubble(document.createElement("div"));
      const body = wrap.querySelector(".ac-bubble-body");
      body.innerHTML = turn.html;
      // Stored html may include the outer bubble shell — strip to inner content.
      const innerBubble = body.firstElementChild;
      if (innerBubble && innerBubble.classList?.contains("ac-bubble")) {
        const innerBody = innerBubble.querySelector(".ac-bubble-body");
        if (innerBody) body.replaceChildren(...innerBody.childNodes);
      }
      chatStream.appendChild(wrap);
    }
  });
  scrollChatBottom();
}

function bindNewChat() {
  if (!newChatBtn) return;
  newChatBtn.addEventListener("click", () => {
    history = [];
    saveHistory(history);
    if (chatStream) chatStream.replaceChildren();
    ask("");
    input?.focus();
  });
}

if (root && form && input) {
  // Bind hero-chip click → ask() now that ask is defined.
  askFn = ask;

  form.addEventListener("submit", e => {
    e.preventDefault();
    const value = input.value;
    ask(value);
    // Usage analytics (debounced inside trackFeatureOpen); dynamic import keeps
    // firebase off the Ask Campus critical path until an actual query is sent.
    import("./firebase-config.js").then(m => m.trackFeatureOpen && m.trackFeatureOpen("askCampus")).catch(() => {});
    if (FULL_PAGE) input.value = "";
  });

  chips?.addEventListener("click", e => {
    const chip = e.target.closest("[data-ask]");
    if (!chip || !chips.contains(chip)) return;
    input.value = String(chip.dataset.ask || "").slice(0, 80);
    ask(input.value);
    if (FULL_PAGE) input.value = "";
  });

  if (FULL_PAGE) {
    bindNewChat();
    setupAmbient();
    setupTicker();
    bindBubbleActions();
    fetchPresence();
    const presenceTimer = setInterval(() => {
      if (!document.hidden) fetchPresence();
    }, 60000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) fetchPresence();
    });
    // safety: clear interval on unload (Cloudflare/PWA edge case)
    window.addEventListener("pagehide", () => clearInterval(presenceTimer));

    // Pin button → panel
    const pinBtn = document.getElementById("askCampusPinBtn");
    const pinPanel = document.getElementById("askCampusPinPanel");
    pinBtn?.addEventListener("click", () => {
      renderPinPanel();
      pinPanel?.classList.toggle("is-on");
    });
    pinPanel?.addEventListener("click", e => {
      if (e.target === pinPanel) pinPanel.classList.remove("is-on");
    });

    // Settings button
    const setBtn = document.getElementById("askCampusSettingsBtn");
    setBtn?.addEventListener("click", () => {
      if (document.getElementById("ac-settings-pop")) closeSettings();
      else openSettings(setBtn);
    });

    // Jump-to-latest pill + scroll lock
    const jump = document.getElementById("askCampusJump");
    jump?.addEventListener("click", () => {
      scrollLocked = false;
      hideJumpPill();
      scrollChatBottom(true);
    });
    scrollerEl()?.addEventListener("scroll", () => {
      const near = isNearBottom();
      scrollLocked = !near;
      if (near) hideJumpPill();
    }, { passive: true });

    // R8.1 features wiring — all four blocks attach to existing controls.
    setupVoiceInput();           // A1: mic button
    setupProfileWizard();        // B1: first-visit / settings-triggered wizard
    setupThreadDrawer();         // B3: named conversation threads
    maybeRenderDailyBrief();     // C2: first-open-of-day brief

    if (history.length) {
      restoreHistory();
    } else {
      ask("");
    }
  } else {
    ask("");
  }
}

// =====================================================================
// R8.1 Feature implementations — wired by the boot block above.
// =====================================================================

// --- A1: voice input via Web Speech API ---
// Visible-error variant: shows a toast when permission is denied, the API
// isn't supported, or the constructor throws. Silent failure was the
// original bug — user clicked, nothing happened, no idea why.
function micToast(msg, ms = 2400) {
  const existing = document.querySelector(".ac-mic-toast");
  if (existing) existing.remove();
  const t = el("div", "ac-mic-toast");
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}
function setupVoiceInput() {
  const mic = document.getElementById("askCampusMic");
  if (!mic) { console.warn("[ac:mic] button #askCampusMic not in DOM"); return; }
  // Always show the button. If unsupported, clicking shows a toast explaining why.
  mic.hidden = false;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    mic.addEventListener("click", () => {
      micToast("voice input not supported on this browser — try Chrome/Edge/Safari");
    });
    console.info("[ac:mic] Web Speech API not available — fallback click shows toast");
    return;
  }
  // Some browsers require a secure context (https). Page is on https in prod;
  // detect for the rare local-http case.
  if (typeof window !== "undefined" && window.isSecureContext === false) {
    mic.addEventListener("click", () => {
      micToast("voice input needs https — open the site via https://");
    });
    return;
  }
  let rec = null;
  let listening = false;
  const stop = () => {
    try { rec?.stop?.(); } catch {}
    try { rec?.abort?.(); } catch {}
    listening = false;
    mic.classList.remove("is-listening");
  };
  mic.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (listening) { stop(); return; }
    try {
      rec = new SR();
      rec.lang = "hi-IN";
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.continuous = false;
    } catch (err) {
      console.warn("[ac:mic] constructor threw", err);
      micToast("couldn't start voice — " + (err?.message || "unknown error"));
      return;
    }
    let lastFinal = "";
    rec.onstart = () => {
      console.log("[ac:mic] listening…");
    };
    rec.onresult = (ev) => {
      let text = "";
      for (let i = 0; i < ev.results.length; i++) text += ev.results[i][0].transcript;
      if (input) {
        input.value = text.slice(0, 160);
        // Dispatch input event so any listeners (form validation, button-enable
        // checks, etc.) see the programmatic value change.
        try { input.dispatchEvent(new Event("input", { bubbles: true })); } catch {}
      }
      if (ev.results[ev.results.length - 1].isFinal) lastFinal = text;
    };
    rec.onerror = (ev) => {
      // Map common error codes to plain-English toasts so user knows what failed.
      const err = ev?.error || "error";
      const msg =
        err === "not-allowed"     ? "mic permission denied — allow it in browser settings to use voice" :
        err === "service-not-allowed" ? "voice service blocked by browser" :
        err === "no-speech"       ? "didn't catch that — try again" :
        err === "audio-capture"   ? "no microphone found" :
        err === "network"         ? "network error during voice — try again" :
        err === "aborted"         ? "" :
        "voice error: " + err;
      if (msg) micToast(msg);
      console.warn("[ac:mic] error:", err);
      stop();
    };
    rec.onend = () => {
      listening = false; mic.classList.remove("is-listening");
      // No auto-submit — fill the input and let the user review/edit/send manually.
      // Also: NO input.focus() on mobile — that triggers the virtual keyboard,
      // which can intercept the next tap on the Send button. User can tap into
      // the input themselves if they want to edit before sending.
    };
    listening = true;
    mic.classList.add("is-listening");
    try {
      rec.start();
    } catch (err) {
      console.warn("[ac:mic] start threw", err);
      // Common case: previous instance still running. Stop everything and toast.
      micToast("voice busy — wait a sec and tap again");
      stop();
    }
  });
}

// --- B1: profile wizard ---
function openProfileWizard(opts = {}) {
  const existing = document.getElementById("ac-profile-wizard");
  if (existing) existing.remove();
  const cur = getProfile() || {};
  const overlay = el("div", "ac-modal-overlay");
  overlay.id = "ac-profile-wizard";
  overlay.addEventListener("click", e => { if (e.target === overlay) overlay.remove(); });
  const box = el("div", "ac-modal-box");
  box.innerHTML = `
    <h3 class="ac-modal-title">Make me actually useful — tell me a bit about you</h3>
    <p class="ac-modal-sub">All saved on your device only. Skip if you want.</p>
    <label class="ac-field"><span>Program</span>
      <select id="pw-program">
        <option value="">— pick —</option>
        <option value="BTech">BTech</option>
        <option value="BTech Honors">BTech Honors</option>
        <option value="BTech-MTech Dual">BTech-MTech Dual</option>
        <option value="BS">BS</option>
        <option value="MTech">MTech</option>
        <option value="MTech-R">MTech-R</option>
        <option value="MSc">MSc</option>
        <option value="MA">MA</option>
        <option value="MBA">MBA</option>
        <option value="I-PhD">I-PhD</option>
        <option value="PhD">PhD</option>
      </select>
    </label>
    <label class="ac-field"><span>Branch / specialization</span>
      <input id="pw-branch" type="text" maxlength="60" placeholder="e.g. CSE, EE, VLSI, Chemistry, Dev Studies">
    </label>
    <label class="ac-field"><span>Semester / year</span>
      <input id="pw-sem" type="text" maxlength="60" placeholder="e.g. 3rd sem, 2nd year, final year">
    </label>
    <label class="ac-field"><span>Hostel</span>
      <select id="pw-hostel">
        <option value="">— pick —</option>
        <option>Mani Mahesh</option>
        <option>Nako</option>
        <option>Parashar</option>
        <option>Chandertaal</option>
        <option>Renuka</option>
        <option>Dashir</option>
        <option>Suvalsar</option>
        <option>Surajtal</option>
        <option>Vyas Kund</option>
        <option>Gauri Kund</option>
        <option>Day scholar / Off campus</option>
      </select>
    </label>
    <label class="ac-field"><span>Interest / research topic <em>(optional)</em></span>
      <input id="pw-topic" type="text" maxlength="60" placeholder="e.g. NLP, VLSI low-power, structural engg, music therapy">
    </label>
    <div class="ac-modal-actions">
      <button type="button" class="ac-btn-secondary" id="pw-skip">Skip for now</button>
      <button type="button" class="ac-btn-primary" id="pw-save">Save profile</button>
    </div>
  `;
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  // Pre-fill if editing
  const $ = (id) => document.getElementById(id);
  if (cur.program) $("pw-program").value = cur.program;
  if (cur.branch)  $("pw-branch").value  = cur.branch;
  if (cur.sem)     $("pw-sem").value     = cur.sem;
  if (cur.hostel)  $("pw-hostel").value  = cur.hostel;
  if (cur.topic)   $("pw-topic").value   = cur.topic;
  $("pw-skip").addEventListener("click", () => { overlay.remove(); if (opts.onDone) opts.onDone(false); });
  $("pw-save").addEventListener("click", () => {
    setProfile({
      program: $("pw-program").value,
      branch:  $("pw-branch").value,
      sem:     $("pw-sem").value,
      hostel:  $("pw-hostel").value,
      topic:   $("pw-topic").value
    });
    overlay.remove();
    if (opts.onDone) opts.onDone(true);
  });
}
function setupProfileWizard() {
  // First-visit open: no profile saved AND no explicit skip flag.
  try {
    const p = getProfile();
    const seen = localStorage.getItem("ac:profile:asked");
    if (!p && !seen && FULL_PAGE) {
      // Delay a beat so the welcome animation isn't disrupted.
      setTimeout(() => {
        openProfileWizard({ onDone: () => {
          try { localStorage.setItem("ac:profile:asked", "1"); } catch {}
        }});
      }, 1200);
    }
  } catch {}
  // Settings button → extend to also offer "Edit profile" entry.
  // (Settings popover is managed elsewhere; we expose a global handle the
  //  settings code can call when the menu is opened.)
  window.__acOpenProfileWizard = openProfileWizard;
}

// --- B3: named conversation threads ---
const THREAD_PREFIX = "ac:thread:";
const THREAD_INDEX = "ac:threads:index";
function listThreads() {
  try {
    const raw = localStorage.getItem(THREAD_INDEX);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}
function saveThreadIndex(idx) {
  try { localStorage.setItem(THREAD_INDEX, JSON.stringify(idx.slice(0, 30))); } catch {}
}
function saveCurrentThread(name) {
  const trimmedName = String(name || "").trim().slice(0, 60);
  if (!trimmedName) return;
  try {
    const idx = listThreads().filter(t => t.name !== trimmedName);
    const entry = { name: trimmedName, ts: Date.now(), last: history.slice(-1)[0]?.text?.slice(0, 80) || "(empty)" };
    idx.unshift(entry);
    saveThreadIndex(idx);
    localStorage.setItem(THREAD_PREFIX + trimmedName, JSON.stringify(history));
  } catch {}
}
function loadThread(name) {
  try {
    const raw = localStorage.getItem(THREAD_PREFIX + name);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return false;
    history = parsed;
    saveHistory(history);
    if (chatStream) chatStream.replaceChildren();
    restoreHistory();
    return true;
  } catch { return false; }
}
function deleteThread(name) {
  try {
    localStorage.removeItem(THREAD_PREFIX + name);
    saveThreadIndex(listThreads().filter(t => t.name !== name));
  } catch {}
}
function openThreadDrawer() {
  const existing = document.getElementById("ac-thread-drawer");
  if (existing) { existing.remove(); return; }
  const drawer = el("aside", "ac-thread-drawer");
  drawer.id = "ac-thread-drawer";
  const threads = listThreads();
  drawer.innerHTML = `
    <header class="ac-thread-drawer-head">
      <h3>Saved threads</h3>
      <button type="button" class="ac-thread-close" aria-label="Close">×</button>
    </header>
    <div class="ac-thread-savebar">
      <input id="ac-thread-name" type="text" maxlength="60" placeholder="Save current chat as…" class="ac-input">
      <button type="button" class="ac-btn-primary" id="ac-thread-save">Save</button>
    </div>
    <ul class="ac-thread-list" id="ac-thread-list">
      ${threads.length === 0
        ? `<li class="ac-thread-empty">No saved threads yet. Have a chat, then come back here to save it.</li>`
        : threads.map(t => `
            <li class="ac-thread-item" data-name="${escapeAttr(t.name)}">
              <button type="button" class="ac-thread-open">
                <strong>${escapeHtml(t.name)}</strong>
                <span class="ac-thread-last">${escapeHtml(t.last || "")}</span>
                <span class="ac-thread-ts">${new Date(t.ts).toLocaleDateString()}</span>
              </button>
              <button type="button" class="ac-thread-del" aria-label="Delete">×</button>
            </li>`).join("")}
    </ul>
  `;
  document.body.appendChild(drawer);
  drawer.querySelector(".ac-thread-close").addEventListener("click", () => drawer.remove());
  drawer.querySelector("#ac-thread-save").addEventListener("click", () => {
    const name = drawer.querySelector("#ac-thread-name").value;
    if (!name.trim()) return;
    saveCurrentThread(name);
    drawer.remove();
    openThreadDrawer();
  });
  drawer.querySelectorAll(".ac-thread-item").forEach(item => {
    const name = item.dataset.name;
    item.querySelector(".ac-thread-open").addEventListener("click", () => {
      if (loadThread(name)) drawer.remove();
    });
    item.querySelector(".ac-thread-del").addEventListener("click", (e) => {
      e.stopPropagation();
      if (confirm(`Delete thread "${name}"?`)) { deleteThread(name); drawer.remove(); openThreadDrawer(); }
    });
  });
}
function setupThreadDrawer() {
  // Expose globally so settings/menu code can trigger.
  window.__acOpenThreadDrawer = openThreadDrawer;
}
function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
function escapeAttr(s) { return escapeHtml(s); }

// --- C2: daily kickoff brief ---
async function maybeRenderDailyBrief() {
  if (!chatStream) return;
  const today = localDateKey();
  let lastOpen = "";
  try { lastOpen = localStorage.getItem("ac:lastOpenDay") || ""; } catch {}
  if (lastOpen === today) return; // already shown today
  try {
    const resp = await fetch("/api/ask/daily-brief", { headers: { "x-device-id": getDeviceId() } });
    if (!resp.ok) return;
    const data = await resp.json();
    if (!data || !data.ok) return;
    const brief = el("div", "ac-daily-brief");
    const items = [];
    if (data.dayVibe)   items.push({ icon: "📅", text: data.dayVibe });
    if (data.weather)   items.push({ icon: "🌤", text: data.weather });
    if (data.mess)      items.push({ icon: "🍛", text: data.mess });
    if (data.events)    items.push({ icon: "✨", text: `Events around now: ${data.events}` });
    if (data.bus)       items.push({ icon: "🚌", text: data.bus });
    if (data.birthdays) items.push({ icon: "🎂", text: data.birthdays });
    if (!items.length) return;
    brief.innerHTML = `
      <div class="ac-daily-brief-head">
        <strong>your day</strong>
        <button type="button" class="ac-daily-brief-close" aria-label="Dismiss">×</button>
      </div>
      <ul class="ac-daily-brief-list">
        ${items.map(i => `<li><span class="ac-db-icon">${i.icon}</span><span>${escapeHtml(i.text)}</span></li>`).join("")}
      </ul>
    `;
    chatStream.insertBefore(brief, chatStream.firstChild);
    brief.querySelector(".ac-daily-brief-close").addEventListener("click", () => brief.remove());
    try { localStorage.setItem("ac:lastOpenDay", today); } catch {}
  } catch {}
}
