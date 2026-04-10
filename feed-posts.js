import { db } from "./firebase-config.js";
import { doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

function cleanString(value) {
  return typeof value === "string" ? value : "";
}

export function buildFeedPostSummary({
  postId,
  subredditId,
  subredditSlug,
  subredditName,
  subColor,
  subIcon,
  postData,
}) {
  return {
    postId,
    subredditId,
    subredditSlug: cleanString(subredditSlug),
    subredditName: cleanString(subredditName),
    subColor: cleanString(subColor),
    subIcon: cleanString(subIcon),
    authorId: cleanString(postData.authorId),
    from: cleanString(postData.from),
    message: cleanString(postData.message || ""),
    imageUrl: typeof postData.imageUrl === "string" ? postData.imageUrl : null,
    flair: cleanString(postData.flair || ""),
    createdAt: postData.createdAt || serverTimestamp(),
    likes: typeof postData.likes === "number" ? postData.likes : 0,
    commentCount: typeof postData.commentCount === "number" ? postData.commentCount : 0,
    deleted: !!postData.deleted,
  };
}

export async function syncFeedPostSummary(summary) {
  if (!summary?.postId) return;
  await setDoc(doc(db, "feedPosts", summary.postId), summary, { merge: true });
}

export async function syncFeedPostPatch(postId, patch) {
  if (!postId || !patch) return;
  await setDoc(doc(db, "feedPosts", postId), patch, { merge: true });
}
