// Vercel Serverless Function: POST /api/s3-upload
// Issues a short-lived IDrive e2 (S3-compatible) presigned PUT URL for an
// authenticated user to upload videos, Shorts, audio, or thumbnails directly
// from the browser with ACL: "public-read". Credentials remain strictly on server.

import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

type VercelReq = {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: {
    folder?: string;
    filename?: string;
    contentType?: string;
    size?: number;
  } | string;
};

type VercelRes = {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end?: () => void;
};

type FolderName = "long" | "shorts" | "audio" | "thumbnails";

const VALID_FOLDERS = new Set<FolderName>(["long", "shorts", "audio", "thumbnails"]);

const VIDEO_TYPES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-m4v",
  "video/3gpp",
  "video/ogg"
]);

const AUDIO_TYPES = new Set([
  "audio/mpeg",
  "audio/mp4",
  "audio/aac",
  "audio/wav",
  "audio/ogg",
  "audio/opus",
  "audio/webm",
  "audio/flac"
]);

const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif"
]);

const EXT_TO_MIME: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  "3gp": "video/3gpp",
  "3gpp": "video/3gpp",
  ogv: "video/ogg",
  mp3: "audio/mpeg",
  mpeg: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  opus: "audio/opus",
  flac: "audio/flac",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif"
};

const MAX_BYTES_BY_FOLDER: Record<FolderName, number> = {
  long: 100 * 1024 * 1024,
  shorts: 100 * 1024 * 1024,
  audio: 50 * 1024 * 1024,
  thumbnails: 10 * 1024 * 1024
};

const CACHE_CONTROL = "public, max-age=31536000, immutable";
const OBJECT_ACL = "public-read" as const;

function cleanEnv(name: string): string {
  return (process.env[name] || "").trim().replace(/^["']|["']$/g, "").trim();
}

function normalizeEndpoint(raw: string): string {
  const trimmed = raw.replace(/\/+$/, "");
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function buildPublicObjectUrl(endpoint: string, bucket: string, key: string): string {
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  try {
    const parsed = new URL(endpoint);
    const hostLower = parsed.host.toLowerCase();
    const bucketLower = bucket.toLowerCase();
    if (hostLower.startsWith(`${bucketLower}.`)) {
      return `${parsed.origin}/${encodedKey}`;
    }
    return `${parsed.origin}/${encodeURIComponent(bucket)}/${encodedKey}`;
  } catch {
    return `${endpoint.replace(/\/+$/, "")}/${encodeURIComponent(bucket)}/${encodedKey}`;
  }
}

function getHeader(req: VercelReq, name: string): string {
  const raw = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0] || "";
  return raw || "";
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
    const extra = cleanEnv("ALLOWED_ORIGINS")
      .split(",")
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);
    return extra.includes(originHost) || extra.includes(origin.toLowerCase());
  } catch {
    return false;
  }
}

function normalizeMime(rawType: string, filename: string, folder: FolderName): string {
  let type = (rawType || "").split(";")[0].trim().toLowerCase();
  if (type === "audio/mp3") type = "audio/mpeg";
  if (type === "audio/x-m4a" || type === "audio/m4a") type = "audio/mp4";
  if (type === "audio/x-wav") type = "audio/wav";
  if (type === "image/jpg") type = "image/jpeg";
  if (type === "video/x-m4v") type = "video/mp4";
  if (folder === "audio" && type === "video/webm") type = "audio/webm";

  if (!type || type === "application/octet-stream") {
    const lower = filename.toLowerCase();
    const dot = lower.lastIndexOf(".");
    if (dot !== -1) {
      const ext = lower.slice(dot + 1).replace(/[^a-z0-9]/g, "");
      if (folder === "audio" && ext === "webm") return "audio/webm";
      if (EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
    }
  }
  return type;
}

function isAllowedMimeForFolder(mime: string, folder: FolderName): boolean {
  if (folder === "long" || folder === "shorts") return VIDEO_TYPES.has(mime);
  if (folder === "audio") return AUDIO_TYPES.has(mime);
  return IMAGE_TYPES.has(mime);
}

function sanitizeFilename(name: string, fallbackExt: string): string {
  const cleaned = (name || "")
    .replace(/^.*[\\/]/, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_{2,}/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 120);
  return cleaned || `file.${fallbackExt}`;
}

function defaultExtForMime(mime: string): string {
  const map: Record<string, string> = {
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
    "video/3gpp": "3gp",
    "video/ogg": "ogv",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/aac": "aac",
    "audio/wav": "wav",
    "audio/ogg": "ogg",
    "audio/opus": "opus",
    "audio/webm": "webm",
    "audio/flac": "flac",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif"
  };
  return map[mime] || "bin";
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    const r204 = res.status(204);
    if (typeof r204.end === "function") return r204.end();
    return r204.json({});
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  const origin = getHeader(req, "origin");
  const host = getHeader(req, "host");
  if (!isAllowedOrigin(origin, host)) {
    return res.status(403).json({ error: "Forbidden origin." });
  }

  const supabaseUrl = cleanEnv("SUPABASE_URL") || cleanEnv("VITE_SUPABASE_URL");
  const supabaseApiKey =
    cleanEnv("SUPABASE_SERVICE_ROLE_KEY") ||
    cleanEnv("SUPABASE_ANON_KEY") ||
    cleanEnv("VITE_SUPABASE_ANON_KEY");
  if (!supabaseUrl || !supabaseApiKey) {
    return res.status(503).json({
      error: "Server auth is not configured (missing SUPABASE_URL / API key)."
    });
  }

  const accessKeyId = cleanEnv("IDRIVE_ACCESS_KEY_ID");
  const secretAccessKey = cleanEnv("IDRIVE_SECRET_ACCESS_KEY");
  const endpoint = normalizeEndpoint(cleanEnv("IDRIVE_ENDPOINT"));
  const region = cleanEnv("IDRIVE_REGION") || "ap-southeast-2";
  const bucket = cleanEnv("IDRIVE_BUCKET_NAME") || "mivo-videos";

  const missing: string[] = [];
  if (!accessKeyId) missing.push("IDRIVE_ACCESS_KEY_ID");
  if (!secretAccessKey) missing.push("IDRIVE_SECRET_ACCESS_KEY");
  if (!endpoint) missing.push("IDRIVE_ENDPOINT");
  if (missing.length > 0) {
    return res.status(503).json({
      error: `IDrive e2 S3 configured नहीं है। Vercel Environment Variables में जोड़ें: ${missing.join(", ")}`
    });
  }

  const authHeader = getHeader(req, "authorization");
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!bearerToken) {
    return res.status(401).json({ error: "Please sign in first to upload files." });
  }

  // Verify caller JWT strictly via Supabase Auth
  const baseUrl = supabaseUrl.replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
  let verifiedUserId = "";
  try {
    const userRes = await fetch(`${baseUrl}/auth/v1/user`, {
      headers: {
        apikey: supabaseApiKey,
        Authorization: `Bearer ${bearerToken}`,
        "User-Agent": "mivo-vercel-api/1.0"
      }
    });
    if (!userRes.ok) {
      return res.status(401).json({ error: "Session expired. Please sign in again." });
    }
    const userData = (await userRes.json().catch(() => null)) as { id?: string } | null;
    verifiedUserId = typeof userData?.id === "string" ? userData.id.trim() : "";
    if (!verifiedUserId || verifiedUserId.includes("/") || verifiedUserId.includes("..")) {
      return res.status(401).json({ error: "Could not verify your account." });
    }
  } catch {
    return res.status(502).json({ error: "Could not verify login session. Please try again." });
  }

  let body: { folder?: string; filename?: string; contentType?: string; size?: number } = {};
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  } catch {
    return res.status(400).json({ error: "Invalid JSON body." });
  }

  const folder = (body.folder || "").trim() as FolderName;
  if (!VALID_FOLDERS.has(folder)) {
    return res.status(400).json({ error: "Invalid upload folder." });
  }

  const rawFilename = typeof body.filename === "string" ? body.filename : "";
  const contentType = normalizeMime(
    typeof body.contentType === "string" ? body.contentType : "",
    rawFilename,
    folder
  );

  if (!isAllowedMimeForFolder(contentType, folder)) {
    return res.status(415).json({
      error: `Unsupported file type (${contentType || "unknown"}) for ${folder}.`
    });
  }

  const maxBytes = MAX_BYTES_BY_FOLDER[folder];
  if (typeof body.size === "number") {
    if (!Number.isFinite(body.size) || body.size <= 0) {
      return res.status(400).json({ error: "Invalid file size." });
    }
    if (body.size > maxBytes) {
      const maxMb = Math.round(maxBytes / (1024 * 1024));
      return res.status(413).json({
        error: `File too large. Maximum allowed for ${folder} is ${maxMb} MB.`
      });
    }
  }

  const ext = defaultExtForMime(contentType);
  const safeName = sanitizeFilename(rawFilename, ext);
  const key = `${verifiedUserId}/${folder}/${Date.now()}-${safeName}`;

  try {
    const s3 = new S3Client({
      region,
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
      // Prevents AWS SDK v3.729+ from injecting unsupported CRC32 checksum headers into browser PUT URLs
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED"
    });

    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType,
      CacheControl: CACHE_CONTROL,
      ACL: OBJECT_ACL
    });

    const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 600 });
    const parsed = new URL(uploadUrl);
    const signedHeaders = (parsed.searchParams.get("X-Amz-SignedHeaders") || "")
      .split(";")
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);

    const publicUrl = buildPublicObjectUrl(endpoint, bucket, key);

    return res.status(200).json({
      uploadUrl,
      publicUrl,
      key,
      contentType,
      cacheControl: CACHE_CONTROL,
      acl: OBJECT_ACL,
      signedHeaders
    });
  } catch (err) {
    console.error("[s3-upload] presign failed:", err);
    return res.status(500).json({
      error: "Failed to generate IDrive e2 upload URL. Check IDRIVE_* credentials, region, and endpoint."
    });
  }
}
