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

/**
 * Shared classification rule so Profile Dashboard and Public Channel
 * always agree on uploaded Videos vs Shorts counts.
 */
export function isEffectiveShortVideo(
  v: { id: string; is_short: boolean; video_url: string; duration?: number | null },
  ytId?: string | null
): boolean {
  if (!v.is_short) return false;
  const knownDur = Number(v.duration || 0) > 0 ? Number(v.duration) : getCachedDuration(v.id, ytId);
  if (typeof knownDur === "number" && knownDur > 60) return false;
  return true;
}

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
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session?.user?.id) return;
    dbDurationAttempted.add(videoId);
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

let ytApiLoadingPromise: Promise<boolean> | null = null;
let ytProbeQueue: Promise<unknown> = Promise.resolve();
const ytProbeFailedAt = new Map<string, number>();

type YTIframePlayer = {
  getDuration?: () => number;
  destroy?: () => void;
};

type YTIframeNamespace = {
  Player: new (
    el: HTMLElement,
    opts: {
      width?: string | number;
      height?: string | number;
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (e: { target: YTIframePlayer }) => void;
        onError?: () => void;
      };
    }
  ) => YTIframePlayer;
};

function ensureYouTubeIframeApi(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  const w = window as unknown as {
    YT?: YTIframeNamespace;
    onYouTubeIframeAPIReady?: () => void;
  };
  if (w.YT?.Player) return Promise.resolve(true);
  if (ytApiLoadingPromise) return ytApiLoadingPromise;

  ytApiLoadingPromise = new Promise<boolean>(resolve => {
    const existingScript = document.querySelector('script[src*="youtube.com/iframe_api"]');
    const prevReady = w.onYouTubeIframeAPIReady;
    const timer = window.setTimeout(() => resolve(Boolean(w.YT?.Player)), 8000);

    const checkReady = () => {
      if (w.YT?.Player) {
        window.clearTimeout(timer);
        resolve(true);
      }
    };

    w.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === "function") prevReady();
      checkReady();
    };

    if (!existingScript) {
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.async = true;
      s.onerror = () => {
        window.clearTimeout(timer);
        resolve(false);
      };
      document.head.appendChild(s);
    } else {
      const poll = window.setInterval(() => {
        if (w.YT?.Player) {
          window.clearInterval(poll);
          checkReady();
        }
      }, 200);
      window.setTimeout(() => window.clearInterval(poll), 8000);
    }
  }).finally(() => {
    if (!(window as unknown as { YT?: YTIframeNamespace }).YT?.Player) {
      ytApiLoadingPromise = null;
    }
  });

  return ytApiLoadingPromise;
}

/**
 * Silent, serialized client-side fallback that reads getDuration() directly from
 * YouTube's IFrame Player API using the viewer's own browser (never blocked by
 * datacenter IPs). Never plays audio or autoplays video.
 */
function probeYouTubeDurationClient(ytId: string): Promise<number> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve(0);
  }
  const failedTs = ytProbeFailedAt.get(ytId) || 0;
  if (failedTs && Date.now() - failedTs < 5 * 60_000) {
    return Promise.resolve(0);
  }

  const run = async (): Promise<number> => {
    const cached = getCachedDuration("", ytId);
    if (cached > 0) return cached;

    const apiReady = await ensureYouTubeIframeApi();
    const w = window as unknown as { YT?: YTIframeNamespace };
    if (!apiReady || !w.YT?.Player) return 0;

    return new Promise<number>(resolve => {
      const host = document.createElement("div");
      host.setAttribute("aria-hidden", "true");
      host.style.cssText =
        "position:fixed;left:-9999px;top:-9999px;width:16px;height:16px;opacity:0;pointer-events:none;overflow:hidden;";
      const inner = document.createElement("div");
      host.appendChild(inner);
      document.body.appendChild(host);

      let player: YTIframePlayer | null = null;
      let done = false;
      let pollId: number | null = null;

      const finish = (secs: number) => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        if (pollId !== null) window.clearInterval(pollId);
        try {
          player?.destroy?.();
        } catch {
          // ignore
        }
        host.remove();
        const rounded = Number.isFinite(secs) && secs > 0 ? Math.round(secs) : 0;
        if (rounded > 0) {
          saveCachedDuration("", rounded, ytId);
        } else {
          ytProbeFailedAt.set(ytId, Date.now());
        }
        resolve(rounded);
      };

      const timer = window.setTimeout(() => finish(0), 9000);

      try {
        player = new w.YT!.Player(inner, {
          width: 16,
          height: 16,
          videoId: ytId,
          playerVars: {
            autoplay: 0,
            controls: 0,
            mute: 1,
            playsinline: 1,
            modestbranding: 1,
            rel: 0,
            origin: window.location.origin
          },
          events: {
            onReady: ev => {
              const readNow = () => {
                try {
                  return Number(ev.target.getDuration?.() || 0);
                } catch {
                  return 0;
                }
              };
              const d0 = readNow();
              if (d0 > 0) {
                finish(d0);
                return;
              }
              let tries = 0;
              pollId = window.setInterval(() => {
                tries += 1;
                const d = readNow();
                if (d > 0) {
                  finish(d);
                } else if (tries >= 10) {
                  finish(0);
                }
              }, 350);
            },
            onError: () => finish(0)
          }
        });
      } catch {
        finish(0);
      }
    });
  };

  const next = ytProbeQueue.then(run, run);
  ytProbeQueue = next.then(() => undefined, () => undefined);
  return next;
}

export function fetchYouTubeDuration(ytId: string): Promise<number> {
  if (!ytId) return Promise.resolve(0);
  const existing = getCachedDuration("", ytId);
  if (existing > 0) return Promise.resolve(existing);

  const running = inFlightYt.get(ytId);
  if (running) return running;

  const p = fetch(`/api/video-duration?id=${encodeURIComponent(ytId)}`)
    .then(r => (r.ok ? r.json() : null))
    .then(async data => {
      const secs = Math.round(Number(data?.duration || 0));
      if (Number.isFinite(secs) && secs > 0) {
        saveCachedDuration("", secs, ytId);
        return secs;
      }
      // Fallback when Vercel serverless IP is blocked by YouTube
      return probeYouTubeDurationClient(ytId);
    })
    .catch(() => probeYouTubeDurationClient(ytId))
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
