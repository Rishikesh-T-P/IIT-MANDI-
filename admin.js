/**
 * admin.js — IIT Mandi Campus Admin Dashboard
 * All data cached in sessionStorage for 10 min to minimise Firestore reads.
 * Total reads per visit: ~55 (overview + 7 daily docs + 20 log entries + blocked users)
 */

import {
  db, verifyAdminSession, initAdminHashDirect, timeAgo
} from "./firebase-config.js";
import { containsNSFW } from "./filter.js";
import {
  doc, getDoc, getDocs, collection,
  query, orderBy, limit, deleteDoc,
  setDoc, increment, serverTimestamp, updateDoc
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

/* ── CONSTANTS ── */
const ADMIN_HASH = "fe4d0c4765d9ed991e70bf3c091f57b546b609da5da04310057249b9bc66650d"; // same as home.js
const CACHE_KEY  = "admin_dash_v1";
const CACHE_TTL  = 10 * 60 * 1000; // 10 min
const SUBS_CACHE_KEY = "iitmandi_subs_v1"; // shared with home.js

/* ── ENTRY POINT ── */
initAdminHashDirect(ADMIN_HASH);

async function initAdminDash() {
  // Verify admin session
  const ok = await verifyAdminSession();
  if (!ok) {
    document.getElementById("accessDenied").style.display = "block";
    return;
  }
  document.getElementById("adminPage").style.display = "block";

  // Try serving from cache first
  const cached = getCache();
  if (cached) {
    render(cached);
    return;
  }

  // Fetch fresh data
  const data = await fetchAll();
  setCache(data);
  render(data);
}

/* ── CACHE HELPERS ── */
function getCache() {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const { ts, data } = JSON.parse(raw);
    if (Date.now() - ts > CACHE_TTL) { sessionStorage.removeItem(CACHE_KEY); return null; }
    return data;
  } catch { return null; }
}

function setCache(data) {
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data })); } catch { /* quota */ }
}

/* ── DATA FETCHING ── */
async function fetchAll() {
  const [overview, daily7, logs, blocked, reports] = await Promise.all([
    fetchOverview(),
    fetchDaily7(),
    fetchLogs(),
    fetchBlocked(),
    fetchReports()
  ]);
  const communities = getCommunities();
  return { overview, daily7, logs, blocked, communities, reports };
}

async function fetchOverview() {
  try {
    const snap = await getDoc(doc(db, "analytics", "overview"));
    return snap.exists() ? snap.data() : {};
  } catch { return {}; }
}

async function fetchDaily7() {
  const days = [];
  const today = new Date();
  const results = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    days.push(d.toISOString().slice(0, 10));
  }
  try {
    const snaps = await Promise.all(days.map(k => getDoc(doc(db, "analytics", k))));
    snaps.forEach((snap, idx) => {
      const data = snap.exists() ? snap.data() : {};
      results.push({ date: days[idx], ...data });
    });
  } catch { days.forEach((k, i) => results.push({ date: k })); }
  return results;
}

async function fetchLogs() {
  try {
    const snap = await getDocs(query(collection(db, "adminLogs"), orderBy("timestamp", "desc"), limit(20)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch { return []; }
}

async function fetchBlocked() {
  try {
    const snap = await getDocs(collection(db, "blockedUsers"));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch { return []; }
}

async function fetchReports() {
  try {
    const snap = await getDocs(query(collection(db, "reports"), orderBy("reportCount", "desc"), limit(20)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch { return []; }
}

function getCommunities() {
  try {
    const raw = sessionStorage.getItem(SUBS_CACHE_KEY);
    if (!raw) return null;
    const { subs } = JSON.parse(raw);
    return subs || null;
  } catch { return null; }
}

/* ── RENDER ── */
function render(data) {
  renderStatCards(data.overview, data.daily7);
  renderChart(data.daily7);
  renderQuota(data.overview, data.daily7);
  renderCommunities(data.communities);
  renderReports(data.reports);
  renderModLog(data.logs);
  renderBlocked(data.blocked);
}

/* ── STAT CARDS ── */
function renderStatCards(overview, daily7) {
  const today     = daily7?.[daily7.length - 1] || {};
  const yesterday = daily7?.[daily7.length - 2] || {};

  const delta = (a, b) => {
    if (!b || !a) return { text: "–", cls: "delta-same" };
    const d = a - b;
    if (d > 0) return { text: `▲ ${d} vs yesterday`, cls: "delta-up" };
    if (d < 0) return { text: `▼ ${Math.abs(d)} vs yesterday`, cls: "delta-down" };
    return { text: "same as yesterday", cls: "delta-same" };
  };

  const todayVisits = today.visits || 0;
  const visitDelta  = delta(todayVisits, yesterday.visits || 0);

  const cards = [
    { icon: "👥", value: todayVisits, label: "Visits Today", delta: visitDelta },
    { icon: "📝", value: overview.posts || 0, label: "Total Posts", delta: null },
    { icon: "💬", value: overview.messages || 0, label: "Total Messages", delta: null },
    { icon: "🚫", value: overview.blockedUsers || 0, label: "Blocked Users", delta: null },
    { icon: "🌐", value: overview.communities || 0, label: "Communities", delta: null },
    { icon: "🗨️", value: overview.comments || 0, label: "Total Comments", delta: null },
  ];

  document.getElementById("statCards").innerHTML = cards.map(c => `
    <div class="stat-card">
      <div class="stat-card-icon">${c.icon}</div>
      <div class="stat-card-value">${Number(c.value || 0).toLocaleString()}</div>
      <div class="stat-card-label">${c.label}</div>
      ${c.delta ? `<div class="stat-card-delta ${c.delta.cls}">${c.delta.text}</div>` : ""}
    </div>
  `).join("");
}

/* ── 7-DAY CHART ── */
function renderChart(daily7) {
  if (!daily7?.length) { document.getElementById("activityChart").innerHTML = `<div class="admin-empty">No data yet.</div>`; return; }

  const maxVal = Math.max(1, ...daily7.map(d => (d.posts || 0) + (d.comments || 0) + (d.messages || 0)));
  const pct = v => Math.max(2, Math.round(((v || 0) / maxVal) * 86));

  const cols = daily7.map(d => {
    const label = d.date?.slice(5) || ""; // "MM-DD"
    return `
      <div class="chart-col">
        <div class="chart-bars">
          <div class="chart-bar posts"    style="height:${pct(d.posts)}px"    title="Posts: ${d.posts||0}"></div>
          <div class="chart-bar comments" style="height:${pct(d.comments)}px" title="Comments: ${d.comments||0}"></div>
          <div class="chart-bar messages" style="height:${pct(d.messages)}px" title="Messages: ${d.messages||0}"></div>
        </div>
        <div class="chart-date">${label}</div>
      </div>`;
  }).join("");

  document.getElementById("activityChart").innerHTML = cols;
}

/* ── QUOTA HEALTH ── */
function renderQuota(overview, daily7) {
  // Rough estimation of today's reads/writes from analytics data
  const today = daily7?.[daily7.length - 1] || {};
  const visits = today.visits || 0;

  // Estimated reads: visits × 70 (home page + community) × 0.5 cache hit rate
  const estReads  = Math.round(visits * 70 * 0.5);
  // Estimated writes: posts + comments + messages + visits (analytics increments)
  const estWrites = (today.posts || 0) + (today.comments || 0) + (today.messages || 0) + visits;

  const READ_LIMIT  = 50000;
  const WRITE_LIMIT = 20000;

  const readPct  = Math.min(100, Math.round(estReads  / READ_LIMIT  * 100));
  const writePct = Math.min(100, Math.round(estWrites / WRITE_LIMIT * 100));

  const barClass = pct => pct >= 80 ? "danger" : pct >= 50 ? "warn" : "ok";

  document.getElementById("quotaGrid").innerHTML = `
    <div class="quota-item">
      <div class="quota-label">
        <span>Reads (est.)</span>
        <span>${estReads.toLocaleString()} / ${READ_LIMIT.toLocaleString()}</span>
      </div>
      <div class="quota-bar-bg">
        <div class="quota-bar-fill ${barClass(readPct)}" style="width:${readPct}%"></div>
      </div>
    </div>
    <div class="quota-item">
      <div class="quota-label">
        <span>Writes (est.)</span>
        <span>${estWrites.toLocaleString()} / ${WRITE_LIMIT.toLocaleString()}</span>
      </div>
      <div class="quota-bar-bg">
        <div class="quota-bar-fill ${barClass(writePct)}" style="width:${writePct}%"></div>
      </div>
    </div>
    <div class="quota-item" style="grid-column:1/-1">
      <div class="quota-label"><span style="color:var(--text2);font-size:11px">
        ℹ️ Estimates only. Actual reads depend on cache hit rate and browsing patterns.
        Cache aggressively reduces real Firestore reads by ~50–70%.
      </span></div>
    </div>
  `;
}

/* ── COMMUNITIES ── */
function renderCommunities(subs) {
  const tbody = document.getElementById("communityTbody");
  if (!subs?.length) {
    tbody.innerHTML = `<tr><td colspan="3" class="admin-empty">No communities cached — visit the home page first.</td></tr>`;
    return;
  }
  const sorted = [...subs].sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));
  tbody.innerHTML = sorted.map(s => `
    <tr>
      <td class="tbl-icon">${s.icon || "🏠"}</td>
      <td><a href="r.html?sub=${s.slug}" style="color:var(--text);text-decoration:none;font-weight:600">r/${s.name}</a></td>
      <td>${(s.memberCount || 0).toLocaleString()}</td>
    </tr>
  `).join("");
}

/* ── MOD LOG ── */
function renderModLog(logs) {
  const el = document.getElementById("modLog");
  if (!logs?.length) { el.innerHTML = `<div class="admin-empty">No moderation actions recorded yet.</div>`; return; }

  const actionLabel = {
    block_user:       "🚫 Blocked",
    delete_post:      "🗑 Post removed",
    delete_comment:   "🗑 Comment removed",
    delete_community: "💀 Community deleted"
  };

  el.innerHTML = logs.map(l => {
    const ts = l.timestamp?.seconds ? new Date(l.timestamp.seconds * 1000) : null;
    const ago = ts ? timeAgo({ seconds: ts.getTime() / 1000 }) : "–";
    return `
      <div class="log-item ${l.action || ""}">
        <span class="log-action-badge">${actionLabel[l.action] || l.action}</span>
        <span class="log-target">${l.targetNickname || l.targetId || "unknown"}</span>
        <span class="log-time">${ago}</span>
      </div>`;
  }).join("");
}

/* ── BLOCKED USERS ── */
function renderBlocked(blocked) {
  const el = document.getElementById("blockedList");
  if (!blocked?.length) { el.innerHTML = `<div class="admin-empty">No blocked users.</div>`; return; }

  el.innerHTML = blocked.map(u => {
    const ts = u.blockedAt?.seconds ? timeAgo({ seconds: u.blockedAt.seconds }) : "–";
    return `
      <div class="blocked-item" id="blocked-${u.id}">
        <span style="font-size:20px">🚫</span>
        <span class="blocked-nick">${u.nickname || u.id}</span>
        <span class="blocked-time">${ts}</span>
        <button class="btn-unblock" onclick="unblockUser('${u.id}')">Unblock</button>
      </div>`;
  }).join("");
}

/* ── REPORTS ── */
function renderReports(reports) {
  const el = document.getElementById("reportsList");
  if (!reports?.length) {
    el.innerHTML = `<div class="admin-empty">No reported posts. All clear! ✅</div>`;
    return;
  }
  el.innerHTML = reports.map(r => {
    const preview = r.postMessage ? r.postMessage.slice(0, 120) + (r.postMessage.length > 120 ? "…" : "") : "[no preview]";
    const ago = r.lastReportedAt?.seconds ? timeAgo({ seconds: r.lastReportedAt.seconds }) : "–";
    const reasons = Object.entries(r.reasons || {}).map(([k, v]) => `${k}(${v})`).join(", ") || "–";
    return `
      <div class="report-item" id="report-${r.id}">
        <div class="report-post-preview">"${escHtml(preview)}"</div>
        <div class="report-meta">
          By <strong>${escHtml(r.postFrom || "unknown")}</strong> · in r/${escHtml(r.subredditSlug || "?")}
          · 🚩 ${r.reportCount || 1} report${r.reportCount !== 1 ? "s" : ""}
          · Reasons: ${escHtml(reasons)} · ${ago}
        </div>
        <div class="report-actions">
          <button class="btn-remove-report"
            onclick="removeAndDismiss('${r.id}','${r.subredditId}','${r.postFrom || ""}')">
            🗑 Remove Post & Dismiss
          </button>
          <button class="btn-dismiss-report" onclick="dismissReport('${r.id}')">
            ✓ Dismiss (keep post)
          </button>
          <a href="r.html?sub=${encodeURIComponent(r.subredditSlug || '')}" target="_blank"
            style="font-size:12px;padding:4px 10px;border-radius:20px;border:1px solid var(--border);color:var(--text2);text-decoration:none;display:inline-block">
            👁 View Post
          </a>
        </div>
      </div>`;
  }).join("");
}

function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

window.dismissReport = async function(reportId) {
  try {
    await deleteDoc(doc(db, "reports", reportId));
    document.getElementById("report-" + reportId)?.remove();
    sessionStorage.removeItem(CACHE_KEY);
  } catch { alert("Failed to dismiss. Try again."); }
};

window.removeAndDismiss = async function(reportId, subredditId, postFrom) {
  if (!confirm(`Remove this post by "${postFrom}" and dismiss the report?`)) return;
  try {
    // Soft-delete the post
    await updateDoc(doc(db, "subreddits", subredditId, "posts", reportId), {
      message: "[Removed by moderator]", flair: ""
    });
    // Delete the report
    await deleteDoc(doc(db, "reports", reportId));
    document.getElementById("report-" + reportId)?.remove();
    sessionStorage.removeItem(CACHE_KEY);
  } catch { alert("Failed. The post may already have been removed."); }
};

/* ── BROADCAST ── */
window.sendBroadcast = async function() {
  const title = document.getElementById("broadcastTitle").value.trim();
  const msg   = document.getElementById("broadcastMsg").value.trim();
  const type  = document.querySelector('input[name="broadcastType"]:checked')?.value || "info";

  if (!title) { alert("Please enter a title."); return; }
  if (!msg)   { alert("Please enter a message."); return; }
  if (containsNSFW(title) || containsNSFW(msg)) {
    alert("⚠️ Broadcast contains inappropriate language. Please revise.");
    return;
  }

  const btn = document.getElementById("broadcastSendBtn");
  btn.disabled = true;
  btn.textContent = "Sending…";

  try {
    await setDoc(doc(db, "broadcasts", "latest"), {
      title, message: msg, type,
      sentBy: "admin",
      adminToken: sessionStorage.getItem("adminToken") || "",
      createdAt: serverTimestamp()
    });
    document.getElementById("broadcastTitle").value = "";
    document.getElementById("broadcastMsg").value = "";
    alert(`✅ Broadcast sent! All students will see it on their next page load.`);
  } catch (e) {
    alert("Failed to send broadcast. Check your admin session.");
  } finally {
    btn.disabled = false;
    btn.textContent = "📣 Send to All Students";
  }
};

/* ── UNBLOCK ── */
window.unblockUser = async function(userId) {
  if (!confirm(`Unblock this user? They'll be able to post again.`)) return;
  try {
    await deleteDoc(doc(db, "blockedUsers", userId));
    // Decrement counter
    await setDoc(doc(db, "analytics", "overview"), { blockedUsers: increment(-1) }, { merge: true });
    document.getElementById(`blocked-${userId}`)?.remove();
    // Invalidate cache so next load is fresh
    sessionStorage.removeItem(CACHE_KEY);
    // Update the blocked count card if visible
    const vals = document.querySelectorAll(".stat-card-value");
    // Simple approach: just reload the page data
  } catch {
    alert("Unblock failed. Please try again.");
  }
};

/* ── GO ── */
initAdminDash();
