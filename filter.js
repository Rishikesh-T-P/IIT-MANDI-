/**
 * Content Filter — IIT Mandi Campus
 * Filters NSFW content in English, Hindi (Devanagari), and Hindi/South Indian written in Roman/English letters.
 * Also prevents impersonation usernames (admin, owner, mod, etc.)
 * Covers obfuscation: spaced letters (f u c k), leet speak (f4ck), homoglyphs, repeated chars (fuuuck).
 */

/* ── ENGLISH BAD WORDS ── */
const EN_WORDS = [
  // F-word family
  "fuck","fucker","fucked","fucking","fucks","fuckoff","fuckup","fuckyou","fucktard",
  "motherfuck","motherfucker","mf","stfu","wtf","gtfo","afuck","clusterfuck",
  // S-word
  "shit","shitty","shithead","bullshit","horseshit","dumbshit","dipshit","apeshit",
  // B-words
  "bitch","bitches","bitching","bitchy","son of a bitch","sob","bitchass",
  "bastard","bastards","bastardly",
  // A-word (standalone — avoid "class","mass" false positives via boundary check)
  "asshole","jackass","dumbass","smartass","asswipe","assclown","assfuck","asslicker",
  // C-words
  "cunt","cunts","cuntface",
  "cock","cocks","cocksucker","cockhead","cocksucking",
  // D-words
  "dick","dicks","dickhead","dickheads","dickface","dicksuck",
  // P-word
  "pussy","pussies","pussyass",
  // W-words
  "whore","whores","whorish","whorebag","whoremonger",
  "slut","slutty","sluts","slutbag","manslut",
  // Rape / violence
  "rape","rapist","raping","raped","gang rape","gangrape","molestation","molest",
  "i will rape","ill rape","wanna rape","lets rape","sexual assault",
  // Slurs
  "nigger","nigga","nigg","nig","faggot","fag","dyke","tranny","trannies",
  "retard","retarded","spastic","spaz","mongrel",
  "chink","gook","wetback","towelhead","sandnigger","zipperhead",
  "kike","spic","coon","cracker","honky",
  // Explicit body parts (standalone — avoid medical contexts where possible)
  "penis","vagina","vulva","clitoris","clit","scrotum","testicles","labia",
  "anus","arse","arsehole",
  // Sex acts
  "anal","blowjob","handjob","cumshot","cum","jizz","creampie","facial",
  "fisting","rimjob","rimming","gangbang","threesome","orgy","squirt","squirting",
  "ejaculate","ejaculation","penetrate","penetration","intercourse",
  // Porn / adult content
  "porn","porno","pornography","pornhub","xvideos","xnxx","xhamster","redtube",
  "onlyfans","only fans","camgirl","cam girl","camshow","cam show","livesex",
  "xxx","x-rated","adult film","adult video","sex tape","sextape",
  // Body / explicit
  "boobs","boob","tits","tit","titties","titty","nipple","nipples","areola",
  "erection","boner","hardon","hard on","woody","cum stain",
  // Sex solicitation
  "nude","nudes","naked","send nudes","send pics","send photo","share nudes",
  "wanna fuck","want to fuck","lets fuck","wanna sex","want sex","will you fuck",
  "fuck me","fuck you","fuck her","fuck him",
  "hookup","hook up","one night stand","friends with benefits","fwb",
  "sex chat","sexting","dirty chat","naughty chat",
  // Masturbation
  "masturbate","masturbation","masturbating","jerk off","jerkoff","beat off",
  "finger yourself","fap","wank","wanker","wanking",
  // Devices / explicit items
  "dildo","dildos","vibrator","butt plug","buttplug","anal beads","sex toy","fleshlight",
  // Drugs / self-harm (overlap with prohibited, but keep for NSFW check)
  "overdose","od yourself",
  // Death threats / self-harm
  "kill yourself","kys","go die","kill urself","end yourself","hang yourself",
  "jump off","slit your wrists","go kill","i will kill you","i'll kill you",
  "suicide","suicidal","self harm","selfharm","cut yourself",
  // Explicit fetish terms
  "incest","pedophile","pedophilia","pedo","lolicon","loli","shota","child porn","cp",
  "underage","minor","grooming","groom",
  "necrophilia","bestiality","beastiality","zoophilia",
  // Explicit slang for sex
  "getting laid","get laid","laid","bang","banging","nailing","screwing","shagging",
  "smashing","humping","doing it","going down","eating out",
  // Harassment / doxxing
  "doxx","dox","doxxing","doxing","swat","swatting",
  "i know where you live","find your address","leak your info",
];

/* ── HINDI BAD WORDS (Devanagari script) ── */
const HI_DEVA_WORDS = [
  // Motherfucker/sisterfucker variants
  "मादरचोद","मदरचोद","मच","माँ का भोसड़ा","माँ की चुत","माँ चोद","माँ को चोदूँ",
  "बहनचोद","बहनचोदे","बीसी","बहन की चुत","बहन की गांड","बहन चोद",
  // Genitals
  "चुत","चूत","चुतिया","चूतिया","चूतिये","चोत","चुतड़","चुतड",
  "लोडा","लौड़ा","लंड","लुंड","लंडू","लौड़ी","लंड मार","लंड ले",
  "गांड","गाण्ड","गांडू","गंडू","गुदा","गांड मरा","गांड फाड़","गांड में ले",
  "भोसड़ी","भोसडीके","भोसड़ा","भोसड़े","भड़वा","भड़वे","भड़वाई",
  "रंडी","रण्डी","रांड","रंडीखाना","रंडी बाज","रंडी की औलाद",
  "झंट","झांट","झाट","झाटू","झाट के बाल","झांट के बाल",
  // Sex acts
  "चोद","चोदना","चोदू","चोदेगा","चुदाई","चुदवाना","चुदवाओ","चोद दे","चोद दो",
  "मैथुन","सेक्स करना","चुत मारना",
  // Abuses
  "हरामी","हरामजादा","हरामजादे","हरामखोर","हरामिपन","हराम की औलाद",
  "कमीना","कमीने","कमीनी","कमीनों","कमीनेपन",
  "साला","सालाब","साली","सालेकी","साले कमीने",
  "छिनाल","वेश्या","दलाल","कुत्ता","कुतिया","सुअर","सुवर",
  "बकवास","बकलोल","उल्लू","मूर्ख","बेवकूफ",
  "नंगा","नंगी","बेशरम","बेहया","बेहयाई",
  "हरामखोर","कमीनी","कमीनों","मुतना","टट्टी",
  "सूअर की औलाद","कुत्ते की औलाद","नालायक","निकम्मा",
  // Porn / explicit
  "पोर्न","अश्लील","सेक्स वीडियो","नंगी फोटो","नंगा वीडियो",
];

/* ── HINDI BAD WORDS IN ROMAN/ENGLISH TRANSLITERATION ── */
/* These are the ways students commonly type Hindi bad words using English letters */
const HI_ROMAN_WORDS = [
  // Madarchod
  "madarchod","madarchodd","mdrchd","mc","m.c","m/c","maadarchodd",
  "maa ki","maa ki aankh","maa ka","teri maa","teri ma","teri maa ki",
  "maakichut","maa ki chut","maa ki gaand","ma ki aankh","maa chod",
  "teri maa ko","teri maa ki aankh","teri maa ki chut","maa chuda",
  // Behenchod
  "behenchod","behanchod","behnchod","bhnchd","bc","b.c","b/c","bhenchod",
  "teri behen","teri behan","behen ki","behan ki","behen ke","behan ke",
  "behen ki aankh","bhai ki","bhai ke","bsdk","bkl",
  // Chutiya
  "chutiya","chotiya","chutiye","chutiyapa","chutiyagiri","chutyia",
  "chut","choot","chut ke","chut ka","chutmarike","chutad","chutmarani",
  "chutmarika","chodu","chodna","chodoge","chodega","chod do","chod de",
  "choda","chodo","chodunga","chodegi","chudai","chudwana","chudwao",
  // Gaand
  "gaand","gand","gaandu","gandu","gandmasti","gaand mara","gaand maroo",
  "gaand maar","gand maar","gaand fad","gaand me le","teri gaand",
  "gaand marao","gaand maro","teri gand","meri gaand",
  // Loda/Lauda
  "loda","lauda","lavda","lavde","lode","lund","lundd","laude","lawde",
  "lund ka","lode ka","lund maar","lund le","lundiya","lundi","lavda",
  // Bhosdike
  "bhosdike","bhosdi","bhosdiwale","bosdi","bhosda","bhosde","bhosdika",
  "bhosad","bhosdiwali","bhosadike","bhosdichod",
  // Randi
  "randi","raand","randikhana","randi rona","randi ka","randa","rande",
  "randibaaz","randibaz","randi ki aulad","randi ki bachi","randi ke",
  "randi jaisi","randi bana",
  // Harami/Kamina
  "harami","haraami","haramjada","haramzada","haramzade","haramkhor",
  "kamina","kamine","kameena","kameene","kamini","kameen","haramzaade",
  "haramipan","haramipana",
  // Bhadwa/Dalla
  "bhadwa","bhadve","bhadva","bhadvayi","bhaadwa","bhadwai","dalla",
  "dallu","dallal","dallali",
  // Saala/Saali
  "saala","saale","sala","sale","saali","sali","sala kutta","saale kamine",
  // Jhant
  "jhant","jhaat","jhad","jhaant","jhant ke baal","jhaant ke baal",
  // Chhinaal
  "chinal","chhinaal","chhinal","veshya","vesya","dallal","chinaal",
  // Animals as insults
  "kutiya","kutia","kutti","kutte","suar","suwar","suwwar","gadha",
  "gadhe","gadhi","kutte ki aulad","suar ki aulad","gadhe ki aulad",
  "kuttiya","kutta","sali kutiya",
  // Abuse phrases
  "bakwas","baklol","ullu","ulllu","nautanki","haramipan",
  "tatti","tattu","muth marna","mutna","nanga","nangi",
  "besharam","beghairat","betameez","nalayak","nikamma","nikammi",
  "maakichut","teri maa ki","teri behan ki","teri biwi ki",
  // Sexual
  "sextape","nude","nudes","sexy bf","sexy gf","bf video","gf video",
  "sex chat","send nudes","nanga video",
];

/* ── MALAYALAM BAD WORDS (script) ── */
const ML_SCRIPT_WORDS = new Set([
  "ഓത്ത","ഓത്തടി","ഓത്ത മോനെ","ഓത്ത മകനെ",
  "കുണ്ണ","കുണ്ണ മോനെ","കൂതി","കൂതി മോനെ",
  "മൈര്","മൈര","മൈരുകൊണ്ട",
  "തൊഴി","തൊഴിമോനെ",
  "വേശ്യ","വേശ്യേ","തെവടിച്ചി","തേവടിശ്ശി",
  "പൂറ്","പൂറ്റ്","കുണ്ട","കുണ്ടൻ","തൂറ്","തൂറ്റ്",
  "ലൗഡ","ലൗഡേ","ബോക്ക","ബോക്കൻ",
  "ചോദ","ചോദൻ","ലഞ്ജ","വേലക്കാരി",
]);

/* ── MALAYALAM IN ROMAN TRANSLITERATION ── */
const ML_ROMAN_WORDS = [
  // Thayoli (son of a bitch)
  "thayoli","thaayoli","thajoli","thayoliyude","thayolikal","thayoli mone","thayoli makan",
  "ninte ammaye otha","pacha thayoli","ammaye otha","avante thayoli",
  // Otha (fuck)
  "otha","othalakka","oth","ninte amma otha","pacha otha","otha mone","otha paiyan",
  "otharute","njan ninte ammaaye otha",
  // Myru (pubic hair — used as abuse)
  "myru","myre","mairanu","mairu","myrude","myru pole","myru thinnu",
  // Kunna (penis)
  "kunna","kunna mone","kunnada","kunna edutha","kunna pole","kunna thinna",
  "kunnan","kunna vekkan",
  // Kundi / Koodi (vulva)
  "kundi","kund","kundi thooki","koodi","koodiye","koodi mone",
  // Poori (vulva)
  "poori","pori","poorri","poorimone","poorimona","poorukethavan","poori nakkuka",
  "poori mone","poori naai",
  // Thevadichi (prostitute)
  "thevadichi","thevadiya","thewadiya","thevidiya","thevidiyan","thevdiya",
  "thevidicha","thevichi","thevadishshi",
  // Poda/Podi (get lost — used aggressively)
  "poda","podi","poda punde","podi paiye","poda naai","poda myre","podi punde",
  // Other abuses
  "pokiri","kothippayan","kothi","vejanandi","vejanandu",
  "pattiyude","lavada","lavde","lanja mone","lanja","lanjodi",
  "naadan","boka","bokkan","vandi","vandiyan",
  // Porn solicitation in Malayalam context
  "nude foto","nude video","ninte foto","ninte video adikku",
];

/* ── TELUGU BAD WORDS (script) ── */
const TE_SCRIPT_WORDS = new Set([
  "లంజ","లంజా","లంజాకొడుకు","లంజా నాయాల",
  "దెంగు","దెంగుతా","దెంగినా","దెంగబడ్డావు",
  "పూకు","పూకు నాకు","పూకు లో",
  "గుద్ద","గుద్దు","గుద్దుతా",
  "మొడ్డ","మొడ్డ పెట్టు","మొడ్డ తీయి",
  "బూతు","బూతులు","బూతు మాటలు",
  "రండి","రండీ","రంకు","రంకు మొగుడు",
  "వెంగ","వెంగడు","వెంగల",
  "సూళ్ళ","సూలు","సూళ్ళకొడుకు",
  "నీ అమ్మ","నీ అమ్మని","నీ అక్క","నీ చెల్లి",
]);

/* ── TELUGU IN ROMAN TRANSLITERATION ── */
const TE_ROMAN_WORDS = [
  // Dengu (fuck)
  "dengu","dengude","dengey","dengadu","dengudu","dengutanu","dengipota",
  "nee ammani dengu","ammani dengu","denginchukovadaniki",
  // Modda (penis)
  "modda","moddadu","mokka","modda petta","modda teeyi","modda lo pettukoo",
  // Pooku (vagina)
  "pooku","puku","pukulo","nee pooku","nee amma pooku","pooku naaku","pooku lo",
  // Gudda (buttocks/anus)
  "gudda","gudde","guddamida","gudda lo","gudda petta","gudda kొट्टu","gudda meeda",
  // Lanja (prostitute)
  "lanja","lanjodaka","lanja kodaka","lanja koodaka","lanja munda","lanja nayana",
  "lanjaa","lanja kodduka","soole","soolukodduku","sule kodaka",
  // Randi (prostitute)
  "randi","nee amma","nee annaya","nee naana","nee akka","nee chelli",
  // Pichi / abuses
  "pichi nayana","pichi","bokka","venge","vengu","vengu nayana",
  "baadu","cheta baadu","baaduva","nee baaduva","bootha","boodha",
  // Solicitation
  "nude pampinchu","nee photo pampinchu","sex cheyyi","sex matladdam",
];

/* ── KANNADA BAD WORDS (script) ── */
const KN_SCRIPT_WORDS = new Set([
  "ಸೂಳೆ","ಸೂಳೇ","ಸೂಳೆ ಮಗನೆ","ಸೂಳೆ ಮಕ್ಕಳೆ",
  "ಸುಳ್ಳಿ","ಸುಳ್ಳಿಗೆ","ಸುಳ್ಳಿ ತಿಕ",
  "ತಿಕ","ತಿಕ ಮುಚ್ಚು","ತಿಕ ಹೊಡಿ",
  "ಬೊಳಿ","ಬೊಳಿ ಮಗ","ಬೊಳ್ಳಿ",
  "ಗಂಡು","ಗಂಡೆ","ಲಂಡ","ಲಂಡ ತೆಗಿ",
  "ರಂಡಿ","ರಂಡೆ","ರಂಡಿ ಮಗ",
  "ಹಾದರ","ಹಾದರದ ಮಗ","ಹಾದಿ",
  "ನಿನ್ನ ಅಮ್ಮ","ನಿನ್ನ ಅಕ್ಕ","ನಿನ್ನ ಹೆಂಡ್ತಿ",
  "ಕುಂಡಿ","ಕೊಂಡಿ","ಮೈರ",
]);

/* ── KANNADA IN ROMAN TRANSLITERATION ── */
const KN_ROMAN_WORDS = [
  // Sule (prostitute)
  "sule","sulebaga","sule magne","sulemaga","sule magane","sule maklu","suley",
  "sule magana","sule hendi","sule hendthi",
  // Sulli (penis)
  "sulli","sullige","sulligu","sulli tika","oota sulli","sulli tika haaku",
  "ninna sulli","sulli tundu",
  // Tika (buttocks/anus)
  "tika","ninna tika","tika tharike","thika","tika thiki","tika haaku","tika bidusu",
  "tika mele","tika seri","boli tika",
  // Boli (vagina)
  "boli","madaga","madagane","boli tika","boli maga","boli hendthi",
  "ninna boli","boli naaku","boli lo",
  // Ninna amma/akka insults
  "ninna amma","ninna akka","ninna hende","ninna amma tika","ninna akka boli",
  "ninna amma sulli","ninna amma sule",
  // Gandu/Randi
  "gandu","ganda","gandige","boli gandu","randi","lanja",
  // Other abuses
  "bevarse","hotu","hottu","bejwabdi","salaga","salaganthe",
  "kundi","ninna kundi","ooru tika","ooru boli",
  "mynaa","mairu","myra","maira",
  // Solicitation
  "nude foto kelyuu","sex madona","sex maadona","nude photo kodu",
];

/* ── TAMIL BAD WORDS (script) ── */
const TA_SCRIPT_WORDS = new Set([
  "ஊத","ஊதேன்","ஊது","ஊத பய",
  "சுன்னி","சுன்னிக்கு","சுன்னி எடு",
  "புண்டை","புண்டைக்கு","புண்ட","புண்டை நாய்",
  "தேவடியா","தேவிடியா","தேவடியாள்","தேவடி",
  "கூதி","கூதி மகன்","கூதிக்கு",
  "பூல்","பூலு","பூல் எடு","பூல் வை",
  "ஓழ","ஓத","ஓத பய","ஓத மவனே",
  "நாய்","நாய் மவன்","நாய் பய",
  "தாயோலி","தாயோலி மவன்",
  "அம்மா","நீ அம்மா புண்டை",
]);

/* ── TAMIL IN ROMAN TRANSLITERATION ── */
const TA_ROMAN_WORDS = [
  // Ootha (fuck)
  "ootha","otha","ootha paya","otha payale","oothaadi","ootha mavan","otha mavane",
  "otha payan","ootha pundai","oothuven","ootha paduren",
  // Sunni (penis)
  "sunni","sunnikku","sunniyo","sunniyan","sunni edu","sunni pidi","sunni vaai",
  "sunni kaattu","sunni nakku",
  // Pundai (vagina)
  "pundai","pundaikku","punda","pundai naai","pundai nakku","pundai kaattu",
  "pundai mavan","pundai payale","pundai la",
  // Koodhi (vagina/anus)
  "koodhi","koodi","koodiye","koodhi naai","koodhi mavan","koodhi nakku",
  // Thevdiya (prostitute)
  "thevdiya","thevdiyaa","thevdiaa","thediya","thevidiya","thevdia",
  "thevadiya","thevadichi","thevidiyan","thevdichi",
  // Poda/Podi (get lost — strong form)
  "poda","podi","poda paiyan","podi paiye","poda naai","poda thayoli","podi thevdiya",
  // Thayoli (son of a prostitute)
  "thayoli","thayoli mavan","thayoliyoda","thayoli payan","thaayoli",
  // Naai (dog — used as insult)
  "naai","naai mavan","naai payale","naai paya","naai munda","naai payan",
  // Kaai (testicles — slang)
  "kaai","kaaikaran","kaai vanguga","kaai pidi","kaai nakku",
  // Patti (female dog — insult)
  "patti","pattiku","nai","patti naai","patti paya",
  // Poolu (penis — crude)
  "poolu","poolukku","poolu edu","poolu kaattu","poolu nakku","poolu vaa",
  // Abuses
  "somberi","sombu","somberiga","theru naai","theru naai mavan",
  "avan amma","avaloda amma","nee amma","nee amma pundai","nee amma sunni",
  "kena payan","kena payal","kena payale","enna da",
  // Solicitation
  "nude photo podu","nude anuppu","sex pesalam","sex panalam",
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
    .replace(/[\u200b-\u200f\u202a-\u202e\ufeff\u00ad]/g, "") // zero-width / invisible / soft-hyphen
    // 4. Collapse spaced-out letters: "f u c k", "d.i.l.d.o", "f-u-c-k" → "fuck"/"dildo"
    //    Matches 3+ single chars each separated by 1–3 spaces/dots/dashes/underscores
    .replace(/([a-z])([\s._\-]{1,3}[a-z]){2,}/g, m => m.replace(/[\s._\-]+/g, ""))
    // 5. Leet speak & common substitutions
    .replace(/0/g, "o").replace(/1/g, "i").replace(/3/g, "e")
    .replace(/4/g, "a").replace(/5/g, "s").replace(/7/g, "t").replace(/8/g, "b")
    .replace(/[@]/g, "a").replace(/[!]/g, "i").replace(/\$/g, "s").replace(/[+]/g, "t")
    .replace(/ph/g, "f")  // phuck → fuck, phag → fag
    .replace(/[*_,\-]/g, "") // remove common obfuscators (keep . for domain detection)
    .replace(/\.(?!\d)/g, "") // remove dots not followed by digit
    .replace(/(.)\1{2,}/g, "$1$1"); // collapse repeated chars: fuuuck → fuuck
}

/* ── BUILD COMBINED PATTERN ── */
// Escape regex special chars
function escRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Build one big regex from all word lists
const ALL_BAD_WORDS = [
  ...EN_WORDS, ...HI_ROMAN_WORDS,
  ...ML_ROMAN_WORDS, ...TE_ROMAN_WORDS, ...KN_ROMAN_WORDS, ...TA_ROMAN_WORDS,
];

// We do Devanagari/script separately (exact substring match, no normalization needed)
const HI_DEVA_SET = new Set(HI_DEVA_WORDS.map(w => w.trim()));

// Words that need \b word boundaries to avoid false positives inside innocent
// words (e.g. "rape" in "bootstrapped", "anal" in "analysis", "cum" in "document",
// "ho" in "phoenix", "tit" in "title", "nude" in "denude", "fag" in "fagged-out").
const BOUNDARY_WORDS = new Set([
  "mf","bc","mc","fag","cum","tit","ass","fap","kys","cp",
  "nai","pori","poda","podi","kundi","oth",
  "rape","raped","raping","rapist",
  "anal","nude","nudes","sex","ho","hoe",
  "dick","cock","oral","boner","woody",
]);

const BAD_PATTERN = new RegExp(
  ALL_BAD_WORDS.map(w => {
    const n = escRe(normalize(w));
    // Multi-word phrases: no boundary needed (spaces already act as anchors after normalize strips them)
    // Words prone to false-positive substring matches: wrap in \b
    return (BOUNDARY_WORDS.has(w) ? `\\b${n}\\b` : n);
  }).join("|"),
  "gi"
);

/* ── PROHIBITED MARKETPLACE ITEMS ────────────────────────────────────────── */
// Items that cannot be bought/sold on a college campus marketplace
const PROHIBITED_ITEM_KEYWORDS = [
  // ── English: Drugs / substances ──
  "weed", "ganja", "marijuana", "cannabis", "cocaine", "coke", "heroin", "smack", "meth",
  "mdma", "ecstasy", "lsd", "acid trip", "drugs", "narcotics", "hash", "charas", "bhaang",
  "bhang", "opium", "afim", "doda", "tramadol", "codeine", "ketamine", "whitener",
  // ── English: Tobacco / alcohol (not allowed on IIT campus) ──
  "alcohol", "liquor", "beer", "whisky", "whiskey", "vodka", "rum", "wine", "cigarette",
  "cigar", "tobacco", "gutka", "paan masala", "hookah", "shisha", "vape", "e-cigarette",
  // ── English: Weapons ──
  "knife", "dagger", "sword", "gun", "pistol", "revolver", "rifle", "bullet", "ammo",
  "ammunition", "explosives", "bomb", "grenade", "weapon", "taser", "pepper spray",
  // ── English: Adult / explicit ──
  "escort", "prostitution", "sex service", "adult service", "call girl", "call boy",
  "xxx", "pornography",
  // ── English: Gambling ──
  "gambling", "betting", "satta", "matka",
  // ── English: Counterfeit / pirated ──
  "fake id", "forged", "pirated", "counterfeit",

  // ── Hindi (Roman transliteration): Drugs & alcohol ──
  "daaru", "daru", "sharab", "shraab", "tharra", "desi daru", "desi sharab",
  "nasha", "nashe", "nashebaaz", "chitta",  // chitta = heroin in Punjab slang
  "afeem", "post",                           // opium / post (poppy husk)
  "bidi", "beedi", "bidi cigarette",
  "tambaku", "khaini",                       // smokeless tobacco
  "gaanja", "ganjaa",
  // ── Hindi (Roman): Weapons ──
  "churi", "chhuri", "katta", "pistol",      // katta = country-made gun
  "tammanche", "talwar",

  // ── Malayalam (Roman transliteration): Drugs & alcohol ──
  "madu", "kudivellam", "kudi", "kudiyal",   // alcohol
  "kanjavu", "kanjav",                        // weed/cannabis
  "chaarayam", "kaḷḷu",                      // toddy / local brew
  "kaththi",                                  // knife
  "thupakki",                                 // gun

  // ── Tamil (Roman transliteration): Drugs & alcohol ──
  "sarayam", "saraayam", "kudikkaaran",      // alcohol / drinker
  "kanjaa", "kanjai",                         // weed
  "beedi",                                    // bidi (also in Hindi)
  "sigarettu", "sigaret",
  "kathi",                                    // knife
  "kuthu kathi",                              // stabbing knife

  // ── Telugu (Roman transliteration): Drugs & alcohol ──
  "sarayi", "saraayi",                        // alcohol
  "mandu",                                    // drugs/medicine used as drug
  "madhu",                                    // alcohol
  "gaanja",                                   // weed
  "chuutu",                                   // cigarette (informal)
  "kathi",                                    // knife

  // ── Kannada (Roman transliteration): Drugs & alcohol ──
  "sharayi", "sharaayee",                     // alcohol
  "kallu",                                    // toddy
  "ganja", "gaanja",
  "sigaret", "biidi",
  "chaaku",                                   // knife
];

const PROHIBITED_PATTERN = new RegExp(
  PROHIBITED_ITEM_KEYWORDS.map(w => w.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&")).join("|"),
  "i"
);

// Indian mobile phone number: +91 or 0 prefix, then 10 digits starting with 6-9
const PHONE_PATTERN = /(?:\+91|0)?[6-9]\d{9}/;
// Email address pattern
const EMAIL_PATTERN = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/;

/**
 * Returns { blocked: false } or { blocked: true, reason: string }.
 * Used to validate marketplace listings for prohibited content.
 */
export function containsProhibitedListing(text) {
  if (!text) return { blocked: false };
  if (PROHIBITED_PATTERN.test(text)) {
    return { blocked: true, reason: "Listing contains a prohibited item (drugs, alcohol, weapons, or adult services are not allowed)." };
  }
  if (PHONE_PATTERN.test(text)) {
    return { blocked: true, reason: "Phone numbers are not allowed in listings. Use the in-app chat to share contact details." };
  }
  if (EMAIL_PATTERN.test(text)) {
    return { blocked: true, reason: "Email addresses are not allowed in listings. Use the in-app chat to share contact details." };
  }
  return { blocked: false };
}

/**
 * Returns true if text contains NSFW/bad-word content.
 * Checks English, Hindi-Roman, and Hindi Devanagari.
 */
/* ── GLOBAL FILTER TOGGLE ────────────────────────────────────────────────────
   Admin can disable the filter site-wide via Firestore settings/global.
   Each page calls loadFilterSetting() on init; result cached 5 min in localStorage.
── */
let _filterEnabled = true; // default on

export function setFilterEnabled(val) {
  _filterEnabled = Boolean(val);
}

function _containsNSFWCore(text) {
  if (!text) return false;
  const norm = normalize(text);
  if (BAD_PATTERN.test(norm)) { BAD_PATTERN.lastIndex = 0; return true; }
  BAD_PATTERN.lastIndex = 0;
  // Script-form direct match (Devanagari, Malayalam, Telugu, Kannada, Tamil)
  for (const wordSet of [HI_DEVA_SET, ML_SCRIPT_WORDS, TE_SCRIPT_WORDS, KN_SCRIPT_WORDS, TA_SCRIPT_WORDS]) {
    for (const w of wordSet) {
      if (text.includes(w)) return true;
    }
  }
  return false;
}

export function containsNSFW(text) {
  if (!_filterEnabled) return false; // admin has disabled the filter globally
  return _containsNSFWCore(text);
}

/**
 * Always checks for NSFW regardless of the global admin filter toggle.
 * Use for features that must always be clean: GIF search, marketplace listings.
 */
export function containsNSFWStrict(text) {
  return _containsNSFWCore(text);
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
  // Always enforce NSFW check on usernames regardless of global filter toggle
  if (_containsNSFWCore(n)) return true;
  return false;
}

/* ── RESERVED COMMUNITY SLUGS ────────────────────────────────────────────────
   Default communities + system paths that must never be re-created.
   Normalized before comparison so leet-speak / homoglyphs are caught too.
   Keep in sync with DEFAULTS in home.js and the reserved list in firestore.rules.
── */
const RESERVED_COMMUNITY_SLUGS = new Set([
  // Default communities
  "general","academics","sports","arts","gaming","food",
  "events","memes","confessions","rants","lostandfound","placements",
  // System / infrastructure paths
  "admin","api","www","app","cdn","static","assets","images","media",
  "mod","moderator","official","support","help","root","dev","bot",
  "login","logout","register","signup","settings","profile","chat",
  "marketplace","notifications","search","explore","home","index",
  "about","contact","terms","privacy","rules","faq","tos",
]);

/**
 * Returns true if a proposed community name is reserved or an obfuscated
 * variant of a reserved name.
 * Uses the same normalize() pipeline as the NSFW filter so leet-speak /
 * homoglyphs / spaced letters are collapsed before comparison.
 */
export function isForbiddenCommunityName(name) {
  if (!name) return false;
  const normalized = normalize(name.trim().toLowerCase());
  if (RESERVED_COMMUNITY_SLUGS.has(normalized)) return true;
  // Check patterns that must not appear in community names at all
  for (const pat of FORBIDDEN_USERNAME_PATTERNS) {
    if (pat.test(name.trim())) return true;
  }
  // Always enforce NSFW check on community names regardless of global filter toggle
  if (_containsNSFWCore(name)) return true;
  return false;
}
