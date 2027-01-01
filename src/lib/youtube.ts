// Helpers for zero-cost YouTube & YouTube Shorts video publishing.

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Extract an 11-character YouTube video ID from common YouTube & Shorts URLs.
 * Supports: youtube.com/watch?v=..., youtu.be/..., youtube.com/shorts/...,
 * youtube.com/embed/..., youtube.com/live/..., and m./music. subdomains.
 */
export function extractYouTubeVideoId(rawUrl: string | null | undefined): string | null {
  const input = (rawUrl || "").trim();
  if (!input) return null;

  try {
    const withProto = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    const u = new URL(withProto);
    const host = u.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");

    if (host === "youtu.be") {
      const id = u.pathname.split("/").filter(Boolean)[0] || "";
      return YOUTUBE_ID_RE.test(id) ? id : null;
    }

    if (host === "youtube.com" || host === "music.youtube.com" || host === "youtube-nocookie.com") {
      const vParam = u.searchParams.get("v");
      if (vParam && YOUTUBE_ID_RE.test(vParam)) return vParam;

      const segments = u.pathname.split("/").filter(Boolean);
      if (segments.length >= 2 && ["shorts", "embed", "live", "v"].includes(segments[0])) {
        const id = segments[1];
        return YOUTUBE_ID_RE.test(id) ? id : null;
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function isYouTubeUrl(url: string | null | undefined): boolean {
  return extractYouTubeVideoId(url) !== null;
}

export function isYouTubeShortsUrl(rawUrl: string | null | undefined): boolean {
  const input = (rawUrl || "").trim();
  if (!input) return false;
  try {
    const withProto = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    const u = new URL(withProto);
    return /^\/shorts\/[A-Za-z0-9_-]{11}(?:[/?#]|$)/.test(u.pathname);
  } catch {
    return false;
  }
}

export function getCleanYouTubeThumbnailUrl(videoId: string): string {
  return `https://img.youtube.com/vi/${encodeURIComponent(videoId)}/maxresdefault.jpg`;
}

export function getYouTubeFallbackThumbnailUrl(videoId: string): string {
  return `https://img.youtube.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
}

export function getYouTubeThumbnailUrl(videoId: string): string {
  return getCleanYouTubeThumbnailUrl(videoId);
}

/**
 * Returns true when a thumbnail URL looks like a custom image uploaded directly
 * to Supabase (or another non-YouTube host), rather than a YouTube thumbnail URL.
 */
export function isCustomUploadedThumbnail(url: string | null | undefined): boolean {
  const val = (url || "").trim();
  if (!val) return false;
  if (/ytimg\.com|img\.youtube\.com|youtube\.com/i.test(val)) return false;
  return /^https?:\/\//i.test(val) || val.startsWith("data:") || val.startsWith("blob:");
}

export function resolveCleanThumbnail(
  thumbnailUrl: string | null | undefined,
  videoUrl: string | null | undefined
): { src: string | null; fallback: string | null } {
  const ytId = extractYouTubeVideoId(videoUrl);
  const trimmed = (thumbnailUrl || "").trim();
  const isSafeUrl =
    /^https?:\/\//i.test(trimmed) ||
    /^data:image\//i.test(trimmed) ||
    trimmed.startsWith("blob:");

  if (trimmed && isSafeUrl) {
    // If stored thumbnail is a low-res YouTube URL (e.g. hqdefault/mqdefault/default),
    // prefer crisp HD maxresdefault with hqdefault as fallback (zero DB changes needed).
    const isLowResYtThumb =
      ytId &&
      /https?:\/\/(?:i\.ytimg\.com|img\.youtube\.com)\/vi\/[^/]+\/(?:hqdefault|mqdefault|default)\.jpg/i.test(
        trimmed
      );
    if (isLowResYtThumb && ytId) {
      return {
        src: getCleanYouTubeThumbnailUrl(ytId),
        fallback: getYouTubeFallbackThumbnailUrl(ytId)
      };
    }
    return {
      src: trimmed,
      fallback: ytId && !isCustomUploadedThumbnail(trimmed) ? getYouTubeFallbackThumbnailUrl(ytId) : null
    };
  }
  if (ytId) {
    return {
      src: getCleanYouTubeThumbnailUrl(ytId),
      fallback: getYouTubeFallbackThumbnailUrl(ytId)
    };
  }
  return { src: null, fallback: null };
}

export function getYouTubeWatchUrl(videoId: string, isShort = false): string {
  const id = encodeURIComponent(videoId);
  return isShort
    ? `https://www.youtube.com/shorts/${id}`
    : `https://www.youtube.com/watch?v=${id}`;
}

export function normalizeVideoUrl(rawUrl: string | null | undefined, isShortHint = false): string {
  const input = (rawUrl || "").trim();
  if (!input) return "";
  const ytId = extractYouTubeVideoId(input);
  if (ytId) {
    return getYouTubeWatchUrl(ytId, isShortHint || isYouTubeShortsUrl(input));
  }
  return input;
}

export function getYouTubeEmbedUrl(
  videoId: string,
  opts?: {
    autoplay?: boolean;
    muted?: boolean;
    loop?: boolean;
    controls?: boolean;
    showinfo?: boolean;
    ivLoadPolicy?: 1 | 3;
    disablekb?: boolean;
    fs?: boolean;
    enableJsApi?: boolean;
  }
): string {
  const params = new URLSearchParams();
  if (opts?.autoplay) params.set("autoplay", "1");
  if (typeof opts?.muted === "boolean") {
    params.set("mute", opts.muted ? "1" : "0");
  }
  if (opts?.controls === false) params.set("controls", "0");
  params.set("modestbranding", "1");
  params.set("rel", "0");
  if (opts?.showinfo === false) params.set("showinfo", "0");
  if (typeof opts?.ivLoadPolicy === "number") params.set("iv_load_policy", String(opts.ivLoadPolicy));
  if (opts?.disablekb) params.set("disablekb", "1");
  if (opts?.fs === false) params.set("fs", "0");
  params.set("playsinline", "1");
  if (opts?.enableJsApi) {
    params.set("enablejsapi", "1");
    if (typeof window !== "undefined" && window.location?.origin) {
      params.set("origin", window.location.origin);
    }
  }
  if (opts?.loop) {
    params.set("loop", "1");
    params.set("playlist", videoId);
  }
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${params.toString()}`;
}

export function sendYouTubeCommand(
  iframe: HTMLIFrameElement | null,
  func: string,
  args: unknown[] = []
): void {
  const win = iframe?.contentWindow;
  if (!win) return;
  try {
    win.postMessage(
      JSON.stringify({ event: "command", func, args }),
      "*"
    );
  } catch {
    // Ignore cross-origin messaging errors
  }
}

export function subscribeYouTubeIframe(iframe: HTMLIFrameElement | null): void {
  const win = iframe?.contentWindow;
  if (!win) return;
  try {
    win.postMessage(JSON.stringify({ event: "listening" }), "*");
    sendYouTubeCommand(iframe, "addEventListener", ["onReady"]);
    sendYouTubeCommand(iframe, "addEventListener", ["onStateChange"]);
  } catch {
    // Ignore cross-origin messaging errors
  }
}

export type YTPlayerInstance = {
  playVideo?: () => void;
  pauseVideo?: () => void;
  stopVideo?: () => void;
  seekTo?: (seconds: number, allowSeekAhead?: boolean) => void;
  loadVideoById?: (
    videoIdOrOpts: string | { videoId: string; startSeconds?: number }
  ) => void;
  mute?: () => void;
  unMute?: () => void;
  isMuted?: () => boolean;
  setVolume?: (volume: number) => void;
  getCurrentTime?: () => number;
  getDuration?: () => number;
  getVideoLoadedFraction?: () => number;
  getPlayerState?: () => number;
  getPlaybackQuality?: () => string;
  setPlaybackQuality?: (suggestedQuality: string) => void;
  setPlaybackRate?: (suggestedRate: number) => void;
  loadModule?: (moduleName: string) => void;
  unloadModule?: (moduleName: string) => void;
  setOption?: (moduleName: string, optionName: string, value: unknown) => void;
  getIframe?: () => HTMLIFrameElement | null;
  destroy?: () => void;
};

export type YTPlayerConstructorOptions = {
  width?: string | number;
  height?: string | number;
  host?: string;
  videoId: string;
  playerVars?: Record<string, string | number | undefined>;
  events?: {
    onReady?: (event: { target: YTPlayerInstance }) => void;
    onStateChange?: (event: { target: YTPlayerInstance; data: number }) => void;
    onError?: (event: { target: YTPlayerInstance; data: number }) => void;
    onPlaybackQualityChange?: (event: { target: YTPlayerInstance; data: string }) => void;
  };
};

export type YTPlayerNamespace = {
  Player: new (
    el: HTMLElement | string,
    opts: YTPlayerConstructorOptions
  ) => YTPlayerInstance;
};

let ytIframeApiPromise: Promise<YTPlayerNamespace | null> | null = null;

/**
 * Loads the official YouTube IFrame Player API (`https://www.youtube.com/iframe_api`)
 * once per page and safely chains any existing `window.onYouTubeIframeAPIReady` callback.
 */
export function loadYouTubeIframeApi(timeoutMs = 10000): Promise<YTPlayerNamespace | null> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve(null);
  }
  const w = window as unknown as {
    YT?: YTPlayerNamespace;
    onYouTubeIframeAPIReady?: () => void;
  };
  if (w.YT?.Player) return Promise.resolve(w.YT);
  if (ytIframeApiPromise) return ytIframeApiPromise;

  ytIframeApiPromise = new Promise<YTPlayerNamespace | null>(resolve => {
    let settled = false;
    const finish = (ns: YTPlayerNamespace | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      window.clearInterval(pollId);
      resolve(ns);
    };

    const timeoutId = window.setTimeout(() => {
      finish(w.YT?.Player ? w.YT : null);
    }, timeoutMs);

    const pollId = window.setInterval(() => {
      if (w.YT?.Player) {
        finish(w.YT);
      }
    }, 150);

    const prevReady = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === "function") {
        try {
          prevReady();
        } catch {}
      }
      if (w.YT?.Player) finish(w.YT);
    };

    const existingScript = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (!existingScript) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = () => finish(null);
      document.head.appendChild(script);
    }
  }).then(ns => {
    if (!ns) ytIframeApiPromise = null;
    return ns;
  });

  return ytIframeApiPromise;
}

export function formatYouTubePlayerError(code?: number | null): string {
  if (code === 2) return "YouTube वीडियो लिंक सही नहीं है।";
  if (code === 5) return "वीडियो प्ले करने में तकनीकी दिक्कत आई। कृपया दोबारा चलाएँ।";
  if (code === 100) return "यह वीडियो हटाया जा चुका है या निजी (Private) है।";
  if (code === 101 || code === 150) {
    return "मालिक ने इस वीडियो को दूसरे ऐप में चलाने की अनुमति नहीं दी है।";
  }
  return "वीडियो चलने में दिक्कत आई। कृपया दोबारा चलाएँ।";
}

export type YouTubeMetadata = {
  videoId: string;
  title: string;
  authorName: string;
  thumbnailUrl: string;
};

const ytMetadataCache = new Map<string, YouTubeMetadata>();

async function fetchJsonWithTimeout(url: string, timeoutMs = 6000): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => {
    try {
      controller.abort(new Error("Metadata fetch timed out"));
    } catch {
      controller.abort();
    }
  }, timeoutMs);

  try {
    const res = await fetch(url, {
      method: "GET",
      mode: "cors",
      signal: controller.signal
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

/**
 * Fetches real YouTube / YouTube Shorts video title and channel name via
 * YouTube oEmbed with noembed.com fallback. Strips query params like `?si=...`
 * by normalizing through `extractYouTubeVideoId`.
 */
export async function fetchYouTubeMetadata(
  urlOrId: string | null | undefined
): Promise<YouTubeMetadata | null> {
  const raw = (urlOrId || "").trim();
  if (!raw) return null;
  const videoId = YOUTUBE_ID_RE.test(raw) ? raw : extractYouTubeVideoId(raw);
  if (!videoId) return null;

  const cached = ytMetadataCache.get(videoId);
  if (cached) return cached;

  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  const endpoints = [
    `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
    `https://noembed.com/embed?url=${encodeURIComponent(watchUrl)}`
  ];

  for (const endpoint of endpoints) {
    const data = await fetchJsonWithTimeout(endpoint, 6000);
    if (!data) continue;
    const title = typeof data.title === "string" ? data.title.trim() : "";
    const authorName = typeof data.author_name === "string" ? data.author_name.trim() : "";
    if (!title || /^error$/i.test(title) || typeof data.error === "string") continue;

    const meta: YouTubeMetadata = {
      videoId,
      title,
      authorName,
      thumbnailUrl: getCleanYouTubeThumbnailUrl(videoId)
    };
    ytMetadataCache.set(videoId, meta);
    return meta;
  }

  return null;
}
