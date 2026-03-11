/* notifications.js — auto-runs when imported. Listens for unread messages
   and updates the #msgBadge / #navMsgBtn in the navbar. */
import { db, getDeviceId } from "./firebase-config.js";
import {
  collection, query, where, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const myId = getDeviceId();

onSnapshot(
  query(collection(db, "messages"), where("receiverId", "==", myId)),
  snap => {
    let unread = 0;
    snap.forEach(d => { if (d.data().read === false) unread++; });

    const badge = document.getElementById("msgBadge");
    if (!badge) return;
    badge.textContent = unread > 9 ? "9+" : String(unread);
    badge.style.display = unread > 0 ? "inline-flex" : "none";

    const btn = document.getElementById("navMsgBtn");
    if (btn) btn.classList.toggle("has-messages", unread > 0);
  },
  () => {} // silently fail if no index yet
);
