import { supabase } from "./supabase";

const DURATION_CACHE_KEY = "mivo_video_durations_v1";
const inFlightYt = new Map<string, Promise<number>>();
const inFlightDirect = new Map<string, Promise<number>>();
const dbDurationAttempted = new Set<string>();
let durationDbColumnMissing = false;

function loadCache(): Record<string, number> {
  try {
    const raw = localStorage.getItem(DURATION_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

const cache: Record<string, number> = typeof window !== "undefined" ? loadCache() : {};

function flushCache() {
  try {
    localStorage.setItem(DURATION_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore storage quota errors
  }
}

export function getCachedDuration(videoId: string, ytId?: string | null): number {
  const byId = videoId ? cache[videoId] : 0;
  if (Number.isFinite(byId) && byId > 0) return Math.round(byId);
  if (ytId) {
    const byYt = cache[`yt:${ytId}`];
    if (Number.isFinite(byYt) && byYt > 0) return Math.round(byYt);
  }
  return 0;
}

export function saveCachedDuration(videoId: string, seconds: number, ytId?: string | null) {
  const rounded = Math.round(seconds);
  if (!Number.isFinite(rounded) || rounded <= 0) return;
  let changed = false;
  if (videoId && cache[videoId] !== rounded) {
    cache[videoId] = rounded;
    changed = true;
  }
  if (ytId && cache[`yt:${ytId}`] !== rounded) {
    cache[`yt:${ytId}`] = rounded;
    changed = true;
  }
  if (changed) flushCache();
}

export function markDurationColumnMissing() {
  durationDbColumnMissing = true;
}

export function isDurationColumnMissingError(msg?: string | null): boolean {
  if (!msg) return false;
  return /duration/i.test(msg) && /(column|schema cache|does not exist)/i.test(msg);
}

export async function persistDurationToSupabase(videoId: string, seconds: number) {
  const rounded = Math.round(seconds);
  if (!supabase || durationDbColumnMissing || !videoId || !Number.isFinite(rounded) || rounded <= 0) return;
  if (dbDurationAttempted.has(videoId)) return;
  dbDurationAttempted.add(videoId);
  try {
    const { error } = await supabase
      .from("videos")
      .update({ duration: rounded })
      .eq("id", videoId);
    if (error && isDurationColumnMissingError(error.message)) {
      durationDbColumnMissing = true;
    }
  } catch {
    // ignore RLS / offline errors
  }
}

export function fetchYouTubeDuration(ytId: string): Promise<number> {
  if (!ytId) return Promise.resolve(0);
  const existing = getCachedDuration("", ytId);
  if (existing > 0) return Promise.resolve(existing);

  const running = inFlightYt.get(ytId);
  if (running) return running;

  const p = fetch(`/api/video-duration?id=${encodeURIComponent(ytId)}`)
    .then(r => (r.ok ? r.json() : null))
    .then(data => {
      const secs = Math.round(Number(data?.duration || 0));
      if (Number.isFinite(secs) && secs > 0) {
        saveCachedDuration("", secs, ytId);
        return secs;
      }
      return 0;
    })
    .catch(() => 0)
    .finally(() => {
      inFlightYt.delete(ytId);
    });

  inFlightYt.set(ytId, p);
  return p;
}

/**
 * Probes duration for a direct video URL (.mp4, etc.) using a detached HTMLVideoElement
 * so mobile browsers and Android WebViews reliably fire loadedmetadata even when the card
 * renders only a static <img> thumbnail.
 */
export function probeDirectVideoDuration(videoUrl: string): Promise<number> {
  if (!videoUrl || typeof document === "undefined") return Promise.resolve(0);
  const running = inFlightDirect.get(videoUrl);
  if (running) return running;

  const p = new Promise<number>(resolve => {
    const el = document.createElement("video");
    el.preload = "metadata";
    el.muted = true;
    el.playsInline = true;
    let done = false;

    const finish = (secs: number) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      el.onloadedmetadata = null;
      el.onerror = null;
      try {
        el.removeAttribute("src");
        el.load();
      } catch {
        // ignore cleanup error
      }
      resolve(Number.isFinite(secs) && secs > 0 ? Math.round(secs) : 0);
    };

    const timer = window.setTimeout(() => finish(0), 10000);
    el.onloadedmetadata = () => finish(el.duration || 0);
    el.onerror = () => finish(0);
    el.src = videoUrl;
  }).finally(() => {
    inFlightDirect.delete(videoUrl);
  });

  inFlightDirect.set(videoUrl, p);
  return p;
}
