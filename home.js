import { db, getDeviceId, getMyNickname, hashPassword, showToast, timeAgo, escapeHtml, setAdminSession, verifyAdminSession, trackEvent, logAdminAction, loadFilterSetting, loadFeatureToggle, getStreak, trackSearch } from "./firebase-config.js";
import { containsNSFWStrict, isForbiddenCommunityName, setFilterEnabled } from "./filter.js";
import { openShareSheet } from "./share.js";

window.openInviteSheet = () => openShareSheet({ context: "app", path: "/" });

loadFilterSetting(setFilterEnabled).catch(() => {});
import {
  collection, addDoc, getDocs, query, limit,
  serverTimestamp, where, orderBy,
  doc, updateDoc, increment
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

getDeviceId();

/** Convert Giphy .gif URLs to .webp — 50-80% smaller */
function gifToWebp(url) {
  if (url.includes("giphy.com") && url.endsWith(".gif")) return url.slice(0, -4) + ".webp";
  return url;
}

function renderPostMessage(message) {
  if (!message) return "";
  if (message.startsWith("[GIF]")) {
    const url = gifToWebp(escapeHtml(message.slice(5)));
    return `<img class="msg-gif" src="${url}" loading="lazy" alt="Animated GIF in this post" role="img" style="max-height:180px;border-radius:8px">`;
  }
  if (message.startsWith("[STICKER]")) {
    const emoji = escapeHtml(message.slice(9));
    return `<span style="font-size:56px;line-height:1">${emoji}</span>`;
  }
  return escapeHtml(message);
}

/* ── DEFAULT COMMUNITIES (seeded on first load) ── */
const DEFAULTS = [
  { name:"General",      slug:"general",      desc:"General campus discussion for IIT Mandi students.", icon:"🏔️", color:"#7b0000" },
  { name:"Academics",    slug:"academics",    desc:"Courses, exams, professors, and study tips.",        icon:"📚", color:"#0055cc" },
  { name:"Sports",       slug:"sports",       desc:"Campus sports, fitness, and tournaments.",            icon:"⚽", color:"#006400" },
  { name:"Arts",         slug:"arts",         desc:"Art, music, dance, drama, and all things creative.",  icon:"🎨", color:"#7700bb" },
  { name:"Gaming",       slug:"gaming",       desc:"Gaming, e-sports, and board games on campus.",        icon:"🎮", color:"#003080" },
  { name:"Food",         slug:"food",         desc:"Mess, canteen, and food spots around campus.",        icon:"🍕", color:"#b84800" },
  { name:"Events",       slug:"events",       desc:"Campus events, fests, workshops, and seminars.",      icon:"🎉", color:"#990077" },
  { name:"Memes",        slug:"memes",        desc:"IIT Mandi memes and quality shitposting.",            icon:"😂", color:"#8a6000" },
  { name:"Confessions",  slug:"confessions",  desc:"Share your anonymous confessions.",                   icon:"💌", color:"#aa0044" },
  { name:"Rants",        slug:"rants",        desc:"Vent it out. You are not alone.",                    icon:"😤", color:"#660000" },
  { name:"LostAndFound", slug:"lostandfound", desc:"Lost something? Found something? Post here.",         icon:"🔍", color:"#005555" },
  { name:"Placements",   slug:"placements",   desc:"Internships, placements, and career advice.",         icon:"💼", color:"#003388" },
];

async function seedDefaults() {
  // Prevent this device from seeding twice (guards against race on fast double-reload)
  if (localStorage.getItem("iitmandi_seeded")) return;
  const snap = await getDocs(collection(db, "subreddits"));
  if (!snap.empty) { localStorage.setItem("iitmandi_seeded", "1"); return; }
  localStorage.setItem("iitmandi_seeded", "1");
  // ⚠️  DB is already seeded — this block never runs on a live deployment.
  // If you ever need to re-seed: replace the hash below with SHA-256 of your
  // chosen password (do NOT put the plaintext password here).
  // Old default communities in Firestore already have their own modPasswordHash;
  // change each one through the mod panel if the old password was exposed.
  const hash = await hashPassword(Date.now().toString() + Math.random());
  for (const s of DEFAULTS) {
    await addDoc(collection(db, "subreddits"), {
      name: s.name, slug: s.slug, description: s.desc,
      icon: s.icon, color: s.color,
      modPasswordHash: hash,
      memberCount: Math.floor(Math.random() * 300) + 50,
      rules: ["Be respectful", "No spam", "Stay on topic"],
      createdAt: serverTimestamp(),
      isDefault: true
    });
  }
}

/* ── STATE ── */
let allSubs = [];
let allPosts = [];          // populated by hot feed or search
let searchPostsLoaded = false;
let currentTab = "communities";
let hotFeedLoaded = false;
let isAdmin = false;
let searchDebounce = null;
let directoryEnabled = true;
let directorySearchModule = null;

/* ── INIT ── */
async function init() {
  await seedDefaults();
  startLiveCounter();
  if (await verifyAdminSession()) {
    isAdmin = true;
    showAdminBadge();
  }

  // Populate navbar profile link
  const myId   = getDeviceId();
  const myNick = getMyNickname();
  const profileLink = document.getElementById("navProfileLink");
  const profileNick = document.getElementById("navProfileNick");
  if (profileLink) profileLink.href = `profile.html?id=${encodeURIComponent(myId)}&nick=${encodeURIComponent(myNick)}`;
  if (profileNick) profileNick.textContent = myNick;

  // Show streak badge
  const streak = getStreak();
  if (streak > 0) {
    const badge = document.getElementById("streakBadge");
    const num = document.getElementById("streakNum");
    if (badge && num) {
      num.textContent = streak;
      badge.style.display = "";
      if (streak >= 7) badge.classList.add("hot");
    }
  }

  await loadSubsFromCache();

  // Hide feature strips/links if admin disabled them
  loadFeatureToggle("marketplaceEnabled", true).then(on => {
    if (!on) {
      document.getElementById("marketplaceStrip")?.remove();
    }
  }).catch(() => {});
  loadFeatureToggle("matrimonyEnabled", true).then(on => {
    if (!on) {
      document.getElementById("matrimonyStrip")?.remove();
      document.getElementById("sidebarMatrimonyLink")?.remove();
    }
  }).catch(() => {});
  loadFeatureToggle("reviewsEnabled", true).then(on => {
    if (!on) {
      document.getElementById("reviewsStrip")?.remove();
    }
  }).catch(() => {});
  loadFeatureToggle("busTrackerEnabled", true).then(on => {
    if (!on) {
      document.getElementById("busStrip")?.remove();
      document.getElementById("sidebarBusLink")?.remove();
    }
  }).catch(() => {});
  loadFeatureToggle("cabPoolEnabled", true).then(on => {
    if (!on) {
      document.getElementById("cabPoolStrip")?.remove();
      document.getElementById("sidebarCabPoolLink")?.remove();
    }
  }).catch(() => {});
  loadFeatureToggle("directoryEnabled", true).then(on => {
    directoryEnabled = on;
    if (!on) {
      document.getElementById("directoryStrip")?.remove();
      document.getElementById("sidebarDirectoryLink")?.remove();
    }
  }).catch(() => {});
  loadFeatureToggle("birthdaysEnabled", true).then(on => {
    if (!on) {
      document.getElementById("birthdayStrip")?.remove();
      document.getElementById("sidebarBirthdayLink")?.remove();
    }
  }).catch(() => {});
  loadFeatureToggle("randomChatEnabled", true).then(on => {
    if (!on) {
      document.getElementById("randomStrip")?.remove();
      document.getElementById("sidebarRandomLink")?.remove();
    }
  }).catch(() => {});
  loadFeatureToggle("meetupEnabled", true).then(on => {
    if (!on) {
      document.getElementById("meetupStrip")?.remove();
      document.getElementById("sidebarMeetupLink")?.remove();
    }
  }).catch(() => {});
  loadFeatureToggle("lostFoundEnabled", true).then(on => {
    if (!on) {
      document.getElementById("lostFoundStrip")?.remove();
      document.getElementById("sidebarLostFoundLink")?.remove();
    }
  }).catch(() => {});
}

/* ── LIVE COUNTER ── */
function startLiveCounter() {
  const el = document.getElementById("onlineCount");
  if (!el) return;
  // Seed in 52–58 range, drift slowly ±1 — stays natural in 50–60 band
  let count = 52 + Math.floor(Math.random() * 7);
  el.textContent = count;
  setInterval(() => {
    count += Math.floor(Math.random() * 3) - 1;
    count = Math.max(50, Math.min(60, count));
    el.textContent = count;
  }, 18000);
}


/* ── SUBS CACHE (saves Firebase reads) ── */
const SUBS_CACHE_KEY = "iitmandi_subs_v1";
const SUBS_CACHE_TTL = 4 * 60 * 1000; // 4 minutes

async function loadSubsFromCache() {
  try {
    const raw = sessionStorage.getItem(SUBS_CACHE_KEY);
    if (raw) {
      const { ts, data } = JSON.parse(raw);
      if (Date.now() - ts < SUBS_CACHE_TTL) {
        allSubs = data;
        applySubs();
        return;
      }
    }
  } catch (_) {}
  const snap = await getDocs(collection(db, "subreddits"));
  allSubs = [];
  snap.forEach(d => {
    const data = d.data();
    if (!data.deleted) allSubs.push({ ...data, id: d.id });
  });
  try {
    sessionStorage.setItem(SUBS_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: allSubs }));
  } catch (_) {}
  applySubs();
}

function applySubs() {
  allSubs.sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));
  document.getElementById("communityCount").textContent = `${allSubs.length} communities`;
  if (currentTab === "communities") renderGrid(allSubs);
  else if (currentTab === "joined") renderJoined();
  else if (currentTab === "trending") renderTrending();
  showWelcomeBanner();
  renderDailyPrompt();
}

/* ── WELCOME BANNER (first visit only) ── */
function showWelcomeBanner() {
  if (localStorage.getItem("hasVisited")) return;
  // Referred visitors clicked a friend's link — show them the app, not a modal
  // wall. A slim intro banner appears instead (see showReferredBanner).
  if (new URLSearchParams(location.search).has("ref")) {
    showReferredBanner();
    return;
  }
  document.getElementById("welcomeOverlay").style.display = "flex";
}

function showReferredBanner() {
  if (document.getElementById("referredBanner")) return;
  const bar = document.createElement("div");
  bar.id = "referredBanner";
  bar.className = "share-nudge show";
  bar.style.bottom = "auto";
  bar.style.top = "62px";
  bar.innerHTML = `
    <span class="share-nudge-text">👋 A friend invited you — this is IIT Mandi's own student app. Anonymous, no login.</span>
    <button type="button" class="share-nudge-x" aria-label="Dismiss">✕</button>`;
  bar.querySelector(".share-nudge-x").addEventListener("click", () => {
    localStorage.setItem("hasVisited", "1");
    bar.remove();
  });
  document.body.appendChild(bar);
  setTimeout(() => { localStorage.setItem("hasVisited", "1"); bar.remove(); }, 10000);
}

window.dismissWelcome = function() {
  localStorage.setItem("hasVisited", "1");
  document.getElementById("welcomeOverlay").style.display = "none";
};

window.welcomeEnableNotifs = async function() {
  localStorage.setItem("hasVisited", "1");
  document.getElementById("welcomeOverlay").style.display = "none";
  // Trigger notification permission via the existing notifications module
  if ("Notification" in window && Notification.permission === "default") {
    try {
      const result = await Notification.requestPermission();
      if (result === "granted") {
        showToast("🔔 Notifications enabled! You'll know when someone DMs you.");
        window.enableNotificationsAfterGrant?.();
      }
    } catch (_) {}
  } else if (Notification.permission === "granted") {
    window.enableNotificationsAfterGrant?.();
    showToast("🔔 Notifications already enabled!");
  }
};

/* ── DAILY CAMPUS PROMPT (zero Firebase reads — static rotation) ── */
const DAILY_PROMPTS = [
  { q: "What's the most overrated course at IIT Mandi? 🤔", tag: "📚 Academics" },
  { q: "Best chai/snack spot near campus?", tag: "☕ Campus Life" },
  { q: "Describe your current semester in one meme 😂", tag: "😂 Memes" },
  { q: "Drop a shower thought you had today 💭", tag: "💭 Thoughts" },
  { q: "What would you change about campus food first?", tag: "🍽️ Food" },
  { q: "Best hidden study spot you've found on campus?", tag: "📖 Study" },
  { q: "What's your go-to stress relief during exams?", tag: "😤 Exams" },
  { q: "Rate your hostel WiFi out of 10 📡", tag: "📡 Campus" },
  { q: "Unpopular opinion time — share yours 🔥", tag: "🔥 Hot Take" },
  { q: "What skill do you wish IIT Mandi taught you?", tag: "🎓 Education" },
  { q: "Best movie/show you watched this semester?", tag: "🎬 Entertainment" },
  { q: "Most legendary procrastination tactic you've used?", tag: "😅 Real Talk" },
  { q: "One facility you'd add to campus if you could?", tag: "🏗️ Campus" },
  { q: "Most memorable thing a professor has said?", tag: "👨‍🏫 Professors" },
  { q: "What's your weirdest lab experience?", tag: "🔬 Lab" },
  { q: "Midnight snack of choice during assignment season?", tag: "🌙 Night Owl" },
  { q: "Best thing about studying at IIT Mandi? ❤️", tag: "❤️ IIT Mandi" },
  { q: "What song describes your academic life right now?", tag: "🎵 Music" },
  { q: "Strangest thing you've ever seen happen on campus?", tag: "👀 Campus Stories" },
  { q: "Advice you'd give your first-year self?", tag: "🎓 Advice" },
  { q: "Current mood in exactly 3 emojis:", tag: "😊 Mood Check" },
  { q: "That assignment you submitted at 11:59 PM — what was it?", tag: "😰 Deadlines" },
  { q: "Something you miss from home?", tag: "🏠 Homesick" },
  { q: "Drop a favourite memory from campus so far 💫", tag: "💫 Memories" },
  { q: "Your biggest red flag as a student — confess 🚩", tag: "🚩 Confessions" },
  { q: "Best shortcut or campus hack you've discovered?", tag: "🗺️ Hacks" },
  { q: "Exam sleep plan vs reality — tell us 😴", tag: "😴 Sleep" },
  { q: "If IIT Mandi had a mascot, what would it be?", tag: "🦁 Fun" },
  { q: "One thing you wish you knew before joining IIT Mandi?", tag: "💡 Tips" },
  { q: "Most unhinged thing you've done to pass a subject?", tag: "😂 Confessions" },
];

function renderDailyPrompt() {
  const el = document.getElementById("dailyPromptCard");
  if (!el || !allSubs.length) return;
  const dayIndex = Math.floor(Date.now() / 86400000) % DAILY_PROMPTS.length;
  // Show only once per day — skip if user already dismissed today
  if (localStorage.getItem("prompt_dismissed") === String(dayIndex)) return;
  const p = DAILY_PROMPTS[dayIndex];
  // Always link to r/general; fall back to memes/confessions if general doesn't exist
  const target = allSubs.find(s => s.slug === "general")
              || allSubs.find(s => s.slug === "memes")
              || allSubs.find(s => s.slug === "confessions")
              || allSubs[0];
  el.innerHTML = `
    <button class="daily-prompt-dismiss" onclick="dismissDailyPrompt(${dayIndex})" title="Dismiss">✕</button>
    <div class="daily-prompt-tag">${p.tag} · Today's Prompt</div>
    <div class="daily-prompt-q">${escapeHtml(p.q)}</div>
    <a class="daily-prompt-btn" href="r.html?sub=${encodeURIComponent(target.slug)}">✍️ Post Your Answer in r/${escapeHtml(target.name)} →</a>
  `;
  el.style.display = "block";
}

window.dismissDailyPrompt = function(dayIndex) {
  localStorage.setItem("prompt_dismissed", String(dayIndex));
  document.getElementById("dailyPromptCard").style.display = "none";
};

/* ── SURPRISE ME ── */
window.surpriseMe = function() {
  if (!allSubs.length) return;
  const s = allSubs[Math.floor(Math.random() * allSubs.length)];
  window.location.href = `r.html?sub=${encodeURIComponent(s.slug)}`;
};

/* ── TRENDING TAB ── */
function renderTrending() {
  const list = document.getElementById("trendingList");
  if (!list) return;
  const top5 = allSubs.slice(0, 5); // already sorted by memberCount desc
  if (top5.length === 0) {
    list.innerHTML = `<div class="empty-state"><span class="empty-state-icon">🌱</span><div class="empty-state-text">It's quiet in here. Be the first.</div><button class="btn-primary" onclick="document.getElementById('createModal')?.classList.add('open')">Start a community</button></div>`;
    return;
  }
  list.innerHTML = "";
  top5.forEach((s, i) => {
    const item = document.createElement("a");
    item.className = "trending-item";
    item.href = `r.html?sub=${s.slug}`;
    item.innerHTML = `
      <span class="trending-rank ${i < 3 ? "top" : ""}">${i + 1}</span>
      <span class="trending-icon">${s.icon}</span>
      <span class="trending-info">
        <div class="trending-name">r/${escapeHtml(s.name)}</div>
        <div class="trending-members">${(s.memberCount || 0).toLocaleString()} members</div>
      </span>
      <span class="trending-arrow">›</span>
    `;
    list.appendChild(item);
  });
}

/* ── HOT FEED CACHE ── */
const HOT_CACHE_KEY = "iitmandi_hot_v1";
const HOT_CACHE_TTL = 2 * 60 * 1000; // 2 minutes

/* ── TABS ── */
window.switchTab = function(tab) {
  currentTab = tab;
  document.querySelectorAll(".home-tab").forEach(b => b.classList.remove("active"));
  document.getElementById(`tab-${tab}`)?.classList.add("active");

  document.getElementById("communitiesSection").style.display = tab === "communities" ? "block" : "none";
  document.getElementById("hotSection").style.display         = tab === "hot"         ? "block" : "none";
  document.getElementById("trendingSection").style.display    = tab === "trending"    ? "block" : "none";
  document.getElementById("joinedSection").style.display      = tab === "joined"      ? "block" : "none";

  if (tab === "hot" && !hotFeedLoaded) loadHotFeed();
  if (tab === "joined") renderJoined();
  if (tab === "trending") renderTrending();
};

/* ── HOT POSTS CROSS-COMMUNITY ── */
async function loadHotFeed() {
  hotFeedLoaded = true;
  const feed = document.getElementById("hotFeed");

  // Serve from 5-min cache to avoid re-reading all posts
  try {
    const raw = sessionStorage.getItem(HOT_CACHE_KEY);
    if (raw) {
      const { ts, html } = JSON.parse(raw);
      if (Date.now() - ts < HOT_CACHE_TTL && html) {
        feed.innerHTML = html;
        return;
      }
    }
  } catch (_) {}

  feed.innerHTML = `<div class="loading-state">Loading hot posts…</div>`;
  // P1.5 — 12 s hard timeout: if Firebase never resolves (campus wifi captive portal),
  // surface a Retry instead of an infinite spinner.
  const timeoutPromise = new Promise((_, reject) =>
    setTimeout(() => reject(new Error("timeout")), 12000)
  );

  try {
    const posts = [];
    const snap = await Promise.race([
      getDocs(query(
        collection(db, "feedPosts"),
        orderBy("createdAt", "desc"),
        limit(50)
      )),
      timeoutPromise
    ]);
    snap.forEach(d => {
      const data = d.data();
      if (data.deleted) return;
      if ((!data.message && !data.imageUrl) || data.message === "[Removed by moderator]") return;
      posts.push({
        ...data,
        id: d.id,
        subName: data.subredditName,
        subSlug: data.subredditSlug,
        subColor: data.subColor,
        subIcon: data.subIcon
      });
    });

    /** Extract seconds from any createdAt format (Timestamp, Date string, number) */
    function getSeconds(p) {
      const c = p.createdAt;
      if (!c) return 0;
      if (c.seconds) return c.seconds;                       // Firestore Timestamp
      if (c.toDate) return c.toDate().getTime() / 1000;      // Timestamp .toDate()
      if (typeof c === "number") return c > 1e12 ? c / 1000 : c; // ms or seconds
      if (typeof c === "string") { const d = new Date(c); return isNaN(d) ? 0 : d.getTime() / 1000; }
      return 0;
    }

    function hotScore(p) {
      const age = (Date.now() / 1000) - (getSeconds(p) || Date.now() / 1000);
      return (p.likes || 0) * 3 - age / 3600;
    }
    // Per-community diversity cap: max 4 posts per community so no single
    // community monopolises the feed (ensures confessions etc. always get slots)
    posts.sort((a, b) => hotScore(b) - hotScore(a));
    const seen = {};
    const top = [];
    for (const p of posts) {
      seen[p.subSlug] = (seen[p.subSlug] || 0) + 1;
      if (seen[p.subSlug] <= 4) top.push(p);
      if (top.length >= 30) break;
    }

    if (top.length === 0) {
      feed.innerHTML = `<div class="empty-state">Nothing hot yet — posts land here as people start talking. Check back soon. 🔥</div>`;
      return;
    }

    feed.innerHTML = "";
    top.forEach(p => {
      const url = `r.html?sub=${encodeURIComponent(p.subSlug)}&post=${encodeURIComponent(p.id)}`;
      const card = document.createElement("div");
      card.className = "post-card hot-post-card";
      // Use data-href so the URL survives innerHTML serialization to sessionStorage cache
      card.dataset.href = url;
      card.innerHTML = `
        <div class="vote-col">
          <span class="vote-score-lg">${p.likes || 0}</span>
          <span class="vote-label">pts</span>
        </div>
        <div class="post-content-col">
          <div class="post-meta">
            <span class="post-sub-tag" style="background:${escapeHtml(p.subColor || '')}">${escapeHtml(p.subIcon || '')} r/${escapeHtml(p.subName || '')}</span>
            ${p.flair ? `<span class="post-flair" style="background:${escapeHtml(p.subColor || '')}">${escapeHtml(p.flair)}</span>` : ""}
            <span class="post-author">${escapeHtml(p.from || 'Anonymous')}</span>
            <span>• ${timeAgo(p.createdAt)}</span>
          </div>
          <div class="post-text hot-post-text">${renderPostMessage(p.message || '')}</div>
          ${p.imageUrl ? `<img class="hot-post-thumb" src="${escapeHtml(p.imageUrl)}" loading="lazy" alt="Image attached to post in r/${escapeHtml(p.subName || '')}: ${escapeHtml((p.message || '').slice(0, 80))}">` : ""}
        </div>
      `;
      feed.appendChild(card);
    });

    // Trending keywords — extract from top posts
    extractTrendingKeywords(top);

    // Cache rendered HTML for 5 minutes
    try {
      sessionStorage.setItem(HOT_CACHE_KEY, JSON.stringify({ ts: Date.now(), html: feed.innerHTML }));
    } catch (_) {}

  } catch (err) {
    const isTimeout = err && err.message === "timeout";
    feed.innerHTML = `<div class="empty-state">
      <div class="empty-state-text">${isTimeout ? "⏱️ Took too long to load" : "🔥 Hot feed couldn't load"}</div>
      <div style="font-size:13px;color:var(--text3);margin:8px 0 12px">${isTimeout ? "Campus Wi-Fi may be slow. Try mobile data or retry." : "Check your connection and retry."}</div>
      <button class="btn-primary" onclick="(window.__retryHotFeed||function(){})()">↻ Retry</button>
    </div>`;
    hotFeedLoaded = false;
    window.__retryHotFeed = () => { hotFeedLoaded = false; loadHotFeed(); };
  }
}

// Delegated click handler for hot feed — works after both fresh render and cache restore
document.getElementById("hotFeed").addEventListener("click", e => {
  const card = e.target.closest("[data-href]");
  if (card) window.location.href = card.dataset.href;
});

/* ── JOINED TAB ── */
function renderJoined() {
  const joined = JSON.parse(localStorage.getItem("joinedSubs") || "[]");
  const joinedSubs = allSubs.filter(s => joined.includes(s.id));
  const grid = document.getElementById("joinedGrid");
  const count = document.getElementById("joinedCount");

  if (joinedSubs.length === 0) {
    if (count) count.textContent = "";
    grid.innerHTML = `<div class="loading-state" style="grid-column:1/-1">
      Nothing here yet. Tap ⭐ on a community and it'll show up here.<br>
      <a href="#" onclick="switchTab('communities')" style="color:var(--accent);text-decoration:none">Browse all communities →</a>
    </div>`;
    return;
  }

  if (count) count.textContent = `${joinedSubs.length} joined`;
  renderGridInto(grid, joinedSubs);
}

/* ── RENDER GRID ── */
function renderGrid(subs) {
  const grid = document.getElementById("communityGrid");
  const search = document.getElementById("communitySearch")?.value?.toLowerCase() || "";
  let filtered = subs;
  if (search) {
    filtered = subs.filter(s =>
      s.name.toLowerCase().includes(search) ||
      s.description.toLowerCase().includes(search)
    );
  }
  renderGridInto(grid, filtered);
}

/* ── ADMIN BADGE — injected after login (not present in initial HTML) ── */
function showAdminBadge() {
  const btn = document.getElementById("adminLoginBtn");
  if (btn) btn.style.display = "none";
  // Only create the badge if it doesn't already exist
  if (!document.getElementById("adminBadge")) {
    const badge = document.createElement("div");
    badge.id = "adminBadge";
    badge.style.cssText = "font-size:12px;font-weight:700;color:var(--accent);text-align:center;padding:6px 0";
    badge.textContent = "👑 Admin Mode Active";
    btn?.parentNode?.appendChild(badge);

    const dashBtn = document.createElement("a");
    dashBtn.href = "admin.html";
    dashBtn.style.cssText = "display:block;margin:6px 0 0;text-align:center;font-size:13px;font-weight:600;color:var(--accent);text-decoration:none;padding:6px 10px;border:1px solid var(--accent);border-radius:6px;";
    dashBtn.textContent = "📊 Admin Dashboard";
    btn?.parentNode?.appendChild(dashBtn);
  }
}

/* ── ADMIN ── */
/* Admin login — modal-based (P1.2) */
window.adminLogin = function() {
  const modal = document.getElementById("adminLoginModal");
  if (!modal) return;
  modal.style.display = "flex";
  const input = document.getElementById("adminPwInput");
  if (input) {
    input.value = "";
    setTimeout(() => input.focus(), 30);
    input.onkeydown = e => {
      if (e.key === "Enter") { e.preventDefault(); window.submitAdminLogin(); }
      if (e.key === "Escape") { e.preventDefault(); window.closeAdminLogin(); }
    };
  }
};

window.closeAdminLogin = function() {
  const modal = document.getElementById("adminLoginModal");
  if (modal) modal.style.display = "none";
};

window.submitAdminLogin = async function() {
  const input = document.getElementById("adminPwInput");
  const btn = document.getElementById("adminLoginSubmitBtn");
  const pass = (input?.value || "").trim();
  if (!pass) { showToast("Enter the admin password.", "error"); return; }
  if (btn) { btn.disabled = true; btn.textContent = "Signing in…"; }
  try {
    const ok = await setAdminSession(pass);
    if (ok) {
      isAdmin = true;
      window.closeAdminLogin();
      showToast("👑 Admin mode activated!");
      showAdminBadge();
      renderGrid(allSubs);
    } else {
      sessionStorage.removeItem("adminToken");
      showToast("That password didn't match — try again.", "error");
    }
  } catch (err) {
    if (err.message === "function_not_found") {
      showToast("CF function not deployed — see console.", "error");
    } else if (err.message === "env_not_configured") {
      showToast("ADMIN_HASH not set in CF Pages env variables.", "error");
    } else {
      showToast("Login failed — check your connection.", "error");
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "Sign in"; }
  }
};

window.deleteCommunity = async function(e, subId, subName) {
  e.stopPropagation();
  if (!isAdmin) return;
  if (!confirm(`Delete r/${subName}? This cannot be undone.`)) return;
  try {
    // Soft-delete: Firestore rules block hard deletes without auth.
    // Mark deleted=true; the community is hidden from all lists immediately.
    await updateDoc(doc(db, "subreddits", subId), { deleted: true });
    logAdminAction("delete_community", subId, subName).catch(() => {});
    sessionStorage.removeItem(SUBS_CACHE_KEY);
    sessionStorage.removeItem(HOT_CACHE_KEY);
    allSubs = allSubs.filter(s => s.id !== subId);
    applySubs();
    showToast(`r/${subName} deleted.`);
  } catch (err) {
    showToast("Delete failed. Please try again.", "error");
  }
};

function renderGridInto(grid, subs) {
  grid.innerHTML = "";
  if (subs.length === 0) {
    grid.innerHTML = `<div class="empty-state"><span class="empty-state-icon">🔍</span><div class="empty-state-text">No match — try a shorter search, or start it yourself.</div></div>`;
    return;
  }
  const joined = JSON.parse(localStorage.getItem("joinedSubs") || "[]");
  subs.forEach(s => {
    const isJoined = joined.includes(s.id);
    // New-posts indicator: show red dot if community has a post newer than last visit
    const lastVisitKey = `lastVisit_${s.slug}`;
    const lastVisit = parseInt(localStorage.getItem(lastVisitKey) || "0");
    const lastPostMs = s.lastPostAt ? (s.lastPostAt.seconds || s.lastPostAt._seconds || 0) * 1000 : 0;
    const hasNew = lastPostMs > lastVisit && lastVisit > 0;

    const card = document.createElement("div");
    card.className = "community-card";
    card.style.setProperty("--card-color", s.color);
    card.innerHTML = `
      <div class="community-card-banner" style="background:${s.color}">
        <span class="community-card-icon">${s.icon}</span>
        ${hasNew ? `<span class="new-posts-dot" title="New posts!"></span>` : ""}
        ${isAdmin ? `<button class="admin-delete-btn" onclick="deleteCommunity(event,'${s.id}','${s.name}')" title="Delete community">🗑</button>` : ""}
      </div>
      <div class="community-card-body">
        <div class="community-card-name">r/${s.name}</div>
        <div class="community-card-desc">${s.description}</div>
        <div class="community-card-footer">
          <span class="community-members">${(s.memberCount||0).toLocaleString()} members</span>
          <div class="community-card-actions">
            <button class="share-btn" title="Share this community with friends"
              aria-label="Share ${s.name}"
              onclick="shareCommunity(event,'${s.slug}','${s.name}')">🔗</button>
            <button class="join-btn ${isJoined ? "joined" : ""}"
              title="${isJoined ? "Leave this community (stops following posts)" : "Follow this community — it'll show in your Joined tab and counts toward member numbers"}"
              aria-label="${isJoined ? "Leave " + s.name : "Join " + s.name}"
              onclick="toggleJoin(event,'${s.id}',this)">${isJoined ? "Joined" : "Join"}</button>
          </div>
        </div>
      </div>
    `;
    card.addEventListener("click", e => {
      if (!e.target.classList.contains("join-btn") && !e.target.classList.contains("admin-delete-btn") && !e.target.classList.contains("share-btn")) {
        localStorage.setItem(lastVisitKey, Date.now().toString());
        window.location.href = `r.html?sub=${s.slug}`;
      }
    });
    grid.appendChild(card);
  });
}

window.toggleJoin = function(e, subId, btn) {
  e.stopPropagation();
  const joined = JSON.parse(localStorage.getItem("joinedSubs") || "[]");
  const idx = joined.indexOf(subId);
  if (idx === -1) {
    joined.push(subId);
    btn.textContent = "Joined";
    btn.classList.add("joined");
    showToast("You're in! ⭐ New posts will show in your Joined tab.");
    updateDoc(doc(db, "subreddits", subId), { memberCount: increment(1) }).catch(() => {});
  } else {
    joined.splice(idx, 1);
    btn.textContent = "Join";
    btn.classList.remove("joined");
    updateDoc(doc(db, "subreddits", subId), { memberCount: increment(-1) }).catch(() => {});
  }
  localStorage.setItem("joinedSubs", JSON.stringify(joined));
  sessionStorage.removeItem("iitmandi_subs_v1");
};

/* ── SHARE A COMMUNITY ── referral share sheet (WhatsApp-first, ?ref= link) ── */
window.shareCommunity = function(e, slug, name) {
  if (e) e.stopPropagation();
  openShareSheet({
    context: "community",
    path: "/r.html?sub=" + encodeURIComponent(slug),
    title: "Share r/" + name
  });
};

function handleSearchInput(q) {
  clearTimeout(searchDebounce);
  if (!q) {
    exitGlobalSearch();
    return;
  }
  if (q.length < 3) {
    exitGlobalSearch();
    renderGrid(allSubs);
    return;
  }
  searchDebounce = setTimeout(() => runGlobalSearch(q), 250);
}

// Sync desktop and mobile search inputs
function syncSearchInputs(sourceId, value) {
  const other = sourceId === "communitySearch" ? "mobileSearch" : "communitySearch";
  const el = document.getElementById(other);
  if (el) el.value = value;
}

document.addEventListener("input", e => {
  if (e.target.id !== "communitySearch" && e.target.id !== "mobileSearch") return;
  const q = e.target.value.trim().toLowerCase();
  syncSearchInputs(e.target.id, e.target.value);
  handleSearchInput(q);
});

/* ── GLOBAL SEARCH ── */
async function loadPostsForSearch() {
  if (searchPostsLoaded) return;
  const posts = [];
  const snap = await getDocs(query(
    collection(db, "feedPosts"),
    orderBy("createdAt", "desc"),
    limit(250)
  ));
  snap.forEach(d => {
    const data = d.data();
    if (data.deleted) return;
    if ((!data.message && !data.imageUrl) || data.message === "[Removed by moderator]") return;
    posts.push({
      ...data,
      id: d.id,
      subName: data.subredditName,
      subSlug: data.subredditSlug,
      subColor: data.subColor,
      subIcon: data.subIcon
    });
  });
  allPosts = posts;
  searchPostsLoaded = true;
}

async function runGlobalSearch(q) {
  // Show search results section, hide everything else
  const sections = ["communitiesSection","hotSection","trendingSection","joinedSection"];
  sections.forEach(id => { const el = document.getElementById(id); if (el) el.style.display = "none"; });
  document.querySelector(".home-tabs")?.classList.add("search-active");
  const searchSection = document.getElementById("searchResultsSection");
  searchSection.style.display = "block";

  // 1. Match communities
  const matchedSubs = allSubs.filter(s =>
    s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)
  );

  // 2. Match posts (load if needed)
  const commsEl = document.getElementById("searchMatchedCommunities");
  const directoryEl = document.getElementById("searchMatchedDirectory");
  const postsEl = document.getElementById("searchMatchedPosts");
  const titleEl = document.getElementById("searchResultsTitle");
  let matchedDirectory = [];
  let getPrimaryPhone = () => "";
  if (directoryEnabled) {
    directorySearchModule ||= import("./directory-data.js");
    const directoryData = await directorySearchModule;
    matchedDirectory = directoryData.searchDirectoryEntries(q, 6);
    getPrimaryPhone = directoryData.getPrimaryPhone;
  }

  // Render community matches immediately
  if (matchedSubs.length > 0) {
    commsEl.innerHTML = `<div class="search-sub-heading">Communities (${matchedSubs.length})</div>`;
    const grid = document.createElement("div");
    grid.className = "community-grid";
    commsEl.appendChild(grid);
    renderGridInto(grid, matchedSubs);
  } else {
    commsEl.innerHTML = "";
  }

  if (matchedDirectory.length > 0) {
    directoryEl.innerHTML = `<div class="search-sub-heading">Directory (${matchedDirectory.length})</div>`;
    matchedDirectory.forEach(entry => {
      const phone = escapeHtml(entry.contact || getPrimaryPhone(entry) || "No number listed");
      const detail = escapeHtml(entry.office || entry.section || "");
      const meta = escapeHtml(entry.role || entry.section || "Campus directory");
      const card = document.createElement("div");
      card.className = "search-post-card";
      card.onclick = () => {
        window.location.href = `directory.html?q=${encodeURIComponent(q)}&entry=${encodeURIComponent(entry.id)}`;
      };
      card.innerHTML = `
        <div class="search-post-score">☎</div>
        <div>
          <div class="search-post-meta">
            <span class="post-sub-tag" style="background:#0f766e;font-size:11px;padding:1px 8px">Directory</span>
            <span>${meta}</span>
          </div>
          <div class="search-post-text">${escapeHtml(entry.name)}</div>
          <div class="search-post-meta">
            <span>${escapeHtml(entry.section)}</span>
            <span>· ${phone}</span>
            ${detail ? `<span>· ${detail}</span>` : ""}
          </div>
        </div>
      `;
      directoryEl.appendChild(card);
    });
  } else {
    directoryEl.innerHTML = "";
  }

  // Show loading for posts while we fetch
  if (!searchPostsLoaded) {
    postsEl.innerHTML = `<div class="search-sub-heading">Posts</div><div class="search-no-results">Searching posts…</div>`;
  }

  await loadPostsForSearch();

  // Filter posts by query
  const matchedPosts = allPosts.filter(p => {
    const msg = (p.message || "").toLowerCase();
    const from = (p.from || "").toLowerCase();
    const flair = (p.flair || "").toLowerCase();
    return msg.includes(q) || from.includes(q) || flair.includes(q);
  }).slice(0, 20);

  // Render post matches
  if (matchedPosts.length > 0) {
    postsEl.innerHTML = `<div class="search-sub-heading">Posts (${matchedPosts.length})</div>`;
    matchedPosts.forEach(p => {
      const card = document.createElement("div");
      card.className = "search-post-card";
      card.onclick = () => { window.location.href = `r.html?sub=${encodeURIComponent(p.subSlug)}&post=${encodeURIComponent(p.id)}`; };
      card.innerHTML = `
        <div class="search-post-score">⬆ ${p.likes || 0}</div>
        <div>
          <div class="search-post-meta">
            <span class="post-sub-tag" style="background:${escapeHtml(p.subColor || '#555')};font-size:11px;padding:1px 8px">${escapeHtml(p.subIcon || '')} r/${escapeHtml(p.subName || '')}</span>
            <span>${escapeHtml(p.from || 'Anonymous')}</span>
            <span>· ${timeAgo(p.createdAt)}</span>
          </div>
          <div class="search-post-text">${escapeHtml(p.message || '')}</div>
        </div>
      `;
      postsEl.appendChild(card);
    });
  } else {
    postsEl.innerHTML = `<div class="search-sub-heading">Posts</div><div class="search-no-results">No posts matching "${escapeHtml(q)}"</div>`;
  }

  const total = matchedSubs.length + matchedDirectory.length + matchedPosts.length;
  titleEl.textContent = `🔍 ${total} result${total !== 1 ? "s" : ""} for "${q}"`;
  trackSearch(q, total > 0); // search-demand analytics (debounced query; logs gaps when 0 results)
}

function exitGlobalSearch() {
  const searchSection = document.getElementById("searchResultsSection");
  if (searchSection) searchSection.style.display = "none";
  document.querySelector(".home-tabs")?.classList.remove("search-active");
  // Restore the active tab
  const sections = { communities: "communitiesSection", hot: "hotSection", trending: "trendingSection", joined: "joinedSection" };
  Object.entries(sections).forEach(([tab, id]) => {
    const el = document.getElementById(id);
    if (el) el.style.display = tab === currentTab ? "block" : "none";
  });
}

window.clearGlobalSearch = function() {
  ["communitySearch", "mobileSearch"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  exitGlobalSearch();
  renderGrid(allSubs);
};

/* ── CREATE COMMUNITY MODAL ── */
const PRESET_ICONS = [
  // Campus & Academics
  "🏔️","📚","🎓","🧪","💻","🔬","📐","📝","🏫","📖","🧮","🔭","📊","🗂️","✏️",
  // Sports & Fitness
  "⚽","🏀","🏏","🏸","🎾","🏋️","🏊","🚴","🧘","⛷️","🏓","🥋","🎯","🏃","🏐",
  // Arts & Entertainment
  "🎨","🎮","🎬","🎵","🎭","🎤","📷","🎸","🎹","🎻","🎪","🎧","📸","🖌️","🎼",
  // Food & Social
  "🍕","🍜","☕","🍔","🎂","🍿","🥘","🍦","🫖","🧁",
  // Tech & Science
  "🚀","🤖","⚡","🔧","🧬","💡","🖥️","📱","🌐","⚙️",
  // Nature & Vibes
  "🌿","🌸","🌊","🔥","🌙","☀️","🌈","🍂","❄️","🌻",
  // Expression & Fun
  "😂","💌","😤","🤝","💬","🎲","🎉","💡","🌟","👻","💪","🦋","🐾","💎","♟️"
];
const PRESET_COLORS = ["#7b0000","#0055cc","#006400","#7700bb","#003080","#b84800","#990077","#8a6000","#aa0044","#660000","#005555","#003388","#005500","#4d0099","#993300"];

let selectedIcon = "🏔️";
let selectedColor = "#7b0000";

window.openCreateModal = function() {
  document.getElementById("createModal").style.display = "flex";
  renderIconPicker();
  renderColorPicker();
};
window.closeCreateModal = function() {
  document.getElementById("createModal").style.display = "none";
};

function renderIconPicker() {
  document.getElementById("iconPicker").innerHTML = PRESET_ICONS.map(icon =>
    `<span class="icon-opt ${icon === selectedIcon ? "sel" : ""}" onclick="selectIcon('${icon}')">${icon}</span>`
  ).join("");
}
function renderColorPicker() {
  document.getElementById("colorPicker").innerHTML = PRESET_COLORS.map(c =>
    `<span class="color-opt ${c === selectedColor ? "sel" : ""}" style="background:${c}" onclick="selectColor('${c}')"></span>`
  ).join("");
}

window.selectIcon = function(icon) {
  selectedIcon = icon;
  renderIconPicker();
  document.getElementById("previewIcon").textContent = icon;
};
window.selectColor = function(color) {
  selectedColor = color;
  renderColorPicker();
  document.getElementById("previewBanner").style.background = color;
};

window.createCommunity = async function() {
  const name = document.getElementById("subName").value.trim();
  const desc = document.getElementById("subDesc").value.trim();
  const pass = document.getElementById("modPassword").value.trim();
  const coPass = (document.getElementById("coModPassword")?.value || "").trim();
  const r1 = document.getElementById("subRule1").value.trim();
  const r2 = document.getElementById("subRule2").value.trim();
  const r3 = document.getElementById("subRule3").value.trim();

  if (!name || !desc || !pass) {
    showToast("Please fill in name, description, and mod password.", "error");
    return;
  }
  if (!/^[a-zA-Z0-9_]+$/.test(name)) {
    showToast("Name must be alphanumeric only (underscores allowed).", "error");
    return;
  }
  if (name.length < 3) { showToast("Name must be at least 3 characters.", "error"); return; }
  if (name.length > 21) { showToast("Max 21 characters.", "error"); return; }
  if (pass.length < 6) {
    showToast("Mod password must be at least 6 characters.", "error");
    return;
  }
  // Community name, description, and rules always enforce NSFW filter
  if (containsNSFWStrict(name) || containsNSFWStrict(desc)) {
    showToast("⚠️ Community name or description contains inappropriate language.", "error");
    return;
  }
  // isForbiddenCommunityName normalizes leet-speak / homoglyphs before checking
  // reserved slugs, so "Genera1" and "G3neral" are also blocked.
  if (isForbiddenCommunityName(name)) {
    showToast("⚠️ That community name is reserved or already taken.", "error");
    return;
  }
  for (const r of [r1, r2, r3].filter(Boolean)) {
    if (containsNSFWStrict(r)) {
      showToast("⚠️ A community rule contains inappropriate language.", "error");
      return;
    }
  }

  const slug = name.toLowerCase();

  const createBtn = document.getElementById("createSubmitBtn");
  createBtn.textContent = "Checking…";
  createBtn.disabled = true;

  try {
    // Live Firestore check — not cache — so stale data can't be exploited
    const existing = await getDocs(
      query(collection(db, "subreddits"), where("slug", "==", slug), limit(1))
    );
    if (!existing.empty) {
      showToast("A community with that name already exists!", "error");
      createBtn.textContent = "Create Community";
      createBtn.disabled = false;
      return;
    }

    createBtn.textContent = "Creating…";
    const hash = await hashPassword(pass);
    const coHash = coPass ? await hashPassword(coPass) : null;
    const rules = [r1, r2, r3].filter(Boolean);

    const docPayload = {
      name, slug, description: desc,
      icon: selectedIcon, color: selectedColor,
      modPasswordHash: hash,
      memberCount: 1,
      rules: rules.length ? rules : ["Be respectful", "No spam"],
      createdAt: serverTimestamp(),
      isDefault: false
    };
    if (coHash) docPayload.coModPasswordHash = coHash;

    await addDoc(collection(db, "subreddits"), docPayload);

    trackEvent("communities").catch(() => {});
    sessionStorage.removeItem(SUBS_CACHE_KEY);
    sessionStorage.removeItem(HOT_CACHE_KEY);
    closeCreateModal();

    // Show mod password modal — auto-copy & offer download (P1.1)
    document.getElementById("savedPassword").textContent = pass;
    const coRow = document.getElementById("savedCoPasswordRow");
    if (coPass) {
      document.getElementById("savedCoPassword").textContent = "co-mod: " + coPass;
      if (coRow) coRow.style.display = "flex";
    } else if (coRow) {
      coRow.style.display = "none";
    }
    window.__pendingCommunityName = name;
    window.__pendingCoPass = coPass;
    // Auto-copy primary password to clipboard so even a panicked screenshot user is safe
    try {
      await navigator.clipboard.writeText(pass);
      const btn = document.getElementById("copyPwBtn");
      if (btn) btn.textContent = "✅ Copied";
    } catch (_) { /* clipboard blocked — fall back to manual copy button */ }
    const modal = document.getElementById("passwordModal");
    modal.style.display = "flex";
    document.getElementById("passwordModalDoneBtn").onclick = () => {
      modal.style.display = "none";
      window.location.href = `r.html?sub=${slug}`;
    };
  } catch (err) {
    console.error("Create community failed:", err);
    showToast("Something went wrong. Please try again.", "error");
    createBtn.textContent = "Create Community";
    createBtn.disabled = false;
  }
};

window.copyModPassword = function() {
  const pass = document.getElementById("savedPassword").textContent;
  navigator.clipboard.writeText(pass).then(() => {
    showToast("Password copied! 📋");
    document.getElementById("copyPwBtn").textContent = "✅ Copied";
  });
};

window.copyCoModPassword = function() {
  const pass = (window.__pendingCoPass || "").trim();
  if (!pass) return;
  navigator.clipboard.writeText(pass).then(() => {
    showToast("Co-mod password copied! 📋");
    const btn = document.getElementById("copyCoPwBtn");
    if (btn) btn.textContent = "✅ Co-mod copied";
  });
};

window.downloadModPassword = function() {
  const pass = document.getElementById("savedPassword").textContent;
  const co = (window.__pendingCoPass || "").trim();
  const name = window.__pendingCommunityName || "community";
  const stamp = new Date().toISOString().slice(0, 19).replace("T", " ");
  const lines = [
    `IIT Mandi Campus — Moderator credentials`,
    `Community: r/${name}`,
    `Saved on : ${stamp}`,
    ``,
    `Mod password    : ${pass}`,
  ];
  if (co) lines.push(`Co-mod password : ${co}`);
  lines.push("", "Keep this file safe — these passwords cannot be recovered.");
  const blob = new Blob([lines.join("\r\n")], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `iitmandi-mod-${name}.txt`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 200);
  showToast("Backup downloaded ⬇️");
};

/* ── TRENDING KEYWORDS ── */
const STOP_WORDS = new Set(["the","a","an","is","are","was","were","be","been","being","in","on","at","to","for","of","with","by","from","and","or","but","not","no","it","its","this","that","these","those","i","me","my","we","our","you","your","he","she","they","them","their","has","have","had","do","does","did","will","would","can","could","should","may","might","so","if","than","too","very","just","about","what","how","who","when","where","why","which","there","here","out","up","all","also","into","over","after","before","more","some","any","each","new","like","get","got","make","go","going","know","see","want","look","first","now","only","then","back","even","think","much","really","because","right","still","own","need","said","say","well","come","take","way","been","many","most","between","both","through","during","while","which"]);

function extractTrendingKeywords(posts) {
  const container = document.getElementById("trendingKeywords");
  if (!container) return;
  const freq = {};
  posts.forEach(p => {
    const words = (p.message || "").toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/);
    words.forEach(w => {
      if (w.length >= 4 && !STOP_WORDS.has(w)) freq[w] = (freq[w] || 0) + 1;
    });
  });
  const top = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 5).filter(e => e[1] >= 2);
  if (top.length === 0) return;
  container.style.display = "flex";
  container.innerHTML = `<span class="trending-label">Trending:</span> ` +
    top.map(([w]) => `<button type="button" class="trending-tag" onclick="document.getElementById('communitySearch')&&(document.getElementById('communitySearch').value='${escapeHtml(w)}');document.getElementById('communitySearch')?.dispatchEvent(new Event('input'))">${escapeHtml(w)}</button>`).join("");
}

/* ── KEYBOARD SHORTCUTS (home page) ── */
document.addEventListener("keydown", e => {
  // Ignore when typing in an input/textarea or modal is open
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") {
    // Escape in search input clears search
    if (e.key === "Escape" && (document.activeElement.id === "communitySearch" || document.activeElement.id === "mobileSearch")) {
      e.preventDefault();
      window.clearGlobalSearch();
      document.activeElement.blur();
    }
    return;
  }
  if (document.querySelector(".modal-overlay[style*='flex']")) return;

  switch (e.key) {
    case "/":       // Focus search (pick visible input)
      e.preventDefault();
      (document.getElementById("mobileSearch")?.offsetParent
        ? document.getElementById("mobileSearch")
        : document.getElementById("communitySearch"))?.focus();
      break;
    case "n":       // New community
      e.preventDefault();
      window.openCreateModal();
      break;
    case "1":       // Switch tabs
      e.preventDefault();
      window.switchTab("communities");
      break;
    case "2":
      e.preventDefault();
      window.switchTab("hot");
      break;
    case "3":
      e.preventDefault();
      window.switchTab("trending");
      break;
    case "4":
      e.preventDefault();
      window.switchTab("joined");
      break;
    case "r":       // Surprise me (random)
      e.preventDefault();
      window.surpriseMe();
      break;
    case "Escape":  // Clear search if active
      if (document.getElementById("searchResultsSection")?.style.display !== "none") {
        window.clearGlobalSearch();
      }
      break;
  }
});

init();

/* ── SUMMER BUS-SCHEDULE BADGE on Bus Tracker strip ───────────────────
   Shows a subtle "🌞 Summer schedule" tag during the May 11 → Aug 2 window
   so students don't need to open bus.html to learn the timings shifted. */
(async function tagBusStripIfSummer() {
  try {
    const strip = document.getElementById("busStrip");
    if (!strip) return;
    const { isSummerSchedule } = await import("./bus-data.js");
    if (!isSummerSchedule()) return;
    const tag = document.createElement("span");
    tag.className = "marketplace-strip-sub";
    tag.style.cssText = "display:inline-block;margin-left:8px;background:var(--accent);color:#fff;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:700";
    tag.textContent = "🌞 Summer";
    strip.querySelector("strong")?.after(tag);
  } catch (_) {}
})();

/* ── NEXT CLASS PILL + LIVE TILE SUBTITLE ────────────────────────────
   Reads the student's own timetable (localStorage, zero network) and
   answers "where am I meant to be next" without a tap. Silent no-op for
   anyone who hasn't set a timetable up. */
(async function loadNextClass() {
  try {
    const pill = document.getElementById("nextClassPill");
    const sub = document.getElementById("timetableStripSub");
    if (!pill && !sub) return;

    const m = await import("./timetable-store.js");
    const store = m.loadStore();
    if (!store.courses.length && !store.events.length) return;

    const state = m.nextUp(store);
    const upcoming = m.nextClassAnyDay(store);
    const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const pretty = t => {
      const [h, mm] = String(t).split(":").map(Number);
      const ap = h >= 12 ? "pm" : "am";
      const hh = h % 12 === 0 ? 12 : h % 12;
      return mm ? `${hh}:${String(mm).padStart(2, "0")}${ap}` : `${hh}${ap}`;
    };

    let text = "";
    if (state.current) {
      text = `🎓 Now — ${state.current.code}${state.current.room ? " · " + state.current.room : ""}`;
    } else if (state.hop && state.minsToLeave !== null && state.minsToLeave <= 45) {
      const dir = state.hop.to === "N" ? "North" : "South";
      text = state.minsToLeave <= 0
        ? `🚌 Leave now for ${state.next.code} — shuttle to ${dir}`
        : `🚌 Leave in ${state.minsToLeave} min — ${state.next.code}, ${dir} Campus`;
    } else if (state.next) {
      const mins = state.minsToNext;
      const when = mins < 60 ? `in ${mins} min` : `at ${pretty(state.next.start)}`;
      text = `🎓 Next — ${state.next.code} ${when}${state.next.room ? " · " + state.next.room : ""}`;
    } else if (upcoming) {
      const d = new Date(upcoming.iso + "T12:00:00");
      const when = upcoming.daysAhead === 1 ? "tomorrow" : DAY[d.getDay()];
      text = `🎓 Next class ${when} — ${upcoming.block.code} ${pretty(upcoming.block.start)}`;
    }

    if (!text) return;

    if (pill) {
      pill.textContent = text;
      pill.style.display = "inline-flex";
      pill.style.cursor = "pointer";
      pill.onclick = () => { window.location.href = "study/timetable.html"; };
    }
    if (sub) {
      // Same answer on the tile, minus the leading emoji.
      sub.textContent = text.replace(/^\S+\s/, "");
    }
  } catch (_) { /* timetable module unavailable — leave the page as-is */ }
})();

/* ── EXAM COUNTDOWN PILL (Phase 3) ───────────────────────────────────
   Pulls Exam / Deadline events from calendar-data.js and shows the
   nearest one as a small pill at the top of the home page. */
(async function loadExamCountdown() {
  try {
    const el = document.getElementById("examCountdownPill");
    if (!el) return;
    const mod = await import("./calendar-data.js");
    const events = mod.ACADEMIC_EVENTS || mod.ACADEMIC_EVENTS_2026 || [];
    if (!Array.isArray(events) || !events.length) return;

    // Use a YYYY-MM-DD comparison so an event happening *today* (whose
    // timestamp is technically "midnight, already in the past" by the time
    // a student opens the app) is still treated as today, not skipped.
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const todayStr = `${yyyy}-${mm}-${dd}`;
    const todayMidnight = new Date(`${todayStr}T00:00:00`).getTime();

    const interesting = events
      .filter(e => e.start && e.start >= todayStr && /exam|deadline/i.test(e.type || ""))
      .sort((a, b) => a.start.localeCompare(b.start));
    if (!interesting.length) return;
    const next = interesting[0];
    const eventMidnight = new Date(`${next.start}T00:00:00`).getTime();
    const days = Math.round((eventMidnight - todayMidnight) / 86400000);
    const label = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
    el.textContent = `⏳ ${next.title || next.type || "Exam/Deadline"} — ${label}`;
    el.style.display = "inline-flex";
    el.onclick = () => { window.location.href = "calendar.html"; };
    el.style.cursor = "pointer";
  } catch (_) { /* calendar-data not loadable — skip silently */ }
})();

/* ── MESS OF THE HOUR (Phase 3, slimmed) ──────────────────────────────
   Only ONE meal at a time, chosen by current hour:
     06:00 – 09:59 → breakfast (today)
     10:00 – 14:59 → lunch (today)        (lunch now shown until 3pm)
     15:00 – 23:59 → dinner (today)       (dinner shown directly after lunch)
     00:00 – 05:59 → dinner (last night's menu)
   Reads `settings/messMenu` for admin overrides; otherwise uses the
   static weekly rotation in mess-menu-data.js. */
(async function loadMessMenu() {
  const card = document.getElementById("messMenuCard");
  if (!card) return;
  const hour = new Date().getHours();

  let mealKey, mealLabel, mealEmoji;
  if (hour >= 6 && hour < 10)               { mealKey = "breakfast"; mealLabel = "Breakfast today";       mealEmoji = "🥐"; }
  else if (hour >= 10 && hour < 15)         { mealKey = "lunch";     mealLabel = "Lunch today";           mealEmoji = "🍛"; }
  else if (hour >= 15)                      { mealKey = "dinner";    mealLabel = "Tonight's dinner";      mealEmoji = "🍽️"; }
  else                                      { mealKey = "dinner";    mealLabel = "Last night's dinner";   mealEmoji = "🍽️"; } // 00:00–05:59

  try {
    const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    // Pre-dawn slot (00:00–05:59) shows last night's dinner → use yesterday's menu key
    const isMorningDinner = mealKey === "dinner" && hour < 6;
    const refDate = new Date();
    if (isMorningDinner) refDate.setDate(refDate.getDate() - 1);
    const menuKey = days[refDate.getDay()];
    let meal = "";

    // 1. Admin override (Firestore)
    try {
      const { doc: docRef, getDoc } = await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js");
      const snap = await getDoc(docRef(db, "settings", "messMenu"));
      if (snap.exists()) meal = ((snap.data()[menuKey] || {})[mealKey] || "").trim();
    } catch (_) { /* fall through to static */ }

    // 2. Static fallback
    if (!meal) {
      const mod = await import("./mess-menu-data.js");
      meal = ((mod.DEFAULT_MESS_MENU?.[menuKey] || {})[mealKey] || "").trim();
    }
    if (!meal) return;

    card.innerHTML = `
      <span class="mess-menu-icon" aria-hidden="true">${mealEmoji}</span>
      <div>
        <div class="mess-menu-label">${mealLabel}</div>
        <div class="mess-menu-body">${escapeHtml(meal)}</div>
      </div>`;
    card.style.display = "flex";
  } catch (_) { /* leave hidden */ }
})();

/* ── LIVE WEATHER CARD (Open-Meteo, keyless free tier) ────────────────
   Compact glass row under the mess card: animated condition scene + temp.
   Tap to expand for feels-like / humidity / wind / rain chance + a Kamand
   hint. Fail-silent: any error keeps the card hidden (zero layout risk).
   Shares its 15-min sessionStorage cache with the bus-map weather layer. */
(async function loadWeather() {
  const card = document.getElementById("weatherCard");
  if (!card) return;
  const KEY = "wx_kamand_v1", TTL = 15 * 60 * 1000;
  const URL = "https://api.open-meteo.com/v1/forecast?latitude=31.78&longitude=76.99" +
    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day" +
    "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FKolkata";
  const kindOf = c =>
    c >= 95 ? "thunder" :
    ((c >= 71 && c <= 77) || c === 85 || c === 86) ? "snow" :
    ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) ? "rain" :
    (c === 45 || c === 48) ? "fog" : c >= 2 ? "cloud" : "clear";
  const labelOf = c => ({ 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Foggy", 48: "Icy fog",
    51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle",
    61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain",
    71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains",
    80: "Light showers", 81: "Showers", 82: "Violent showers", 85: "Snow showers", 86: "Snow showers",
    95: "Thunderstorm", 96: "Thunder + hail", 99: "Thunder + hail" }[c] || "—");
  const emojiOf = (c, day) => {
    const k = kindOf(c);
    return k === "thunder" ? "⛈" : k === "snow" ? "🌨" : k === "rain" ? (c >= 80 ? "🌧" : "🌦")
      : k === "fog" ? "🌫" : k === "cloud" ? (c === 3 ? "☁️" : "⛅") : day ? "☀️" : "🌙";
  };
  const hintOf = (k, rainPct) => {
    if (k === "thunder") return "storm over the valley — stay in, buses may pause";
    if (k === "rain" || rainPct >= 60) return "umbrella day — monsoon road, buses may run late";
    if (k === "snow") return "snow day! layer up, roads go slow ❄️";
    if (k === "fog") return "valley fog — give the shuttle a few extra minutes";
    return "jacket after sunset — Kamand cools down fast";
  };
  // scene: a handful of animated particles matching the condition (CSS keyframes)
  const sceneHtml = k => {
    const n = (cls, count) => Array.from({ length: count }, (_, i) =>
      `<i class="${cls}" style="--d:${(i * 0.37 % 1.9).toFixed(2)}s;--x:${(7 + i * 89) % 100}%;--s:${(0.6 + (i * 0.13) % 0.7).toFixed(2)}"></i>`).join("");
    if (k === "rain")    return `<span class="wx-scene wx-rain">${n("wxdrop", 9)}</span>`;
    if (k === "thunder") return `<span class="wx-scene wx-thunder">${n("wxdrop", 9)}<i class="wxbolt">⚡</i></span>`;
    if (k === "snow")    return `<span class="wx-scene wx-snow">${n("wxflake", 9)}</span>`;
    if (k === "fog")     return `<span class="wx-scene wx-fogmist"><i></i><i></i></span>`;
    if (k === "cloud")   return `<span class="wx-scene wx-clouds"><i>☁️</i><i>☁️</i></span>`;
    return `<span class="wx-scene wx-clear"><i class="wxray"></i>${n("wxstar", 5)}</span>`;
  };
  try {
    let data = null;
    try { const c = JSON.parse(sessionStorage.getItem(KEY) || "null"); if (c && Date.now() - c.t < TTL) data = c.data; } catch (_) {}
    if (!data) {
      const res = await fetch(URL);
      if (!res.ok) return;
      data = await res.json();
      try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), data })); } catch (_) {}
    }
    const cur = data.current, day = data.daily || {};
    if (!cur || cur.temperature_2m == null) return;
    const k = kindOf(cur.weather_code);
    const hi = Array.isArray(day.temperature_2m_max) ? Math.round(day.temperature_2m_max[0]) : null;
    const lo = Array.isArray(day.temperature_2m_min) ? Math.round(day.temperature_2m_min[0]) : null;
    const rainPct = Array.isArray(day.precipitation_probability_max) ? day.precipitation_probability_max[0] : null;
    card.className = `weather-card wx-${k}${cur.is_day ? "" : " wx-night"}`;
    card.innerHTML = `
      ${sceneHtml(cur.is_day || k !== "clear" ? k : "clear")}
      <div class="wx-row">
        <span class="wx-icon" aria-hidden="true">${emojiOf(cur.weather_code, cur.is_day)}</span>
        <span class="wx-temp">${Math.round(cur.temperature_2m)}°</span>
        <span class="wx-cond">${labelOf(cur.weather_code)}</span>
        <span class="wx-hilo">${hi != null && lo != null ? `${hi}°/${lo}°` : ""}</span>
        <span class="wx-chev" aria-hidden="true">▾</span>
      </div>
      <div class="wx-detail">
        <span>🌡 feels ${Math.round(cur.apparent_temperature)}°</span>
        <span>💧 ${cur.relative_humidity_2m}%</span>
        <span>🍃 ${Math.round(cur.wind_speed_10m)} km/h</span>
        ${rainPct != null ? `<span>🌧 ${rainPct}% today</span>` : ""}
        <span class="wx-hint">${hintOf(k, rainPct || 0)}</span>
      </div>`;
    const toggle = () => card.classList.toggle("open");
    card.addEventListener("click", toggle);
    card.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
    card.style.display = "block";
  } catch (_) { /* leave hidden */ }
})();

/* ── MOBILE SIDEBAR AUTO-CLOSE (P1.15) ──────────────────────────────── */
document.addEventListener("click", e => {
  const link = e.target.closest(".sidebar-col a, .sidebar-col button");
  if (!link) return;
  // Only when the sidebar is in drawer mode (mobile / explicit open class)
  const sidebar = document.querySelector(".sidebar-col");
  if (!sidebar) return;
  if (sidebar.classList.contains("open") || window.innerWidth < 900) {
    sidebar.classList.remove("open");
    document.body.classList.remove("sidebar-open");
  }
});

/* ── Pull-to-refresh (mobile touch) ── */
(function initPTR() {
  const ptr = document.getElementById("ptrIndicator");
  if (!ptr) return;
  let startY = 0, pulling = false;
  document.addEventListener("touchstart", e => {
    if (window.scrollY === 0) { startY = e.touches[0].clientY; pulling = true; }
  }, { passive: true });
  document.addEventListener("touchmove", e => {
    if (!pulling) return;
    const dy = e.touches[0].clientY - startY;
    if (dy > 30 && dy < 150) {
      ptr.classList.add("visible");
    } else {
      ptr.classList.remove("visible");
    }
  }, { passive: true });
  document.addEventListener("touchend", () => {
    if (ptr.classList.contains("visible")) {
      ptr.classList.add("loading");
      sessionStorage.removeItem("cachedSubs");
      setTimeout(() => location.reload(), 600);
    }
    pulling = false;
    startY = 0;
  }, { passive: true });
})();
