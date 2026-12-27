import { supabase } from "./supabase";
import { extractYouTubeVideoId } from "./youtube";

const DEFAULT_MAX_THUMB_BYTES = 40 * 1024; // 40 KB target for ultra-fast, low-egress thumbnails
const STORAGE_CACHE_PREFIX = "mivo_auto_thumb_v1_";

// Active signed-in user id synced from App.tsx so auto-heal uploads & DB writes only run for the owner
let activeUserId: string | null = null;
export function setActiveThumbnailUserId(uid: string | null) {
  activeUserId = uid || null;
}

// Module-level caches & listeners so every card heals at most once and updates immediately
const healedUrlMap = new Map<string, string>(); // videoId -> https://... OR blob:/data: session preview
const inFlightHealMap = new Map<string, Promise<string | null>>();
const failedHealSet = new Set<string>();
const listeners = new Map<string, Set<(url: string) => void>>();
const globalListeners = new Set<(videoId: string, url: string) => void>();

// Serialized queue so remote frame extraction never spikes bandwidth (max 1 video probed at a time)
let healQueue: Promise<unknown> = Promise.resolve();

function emitHealed(videoId: string, url: string) {
  healedUrlMap.set(videoId, url);
  const set = listeners.get(videoId);
  if (set) {
    set.forEach(cb => {
      try { cb(url); } catch {}
    });
  }
  globalListeners.forEach(cb => {
    try { cb(videoId, url); } catch {}
  });
}

export function getHealedThumbnailUrl(videoId?: string | null): string | null {
  if (!videoId) return null;
  const mem = healedUrlMap.get(videoId);
  if (mem) return mem;
  try {
    const cached = localStorage.getItem(STORAGE_CACHE_PREFIX + videoId);
    if (cached && /^https?:\/\//i.test(cached)) {
      healedUrlMap.set(videoId, cached);
      return cached;
    }
  } catch {}
  return null;
}

export function subscribeThumbnailHealed(
  videoId: string,
  cb: (url: string) => void
): () => void {
  if (!videoId) return () => {};
  let set = listeners.get(videoId);
  if (!set) {
    set = new Set();
    listeners.set(videoId, set);
  }
  set.add(cb);
  return () => {
    const cur = listeners.get(videoId);
    if (!cur) return;
    cur.delete(cb);
    if (cur.size === 0) listeners.delete(videoId);
  };
}

export function subscribeAnyThumbnailHealed(
  cb: (videoId: string, url: string) => void
): () => void {
  globalListeners.add(cb);
  return () => {
    globalListeners.delete(cb);
  };
}

const canvasToJpegBlob = (canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> =>
  new Promise(resolve => {
    try {
      canvas.toBlob(blob => resolve(blob), "image/jpeg", quality);
    } catch {
      resolve(null);
    }
  });

const blobToDataUrl = (blob: Blob): Promise<string | null> =>
  new Promise(resolve => {
    try {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    } catch {
      resolve(null);
    }
  });

async function compressVideoFrameToJpeg(
  v: HTMLVideoElement,
  maxBytes = DEFAULT_MAX_THUMB_BYTES
): Promise<File | null> {
  if (!v.videoWidth || !v.videoHeight) return null;
  const attempts: Array<{ maxDim: number; quality: number }> = [
    { maxDim: 640, quality: 0.72 },
    { maxDim: 640, quality: 0.56 },
    { maxDim: 540, quality: 0.48 },
    { maxDim: 480, quality: 0.40 },
    { maxDim: 420, quality: 0.34 },
    { maxDim: 360, quality: 0.28 }
  ];

  const longest = Math.max(v.videoWidth, v.videoHeight);
  let bestBlob: Blob | null = null;

  for (const { maxDim, quality } of attempts) {
    const scale = longest > maxDim ? maxDim / longest : 1;
    const width = Math.max(1, Math.round(v.videoWidth * scale));
    const height = Math.max(1, Math.round(v.videoHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;

    ctx.drawImage(v, 0, 0, width, height);
    const blob = await canvasToJpegBlob(canvas, quality);
    if (!blob || blob.size === 0) continue;

    bestBlob = blob;
    if (blob.size <= maxBytes) break;
  }

  if (!bestBlob || bestBlob.size === 0) return null;
  return new File([bestBlob], `auto-thumb-${Date.now()}.jpg`, { type: "image/jpeg" });
}

function captureFromVideoSrc(
  src: string,
  seekSeconds: number,
  maxBytes: number,
  isRemote: boolean
): Promise<File | null> {
  return new Promise(resolve => {
    if (typeof document === "undefined" || !src) {
      resolve(null);
      return;
    }

    const v = document.createElement("video");
    v.preload = isRemote ? "metadata" : "auto";
    v.muted = true;
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.setAttribute("muted", "");
    if (isRemote) {
      v.crossOrigin = "anonymous";
    }

    let settled = false;
    let drawAttempted = false;
    let seekIssued = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      v.onloadedmetadata = null;
      v.onloadeddata = null;
      v.onseeked = null;
      v.onerror = null;
      try {
        v.pause();
        v.removeAttribute("src");
        v.load();
      } catch {}
      if (!isRemote) {
        try { URL.revokeObjectURL(src); } catch {}
      }
    };

    const finish = (result: File | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const attemptDraw = () => {
      if (settled || drawAttempted) return;
      if (!v.videoWidth || !v.videoHeight) return;
      drawAttempted = true;
      compressVideoFrameToJpeg(v, maxBytes)
        .then(finish)
        .catch(() => finish(null));
    };

    const timer = window.setTimeout(() => {
      if (!drawAttempted && v.videoWidth > 0 && v.videoHeight > 0 && v.readyState >= 2) {
        attemptDraw();
      } else {
        finish(null);
      }
    }, isRemote ? 12000 : 8000);

    v.onloadedmetadata = () => {
      const dur = v.duration;
      let target = seekSeconds;
      if (Number.isFinite(dur) && dur > 0) {
        if (dur <= seekSeconds) {
          target = Math.max(0.05, Math.min(dur * 0.5, 0.5));
        } else {
          target = seekSeconds;
        }
      }
      try {
        seekIssued = true;
        v.currentTime = target;
      } catch {
        seekIssued = false;
        if (v.readyState >= 2) attemptDraw();
      }
    };

    v.onseeked = () => {
      attemptDraw();
    };

    v.onloadeddata = () => {
      if (seekIssued) return;
      attemptDraw();
    };

    v.onerror = () => finish(null);
    v.src = src;
  });
}

/**
 * Captures a frame from a local video File at `seekSeconds` (default 1.0s)
 * and compresses it to a lightweight JPEG File (< 40 KB whenever possible).
 */
export const captureVideoThumbnailBlob = (
  file: File,
  seekSeconds = 1.0,
  maxBytes = DEFAULT_MAX_THUMB_BYTES
): Promise<File | null> => {
  if (typeof document === "undefined" || !file) return Promise.resolve(null);
  let objectUrl = "";
  try {
    objectUrl = URL.createObjectURL(file);
  } catch {
    return Promise.resolve(null);
  }
  return captureFromVideoSrc(objectUrl, seekSeconds, maxBytes, false);
};

/**
 * Captures a frame from a remote video URL (requires CORS `Access-Control-Allow-Origin: *`),
 * compresses it to a lightweight JPEG (< 40 KB), and returns the File.
 */
export const captureVideoThumbnailFromUrl = (
  videoUrl: string,
  seekSeconds = 0.5,
  maxBytes = DEFAULT_MAX_THUMB_BYTES
): Promise<File | null> => {
  if (typeof document === "undefined" || !videoUrl) return Promise.resolve(null);
  return captureFromVideoSrc(videoUrl, seekSeconds, maxBytes, true);
};

async function uploadThumbnailFileToSupabase(
  ownerUserId: string,
  videoId: string,
  thumbFile: File
): Promise<string | null> {
  const sb = supabase;
  if (!sb) return null;

  const path = `${ownerUserId}/thumbnails/auto-${videoId}-${Date.now()}.jpg`;
  const sbUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/+$/, "");
  const sbKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

  let uploaded = false;
  if (sbUrl && sbKey) {
    try {
      const { data: sessionData } = await sb.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (token) {
        uploaded = await new Promise<boolean>(resolve => {
          const xhr = new XMLHttpRequest();
          xhr.open("POST", `${sbUrl}/storage/v1/object/videos/${path.split("/").map(encodeURIComponent).join("/")}`, true);
          xhr.setRequestHeader("Authorization", `Bearer ${token}`);
          xhr.setRequestHeader("apikey", sbKey);
          xhr.setRequestHeader("x-upsert", "true");
          xhr.setRequestHeader("cache-control", "public, max-age=31536000, immutable");
          xhr.setRequestHeader("Content-Type", "image/jpeg");
          xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
          xhr.onerror = () => resolve(false);
          xhr.send(thumbFile);
        });
      }
    } catch {
      uploaded = false;
    }
  }

  if (!uploaded) {
    const { error } = await sb.storage.from("videos").upload(path, thumbFile, {
      contentType: "image/jpeg",
      cacheControl: "31536000",
      upsert: true
    });
    if (error) return null;
  }

  const { data: pub } = sb.storage.from("videos").getPublicUrl(path);
  const publicUrl = pub?.publicUrl;
  if (!publicUrl) return null;

  const { error: dbErr } = await sb
    .from("videos")
    .update({ thumbnail_url: publicUrl })
    .eq("id", videoId);

  if (dbErr) {
    return null;
  }

  try {
    localStorage.setItem(STORAGE_CACHE_PREFIX + videoId, publicUrl);
  } catch {}

  return publicUrl;
}

/**
 * One-time auto-heal for existing direct videos/Shorts missing `thumbnail_url`.
 * - Deduplicates per `videoId` and serializes remote probes (max 1 at a time).
 * - Compresses frame to JPEG (< 40 KB).
 * - When the logged-in user owns the video, uploads permanently to Supabase Storage
 *   with `Cache-Control: public, max-age=31536000, immutable` and updates `videos.thumbnail_url`.
 * - Otherwise caches the lightweight JPEG in-memory for the current session so the real
 *   thumbnail shows immediately with zero RLS errors or repeated downloads.
 */
export function autoHealVideoThumbnail(opts: {
  videoId: string;
  videoUrl: string;
  ownerUserId?: string | null;
  seekSeconds?: number;
  forceRetry?: boolean;
}): Promise<string | null> {
  const { videoId, videoUrl, ownerUserId, seekSeconds = 0.5, forceRetry = false } = opts;
  if (!videoId || !videoUrl) return Promise.resolve(null);
  if (extractYouTubeVideoId(videoUrl)) return Promise.resolve(null);

  const existing = getHealedThumbnailUrl(videoId);
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return Promise.resolve(existing || null);
  }
  // If we already have a permanent https URL, reuse it immediately
  if (existing && /^https?:\/\//i.test(existing)) {
    return Promise.resolve(existing);
  }

  const isOwner = Boolean(activeUserId && ownerUserId && activeUserId === ownerUserId);
  // If we have an in-memory session preview and this viewer isn't the owner, reuse it
  if (existing && !isOwner && !forceRetry) {
    return Promise.resolve(existing);
  }

  if (failedHealSet.has(videoId) && !forceRetry) {
    return Promise.resolve(existing || null);
  }

  const inflight = inFlightHealMap.get(videoId);
  if (inflight) return inflight;

  const task = new Promise<string | null>(resolve => {
    healQueue = healQueue
      .catch(() => {})
      .then(async () => {
        try {
          const thumbFile = await captureVideoThumbnailFromUrl(videoUrl, seekSeconds, DEFAULT_MAX_THUMB_BYTES);
          if (!thumbFile) {
            failedHealSet.add(videoId);
            resolve(null);
            return;
          }

          if (isOwner && ownerUserId) {
            const permanentUrl = await uploadThumbnailFileToSupabase(ownerUserId, videoId, thumbFile);
            if (permanentUrl) {
              failedHealSet.delete(videoId);
              emitHealed(videoId, permanentUrl);
              resolve(permanentUrl);
              return;
            }
          }

          // Fallback for anonymous visitors / non-owners (or if upload failed): show real JPEG frame immediately
          const dataUrl = await blobToDataUrl(thumbFile);
          if (dataUrl) {
            emitHealed(videoId, dataUrl);
            resolve(dataUrl);
            return;
          }

          failedHealSet.add(videoId);
          resolve(null);
        } catch {
          failedHealSet.add(videoId);
          resolve(null);
        } finally {
          inFlightHealMap.delete(videoId);
        }
      });
  });

  inFlightHealMap.set(videoId, task);
  return task;
}

/**
 * Batch-generates and permanently uploads missing JPEG thumbnails (< 40 KB)
 * for all direct (non-YouTube) videos owned by `currentUserId`.
 */
export async function backfillMissingThumbnails(
  videos: Array<{ id: string; user_id: string; video_url: string; thumbnail_url?: string | null }>,
  currentUserId: string,
  onProgress?: (done: number, total: number, healed: number) => void
): Promise<{ total: number; healed: number; failed: number }> {
  const targets = videos.filter(
    v =>
      v.user_id === currentUserId &&
      Boolean(v.video_url) &&
      !extractYouTubeVideoId(v.video_url) &&
      !v.thumbnail_url &&
      !(/^https?:\/\//i.test(getHealedThumbnailUrl(v.id) || ""))
  );

  const total = targets.length;
  let done = 0;
  let healed = 0;
  let failed = 0;
  onProgress?.(0, total, 0);

  for (const v of targets) {
    const url = await autoHealVideoThumbnail({
      videoId: v.id,
      videoUrl: v.video_url,
      ownerUserId: v.user_id,
      seekSeconds: 0.5,
      forceRetry: true
    });
    done += 1;
    if (url && /^https?:\/\//i.test(url)) {
      healed += 1;
    } else {
      failed += 1;
    }
    onProgress?.(done, total, healed);
  }

  return { total, healed, failed };
}
