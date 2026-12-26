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
    enableJsApi?: boolean;
  }
): string {
  const params = new URLSearchParams({
    rel: "0",
    modestbranding: "1",
    showinfo: "0",
    iv_load_policy: "3",
    playsinline: "1"
  });
  if (opts?.autoplay) params.set("autoplay", "1");
  if (typeof opts?.muted === "boolean") {
    params.set("mute", opts.muted ? "1" : "0");
  }
  if (opts?.controls === false) params.set("controls", "0");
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
