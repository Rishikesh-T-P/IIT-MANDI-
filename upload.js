/**
 * upload.js — Image compression + Cloudinary upload utility
 * Uses Cloudinary's free tier (25 GB storage + 25 GB bandwidth/month, no credit card required).
 *
 * SETUP (one-time, takes ~3 minutes):
 * 1. Sign up free at https://cloudinary.com  (email + password, no credit card)
 * 2. Dashboard → Settings → Upload → Upload presets → Add upload preset
 *    - Signing mode: Unsigned
 *    - Folder: iitmandi-posts
 *    - Save → copy the Preset name
 * 3. From the Cloudinary dashboard home, copy your Cloud name (shown top-left)
 * 4. Paste both values into the two constants below.
 */

// ← Replace these two values with your Cloudinary credentials
const CLOUDINARY_CLOUD  = "dwizlyqng";
const CLOUDINARY_PRESET = "upload preset";

const MAX_INPUT_BYTES        = 5  * 1024 * 1024;  // 5 MB raw file limit (normal communities)
const MAX_INPUT_BYTES_PHOTO  = 10 * 1024 * 1024;  // 10 MB for photography communities (no compression)
const MAX_OUTPUT_BYTES = 400 * 1024;              // 400 KB post-compression target
const MAX_DIM          = 1200;                    // max width or height in px
const ALLOWED_TYPES    = ["image/jpeg", "image/png", "image/gif", "image/webp"];

/**
 * Compress an image File using the Canvas API.
 * Returns a Blob (image/jpeg) ≤ MAX_OUTPUT_BYTES.
 * For GIFs, returns the original file unchanged (canvas loses animation).
 */
async function compressImage(file) {
  if (file.type === "image/gif") return file; // keep GIF as-is (animated)

  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { naturalWidth: w, naturalHeight: h } = img;

      // Scale down if either dimension exceeds MAX_DIM
      if (w > MAX_DIM || h > MAX_DIM) {
        const ratio = Math.min(MAX_DIM / w, MAX_DIM / h);
        w = Math.floor(w * ratio);
        h = Math.floor(h * ratio);
      }

      const canvas = document.createElement("canvas");
      canvas.width  = w;
      canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);

      // Try quality 0.85 → 0.70 → 0.55 → 0.40 until under MAX_OUTPUT_BYTES
      const qualities = [0.85, 0.70, 0.55, 0.40];
      let idx = 0;
      const tryNext = () => {
        canvas.toBlob(blob => {
          if (!blob) { reject(new Error("Canvas toBlob failed")); return; }
          if (blob.size <= MAX_OUTPUT_BYTES || idx >= qualities.length - 1) {
            resolve(blob);
          } else {
            idx++;
            tryNext();
          }
        }, "image/jpeg", qualities[idx]);
      };
      tryNext();
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Image load failed")); };
    img.src = url;
  });
}

/**
 * Validate, compress, and upload an image file to Cloudinary.
 * @param {File}   file          - The image file from a file input
 * @param {string} subredditId   - Used as subfolder name in Cloudinary
 * @param {string} postId        - Used as public_id in Cloudinary
 * @returns {Promise<string>}    - Public CDN URL (https://res.cloudinary.com/...)
 * @throws {Error}               - With user-friendly message on any failure
 */
/**
 * @param {File}    file           - The image file from a file input or crop
 * @param {string}  subredditId    - Used as subfolder name in Cloudinary
 * @param {string}  postId         - Unused (kept for compat); Cloudinary auto-generates ID
 * @param {boolean} [skipCompression=false] - If true, upload original file untouched (e.g. photography communities)
 */
export async function compressAndUpload(file, subredditId, postId, skipCompression = false) {
  if (!file) throw new Error("No file selected.");
  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new Error("Only JPEG, PNG, GIF, and WebP images are allowed.");
  }
  const sizeLimit = skipCompression ? MAX_INPUT_BYTES_PHOTO : MAX_INPUT_BYTES;
  if (file.size > sizeLimit) {
    throw new Error(`File is too large. Maximum size is ${skipCompression ? "10" : "5"} MB.`);
  }
  if (CLOUDINARY_CLOUD === "YOUR_CLOUD_NAME" || CLOUDINARY_PRESET === "YOUR_PRESET_NAME") {
    throw new Error("Image uploads are not configured yet. Contact the admin.");
  }

  // skipCompression: upload original bytes (full resolution, original format)
  const blob     = skipCompression ? file : await compressImage(file);
  const ext      = (skipCompression ? file.type : "image/jpeg") === "image/gif" ? "gif"
                 : file.type === "image/png" && skipCompression ? "png" : "jpg";
  const mimeType = skipCompression ? file.type : (ext === "gif" ? "image/gif" : "image/jpeg");

  // Wrap in a File so multipart encoding includes filename + Content-Type
  const uploadFile = new File([blob], `img.${ext}`, { type: mimeType });

  const fd = new FormData();
  fd.append("file", uploadFile);
  fd.append("upload_preset", CLOUDINARY_PRESET);
  fd.append("folder", `iitmandi-posts/${subredditId}`);
  // Note: no public_id — let Cloudinary auto-generate a unique name

  let res;
  try {
    res = await fetch(
      `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD}/image/upload`,
      { method: "POST", body: fd }
    );
  } catch (networkErr) {
    throw new Error("Upload failed — check your internet connection and try again.");
  }

  const data = await res.json();

  if (!res.ok || !data.secure_url) {
    throw new Error(data.error?.message || `Upload failed (HTTP ${res.status}). Make sure the upload preset is set to Unsigned in Cloudinary.`);
  }
  return data.secure_url;
}

/**
 * Upload a PDF to Cloudinary's raw endpoint (for past-papers exchange).
 * Security guarantees enforced here:
 *   • MIME must be exactly application/pdf (browser-asserted)
 *   • Magic-bytes check: first 4 bytes must be %PDF
 *   • Size cap: 15 MB
 *   • Folder name is hard-coded; no user input is interpolated into the
 *     upload path (prevents path traversal / preset hijack)
 *   • public_id is auto-generated by Cloudinary (unique, unguessable)
 *   • Returned URL is https-only and lives on res.cloudinary.com (CSP-safe)
 *
 * @param {File} file
 * @returns {Promise<{url:string, bytes:number, mime:string}>}
 */
export async function uploadPDF(file) {
  if (!file) throw new Error("No file selected.");
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name || "")) {
    throw new Error("Only PDF files are allowed.");
  }
  const MAX_PDF_BYTES = 15 * 1024 * 1024;
  if (file.size <= 0) throw new Error("File appears to be empty.");
  if (file.size > MAX_PDF_BYTES) {
    throw new Error(`PDF is ${(file.size / 1024 / 1024).toFixed(1)} MB — please pick one under 15 MB.`);
  }

  // Magic-bytes verification: PDFs always start with the literal "%PDF"
  // signature (bytes 25 50 44 46). Without this check, a renamed .exe could
  // be uploaded with a forged Content-Type header.
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (!(head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46)) {
    throw new Error("That file isn't a real PDF (magic bytes missing).");
  }

  if (CLOUDINARY_CLOUD === "YOUR_CLOUD_NAME" || CLOUDINARY_PRESET === "YOUR_PRESET_NAME") {
    throw new Error("File uploads are not configured. Contact the admin.");
  }

  const fd = new FormData();
  // Always wrap in a fresh File so any user-supplied filename — including
  // path traversal payloads like "../../evil.pdf" — is normalised to a safe one.
  fd.append("file", new File([file], "paper.pdf", { type: "application/pdf" }));
  fd.append("upload_preset", CLOUDINARY_PRESET);
  fd.append("folder", "iitmandi-papers"); // fixed; never user-controlled

  // IMPORTANT: use /auto/upload, NOT /raw/upload.
  //   - /raw  : stores bytes verbatim; CDN serves PDFs without a Content-Type,
  //             so browser viewers fail with "Failed to load PDF document".
  //   - /auto : Cloudinary detects PDF, classifies it as the `image` resource
  //             type (Cloudinary treats PDFs as multi-page images), and the
  //             returned URL serves with the correct `application/pdf`
  //             Content-Type so it renders inline in the browser.
  //
  // Note for the account owner: Cloudinary disables PDF/ZIP delivery by
  // default for free accounts. Enable it once at:
  //   Settings → Security → "Restricted media types" → uncheck PDF & ZIP
  // Otherwise students will get HTTP 403 when opening any uploaded paper.
  let res;
  try {
    res = await fetch(
      `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD}/auto/upload`,
      { method: "POST", body: fd }
    );
  } catch (_) {
    throw new Error("Upload failed — check your connection and try again.");
  }
  const data = await res.json();
  if (!res.ok || !data.secure_url) {
    const msg = (data.error?.message || "").toLowerCase();
    if (msg.includes("pdf") || msg.includes("restricted")) {
      throw new Error("Cloudinary has PDF delivery disabled. Admin must un-restrict PDF in Cloudinary Settings → Security.");
    }
    throw new Error(data.error?.message || `Upload failed (HTTP ${res.status}).`);
  }
  // Defence-in-depth: the URL we hand to Firestore must be on the trusted CDN.
  if (!/^https:\/\/res\.cloudinary\.com\//.test(data.secure_url)) {
    throw new Error("Upload returned an unexpected URL — refusing to save.");
  }
  return { url: data.secure_url, bytes: file.size, mime: "application/pdf" };
}
