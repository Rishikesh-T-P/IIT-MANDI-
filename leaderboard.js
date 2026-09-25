/* =============================================================================
   leaderboard.js — referral leaderboard: top students + hostel vs hostel.
   Reads the public `referrals` collection (worker-written, client-locked).
   ============================================================================= */

import { db, getDeviceId, escapeHtml } from "./firebase-config.js";
import { openShareSheet } from "./share.js";
import { REFERRAL_TIERS, HOSTELS, canonicalHostel } from "./rewards.js";
import {
  collection, getDocs, query, orderBy, where, limit
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const myId = getDeviceId();
const listEl = document.getElementById("lbList");
let rows = null; // [{id, activated, hostel}]

function tierEmoji(activated) {
  const t = [...REFERRAL_TIERS].reverse().find(t => activated >= t.need);
  return t ? t.emoji : "";
}

/* Anonymous app — never show device ids. Deterministic fun alias per row. */
const ALIAS_A = ["Swift", "Silent", "Golden", "Cosmic", "Turbo", "Mighty", "Chill", "Epic", "Ninja", "Rogue"];
const ALIAS_B = ["Yak", "Eagle", "Monal", "Leopard", "Panda", "Falcon", "Fox", "Bear", "Ibex", "Wolf"];
function alias(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return `${ALIAS_A[h % 10]} ${ALIAS_B[Math.floor(h / 10) % 10]}`;
}

async function load() {
  try {
    const snap = await getDocs(query(
      collection(db, "referrals"),
      where("activated", ">", 0),
      orderBy("activated", "desc"),
      limit(100)
    ));
    rows = snap.docs
      .map(d => ({ id: d.id, activated: d.data().activated || 0, hostel: d.data().hostel || "" }))
      .filter(r => !r.id.startsWith("poster:")); // notice-board QR codes aren't students
  } catch (_) {
    rows = [];
  }
  renderPeople();
}

function renderPeople() {
  if (!rows) return;
  if (!rows.length) {
    listEl.innerHTML = `
      <div style="text-align:center;padding:40px 16px;color:var(--text2)">
        <div style="font-size:44px;margin-bottom:10px">🏆</div>
        <p style="font-weight:700;color:var(--text)">Nobody's on the board yet</p>
        <p style="font-size:13px;margin-top:6px">Be the first — invite a friend and claim the top spot 👑</p>
      </div>`;
    return;
  }
  const top = rows.slice(0, 20);
  const myRank = rows.findIndex(r => r.id === myId);
  let html = top.map((r, i) => rowHtml(r, i)).join("");
  if (myRank >= 20) html += `<div style="text-align:center;color:var(--text3);font-size:12px;margin:6px 0">···</div>` + rowHtml(rows[myRank], myRank);
  listEl.innerHTML = html;
}

function rowHtml(r, i) {
  const medals = ["🥇", "🥈", "🥉"];
  const me = r.id === myId;
  return `
    <div class="lb-row${me ? " me" : ""}">
      <span class="lb-rank${i < 3 ? " top" : ""}">${medals[i] || "#" + (i + 1)}</span>
      <div>
        <div class="lb-nick">${me ? "You" : escapeHtml(alias(r.id))} ${tierEmoji(r.activated)}</div>
        ${r.hostel ? `<div class="lb-hostel">🏠 ${escapeHtml(r.hostel)}</div>` : ""}
      </div>
      <span class="lb-count">${r.activated}</span>
    </div>`;
}

function renderHostels() {
  if (!rows) return;
  const totals = new Map(HOSTELS.map(h => [h, 0]));
  for (const r of rows) {
    const h = canonicalHostel(r.hostel); // fold legacy spellings into the canonical name
    if (h) totals.set(h, totals.get(h) + r.activated);
  }
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const medals = ["🥇", "🥈", "🥉"];
  if (ranked.every(([, n]) => n === 0)) {
    listEl.innerHTML = `
      <div style="text-align:center;padding:40px 16px;color:var(--text2)">
        <div style="font-size:44px;margin-bottom:10px">🏠</div>
        <p style="font-weight:700;color:var(--text)">No hostel has scored yet</p>
        <p style="font-size:13px;margin-top:6px">Pick your hostel in <a href="profile.html">your profile</a> — every friend you invite scores for it.</p>
      </div>`;
    return;
  }
  listEl.innerHTML = ranked.map(([h, n], i) => `
    <div class="lb-row">
      <span class="lb-rank${i < 3 ? " top" : ""}">${medals[i] || "#" + (i + 1)}</span>
      <div><div class="lb-nick">🏠 ${escapeHtml(h)}</div></div>
      <span class="lb-count">${n}</span>
    </div>`).join("");
}

const tabPeople = document.getElementById("tabPeople");
const tabHostels = document.getElementById("tabHostels");
tabPeople.addEventListener("click", () => {
  tabPeople.classList.add("active"); tabHostels.classList.remove("active");
  renderPeople();
});
tabHostels.addEventListener("click", () => {
  tabHostels.classList.add("active"); tabPeople.classList.remove("active");
  renderHostels();
});
document.getElementById("lbInviteBtn").addEventListener("click", () =>
  openShareSheet({ context: "reward", path: "/" }));

load();
