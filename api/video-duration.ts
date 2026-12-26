// Serverless endpoint to read public YouTube video duration (seconds)
// for displaying duration badges on Home feed thumbnails and backfilling videos.

interface VercelReq {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  url?: string;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (body: unknown) => VercelRes;
  setHeader: (name: string, value: string) => void;
}

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const durationCache = new Map<string, { seconds: number; expiresAt: number }>();

const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const CONSENT_COOKIE = "CONSENT=YES+cb.20240101-01-p0.en+FX+000; SOCS=CAI";

function parseIsoDuration(iso: string): number {
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return 0;
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const sec = Number(m[3] || 0);
  return h * 3600 + min * 60 + sec;
}

function isValidSeconds(secs: number): boolean {
  return Number.isFinite(secs) && secs > 0 && secs <= 86400 * 7;
}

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

async function fetchFromYouTubeDataApi(id: string): Promise<number> {
  const apiKey = (process.env.YOUTUBE_API_KEY || "").trim();
  if (!apiKey) return 0;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const r = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${encodeURIComponent(id)}&key=${encodeURIComponent(apiKey)}`,
      { signal: controller.signal }
    );
    if (!r.ok) return 0;
    const json = (await r.json()) as {
      items?: Array<{ contentDetails?: { duration?: string } }>;
    };
    const iso = json.items?.[0]?.contentDetails?.duration || "";
    const secs = parseIsoDuration(iso);
    return isValidSeconds(secs) ? secs : 0;
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

function extractDurationFromHtml(html: string, id: string): number {
  const isoMatch = html.match(/itemprop="duration"\s+content="(PT[0-9HMS]+)"/i);
  if (isoMatch) {
    const secs = parseIsoDuration(isoMatch[1]);
    if (isValidSeconds(secs)) return secs;
  }

  // Prefer videoDetails.lengthSeconds matching the target videoId
  const vdIdx = html.indexOf(`"videoDetails":{"videoId":"${id}"`);
  if (vdIdx !== -1) {
    const slice = html.slice(vdIdx, vdIdx + 1200);
    const lenMatch = slice.match(/"lengthSeconds"\s*:\s*"(\d+)"/);
    if (lenMatch) {
      const secs = Number(lenMatch[1]);
      if (isValidSeconds(secs)) return secs;
    }
  }

  const microMatch = html.match(/"playerMicroformatRenderer"[\s\S]{0,1600}?"lengthSeconds"\s*:\s*"(\d+)"/);
  if (microMatch) {
    const secs = Number(microMatch[1]);
    if (isValidSeconds(secs)) return secs;
  }

  const approxMatch = html.match(/"approxDurationMs"\s*:\s*"(\d+)"/);
  if (approxMatch) {
    const secs = Math.round(Number(approxMatch[1]) / 1000);
    if (isValidSeconds(secs)) return secs;
  }

  return 0;
}

async function fetchFromWatchHtml(id: string): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);
  try {
    const r = await fetch(
      `https://www.youtube.com/watch?v=${encodeURIComponent(id)}&hl=en&bpctr=9999999999&has_verified=1`,
      {
        signal: controller.signal,
        headers: {
          "User-Agent": CHROME_UA,
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          "Cookie": CONSENT_COOKIE
        }
      }
    );
    if (!r.ok) return 0;
    const html = await r.text();
    return extractDurationFromHtml(html, id);
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFromInnerTube(
  id: string,
  clientName: string,
  clientVersion: string
): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const r = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "User-Agent": CHROME_UA,
        "Accept-Language": "en-US,en;q=0.9",
        "Cookie": CONSENT_COOKIE
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName,
            clientVersion,
            hl: "en",
            gl: "US"
          }
        },
        videoId: id
      })
    });
    if (!r.ok) return 0;
    const data = (await r.json()) as {
      videoDetails?: { videoId?: string; lengthSeconds?: string };
      microformat?: { playerMicroformatRenderer?: { lengthSeconds?: string } };
      streamingData?: { formats?: Array<{ approxDurationMs?: string }>; adaptiveFormats?: Array<{ approxDurationMs?: string }> };
    };
    if (data.videoDetails?.videoId && data.videoDetails.videoId !== id) {
      return 0;
    }
    const directLen = Number(data.videoDetails?.lengthSeconds || 0);
    if (isValidSeconds(directLen)) return Math.round(directLen);

    const microLen = Number(data.microformat?.playerMicroformatRenderer?.lengthSeconds || 0);
    if (isValidSeconds(microLen)) return Math.round(microLen);

    const approxMs =
      data.streamingData?.formats?.[0]?.approxDurationMs ||
      data.streamingData?.adaptiveFormats?.[0]?.approxDurationMs ||
      "0";
    const approxSec = Math.round(Number(approxMs) / 1000);
    if (isValidSeconds(approxSec)) return approxSec;

    return 0;
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const id = getParam(req, "id");
  if (!YOUTUBE_ID_RE.test(id)) {
    return res.status(400).json({ error: "Invalid YouTube video id" });
  }

  const cached = durationCache.get(id);
  if (cached && cached.expiresAt > Date.now()) {
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
    return res.status(200).json({ id, duration: cached.seconds });
  }

  let seconds = await fetchFromYouTubeDataApi(id);
  if (!isValidSeconds(seconds)) {
    seconds = await fetchFromInnerTube(id, "WEB", "2.20241201.00.00");
  }
  if (!isValidSeconds(seconds)) {
    seconds = await fetchFromInnerTube(id, "MWEB", "2.20241201.00.00");
  }
  if (!isValidSeconds(seconds)) {
    seconds = await fetchFromWatchHtml(id);
  }

  if (!isValidSeconds(seconds)) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ id, duration: 0 });
  }

  const rounded = Math.round(seconds);
  durationCache.set(id, { seconds: rounded, expiresAt: Date.now() + 24 * 3600_000 });
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  return res.status(200).json({ id, duration: rounded });
}
