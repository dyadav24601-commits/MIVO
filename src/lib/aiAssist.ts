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
    .replace(/[^\p{L}\p{N}\s]/gu, "")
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
