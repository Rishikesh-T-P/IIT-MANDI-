/**
 * Content Filter — IIT Mandi Campus
 * Filters NSFW content in English, Hindi (Devanagari), and Hindi written in Roman/English letters.
 * Also prevents impersonation usernames (admin, owner, mod, etc.)
 */

/* ── ENGLISH BAD WORDS ── */
const EN_WORDS = [
  "fuck","fucker","fucked","fucking","fucks","motherfucker","mf","stfu",
  "shit","shitty","bullshit","horseshit",
  "bitch","bitches","bitching","son of a bitch","sob",
  "ass","asshole","asses","jackass","dumbass","badass","smartass",
  "bastard","bastards",
  "cunt","cunts",
  "dick","dicks","dickhead","dickheads",
  "cock","cocks","cocksucker",
  "pussy","pussies",
  "whore","whores","whorish",
  "slut","slutty","sluts",
  "rape","rapist","raping","raped",
  "nigger","nigga","faggot","fag","dyke","tranny",
  "retard","retarded","spastic",
  "penis","vagina","anal","anus","porn","porno","pornography",
  "blowjob","handjob","cumshot","cum","jizz","boobs","boob","tits","tit","nipple",
  "sex","sexy","sexting","nude","nudes","naked","masturbate","masturbation","orgasm",
  "dildo","vibrator","condom","horny","erection","boner",
  "kill yourself","kys","go die","kill urself",
  "suicide","suicidal",
];

/* ── HINDI BAD WORDS (Devanagari script) ── */
const HI_DEVA_WORDS = [
  "मादरचोद","मदरचोद","मच","भड़वा","भड़वे","रंडी","रण्डी","रांड",
  "बहनचोद","बहनचोदे","बीसी","चुतिया","चुत","लोडा","लौड़ा","लंड",
  "गांड","गाण्ड","हरामी","हरामजादा","हरामजादे","कमीना","कमीने",
  "साला","सालाब","भोसड़ी","भोसडीके","भड़वा","रंडीखाना","भड़वाई",
  "चोद","चोदना","झंट","झांट","लंडू","गांडू","गंडू","बकवास","बकलोल",
  "छिनाल","वेश्या","दलाल","कुत्ता","कुतिया","सुअर","सुवर",
];

/* ── HINDI BAD WORDS IN ROMAN/ENGLISH TRANSLITERATION ── */
/* These are the ways students commonly type Hindi bad words using English letters */
const HI_ROMAN_WORDS = [
  // Madarchod variations
  "madarchod","madarchod","madarchodd","mdrchd","mc","m.c","m/c",
  "maa ki","maa ki aankh","maa ka","teri maa","teri ma","teri maa ki",
  "maakichut","maa ki chut","maa ki gaand","ma ki aankh",
  // Behenchod variations
  "behenchod","behanchod","behnchod","bhnchd","bc","b.c","b/c",
  "teri behen","teri behan","behen ki","behan ki",
  // Chutiya variations
  "chutiya","chotiya","chutiye","chutiyapa","chutiyagiri","chutyia",
  "chut","choot","chut ke","chut ka","chutmarike","chutad",
  // Gaand variations
  "gaand","gand","gaand","gaandu","gandu","gaandu","gandmasti",
  "gaand mara","gaand maroo","gaand maar","gand maar",
  // Loda/Lauda
  "loda","lauda","lavda","lavde","lode","lund","lund","lundd",
  "laude","lawde","lund ka","lode ka",
  // Bhosdike
  "bhosdike","bhosdi","bhosdiwale","bhosdike","bosdi",
  "bhosda","bhosde","bhosdika",
  // Randi
  "randi","raand","randikhana","randi rona","randi ka",
  "randa","rande","randibaaz","randibaz",
  // Harami/Kamina
  "harami","haraami","haramjada","haramzada","haramzade",
  "haramkhor","kamina","kamine","kameena","kameene",
  "kamini","kameen",
  // Bhadwa
  "bhadwa","bhadve","bhadva","bhadvayi","bhaadwa","bhadwai",
  // Other common ones
  "saala","saale","sala","sale","saali","sali",
  "jhant","jhaat","jhad","jhaant",
  "chinal","chhinaal","chhinal","veshya","vesya","dallal",
  "kutiya","kutia","kutti","kutte","suar","suwar","suwwar",
  "chodo","chodna","chodoge","chodega","chod do","chod de",
  "bakwas","baklol","ullu","ulllu","gadha","gadhe","gadhi",
  "nautanki","mast","haramipan",
  // Sexual
  "sextape","nude","nudes","sexy bf","sexy gf","bf video","gf video",
];

/* ── IMPERSONATION / AUTHORITY USERNAMES ── */
const FORBIDDEN_USERNAME_PATTERNS = [
  /\badmin\b/i,
  /\bowner\b/i,
  /\bmod\b/i,
  /\bmoderator\b/i,
  /\bstaff\b/i,
  /\bofficial\b/i,
  /\bsupport\b/i,
  /\bhelp\b/i,
  /\bsystem\b/i,
  /\biitmandi\b/i,
  /\biit.?mandi\b/i,
  /\bcampus.?admin\b/i,
  /\bdev\b/i,
  /\broot\b/i,
  /\bsuperuser\b/i,
  /\bsuperadmin\b/i,
  /\bverified\b/i,
  /\bbot\b/i,
];

/* ── HOMOGLYPH MAP: Cyrillic/Greek chars that look like Latin ── */
const HOMOGLYPHS = {
  "а":"a","е":"e","о":"o","р":"p","с":"c","у":"y","х":"x", // Cyrillic
  "і":"i","ї":"i","ј":"j","ѕ":"s",
  "α":"a","β":"b","ε":"e","ι":"i","ο":"o","ρ":"p","τ":"t","υ":"u","χ":"x", // Greek
  "ƒ":"f","ℱ":"f","ℬ":"b","ℂ":"c","ℰ":"e","ℊ":"g","ℋ":"h","ℎ":"h",
};
const HOMOGLYPH_RE = new RegExp(`[${Object.keys(HOMOGLYPHS).join("")}]`, "g");

/* ── NORMALIZE: strip spaces, punctuation, zero-width chars, leet speak ── */
function normalize(text) {
  return text
    // 1. NFKD decomposition → strip combining diacritics (e.g. f̆ŭc̆k → fuck)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/g, "")
    // 2. NFKC to collapse ligatures, fullwidth chars, etc.
    .normalize("NFKC")
    // 3. Replace look-alike Cyrillic/Greek homoglyphs
    .replace(HOMOGLYPH_RE, ch => HOMOGLYPHS[ch] || ch)
    .toLowerCase()
    .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, "") // zero-width / invisible
    .replace(/0/g, "o").replace(/1/g, "i").replace(/3/g, "e")
    .replace(/4/g, "a").replace(/5/g, "s").replace(/8/g, "b")
    .replace(/[@]/g, "a").replace(/[!]/g, "i").replace(/\$/g, "s")
    .replace(/[*_.,-]/g, "") // remove common obfuscators
    .replace(/(.)\1{2,}/g, "$1$1"); // collapse repeated chars: fuuuck → fuuck
}

/* ── BUILD COMBINED PATTERN ── */
// Escape regex special chars
function escRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Build one big regex from all word lists
const ALL_BAD_WORDS = [...EN_WORDS, ...HI_ROMAN_WORDS];

// We do Devanagari separately (exact substring match after normalization is sufficient)
const HI_DEVA_SET = new Set(HI_DEVA_WORDS.map(w => w.trim()));

const BAD_PATTERN = new RegExp(
  "(" + ALL_BAD_WORDS.map(w => escRe(normalize(w))).join("|") + ")",
  "gi"
);

/**
 * Returns true if text contains NSFW/bad-word content.
 * Checks English, Hindi-Roman, and Hindi Devanagari.
 */
export function containsNSFW(text) {
  if (!text) return false;
  const norm = normalize(text);
  if (BAD_PATTERN.test(norm)) { BAD_PATTERN.lastIndex = 0; return true; }
  BAD_PATTERN.lastIndex = 0;
  // Devanagari direct match
  for (const w of HI_DEVA_SET) {
    if (text.includes(w)) return true;
  }
  return false;
}

/**
 * Replaces bad words with *** in the text (for display, not used currently — rejection is preferred).
 */
export function censorText(text) {
  if (!text) return text;
  // Devanagari replacement
  let result = text;
  for (const w of HI_DEVA_SET) {
    result = result.split(w).join("***");
  }
  // Roman/English replacement (word-level, preserve casing structure)
  result = result.replace(BAD_PATTERN, match => "*".repeat(match.length));
  BAD_PATTERN.lastIndex = 0;
  return result;
}

/**
 * Returns true if the username is a reserved/impersonation name.
 * Prevents names like "Admin", "Mod", "IITMandi Official", etc.
 */
export function isForbiddenUsername(name) {
  if (!name) return false;
  const n = name.trim();
  for (const pat of FORBIDDEN_USERNAME_PATTERNS) {
    if (pat.test(n)) return true;
  }
  // Also check if it contains NSFW
  if (containsNSFW(n)) return true;
  return false;
}
