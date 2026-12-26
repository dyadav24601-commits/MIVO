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

function parseIsoDuration(iso: string): number {
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return 0;
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const sec = Number(m[3] || 0);
  return h * 3600 + min * 60 + sec;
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
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.status(200).json({ id, duration: cached.seconds });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const r = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(id)}&hl=en`, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; MIVO/1.0)",
        "Accept-Language": "en-US,en;q=0.9"
      }
    });
    if (!r.ok) {
      return res.status(502).json({ error: "Upstream unavailable", duration: 0 });
    }
    const html = await r.text();

    let seconds = 0;
    const lenMatch = html.match(/"lengthSeconds"\s*:\s*"(\d+)"/);
    if (lenMatch) {
      seconds = Number(lenMatch[1]);
    } else {
      const approxMatch = html.match(/"approxDurationMs"\s*:\s*"(\d+)"/);
      if (approxMatch) {
        seconds = Math.round(Number(approxMatch[1]) / 1000);
      } else {
        const isoMatch = html.match(/itemprop="duration"\s+content="(PT[0-9HMS]+)"/i);
        if (isoMatch) {
          seconds = parseIsoDuration(isoMatch[1]);
        }
      }
    }

    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 86400 * 7) {
      return res.status(200).json({ id, duration: 0 });
    }

    durationCache.set(id, { seconds, expiresAt: Date.now() + 24 * 3600_000 });
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.status(200).json({ id, duration: seconds });
  } catch {
    return res.status(200).json({ id, duration: 0 });
  } finally {
    clearTimeout(timer);
  }
}
