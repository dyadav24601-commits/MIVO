// Vercel Serverless Function: /api/ai
// Reads GEMINI_API_KEY strictly from server environment variables (never exposed to browser).

type AIRequest = {
  action?:
    | "hindi_captions"
    | "summary"
    | "qa"
    | "chapters"
    | "title_desc"
    | "comment_summary"
    | "shorts_ideas";
  title?: string;
  description?: string;
  category?: string;
  durationSec?: number;
  comments?: string[];
  question?: string;
};

type VercelReq = {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: AIRequest | string;
};

type VercelRes = {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
  setHeader: (name: string, value: string) => void;
};

const VALID_ACTIONS = new Set([
  "hindi_captions",
  "summary",
  "qa",
  "chapters",
  "title_desc",
  "comment_summary",
  "shorts_ideas"
]);

// Transient in-memory burst & daily limits (never persisted to DB)
const MAX_AI_REQUESTS_PER_DAY = 5;
const aiRateBuckets = new Map<string, { count: number; resetAt: number }>();
const aiDailyBuckets = new Map<string, { count: number; resetAt: number }>();

function getUtcDayWindow(): { dayKey: string; resetAt: number } {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const nextMidnight = Date.UTC(y, now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0);
  return { dayKey: `${y}-${m}-${d}`, resetAt: nextMidnight };
}

function getHeader(req: VercelReq, name: string): string {
  const raw = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0] || "";
  return raw || "";
}

function checkAIRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  // Periodic pruning to avoid unbounded memory growth on warm instances
  if (aiRateBuckets.size > 500) {
    for (const [k, v] of aiRateBuckets.entries()) {
      if (now > v.resetAt) aiRateBuckets.delete(k);
    }
  }
  const entry = aiRateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    aiRateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

function consumeDailyQuota(userId: string): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  if (aiDailyBuckets.size > 2000) {
    for (const [k, v] of aiDailyBuckets.entries()) {
      if (now > v.resetAt) aiDailyBuckets.delete(k);
    }
  }
  const { dayKey, resetAt } = getUtcDayWindow();
  const key = `daily:${userId}:${dayKey}`;
  const entry = aiDailyBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    aiDailyBuckets.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: MAX_AI_REQUESTS_PER_DAY - 1, resetAt };
  }
  if (entry.count >= MAX_AI_REQUESTS_PER_DAY) {
    return { allowed: false, remaining: 0, resetAt: entry.resetAt };
  }
  entry.count += 1;
  return { allowed: true, remaining: Math.max(0, MAX_AI_REQUESTS_PER_DAY - entry.count), resetAt: entry.resetAt };
}

function isAllowedOrigin(origin: string, host: string): boolean {
  if (!origin || !host) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const reqHost = host.toLowerCase();
    if (originHost === reqHost) return true;
    if (
      (originHost.startsWith("localhost:") || originHost.startsWith("127.0.0.1:")) &&
      (reqHost.startsWith("localhost:") || reqHost.startsWith("127.0.0.1:"))
    ) {
      return true;
    }
    const extra = (process.env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((s: string) => s.trim().toLowerCase())
      .filter(Boolean);
    return extra.includes(originHost) || extra.includes(origin.toLowerCase());
  } catch {
    return false;
  }
}

function buildPrompt(body: AIRequest): string {
  const title = (body.title || "Untitled video").slice(0, 200);
  const desc = (body.description || "No description provided.").slice(0, 1200);
  const cat = (body.category || "General").slice(0, 60);
  const dur = Number.isFinite(body.durationSec) ? Math.round(body.durationSec || 0) : 0;
  const durLabel = dur > 0 ? `${Math.floor(dur / 60)}m ${dur % 60}s` : "unknown";
  const comments = Array.isArray(body.comments)
    ? body.comments.slice(0, 40).map(c => `- ${String(c).slice(0, 240)}`).join("\n")
    : "";
  const question = (body.question || "").slice(0, 400);

  const context = `Video Title: ${title}\nCategory: ${cat}\nDuration: ${durLabel}\nDescription:\n${desc}`;

  switch (body.action) {
    case "hindi_captions":
      return `Generate clean, natural Hindi (Devanagari) captions/narration outline for this video metadata. Use short timestamped lines matching duration (${durLabel}). Clearly note if based on metadata rather than audio transcript.\n\n${context}`;
    case "summary":
      return `Write a concise, clear summary in Hindi (3-5 bullet points) of what this video is about.\n\n${context}`;
    case "qa":
      return `Answer the user's question about this video concisely in Hindi based only on the provided metadata (be honest if something is not mentioned).\n\n${context}\n\nUser Question: ${question}`;
    case "chapters":
      return `Suggest logical timestamped chapters (MM:SS - Title in Hindi) spanning 0:00 to ${durLabel} for this video.\n\n${context}`;
    case "title_desc":
      return `Suggest 3 catchy YouTube-style Hindi/Hinglish titles and 1 SEO-friendly description with 5 hashtags for this video.\n\n${context}`;
    case "comment_summary":
      return `Summarize the overall viewer sentiment and key topics in Hindi from these comments:\n\n${context}\n\nComments:\n${comments || "No comments yet."}`;
    case "shorts_ideas":
      return `Suggest 3 engaging vertical Shorts clip ideas (15-45 seconds each) in Hindi from this video, including hook line and suggested timestamps.\n\n${context}`;
    default:
      return "";
  }
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader("Content-Type", "application/json");

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  const origin = getHeader(req, "origin");
  const host = getHeader(req, "host");
  if (!isAllowedOrigin(origin, host)) {
    return res.status(403).json({ error: "Forbidden origin." });
  }

  // Require authenticated Supabase session JWT before calling Gemini API
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
  const supabaseApiKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    "";

  if (!supabaseUrl || !supabaseApiKey) {
    return res.status(503).json({
      setupRequired: true,
      error: "Server auth configuration (SUPABASE_URL / ANON_KEY) सेट नहीं है।"
    });
  }

  const authHeader = getHeader(req, "authorization");
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!bearerToken) {
    return res.status(401).json({
      authRequired: true,
      error: "AI Studio इस्तेमाल करने के लिए पहले Login करें।"
    });
  }

  let verifiedUserId = "";
  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: supabaseApiKey,
        Authorization: `Bearer ${bearerToken}`
      }
    });
    if (!userRes.ok) {
      return res.status(401).json({
        authRequired: true,
        error: "Session समाप्त हो गया है। कृपया दोबारा Login करें।"
      });
    }
    const userData = (await userRes.json().catch(() => null)) as { id?: string } | null;
    verifiedUserId = userData?.id || "";
    if (!verifiedUserId) {
      return res.status(401).json({
        authRequired: true,
        error: "Unauthorized. कृपया दोबारा Login करें।"
      });
    }
  } catch {
    return res.status(502).json({
      error: "Login जाँचने में समस्या आई। कृपया थोड़ी देर बाद कोशिश करें।"
    });
  }

  // Transient burst limit: max 15 AI requests/min per verified user (in memory only)
  const forwarded = getHeader(req, "x-forwarded-for").split(",")[0].trim() || "local";
  if (!checkAIRateLimit(`ai:${verifiedUserId}:${forwarded}`, 15, 60_000)) {
    return res.status(429).json({
      error: "बहुत ज़्यादा AI requests आई हैं। कृपया 1 मिनट बाद दोबारा कोशिश करें।"
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      setupRequired: true,
      error:
        "Server API key (GEMINI_API_KEY) सेट नहीं है। Vercel Dashboard → Settings → Environment Variables में GEMINI_API_KEY जोड़कर redeploy करें।"
    });
  }

  let body: AIRequest = {};
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  } catch {
    return res.status(400).json({ error: "Invalid JSON body." });
  }

  if (!body.action || !VALID_ACTIONS.has(body.action)) {
    return res.status(400).json({ error: "Invalid AI action." });
  }

  const prompt = buildPrompt(body);
  if (!prompt) {
    return res.status(400).json({ error: "Invalid AI action." });
  }

  if (body.action === "qa" && !body.question?.trim()) {
    return res.status(400).json({ error: "कृपया पहले अपना सवाल लिखें।" });
  }

  // Daily per-user quota: max 5 AI requests per UTC day to protect free API quotas
  const daily = consumeDailyQuota(verifiedUserId);
  res.setHeader("X-RateLimit-Limit", String(MAX_AI_REQUESTS_PER_DAY));
  res.setHeader("X-RateLimit-Remaining", String(daily.remaining));
  res.setHeader("X-RateLimit-Reset", String(Math.floor(daily.resetAt / 1000)));
  if (!daily.allowed) {
    return res.status(429).json({
      limitReached: true,
      dailyLimit: MAX_AI_REQUESTS_PER_DAY,
      remainingToday: 0,
      error: `Daily AI limit reached (${MAX_AI_REQUESTS_PER_DAY}/${MAX_AI_REQUESTS_PER_DAY}). Your free quota resets at 00:00 UTC.`
    });
  }

  try {
    // Official Google AI Studio deprecations (checked Dec 2026):
    // - gemini-2.5-flash is deprecated -> auto-routes to gemini-3.5-flash-lite
    // - gemini-3.5-flash is deprecated -> auto-routes to gemini-3.6-flash
    // Use active non-deprecated gemini-3.6-flash (override via GEMINI_MODEL env var, e.g. gemini-3.5-flash-lite for lower cost).
    const model = process.env.GEMINI_MODEL || "gemini-3.6-flash";
    const apiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.6,
            maxOutputTokens: 700
          }
        })
      }
    );

    const data = await apiRes.json().catch(() => null);
    if (!apiRes.ok) {
      const msg =
        (data as { error?: { message?: string } } | null)?.error?.message ||
        `Gemini API error (${apiRes.status})`;
      return res.status(apiRes.status).json({ error: msg });
    }

    const text =
      (
        data as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        } | null
      )?.candidates?.[0]?.content?.parts
        ?.map(p => p.text || "")
        .join("\n")
        .trim() || "";

    return res.status(200).json({
      text,
      model,
      dailyLimit: MAX_AI_REQUESTS_PER_DAY,
      remainingToday: daily.remaining
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "AI request failed";
    return res.status(500).json({ error: message });
  }
}
