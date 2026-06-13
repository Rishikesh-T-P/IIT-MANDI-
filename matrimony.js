import {
  db, getDeviceId, getMyNickname, escapeHtml, showToast, timeAgo,
  loadFeatureToggle, checkDailyLimit, trackEvent, trackFeatureOpen
} from "./firebase-config.js";
trackFeatureOpen("matrimony");
import { containsNSFWStrict } from "./filter.js";
import { compressAndUpload } from "./upload.js";
import { sendDm } from "./dm-2.js";
import {
  collection, getDoc, getDocs, query, orderBy, limit,
  setDoc, updateDoc, doc, serverTimestamp, increment, arrayUnion
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const myId = getDeviceId();
const myNick = getMyNickname();
const CACHE_KEY = "matrimony_cache_v1";
const CACHE_TTL = 3 * 60 * 1000;
const SAVE_KEY = "matrimony_saved_v1";
const COLLECTION = "campusMatrimony";
const VIBE_TAGS = [
  "Music", "Trekking", "Movies", "Study Partner", "Foodie", "Gaming",
  "Fest Buddy", "Deep Talks", "Gym", "Coding", "Books", "Chai"
];
const MOODS = [
  "Open to chat", "Slow replies", "Study season", "Fest mode",
  "Chai walk?", "Just browsing"
];
const ICE_LABELS = {
  evening: "A perfect campus evening is",
  likeIf: "I'll probably like you if",
  opener: "Best way to start a conversation with me"
};
const CONTACT_PATTERNS = [
  /\b\d{10}\b/,
  /(?:\+91|0)?[\s-]?\d{5}[\s-]?\d{5}/,
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
  /(?:instagram|insta|telegram|snapchat|whatsapp|wa\.me|t\.me|discord|phonepe|gpay|upi)/i,
  /(?:dm me on|message me on|text me on|call me|my number|my id is)/i,
  /https?:\/\/|www\./i,
  /@[A-Za-z0-9_.]{3,}/
];

let allProfiles = [];
let currentTab = "all";
let myProfile = null;
let selectedTags = [];
let photoFile = null;
let existingPhotoUrl = "";

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function tsMs(value) {
  if (!value) return 0;
  if (value.seconds) return value.seconds * 1000;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function savedIds() {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY) || "[]"); }
  catch { return []; }
}

function setSavedIds(ids) {
  localStorage.setItem(SAVE_KEY, JSON.stringify([...new Set(ids)]));
}

function displayName(profile) {
  return profile.isAnonymous ? "Anonymous" : (profile.displayName || profile.ownerNick || "Anonymous");
}

function profileIsPublic(profile) {
  return profile.status === "active";
}

function getProfileTime(profile) {
  return Math.max(tsMs(profile.boostedAt), tsMs(profile.updatedAt), tsMs(profile.createdAt));
}

function sortProfiles(list) {
  return [...list].sort((a, b) => getProfileTime(b) - getProfileTime(a));
}

function completeness(profile) {
  if (!profile) return { score: 0, tips: ["Add a profile to join the board."] };
  const checks = [
    ["photo", Boolean(profile.photoUrl), "Add a photo or keep the avatar if you prefer mystery."],
    ["tags", Boolean(profile.vibeTags?.length), "Pick a few vibe tags."],
    ["icebreaker", Boolean(profile.icebreakers && Object.keys(profile.icebreakers).length), "Answer one icebreaker."],
    ["lookingFor", Boolean(profile.lookingFor), "Say what kind of person you are hoping to meet."],
    ["mood", Boolean(profile.mood), "Add a current campus mood."]
  ];
  const done = checks.filter(([, ok]) => ok).length;
  return {
    score: Math.round((done / checks.length) * 100),
    tips: checks.filter(([, ok]) => !ok).map(([, , tip]) => tip).slice(0, 2)
  };
}

function matchScore(profile) {
  if (!myProfile || !profile || profile.ownerId === myId) return null;
  let score = 48;
  const mine = new Set(myProfile.vibeTags || []);
  const theirs = new Set(profile.vibeTags || []);
  const shared = [...mine].filter(tag => theirs.has(tag)).length;
  score += Math.min(30, shared * 10);
  if (myProfile.department && profile.department && myProfile.department.toLowerCase() === profile.department.toLowerCase()) score += 8;
  if (myProfile.state && profile.state && myProfile.state.toLowerCase() === profile.state.toLowerCase()) score += 6;
  if (profile.icebreakers && Object.keys(profile.icebreakers).length) score += 5;
  if (profile.mood) score += 3;
  return Math.max(52, Math.min(96, score));
}

function setCache(data) {
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data })); } catch {}
}

function getCache() {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Date.now() - parsed.ts > CACHE_TTL) return null;
    return parsed.data || null;
  } catch { return null; }
}

function invalidateCache() {
  sessionStorage.removeItem(CACHE_KEY);
}

function hasUnsafeText(text) {
  if (!text) return false;
  return containsNSFWStrict(text) || CONTACT_PATTERNS.some(pattern => pattern.test(text));
}

function validateProfilePayload(payload) {
  if (!payload.gender) return "Please choose boy or girl.";
  if (!payload.loveReason) return "Please add why someone should choose you.";
  if (payload.loveReason.length > 300) return "Your main answer is too long.";
  if (payload.mood && !MOODS.includes(payload.mood)) return "Please choose a valid campus mood.";
  const textFields = [
    payload.displayName, payload.department, payload.state, payload.mood,
    payload.lookingFor, payload.loveReason,
    payload.icebreakers?.evening, payload.icebreakers?.likeIf, payload.icebreakers?.opener
  ];
  if (textFields.some(hasUnsafeText)) {
    return "Profiles cannot include NSFW text, contact info, handles, links, or external chat invites.";
  }
  return "";
}

function renderTagPicker() {
  const picker = document.getElementById("matTagPicker");
  if (!picker) return;
  picker.innerHTML = "";
  VIBE_TAGS.forEach(tag => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mat-tag-option" + (selectedTags.includes(tag) ? " selected" : "");
    btn.textContent = tag;
    btn.onclick = () => {
      if (selectedTags.includes(tag)) selectedTags = selectedTags.filter(t => t !== tag);
      else {
        if (selectedTags.length >= 5) { showToast("Pick up to 5 vibe tags.", "error"); return; }
        selectedTags.push(tag);
      }
      renderTagPicker();
    };
    picker.appendChild(btn);
  });
}

async function init() {
  renderTagPicker();
  const enabled = await loadFeatureToggle("matrimonyEnabled", true);
  if (!enabled) {
    document.getElementById("matPage").innerHTML = `
      <div class="mat-empty">
        <div style="font-size:42px;margin-bottom:10px">♡</div>
        <h2 style="color:var(--text);margin:0 0 8px">Campus Hook is taking a short break</h2>
        <p>The admin has temporarily disabled this feature.</p>
        <a class="btn-primary" href="/" style="display:inline-block;text-decoration:none;margin-top:12px">Back Home</a>
      </div>`;
    return;
  }

  showSafetyBanner();
  await loadProfiles();
}

async function loadProfiles(force = false) {
  try {
    const cached = !force ? getCache() : null;
    if (cached) {
      allProfiles = cached;
    } else {
      const snap = await getDocs(query(
        collection(db, COLLECTION),
        orderBy("updatedAt", "desc"),
        limit(100)
      ));
      allProfiles = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setCache(allProfiles);
    }
    const deterministicSnap = await getDoc(doc(db, COLLECTION, myId));
    if (deterministicSnap.exists() && deterministicSnap.data().status !== "deleted") {
      myProfile = { id: deterministicSnap.id, ...deterministicSnap.data() };
      const existingIdx = allProfiles.findIndex(p => p.id === myId);
      if (existingIdx === -1) allProfiles.unshift(myProfile);
      else allProfiles[existingIdx] = myProfile;
    } else {
      myProfile = null;
    }
    document.getElementById("openProfileBtn").textContent = myProfile ? "Edit Profile" : "Create Profile";
    renderProfileCoach();
    renderCampusPicks();
    renderGrid();
  } catch (e) {
    document.getElementById("matGrid").innerHTML = `<div class="mat-empty">Could not load profiles. Please try again.</div>`;
  }
}

function renderProfileCoach() {
  const el = document.getElementById("profileCoach");
  if (!el) return;
  if (!myProfile || myProfile.status === "deleted") {
    el.innerHTML = `
      <div class="mat-coach-card">
        <div><strong>Your profile is not live yet.</strong><span>Create one, add 3 vibe tags, and you will start appearing in Campus Picks.</span></div>
      </div>`;
    el.style.display = "";
    return;
  }
  const info = completeness(myProfile);
  el.innerHTML = `
    <div class="mat-coach-card">
      <div class="mat-coach-main">
        <div class="mat-coach-top"><strong>Profile strength</strong><span>${info.score}%</span></div>
        <div class="mat-progress"><span style="width:${info.score}%"></span></div>
        <div class="mat-coach-tip">${info.tips.length ? escapeHtml(info.tips.join(" ")) : "Looks ready. Boost once a day to stay fresh."}</div>
      </div>
      <button class="mat-action" onclick="boostMatrimonyProfile('${myProfile.id}', this)">Boost</button>
    </div>`;
  el.style.display = "";
}

function filteredProfiles() {
  const saved = savedIds();
  let list = allProfiles.filter(profileIsPublic);
  if (currentTab === "boy" || currentTab === "girl") list = list.filter(p => p.gender === currentTab);
  if (currentTab === "fresh") {
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    list = list.filter(p => getProfileTime(p) >= weekAgo);
  }
  if (currentTab === "saved") list = list.filter(p => saved.includes(p.id));
  if (currentTab === "mine") list = allProfiles.filter(p => p.ownerId === myId && p.status !== "deleted");
  return sortProfiles(list);
}

function renderCampusPicks() {
  const wrap = document.getElementById("campusPicks");
  const picks = sortProfiles(allProfiles.filter(p =>
    profileIsPublic(p) && p.ownerId !== myId && (p.photoUrl || p.vibeTags?.length || p.icebreakers || p.mood)
  )).slice(0, 5);
  if (!wrap || !picks.length || currentTab === "mine") {
    if (wrap) wrap.style.display = "none";
    return;
  }
  wrap.style.display = "flex";
  wrap.innerHTML = picks.map(p => `
    <button class="mat-pick" onclick="openMatrimonyChat('${encodeURIComponent(p.ownerId)}','${encodeURIComponent(displayName(p))}')">
      <strong>Campus Pick: ${escapeHtml(displayName(p))}</strong>
      <span>${escapeHtml(p.loveReason || "Say hello through chat.")}</span>
    </button>
  `).join("");
}

function starterFor(profile) {
  if (profile.department) return `Ask them about ${profile.department}.`;
  if (profile.vibeTags?.length) return `Start with ${profile.vibeTags[0]}.`;
  if (profile.lookingFor) return "Ask what they are hoping to find.";
  return "Ask what made them write this profile.";
}

function firstIcebreaker(profile) {
  const ice = profile.icebreakers || {};
  const key = ["evening", "likeIf", "opener"].find(k => ice[k]);
  if (!key) return "";
  return `<div class="mat-small"><strong>${ICE_LABELS[key]}:</strong> ${escapeHtml(ice[key])}</div>`;
}

function renderGrid() {
  const grid = document.getElementById("matGrid");
  const list = filteredProfiles();
  const saved = savedIds();
  if (!list.length) {
    grid.innerHTML = `<div class="mat-empty">${currentTab === "saved" ? "No saved profiles yet." : currentTab === "mine" ? "Create your profile and join the board." : "No profiles here yet."}</div>`;
    return;
  }
  grid.innerHTML = "";
  list.forEach(profile => {
    const isMine = profile.ownerId === myId;
    const isSaved = saved.includes(profile.id);
    const isHidden = profile.status === "hidden";
    const name = displayName(profile);
    const initial = (name && name[0]) ? name[0].toUpperCase() : (profile.gender === "girl" ? "G" : "B");
    const photo = profile.photoUrl
      ? `<img class="mat-photo" src="${escapeHtml(profile.photoUrl)}" loading="lazy" alt="${escapeHtml(name)}">`
      : `<div class="mat-photo"><span style="position:relative;z-index:1">${escapeHtml(initial)}</span></div>`;
    const boosted = tsMs(profile.boostedAt) > Date.now() - 24 * 60 * 60 * 1000;
    const score = matchScore(profile);
    const card = document.createElement("article");
    card.className = "mat-card";
    card.id = "mat-" + profile.id;
    card.innerHTML = `
      ${photo}
      <div class="mat-card-body">
        <div class="mat-title-row">
          <div class="mat-name">${escapeHtml(name)}</div>
          <span class="mat-badge">${profile.gender === "girl" ? "Girl" : "Boy"}</span>
          ${isHidden ? '<span class="mat-badge">Hidden</span>' : ""}
          ${boosted ? '<span class="mat-badge hot">Fresh</span>' : ""}
          ${score ? `<span class="mat-badge hot">${score}% match</span>` : ""}
        </div>
        <div class="mat-meta">
          ${profile.department ? `<span class="mat-chip">${escapeHtml(profile.department)}</span>` : ""}
          ${profile.state ? `<span class="mat-chip">${escapeHtml(profile.state)}</span>` : ""}
          ${profile.mood ? `<span class="mat-chip">${escapeHtml(profile.mood)}</span>` : ""}
          <span class="mat-chip muted">${timeAgo(profile.updatedAt || profile.createdAt)}</span>
        </div>
        ${profile.vibeTags?.length ? `<div class="mat-tags">${profile.vibeTags.map(t => `<span class="mat-chip">${escapeHtml(t)}</span>`).join("")}</div>` : ""}
        ${profile.lookingFor ? `<div class="mat-small"><strong>Looking for:</strong> ${escapeHtml(profile.lookingFor)}</div>` : ""}
        <div class="mat-love">${escapeHtml(profile.loveReason || "")}</div>
        ${firstIcebreaker(profile)}
        ${!isMine ? `<div class="mat-small">${escapeHtml(starterFor(profile))}</div>` : `<div class="mat-small">Profile strength: ${completeness(profile).score}%</div>`}
      </div>
      <div class="mat-actions">
        ${isMine ? `
          <button class="mat-action primary" onclick="editMatrimonyProfile('${profile.id}')"><span class="mat-emoji">✎</span> Edit</button>
          <button class="mat-action" onclick="boostMatrimonyProfile('${profile.id}', this)"><span class="mat-emoji">✦</span> Boost</button>
          <button class="mat-action" onclick="toggleMatrimonyHidden('${profile.id}', ${profile.status === "hidden"}, this)"><span class="mat-emoji">${profile.status === "hidden" ? "◉" : "◎"}</span> ${profile.status === "hidden" ? "Show" : "Hide"}</button>
          <button class="mat-action danger" onclick="deleteMatrimonyProfile('${profile.id}', this)"><span class="mat-emoji">✕</span> Delete</button>
        ` : `
          <button class="mat-action rose" onclick="sendMatrimonyRose('${profile.id}', this)" aria-label="Send rose"><span class="mat-emoji">🌹</span> Rose</button>
          <button class="mat-action primary" onclick="openMatrimonyChat('${encodeURIComponent(profile.ownerId)}','${encodeURIComponent(name)}')"><span class="mat-emoji">💬</span> Chat</button>
          <button class="mat-action" onclick="toggleMatrimonySave('${profile.id}', this)" aria-label="Save profile"><span class="mat-emoji">${isSaved ? "♥" : "♡"}</span> ${isSaved ? "Saved" : "Save"}</button>
          <button class="mat-action" onclick="reportMatrimonyProfile('${profile.id}')" aria-label="Report profile"><span class="mat-emoji">🚩</span> Report</button>
        `}
      </div>`;
    grid.appendChild(card);
  });
}

window.setMatrimonyTab = function(tab, el) {
  currentTab = tab;
  document.querySelectorAll(".mat-tab").forEach(btn => btn.classList.remove("active"));
  el?.classList.add("active");
  renderCampusPicks();
  renderGrid();
};

window.openMatrimonyModal = function() {
  const profile = myProfile;
  selectedTags = profile?.vibeTags ? [...profile.vibeTags].slice(0, 5) : [];
  photoFile = null;
  existingPhotoUrl = profile?.photoUrl || "";
  document.getElementById("matModalTitle").textContent = profile ? "Edit Hook Profile" : "Create Hook Profile";
  document.getElementById("matAnonymous").checked = profile ? profile.isAnonymous !== false : true;
  document.getElementById("matDisplayName").value = profile?.isAnonymous === false ? (profile.displayName || myNick) : "";
  document.getElementById("matGender").value = profile?.gender || "";
  document.getElementById("matDepartment").value = profile?.department || "";
  document.getElementById("matState").value = profile?.state || "";
  document.getElementById("matLookingFor").value = profile?.lookingFor || "";
  document.getElementById("matMood").value = profile?.mood || "";
  document.getElementById("matLoveReason").value = profile?.loveReason || "";
  document.getElementById("matLoveCounter").textContent = `${(profile?.loveReason || "").length} / 300`;
  document.getElementById("matIce1").value = profile?.icebreakers?.evening || "";
  document.getElementById("matIce2").value = profile?.icebreakers?.likeIf || "";
  document.getElementById("matIce3").value = profile?.icebreakers?.opener || "";
  const wrap = document.getElementById("matPhotoPreviewWrap");
  const img = document.getElementById("matPhotoPreview");
  if (existingPhotoUrl) {
    img.src = existingPhotoUrl;
    wrap.style.display = "flex";
  } else {
    img.src = "";
    wrap.style.display = "none";
  }
  toggleNameField();
  renderTagPicker();
  document.getElementById("matModal").classList.add("open");
};

window.closeMatrimonyModal = function() {
  document.getElementById("matModal").classList.remove("open");
};

window.toggleNameField = function() {
  const anonymous = document.getElementById("matAnonymous").checked;
  document.getElementById("matNameField").style.display = anonymous ? "none" : "flex";
};

window.previewMatrimonyPhoto = function(input) {
  const file = input.files?.[0];
  if (!file) return;
  photoFile = file;
  const img = document.getElementById("matPhotoPreview");
  if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
  img.src = URL.createObjectURL(file);
  document.getElementById("matPhotoPreviewWrap").style.display = "flex";
};

window.removeMatrimonyPhoto = function() {
  photoFile = null;
  existingPhotoUrl = "";
  const input = document.getElementById("matPhotoPicker");
  const img = document.getElementById("matPhotoPreview");
  if (input) input.value = "";
  if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
  img.src = "";
  document.getElementById("matPhotoPreviewWrap").style.display = "none";
};

window.submitMatrimonyProfile = async function() {
  const lastSave = Number(localStorage.getItem("matrimony_last_save") || "0");
  if (Date.now() - lastSave < 60_000) {
    showToast("Please wait a minute before saving again.", "error");
    return;
  }
  const isAnonymous = document.getElementById("matAnonymous").checked;
  const display = isAnonymous ? "Anonymous" : (document.getElementById("matDisplayName").value.trim() || myNick);
  const payload = {
    ownerId: myId,
    ownerNick: myNick,
    displayName: display.slice(0, 40),
    isAnonymous,
    gender: document.getElementById("matGender").value,
    department: document.getElementById("matDepartment").value.trim().slice(0, 40),
    state: document.getElementById("matState").value.trim().slice(0, 40),
    lookingFor: document.getElementById("matLookingFor").value.trim().slice(0, 160),
    mood: document.getElementById("matMood").value,
    loveReason: document.getElementById("matLoveReason").value.trim().slice(0, 300),
    vibeTags: selectedTags.filter(t => VIBE_TAGS.includes(t)).slice(0, 5),
    icebreakers: {
      evening: document.getElementById("matIce1").value.trim().slice(0, 120),
      likeIf: document.getElementById("matIce2").value.trim().slice(0, 120),
      opener: document.getElementById("matIce3").value.trim().slice(0, 120)
    },
    photoUrl: existingPhotoUrl,
    status: "active",
    updatedAt: serverTimestamp()
  };
  Object.keys(payload.icebreakers).forEach(k => { if (!payload.icebreakers[k]) delete payload.icebreakers[k]; });

  const validation = validateProfilePayload(payload);
  if (validation) { showToast(validation, "error"); return; }
  if (!checkDailyLimit("matrimonyProfile")) return;

  const btn = document.getElementById("matSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Saving...";
  try {
    if (photoFile) {
      btn.textContent = "Uploading photo...";
      payload.photoUrl = await compressAndUpload(photoFile, "matrimony", crypto.randomUUID());
    }

    let target = myProfile?.id === myId ? myProfile : null;
    if (!target) {
      const mineSnap = await getDoc(doc(db, COLLECTION, myId));
      target = mineSnap.exists() ? { id: mineSnap.id, ...mineSnap.data() } : null;
    }

    if (target) {
      await updateDoc(doc(db, COLLECTION, target.id), { ...payload, _ownerAuth: myId });
      myProfile = { ...target, ...payload, id: target.id, updatedAt: { seconds: Math.floor(Date.now() / 1000) } };
      const idx = allProfiles.findIndex(p => p.id === target.id);
      if (idx !== -1) allProfiles[idx] = myProfile;
      else allProfiles.unshift(myProfile);
    } else {
      await setDoc(doc(db, COLLECTION, myId), {
        ...payload,
        boostedAt: serverTimestamp(),
        createdAt: serverTimestamp()
      });
      myProfile = {
        ...payload, id: myId, boostedAt: { seconds: Math.floor(Date.now() / 1000) },
        createdAt: { seconds: Math.floor(Date.now() / 1000) }, updatedAt: { seconds: Math.floor(Date.now() / 1000) }
      };
      allProfiles.unshift(myProfile);
    }

    localStorage.setItem("matrimony_last_save", String(Date.now()));
    invalidateCache();
    setCache(allProfiles);
    closeMatrimonyModal();
    document.getElementById("openProfileBtn").textContent = "Edit Profile";
    renderProfileCoach();
    renderCampusPicks();
    renderGrid();
    showToast("Profile saved. Students can now chat with you.");
  } catch (e) {
    showToast(e.message || "Could not save profile.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Save Profile";
  }
};

window.editMatrimonyProfile = function() {
  openMatrimonyModal();
};

window.openMatrimonyChat = function(ownerId, nick) {
  const id = decodeURIComponent(ownerId);
  if (id === myId) { showToast("That is your own profile.", "error"); return; }
  window.location.href = `chat.html?to=${encodeURIComponent(id)}&nick=${nick}`;
};

window.toggleMatrimonySave = function(profileId, btn) {
  let ids = savedIds();
  if (ids.includes(profileId)) {
    ids = ids.filter(id => id !== profileId);
    if (btn) btn.textContent = "Save";
    showToast("Removed from saved.");
  } else {
    ids.push(profileId);
    if (btn) btn.textContent = "Saved";
    showToast("Saved locally.");
  }
  setSavedIds(ids);
  if (currentTab === "saved") renderGrid();
};

window.sendMatrimonyRose = async function(profileId, btn) {
  const profile = allProfiles.find(p => p.id === profileId);
  if (!profile || profile.ownerId === myId) return;
  const key = `matrimony_rose_${profileId}_${todayKey()}`;
  if (localStorage.getItem(key)) {
    showToast("You already sent a rose to this profile today.", "error");
    return;
  }
  btn.disabled = true;
  try {
    await sendDm({
      p_sender_id: myId,
      p_receiver_id: profile.ownerId,
      p_sender_nick: myNick,
      p_receiver_nick: displayName(profile),
      p_message: "Someone sent you a rose from Campus Hook."
    });
    localStorage.setItem(key, "1");
    trackEvent("messages").catch(() => {});
    showToast("Rose sent to their inbox.");
  } catch (_) {
    showToast("Could not send rose. Try chat instead.", "error");
  } finally {
    btn.disabled = false;
  }
};

window.boostMatrimonyProfile = async function(profileId, btn) {
  const profile = allProfiles.find(p => p.id === profileId && p.ownerId === myId);
  if (!profile) return;
  const last = tsMs(profile.boostedAt);
  if (Date.now() - last < 24 * 60 * 60 * 1000) {
    showToast("You can boost once every 24 hours.", "error");
    return;
  }
  btn.disabled = true;
  try {
    await updateDoc(doc(db, COLLECTION, profileId), {
      boostedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      _ownerAuth: myId
    });
    profile.boostedAt = { seconds: Math.floor(Date.now() / 1000) };
    profile.updatedAt = profile.boostedAt;
    invalidateCache();
    renderProfileCoach();
    renderGrid();
    showToast("Profile boosted.");
  } catch (_) {
    showToast("Boost failed.", "error");
  } finally {
    btn.disabled = false;
  }
};

window.toggleMatrimonyHidden = async function(profileId, isHidden, btn) {
  btn.disabled = true;
  try {
    const nextStatus = isHidden ? "active" : "hidden";
    await updateDoc(doc(db, COLLECTION, profileId), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
      _ownerAuth: myId
    });
    const profile = allProfiles.find(p => p.id === profileId);
    if (profile) {
      profile.status = nextStatus;
      profile.updatedAt = { seconds: Math.floor(Date.now() / 1000) };
    }
    invalidateCache();
    renderProfileCoach();
    renderGrid();
    showToast(nextStatus === "hidden" ? "Profile hidden." : "Profile visible again.");
  } catch (_) {
    showToast("Could not update profile.", "error");
  } finally {
    btn.disabled = false;
  }
};

window.deleteMatrimonyProfile = async function(profileId, btn) {
  if (!confirm("Delete your Campus Hook profile?")) return;
  btn.disabled = true;
  try {
    await updateDoc(doc(db, COLLECTION, profileId), {
      status: "deleted",
      updatedAt: serverTimestamp(),
      _ownerAuth: myId
    });
    allProfiles = allProfiles.filter(p => p.id !== profileId);
    myProfile = null;
    invalidateCache();
    document.getElementById("openProfileBtn").textContent = "Create Profile";
    renderProfileCoach();
    renderGrid();
    showToast("Profile deleted.");
  } catch (_) {
    showToast("Could not delete profile.", "error");
  } finally {
    btn.disabled = false;
  }
};

window.reportMatrimonyProfile = async function(profileId) {
  const profile = allProfiles.find(p => p.id === profileId);
  if (!profile || profile.ownerId === myId) return;
  const key = "reported_hook_" + profileId;
  if (localStorage.getItem(key)) {
    showToast("You've already reported this profile.", "error");
    return;
  }
  const reason = prompt(
    "Why are you reporting this profile?\n\n" +
    "1 = Fake / catfish\n2 = NSFW / Inappropriate\n3 = Harassment\n4 = Spam\n\nEnter number (1-4):"
  );
  if (!reason) return;
  const reasonMap = { "1": "fake", "2": "nsfw", "3": "harassment", "4": "spam" };
  const reasonKey = reasonMap[reason.trim()] || "other";
  try {
    await setDoc(doc(db, "reports", "hook_" + profileId), {
      type: "campus_hook",
      targetDeviceId: profile.ownerId,
      postMessage: (profile.loveReason || profile.lookingFor || "[Campus Hook profile]").slice(0, 150),
      postFrom: displayName(profile),
      reportCount: increment(1),
      reporterIds: arrayUnion(myId),
      reasons: { [reasonKey]: increment(1) },
      lastReportedAt: serverTimestamp()
    }, { merge: true });
    localStorage.setItem(key, "1");
    showToast("🚩 Report submitted. Moderators will review it.");
  } catch (_) {
    showToast("Report failed. Please try again.", "error");
  }
};

function showSafetyBanner() {
  if (localStorage.getItem("mat_safety_seen")) return;
  const grid = document.getElementById("matGrid");
  if (!grid) return;
  const banner = document.createElement("div");
  banner.className = "mat-coach-card";
  banner.style.cssText = "margin:0 0 14px;display:flex;align-items:center;gap:10px;justify-content:space-between";
  banner.innerHTML = `
    <div style="font-size:13px;line-height:1.5">
      <strong>🛡️ Stay safe:</strong> profiles are not verified — never share your phone number, room, or money with someone you haven't met.
      Meet first in public campus spots. Use 🚩 Report on anything sketchy.
    </div>
    <button class="mat-action" style="flex-shrink:0">Got it</button>`;
  banner.querySelector("button").onclick = () => {
    localStorage.setItem("mat_safety_seen", "1");
    banner.remove();
  };
  grid.insertAdjacentElement("beforebegin", banner);
}

window.surpriseMatrimony = function() {
  const candidates = filteredProfiles().filter(p => p.ownerId !== myId && profileIsPublic(p));
  if (!candidates.length) {
    showToast("No profiles to shuffle yet.", "error");
    return;
  }
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  document.getElementById("mat-" + pick.id)?.scrollIntoView({ behavior: "smooth", block: "center" });
};

init();
