// Vercel Serverless Function: POST /api/s3-sign (and GET /api/s3-sign?url=...)
// Issues short-lived Presigned GET URLs for IDrive e2 objects strictly matching the
// configured IDRIVE_ENDPOINT host and IDRIVE_BUCKET_NAME so videos, Shorts, audio,
// and thumbnails load cleanly even when the bucket is private, with proper streaming
// ResponseContentType headers.

import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

type VercelReq = {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: { urls?: unknown } | string;
};

type VercelRes = {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end?: () => void;
};

const MAX_BATCH_URLS = 150;
const PRESIGN_GET_EXPIRES_SEC = 6 * 3600; // 6 hours

const EXT_TO_CONTENT_TYPE: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  "3gp": "video/3gpp",
  "3gpp": "video/3gpp",
  ogv: "video/ogg",
  mkv: "video/x-matroska",
  m3u8: "application/vnd.apple.mpegurl",
  m4s: "video/iso.segment",
  ts: "video/mp2t",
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

function isGenericOrDefaultIdriveHost(endpointUrl: string): boolean {
  try {
    const host = new URL(endpointUrl).host.toLowerCase();
    return (
      host === "idrivee2.com" ||
      host === "www.idrivee2.com" ||
      host === "s3.ap-southeast-2.idrivee2.com"
    );
  } catch {
    return false;
  }
}

function normalizeEndpoint(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  const withHttps = /^https?:\/\//i.test(trimmed)
    ? trimmed.replace(/^http:\/\//i, "https://")
    : `https://${trimmed}`;
  try {
    const parsed = new URL(withHttps);
    return `https://${parsed.host}`;
  } catch {
    return withHttps;
  }
}

function resolveEndpoint(names: string[]): string {
  let fallback = "";
  for (const name of names) {
    const raw = cleanEnv(name);
    if (!raw) continue;
    const normalized = normalizeEndpoint(raw);
    if (!normalized) continue;
    if (!fallback) fallback = normalized;
    if (!isGenericOrDefaultIdriveHost(normalized)) {
      return normalized;
    }
  }
  return fallback;
}

function extractRegionSlug(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  const idriveMatch = v.match(/s3\.([a-z0-9-]+)\.idrivee2(?:-\d+)?\.com/i);
  if (idriveMatch?.[1]) return idriveMatch[1].toLowerCase();
  if (/^[a-z]{2}(?:-[a-z]+)+-\d$/i.test(v)) return v.toLowerCase();
  const embeddedMatch = v.match(/\b([a-z]{2}(?:-[a-z]+)+-\d)\b/i);
  if (embeddedMatch?.[1]) return embeddedMatch[1].toLowerCase();
  return null;
}

function resolveRegion(envRegion: string, endpoint: string): string {
  return extractRegionSlug(endpoint) || extractRegionSlug(envRegion) || "ap-southeast-2";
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

function inferResponseContentType(key: string): string | undefined {
  const lower = key.toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot === -1) return undefined;
  const ext = lower.slice(dot + 1).replace(/[^a-z0-9]/g, "");
  if (lower.includes("/audio/") && ext === "webm") return "audio/webm";
  return EXT_TO_CONTENT_TYPE[ext];
}

function extractBucketKey(rawUrl: string, endpointHost: string, bucket: string): string | null {
  try {
    const clean = rawUrl.trim().split("#")[0];
    const parsed = new URL(clean);
    const targetHost = parsed.host.toLowerCase();
    const expectedHost = endpointHost.toLowerCase();
    const bucketLower = bucket.toLowerCase();
    const isExpectedPath = targetHost === expectedHost;
    const isExpectedVirtual = targetHost === `${bucketLower}.${expectedHost}`;
    const isIdriveHost =
      /(?:^|\.)idrivee2(?:-\d+)?\.com$/i.test(targetHost) ||
      /(?:^|\.)e2-\d+\.dev$/i.test(targetHost) ||
      /(?:^|\.)idrivecloud\.io$/i.test(targetHost);
    const isVirtualStyle = isExpectedVirtual || (isIdriveHost && targetHost.startsWith(`${bucketLower}.`));
    const isPathStyle = isExpectedPath || (isIdriveHost && !isVirtualStyle);
    if (!isPathStyle && !isVirtualStyle) return null;

    let path = parsed.pathname.replace(/^\/+/, "");
    if (isPathStyle) {
      const bucketPrefix = `${bucket}/`;
      if (path.toLowerCase().startsWith(bucketPrefix.toLowerCase())) {
        path = path.slice(bucketPrefix.length);
      } else {
        return null;
      }
    }

    const decoded = path
      .split("/")
      .map(seg => {
        try {
          return decodeURIComponent(seg);
        } catch {
          return seg;
        }
      })
      .join("/");

    if (!decoded || decoded.includes("..") || decoded.startsWith("/")) return null;
    return decoded;
  } catch {
    return null;
  }
}

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method === "OPTIONS") {
    const r204 = res.status(204);
    if (typeof r204.end === "function") return r204.end();
    return r204.json({});
  }

  if (req.method !== "POST" && req.method !== "GET") {
    res.setHeader("Content-Type", "application/json");
    return res.status(405).json({ error: "Method not allowed. Use POST or GET." });
  }

  const origin = getHeader(req, "origin");
  const host = getHeader(req, "host");
  if (!isAllowedOrigin(origin, host)) {
    res.setHeader("Content-Type", "application/json");
    return res.status(403).json({ error: "Forbidden origin." });
  }

  const accessKeyId = cleanEnvAny([
    "IDRIVE_ACCESS_KEY_ID",
    "IDRIVE_E2_ACCESS_KEY_ID",
    "AWS_ACCESS_KEY_ID"
  ]);
  const secretAccessKey = cleanEnvAny([
    "IDRIVE_SECRET_ACCESS_KEY",
    "IDRIVE_E2_SECRET_ACCESS_KEY",
    "AWS_SECRET_ACCESS_KEY"
  ]);
  const endpoint = resolveEndpoint([
    "IDRIVE_ENDPOINT",
    "IDRIVE_S3_ENDPOINT",
    "IDRIVE_E2_ENDPOINT",
    "IDRIVE_ENDPOINT_URL",
    "AWS_ENDPOINT_URL",
    "AWS_ENDPOINT_URL_S3",
    "S3_ENDPOINT"
  ]);
  const region = resolveRegion(
    cleanEnvAny(["IDRIVE_REGION", "IDRIVE_E2_REGION", "AWS_REGION"]),
    endpoint
  );
  const bucket =
    cleanEnvAny(["IDRIVE_BUCKET_NAME", "IDRIVE_BUCKET", "IDRIVE_E2_BUCKET"]) || "mivo-videos";

  if (!accessKeyId || !secretAccessKey || !endpoint) {
    res.setHeader("Content-Type", "application/json");
    return res.status(503).json({ error: "IDrive e2 signing is not configured." });
  }

  let endpointHost = "";
  try {
    endpointHost = new URL(endpoint).host;
  } catch {
    res.setHeader("Content-Type", "application/json");
    return res.status(500).json({ error: "Invalid IDRIVE_ENDPOINT URL." });
  }

  const s3 = new S3Client({
    region,
    endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED"
  });

  // GET /api/s3-sign?url=<encodedIdriveUrl> -> 302 redirect to fresh presigned GET URL
  if (req.method === "GET") {
    let targetUrl = "";
    try {
      const parsedReq = new URL(req.url || "/", "http://localhost");
      targetUrl = parsedReq.searchParams.get("url") || "";
    } catch {}
    const key = targetUrl ? extractBucketKey(targetUrl, endpointHost, bucket) : null;
    if (!key) {
      res.setHeader("Content-Type", "application/json");
      return res.status(400).json({ error: "Invalid or unsupported media URL." });
    }
    try {
      const responseContentType = inferResponseContentType(key);
      const cacheHeader = responseContentType === "application/vnd.apple.mpegurl"
        ? "public, max-age=60"
        : "public, max-age=21600, immutable";
      const signedUrl = await getSignedUrl(
        s3,
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          ...(responseContentType ? { ResponseContentType: responseContentType } : {}),
          ResponseCacheControl: cacheHeader
        }),
        { expiresIn: PRESIGN_GET_EXPIRES_SEC }
      );
      res.setHeader("Cache-Control", "private, max-age=300");
      res.setHeader("Location", signedUrl);
      const r302 = res.status(302);
      if (typeof r302.end === "function") return r302.end();
      return r302.json({ url: signedUrl });
    } catch (err) {
      console.error("[s3-sign] GET sign failed:", err);
      res.setHeader("Content-Type", "application/json");
      return res.status(500).json({ error: "Could not sign media URL." });
    }
  }

  // POST /api/s3-sign { urls: string[] } -> batch signed map
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "private, max-age=300");

  let body: { urls?: unknown } = {};
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  } catch {
    return res.status(400).json({ error: "Invalid JSON body." });
  }

  const rawUrls = Array.isArray(body.urls) ? body.urls : [];
  const uniqueUrls = Array.from(
    new Set(
      rawUrls
        .filter((u): u is string => typeof u === "string")
        .map(u => u.trim())
        .filter(u => /^https?:\/\//i.test(u))
    )
  ).slice(0, MAX_BATCH_URLS);

  const signed: Record<string, string> = {};
  await Promise.all(
    uniqueUrls.map(async rawUrl => {
      const key = extractBucketKey(rawUrl, endpointHost, bucket);
      if (!key) return;
      try {
        const responseContentType = inferResponseContentType(key);
        const cacheHeader = responseContentType === "application/vnd.apple.mpegurl"
          ? "public, max-age=60"
          : "public, max-age=21600, immutable";
        const signedUrl = await getSignedUrl(
          s3,
          new GetObjectCommand({
            Bucket: bucket,
            Key: key,
            ...(responseContentType ? { ResponseContentType: responseContentType } : {}),
            ResponseCacheControl: cacheHeader
          }),
          { expiresIn: PRESIGN_GET_EXPIRES_SEC }
        );
        signed[rawUrl] = signedUrl;
      } catch (err) {
        console.error("[s3-sign] sign failed for key:", key, err);
      }
    })
  );

  return res.status(200).json({ signed, expiresIn: PRESIGN_GET_EXPIRES_SEC });
}
