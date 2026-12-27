// Zero-API-key serverless endpoint to extract ONLY real, verifiable Key Moments
// from a public YouTube video watch page:
// 1. Official YouTube Chapters (macroMarkersListItemRenderer / chapterRenderer)
// 2. Explicit creator timestamps written inside shortDescription
// 3. Real "Most Replayed" heatmap peaks (heatMarkerRenderer), if present
// Never fabricates chapters, transcripts, or timestamps.

interface VercelReq {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  url?: string;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

type KeyMoment = {
  time: number;
  label: string;
};

type KeyMomentSource = "youtube_chapters" | "description_timestamps" | "most_replayed" | "none";

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const CONSENT_COOKIE = "CONSENT=YES+cb.20240101-01-p0.en+FX+000; SOCS=CAI";

type CachedAnalysis = {
  expiresAt: number;
  payload: Record<string, unknown>;
};

const analysisCache = new Map<string, CachedAnalysis>();

function getParam(req: VercelReq, key: string): string {
  const q = req.query?.[key];
  if (typeof q === "string") return q.trim();
  if (Array.isArray(q) && typeof q[0] === "string") return q[0].trim();
  try {
    const u = new URL(req.url || "", "http://localhost");
    return (u.searchParams.get(key) || "").trim();
  } catch {
    return "";
  }
}

function parseTimestampToSeconds(raw: string): number {
  const parts = raw.trim().split(":").map(p => Number(p));
  if (parts.length < 2 || parts.length > 3) return -1;
  if (parts.some(n => !Number.isFinite(n) || n < 0)) return -1;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function decodeJsonStringLiteral(rawEscaped: string): string {
  try {
    return JSON.parse(`"${rawEscaped}"`) as string;
  } catch {
    return rawEscaped
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "")
      .replace(/\\t/g, " ")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
}

function cleanLabel(raw: string): string {
  return (raw || "")
    .replace(/^[\s\-–—|:•·.)\]]+/, "")
    .replace(/[\s\-–—|:•·]+$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
}

function extractDescriptionTimestamps(description: string, maxDurationSec: number): KeyMoment[] {
  if (!description) return [];
  const lines = description.split(/\r?\n/);
  const seen = new Set<number>();
  const moments: KeyMoment[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.length > 180) continue;

    // Leading timestamp: "0:00 Intro", "01:23 - Topic", "[04:15] Climax", "00:02:10 Part"
    const leadMatch = line.match(/^[\[(]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\])]?\s*[-–—|:•.)\]]*\s+(.+)$/);
    if (leadMatch) {
      const time = parseTimestampToSeconds(leadMatch[1]);
      const label = cleanLabel(leadMatch[2]);
      if (
        time >= 0 &&
        label.length >= 2 &&
        (maxDurationSec <= 0 || time <= maxDurationSec) &&
        !seen.has(time)
      ) {
        seen.add(time);
        moments.push({ time, label });
      }
      continue;
    }

    // Trailing timestamp: "Intro - 0:00", "Final Boss 12:30"
    const trailMatch = line.match(/^(.+?)\s*[-–—|:•(]+\s*((?:\d{1,2}:)?\d{1,2}:\d{2})\)?$/);
    if (trailMatch) {
      const time = parseTimestampToSeconds(trailMatch[2]);
      const label = cleanLabel(trailMatch[1]);
      if (
        time >= 0 &&
        label.length >= 2 &&
        (maxDurationSec <= 0 || time <= maxDurationSec) &&
        !seen.has(time)
      ) {
        seen.add(time);
        moments.push({ time, label });
      }
    }
  }

  moments.sort((a, b) => a.time - b.time);
  return moments.length >= 2 ? moments.slice(0, 40) : [];
}

function extractOfficialChapters(html: string, maxDurationSec: number): KeyMoment[] {
  const seen = new Set<number>();
  const chapters: KeyMoment[] = [];

  // Format 1: macroMarkersListItemRenderer inside ytInitialData engagement panel
  const macroRe =
    /"macroMarkersListItemRenderer":\{"title":\{"simpleText":"((?:\\.|[^"\\])*)"\},"timeDescription":\{[\s\S]{0,240}?"simpleText":"((?:\d{1,2}:)?\d{1,2}:\d{2})"/g;
  let m: RegExpExecArray | null;
  while ((m = macroRe.exec(html)) !== null) {
    const label = cleanLabel(decodeJsonStringLiteral(m[1]));
    const time = parseTimestampToSeconds(m[2]);
    if (
      time >= 0 &&
      label.length >= 2 &&
      (maxDurationSec <= 0 || time <= maxDurationSec) &&
      !seen.has(time)
    ) {
      seen.add(time);
      chapters.push({ time, label });
    }
    if (chapters.length >= 40) break;
  }

  // Format 2: chapterRenderer inside playerOverlays multiMarkersPlayerBarRenderer
  if (chapters.length < 2) {
    chapters.length = 0;
    seen.clear();
    const chRe =
      /"chapterRenderer":\{"title":\{"simpleText":"((?:\\.|[^"\\])*)"\},"timeRangeStartMillis":(\d+)/g;
    while ((m = chRe.exec(html)) !== null) {
      const label = cleanLabel(decodeJsonStringLiteral(m[1]));
      const time = Math.round(Number(m[2]) / 1000);
      if (
        Number.isFinite(time) &&
        time >= 0 &&
        label.length >= 2 &&
        (maxDurationSec <= 0 || time <= maxDurationSec) &&
        !seen.has(time)
      ) {
        seen.add(time);
        chapters.push({ time, label });
      }
      if (chapters.length >= 40) break;
    }
  }

  chapters.sort((a, b) => a.time - b.time);
  return chapters.length >= 2 ? chapters : [];
}

function extractMostReplayedPeaks(html: string, maxDurationSec: number): KeyMoment[] {
  const markers: { time: number; score: number }[] = [];
  const hmRe =
    /"heatMarkerRenderer":\{"timeRangeStartMillis":(\d+),"markerDurationMillis":(\d+),"heatMarkerIntensityScoreNormalized":([0-9.]+)/g;
  let m: RegExpExecArray | null;
  while ((m = hmRe.exec(html)) !== null) {
    const startMs = Number(m[1]);
    const score = Number(m[3]);
    if (Number.isFinite(startMs) && Number.isFinite(score)) {
      const time = Math.round(startMs / 1000);
      if (time >= 0 && (maxDurationSec <= 0 || time <= maxDurationSec)) {
        markers.push({ time, score });
      }
    }
  }
  if (markers.length < 5) return [];

  // Pick distinct local peaks above 0.65 intensity so we never spam flat segments
  const minGapSec = maxDurationSec > 0 ? Math.max(10, Math.round(maxDurationSec * 0.12)) : 15;
  const sorted = [...markers].sort((a, b) => b.score - a.score);
  const picked: { time: number; score: number }[] = [];

  for (const item of sorted) {
    if (item.score < 0.65) break;
    if (picked.some(p => Math.abs(p.time - item.time) < minGapSec)) continue;
    picked.push(item);
    if (picked.length >= 4) break;
  }

  if (picked.length === 0) return [];
  picked.sort((a, b) => a.time - b.time);
  return picked.map(p => ({
    time: p.time,
    label: `Most replayed (${Math.round(p.score * 100)}%)`
  }));
}

function extractVideoField(html: string, videoId: string, fieldName: string): string {
  const vdIdx = html.indexOf(`"videoDetails":{"videoId":"${videoId}"`);
  if (vdIdx === -1) return "";
  const slice = html.slice(vdIdx, vdIdx + 12000);
  const re = new RegExp(`"${fieldName}":"((?:\\\\.|[^"\\\\])*)"`);
  const match = slice.match(re);
  return match ? decodeJsonStringLiteral(match[1]) : "";
}

function extractDurationSeconds(html: string, videoId: string): number {
  const vdIdx = html.indexOf(`"videoDetails":{"videoId":"${videoId}"`);
  if (vdIdx !== -1) {
    const slice = html.slice(vdIdx, vdIdx + 1500);
    const lenMatch = slice.match(/"lengthSeconds"\s*:\s*"(\d+)"/);
    if (lenMatch) {
      const secs = Number(lenMatch[1]);
      if (Number.isFinite(secs) && secs > 0 && secs <= 86400 * 7) return secs;
    }
  }
  const isoMatch = html.match(/itemprop="duration"\s+content="PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?"/i);
  if (isoMatch) {
    const secs = Number(isoMatch[1] || 0) * 3600 + Number(isoMatch[2] || 0) * 60 + Number(isoMatch[3] || 0);
    if (Number.isFinite(secs) && secs > 0 && secs <= 86400 * 7) return secs;
  }
  return 0;
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader("Content-Type", "application/json");
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const id = getParam(req, "id");
  if (!YOUTUBE_ID_RE.test(id)) {
    return res.status(400).json({ error: "Invalid YouTube video id" });
  }

  const cached = analysisCache.get(id);
  if (cached && cached.expiresAt > Date.now()) {
    res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=3600");
    return res.status(200).json(cached.payload);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    try {
      controller.abort(new Error("YouTube analysis request timed out"));
    } catch {
      controller.abort();
    }
  }, 8000);

  try {
    const watchRes = await fetch(
      `https://www.youtube.com/watch?v=${encodeURIComponent(id)}&hl=en&bpctr=9999999999&has_verified=1`,
      {
        signal: controller.signal,
        headers: {
          "User-Agent": CHROME_UA,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          Cookie: CONSENT_COOKIE
        }
      }
    );

    if (!watchRes.ok) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({
        id,
        available: false,
        title: "",
        author: "",
        duration: 0,
        description: "",
        source: "none" as KeyMomentSource,
        chapters: [] as KeyMoment[]
      });
    }

    const html = await watchRes.text();
    const duration = extractDurationSeconds(html, id);
    const title = extractVideoField(html, id, "title");
    const author = extractVideoField(html, id, "author");
    const description = extractVideoField(html, id, "shortDescription").slice(0, 4000);

    let chapters = extractOfficialChapters(html, duration);
    let source: KeyMomentSource = chapters.length >= 2 ? "youtube_chapters" : "none";

    if (source === "none") {
      const descTs = extractDescriptionTimestamps(description, duration);
      if (descTs.length >= 2) {
        chapters = descTs;
        source = "description_timestamps";
      }
    }

    if (source === "none") {
      const peaks = extractMostReplayedPeaks(html, duration);
      if (peaks.length >= 1) {
        chapters = peaks;
        source = "most_replayed";
      }
    }

    const payload = {
      id,
      available: Boolean(title || description || chapters.length > 0),
      title,
      author,
      duration,
      description,
      source,
      chapters
    };

    if (payload.available) {
      if (analysisCache.size > 200) {
        const now = Date.now();
        for (const [k, v] of analysisCache.entries()) {
          if (v.expiresAt <= now) analysisCache.delete(k);
        }
      }
      analysisCache.set(id, { expiresAt: Date.now() + 3600_000, payload });
      res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=3600");
    } else {
      res.setHeader("Cache-Control", "no-store");
    }

    return res.status(200).json(payload);
  } catch {
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      id,
      available: false,
      title: "",
      author: "",
      duration: 0,
      description: "",
      source: "none" as KeyMomentSource,
      chapters: [] as KeyMoment[]
    });
  } finally {
    clearTimeout(timer);
  }
}
