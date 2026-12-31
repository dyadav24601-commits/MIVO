// Client-side coalesced cache & React hook for resolving IDrive e2 object URLs
// into short-lived Presigned GET URLs via POST /api/s3-sign.
// Works seamlessly whether the IDrive e2 bucket is Public or Private, and ensures
// proper Content-Type streaming headers on every video, Short, audio, and thumbnail.

import { useEffect, useState } from "react";

const CACHE_TTL_MS = 4 * 60 * 60 * 1000; // 4h cache (server signs for 6h)
const FAILED_RETRY_MS = 30 * 1000;
const STORAGE_KEY = "mivo_signed_urls_v1";
const MAX_STORED_ENTRIES = 250;

const signedCache = new Map<string, { url: string; expiresAt: number }>();
const failedCache = new Map<string, number>();
const listeners = new Map<string, Set<(signedUrl: string) => void>>();
const pendingQueue = new Set<string>();
let flushTimer: number | null = null;
let inFlightBatch: Promise<void> | null = null;
let storageHydrated = false;

function stripHash(url: string): string {
  const idx = url.indexOf("#");
  return idx === -1 ? url : url.slice(0, idx);
}

function hydrateCacheFromStorage() {
  if (storageHydrated || typeof window === "undefined") return;
  storageHydrated = true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, { url?: string; expiresAt?: number }>;
    if (!parsed || typeof parsed !== "object") return;
    const now = Date.now();
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.url === "string" && typeof v.expiresAt === "number" && v.expiresAt > now) {
        signedCache.set(k, { url: v.url, expiresAt: v.expiresAt });
      }
    }
  } catch {
    // Ignore corrupt/restricted storage
  }
}

let persistTimer: number | null = null;
function schedulePersistCache() {
  if (typeof window === "undefined" || persistTimer !== null) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    try {
      const now = Date.now();
      const entries = Array.from(signedCache.entries())
        .filter(([, v]) => v.expiresAt > now)
        .sort((a, b) => b[1].expiresAt - a[1].expiresAt)
        .slice(0, MAX_STORED_ENTRIES);
      const obj: Record<string, { url: string; expiresAt: number }> = {};
      for (const [k, v] of entries) {
        obj[k] = v;
      }
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // Ignore quota/storage errors
    }
  }, 150);
}

/**
 * Returns true if the URL looks like an unsigned IDrive e2 S3 object URL.
 * Already-signed presigned URLs (containing X-Amz-Signature) return false.
 */
export function isIdriveMediaUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  if (/X-Amz-Signature=/i.test(trimmed)) return false;
  return (
    /\/\/[^/]*idrivee2(?:-\d+)?\.com\//i.test(trimmed) ||
    /\/\/[^/]*e2-\d+\.dev\//i.test(trimmed) ||
    /\/\/[^/]*\.idrivecloud\.io\//i.test(trimmed) ||
    /\/mivo-videos\//i.test(trimmed)
  );
}

export function getCachedSignedUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  hydrateCacheFromStorage();
  const key = stripHash(rawUrl.trim());
  const hit = signedCache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.url;
  }
  if (hit) {
    signedCache.delete(key);
    schedulePersistCache();
  }
  return null;
}

export function isMediaSignFailed(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  const key = stripHash(rawUrl.trim());
  const failUntil = failedCache.get(key);
  if (failUntil && failUntil > Date.now()) return true;
  if (failUntil) failedCache.delete(key);
  return false;
}

function notifyUrl(rawUrl: string, signedUrl: string) {
  const set = listeners.get(rawUrl);
  if (!set) return;
  set.forEach(cb => {
    try {
      cb(signedUrl);
    } catch {}
  });
}

function subscribeSignedUrl(rawUrl: string, cb: (signedUrl: string) => void): () => void {
  let set = listeners.get(rawUrl);
  if (!set) {
    set = new Set();
    listeners.set(rawUrl, set);
  }
  set.add(cb);
  return () => {
    const cur = listeners.get(rawUrl);
    if (!cur) return;
    cur.delete(cb);
    if (cur.size === 0) listeners.delete(rawUrl);
  };
}

async function sendBatch(urls: string[]): Promise<Record<string, string>> {
  if (urls.length === 0) return {};
  hydrateCacheFromStorage();
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    for (const u of urls) {
      failedCache.set(u, Date.now() + 5000);
      notifyUrl(u, "");
    }
    return {};
  }
  try {
    const res = await fetch("/api/s3-sign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ urls })
    });
    if (!res.ok) {
      for (const u of urls) {
        failedCache.set(u, Date.now() + FAILED_RETRY_MS);
        notifyUrl(u, "");
      }
      return {};
    }
    const data = (await res.json().catch(() => null)) as { signed?: Record<string, string> } | null;
    const map = data?.signed && typeof data.signed === "object" ? data.signed : {};
    const expiresAt = Date.now() + CACHE_TTL_MS;
    let added = false;
    for (const u of urls) {
      const signed = map[u];
      if (signed) {
        signedCache.set(u, { url: signed, expiresAt });
        failedCache.delete(u);
        added = true;
        notifyUrl(u, signed);
      } else {
        failedCache.set(u, Date.now() + FAILED_RETRY_MS);
        notifyUrl(u, "");
      }
    }
    if (added) schedulePersistCache();
    return map;
  } catch {
    for (const u of urls) {
      failedCache.set(u, Date.now() + FAILED_RETRY_MS);
      notifyUrl(u, "");
    }
    return {};
  }
}

function scheduleFlush() {
  if (flushTimer !== null || typeof window === "undefined") return;
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    const batch = Array.from(pendingQueue).slice(0, 120);
    for (const u of batch) pendingQueue.delete(u);
    if (batch.length === 0) return;
    const work = sendBatch(batch).then(() => {
      if (pendingQueue.size > 0) scheduleFlush();
    });
    inFlightBatch = work.finally(() => {
      if (inFlightBatch === work) inFlightBatch = null;
    });
  }, 16);
}

/**
 * Prefetches Presigned GET URLs for a list of media URLs in a single batched API call.
 */
export async function prefetchSignedMediaUrls(urls: Array<string | null | undefined>): Promise<void> {
  hydrateCacheFromStorage();
  const toFetch: string[] = [];
  const seen = new Set<string>();
  const now = Date.now();
  for (const raw of urls) {
    if (!raw || !isIdriveMediaUrl(raw)) continue;
    const clean = stripHash(raw.trim());
    if (seen.has(clean)) continue;
    seen.add(clean);
    if (getCachedSignedUrl(clean)) continue;
    const failUntil = failedCache.get(clean);
    if (failUntil && failUntil > now) continue;
    toFetch.push(clean);
  }
  if (toFetch.length === 0) return;
  for (let i = 0; i < toFetch.length; i += 120) {
    await sendBatch(toFetch.slice(i, i + 120));
  }
}

/**
 * Requests a single signed URL (optionally forcing refresh after a 403/expired error).
 */
export async function requestSignedMediaUrl(
  rawUrl: string | null | undefined,
  forceRefresh = false
): Promise<string | null> {
  if (!rawUrl || !isIdriveMediaUrl(rawUrl)) return rawUrl || null;
  hydrateCacheFromStorage();
  const clean = stripHash(rawUrl.trim());
  if (!forceRefresh) {
    const hit = getCachedSignedUrl(clean);
    if (hit) return hit;
  } else {
    signedCache.delete(clean);
    failedCache.delete(clean);
    schedulePersistCache();
  }
  const map = await sendBatch([clean]);
  return map[clean] || null;
}

export function useResolvedMediaState(rawUrl: string | null | undefined): {
  url: string;
  loading: boolean;
  failed: boolean;
} {
  const clean = rawUrl ? stripHash(rawUrl.trim()) : "";
  const needsSign = Boolean(clean && isIdriveMediaUrl(clean));

  const [state, setState] = useState<{ url: string; loading: boolean; failed: boolean }>(() => {
    if (!clean) return { url: "", loading: false, failed: false };
    if (!needsSign) return { url: rawUrl!.trim(), loading: false, failed: false };
    const cached = getCachedSignedUrl(clean);
    if (cached) return { url: cached, loading: false, failed: false };
    if (isMediaSignFailed(clean)) return { url: "", loading: false, failed: true };
    return { url: "", loading: true, failed: false };
  });

  useEffect(() => {
    if (!clean) {
      setState({ url: "", loading: false, failed: false });
      return;
    }
    if (!needsSign) {
      setState({ url: rawUrl!.trim(), loading: false, failed: false });
      return;
    }
    const cached = getCachedSignedUrl(clean);
    if (cached) {
      setState({ url: cached, loading: false, failed: false });
      return;
    }
    if (isMediaSignFailed(clean)) {
      setState({ url: "", loading: false, failed: true });
      return;
    }
    setState({ url: "", loading: true, failed: false });
    const unsub = subscribeSignedUrl(clean, signed => {
      if (signed) {
        setState({ url: signed, loading: false, failed: false });
      } else {
        setState({ url: "", loading: false, failed: true });
      }
    });
    pendingQueue.add(clean);
    scheduleFlush();
    return unsub;
  }, [clean, needsSign, rawUrl]);

  return state;
}

/**
 * React hook returning the playback-ready URL:
 * - Non-IDrive URLs (YouTube, legacy Supabase, data/blob URLs) pass through immediately.
 * - IDrive e2 URLs return their cached Presigned GET URL immediately when ready, or
 *   "" while coalescing into a single batched /api/s3-sign request (NEVER returning
 *   the raw unsigned IDrive e2 URL which hits CloudFront text/html).
 */
export function useResolvedMediaUrl(rawUrl: string | null | undefined): string {
  return useResolvedMediaState(rawUrl).url;
}

