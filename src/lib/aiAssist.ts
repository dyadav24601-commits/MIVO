export type Chapter = { time: number; label: string };

export type AIPack = {
  chapters: Chapter[];
  hashtags: string[];
  takeaways: string[];
};

export const fmtStamp = (s: number) => {
  const total = Math.max(0, Math.floor(s));
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return m + ":" + (sec < 10 ? "0" : "") + sec;
};

export const readDuration = (file: File): Promise<number> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    v.playsInline = true;
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      v.onloadedmetadata = null;
      v.ondurationchange = null;
      v.ontimeupdate = null;
      v.onerror = null;
      try {
        v.removeAttribute("src");
        v.load();
      } catch {
        // ignore cleanup error
      }
      URL.revokeObjectURL(url);
    };

    const finishOk = (seconds: number) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Number.isFinite(seconds) && seconds > 0 ? seconds : 0);
    };

    const finishErr = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const timer = window.setTimeout(() => {
      if (Number.isFinite(v.duration) && v.duration > 0) {
        finishOk(v.duration);
      } else {
        finishErr(new Error("metadata read timeout"));
      }
    }, 10000);

    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration) && v.duration > 0) {
        finishOk(v.duration);
        return;
      }
      // Some mobile/WebM recordings report Infinity until seeking triggers durationchange
      if (v.duration === Infinity) {
        v.ondurationchange = () => {
          if (Number.isFinite(v.duration) && v.duration > 0) {
            finishOk(v.duration);
          }
        };
        v.ontimeupdate = () => {
          if (Number.isFinite(v.duration) && v.duration > 0) {
            finishOk(v.duration);
          }
        };
        try {
          v.currentTime = 1e101;
        } catch {
          // wait for timeout
        }
      }
    };

    v.onerror = () => finishErr(new Error("metadata read failed"));
    v.src = url;
  });

export const generateChapters = (duration: number): Chapter[] => {
  if (!duration || !Number.isFinite(duration) || duration <= 0) return [];

  const count =
    duration < 60 ? 3 :
    duration < 300 ? 4 :
    duration < 900 ? 6 : 8;

  const step = duration / count;
  const chapters: Chapter[] = [];

  for (let i = 0; i < count; i++) {
    const label =
      i === 0 ? "Intro" :
      i === count - 1 ? "Wrap-up" :
      "भाग " + i;
    chapters.push({ time: Math.round(i * step), label });
  }
  return chapters;
};

const STOPWORDS = new Set([
  "और", "का", "की", "के", "में", "है", "यह", "से", "एक",
  "the", "and", "for", "with", "this", "that", "video", "वीडियो"
]);

export const generateHashtags = (title: string, category: string): string[] => {
  const words = title
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, "")
    .split(/\s+/)
    .filter(w => w.length >= 3 && !STOPWORDS.has(w.toLowerCase()))
    .slice(0, 4);

  const tags = [
    ...words.map(w => "#" + w.toLowerCase()),
    "#" + (category || "video").toLowerCase(),
    "#mivo"
  ];
  return [...new Set(tags)];
};

export const generateTakeaways = (
  title: string,
  category: string,
  duration: number
): string[] => {
  const mins = duration ? Math.max(1, Math.round(duration / 60)) : 0;
  const out = [
    `"${title}" — ${category || "इस"} श्रेणी का यह वीडियो शुरू से अंत तक एक ही विषय पर केंद्रित है।`
  ];
  if (mins) out.push(`लगभग ${mins} मिनट का वीडियो — Chapters से अपनी ज़रूरत का हिस्सा सीधे खोलें।`);
  out.push("सबसे ज़रूरी हिस्सा आमतौर पर बीच के Chapters में होता है — timestamps पर टैप करके देखें।");
  return out;
};

const keyOf = (title: string) =>
  "mivo_ai_" + title.trim().toLowerCase().slice(0, 80);

export const saveAIPack = (title: string, pack: AIPack) => {
  try {
    localStorage.setItem(keyOf(title), JSON.stringify(pack));
  } catch {}
};

export const loadAIPack = (title: string): AIPack | null => {
  try {
    const raw = localStorage.getItem(keyOf(title));
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!p || !Array.isArray(p.chapters)) return null;
    return p as AIPack;
  } catch {
    return null;
  }
};

export type UploadMetadataInput = {
  sourceTitle: string;
  userKeywords?: string;
  authorName?: string;
  category?: string;
  isShort: boolean;
  chapters?: Chapter[];
};

export type GeneratedUploadMetadata = {
  title: string;
  description: string;
  hashtags: string[];
  detectedTopicLabel: string;
  suggestedCategory: string | null;
};

type TopicRule = {
  label: string;
  category: string | null;
  tags: string[];
  pattern: RegExp;
};

const TOPIC_RULES: TopicRule[] = [
  {
    label: "K-Drama",
    category: "Entertainment",
    tags: ["#kdrama", "#koreandrama"],
    pattern: /\b(?:k[\s-]?drama|kdrama|korean\s+drama|the\s+heirs|kim\s+tan|cha\s+eun\s+sang|lee\s+min\s+ho|goblin|descendants\s+of\s+the\s+sun|queen\s+of\s+tears|business\s+proposal|true\s+beauty|crash\s+landing|squid\s+game|kpop|k[\s-]?pop|bts|blackpink|oppa)\b/i
  },
  {
    label: "Anime",
    category: "Entertainment",
    tags: ["#anime", "#animeedit"],
    pattern: /\b(?:anime|amv|naruto|one\s+piece|gojo|jujutsu|demon\s+slayer|attack\s+on\s+titan|goku|dragon\s+ball|manga|otaku)\b/i
  },
  {
    label: "Cricket",
    category: "Entertainment",
    tags: ["#cricket", "#cricketshorts"],
    pattern: /\b(?:cricket|ipl|virat|kohli|rohit|dhoni|msd|bumrah|wicket|century|sixes|csk|rcb|mi|bcci|world\s+cup)\b/i
  },
  {
    label: "Gaming",
    category: "Gaming",
    tags: ["#gaming", "#gameplay"],
    pattern: /\b(?:game|gaming|gameplay|bgmi|pubg|free\s+fire|ff|gta|minecraft|valorant|cod|fortnite|roblox|ps5|xbox|esports|clutch|streamer)\b/i
  },
  {
    label: "Music",
    category: "Music",
    tags: ["#music", "#song"],
    pattern: /\b(?:song|music|lyrics|lyrical|ost|bgm|cover|remix|mashup|singer|rap|hip[\s-]?hop|audio|album|melody|flute|guitar|piano|slowed|reverb|jukebox)\b/i
  },
  {
    label: "Horror",
    category: "Horror",
    tags: ["#horror", "#scary"],
    pattern: /\b(?:horror|ghost|bhoot|scary|haunted|paranormal|creepy|thriller|nightmare|curse|demon|chudail|darawna)\b/i
  },
  {
    label: "Tech",
    category: "Tech",
    tags: ["#tech", "#technology"],
    pattern: /\b(?:tech|technology|iphone|android|smartphone|laptop|gadget|unboxing|review|ai|coding|programming|developer|software|tutorial|app|pc\s+build)\b/i
  },
  {
    label: "Education",
    category: "Education",
    tags: ["#education", "#facts"],
    pattern: /\b(?:education|facts?|history|science|study|exam|maths?|upsc|jee|neet|knowledge|explained|lesson|learn|course|documentary)\b/i
  },
  {
    label: "News",
    category: "News",
    tags: ["#news", "#breakingnews"],
    pattern: /\b(?:news|breaking|headline|report|election|politics|updates?|bulletin|latest\s+news)\b/i
  },
  {
    label: "Vlog",
    category: "Vlogs",
    tags: ["#vlog", "#travel"],
    pattern: /\b(?:vlog|travel|trip|tour|daily\s+vlog|lifestyle|morning\s+routine|mini\s+vlog|food|recipe|cooking|street\s+food)\b/i
  },
  {
    label: "Comedy",
    category: "Comedy",
    tags: ["#comedy", "#funny"],
    pattern: /\b(?:comedy|funny|prank|meme|joke|roast|stand[\s-]?up|lol|laugh|hilarious|hasna|masti|comedi|chutkula)\b/i
  },
  {
    label: "Edit",
    category: "Entertainment",
    tags: ["#edits", "#viralscene"],
    pattern: /\b(?:edit|edits|scene|clip|status|whatsapp\s+status|aesthetic|slow[\s-]?mo|transition|movie|film|series|episode|trailer|teaser)\b/i
  }
];

const META_STOPWORDS = new Set([
  "the", "and", "for", "with", "this", "that", "from", "into", "over", "under",
  "your", "our", "you", "are", "was", "were", "has", "have", "had", "not", "but",
  "all", "one", "out", "new", "best", "full", "part", "scene", "clip", "video",
  "videos", "short", "shorts", "ytshorts", "youtube", "official", "channel",
  "subscribe", "like", "share", "watch", "must", "trending", "viral", "fyp",
  "explore", "feed", "reel", "reels", "hd", "uhd", "4k", "status", "whatsapp",
  "very", "just", "when", "what", "why", "how", "who", "here", "there", "only",
  "about", "more", "some", "also", "been", "very", "most", "into", "than",
  "और", "का", "की", "के", "में", "है", "यह", "से", "एक", "को", "पर", "वीडियो", "देखिए", "नए"
]);

function stripEmojisAndNoise(text: string): string {
  return (text || "")
    .replace(/#[\p{L}\p{M}\p{N}_]+/gu, " ")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, " ")
    .replace(/[""'“”‘’`~^]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function toHashtag(raw: string): string | null {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "")
    .trim();
  if (cleaned.length < 3 || cleaned.length > 26) return null;
  if (/^\d+$/.test(cleaned)) return null;
  if (META_STOPWORDS.has(cleaned)) return null;
  return `#${cleaned}`;
}

function extractPhraseSegments(rawTitle: string): string[] {
  return (rawTitle || "")
    .split(/\s*[|•—–/]+\s*|\s+-\s+/)
    .map(s => stripEmojisAndNoise(s))
    .map(s => s.replace(/^a\s+scene\s+from\s+/i, "").replace(/^from\s+/i, "").trim())
    .filter(s => s.length >= 2 && s.length <= 42);
}

function toReadableCase(phrase: string): string {
  const letters = phrase.replace(/[^\p{L}\p{M}]/gu, "");
  // Convert SHOUTING ALL-CAPS segments to cleaner Title Case while keeping acronyms like BTS/GTA/IPL/KDrama
  if (letters.length >= 5 && letters === letters.toUpperCase()) {
    return phrase
      .toLowerCase()
      .replace(/(^|[\s-])([\p{L}])/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
  }
  return phrase;
}

/**
 * Generates a catchy, content-accurate Title, Description, Hashtags, and suggested
 * Category strictly grounded in the real video title, channel name, and user keywords.
 * Never falls back to hardcoded "Comedy" templates when actual metadata exists.
 */
export function generateUploadMetadataFromContext(
  input: UploadMetadataInput
): GeneratedUploadMetadata {
  const rawSource = (input.sourceTitle || "").trim();
  const rawUser = (input.userKeywords || "").trim();
  const author = (input.authorName || "").trim();
  const cleanSource = stripEmojisAndNoise(rawSource);
  const cleanUser = stripEmojisAndNoise(rawUser);

  const combinedText = [cleanSource, cleanUser, author].filter(Boolean).join(" ");
  const matchedRules = TOPIC_RULES.filter(rule => rule.pattern.test(combinedText));

  const primaryRule = matchedRules[0] || null;
  const secondaryRule = matchedRules.find(r => r !== primaryRule && r.label !== "Edit") || null;

  const detectedTopicLabel = primaryRule ? primaryRule.label : "";
  const suggestedCategory = primaryRule?.category || null;

  // Build title strictly from real fetched title / user keywords
  const segments = extractPhraseSegments(rawSource || rawUser);
  let headline = "";
  if (segments.length >= 2) {
    const first = toReadableCase(segments[0]);
    const second = toReadableCase(segments[1]);
    headline = `${first} | ${second}`;
    if (
      detectedTopicLabel &&
      !new RegExp(detectedTopicLabel.replace("-", "[-\\s]?"), "i").test(headline) &&
      headline.length < 62
    ) {
      headline = `${headline} (${detectedTopicLabel})`;
    }
  } else if (cleanSource || cleanUser) {
    const base = toReadableCase(cleanSource || cleanUser).slice(0, 74).trim();
    if (
      detectedTopicLabel &&
      !new RegExp(detectedTopicLabel.replace("-", "[-\\s]?"), "i").test(base) &&
      base.length < 60
    ) {
      headline = `${base} | ${detectedTopicLabel}`;
    } else if (input.isShort && base.length < 66) {
      headline = `${base} | ${author ? author.slice(0, 22) : "Must Watch"}`;
    } else {
      headline = base;
    }
  } else {
    headline = input.isShort ? "Trending Short" : "Featured Video";
  }

  // If user typed distinct extra keywords not already in fetched source title, keep them visible
  if (cleanUser && cleanSource && !cleanSource.toLowerCase().includes(cleanUser.toLowerCase())) {
    const extra = toReadableCase(cleanUser).slice(0, 32).trim();
    if (extra && !headline.toLowerCase().includes(extra.toLowerCase()) && headline.length + extra.length < 88) {
      headline = `${extra} — ${headline}`;
    }
  }

  headline = headline.slice(0, 96).trim();

  // Build topic-specific, deduplicated hashtags (max 7)
  const tagCandidates: string[] = [];

  // 1) Matched genre/topic hashtags FIRST (e.g., #kdrama, #koreandrama, #music, #gaming)
  for (const rule of matchedRules) {
    tagCandidates.push(...rule.tags);
  }

  // 2) Specific named phrases/entities from the video title segments (e.g., #theheirs, #kimtan, #chaeunsang)
  for (const seg of segments) {
    const compact = toHashtag(seg);
    if (compact) tagCandidates.push(compact);
  }

  // 3) Individual meaningful words from source/user title
  const words = `${cleanSource} ${cleanUser}`
    .replace(/[^\p{L}\p{M}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter(w => w.length >= 3);
  for (const w of words) {
    const t = toHashtag(w);
    if (t) tagCandidates.push(t);
  }

  // 4) Format / channel reach tags (only add dropdown category when NO real topic matched!)
  if (input.isShort) tagCandidates.push("#shorts");
  if (!primaryRule && input.category && input.category !== "All" && input.category !== "Trending") {
    const catTag = toHashtag(input.category);
    if (catTag) tagCandidates.push(catTag);
  }
  if (author) {
    const authorTag = toHashtag(author);
    if (authorTag) tagCandidates.push(authorTag);
  }
  tagCandidates.push("#trending");

  const hashtags = Array.from(new Set(tagCandidates.map(t => t.toLowerCase()))).slice(0, 7);

  // Build context-aware description grounded in real metadata
  const topicText =
    primaryRule && secondaryRule
      ? `${primaryRule.label} & ${secondaryRule.label}`
      : primaryRule
        ? primaryRule.label
        : (input.category && input.category !== "All" && !cleanSource ? input.category : "video");

  const subjectLine = cleanSource
    ? toReadableCase(cleanSource).slice(0, 120)
    : headline;

  const chapterLines =
    input.chapters && input.chapters.length > 0
      ? `⏱️ Chapters:\n${input.chapters.map(c => `${fmtStamp(c.time)} - ${c.label}`).join("\n")}`
      : "";

  const summaryLine =
    topicText !== "video"
      ? `Enjoy this ${topicText} ${input.isShort ? "Short" : "video"}${author ? ` from ${author}` : ""}!`
      : `Watch this ${input.isShort ? "Short" : "video"}${author ? ` from ${author}` : ""} on MIVO.`;

  const description = [
    subjectLine,
    "",
    summaryLine,
    author ? `Credit: ${author}` : "",
    "",
    "👍 Like if you enjoyed it",
    "💬 Comment your favorite moment below",
    "🔔 Subscribe for more great videos",
    chapterLines,
    "",
    hashtags.join(" ")
  ]
    .filter((line, idx, arr) => {
      if (line === "" && (idx === 0 || arr[idx - 1] === "")) return false;
      return true;
    })
    .join("\n")
    .trim();

  return {
    title: headline,
    description,
    hashtags,
    detectedTopicLabel,
    suggestedCategory
  };
}

export type KeyMomentSource =
  | "youtube_chapters"
  | "description_timestamps"
  | "most_replayed"
  | "none";

export function parseTimestampToSeconds(raw: string): number {
  const parts = (raw || "").trim().split(":").map(p => Number(p));
  if (parts.length < 2 || parts.length > 3) return -1;
  if (parts.some(n => !Number.isFinite(n) || n < 0)) return -1;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function cleanChapterLabel(raw: string): string {
  return (raw || "")
    .replace(/^[\s\-–—|:•·.)\]]+/, "")
    .replace(/[\s\-–—|:•·]+$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
}

/**
 * Extracts ONLY real, creator-written timestamps from a video description
 * (e.g., "0:00 Intro", "01:23 - Main Topic", "1:02:10 Ending").
 * Returns an empty array if fewer than 2 real timestamps exist.
 */
export function extractTimestampsFromText(text: string | null | undefined, maxDurationSec = 0): Chapter[] {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  const seen = new Set<number>();
  const out: Chapter[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.length > 180) continue;

    const lead = line.match(/^[\[(]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\])]?\s*[-–—|:•.)\]]*\s+(.+)$/);
    if (lead) {
      const time = parseTimestampToSeconds(lead[1]);
      const label = cleanChapterLabel(lead[2]);
      if (time >= 0 && label.length >= 2 && (maxDurationSec <= 0 || time <= maxDurationSec) && !seen.has(time)) {
        seen.add(time);
        out.push({ time, label });
      }
      continue;
    }

    const trail = line.match(/^(.+?)\s*[-–—|:•(]+\s*((?:\d{1,2}:)?\d{1,2}:\d{2})\)?$/);
    if (trail) {
      const time = parseTimestampToSeconds(trail[2]);
      const label = cleanChapterLabel(trail[1]);
      if (time >= 0 && label.length >= 2 && (maxDurationSec <= 0 || time <= maxDurationSec) && !seen.has(time)) {
        seen.add(time);
        out.push({ time, label });
      }
    }
  }

  out.sort((a, b) => a.time - b.time);
  return out.length >= 2 ? out.slice(0, 40) : [];
}

/**
 * Detects legacy synthetic packs generated by the old even-split placeholder
 * (`Intro`, `भाग 1`, `भाग 2`, `Wrap-up`) so they are never shown as real Key Moments.
 */
export function isSyntheticPlaceholderPack(pack: AIPack | null | undefined): boolean {
  if (!pack || !Array.isArray(pack.chapters) || pack.chapters.length === 0) return false;
  return pack.chapters.every(
    c =>
      c.label === "Intro" ||
      c.label === "Wrap-up" ||
      /^भाग\s+\d+$/.test((c.label || "").trim())
  );
}

/**
 * Builds an honest extractive summary strictly from available real metadata.
 * Returns empty string if there is not enough real text to summarize.
 */
export function buildRealSummary(params: {
  title: string;
  description?: string | null;
  author?: string;
  category?: string | null;
  durationSec?: number;
  chapters: Chapter[];
  chapterSource: KeyMomentSource;
}): string {
  const lines: string[] = [];
  const cleanTitle = (params.title || "").trim();
  const cleanDesc = (params.description || "")
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length >= 12)
    .filter(l => !/^https?:\/\/\S+$/i.test(l))
    .filter(l => !/^[\[(]?(?:\d{1,2}:)?\d{1,2}:\d{2}[\])]?/.test(l))
    .filter(l => !/^(?:#\S+\s*)+$/.test(l));

  const hasChapters = params.chapters.length > 0;
  const hasMeaningfulDesc = cleanDesc.length > 0;

  if (!hasChapters && !hasMeaningfulDesc) {
    return "";
  }

  if (cleanTitle) lines.push(`शीर्षक: ${cleanTitle}`);
  if (params.author) lines.push(`चैनल: ${params.author}`);
  if (params.category) lines.push(`कैटेगरी: ${params.category}`);
  if (params.durationSec && params.durationSec > 0) {
    lines.push(`अवधि: ${fmtStamp(params.durationSec)}`);
  }

  if (hasMeaningfulDesc) {
    lines.push("");
    lines.push("विवरण से मुख्य बिंदु:");
    for (const d of cleanDesc.slice(0, 4)) {
      lines.push(`• ${d.slice(0, 180)}`);
    }
  }

  if (hasChapters) {
    const labelMap: Record<KeyMomentSource, string> = {
      youtube_chapters: "YouTube Chapters",
      description_timestamps: "Description Timestamps",
      most_replayed: "Most Replayed Peaks",
      none: "Key Moments"
    };
    lines.push("");
    lines.push(`${labelMap[params.chapterSource]} (${params.chapters.length}):`);
    for (const ch of params.chapters.slice(0, 8)) {
      lines.push(`• ${fmtStamp(ch.time)} — ${ch.label}`);
    }
    if (params.chapters.length > 8) {
      lines.push(`• ...और ${params.chapters.length - 8} अन्य बिंदु Key Moments टैब में।`);
    }
  }

  return lines.join("\n").trim();
}

/**
 * Answers a user question strictly from real available metadata (title, description,
 * real chapters, and actual comments). Never invents facts not present in the source text.
 */
export function answerFromRealMetadata(
  question: string,
  params: {
    title: string;
    description?: string | null;
    author?: string;
    durationSec?: number;
    chapters: Chapter[];
    comments: string[];
  }
): string {
  const q = (question || "").trim();
  if (!q) return "";

  const qLower = q.toLowerCase();
  const tokens = Array.from(
    new Set(
      qLower
        .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
        .split(/\s+/)
        .filter(w => w.length >= 2 && !META_STOPWORDS.has(w))
    )
  );

  // Direct factual shortcuts for duration / channel / chapters count
  if (/(duration|length|kitna\s+lamba|कितना\s+लंबा|कितनी\s+देर|अवधि|time|timing)/i.test(qLower)) {
    if (params.durationSec && params.durationSec > 0) {
      return `इस वीडियो की वास्तविक अवधि ${fmtStamp(params.durationSec)} है।`;
    }
    return "इस वीडियो की अवधि अभी उपलब्ध नहीं है।";
  }
  if (/(channel|creator|author|kisne|किसने|बनाया)/i.test(qLower) && params.author) {
    return `यह वीडियो "${params.author}" चैनल से जुड़ा है।`;
  }

  const corpus: { source: string; text: string; time?: number }[] = [];
  if (params.title) corpus.push({ source: "शीर्षक", text: params.title });
  for (const ch of params.chapters) {
    corpus.push({ source: `Timestamp ${fmtStamp(ch.time)}`, text: ch.label, time: ch.time });
  }
  if (params.description) {
    for (const line of params.description.split(/\r?\n/)) {
      const clean = line.trim();
      if (clean.length >= 6) corpus.push({ source: "विवरण", text: clean });
    }
  }
  for (const c of params.comments.slice(0, 40)) {
    const clean = (c || "").trim();
    if (clean.length >= 4) corpus.push({ source: "Comment", text: clean });
  }

  if (tokens.length === 0 || corpus.length === 0) {
    return "इस सवाल का उत्तर उपलब्ध वीडियो विवरण, chapters या comments में नहीं मिला।";
  }

  const scored = corpus
    .map(item => {
      const lower = item.text.toLowerCase();
      let score = 0;
      for (const t of tokens) {
        if (lower.includes(t)) score += 1;
      }
      return { ...item, score };
    })
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  if (scored.length === 0) {
    return "इस सवाल का उत्तर वीडियो के उपलब्ध शीर्षक, विवरण, chapters या comments में नहीं मिला। (काल्पनिक जवाब नहीं दिया जा रहा।)";
  }

  const lines = ["वीडियो के वास्तविक डेटा से मिले उत्तर:"];
  for (const hit of scored) {
    lines.push(`• [${hit.source}] ${hit.text.slice(0, 200)}`);
  }
  return lines.join("\n");
}

/**
 * Summarizes real viewer comments strictly from the actual comments list.
 */
export function summarizeRealComments(comments: string[]): string {
  const valid = (comments || []).map(c => (c || "").trim()).filter(Boolean);
  if (valid.length === 0) {
    return "अभी इस वीडियो पर कोई comment नहीं है। इसलिए comment summary उपलब्ध नहीं है।";
  }

  const freq = new Map<string, number>();
  for (const text of valid) {
    const words = text
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter(w => w.length >= 3 && !META_STOPWORDS.has(w));
    for (const w of new Set(words)) {
      freq.set(w, (freq.get(w) || 0) + 1);
    }
  }

  const topWords = [...freq.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([word, count]) => `${word} (${count})`);

  const lines = [`कुल वास्तविक Comments: ${valid.length}`];
  if (topWords.length > 0) {
    lines.push(`बार-बार आए शब्द: ${topWords.join(", ")}`);
  }
  lines.push("");
  lines.push("हाल के Comments:");
  for (const c of valid.slice(0, 4)) {
    lines.push(`• "${c.slice(0, 140)}"`);
  }
  return lines.join("\n");
}
