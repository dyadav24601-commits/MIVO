// Vercel Serverless Function: POST /api/analytics
// Validates and rate-limits anonymous non-PII analytics events server-side,
// then inserts into public.video_analytics_events using SUPABASE_SERVICE_ROLE_KEY.
// NEVER stores viewer user_id, email, name, or IP address.

type EventType =
  | "impression"
  | "view"
  | "watch_time"
  | "retention"
  | "dropoff"
  | "seek_forward"
  | "seek_back"
  | "share"
  | "subscribe";

type TrafficSource =
  | "home"
  | "search"
  | "shorts"
  | "related"
  | "share"
  | "external";

type DeviceType = "mobile" | "desktop";

type AnalyticsPayload = {
  video_id?: string;
  event_type?: string;
  anon_session?: string;
  traffic_source?: string;
  device_type?: string;
  approx_country?: string;
  approx_state?: string;
  bucket?: number;
  watch_seconds?: number;
};

type VercelReq = {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: AnalyticsPayload | string;
};

type VercelRes = {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
  setHeader: (name: string, value: string) => void;
};

const VALID_EVENTS = new Set<EventType>([
  "impression",
  "view",
  "watch_time",
  "retention",
  "dropoff",
  "seek_forward",
  "seek_back",
  "share",
  "subscribe"
]);

const VALID_TRAFFIC = new Set<TrafficSource>([
  "home",
  "search",
  "shorts",
  "related",
  "share",
  "external"
]);

const VALID_DEVICES = new Set<DeviceType>(["mobile", "desktop"]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_RE = /^[a-zA-Z0-9_-]{6,40}$/;

// In-memory burst rate limit (per warm serverless instance, keyed in memory only — NEVER stored in DB)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkMemoryRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  if (rateBuckets.size > 1000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (now > v.resetAt) rateBuckets.delete(k);
    }
  }
  const entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

function getHeader(req: VercelReq, name: string): string {
  const raw = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0] || "";
  return raw || "";
}

function sanitizeText(val: unknown, maxLen: number): string | null {
  if (typeof val !== "string") return null;
  const cleaned = val.replace(/[<>]/g, "").trim().slice(0, maxLen);
  return cleaned || null;
}

function isAllowedOrigin(origin: string, host: string): boolean {
  if (!origin || !host) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const reqHost = host.toLowerCase();
    if (originHost === reqHost) return true;
    const extra = (process.env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((s: string) => s.trim().toLowerCase())
      .filter(Boolean);
    return extra.includes(originHost) || extra.includes(origin.toLowerCase());
  } catch {
    return false;
  }
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader("Content-Type", "application/json");

  // Strict same-origin check (optional extra domains via ALLOWED_ORIGINS env var)
  const origin = getHeader(req, "origin");
  const host = getHeader(req, "host");
  if (!isAllowedOrigin(origin, host)) {
    return res.status(403).json({ error: "Forbidden origin." });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    return res.status(503).json({
      setupRequired: true,
      error: "Analytics service is temporarily unavailable."
    });
  }

  const baseUrl = supabaseUrl.replace(/\/+$/, "");
  const isLegacyJwt = serviceKey.startsWith("eyJ");
  const serviceHeaders: Record<string, string> = {
    apikey: serviceKey,
    "Content-Type": "application/json",
    ...(isLegacyJwt ? { Authorization: `Bearer ${serviceKey}` } : {})
  };

  // Authenticated creator-only READ: GET /api/analytics?video_id=<uuid>
  if (req.method === "GET") {
    const reqUrl = (req as unknown as { url?: string }).url || "";
    const videoIdParam = (() => {
      try {
        return new URL(reqUrl, "http://localhost").searchParams.get("video_id") || "";
      } catch {
        return "";
      }
    })();

    if (!UUID_RE.test(videoIdParam)) {
      return res.status(400).json({ error: "Invalid video_id." });
    }

    const authHeader = getHeader(req, "authorization");
    const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!bearerToken) {
      return res.status(401).json({ error: "Please sign in to view analytics." });
    }

    try {
      // 1) Verify caller JWT with Supabase Auth
      const userRes = await fetch(`${baseUrl}/auth/v1/user`, {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${bearerToken}`
        }
      });
      if (!userRes.ok) {
        return res.status(401).json({ error: "Session expired. Please sign in again." });
      }
      const userData = (await userRes.json().catch(() => null)) as { id?: string } | null;
      const callerId = userData?.id || "";
      if (!callerId) {
        return res.status(401).json({ error: "Unauthorized." });
      }

      // 2) Verify caller owns this video
      const videoRes = await fetch(
        `${baseUrl}/rest/v1/videos?id=eq.${encodeURIComponent(videoIdParam)}&select=id,user_id&limit=1`,
        { headers: serviceHeaders }
      );
      if (!videoRes.ok) {
        return res.status(502).json({ error: "Could not verify video ownership." });
      }
      const videoRows = (await videoRes.json().catch(() => [])) as { id: string; user_id: string }[];
      if (!Array.isArray(videoRows) || videoRows.length === 0) {
        return res.status(404).json({ error: "Video not found." });
      }
      if (videoRows[0].user_id !== callerId) {
        return res.status(403).json({ error: "Only the video creator can view analytics." });
      }

      // 3) Fetch analytics rows strictly for this verified owner's video
      const eventsRes = await fetch(
        `${baseUrl}/rest/v1/video_analytics_events?video_id=eq.${encodeURIComponent(videoIdParam)}&select=event_type,anon_session,traffic_source,device_type,approx_country,approx_state,bucket,watch_seconds,created_at&order=created_at.desc&limit=5000`,
        { headers: serviceHeaders }
      );
      if (!eventsRes.ok) {
        return res.status(502).json({ error: "Could not load analytics data right now." });
      }
      const rows = await eventsRes.json().catch(() => []);
      return res.status(200).json({ rows: Array.isArray(rows) ? rows : [] });
    } catch {
      return res.status(500).json({ error: "Unable to load analytics right now." });
    }
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use GET or POST." });
  }

  let body: AnalyticsPayload = {};
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  } catch {
    return res.status(400).json({ error: "Invalid JSON payload." });
  }

  const videoId = typeof body.video_id === "string" ? body.video_id.trim() : "";
  const eventType = typeof body.event_type === "string" ? body.event_type.trim() : "";
  const anonSession = typeof body.anon_session === "string" ? body.anon_session.trim() : "";

  if (!UUID_RE.test(videoId)) {
    return res.status(400).json({ error: "Invalid video_id." });
  }
  if (!VALID_EVENTS.has(eventType as EventType)) {
    return res.status(400).json({ error: "Invalid event_type." });
  }
  if (!SESSION_RE.test(anonSession)) {
    return res.status(400).json({ error: "Invalid anon_session." });
  }

  // Memory burst limit: max 90 events/min per transient caller (prevents random anon_session floods; NEVER stored in DB)
  const callerKey = getHeader(req, "x-forwarded-for").split(",")[0].trim() || "local";
  if (!checkMemoryRateLimit(`ip:${callerKey}`, 90, 60_000)) {
    return res.status(429).json({ error: "Rate limit exceeded." });
  }

  // Memory burst limit: max 45 events/min per anonymous session
  if (!checkMemoryRateLimit(`sess:${anonSession}`, 45, 60_000)) {
    return res.status(429).json({ error: "Rate limit exceeded." });
  }

  // Also limit per video per session for 'view' & 'impression' events (in-memory burst guard)
  if (eventType === "view" || eventType === "impression") {
    const key = `${eventType}:${videoId}:${anonSession}`;
    if (!checkMemoryRateLimit(key, 3, 10 * 60_000)) {
      return res.status(200).json({ skipped: true, reason: "duplicate_window" });
    }
  }

  const trafficSource =
    typeof body.traffic_source === "string" &&
    VALID_TRAFFIC.has(body.traffic_source as TrafficSource)
      ? body.traffic_source
      : null;

  const deviceType =
    typeof body.device_type === "string" &&
    VALID_DEVICES.has(body.device_type as DeviceType)
      ? body.device_type
      : null;

  // Prefer Vercel geo headers (no IP ever stored!), fallback to client timezone estimate
  const headerCountry = sanitizeText(getHeader(req, "x-vercel-ip-country"), 40);
  const headerRegion = sanitizeText(getHeader(req, "x-vercel-ip-country-region"), 40);
  const approxCountry = headerCountry || sanitizeText(body.approx_country, 60);
  const approxState = headerRegion || sanitizeText(body.approx_state, 60);

  let bucket: number | null = null;
  if (body.bucket !== undefined && body.bucket !== null) {
    const b = Number(body.bucket);
    if (!Number.isInteger(b) || b < 0 || b > 9) {
      return res.status(400).json({ error: "bucket must be integer 0..9." });
    }
    bucket = b;
  }

  let watchSeconds: number | null = null;
  if (body.watch_seconds !== undefined && body.watch_seconds !== null) {
    const w = Math.round(Number(body.watch_seconds));
    if (!Number.isFinite(w) || w < 1 || w > 60) {
      return res.status(400).json({ error: "watch_seconds must be 1..60." });
    }
    watchSeconds = w;
  }

  const baseUrl = supabaseUrl.replace(/\/+$/, "");
  // Supabase's new sb_secret_* keys are NOT JWTs and must be sent on the `apikey` header only.
  // Legacy JWT service_role keys (eyJ...) still accept Authorization: Bearer.
  const isLegacyJwt = serviceKey.startsWith("eyJ");
  const headers: Record<string, string> = {
    apikey: serviceKey,
    "Content-Type": "application/json",
    ...(isLegacyJwt ? { Authorization: `Bearer ${serviceKey}` } : {})
  };

  try {
    // Verify the video actually exists (prevents bogus random UUID pollution)
    const videoCheck = await fetch(
      `${baseUrl}/rest/v1/videos?id=eq.${encodeURIComponent(videoId)}&select=id&limit=1`,
      { headers }
    );
    if (!videoCheck.ok) {
      return res.status(502).json({ error: "Failed to verify video." });
    }
    const existing = (await videoCheck.json().catch(() => [])) as { id: string }[];
    if (!Array.isArray(existing) || existing.length === 0) {
      return res.status(404).json({ error: "Video not found." });
    }

    // Persistent DB rate limit check: max 40 events in the last 60s for this anon_session
    const oneMinAgo = new Date(Date.now() - 60_000).toISOString();
    const rateRes = await fetch(
      `${baseUrl}/rest/v1/video_analytics_events?anon_session=eq.${encodeURIComponent(anonSession)}&created_at=gte.${encodeURIComponent(oneMinAgo)}&select=id`,
      {
        headers: {
          ...headers,
          Prefer: "count=exact",
          Range: "0-0"
        }
      }
    );
    const contentRange = rateRes.headers.get("content-range") || "";
    const totalMatch = contentRange.match(/\/(\d+)$/);
    const recentCount = totalMatch ? Number(totalMatch[1]) : 0;
    if (recentCount >= 40) {
      return res.status(429).json({ error: "Rate limit exceeded." });
    }

    const row = {
      video_id: videoId,
      event_type: eventType,
      anon_session: anonSession,
      traffic_source: trafficSource,
      device_type: deviceType,
      approx_country: approxCountry,
      approx_state: approxState,
      bucket,
      watch_seconds: watchSeconds
    };

    const insertRes = await fetch(`${baseUrl}/rest/v1/video_analytics_events`, {
      method: "POST",
      headers: {
        ...headers,
        Prefer: "return=minimal"
      },
      body: JSON.stringify(row)
    });

    if (!insertRes.ok) {
      const errText = await insertRes.text().catch(() => "");
      return res.status(insertRes.status).json({
        error: errText || "Failed to record analytics event."
      });
    }

    return res.status(201).json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Analytics server error";
    return res.status(500).json({ error: msg });
  }
}
