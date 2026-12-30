// Vercel Serverless Function: POST /api/s3-upload
// Issues short-lived IDrive e2 (S3-compatible) presigned URLs for authenticated users
// to upload videos, Shorts, audio, or thumbnails directly from the browser with
// ACL: "public-read". Supports both single PUT and S3 Multipart (chunked) uploads
// so files of any size upload reliably without hitting Vercel's 4.5 MB body limit.

import {
  S3Client,
  HeadBucketCommand,
  PutObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

type UploadAction =
  | "presign"
  | "multipart-init"
  | "multipart-part"
  | "multipart-complete"
  | "multipart-abort";

type MultipartPartInput = {
  PartNumber?: number;
  ETag?: string;
};

type VercelReq = {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: {
    action?: UploadAction;
    folder?: string;
    filename?: string;
    contentType?: string;
    size?: number;
    key?: string;
    uploadId?: string;
    partNumber?: number;
    parts?: MultipartPartInput[];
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
  "video/ogg",
  "video/x-matroska"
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
  mkv: "video/x-matroska",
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

const DEFAULT_PART_SIZE = 10 * 1024 * 1024; // 10 MB chunks for reliable large uploads
const MIN_PART_SIZE = 5 * 1024 * 1024; // S3 minimum part size (except last part)
const MAX_S3_PARTS = 10000;
const CACHE_CONTROL = "public, max-age=31536000, immutable";
const OBJECT_ACL = "public-read" as const;

type S3Diagnostics = {
  keyPrefix: string;
  endpointHost: string;
  region: string;
  bucket: string;
  accessKeyLen: number;
  secretKeyLen: number;
  looksSwapped: boolean;
  endpointIsGenericRoot: boolean;
};

function cleanEnv(name: string): string {
  const raw = process.env[name] || "";
  return raw
    .replace(/[\r\n\t\u00A0\u200B-\u200D\uFEFF]/g, "")
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
}

function cleanEnvAny(names: string[]): string {
  for (const name of names) {
    const val = cleanEnv(name);
    if (val) return val;
  }
  return "";
}

function getEndpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return endpoint;
  }
}

function maskKeyPrefix(accessKeyId: string): string {
  const k = accessKeyId.trim();
  if (!k) return "(empty)";
  if (k.length <= 6) return `${k.slice(0, 2)}*** (len ${k.length})`;
  return `${k.slice(0, 6)}... (len ${k.length})`;
}

function normalizeEndpoint(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  const withHttps = /^https?:\/\//i.test(trimmed)
    ? trimmed.replace(/^http:\/\//i, "https://")
    : `https://${trimmed}`;
  try {
    const parsed = new URL(withHttps);
    // Always force https:// and keep only origin so trailing paths don't break S3Client signing
    return `https://${parsed.host}`;
  } catch {
    return withHttps;
  }
}

function extractRegionSlug(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  // Exact IDrive e2 pattern: s3.<region>.idrivee2.com
  const idriveMatch = v.match(/s3\.([a-z0-9-]+)\.idrivee2\.com/i);
  if (idriveMatch?.[1]) return idriveMatch[1].toLowerCase();
  // Clean standalone AWS/S3 region slug (rejects URLs/hostnames like http://idrivee2.com)
  if (/^[a-z]{2}(?:-[a-z]+)+-\d$/i.test(v)) return v.toLowerCase();
  // Fallback slug embedded inside a hostname (e.g. abc.ap-southeast-2.idrivee2-1.com)
  const embeddedMatch = v.match(/\b([a-z]{2}(?:-[a-z]+)+-\d)\b/i);
  if (embeddedMatch?.[1]) return embeddedMatch[1].toLowerCase();
  return null;
}

function resolveRegion(envRegion: string, endpoint: string): string {
  // Prefer the exact region embedded in IDRIVE_ENDPOINT so a mismatched IDRIVE_REGION cannot break signing
  return extractRegionSlug(endpoint) || extractRegionSlug(envRegion) || "ap-southeast-2";
}

function formatS3Error(
  context: string,
  err: unknown,
  meta: S3Diagnostics
): { message: string; code: string; statusCode?: number; diagnostics: S3Diagnostics } {
  const e = (err || {}) as {
    name?: string;
    Code?: string;
    code?: string;
    message?: string;
    $metadata?: { httpStatusCode?: number };
    $response?: { statusCode?: number };
  };
  const code = String(e.Code || e.code || e.name || "UnknownS3Error").trim();
  const statusCode = e.$metadata?.httpStatusCode ?? e.$response?.statusCode;
  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof e.message === "string"
        ? e.message
        : String(err || "Unknown error");
  const statusLabel = statusCode ? `HTTP ${statusCode}` : "no HTTP status";
  const hints: string[] = [];
  if (meta.looksSwapped) hints.push("Access Key & Secret Key look SWAPPED in Vercel env vars");
  if (meta.endpointIsGenericRoot) hints.push("IDRIVE_ENDPOINT is generic idrivee2.com (use exact bucket cluster endpoint)");
  const hintSuffix = hints.length > 0 ? ` (${hints.join("; ")})` : "";
  return {
    code,
    statusCode,
    diagnostics: meta,
    message: `${context} [${code} | ${statusLabel} | key=${meta.keyPrefix} | keyLen=${meta.accessKeyLen}/secLen=${meta.secretKeyLen} | region=${meta.region} | bucket=${meta.bucket} | host=${meta.endpointHost}]${hintSuffix}: ${rawMsg}`
  };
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
    "video/x-matroska": "mkv",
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

function computePartSize(totalSize?: number): number {
  if (typeof totalSize !== "number" || !Number.isFinite(totalSize) || totalSize <= 0) {
    return DEFAULT_PART_SIZE;
  }
  if (Math.ceil(totalSize / DEFAULT_PART_SIZE) <= MAX_S3_PARTS - 100) {
    return DEFAULT_PART_SIZE;
  }
  const scaled = Math.ceil(totalSize / (MAX_S3_PARTS - 100));
  const mb = 1024 * 1024;
  return Math.max(MIN_PART_SIZE, Math.ceil(scaled / mb) * mb);
}

function isOwnedObjectKey(key: string, userId: string): boolean {
  if (!key || !userId) return false;
  if (key.includes("..") || key.startsWith("/")) return false;
  return key.startsWith(`${userId}/`);
}

function extractSignedHeaders(url: string): string[] {
  try {
    const parsed = new URL(url);
    return (parsed.searchParams.get("X-Amz-SignedHeaders") || "")
      .split(";")
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    const r204 = res.status(204);
    if (typeof r204.end === "function") return r204.end();
    return r204.json({});
  }

  if (req.method !== "POST" && req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed. Use GET or POST." });
  }

  const origin = getHeader(req, "origin");
  const host = getHeader(req, "host");
  if (!isAllowedOrigin(origin, host)) {
    return res.status(403).json({ error: "Forbidden origin." });
  }

  const rawEnvRegion = cleanEnvAny(["IDRIVE_REGION", "AWS_REGION"]);
  const accessKeyId = cleanEnvAny(["IDRIVE_ACCESS_KEY_ID", "AWS_ACCESS_KEY_ID"]);
  const secretAccessKey = cleanEnvAny(["IDRIVE_SECRET_ACCESS_KEY", "AWS_SECRET_ACCESS_KEY"]);
  const endpoint = normalizeEndpoint(cleanEnvAny(["IDRIVE_ENDPOINT", "IDRIVE_S3_ENDPOINT"]));
  const endpointRegionSlug = extractRegionSlug(endpoint);
  const envRegionSlug = extractRegionSlug(rawEnvRegion);
  const region = resolveRegion(rawEnvRegion, endpoint);
  const regionSource: "endpoint" | "env" | "default" = endpointRegionSlug
    ? "endpoint"
    : envRegionSlug
      ? "env"
      : "default";
  const bucket = cleanEnvAny(["IDRIVE_BUCKET_NAME", "IDRIVE_BUCKET"]) || "mivo-videos";
  const endpointHost = getEndpointHost(endpoint);
  const endpointHostLower = endpointHost.toLowerCase();
  const endpointIsGenericRoot =
    endpointHostLower === "idrivee2.com" || endpointHostLower === "www.idrivee2.com";
  const looksSwapped = accessKeyId.length > 0 && secretAccessKey.length > 0 && accessKeyId.length > secretAccessKey.length;
  const s3Meta: S3Diagnostics = {
    keyPrefix: maskKeyPrefix(accessKeyId),
    endpointHost,
    region,
    bucket,
    accessKeyLen: accessKeyId.length,
    secretKeyLen: secretAccessKey.length,
    looksSwapped,
    endpointIsGenericRoot
  };

  const missing: string[] = [];
  if (!accessKeyId) missing.push("IDRIVE_ACCESS_KEY_ID");
  if (!secretAccessKey) missing.push("IDRIVE_SECRET_ACCESS_KEY");
  if (!endpoint) missing.push("IDRIVE_ENDPOINT");

  const supabaseUrl = cleanEnv("SUPABASE_URL") || cleanEnv("VITE_SUPABASE_URL");
  const supabaseApiKey =
    cleanEnv("SUPABASE_SERVICE_ROLE_KEY") ||
    cleanEnv("SUPABASE_ANON_KEY") ||
    cleanEnv("VITE_SUPABASE_ANON_KEY");

  // GET /api/s3-upload: safe runtime health check (never exposes full keys or secrets)
  if (req.method === "GET") {
    const baseHealth = {
      ok: true,
      service: "s3-upload",
      configured: missing.length === 0,
      missing,
      envLoaded: {
        IDRIVE_ACCESS_KEY_ID: Boolean(cleanEnv("IDRIVE_ACCESS_KEY_ID")),
        IDRIVE_SECRET_ACCESS_KEY: Boolean(cleanEnv("IDRIVE_SECRET_ACCESS_KEY")),
        IDRIVE_ENDPOINT: Boolean(cleanEnv("IDRIVE_ENDPOINT")),
        IDRIVE_REGION: Boolean(cleanEnv("IDRIVE_REGION")),
        IDRIVE_BUCKET_NAME: Boolean(cleanEnv("IDRIVE_BUCKET_NAME")),
        IDRIVE_BUCKET: Boolean(cleanEnv("IDRIVE_BUCKET")),
        AWS_ACCESS_KEY_ID: Boolean(cleanEnv("AWS_ACCESS_KEY_ID")),
        AWS_SECRET_ACCESS_KEY: Boolean(cleanEnv("AWS_SECRET_ACCESS_KEY")),
        AWS_REGION: Boolean(cleanEnv("AWS_REGION"))
      },
      accessKeyLen: accessKeyId.length,
      secretKeyLen: secretAccessKey.length,
      looksSwapped,
      endpointScheme: endpoint.startsWith("https://") ? "https" : endpoint ? "other" : "missing",
      endpointIsGenericRoot,
      endpointHasRegionSlug: Boolean(endpointRegionSlug),
      regionRawWasUrl: /^https?:\/\//i.test(rawEnvRegion) || rawEnvRegion.includes("/"),
      regionResolved: region,
      regionSource,
      forcePathStyle: true
    };

    const authHeaderGet = getHeader(req, "authorization");
    const bearerGet = authHeaderGet.startsWith("Bearer ") ? authHeaderGet.slice(7).trim() : "";
    if (!bearerGet || !supabaseUrl || !supabaseApiKey || missing.length > 0) {
      return res.status(200).json(baseHealth);
    }

    // Authenticated GET additionally runs a live HeadBucket probe and returns masked key/host diagnostics
    const baseUrlGet = supabaseUrl.replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
    try {
      const userRes = await fetch(`${baseUrlGet}/auth/v1/user`, {
        headers: {
          apikey: supabaseApiKey,
          Authorization: `Bearer ${bearerGet}`,
          "User-Agent": "mivo-vercel-api/1.0"
        }
      });
      if (!userRes.ok) {
        return res.status(200).json(baseHealth);
      }
    } catch {
      return res.status(200).json(baseHealth);
    }

    const probeClient = new S3Client({
      region,
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED"
    });
    let headBucket: { ok: boolean; code?: string; statusCode?: number; message?: string } = { ok: false };
    try {
      await probeClient.send(new HeadBucketCommand({ Bucket: bucket }));
      headBucket = { ok: true };
    } catch (err) {
      const detail = formatS3Error("HeadBucket failed", err, s3Meta);
      headBucket = {
        ok: false,
        code: detail.code,
        statusCode: detail.statusCode,
        message: detail.message
      };
    }

    return res.status(200).json({
      ...baseHealth,
      diagnostics: s3Meta,
      headBucket
    });
  }

  if (!supabaseUrl || !supabaseApiKey) {
    return res.status(503).json({
      error: "Server auth is not configured (missing SUPABASE_URL / API key)."
    });
  }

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

  let body: {
    action?: UploadAction;
    folder?: string;
    filename?: string;
    contentType?: string;
    size?: number;
    key?: string;
    uploadId?: string;
    partNumber?: number;
    parts?: MultipartPartInput[];
  } = {};
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  } catch {
    return res.status(400).json({ error: "Invalid JSON body." });
  }

  const action: UploadAction = body.action || "presign";
  const s3 = new S3Client({
    region,
    endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    // Prevents AWS SDK v3.729+ from injecting unsupported CRC32 checksum headers into browser PUT URLs
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED"
  });

  // 1) Sign a single chunk URL for an active multipart upload
  if (action === "multipart-part") {
    const key = typeof body.key === "string" ? body.key.trim() : "";
    const uploadId = typeof body.uploadId === "string" ? body.uploadId.trim() : "";
    const partNumber = typeof body.partNumber === "number" ? Math.floor(body.partNumber) : 0;

    if (!isOwnedObjectKey(key, verifiedUserId) || !uploadId) {
      return res.status(400).json({ error: "Invalid multipart upload key or uploadId." });
    }
    if (partNumber < 1 || partNumber > MAX_S3_PARTS) {
      return res.status(400).json({ error: "Invalid part number." });
    }

    try {
      const cmd = new UploadPartCommand({
        Bucket: bucket,
        Key: key,
        UploadId: uploadId,
        PartNumber: partNumber
      });
      const uploadUrl = await getSignedUrl(s3, cmd, { expiresIn: 1800 });
      return res.status(200).json({
        uploadUrl,
        signedHeaders: extractSignedHeaders(uploadUrl),
        diagnostics: s3Meta
      });
    } catch (err) {
      const detail = formatS3Error("Failed to sign upload chunk URL", err, s3Meta);
      console.error("[s3-upload] multipart-part failed:", detail);
      return res.status(500).json({
        error: detail.message,
        code: detail.code,
        statusCode: detail.statusCode,
        diagnostics: detail.diagnostics
      });
    }
  }

  // 2) Finalize a multipart upload once all chunks succeeded
  if (action === "multipart-complete") {
    const key = typeof body.key === "string" ? body.key.trim() : "";
    const uploadId = typeof body.uploadId === "string" ? body.uploadId.trim() : "";
    const rawParts = Array.isArray(body.parts) ? body.parts : [];

    if (!isOwnedObjectKey(key, verifiedUserId) || !uploadId || rawParts.length === 0) {
      return res.status(400).json({ error: "Invalid multipart completion payload." });
    }

    const parts = rawParts
      .map(p => ({
        PartNumber: typeof p.PartNumber === "number" ? Math.floor(p.PartNumber) : 0,
        ETag: typeof p.ETag === "string" ? p.ETag.trim() : ""
      }))
      .filter(p => p.PartNumber >= 1 && p.PartNumber <= MAX_S3_PARTS && p.ETag.length > 0)
      .sort((a, b) => a.PartNumber - b.PartNumber);

    if (parts.length !== rawParts.length) {
      return res.status(400).json({ error: "One or more uploaded chunks are missing an ETag." });
    }

    try {
      await s3.send(
        new CompleteMultipartUploadCommand({
          Bucket: bucket,
          Key: key,
          UploadId: uploadId,
          MultipartUpload: { Parts: parts }
        })
      );
      return res.status(200).json({
        publicUrl: buildPublicObjectUrl(endpoint, bucket, key),
        key
      });
    } catch (err) {
      const detail = formatS3Error("Failed to finalize chunked video upload", err, s3Meta);
      console.error("[s3-upload] multipart-complete failed:", detail);
      return res.status(500).json({ error: detail.message, code: detail.code, statusCode: detail.statusCode });
    }
  }

  // 3) Abort an incomplete multipart upload cleanly on failure/cancel
  if (action === "multipart-abort") {
    const key = typeof body.key === "string" ? body.key.trim() : "";
    const uploadId = typeof body.uploadId === "string" ? body.uploadId.trim() : "";
    if (!isOwnedObjectKey(key, verifiedUserId) || !uploadId) {
      return res.status(400).json({ error: "Invalid multipart abort payload." });
    }
    try {
      await s3.send(
        new AbortMultipartUploadCommand({
          Bucket: bucket,
          Key: key,
          UploadId: uploadId
        })
      );
    } catch (err) {
      console.error("[s3-upload] multipart-abort warning:", err);
    }
    return res.status(200).json({ ok: true });
  }

  // 4) Validate metadata for new upload ("presign" or "multipart-init")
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

  // Reject only malformed non-positive sizes — no artificial file size cap!
  if (typeof body.size === "number" && (!Number.isFinite(body.size) || body.size <= 0)) {
    return res.status(400).json({ error: "Invalid file size." });
  }

  const ext = defaultExtForMime(contentType);
  const safeName = sanitizeFilename(rawFilename, ext);
  const key = `${verifiedUserId}/${folder}/${Date.now()}-${safeName}`;
  const publicUrl = buildPublicObjectUrl(endpoint, bucket, key);

  if (action === "multipart-init") {
    try {
      const partSize = computePartSize(body.size);
      const initRes = await s3.send(
        new CreateMultipartUploadCommand({
          Bucket: bucket,
          Key: key,
          ContentType: contentType,
          CacheControl: CACHE_CONTROL,
          ACL: OBJECT_ACL
        })
      );
      if (!initRes.UploadId) {
        return res.status(500).json({ error: "IDrive e2 did not return a multipart uploadId." });
      }
      return res.status(200).json({
        uploadId: initRes.UploadId,
        key,
        publicUrl,
        contentType,
        cacheControl: CACHE_CONTROL,
        acl: OBJECT_ACL,
        partSize,
        diagnostics: s3Meta
      });
    } catch (err) {
      const detail = formatS3Error("Failed to initialize chunked upload on IDrive e2", err, s3Meta);
      console.error("[s3-upload] multipart-init failed:", detail);
      return res.status(500).json({
        error: detail.message,
        code: detail.code,
        statusCode: detail.statusCode,
        diagnostics: detail.diagnostics
      });
    }
  }

  // Default: single presigned PUT URL (up to 5 GB per S3 spec, no artificial app limit)
  try {
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType,
      CacheControl: CACHE_CONTROL,
      ACL: OBJECT_ACL
    });

    const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 3600 });
    return res.status(200).json({
      uploadUrl,
      publicUrl,
      key,
      contentType,
      cacheControl: CACHE_CONTROL,
      acl: OBJECT_ACL,
      signedHeaders: extractSignedHeaders(uploadUrl),
      diagnostics: s3Meta
    });
  } catch (err) {
    const detail = formatS3Error("Failed to generate IDrive e2 upload URL", err, s3Meta);
    console.error("[s3-upload] presign failed:", detail);
    return res.status(500).json({
      error: detail.message,
      code: detail.code,
      statusCode: detail.statusCode,
      diagnostics: detail.diagnostics
    });
  }
}
