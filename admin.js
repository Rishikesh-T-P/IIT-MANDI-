/**
 * admin.js — IIT Mandi Campus Admin Dashboard
 * All data cached in sessionStorage for 10 min to minimise Firestore reads.
 * Total reads per visit: ~55 (overview + 7 daily docs + 20 log entries + blocked users)
 */

import {
  db, verifyAdminSession, timeAgo, escapeHtml
} from "./firebase-config.js";
import { containsNSFWStrict } from "./filter.js";
import { getSupabase } from "./supabase-config.js";
import { buildFeedPostSummary, syncFeedPostPatch, syncFeedPostSummary } from "./feed-posts.js";
import {
  doc, getDoc, getDocs, collection, collectionGroup,
  query, orderBy, limit, deleteDoc,
  setDoc, increment, serverTimestamp, updateDoc
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

/* ── FILTER TOGGLE ── */
window.toggleFilter = async function() {
  const btn = document.getElementById("filterToggleBtn");
  if (!btn) return;
  btn.disabled = true;

  try {
    const snap = await getDoc(doc(db, "settings", "global"));
    const current = snap.exists() ? (snap.data().filterEnabled ?? true) : true;
    const next = !current;

    await setDoc(doc(db, "settings", "global"), {
      filterEnabled: next,
      updatedAt: serverTimestamp(),
      updatedBy: "admin",
      adminToken: sessionStorage.getItem("adminToken") || ""
    }, { merge: true });

    // Bust the client-side cache so next page load picks up the change immediately
    localStorage.removeItem("iitmandi_filter_v1");

    btn.textContent = next ? "🟢 Filter ON" : "🔴 Filter OFF";
    btn.className   = "btn-primary filter-toggle-btn " + (next ? "filter-on" : "filter-off");
    btn.title = next ? "Click to disable NSFW filter" : "Click to enable NSFW filter";
  } catch (_) {
    alert("Failed to update filter setting. Check your admin session.");
  } finally {
    btn.disabled = false;
  }
};

window.rebuildFeedPosts = async function() {
  const btn = document.getElementById("rebuildFeedBtn");
  const statusEl = document.getElementById("rebuildFeedStatus");
  if (!btn || !statusEl) return;

  if (!confirm(
    "Rebuild the hot-feed summary collection from existing community posts?\n\n" +
    "This will scan every subreddit post and write/update matching feedPosts docs so older posts can appear in Hot and Search again."
  )) return;

  btn.disabled = true;
  btn.textContent = "Rebuilding…";
  statusEl.style.display = "block";
  statusEl.textContent = "Loading communities…";

  let communitiesScanned = 0;
  let postsScanned = 0;
  let postsSynced = 0;
  let errors = 0;

  try {
    const subsSnap = await getDocs(collection(db, "subreddits"));

    for (const subDoc of subsSnap.docs) {
      communitiesScanned++;
      const subData = subDoc.data() || {};
      statusEl.textContent = `Scanning ${subData.name || subDoc.id} (${communitiesScanned}/${subsSnap.size})…`;

      try {
        const postsSnap = await getDocs(collection(db, "subreddits", subDoc.id, "posts"));

        for (const postDoc of postsSnap.docs) {
          postsScanned++;
          const postData = postDoc.data() || {};
          const message = typeof postData.message === "string" ? postData.message : "";
          const summary = buildFeedPostSummary({
            postId: postDoc.id,
            subredditId: subDoc.id,
            subredditSlug: subData.slug || "",
            subredditName: subData.name || "",
            subColor: subData.color || "",
            subIcon: subData.icon || "",
            postData: {
              ...postData,
              deleted: !!postData.deleted || message === "[Removed by moderator]" || message === "[Deleted by author]"
            }
          });

          try {
            await syncFeedPostSummary(summary);
            postsSynced++;
          } catch (_) {
            errors++;
          }

          if (postsScanned % 25 === 0) {
            statusEl.textContent = `Scanned ${postsScanned} posts, synced ${postsSynced}${errors ? `, errors ${errors}` : ""}…`;
          }
        }
      } catch (_) {
        errors++;
      }
    }

    try {
      localStorage.removeItem("iitmandi_hot_v1");
      localStorage.removeItem("iitmandi_search_posts_v1");
    } catch (_) {}

    statusEl.textContent = `Rebuild complete. Scanned ${postsScanned} posts across ${communitiesScanned} communities and synced ${postsSynced} feed summaries${errors ? ` with ${errors} errors.` : "."}`;
  } catch (err) {
    console.error("Rebuild feedPosts error:", err);
    statusEl.textContent = "Rebuild failed. Check the console and try again.";
  } finally {
    btn.disabled = false;
    btn.textContent = "🔥 Rebuild feedPosts";
  }
};

function ensureRebuildFeedSection() {
  if (document.getElementById("rebuildFeedBtn")) return;

  const filterSection = document.getElementById("filterToggleBtn")?.closest(".admin-section");
  if (!filterSection?.parentNode) return;

  const section = document.createElement("div");
  section.className = "admin-section";
  section.innerHTML = `
    <div class="admin-section-title">🔥 Rebuild Hot Feed</div>
    <p class="admin-hint">Backfill the <code>feedPosts</code> summary collection from existing community posts so older posts show up in Hot and Search again.</p>
    <button type="button" id="rebuildFeedBtn" class="btn-primary" style="background:#ff7a18;border-color:#ff7a18">🔥 Rebuild feedPosts</button>
    <p id="rebuildFeedStatus" class="admin-hint" style="display:none;margin-top:10px"></p>
  `;

  filterSection.parentNode.insertBefore(section, filterSection);
  section.querySelector("#rebuildFeedBtn")?.addEventListener("click", () => window.rebuildFeedPosts());
}

/* ── CLEANSE ALL NSFW ── */
window.cleanseNSFW = async function() {
  const btn = document.getElementById("cleanseBtn");
  const statusEl = document.getElementById("cleanseStatus");

  if (!confirm(
    "⚠️ This will permanently soft-delete ALL NSFW posts, comments, and messages across the entire site.\n\n" +
    "Posts and comments will be replaced with \"[Removed by moderator]\".\n" +
    "NSFW direct messages will be hidden from all users.\n\n" +
    "This cannot be undone. Proceed?"
  )) return;

  btn.disabled = true;
  btn.textContent = "🧹 Scanning…";
  statusEl.textContent = "Scanning all content — this may take a moment…";
  statusEl.style.display = "block";

  let postsRemoved = 0, commentsRemoved = 0, messagesRemoved = 0, errors = 0;

  try {
    // ── 1. Posts ──
    statusEl.textContent = "Scanning posts…";
    const subsSnap = await getDocs(collection(db, "subreddits"));
    for (const subDoc of subsSnap.docs) {
      try {
        const postsSnap = await getDocs(query(
          collection(db, "subreddits", subDoc.id, "posts"),
          limit(200)
        ));
        for (const postDoc of postsSnap.docs) {
          const msg = postDoc.data().message || "";
          if (msg !== "[Removed by moderator]" && containsNSFWStrict(msg)) {
            try {
              await updateDoc(doc(db, "subreddits", subDoc.id, "posts", postDoc.id), {
                message: "[Removed by moderator]"
              });
              postsRemoved++;
            } catch (_) { errors++; }
          }
        }
      } catch (_) { errors++; }
    }

    // ── 2. Comments (collectionGroup — reads all comments in one query) ──
    statusEl.textContent = `Posts done (${postsRemoved} removed). Scanning comments…`;
    try {
      const commentsSnap = await getDocs(query(collectionGroup(db, "comments"), limit(1000)));
      for (const commentDoc of commentsSnap.docs) {
        const text = commentDoc.data().text || "";
        if (text !== "[Removed by moderator]" && containsNSFWStrict(text)) {
          try {
            await updateDoc(commentDoc.ref, { text: "[Removed by moderator]" });
            commentsRemoved++;
          } catch (_) { errors++; }
        }
      }
    } catch (_) { errors++; }

    // ── 3. Messages ──
    statusEl.textContent = `Comments done (${commentsRemoved} removed). Scanning messages…`;
    try {
      const msgsSnap = await getDocs(query(collection(db, "messages"), limit(500)));
      for (const msgDoc of msgsSnap.docs) {
        const d = msgDoc.data();
        if (!d.deleted && containsNSFWStrict(d.message || "")) {
          try {
            await updateDoc(doc(db, "messages", msgDoc.id), { deleted: true });
            messagesRemoved++;
          } catch (_) { errors++; }
        }
      }
    } catch (_) { errors++; }

    // ── 4. Random Chat Messages ──
    let randomRemoved = 0;
    statusEl.textContent = `Messages done (${messagesRemoved} removed). Scanning random chats…`;
    try {
      const rcSnap = await getDocs(query(collection(db, "randomChats"), limit(200)));
      for (const rcDoc of rcSnap.docs) {
        try {
          const rcMsgsSnap = await getDocs(query(
            collection(db, "randomChats", rcDoc.id, "messages"), limit(500)
          ));
          for (const rcMsgDoc of rcMsgsSnap.docs) {
            const text = rcMsgDoc.data().message || "";
            if (containsNSFWStrict(text)) {
              try {
                await deleteDoc(rcMsgDoc.ref);
                randomRemoved++;
              } catch (_) { errors++; }
            }
          }
        } catch (_) { errors++; }
      }
    } catch (_) { errors++; }

    // ── 5. Meetup Messages (via Supabase) ──
    let meetupRemoved = 0;
    statusEl.textContent = `Random chats done (${randomRemoved} removed). Scanning meetup messages…`;
    try {
      const supabase = getSupabase();
      const { data: meetupMsgs } = await supabase
        .from("meetup_messages")
        .select("id, message")
        .eq("deleted", false)
        .limit(500);
      if (meetupMsgs) {
        for (const mm of meetupMsgs) {
          if (containsNSFWStrict(mm.message || "")) {
            try {
              await supabase.from("meetup_messages").update({ deleted: true }).eq("id", mm.id);
              meetupRemoved++;
            } catch (_) { errors++; }
          }
        }
      }
    } catch (_) { errors++; }

    const summary = `✅ Cleanse complete: ${postsRemoved} post${postsRemoved !== 1 ? "s" : ""}, ` +
      `${commentsRemoved} comment${commentsRemoved !== 1 ? "s" : ""}, ` +
      `${messagesRemoved} DM${messagesRemoved !== 1 ? "s" : ""}, ` +
      `${randomRemoved} random chat msg${randomRemoved !== 1 ? "s" : ""}, ` +
      `${meetupRemoved} meetup msg${meetupRemoved !== 1 ? "s" : ""} removed.` +
      (errors ? ` (${errors} errors skipped)` : "");
    statusEl.textContent = summary;
    btn.textContent = "🧹 Cleanse All NSFW";

  } catch (err) {
    statusEl.textContent = "❌ Cleanse failed: " + (err.message || "unknown error");
    btn.textContent = "🧹 Cleanse All NSFW";
  } finally {
    btn.disabled = false;
  }
};

async function loadFilterStatus() {
  try {
    const snap = await getDoc(doc(db, "settings", "global"));
    const data = snap.exists() ? snap.data() : {};

    // NSFW filter
    const filterOn = data.filterEnabled ?? true;
    const btn = document.getElementById("filterToggleBtn");
    if (btn) {
      btn.textContent = filterOn ? "🟢 Filter ON" : "🔴 Filter OFF";
      btn.className   = "btn-primary filter-toggle-btn " + (filterOn ? "filter-on" : "filter-off");
      btn.title = filterOn ? "Click to disable NSFW filter" : "Click to enable NSFW filter";
    }

    // Feature toggles
    setFeatureBtnState("marketplaceToggleBtn", "Marketplace", data.marketplaceEnabled ?? true);
    setFeatureBtnState("reviewsToggleBtn", "Course Reviews", data.reviewsEnabled ?? true);
    setFeatureBtnState("busTrackerToggleBtn", "Bus Tracker", data.busTrackerEnabled ?? true);
    setFeatureBtnState("cabPoolToggleBtn", "Cab Pool", data.cabPoolEnabled ?? true);
    setFeatureBtnState("directoryToggleBtn", "Campus Directory", data.directoryEnabled ?? true);
    setFeatureBtnState("birthdaysToggleBtn", "Campus Birthdays", data.birthdaysEnabled ?? true);
    setFeatureBtnState("randomChatToggleBtn", "Random Chat", data.randomChatEnabled ?? true);
    setFeatureBtnState("matrimonyToggleBtn", "Campus Hook", data.matrimonyEnabled ?? true);
    setFeatureBtnState("randomChatFilterToggleBtn", "Random Chat NSFW Filter", data.randomChatFilterEnabled ?? true);
    setFeatureBtnState("meetupToggleBtn", "Campus Meetups", data.meetupEnabled ?? true);
  } catch (_) {}
}

function setFeatureBtnState(btnId, label, enabled) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  btn.textContent = enabled ? `🟢 ${label} ON` : `🔴 ${label} OFF`;
  btn.className   = "btn-primary filter-toggle-btn " + (enabled ? "filter-on" : "filter-off");
}

/* ── FEATURE TOGGLE (marketplace / reviews) ── */
window.toggleFeature = async function(field, btnId, label) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  btn.disabled = true;

  try {
    const snap = await getDoc(doc(db, "settings", "global"));
    const current = snap.exists() ? (snap.data()[field] ?? true) : true;
    const next = !current;

    await setDoc(doc(db, "settings", "global"), {
      [field]: next,
      updatedAt: serverTimestamp(),
      updatedBy: "admin",
      adminToken: sessionStorage.getItem("adminToken") || ""
    }, { merge: true });

    // Bust client-side cache
    localStorage.removeItem(`iitmandi_${field}_v1`);

    setFeatureBtnState(btnId, label, next);
  } catch (_) {
    alert(`Failed to toggle ${label}. Check your admin session.`);
  } finally {
    btn.disabled = false;
  }
};

/* ── CONSTANTS ── */
const CACHE_KEY  = "admin_dash_v1";
const CACHE_TTL  = 10 * 60 * 1000; // 10 min
const SUBS_CACHE_KEY = "iitmandi_subs_v1"; // shared with home.js

async function initAdminDash() {
  // Verify admin session
  const ok = await verifyAdminSession();
  if (!ok) {
    document.getElementById("accessDenied").style.display = "block";
    return;
  }
  document.getElementById("adminPage").style.display = "block";
  loadFilterStatus(); // non-blocking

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
    const { data } = JSON.parse(raw);
    return data || null;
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
    syncFeedPostPatch(reportId, {
      message: "[Removed by moderator]",
      flair: "",
      deleted: true
    }).catch(() => {});
    // Delete the report
    await deleteDoc(doc(db, "reports", reportId));
    document.getElementById("report-" + reportId)?.remove();
    sessionStorage.removeItem(CACHE_KEY);
  } catch { alert("Failed. The post may already have been removed."); }
};

/* ── BROADCAST ── */
window.sendBroadcast = async function() {
  const title    = document.getElementById("broadcastTitle").value.trim();
  const msg      = document.getElementById("broadcastMsg").value.trim();
  const type     = document.querySelector('input[name="broadcastType"]:checked')?.value || "info";
  const duration = parseInt(document.getElementById("broadcastDuration")?.value || "43200", 10);

  if (!title) { alert("Please enter a title."); return; }
  if (!msg)   { alert("Please enter a message."); return; }
  // Admin broadcasts are not filtered — the admin is trusted

  const btn = document.getElementById("broadcastSendBtn");
  btn.disabled = true;
  btn.textContent = "Sending…";

  // expiresAt is a Unix timestamp (seconds) so notifications.js can compare cheaply
  const expiresAt = Math.floor(Date.now() / 1000) + duration;

  try {
    await setDoc(doc(db, "broadcasts", "latest"), {
      title, message: msg, type,
      sentBy: "admin",
      adminToken: sessionStorage.getItem("adminToken") || "",
      createdAt: serverTimestamp(),
      expiresAt
    });
    document.getElementById("broadcastTitle").value = "";
    document.getElementById("broadcastMsg").value = "";
    const hours = Math.round(duration / 3600);
    alert(`✅ Broadcast sent! Students will see it for ${hours < 24 ? hours + "h" : Math.round(hours/24) + " day(s)"}.`);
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

/* ── MEETUP MANAGEMENT ── */
async function loadAdminMeetups() {
  const el = document.getElementById("adminMeetupList");
  if (!el) return;

  try {
    const supabase = getSupabase();
    const { data: meetups, error } = await supabase
      .from("meetups")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) throw error;

    if (!meetups?.length) {
      el.innerHTML = `<div class="admin-empty">No meetups yet.</div>`;
      return;
    }

    // Load participant counts
    const ids = meetups.map(m => m.id);
    const { data: parts } = await supabase
      .from("meetup_participants")
      .select("meetup_id")
      .in("meetup_id", ids);

    const counts = {};
    if (parts) parts.forEach(p => { counts[p.meetup_id] = (counts[p.meetup_id] || 0) + 1; });

    const catEmoji = { sports: "⚽", study: "📖", food: "🍕", hangout: "🎯", other: "📌" };

    el.innerHTML = meetups.map(m => {
      const emoji = catEmoji[m.category] || "📌";
      const status = m.status === "active" ? "🟢" : m.status === "cancelled" ? "🔴" : "⚫";
      const ts = m.created_at ? timeAgo({ seconds: new Date(m.created_at).getTime() / 1000 }) : "";
      const pCount = counts[m.id] || 0;

      return `
        <div class="report-item" id="meetup-admin-${m.id}" style="border-left-color:var(--accent)">
          <div class="report-post-preview">${emoji} ${escHtml(m.title)}</div>
          <div class="report-meta">
            ${status} ${escHtml(m.status)} · By <strong>${escHtml(m.creator_nick)}</strong>
            · 👥 ${pCount}/${m.max_participants} · ${ts}
          </div>
          <div class="report-actions">
            ${m.status === "active" ? `<button class="btn-remove-report" onclick="adminCancelMeetup('${m.id}')">❌ Cancel Meetup</button>` : ""}
            <a href="meetup.html?id=${m.id}" target="_blank"
              style="font-size:12px;padding:4px 10px;border-radius:20px;border:1px solid var(--border);color:var(--text2);text-decoration:none;display:inline-block">
              👁 View
            </a>
          </div>
        </div>`;
    }).join("");
  } catch (e) {
    el.innerHTML = `<div class="admin-empty">Failed to load meetups.</div>`;
  }
}

window.adminCancelMeetup = async function(meetupId) {
  if (!confirm("Cancel this meetup? This cannot be undone.")) return;
  try {
    const supabase = getSupabase();
    await supabase.from("meetups").update({ status: "cancelled" }).eq("id", meetupId);
    document.getElementById("meetup-admin-" + meetupId)?.remove();
    sessionStorage.removeItem(CACHE_KEY);
    alert("Meetup cancelled.");
  } catch {
    alert("Failed to cancel meetup.");
  }
};

/* ── MESS MENU EDITOR (Phase 3) ── */
const MESS_DAYS = [
  { k: "mon", l: "Mon" }, { k: "tue", l: "Tue" }, { k: "wed", l: "Wed" },
  { k: "thu", l: "Thu" }, { k: "fri", l: "Fri" }, { k: "sat", l: "Sat" }, { k: "sun", l: "Sun" }
];

async function loadMessMenuEditor() {
  const root = document.getElementById("messMenuEditor");
  if (!root) return;
  let data = {};
  try {
    const snap = await getDoc(doc(db, "settings", "messMenu"));
    if (snap.exists()) data = snap.data() || {};
  } catch {}
  root.innerHTML = `<strong>Day</strong><strong>Lunch</strong><strong>Dinner</strong>` +
    MESS_DAYS.map(d => `
      <strong>${d.l}</strong>
      <input class="form-input" data-day="${d.k}" data-meal="lunch" placeholder="—" value="${escapeHtml((data[d.k]?.lunch) || "")}">
      <input class="form-input" data-day="${d.k}" data-meal="dinner" placeholder="—" value="${escapeHtml((data[d.k]?.dinner) || "")}">
    `).join("");
}

document.getElementById("saveMessMenuBtn")?.addEventListener("click", async () => {
  const root = document.getElementById("messMenuEditor");
  if (!root) return;
  const out = {};
  root.querySelectorAll("input[data-day]").forEach(el => {
    const d = el.dataset.day, m = el.dataset.meal;
    out[d] = out[d] || {};
    out[d][m] = el.value.trim();
  });
  try {
    await setDoc(doc(db, "settings", "messMenu"), {
      ...out,
      updatedAt: serverTimestamp(),
      updatedBy: "admin",
      adminToken: sessionStorage.getItem("adminToken") || ""
    }, { merge: true });
    alert("Mess menu saved.");
  } catch (e) {
    alert("Save failed: " + (e.message || ""));
  }
});

/* ── GO ── */
ensureRebuildFeedSection();
initAdminDash();
loadAdminMeetups();
loadMessMenuEditor();
