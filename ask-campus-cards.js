/**
 * ask-campus-cards.js — interactive card renderers for Ask Campus.
 * Pure DOM, no framework. Sanitizes phone/email/maps inputs.
 */

import { formatDirectoryEmails, formatDirectoryPhones } from "./directory-data.js";

const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

// IIT Mandi institute landline. 6-digit numbers in the directory are internal
// extensions (e.g. "267010"); the dialer needs the full +91 1905 prefix.
const IIT_MANDI_STD = "1905";
const COUNTRY_CODE = "91";

// Approximate centre of IIT Mandi North Campus (Kamand) — used as a fallback
// when we don't have a specific building coord. Drops the Google Maps pin
// inside campus instead of guessing at a random "IIT Mandi <office>" search.
const CAMPUS_CENTER = { lat: 31.7754, lng: 76.9863 };

// Known building / facility coordinates inside IIT Mandi. Add more here as
// they're verified — keys are matched case-insensitively against the office
// string (substring match).
const BUILDING_COORDS = {
  "a1":              { lat: 31.7774, lng: 76.9863, label: "A1 Academic Block" },
  "a2":              { lat: 31.7770, lng: 76.9866, label: "A2 Academic Block" },
  "a3":              { lat: 31.7768, lng: 76.9869, label: "A3 Academic Block" },
  "a4":              { lat: 31.7765, lng: 76.9872, label: "A4 Academic Block" },
  "a5":              { lat: 31.7762, lng: 76.9874, label: "A5 Academic Block" },
  "library":         { lat: 31.7773, lng: 76.9858, label: "Central Library" },
  "auditorium":      { lat: 31.7715, lng: 76.9925, label: "Auditorium, South Campus" },
  "health":          { lat: 31.7770, lng: 76.9850, label: "Health Centre" },
  "medical":         { lat: 31.7770, lng: 76.9850, label: "Health Centre" },
  "sports":          { lat: 31.7740, lng: 76.9890, label: "Sports Complex" },
  "south campus":    { lat: 31.7715, lng: 76.9920, label: "South Campus" },
  "north campus":    { lat: 31.7770, lng: 76.9865, label: "North Campus" },
  "kamand":          { lat: CAMPUS_CENTER.lat, lng: CAMPUS_CENTER.lng, label: "IIT Mandi Kamand" },
  "transit":         { lat: 31.7077, lng: 76.9314, label: "IIT Mandi Mandi Transit Campus" }
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = String(text);
  return node;
}

function dialValue(phone) {
  const raw = String(phone || "").trim();
  if (!raw) return "";
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return "";
  // Already an international number — keep its +.
  if (raw.startsWith("+")) return "+" + digits;
  // 6-digit institute extension → prepend +91 1905.
  if (digits.length === 6) return `+${COUNTRY_CODE}${IIT_MANDI_STD}${digits}`;
  // 10-digit Indian mobile → prepend +91.
  if (digits.length === 10) return `+${COUNTRY_CODE}${digits}`;
  // Numbers already starting with 0 (STD format like 01905-267010) →
  // drop the leading 0 and prepend +91.
  if (digits.length === 11 && digits.startsWith("0")) return `+${COUNTRY_CODE}${digits.slice(1)}`;
  // 12-digit starting with 91 → just add +.
  if (digits.length === 12 && digits.startsWith(COUNTRY_CODE)) return `+${digits}`;
  // Anything else: return the digits as-is (let the dialer try).
  return digits;
}

function mailValue(email) {
  const v = String(email || "").trim();
  return EMAIL_RE.test(v) ? v : "";
}

function findBuildingCoords(office) {
  const lower = office.toLowerCase();
  // Longest matching key wins — so "south campus" beats "campus".
  let best = null;
  for (const key of Object.keys(BUILDING_COORDS)) {
    if (lower.includes(key) && (!best || key.length > best.length)) best = key;
  }
  return best ? BUILDING_COORDS[best] : null;
}

function mapsUrl(office) {
  const v = String(office || "").trim();
  if (!v) return "";
  const hit = findBuildingCoords(v);
  if (hit) {
    // Pin drops on the exact coords with the building label as the search term —
    // Google Maps shows both the pin and the office string for context.
    const label = `${hit.label} — ${v}`;
    return `https://www.google.com/maps/search/?api=1&query=${hit.lat},${hit.lng}(${encodeURIComponent(label)})`;
  }
  // Unknown building → still drop the pin on campus, but use the office text as
  // the search label so the user sees what they tapped for.
  const label = `IIT Mandi — ${v}`;
  return `https://www.google.com/maps/search/?api=1&query=${CAMPUS_CENTER.lat},${CAMPUS_CENTER.lng}(${encodeURIComponent(label)})`;
}

function initials(name) {
  const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// ---------- Toast ----------

let toastNode = null;
let toastTimer = null;
export function showToast(message) {
  if (!toastNode) {
    toastNode = el("div", "ac-toast");
    document.body.appendChild(toastNode);
  }
  toastNode.textContent = String(message || "");
  toastNode.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastNode.classList.remove("show"), 1600);
}

// ---------- SVG icon set (no emoji — per design spec) ----------

export const SVG = {
  back:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18 9 12l6-6"/></svg>',
  plus:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>',
  more:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>',
  send:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  bus:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="13" rx="2"/><path d="M4 11h16M7 17v2M17 17v2"/><circle cx="8" cy="14" r=".6" fill="currentColor"/><circle cx="16" cy="14" r=".6" fill="currentColor"/></svg>',
  food:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11h16a8 8 0 0 1-8 8 8 8 0 0 1-8-8z"/><path d="M7 7c0-1 1-2 2-2M12 7c0-1 1-2 2-2"/></svg>',
  book:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 1-2-2z"/><path d="M9 7h7M9 11h5"/></svg>',
  people:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="9" r="3.2"/><path d="M3 20c0-3 3-5 6-5s6 2 6 5M16 4a3 3 0 1 1 0 6M17 20c0-2-1-3.5-2.5-4.3"/></svg>',
  cal:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>',
  home:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12 12 4l8 8M6 10v10h12V10"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/></svg>',
  shield:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/></svg>',
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z"/></svg>',
  mail:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  map:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-7 7-12a7 7 0 1 0-14 0c0 5 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>',
  lock:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 1 1 8 0v4"/></svg>',
  copy:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>'
};

function svgSpan(svgString) {
  const span = document.createElement("span");
  span.setAttribute("aria-hidden", "true");
  span.style.display = "inline-flex";
  span.innerHTML = svgString;
  return span;
}

// ---------- Action chip (now uses inline SVG, .ac-action variants) ----------

export function actionChip({ svg = "", label, href, onClick, kind = "", external = false } = {}) {
  const tag = href ? "a" : "button";
  const chip = document.createElement(tag);
  chip.className = `ac-action${kind ? " ac-action--" + kind : ""}`;
  if (tag === "button") chip.type = "button";
  if (href) {
    chip.href = href;
    if (external) {
      chip.target = "_blank";
      chip.rel = "noopener noreferrer";
    }
  }
  if (svg) chip.appendChild(svgSpan(svg));
  chip.appendChild(el("span", null, label));
  if (onClick) chip.addEventListener("click", onClick);
  return chip;
}

function copyChip(value, what = "value") {
  return actionChip({
    svg: SVG.copy,
    label: "Copy",
    kind: "copy",
    onClick: async () => {
      try {
        await navigator.clipboard.writeText(value);
        showToast(`${what} copied`);
      } catch {
        showToast("Copy blocked. long press to copy");
      }
    }
  });
}

// ---------- Card head helper (icon + eyebrow + optional right meta) ----------

function cardHead(svg, eyebrow, rightMeta) {
  const head = el("div", "ac-card-head");
  const left = el("div", "ac-card-head-left");
  const iconWrap = el("span", "ac-card-icon");
  iconWrap.appendChild(svgSpan(svg));
  left.append(iconWrap, el("span", "ac-card-eyebrow", eyebrow));
  head.appendChild(left);
  if (rightMeta) {
    const right = el("span", "ac-card-eyebrow");
    right.style.color = "var(--ac-text3)";
    right.textContent = rightMeta;
    head.appendChild(right);
  }
  return head;
}

// ---------- Person card ----------

export function personCard(entry) {
  const card = el("div", "ac-card");
  card.appendChild(cardHead(SVG.people, entry?.role || "Directory match", entry?.section || ""));

  const person = el("div", "ac-person");
  person.appendChild(el("div", "ac-person-avatar", initials(entry?.name)));

  const main = el("div", "ac-person-main");
  main.appendChild(el("div", "ac-person-name", entry?.name || "Unnamed"));
  const sub = [entry?.role, entry?.section, entry?.office].filter(Boolean).join(" · ");
  if (sub) main.appendChild(el("div", "ac-person-role", sub));

  const actions = el("div", "ac-person-actions");

  const phones = formatDirectoryPhones(entry) || [];
  if (phones.length) {
    const dial = dialValue(phones[0]);
    if (dial) actions.appendChild(actionChip({ svg: SVG.phone, label: "Call", kind: "call", href: `tel:${dial}` }));
    actions.appendChild(copyChip(phones[0], "Phone"));
  }
  const emails = formatDirectoryEmails(entry) || [];
  if (emails.length) {
    const mail = mailValue(emails[0]);
    if (mail) actions.appendChild(actionChip({ svg: SVG.mail, label: "Mail", kind: "mail", href: `mailto:${mail}` }));
    actions.appendChild(copyChip(emails[0], "Email"));
  }
  if (entry?.office) {
    const url = mapsUrl(entry.office);
    if (url) actions.appendChild(actionChip({ svg: SVG.map, label: "Map", kind: "map", href: url, external: true }));
  }

  if (actions.children.length) main.appendChild(actions);

  // Secondary phones / emails (if more than one) — small subtext + actions
  const extras = [...phones.slice(1), ...emails.slice(1)];
  if (extras.length) {
    const more = el("div", "ac-person-role");
    more.style.marginTop = "8px";
    more.textContent = "Also: " + extras.join(", ");
    main.appendChild(more);
  }

  if (!phones.length && !emails.length && !entry?.office) {
    main.appendChild(el("div", "ac-person-role", "No contact details on file."));
  }

  person.appendChild(main);
  card.appendChild(person);
  return card;
}

// ---------- Bus card ----------

function minutesUntil(time) {
  const [h, m] = String(time || "").split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  const now = new Date();
  const mins = h * 60 + m - (now.getHours() * 60 + now.getMinutes());
  return mins > 0 ? mins : null;
}

function formatWait(mins) {
  if (mins == null) return "";
  if (mins < 60) return `in ${mins} min`;
  const h = Math.floor(mins / 60), r = mins % 60;
  return r ? `in ${h}h ${r}m` : `in ${h}h`;
}

export function busCard(buses) {
  const card = el("div", "ac-card");
  card.appendChild(cardHead(SVG.bus, "Next campus buses"));
  if (!buses?.length) {
    const empty = el("div", "ac-person");
    empty.appendChild(el("div", "ac-person-role", "No more buses today."));
    card.appendChild(empty);
    return card;
  }
  buses.forEach((b, i) => {
    const row = el("div", `ac-bus-row${i === 0 ? " is-next" : ""}`);
    const time = el("div", "ac-bus-time");
    time.appendChild(el("span", "ac-bus-time-main", b.time));
    const wait = formatWait(minutesUntil(b.time));
    if (wait) time.appendChild(el("span", "ac-bus-time-wait", wait));
    const info = el("div");
    info.appendChild(el("div", "ac-bus-route", b.route || "Shuttle"));
    const busNames = Array.isArray(b.buses) ? b.buses.join(", ") : b.buses;
    const busLabel = busNames === "Shuttle" ? "Shuttle" : `Bus ${busNames || "?"}`;
    info.appendChild(el("div", "ac-bus-sub", `${busLabel}${b.arrives ? ` · arrives ${b.arrives}` : ""}`));
    row.append(time, info);
    if (i === 0) row.appendChild(el("span", "ac-bus-badge", "NEXT"));
    card.appendChild(row);
  });
  return card;
}

// ---------- Meal card ----------

export function mealCard(key, label, text) {
  const card = el("div", "ac-card");
  card.appendChild(cardHead(SVG.food, `${label} today`));
  const body = el("div", "ac-person");
  const main = el("div", "ac-person-main");
  main.appendChild(el("div", "ac-person-name", label));
  main.appendChild(el("div", "ac-person-role", text || "Menu not listed."));
  body.appendChild(main);
  card.appendChild(body);
  return card;
}

// ---------- Event card ----------

function fmtDate(iso) {
  const d = new Date(iso + "T12:00:00");
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function eventKind(e) {
  const s = `${e.type || ""} ${e.title || ""}`.toLowerCase();
  if (/exam/.test(s)) return "exam";
  if (/holiday|festival/.test(s)) return "holiday";
  if (/deadline|submission/.test(s)) return "deadline";
  if (/break|vacation/.test(s)) return "break";
  return "event";
}

export function eventCard(events) {
  const card = el("div", "ac-card");
  card.appendChild(cardHead(SVG.cal, "Upcoming events"));
  if (!events?.length) {
    const empty = el("div", "ac-person");
    empty.appendChild(el("div", "ac-person-role", "Nothing scheduled."));
    card.appendChild(empty);
    return card;
  }
  events.forEach((e, i) => {
    const row = el("div", `ac-bus-row${eventKind(e) === "exam" || eventKind(e) === "deadline" ? (i === 0 ? " is-next" : "") : ""}`);
    const time = el("div", "ac-bus-time");
    time.appendChild(el("span", "ac-bus-time-main", fmtDate(e.date)));
    time.appendChild(el("span", "ac-bus-time-wait", eventKind(e)));
    const info = el("div");
    info.appendChild(el("div", "ac-bus-route", e.title || "Untitled"));
    if (e.type) info.appendChild(el("div", "ac-bus-sub", e.type));
    row.append(time, info);
    card.appendChild(row);
  });
  return card;
}

// ---------- Fact card ----------

export function factCard(title, bodyHtml) {
  const card = el("div", "ac-fact");
  if (title) {
    const t = el("div");
    t.style.fontWeight = "700";
    t.style.marginBottom = "6px";
    t.textContent = title;
    card.appendChild(t);
  }
  const body = el("div");
  // bodyHtml is trusted (built from iit-mandi-knowledge.js templates).
  body.innerHTML = bodyHtml || "";
  card.appendChild(body);
  return card;
}

// ---------- Streaming bubble ----------
// Used by the LLM fallback in ask-campus.js. Returns the inner node that
// goes inside an AI bubble body. Intentionally has NO badge / source label
// so the streamed reply is indistinguishable from a local-card reply.

export function streamingBubbleContent() {
  const node = el("div", "ac-streaming");
  const stream = el("div", "ac-stream-text");
  node.appendChild(stream);
  return {
    node,
    appendText(chunk) {
      if (!chunk) return;
      stream.appendChild(document.createTextNode(String(chunk)));
    },
    finalize() {
      node.classList.remove("ac-streaming");
      stream.normalize();
    }
  };
}
