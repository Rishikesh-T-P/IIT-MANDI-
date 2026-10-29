/**
 * admin.js — IIT Mandi Campus Admin Dashboard
 * All data cached in sessionStorage for 10 min to minimise Firestore reads.
 * Total reads per visit: ~55 (overview + 7 daily docs + 20 log entries + blocked users)
 */

import {
  app, db, verifyAdminSession, getAdminFirebaseToken, timeAgo, escapeHtml, FEATURE_KEYS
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

// P5-SEC-2: sign in to Firebase Auth with the Worker-minted custom token (claim admin:true)
// so Firestore rules can allow admin-only deletes. firebase-auth is loaded only here.
async function signInAdminFirebase() {
  const token = getAdminFirebaseToken();
  if (!token) return;
  try {
    const { initializeAuth, browserSessionPersistence, signInWithCustomToken } =
      await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js");
    // initializeAuth (not getAuth): session-scoped like adminToken, and no popup/redirect
    // resolver, so no auth-domain iframe (not in CSP frame-src) on mobile.
    const auth = initializeAuth(app, { persistence: browserSessionPersistence });
    await signInWithCustomToken(auth, token);
  } catch (err) {
    console.warn("[admin] Firebase sign-in failed; admin-only deletes may be denied", err);
  }
}

async function initAdminDash() {
  // Verify admin session
  const ok = await verifyAdminSession();
  if (!ok) {
    document.getElementById("accessDenied").style.display = "block";
    return;
  }
  await signInAdminFirebase();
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
  const [overview, daily30, logs, blocked, reports, installs, feedback, askLogs, featureCounts, usage, searchStats, feedHistory] = await Promise.all([
    fetchOverview(),
    fetchDailyN(30),
    fetchLogs(),
    fetchBlocked(),
    fetchReports(),
    fetchInstalls(),
    fetchFeedback(),
    fetchAskLogs(),
    fetchFeatureCounts(),
    fetchUsageStats(),
    fetchSearchStats(),
    fetchFeedHistory()
  ]);
  const daily7 = daily30.slice(-7);
  const communities = getCommunities();
  return { overview, daily7, daily30, logs, blocked, communities, reports, installs, feedback, askLogs, featureCounts, usage, searchStats, feedHistory };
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
  renderStatCards(data.overview, data.daily7, data);
  renderInstalls(data.installs, data.daily7);
  renderMostUsed(data.usage, data.daily7, data.featureCounts, data.overview, data.feedHistory, data.installs, data.askLogs);
  renderEngagement(data.daily30, data.usage);
  renderCampusWorld(data.daily30, data.feedback);
  loadWorldLive();
  renderGrowth(data.daily30, data.installs, data.usage, data.feedHistory);
  renderReferralGrowth(data.usage, data.installs);
  renderFunnel(data.daily30, data.installs, data.usage, data.overview);
  renderSearch(data.searchStats);
  renderFeatureAdoption(data.featureCounts, data.overview, data.communities, data.askLogs);
  renderModeration(data.reports, data.blocked, data.overview);
  renderNotif(data.usage, data.installs);
  renderLLM(data.askLogs);
  renderFeedback(data.feedback);
  renderDevice(data.installs);
  renderPeak(data.askLogs);
  renderChart(data.daily7);
  renderQuota(data.overview, data.daily7);
  renderCommunities(data.communities);
  renderReports(data.reports);
  renderModLog(data.logs);
  renderBlocked(data.blocked);
  wireExports(data);
}

/* ── STAT CARDS ── */
function renderStatCards(overview, daily7, data = {}) {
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

  // Derived headline metrics from the v2 data
  const installs   = (data.installs || []).length;
  const fb         = data.feedback || [];
  const avgRating  = fb.length ? (fb.reduce((s, f) => s + (f.rating || 0), 0) / fb.length) : 0;
  const askToday   = (data.askLogs || []).filter(l => isToday(l.created_at)).length;
  // Distinct students, not requests — one student asking 20 questions counts once.
  const askersToday = askUniqueDevices(data.askLogs, l => isToday(l.created_at));
  const askers7d    = askUniqueDevices(data.askLogs);
  const usg        = data.usage || { all: {}, daily: [] };
  const todayUsage = (usg.daily || [])[(usg.daily || []).length - 1] || {};
  const opensToday = Object.keys(FEATURE_KEYS).reduce((s, k) => s + (todayUsage[k] || 0), 0);
  const wau        = (data.daily7 || []).reduce((s, d) => s + (d.visits || 0), 0);

  const cards = [
    { icon: "👥", value: todayVisits, label: "Visits Today", delta: visitDelta },
    { icon: "🗓️", value: wau, label: "WAU (7d visits)", delta: null },
    { icon: "📲", value: installs, label: "App Installs", delta: null },
    { icon: "🔥", value: opensToday, label: "Feature Opens Today", delta: null },
    { icon: "🤖", value: askToday, label: "Ask Calls Today", delta: null },
    { icon: "🧑‍🎓", value: askersToday, label: `Students Asking Today (${askers7d} total)`, delta: null },
    { icon: "⭐", value: avgRating ? avgRating.toFixed(1) : "–", label: `Avg Rating (${fb.length})`, delta: null, raw: true },
    { icon: "📝", value: overview.posts || 0, label: "Total Posts", delta: null },
    { icon: "🗨️", value: overview.comments || 0, label: "Total Comments", delta: null },
    { icon: "💬", value: overview.messages || 0, label: "Total Messages", delta: null },
    { icon: "🌐", value: overview.communities || 0, label: "Communities", delta: null },
    { icon: "🚫", value: overview.blockedUsers || 0, label: "Blocked Users", delta: null },
  ];

  document.getElementById("statCards").innerHTML = cards.map(c => `
    <div class="stat-card">
      <div class="stat-card-icon">${c.icon}</div>
      <div class="stat-card-value">${c.raw ? c.value : Number(c.value || 0).toLocaleString()}</div>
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
    const featureLabels = { campus_hook: "💘 Campus Hook", random_chat: "🎲 Random Chat" };
    const isFeatureReport = Boolean(featureLabels[r.type]);
    const sourceLabel = isFeatureReport ? featureLabels[r.type] : `r/${escHtml(r.subredditSlug || "?")}`;
    const actions = isFeatureReport
      ? `
          <button class="btn-remove-report"
            onclick="blockReportedUser('${r.id}','${escHtml(r.targetDeviceId || "")}','${escHtml(r.postFrom || "")}')">
            🚫 Block User & Dismiss
          </button>
          <button class="btn-dismiss-report" onclick="dismissReport('${r.id}')">
            ✓ Dismiss
          </button>`
      : `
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
          </a>`;
    return `
      <div class="report-item" id="report-${r.id}">
        <div class="report-post-preview">"${escHtml(preview)}"</div>
        <div class="report-meta">
          By <strong>${escHtml(r.postFrom || "unknown")}</strong> · in ${sourceLabel}
          · 🚩 ${r.reportCount || 1} report${r.reportCount !== 1 ? "s" : ""}
          · Reasons: ${escHtml(reasons)} · ${ago}
        </div>
        <div class="report-actions">${actions}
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

window.blockReportedUser = async function(reportId, targetDeviceId, nickname) {
  if (!targetDeviceId) { alert("No device ID on this report."); return; }
  if (!confirm(`Block "${nickname || targetDeviceId}"? They won't be able to post.`)) return;
  try {
    await setDoc(doc(db, "blockedUsers", targetDeviceId), {
      blockedAt: serverTimestamp(),
      blockedBy: "admin",
      nickname: nickname || targetDeviceId,
      adminToken: sessionStorage.getItem("adminToken") || ""
    });
    await setDoc(doc(db, "analytics", "overview"), { blockedUsers: increment(1) }, { merge: true });
    await deleteDoc(doc(db, "reports", reportId));
    document.getElementById("report-" + reportId)?.remove();
    sessionStorage.removeItem(CACHE_KEY);
  } catch { alert("Block failed. Try again."); }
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
    const broadcastDoc = {
      title, message: msg, type,
      sentBy: "admin",
      adminToken: sessionStorage.getItem("adminToken") || "",
      createdAt: serverTimestamp(),
      expiresAt
    };
    // "rewards" renders the full tier card client-side; it supersedes the
    // plain invite button, so check it first.
    if (document.getElementById("broadcastRewards")?.checked) broadcastDoc.cta = "rewards";
    else if (document.getElementById("broadcastCta")?.checked) broadcastDoc.cta = "invite";
    await setDoc(doc(db, "broadcasts", "latest"), broadcastDoc);

    // Optional: also deliver as true push (reaches devices with the app closed)
    let pushNote = "";
    if (document.getElementById("broadcastPush")?.checked) {
      try {
        const resp = await fetch("/api/push/send", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${sessionStorage.getItem("adminToken") || ""}`
          },
          body: JSON.stringify({ title, body: msg, url: "/" })
        });
        const data = await resp.json().catch(() => ({}));
        pushNote = resp.ok
          ? `\n📲 Push queued to ${data.subscribers ?? "?"} subscribed device(s).`
          : "\n⚠️ Push failed (check VAPID env vars).";
      } catch (_) {
        pushNote = "\n⚠️ Push failed (network).";
      }
    }

    document.getElementById("broadcastTitle").value = "";
    document.getElementById("broadcastMsg").value = "";
    const hours = Math.round(duration / 3600);
    alert(`✅ Broadcast sent! Students will see it for ${hours < 24 ? hours + "h" : Math.round(hours/24) + " day(s)"}.${pushNote}`);
  } catch (e) {
    alert("Failed to send broadcast. Check your admin session.");
  } finally {
    btn.disabled = false;
    btn.textContent = "📣 Send to All Students";
  }
};

/* ── QR POSTER GENERATOR (trackable notice-board posters) ── */
window.generatePosterQr = async function() {
  const name = document.getElementById("posterName")?.value.trim();
  if (!name) { alert("Enter a location name (e.g. mess, library)."); return; }
  let code;
  try {
    const resp = await fetch("/api/ref/poster", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${sessionStorage.getItem("adminToken") || ""}`
      },
      body: JSON.stringify({ name })
    });
    const data = await resp.json();
    if (!resp.ok || !data.code) { alert("Failed to register poster code. Check admin session."); return; }
    code = data.code;
  } catch { alert("Network error."); return; }

  // Load the self-hosted QR generator, then open a printable poster.
  if (!window.qrcode) {
    await new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "/vendor/qrcode/qrcode.js";
      s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    }).catch(() => {});
  }
  if (!window.qrcode) { alert("QR library failed to load."); return; }
  const link = `https://iitmandiforum.pages.dev/?ref=${code}`;
  const qr = window.qrcode(0, "M");
  qr.addData(link);
  qr.make();
  const svg = qr.createSvgTag({ cellSize: 8, margin: 4, scalable: true });

  const w = window.open("", "_blank");
  if (!w) { alert("Popup blocked — allow popups to print the poster."); return; }
  w.document.write(`<!DOCTYPE html><html><head><title>IIT Mandi Campus — Poster (${code})</title>
    <style>body{font-family:Inter,system-ui,sans-serif;text-align:center;padding:40px;color:#111}
    .qr{width:70mm;margin:24px auto}.qr svg{width:100%;height:auto}
    h1{font-size:34px;margin:0 0 6px}p{font-size:18px;color:#444;margin:4px 0}
    .url{font-size:20px;font-weight:700;color:#c05030;margin-top:14px}
    .tag{font-size:13px;color:#999;margin-top:26px}</style></head><body>
    <h1>🏔️ IIT Mandi Campus</h1>
    <p>Live bus tracking · Mess menu · PYQs · Anonymous forum · Marketplace</p>
    <p><b>No login. Made by students.</b></p>
    <div class="qr">${svg}</div>
    <p>📱 Scan to open — install in one tap</p>
    <div class="url">iitmandiforum.pages.dev</div>
    <div class="tag">${code}</div>
    <script>window.print()<\/script></body></html>`);
  w.document.close();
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

/* ── BUS NOTICE + CALENDAR OVERRIDES (no-deploy data updates) ── */
const CAL_TYPES = ["exam", "deadline", "academic", "event", "holiday", "festival", "break"];

async function loadOverrideEditors() {
  loadBusRouteStatus();
  const busInput = document.getElementById("busNoticeInput");
  if (busInput) {
    try {
      const snap = await getDoc(doc(db, "settings", "busNotice"));
      if (snap.exists()) busInput.value = snap.data().notice || "";
    } catch {}
  }
  const calInput = document.getElementById("calendarExtrasInput");
  if (calInput) {
    try {
      const snap = await getDoc(doc(db, "settings", "calendarExtras"));
      const events = snap.exists() ? (snap.data().events || []) : [];
      calInput.value = events
        .map(e => [e.date, e.type, e.title, e.note || ""].join(" | ").replace(/ \| $/, ""))
        .join("\n");
    } catch {}
  }
}

/* ── BUS ROUTE (old vs new road) ── */
const BUS_ROUTE_LABELS = { old: "Old road (in service)", new: "New road (shortcut)" };

function renderBusRouteBtn(active) {
  const btn = document.getElementById("busRouteToggleBtn");
  const status = document.getElementById("busRouteStatus");
  if (!btn) return;
  const isNew = active === "new";
  btn.textContent = isNew ? "🛣️ Route: NEW road" : "🛣️ Route: OLD road";
  btn.className = "btn-primary filter-toggle-btn " + (isNew ? "filter-off" : "filter-on");
  btn.dataset.active = active;
  if (status) status.textContent = `Live map currently draws & snaps to the ${BUS_ROUTE_LABELS[active] || active}. Tap to switch.`;
}

async function loadBusRouteStatus() {
  let active = "old";
  try {
    const snap = await getDoc(doc(db, "settings", "busRoute"));
    if (snap.exists() && snap.data().active) active = snap.data().active;
  } catch (_) {}
  renderBusRouteBtn(active);
}

window.toggleBusRoute = async function() {
  const btn = document.getElementById("busRouteToggleBtn");
  if (!btn) return;
  const next = (btn.dataset.active === "new") ? "old" : "new";
  if (!confirm(`Switch the live map's bus route to the ${BUS_ROUTE_LABELS[next]}?\n\nEveryone's map updates within ~1 minute.`)) return;
  btn.disabled = true;
  try {
    await setDoc(doc(db, "settings", "busRoute"), {
      active: next,
      updatedAt: serverTimestamp(),
      updatedBy: "admin",
      adminToken: sessionStorage.getItem("adminToken") || ""
    }, { merge: true });
    // Server-side live-snap route is flipped separately (one-time SQL) when the new road
    // physically opens — best-effort RPC call here in case it's wired up.
    try { Promise.resolve(getSupabase().rpc("set_active_bus_route", { p_route: next })).catch(() => {}); } catch (_) {}
    renderBusRouteBtn(next);
  } catch (_) {
    alert("Failed to switch route. Check your admin session.");
  } finally {
    btn.disabled = false;
  }
};
document.getElementById("busRouteToggleBtn")?.addEventListener("click", () => window.toggleBusRoute());

document.getElementById("saveBusNoticeBtn")?.addEventListener("click", async () => {
  const notice = document.getElementById("busNoticeInput").value.trim();
  try {
    await setDoc(doc(db, "settings", "busNotice"), {
      notice,
      updatedAt: serverTimestamp(),
      updatedBy: "admin",
      adminToken: sessionStorage.getItem("adminToken") || ""
    }, { merge: true });
    alert(notice ? "Bus notice saved." : "Bus notice cleared.");
  } catch (e) {
    alert("Save failed: " + (e.message || ""));
  }
});

document.getElementById("saveCalendarExtrasBtn")?.addEventListener("click", async () => {
  const lines = document.getElementById("calendarExtrasInput").value.split("\n").map(l => l.trim()).filter(Boolean);
  const events = [];
  for (const line of lines) {
    const [date, type, title, note] = line.split("|").map(p => p.trim());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) { alert(`Bad date in line: "${line}"\nUse YYYY-MM-DD | type | title | note`); return; }
    if (!title) { alert(`Missing title in line: "${line}"`); return; }
    events.push({
      date,
      type: CAL_TYPES.includes((type || "").toLowerCase()) ? type.toLowerCase() : "event",
      title: title.slice(0, 80),
      note: (note || "").slice(0, 200)
    });
  }
  try {
    await setDoc(doc(db, "settings", "calendarExtras"), {
      events,
      updatedAt: serverTimestamp(),
      updatedBy: "admin",
      adminToken: sessionStorage.getItem("adminToken") || ""
    });
    alert(`Saved ${events.length} calendar event${events.length === 1 ? "" : "s"}.`);
  } catch (e) {
    alert("Save failed: " + (e.message || ""));
  }
});

/* =====================================================================
   ADMIN DASHBOARD v2 — installs, feedback, LLM, feature adoption, device,
   peak activity, CSV export. All data from collections the app already
   writes; reads capped + shared 10-min cache (see CACHE_KEY).
   ===================================================================== */

const EST_INPUT_TOKENS = 3000; // rough per-call input estimate (prompt tier not logged)

// Free-tier reference limits — EDIT as provider plans change.
const PROVIDER_LIMITS = {
  groq:       { label: "Groq",                  rpd: 14400,  tpd: 500000 },
  gemini:     { label: "Gemini",                rpd: 1500,   tpd: 1000000 },
  cloudflare: { label: "Cloudflare Workers AI", rpd: 10000,  tpd: null },
  openrouter: { label: "OpenRouter (free)",     rpd: 1000,   tpd: null },
  zai:        { label: "Z.ai GLM",              rpd: null,   tpd: null }
};

/* ── small helpers ── */
function isToday(iso) {
  if (!iso) return false;
  const d = new Date(iso); if (isNaN(d)) return false;
  const n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}
function estTokensRow(rlen) { return EST_INPUT_TOKENS + Math.round((rlen || 0) / 4); }
function normProvider(p) {
  p = (p || "").toLowerCase();
  if (p.startsWith("zai") || p.includes("glm")) return "zai";
  if (p.startsWith("cf") || p.includes("cloudflare") || p.includes("@cf")) return "cloudflare";
  if (p.includes("groq")) return "groq";
  if (p.includes("gemini")) return "gemini";
  if (p.includes("openrouter") || p.includes("deepseek")) return "openrouter";
  return p || "unknown";
}
function hbarList(rows) {
  if (!rows.length) return `<div class="admin-empty">No data.</div>`;
  return `<div class="hbar-list">` + rows.map(r => {
    const m = r.max != null ? r.max : Math.max(1, ...rows.map(x => x.value || 0));
    const w = Math.min(100, Math.round(((r.value || 0) / Math.max(1, m)) * 100));
    return `<div class="hbar-row">
      <span class="hbar-name">${escHtml(r.name)}</span>
      <span class="hbar-track"><span class="hbar-fill" style="width:${w}%${r.color ? `;background:${r.color}` : ""}"></span></span>
      <span class="hbar-val">${typeof r.value === "number" ? r.value.toLocaleString() : escHtml(String(r.value))}</span>
    </div>`;
  }).join("") + `</div>`;
}

/* ── FETCHERS ── */
async function fetchInstalls() {
  try {
    const snap = await getDocs(query(collection(db, "pwa_installs"), limit(1000)));
    return snap.docs.map(d => d.data());
  } catch { return []; }
}
async function fetchFeedback() {
  try {
    const snap = await getDocs(query(collection(db, "feedback"), orderBy("createdAt", "desc"), limit(100)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch { return []; }
}
// Last read problem, surfaced in the UI instead of silently rendering "no data".
// RLS on ask_logs blocks anon SELECT by design (it holds the text students typed),
// so the dashboard reads the ask_logs_stats VIEW, which exposes only provider,
// latency, code, reply LENGTH and a salted device hash. If that view is missing,
// every Ask Campus panel used to just say "no calls logged yet" — indistinguishable
// from a quiet day. See supabase/ask_logs_setup.sql.
let askLogsError = null;
async function fetchAskLogs() {
  askLogsError = null;
  try {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("ask_logs_stats")
      .select("provider,latency_ms,code,reply_len,device_hash,created_at")
      .order("created_at", { ascending: false })
      .limit(2000);
    if (error) throw error;
    if (!data || !data.length) {
      // Distinguish "genuinely empty" from "view missing / not readable" by
      // checking whether the raw table accepts a head-count at all.
      askLogsError = "The ask_logs_stats view returned no rows. If students have been using Ask Campus, run supabase/ask_logs_setup.sql in the Supabase SQL editor — RLS is likely still blocking reads.";
      return [];
    }
    return data.map(r => ({
      provider: normProvider(r.provider),
      latency_ms: r.latency_ms || 0,
      code: r.code || "",
      rlen: r.reply_len || 0,
      device: r.device_hash || "",
      created_at: r.created_at
    }));
  } catch (e) {
    askLogsError = `Could not read ask_logs_stats (${e?.message || e}). Run supabase/ask_logs_setup.sql in the Supabase SQL editor to create the view and its grants.`;
    return [];
  }
}
// Unique askers = distinct salted device hashes. Rows logged before the
// device_hash column existed have none, so they're excluded and reported.
function askUniqueDevices(askLogs, filterFn) {
  const rows = (askLogs || []).filter(l => (filterFn ? filterFn(l) : true) && l.device);
  return new Set(rows.map(l => l.device)).size;
}
async function supaCount(table) {
  try {
    const supabase = getSupabase();
    const { count, error } = await supabase.from(table).select("id", { count: "exact", head: true });
    if (error) throw error;
    return count || 0;
  } catch { return null; }
}
async function fetchFeatureCounts() {
  const [meetups, cabPools] = await Promise.all([supaCount("meetups"), supaCount("cab_pools")]);
  return { meetups, cabPools };
}

/* ── APP INSTALLS ── */
function renderInstalls(installs, daily7) {
  const el = document.getElementById("installsPanel");
  if (!el) return;
  installs = installs || [];
  if (!installs.length) { el.innerHTML = `<div class="admin-empty">No installs recorded yet.</div>`; return; }

  const total = installs.length;
  const plat = { ios: 0, android: 0, desktop: 0 };
  const src = {};
  installs.forEach(i => {
    const p = (i.platform || "").toLowerCase();
    if (plat[p] != null) plat[p]++;
    const s = i.source || "unknown"; src[s] = (src[s] || 0) + 1;
  });

  // Last 14 days from installedAt (Firestore Timestamp → seconds)
  const days = [];
  for (let k = 13; k >= 0; k--) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - k); days.push(d.getTime()); }
  const dayCounts = days.map(() => 0);
  installs.forEach(i => {
    const sec = i.installedAt?.seconds || i.installedAt?._seconds;
    if (!sec) return;
    const t = sec * 1000;
    for (let idx = 0; idx < days.length; idx++) { if (t >= days[idx] && t < days[idx] + 86400000) { dayCounts[idx]++; break; } }
  });
  const maxDay = Math.max(1, ...dayCounts);

  const visits7 = (daily7 || []).reduce((s, d) => s + (d.visits || 0), 0);
  const ratePct = visits7 ? Math.round(total / visits7 * 100) : null;

  const platRows = [
    { name: "🍎 iOS", value: plat.ios }, { name: "🤖 Android", value: plat.android }, { name: "🖥️ Desktop", value: plat.desktop }
  ].sort((a, b) => b.value - a.value).map(r => ({ ...r, max: total }));
  const srcRows = Object.entries(src).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ name: k, value: v, max: total }));

  el.innerHTML = `
    <div class="mini-cards">
      <div class="mini-card"><div class="mini-card-value">${total.toLocaleString()}</div><div class="mini-card-label">Total installs</div></div>
      <div class="mini-card"><div class="mini-card-value">${dayCounts[dayCounts.length - 1].toLocaleString()}</div><div class="mini-card-label">Installed today</div></div>
      <div class="mini-card"><div class="mini-card-value">${dayCounts.reduce((s, c) => s + c, 0).toLocaleString()}</div><div class="mini-card-label">Last 14 days</div></div>
      <div class="mini-card"><div class="mini-card-value">${ratePct != null ? ratePct + "%" : "–"}</div><div class="mini-card-label">Install / 7-day visits</div></div>
    </div>
    <div style="font-size:12px;color:var(--text2);font-weight:600;margin:4px 0 6px">By platform</div>
    ${hbarList(platRows)}
    <div style="font-size:12px;color:var(--text2);font-weight:600;margin:14px 0 6px">By source</div>
    ${hbarList(srcRows)}
    <div style="font-size:12px;color:var(--text2);font-weight:600;margin:14px 0 6px">Installs — last 14 days</div>
    <div class="hour-chart">${dayCounts.map(c => `<div class="hour-bar" style="height:${Math.round(c / maxDay * 86)}px" title="${c} install(s)"></div>`).join("")}</div>
  `;
}

/* ── DEVICE & BROWSER MIX ── */
function uaBrowser(ua) {
  ua = ua || "";
  if (/edg/i.test(ua)) return "Edge";
  if (/(crios|chrome)/i.test(ua)) return "Chrome";
  if (/firefox|fxios/i.test(ua)) return "Firefox";
  if (/safari/i.test(ua)) return "Safari";
  if (/samsungbrowser/i.test(ua)) return "Samsung Internet";
  return "Other";
}
function uaOS(ua) {
  ua = ua || "";
  if (/iphone|ipad|ipod/i.test(ua)) return "iOS";
  if (/android/i.test(ua)) return "Android";
  if (/windows/i.test(ua)) return "Windows";
  if (/mac os|macintosh/i.test(ua)) return "macOS";
  if (/linux/i.test(ua)) return "Linux";
  return "Other";
}
function renderDevice(installs) {
  const el = document.getElementById("devicePanel");
  if (!el) return;
  installs = installs || [];
  if (!installs.length) { el.innerHTML = `<div class="admin-empty">No device data yet.</div>`; return; }
  const br = {}, os = {};
  installs.forEach(i => { const b = uaBrowser(i.userAgent); br[b] = (br[b] || 0) + 1; const o = uaOS(i.userAgent); os[o] = (os[o] || 0) + 1; });
  const brRows = Object.entries(br).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ name: k, value: v, max: installs.length }));
  const osRows = Object.entries(os).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ name: k, value: v, max: installs.length }));
  el.innerHTML = `
    <div style="font-size:12px;color:var(--text2);font-weight:600;margin:0 0 6px">Browser</div>${hbarList(brRows)}
    <div style="font-size:12px;color:var(--text2);font-weight:600;margin:14px 0 6px">Operating system</div>${hbarList(osRows)}
    <div class="panel-note">Parsed from install user-agents (${installs.length} device${installs.length !== 1 ? "s" : ""}).</div>
  `;
}

/* ── ASK CAMPUS / LLM ── */
function renderLLM(askLogs) {
  const el = document.getElementById("llmPanel");
  if (!el) return;
  askLogs = askLogs || [];
  if (!askLogs.length) {
    el.innerHTML = askLogsError
      ? `<div class="admin-empty">⚠️ ${escapeHtml(askLogsError)}</div>`
      : `<div class="admin-empty">No Ask Campus calls logged yet.</div>`;
    return;
  }

  const todayRows = askLogs.filter(l => isToday(l.created_at));
  const n = askLogs.length;
  const okCt = askLogs.filter(l => l.code === "ok").length;
  const blockedCt = askLogs.filter(l => l.code === "blocked").length;
  const otherCt = n - okCt - blockedCt;
  const avgLatency = Math.round(askLogs.reduce((s, l) => s + (l.latency_ms || 0), 0) / n);

  // Provider mix
  const byProv = {};
  askLogs.forEach(l => {
    const p = l.provider || "unknown";
    (byProv[p] = byProv[p] || { calls: 0, lat: 0, tok: 0, todayCalls: 0, todayTok: 0 });
    byProv[p].calls++; byProv[p].lat += l.latency_ms || 0; byProv[p].tok += estTokensRow(l.rlen);
    if (isToday(l.created_at)) { byProv[p].todayCalls++; byProv[p].todayTok += estTokensRow(l.rlen); }
  });
  const provRows = Object.entries(byProv).sort((a, b) => b[1].calls - a[1].calls);

  const provTable = `
    <table class="admin-table"><thead><tr><th>Provider</th><th>Calls (7d)</th><th>%</th><th>Avg ms</th><th>Est. tokens</th></tr></thead>
    <tbody>${provRows.map(([p, v]) => `
      <tr><td>${escHtml(PROVIDER_LIMITS[p]?.label || p)}</td>
      <td>${v.calls.toLocaleString()}</td>
      <td>${Math.round(v.calls / n * 100)}%</td>
      <td>${Math.round(v.lat / v.calls)}</td>
      <td>${v.tok.toLocaleString()}</td></tr>`).join("")}</tbody></table>`;

  // Limits (requests today vs RPD = accurate; est tokens today vs TPD = approx)
  const barClass = pct => pct >= 80 ? "danger" : pct >= 50 ? "warn" : "ok";
  const limitItems = Object.keys(PROVIDER_LIMITS).map(p => {
    const lim = PROVIDER_LIMITS[p]; const v = byProv[p] || { todayCalls: 0, todayTok: 0 };
    const rpdPct = lim.rpd ? Math.min(100, Math.round(v.todayCalls / lim.rpd * 100)) : 0;
    const tpdPct = lim.tpd ? Math.min(100, Math.round(v.todayTok / lim.tpd * 100)) : 0;
    return `
      <div class="quota-item">
        <div class="quota-label"><span>${escHtml(lim.label)} — requests today</span><span>${v.todayCalls.toLocaleString()} / ${lim.rpd ? lim.rpd.toLocaleString() : "∞"}</span></div>
        <div class="quota-bar-bg"><div class="quota-bar-fill ${barClass(rpdPct)}" style="width:${rpdPct}%"></div></div>
        <div class="quota-label" style="margin-top:6px"><span>${escHtml(lim.label)} — est. tokens today ≈</span><span>${v.todayTok.toLocaleString()} / ${lim.tpd ? lim.tpd.toLocaleString() : "n/a"}</span></div>
        <div class="quota-bar-bg"><div class="quota-bar-fill ${barClass(tpdPct)}" style="width:${tpdPct}%"></div></div>
      </div>`;
  }).join("");

  el.innerHTML = `
    <div class="mini-cards">
      <div class="mini-card"><div class="mini-card-value">${todayRows.length.toLocaleString()}</div><div class="mini-card-label">Calls today</div></div>
      <div class="mini-card"><div class="mini-card-value">${n.toLocaleString()}</div><div class="mini-card-label">Calls (last ${Math.min(7, 7)}d, ≤2k)</div></div>
      <div class="mini-card"><div class="mini-card-value">${avgLatency.toLocaleString()}ms</div><div class="mini-card-label">Avg latency</div></div>
      <div class="mini-card"><div class="mini-card-value">${Math.round(okCt / n * 100)}%</div><div class="mini-card-label">Success</div></div>
      <div class="mini-card"><div class="mini-card-value">${Math.round(blockedCt / n * 100)}%</div><div class="mini-card-label">Blocked</div></div>
      <div class="mini-card"><div class="mini-card-value">${Math.round(otherCt / n * 100)}%</div><div class="mini-card-label">Failover/other</div></div>
    </div>
    <div style="font-size:12px;color:var(--text2);font-weight:600;margin:4px 0 6px">Provider mix</div>
    <div style="overflow-x:auto">${provTable}</div>
    <div style="font-size:12px;color:var(--text2);font-weight:600;margin:16px 0 6px">Usage vs free-tier limits (today)</div>
    <div class="quota-grid">${limitItems}</div>
    <div class="panel-note">Request-vs-RPD bars are exact (counted from <code>ask_logs</code>). Token bars are <strong>≈ estimated</strong> — no per-call token logging yet, and logged replies are truncated, so token totals are a floor estimate.</div>
  `;
}

/* ── PEAK ACTIVITY (hour of day) ── */
function renderPeak(askLogs) {
  const el = document.getElementById("peakPanel");
  if (!el) return;
  askLogs = (askLogs || []).filter(l => l.created_at);
  if (!askLogs.length) { el.innerHTML = `<div class="admin-empty">No timestamped activity yet.</div>`; return; }
  // day-of-week (0=Sun) × hour grid
  const grid = Array.from({ length: 7 }, () => new Array(24).fill(0));
  let max = 1, peakD = 0, peakH = 0;
  askLogs.forEach(l => {
    const d = new Date(l.created_at); if (isNaN(d)) return;
    const v = ++grid[d.getDay()][d.getHours()];
    if (v > max) { max = v; peakD = d.getDay(); peakH = d.getHours(); }
  });
  const dayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const header = `<div class="heat-corner"></div>` +
    Array.from({ length: 24 }, (_, h) => `<div class="heat-h">${h % 6 === 0 ? h : ""}</div>`).join("");
  const body = grid.map((row, di) =>
    `<div class="heat-rowlabel">${dayLabels[di]}</div>` +
    row.map((c, h) => {
      const a = c === 0 ? 0 : 0.18 + 0.82 * (c / max);
      return `<div class="heat-cell" title="${dayLabels[di]} ${h}:00 — ${c}" style="background:color-mix(in srgb, var(--accent) ${Math.round(a * 100)}%, var(--surface3))"></div>`;
    }).join("")
  ).join("");
  el.innerHTML = `
    <div class="heat-wrap"><div class="heat-grid">${header}${body}</div></div>
    <div class="panel-note">Busiest: <strong>${dayLabels[peakD]} ${peakH}:00</strong> (${max}). Day-of-week × hour, from the last ${askLogs.length} Ask Campus calls (extends to all features over time).</div>
  `;
}

/* ── FEATURE ADOPTION ── */
function renderFeatureAdoption(featureCounts, overview, communities, askLogs) {
  const el = document.getElementById("featureAdoption");
  if (!el) return;
  featureCounts = featureCounts || {};
  const rows = [
    { name: "🏘️ Communities", value: communities?.length || overview?.communities || 0 },
    { name: "📝 Posts", value: overview?.posts || 0 },
    { name: "🗨️ Comments", value: overview?.comments || 0 },
    { name: "💬 Direct messages", value: overview?.messages || 0 },
    { name: "🤖 Ask Campus (7d)", value: (askLogs || []).length },
    { name: "🤝 Meetups", value: featureCounts.meetups ?? 0 },
    { name: "🚕 Cab pools", value: featureCounts.cabPools ?? 0 },
    { name: "💛 Feedback", value: overview?.feedback || 0 }
  ].sort((a, b) => (b.value || 0) - (a.value || 0));
  el.innerHTML = hbarList(rows) +
    `<div class="panel-note">Counts reflect all-time totals (communities/posts/comments/DMs from analytics; meetups/cab pools live from Supabase).</div>`;
}

/* ── FEEDBACK ── */
function renderFeedback(feedback) {
  const el = document.getElementById("feedbackPanel");
  if (!el) return;
  feedback = feedback || [];
  if (!feedback.length) { el.innerHTML = `<div class="admin-empty">No feedback yet.</div>`; return; }

  const n = feedback.length;
  const avg = (feedback.reduce((s, f) => s + (f.rating || 0), 0) / n);
  const dist = [0, 0, 0, 0, 0]; // index 0 = 1★
  const cats = {};
  feedback.forEach(f => {
    const r = Math.min(5, Math.max(1, f.rating || 0)); if (r) dist[r - 1]++;
    const c = f.category || "other"; cats[c] = (cats[c] || 0) + 1;
  });
  const maxD = Math.max(1, ...dist);
  const distHtml = [5, 4, 3, 2, 1].map(star => {
    const c = dist[star - 1];
    return `<div class="fb-dist-row"><span class="fb-dist-star">${star}★</span>
      <span class="quota-bar-bg"><span class="quota-bar-fill ok" style="width:${Math.round(c / maxD * 100)}%"></span></span>
      <span style="text-align:right;color:var(--text2)">${c}</span></div>`;
  }).join("");
  const catLabel = { bug: "🐞 Bug", idea: "💡 Idea", praise: "💛 Praise", other: "💬 Other" };
  const catHtml = Object.entries(cats).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `<span class="fb-cat-badge">${escHtml(catLabel[k] || k)} · ${v}</span>`).join(" ");

  const recent = feedback.slice(0, 30).map(f => {
    const ago = f.createdAt?.seconds ? timeAgo({ seconds: f.createdAt.seconds }) : "–";
    const stars = "★".repeat(Math.min(5, f.rating || 0)) + "☆".repeat(Math.max(0, 5 - (f.rating || 0)));
    return `<div class="fb-comment-item" id="fb-${f.id}">
      <div class="fb-comment-head">
        <span class="fb-dist-star">${stars}</span>
        <span class="fb-cat-badge">${escHtml(catLabel[f.category] || f.category || "other")}</span>
        <span>${escHtml(f.nickname || "anon")}</span><span>· ${ago}</span>
        <button class="btn-unblock" style="margin-left:auto" onclick="dismissFeedback('${f.id}')">Dismiss</button>
      </div>
      ${f.message ? `<div class="fb-comment-text">${escHtml(f.message)}</div>` : `<div class="fb-comment-text" style="color:var(--text2);font-style:italic">No comment</div>`}
    </div>`;
  }).join("");

  el.innerHTML = `
    <div class="mini-cards">
      <div class="mini-card"><div class="mini-card-value">${avg.toFixed(1)} ★</div><div class="mini-card-label">Avg rating</div></div>
      <div class="mini-card"><div class="mini-card-value">${n.toLocaleString()}</div><div class="mini-card-label">Total feedback</div></div>
    </div>
    <div style="display:flex;gap:24px;flex-wrap:wrap;margin-bottom:14px">
      <div style="flex:1;min-width:200px"><div style="font-size:12px;color:var(--text2);font-weight:600;margin-bottom:6px">Rating distribution</div>${distHtml}</div>
      <div style="flex:1;min-width:160px"><div style="font-size:12px;color:var(--text2);font-weight:600;margin-bottom:6px">By category</div><div style="display:flex;flex-wrap:wrap;gap:6px">${catHtml}</div></div>
    </div>
    <div style="font-size:12px;color:var(--text2);font-weight:600;margin-bottom:6px">Recent comments</div>
    ${recent}
  `;
}
window.dismissFeedback = async function(id) {
  if (!confirm("Dismiss (delete) this feedback?")) return;
  try {
    await deleteDoc(doc(db, "feedback", id));
    document.getElementById("fb-" + id)?.remove();
    sessionStorage.removeItem(CACHE_KEY);
  } catch { alert("Failed to dismiss. Try again."); }
};

/* ── CSV EXPORT ── */
function toCSV(rows, headers) {
  const esc = v => `"${String(v ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
  const lines = [headers.map(esc).join(",")];
  rows.forEach(r => lines.push(headers.map(h => esc(r[h])).join(",")));
  return lines.join("\r\n");
}
function downloadCSV(filename, csv) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 200);
}
function wireExports(data) {
  const fbBtn = document.getElementById("exportFeedbackBtn");
  const askBtn = document.getElementById("exportAskBtn");
  if (fbBtn) fbBtn.onclick = () => {
    const rows = (data.feedback || []).map(f => ({
      rating: f.rating || "", category: f.category || "", message: f.message || "",
      nickname: f.nickname || "", page: f.page || "",
      date: f.createdAt?.seconds ? new Date(f.createdAt.seconds * 1000).toISOString() : ""
    }));
    if (!rows.length) { alert("No feedback to export."); return; }
    downloadCSV("feedback.csv", toCSV(rows, ["date", "rating", "category", "message", "nickname", "page"]));
  };
  if (askBtn) askBtn.onclick = () => {
    const rows = (data.askLogs || []).map(l => ({
      created_at: l.created_at || "", provider: l.provider || "", code: l.code || "",
      latency_ms: l.latency_ms || 0, reply_len: l.rlen || 0, est_tokens: estTokensRow(l.rlen)
    }));
    if (!rows.length) { alert("No Ask logs to export."); return; }
    downloadCSV("ask_logs.csv", toCSV(rows, ["created_at", "provider", "code", "latency_ms", "reply_len", "est_tokens"]));
  };
}

/* =====================================================================
   ADMIN ANALYTICS v3 — feature usage, engagement/retention, growth,
   funnel, search, moderation health, notifications. Historical panels
   reconstruct from existing timestamps; usage/search/retention accrue
   forward. All reads capped + shared 10-min cache.
   ===================================================================== */

/* ── date / series helpers ── */
function dayKeysBack(n) {
  const out = [], t = new Date();
  for (let i = n - 1; i >= 0; i--) { const d = new Date(t); d.setDate(t.getDate() - i); out.push(d.toISOString().slice(0, 10)); }
  return out;
}
function tsToDate(ts) {
  if (!ts) return null;
  if (ts.seconds) return new Date(ts.seconds * 1000);
  if (ts._seconds) return new Date(ts._seconds * 1000);
  if (typeof ts.toDate === "function") return ts.toDate();
  if (typeof ts === "number") return new Date(ts > 1e12 ? ts : ts * 1000);
  if (typeof ts === "string") { const d = new Date(ts); return isNaN(d) ? null : d; }
  return null;
}
function bucketByDay(records, getTs, keys) {
  const map = {}; keys.forEach(k => (map[k] = 0));
  (records || []).forEach(r => {
    const d = tsToDate(getTs(r)); if (!d) return;
    const k = d.toISOString().slice(0, 10);
    if (k in map) map[k]++;
  });
  return keys.map(k => map[k]);
}
function sparkBars(values) {
  const max = Math.max(1, ...values);
  return `<div class="spark">${values.map(v => `<div class="spark-bar" style="height:${Math.round((v / max) * 32) + 2}px" title="${v}"></div>`).join("")}</div>`;
}
function trendInfo(cur, prev) {
  if (!prev && !cur) return { txt: "–", cls: "trend-flat" };
  if (!prev) return { txt: "▲ new", cls: "trend-up" };
  const pct = Math.round((cur - prev) / prev * 100);
  if (pct > 0) return { txt: `▲ ${pct}%`, cls: "trend-up" };
  if (pct < 0) return { txt: `▼ ${Math.abs(pct)}%`, cls: "trend-down" };
  return { txt: "0%", cls: "trend-flat" };
}
const sum = arr => (arr || []).reduce((s, x) => s + (x || 0), 0);

/* ── fetchers ── */
async function fetchDailyN(n) {
  const days = dayKeysBack(n);
  try {
    const snaps = await Promise.all(days.map(k => getDoc(doc(db, "analytics", k))));
    return snaps.map((s, i) => ({ date: days[i], ...(s.exists() ? s.data() : {}) }));
  } catch { return days.map(k => ({ date: k })); }
}
async function fetchUsageStats() {
  const days = dayKeysBack(14);
  try {
    const [allSnap, ...daySnaps] = await Promise.all([
      getDoc(doc(db, "usageStats", "all")),
      ...days.map(k => getDoc(doc(db, "usageStats", k)))
    ]);
    return {
      all: allSnap.exists() ? allSnap.data() : {},
      daily: daySnaps.map((s, i) => ({ date: days[i], ...(s.exists() ? s.data() : {}) }))
    };
  } catch { return { all: {}, daily: [] }; }
}
async function fetchSearchStats() {
  const days = dayKeysBack(7);
  try {
    const snaps = await Promise.all(days.map(k => getDoc(doc(db, "searchStats", k))));
    return snaps.map((s, i) => ({ date: days[i], ...(s.exists() ? s.data() : {}) }));
  } catch { return []; }
}
async function fetchFeedHistory() {
  try {
    const snap = await getDocs(query(collection(db, "feedPosts"), orderBy("createdAt", "desc"), limit(1000)));
    return snap.docs.map(d => d.data()?.createdAt).filter(Boolean);
  } catch { return []; }
}

/* ── MOST USED FEATURES ── */
function renderMostUsed(usage, daily7, featureCounts, overview, feedHistory, installs, askLogs) {
  const el = document.getElementById("mostUsedPanel");
  if (!el) return;
  usage = usage || { all: {}, daily: [] };
  const keys = Object.keys(FEATURE_KEYS);
  const daily = usage.daily || [];
  const last7 = daily.slice(-7), prior7 = daily.slice(-14, -7), todayRow = daily[daily.length - 1] || {};

  const rows = keys.map(k => {
    const allTime = usage.all?.[k] || 0;
    const d7 = sum(last7.map(d => d[k]));
    const dPrev = sum(prior7.map(d => d[k]));
    const today = todayRow[k] || 0;
    const reachToday = todayRow[`u_${k}`] || 0;
    return { key: k, ...FEATURE_KEYS[k], allTime, d7, dPrev, today, reachToday, trend: trendInfo(d7, dPrev) };
  });
  const totalAll = sum(rows.map(r => r.allTime));
  const total7 = sum(rows.map(r => r.d7)) || 1;

  if (totalAll === 0) {
    el.innerHTML = `<div class="admin-empty">No feature opens recorded yet. Tracking just went live — this fills in as students open Bus Tracker, Marketplace, etc. (See "Content Created" below for historical activity.)</div>`;
    return;
  }

  rows.sort((a, b) => b.d7 - a.d7 || b.allTime - a.allTime);
  const visits7 = sum((daily7 || []).map(d => d.visits));
  const opens7 = sum(rows.map(r => r.d7));
  const top = rows[0];
  const reachLeader = [...rows].sort((a, b) => b.reachToday - a.reachToday)[0];
  const climbers = rows.filter(r => r.dPrev > 0).map(r => ({ ...r, pct: (r.d7 - r.dPrev) / r.dPrev }));
  const rising = climbers.sort((a, b) => b.pct - a.pct)[0];
  const quiet = [...rows].sort((a, b) => a.d7 - b.d7)[0];

  const tbl = `
    <table class="admin-table"><thead><tr><th>Feature</th><th>Opens 7d</th><th>Share</th><th>Reach today</th><th>All-time</th><th>Trend</th></tr></thead>
    <tbody>${rows.map(r => `
      <tr>
        <td>${r.emoji} ${escHtml(r.label)}</td>
        <td><span class="hbar-track" style="display:inline-block;width:70px;vertical-align:middle"><span class="hbar-fill" style="width:${Math.round(r.d7 / (rows[0].d7 || 1) * 100)}%"></span></span> ${r.d7.toLocaleString()}</td>
        <td>${Math.round(r.d7 / total7 * 100)}%</td>
        <td>${r.reachToday.toLocaleString()}</td>
        <td>${r.allTime.toLocaleString()}</td>
        <td class="${r.trend.cls}">${r.trend.txt}</td>
      </tr>`).join("")}</tbody></table>`;

  el.innerHTML = `
    <div class="mini-cards">
      <div class="mini-card"><div class="mini-card-value">${totalAll.toLocaleString()}</div><div class="mini-card-label">Total opens (all-time)</div></div>
      <div class="mini-card"><div class="mini-card-value">${opens7.toLocaleString()}</div><div class="mini-card-label">Opens (7 days)</div></div>
      <div class="mini-card"><div class="mini-card-value">${top.emoji} ${escHtml(top.label)}</div><div class="mini-card-label">Most opened (7d)</div></div>
      <div class="mini-card"><div class="mini-card-value">${visits7 ? Math.round(opens7 / visits7 * 10) / 10 : "–"}</div><div class="mini-card-label">Opens / visit (stickiness)</div></div>
    </div>
    <div style="overflow-x:auto">${tbl}</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px">
      ${rising && rising.pct > 0 ? `<span class="fb-cat-badge">📈 Rising: ${rising.emoji} ${escHtml(rising.label)} (${rising.trend.txt})</span>` : ""}
      <span class="fb-cat-badge">💤 Needs love: ${quiet.emoji} ${escHtml(quiet.label)} (${quiet.d7} opens)</span>
      <span class="fb-cat-badge">🎯 Widest reach today: ${reachLeader.emoji} ${escHtml(reachLeader.label)} (${reachLeader.reachToday})</span>
    </div>
    <div class="panel-note">Opens = how often a feature is opened (debounced). Reach = unique students that day. Earlier-day history for passive features lives in "Content Created"; opens accrue from go-live.</div>
  `;
}

/* ── ENGAGEMENT & RETENTION ── */
function renderEngagement(daily30, usage) {
  const el = document.getElementById("engagementPanel");
  if (!el) return;
  daily30 = daily30 || [];
  const visits = daily30.map(d => d.visits || 0);
  const dau = visits[visits.length - 1] || 0;
  const wau = sum(visits.slice(-7));
  const mau = sum(visits);
  // NOT DAU/MAU: `mau` is 30 days of daily visit counts summed, so it counts a
  // returning device once per day it shows up. Dividing people by visit-events
  // always yields a misleadingly tiny %. Compare today against a typical day
  // instead — same units on both sides. A true DAU/MAU needs a unique-device
  // rollup over the window, which we don't store.
  const avgDay = visits.length ? mau / visits.length : 0;
  const vsAvg = avgDay ? Math.round(dau / avgDay * 100) : 0;
  const ud = (usage?.daily || []).slice(-7);
  const newD = sum(ud.map(d => d.newDevices));
  const retD = sum(ud.map(d => d.returningDevices));
  const newPct = (newD + retD) ? Math.round(newD / (newD + retD) * 100) : 0;

  el.innerHTML = `
    <div class="mini-cards">
      <div class="mini-card"><div class="mini-card-value">${dau.toLocaleString()}</div><div class="mini-card-label">DAU (today)</div></div>
      <div class="mini-card"><div class="mini-card-value">${wau.toLocaleString()}</div><div class="mini-card-label">WAU (7d visits)</div></div>
      <div class="mini-card"><div class="mini-card-value">${mau.toLocaleString()}</div><div class="mini-card-label">MAU (30d visits)</div></div>
      <div class="mini-card"><div class="mini-card-value">${vsAvg}%</div><div class="mini-card-label">Today vs 30d avg day</div></div>
      <div class="mini-card"><div class="mini-card-value">${newD.toLocaleString()}</div><div class="mini-card-label">New (7d)</div></div>
      <div class="mini-card"><div class="mini-card-value">${retD.toLocaleString()}</div><div class="mini-card-label">Returning (7d)</div></div>
    </div>
    <div class="hbar-list"><div class="hbar-row"><span class="hbar-name">New vs returning</span>
      <span class="hbar-track"><span class="hbar-fill" style="width:${newPct}%;background:#6b93c4"></span></span>
      <span class="hbar-val">${newPct}% new</span></div></div>
    <div class="panel-note">WAU/MAU are summed daily-visit counts (per-device once/day) — visit volume, not unique students, so a real DAU/MAU can't be derived from them. "Today vs 30d avg day" compares today's visits against a typical day in the window. New vs returning tracked from go-live.</div>
  `;
}

/* ── CAMPUS WORLD ── (anonymous world_* daily counters; each key counts at most once per game visit) */
function renderCampusWorld(daily30, feedback) {
  const el = document.getElementById("campusWorldPanel");
  if (!el) return;
  daily30 = daily30 || [];
  const col = k => daily30.map(d => d[k] || 0);
  const tot = (k, days = 30) => sum(col(k).slice(-days));
  const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
  const opens = tot("world_open"), opens7 = tot("world_open", 7), today = col("world_open").slice(-1)[0] || 0;
  const play2m = tot("world_play2m"), likes = tot("world_like"), dislikes = tot("world_dislike");
  const installs = tot("world_install");
  const card = (v, l) => `<div class="mini-card"><div class="mini-card-value">${v}</div><div class="mini-card-label">${l}</div></div>`;
  const bars = (rows, color) => {
    const max = Math.max(1, ...rows.map(r => r[1]));
    return `<div class="hbar-list">${rows.map(([name, v]) => `<div class="hbar-row"><span class="hbar-name">${escHtml(name)}</span><span class="hbar-track"><span class="hbar-fill" style="width:${Math.round(v / max * 100)}%;background:${color}"></span></span><span class="hbar-val">${v.toLocaleString()}</span></div>`).join("")}</div>`;
  };
  const time = [["Under 2 min", tot("world_t_lt2")], ["2–10 min", tot("world_t_2_10")], ["10–30 min", tot("world_t_10_30")], ["30+ min", tot("world_t_30p")]];
  const feats = [["Drove a car/bus", "world_f_drive"], ["Rode a bike/scooter", "world_f_ride"], ["Took the shuttle", "world_f_shuttle"], ["Paraglided", "world_f_fly"],
    ["Flew the drone", "world_f_drone"], ["Rafted/kayaked", "world_f_raft"], ["Swam", "world_f_swim"], ["Played with the dog", "world_f_dog"], ["Did a job", "world_f_job"],
    ["Raced", "world_f_race"], ["Played sports", "world_f_sport"], ["Photo mode", "world_f_photo"], ["Opened the map", "world_f_map"], ["Went inside a building", "world_f_interior"]]
    .map(([n, k]) => [n, tot(k)]).sort((a, b) => b[1] - a[1]);
  const devices = [["Phone", tot("world_dev_mobile")], ["Desktop", tot("world_dev_desktop")]];
  const tiers = ["low", "medium", "high", "ultra"].map(t => [t[0].toUpperCase() + t.slice(1), tot("world_tier_" + t)]);
  const trend = ["world_open", "world_play2m", "world_like", "world_install"].map(k => {
    const vals = col(k), w = trendInfo(sum(vals.slice(-7)), sum(vals.slice(-14, -7)));
    const name = { world_open: "Game opens", world_play2m: "Played 2+ min", world_like: "👍 likes", world_install: "App installs" }[k];
    return `<div class="spark-row"><span class="spark-name">${name}</span>${sparkBars(vals)}<span class="spark-meta">${sum(vals.slice(-7)).toLocaleString()} <span class="${w.cls}">${w.txt}</span></span></div>`;
  }).join("");
  const notes = (feedback || []).filter(f => f.category === "campus-world").slice(0, 12);
  const notesHtml = notes.length
    ? `<div class="hbar-list">${notes.map(f => `<div class="panel-note">👎 ${escHtml(f.message || "")}</div>`).join("")}</div>`
    : `<div class="panel-note">No improvement notes yet.</div>`;
  el.innerHTML = `
    <div class="mini-cards">
      ${card(today.toLocaleString(), "Opens today")}${card(opens7.toLocaleString(), "Opens (7d)")}${card(opens.toLocaleString(), "Opens (30d)")}
      ${card(pct(play2m, opens) + "%", "Stayed 2+ min")}${card((likes + dislikes) ? pct(likes, likes + dislikes) + "%" : "—", "Liked it (👍 of answers)")}${card(installs.toLocaleString(), "Installed the app (30d)")}
    </div>
    ${trend}
    <div class="admin-section-title" style="font-size:13px;margin-top:14px">Time played (30d)</div>${bars(time, "#6b93c4")}
    <div class="admin-section-title" style="font-size:13px;margin-top:14px">What players did (30d)</div>${bars(feats, "#8fbf7f")}
    <div class="admin-section-title" style="font-size:13px;margin-top:14px">Devices &amp; graphics (30d)</div>${bars(devices.concat(tiers), "#c9a44d")}
    <div class="admin-section-title" style="font-size:13px;margin-top:14px">What should we improve? (latest, anonymous)</div>${notesHtml}
    <div class="panel-note">Anonymous by design: each game visit adds at most 1 to each counter — no names, device IDs, locations or sessions are stored, so these are visit counts, not unique players. Feedback answers: ${likes} 👍 · ${dislikes} 👎.</div>
  `;
}

/* ── CAMPUS WORLD LIVE ── (P5-C4: /api/world/admin/* — the site worker checks this admin token) */
const worldAdminFetch = (path, opts = {}) => fetch("/api/world/admin/" + path, { ...opts, headers: { ...(opts.headers || {}), "Authorization": `Bearer ${sessionStorage.getItem("adminToken") || ""}`, "content-type": "application/json" } }).then(r => r.json().catch(() => ({ ok: false })));
let worldLiveTimer = null;
async function loadWorldLive() {
  const el = document.getElementById("worldLivePanel");
  if (!el) return;
  const d = await worldAdminFetch("overview").catch(() => ({ ok: false }));
  if (!d.ok) { el.innerHTML = `<div class="admin-empty">${d.code === "not_configured" ? "The world admin secret is not set yet (WORLD_ADMIN_TOKEN)." : "Live data unavailable."}</div>`; return; }
  const card = (v, l) => `<div class="mini-card"><div class="mini-card-value">${escHtml(v)}</div><div class="mini-card-label">${l}</div></div>`;
  const t = at => new Date(at).toLocaleString("en-IN", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" });
  const act = (shard, pid, name) => `<button type="button" data-wact="kick" data-shard="${escHtml(shard)}" data-pid="${escHtml(pid)}" data-name="${escHtml(name)}">Kick</button> <button type="button" data-wact="ban" data-shard="${escHtml(shard)}" data-pid="${escHtml(pid)}" data-name="${escHtml(name)}">Ban 24 h</button>`;
  const players = d.rooms.flatMap(r => r.players.map(p => ({ ...p, shard: r.shard })));
  const playersHtml = players.length ? players.map(p => `<div class="panel-note">◆ <b>${escHtml(p.name || "?")}</b> <small>${escHtml(p.shard)} · ${escHtml(p.pid.slice(0, 8))}${p.muted ? " · muted" : ""}</small> ${act(p.shard, p.pid, p.name)}</div>`).join("") : '<div class="panel-note">Nobody is online right now.</div>';
  const reportsHtml = d.reports.length ? d.reports.map(r => `<div class="panel-note">⚑ <b>${escHtml(r.name || "?")}</b> — ${escHtml(r.reason)} <small>${t(r.at)} · ${escHtml(r.shard)}</small>${r.chat.length ? '<br>' + r.chat.map(l => `<small>“${escHtml(l.text)}”</small>`).join("<br>") : ""}<br>${act(r.shard, r.target, r.name)}</div>`).join("") : '<div class="panel-note">No player reports in the last 7 days.</div>';
  el.innerHTML = `
    <div class="mini-cards">${card(String(d.online), "Online now")}${card(String(d.rooms.length), "Rooms")}${card(["Full", "Voice: party only", "No voice", "Relay 4 Hz", "Offline"][d.level] || "—", "Free-tier level")}</div>
    <div class="admin-section-title" style="font-size:13px;margin-top:14px">In the game now</div>${playersHtml}
    <div class="admin-section-title" style="font-size:13px;margin-top:14px">Player reports (7 days, newest first)</div>${reportsHtml}
    <div class="panel-note">Players are anonymous (a per-visit id). Kick removes them now; a ban also blocks their connection fingerprint for 24 h. Reports keep only the reported player's last 10 lines.</div>`;
}
document.addEventListener("click", async e => {
  const b = e.target.closest?.("[data-wact]");
  if (b) {
    if (!confirm(`${b.dataset.wact === "ban" ? "Ban for 24 hours" : "Kick"}: ${b.dataset.name || "this player"}?`)) return;
    b.disabled = true;
    const r = await worldAdminFetch("act", { method: "POST", body: JSON.stringify({ shard: b.dataset.shard, pid: b.dataset.pid, op: b.dataset.wact, minutes: 1440 }) });
    alert(r.ok && r.done !== false ? "Done." : "Could not do that (the player may have left).");
    loadWorldLive();
  }
  if (e.target.id === "worldLiveRefresh") loadWorldLive();
});
clearInterval(worldLiveTimer); worldLiveTimer = setInterval(() => { if (!document.hidden && document.getElementById("worldLivePanel")) loadWorldLive(); }, 30e3);

/* ── GROWTH & TRENDS ── */
function renderGrowth(daily30, installs, usage, feedHistory) {
  const el = document.getElementById("growthPanel");
  if (!el) return;
  const keys30 = dayKeysBack(30);
  const series = {
    Visits:   daily30.map(d => d.visits || 0),
    Posts:    daily30.map(d => d.posts || 0),
    Comments: daily30.map(d => d.comments || 0),
    Installs: bucketByDay(installs, i => i.installedAt, keys30),
    "Posts (all communities)": bucketByDay((feedHistory || []).map(ts => ({ ts })), r => r.ts, keys30),
  };
  // Opens over the available (≤14) days, right-aligned into 30 slots
  const usageDaily = usage?.daily || [];
  const openSeriesShort = usageDaily.map(d => sum(Object.keys(FEATURE_KEYS).map(k => d[k] || 0)));
  series["Feature opens"] = new Array(30 - openSeriesShort.length).fill(0).concat(openSeriesShort).slice(-30);

  const rowsHtml = Object.entries(series).map(([name, vals]) => {
    const wow = trendInfo(sum(vals.slice(-7)), sum(vals.slice(-14, -7)));
    return `<div class="spark-row">
      <span class="spark-name">${escHtml(name)}</span>
      ${sparkBars(vals)}
      <span class="spark-meta">${sum(vals.slice(-7)).toLocaleString()} <span class="${wow.cls}">${wow.txt}</span></span>
    </div>`;
  }).join("");

  el.innerHTML = rowsHtml + `<div class="panel-note">30-day daily series. Visits/Posts/Comments & Installs are <strong>historical</strong> from existing data; feature-opens start at go-live (right-aligned). Right column = 7-day total + week-over-week.</div>`;
}

/* ── CONVERSION FUNNEL ── */
function renderFunnel(daily30, installs, usage, overview) {
  const el = document.getElementById("funnelPanel");
  if (!el) return;
  const visits30 = sum((daily30 || []).map(d => d.visits || 0));
  const installCount = (installs || []).length;
  const creators = (overview?.posts || 0); // proxy: total posts authored
  const ud = (usage?.daily || []).slice(-7);
  const repeat = sum(ud.map(d => d.returningDevices));
  const steps = [
    { label: "Visits (30d)", value: visits30 },
    { label: "App installs", value: installCount },
    { label: "Posts created (all-time)", value: creators },
    { label: "Returning students (7d)", value: repeat },
  ];
  const top = steps[0].value || 1;
  el.innerHTML = steps.map((s, i) => {
    const pct = Math.round(s.value / top * 100);
    const drop = i > 0 && steps[i - 1].value ? Math.round(s.value / steps[i - 1].value * 100) : 100;
    return `<div class="funnel-row">
      <div class="funnel-head"><b>${escHtml(s.label)}</b><span>${s.value.toLocaleString()}${i > 0 ? ` · ${drop}% of prev` : ""}</span></div>
      <div class="funnel-track"><div class="funnel-fill" style="width:${Math.max(3, pct)}%"></div></div>
    </div>`;
  }).join("") + `<div class="panel-note">Mixed time windows (labelled) — a directional funnel from existing data, not a strict same-cohort funnel.</div>`;
}

/* ── REFERRAL GROWTH (share sheet → landings → activations) ── */
function renderReferralGrowth(usage, installs) {
  const el = document.getElementById("referralPanel");
  if (!el) return;
  const daily = usage?.daily || [];
  const last7 = daily.slice(-7);
  const all = usage?.all || {};
  const g = k => sum(last7.map(d => d[k]));

  const sharesOpened = g("sharesOpened"), sharesDone = g("sharesCompleted"), wa = g("sharesWhatsapp");
  const lands = g("refLands"), activated = g("refActivated"), capped = g("refCapped");
  const cards = g("cardShares"), qr = g("qrShown");
  const weeklyActives = sum(last7.map(d => (d.newDevices || 0) + (d.returningDevices || 0))) || 1;
  const kFactor = (activated / weeklyActives).toFixed(2);
  const refInstalls = (installs || []).filter(i => i.refCode).length;

  if (!(all.sharesOpened || all.refLands || sharesOpened || lands)) {
    el.innerHTML = `<div class="admin-empty">No referral activity yet. Counters go live with the share sheet — this fills in as students start inviting.</div>`;
    return;
  }

  el.innerHTML = `
    <div class="mini-cards">
      <div class="mini-card"><div class="mini-card-value">${sharesOpened.toLocaleString()}</div><div class="mini-card-label">Share sheets opened (7d)</div></div>
      <div class="mini-card"><div class="mini-card-value">${sharesDone.toLocaleString()}</div><div class="mini-card-label">Shares completed (7d)</div></div>
      <div class="mini-card"><div class="mini-card-value">${lands.toLocaleString()}</div><div class="mini-card-label">Link landings (7d)</div></div>
      <div class="mini-card"><div class="mini-card-value">${activated.toLocaleString()}</div><div class="mini-card-label">Activated referrals (7d)</div></div>
      <div class="mini-card${capped ? " mini-card-warn" : ""}"><div class="mini-card-value">${capped.toLocaleString()}</div><div class="mini-card-label">Blocked by abuse caps (7d)</div></div>
      <div class="mini-card"><div class="mini-card-value">${kFactor}</div><div class="mini-card-label">K-factor (activated ÷ weekly actives)</div></div>
      <div class="mini-card"><div class="mini-card-value">${refInstalls.toLocaleString()}</div><div class="mini-card-label">Installs via referral (all-time)</div></div>
      <div class="mini-card"><div class="mini-card-value">${wa.toLocaleString()}</div><div class="mini-card-label">WhatsApp shares (7d)</div></div>
      <div class="mini-card"><div class="mini-card-value">${cards.toLocaleString()} / ${qr.toLocaleString()}</div><div class="mini-card-label">Image cards / QRs (7d)</div></div>
    </div>
    <div class="panel-note">Blocked = a real friend joined but the referrer got no credit because an abuse cap fired; persistently non-zero means the caps are mis-tuned, not that students are cheating. Funnel: share opened → link landed on a new device → activated (returned next day or installed). K-factor ≥ 0.15 means the referral loop meaningfully compounds. Leaderboard: <a href="leaderboard.html">leaderboard.html</a></div>
  `;
}

/* ── SEARCH INSIGHTS ── */
function renderSearch(searchStats) {
  const el = document.getElementById("searchPanel");
  if (!el) return;
  searchStats = searchStats || [];
  const total = sum(searchStats.map(d => d.total));
  const noRes = sum(searchStats.map(d => d.noResults));
  if (!total) { el.innerHTML = `<div class="admin-empty">No searches tracked yet (live from go-live). This will surface what students look for — and what they search but don't find.</div>`; return; }
  const terms = {};
  searchStats.forEach(d => { Object.entries(d.terms || {}).forEach(([k, v]) => { terms[k] = (terms[k] || 0) + v; }); });
  const topTerms = Object.entries(terms).sort((a, b) => b[1] - a[1]).slice(0, 12)
    .map(([k, v]) => ({ name: k.replace(/_/g, " "), value: v }));
  el.innerHTML = `
    <div class="mini-cards">
      <div class="mini-card"><div class="mini-card-value">${total.toLocaleString()}</div><div class="mini-card-label">Searches (7d)</div></div>
      <div class="mini-card"><div class="mini-card-value">${noRes.toLocaleString()}</div><div class="mini-card-label">No-result searches</div></div>
    </div>
    <div style="font-size:12px;color:var(--text2);font-weight:600;margin:4px 0 6px">Top search terms</div>
    ${hbarList(topTerms)}
    <div class="panel-note">No-result searches are content gaps — features/communities students want that don't exist yet.</div>
  `;
}

/* ── MODERATION HEALTH ── */
function renderModeration(reports, blocked, overview) {
  const el = document.getElementById("modHealthPanel");
  if (!el) return;
  const openReports = (reports || []).length;
  const blockedCt = (blocked || []).length;
  const posts = overview?.posts || 0;
  const per100 = posts ? Math.round((openReports / posts) * 1000) / 10 : 0;
  const keys14 = dayKeysBack(14);
  const repSeries = bucketByDay(reports, r => r.lastReportedAt, keys14);
  const blkSeries = bucketByDay(blocked, b => b.blockedAt, keys14);
  el.innerHTML = `
    <div class="mini-cards">
      <div class="mini-card"><div class="mini-card-value">${openReports.toLocaleString()}</div><div class="mini-card-label">Open reports</div></div>
      <div class="mini-card"><div class="mini-card-value">${blockedCt.toLocaleString()}</div><div class="mini-card-label">Blocked users</div></div>
      <div class="mini-card"><div class="mini-card-value">${per100}</div><div class="mini-card-label">Reports / 100 posts</div></div>
    </div>
    <div class="spark-row"><span class="spark-name">Reports (14d)</span>${sparkBars(repSeries)}<span class="spark-meta">${sum(repSeries)}</span></div>
    <div class="spark-row"><span class="spark-name">Blocks (14d)</span>${sparkBars(blkSeries)}<span class="spark-meta">${sum(blkSeries)}</span></div>
    <div class="panel-note">Trends reconstructed from existing report/block timestamps.</div>
  `;
}

/* ── NOTIFICATION ADOPTION ── */
function renderNotif(usage, installs) {
  const el = document.getElementById("notifPanel");
  if (!el) return;
  const enabled = usage?.all?.notifEnabled || 0;
  const denied = usage?.all?.notifDenied || 0;
  const decided = enabled + denied;
  if (!decided) { el.innerHTML = `<div class="admin-empty">No notification decisions tracked yet (live from go-live).</div>`; return; }
  const enPct = Math.round(enabled / decided * 100);
  el.innerHTML = `
    <div class="mini-cards">
      <div class="mini-card"><div class="mini-card-value">${enabled.toLocaleString()}</div><div class="mini-card-label">Enabled</div></div>
      <div class="mini-card"><div class="mini-card-value">${denied.toLocaleString()}</div><div class="mini-card-label">Denied</div></div>
      <div class="mini-card"><div class="mini-card-value">${enPct}%</div><div class="mini-card-label">Opt-in rate</div></div>
    </div>
    ${hbarList([{ name: "🔔 Enabled", value: enabled, max: decided }, { name: "🔕 Denied", value: denied, max: decided }])}
    <div class="panel-note">Tracked once per device from go-live.</div>
  `;
}

/* ── GO ── */
ensureRebuildFeedSection();
initAdminDash();
loadAdminMeetups();
loadMessMenuEditor();
loadOverrideEditors();
