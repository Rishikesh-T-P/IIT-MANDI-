import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {
  getFirestore, collection, addDoc, query, onSnapshot,
  serverTimestamp, updateDoc, doc, increment, orderBy,
  arrayUnion, arrayRemove
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDoo47VhkVWorwUD1v-7oNej2MgWOivMck",
  authDomain: "iit-mandi-valentine.firebaseapp.com",
  projectId: "iit-mandi-valentine",
  storageBucket: "iit-mandi-valentine.firebasestorage.app",
  messagingSenderId: "523586914153",
  appId: "1:523586914153:web:636cd435f9cb80aeae5ff8"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

let allConfessions = [];
let currentFilter = "hot";
let isAdmin = false;
const ADMIN_CODE = "@ADMIN@2029";

/* DEVICE ID */
function getDeviceId() {
  let id = localStorage.getItem("deviceId");
  if (!id) {
    id = "dev-" + Math.random().toString(36).substring(2, 15);
    localStorage.setItem("deviceId", id);
  }
  return id;
}
const deviceId = getDeviceId();

/* NICKNAMES */
const nicknames = [
  "Secret Panda 🐼", "Mystery Tiger 🐯", "Silent Owl 🦉", "Velvet Whisper 🌹",
  "Hidden Heart 💘", "Ghost Romeo 👻", "Midnight Falcon 🌙", "Crimson Soul 🔥",
  "Lost Poet ✍️", "Neon Butterfly 🦋", "Hidden Storm ⛈️", "Shadow Cupid 🏹",
  "Campus Ghost 👀", "Lonely Star ⭐", "Burning Ember 🔥", "Soft Echo 🎵",
  "Pink Phantom 💗", "Wild Wolf 🐺", "Scarlet Dream 🌹", "Velvet Night 🌙",
  "Blushing Comet ☄️", "Golden Sparrow 🕊️", "Hidden Ember 🔥", "Secret Rose 🌹",
  "Moonlit Wanderer 🌙", "Silent Rebel ⚡", "Frosted Flame ❄️", "Hidden Melody 🎶",
  "Dreamy Nomad 🌌", "Crimson Echo 🌹", "Mystic Raven 🐦", "Velvet Mirage 🌫️",
  "Shy Meteor ☄️", "Midnight Whisper 🌃", "Silent Phoenix 🔥", "Hidden Poet 📜",
  "Secret Comet 💫", "Lonely Voyager 🚀", "Blush Monarch 👑", "Velvet Horizon 🌄",
  "Silent Aurora 🌌", "Hidden Spark ⚡", "Shadow Orchid 🌺", "Mystic Panther 🐾",
  "Golden Mirage 🌅", "Burning Rose 🔥", "Silent Wave 🌊", "Hidden Lantern 🏮",
  "Scarlet Breeze 🌬️", "Dream Walker 🌙", "Velvet Shadow 🌑", "Secret Flame 🔥",
  "Hidden Falcon 🦅", "Lost Moon 🌙", "Pink Stardust ✨", "Mystic Ember 🔥"
];

function randomNickname() {
  return nicknames[Math.floor(Math.random() * nicknames.length)];
}

/* TIME AGO */
function timeAgo(ts) {
  if (!ts) return "just now";
  const s = Math.floor((Date.now() - ts.seconds * 1000) / 1000);
  if (s < 60) return s + "s ago";
  const m = Math.floor(s / 60);
  if (m < 60) return m + "m ago";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "h ago";
  return Math.floor(h / 24) + "d ago";
}

/* SEARCH LISTENER */
document.addEventListener("input", function (e) {
  if (e.target.id === "searchInput") render();
});

/* FILTER */
window.setFilter = function (type) {
  currentFilter = type;
  document.querySelectorAll(".filter-btn").forEach(btn => btn.classList.remove("active"));
  const active = document.getElementById("filter-" + type);
  if (active) active.classList.add("active");
  render();
};

/* ADMIN */
window.adminLogin = function () {
  const code = prompt("Enter admin code:");
  if (code === ADMIN_CODE) {
    isAdmin = true;
    alert("Admin mode ON 👑");
    render();
  }
};

/* ADD POST */
window.addConfession = async function () {
  const to = document.getElementById("toInput").value.trim();
  const message = document.getElementById("messageInput").value.trim();
  if (!to || !message) return;

  await addDoc(collection(db, "confessions"), {
    to, message,
    from: randomNickname(),
    likes: 0,
    likedBy: [],
    dislikedBy: [],
    createdAt: serverTimestamp()
  });

  document.getElementById("toInput").value = "";
  document.getElementById("messageInput").value = "";
};

/* UPVOTE */
window.upvote = async function (id) {
  const conf = allConfessions.find(c => c.id === id);
  if (!conf) return;

  const liked = (conf.likedBy || []).includes(deviceId);
  const disliked = (conf.dislikedBy || []).includes(deviceId);

  if (liked) return;

  if (disliked) {
    await updateDoc(doc(db, "confessions", id), {
      likes: increment(2),
      likedBy: arrayUnion(deviceId),
      dislikedBy: arrayRemove(deviceId)
    });
    return;
  }

  await updateDoc(doc(db, "confessions", id), {
    likes: increment(1),
    likedBy: arrayUnion(deviceId)
  });
};

/* DOWNVOTE */
window.downvote = async function (id) {
  const conf = allConfessions.find(c => c.id === id);
  if (!conf) return;

  const liked = (conf.likedBy || []).includes(deviceId);
  const disliked = (conf.dislikedBy || []).includes(deviceId);

  if (disliked) return;

  if (liked) {
    await updateDoc(doc(db, "confessions", id), {
      likes: increment(-2),
      dislikedBy: arrayUnion(deviceId),
      likedBy: arrayRemove(deviceId)
    });
    return;
  }

  await updateDoc(doc(db, "confessions", id), {
    likes: increment(-1),
    dislikedBy: arrayUnion(deviceId)
  });
};

/* DELETE */
window.deleteConfession = async function (id) {
  if (confirm("Delete this post?")) {
    await updateDoc(doc(db, "confessions", id), {
      message: "[Deleted by admin]"
    });
  }
};

/* REALTIME LISTENER */
const q = query(collection(db, "confessions"));
onSnapshot(q, snap => {
  allConfessions = [];
  snap.forEach(d => allConfessions.push({ ...d.data(), id: d.id }));
  render();
});

/* HOT SCORE */
function hotScore(c) {
  const now = Date.now() / 1000;
  const age = now - (c.createdAt?.seconds || now);
  return (c.likes || 0) * 3 - age / 3600;
}

/* RENDER */
function render() {
  const list = document.getElementById("confessionList");
  if (!list) return;
  list.innerHTML = "";

  let sorted = [...allConfessions];

  /* SEARCH */
  const search = document.getElementById("searchInput")?.value?.toLowerCase() || "";
  if (search) {
    sorted = sorted.filter(c =>
      c.to.toLowerCase().includes(search) ||
      c.message.toLowerCase().includes(search) ||
      (c.from || "").toLowerCase().includes(search)
    );
  }

  /* SORT */
  if (currentFilter === "top") {
    sorted.sort((a, b) => (b.likes || 0) - (a.likes || 0));
  } else if (currentFilter === "hot") {
    sorted.sort((a, b) => hotScore(b) - hotScore(a));
  } else {
    sorted.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  }

  if (sorted.length === 0) {
    list.innerHTML = `<div class="empty-state">No posts yet — be the first to post!</div>`;
    return;
  }

  sorted.forEach(c => {
    const upvoted = (c.likedBy || []).includes(deviceId);
    const downvoted = (c.dislikedBy || []).includes(deviceId);
    const score = c.likes || 0;

    const card = document.createElement("div");
    card.className = "post-card";

    card.innerHTML = `
      <div class="vote-col">
        <button class="vote-btn up ${upvoted ? "voted" : ""}" onclick="upvote('${c.id}'); event.stopPropagation();">▲</button>
        <span class="vote-score" style="color:${upvoted ? "#FF4500" : downvoted ? "#7193ff" : "#1c1c1c"}">${score}</span>
        <button class="vote-btn down ${downvoted ? "voted-down" : ""}" onclick="downvote('${c.id}'); event.stopPropagation();">▼</button>
      </div>
      <div class="post-content-col">
        <div class="post-meta">
          ${c.to ? `<span class="post-flair">${c.to}</span>` : ""}
          Posted by <span class="post-author">${c.from}</span>
          <span>•</span>
          <span>${timeAgo(c.createdAt)}</span>
        </div>
        <div class="post-text">${c.message}</div>
        <div class="post-actions">
          <span class="action-btn" onclick="toggleReplies('${c.id}'); event.stopPropagation();">
            💬 <span id="replyCount-${c.id}">0</span> Comments
          </span>
          <span class="action-btn">🔗 Share</span>
          ${isAdmin ? `<span class="action-btn delete" onclick="deleteConfession('${c.id}'); event.stopPropagation();">🗑 Delete</span>` : ""}
        </div>
        <div id="replySection-${c.id}" style="display:none;" class="reply-section">
          <div class="replies" id="replies-${c.id}"></div>
          <div class="reply-input-row">
            <input id="replyInput-${c.id}" placeholder="Add a comment…">
            <button class="btn-primary" onclick="addReply('${c.id}'); event.stopPropagation();">Reply</button>
          </div>
        </div>
      </div>
    `;

    list.appendChild(card);
    loadReplies(c.id);
  });
}

/* TOGGLE REPLIES */
window.toggleReplies = function (id) {
  const s = document.getElementById("replySection-" + id);
  s.style.display = s.style.display === "none" ? "block" : "none";
};

/* ADD REPLY */
window.addReply = async function (confessionId) {
  const input = document.getElementById("replyInput-" + confessionId);
  const text = input.value.trim();
  if (!text) return;

  await addDoc(collection(db, "confessions", confessionId, "replies"), {
    text,
    from: randomNickname(),
    createdAt: serverTimestamp()
  });

  input.value = "";
};

/* LOAD REPLIES */
function loadReplies(confessionId) {
  const repliesRef = query(
    collection(db, "confessions", confessionId, "replies"),
    orderBy("createdAt", "asc")
  );

  onSnapshot(repliesRef, snap => {
    const container = document.getElementById("replies-" + confessionId);
    if (!container) return;

    container.innerHTML = "";
    let count = 0;

    snap.forEach(d => {
      count++;
      const r = d.data();
      const div = document.createElement("div");
      div.className = "reply-card";
      div.innerHTML = `
        <div class="reply-meta">${r.from} • ${timeAgo(r.createdAt)}</div>
        <div class="reply-text">${r.text}</div>
      `;
      container.appendChild(div);
    });

    const countEl = document.getElementById("replyCount-" + confessionId);
    if (countEl) countEl.innerText = count;
  });
}
