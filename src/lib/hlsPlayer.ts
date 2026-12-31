// Lightweight lazy-loaded hls.js helper for true chunked/segmented .m3u8 streaming
// with adaptive buffer control (maxBufferLength: 10s, maxMaxBufferLength: 30s) and
// automatic network/media error recovery.
//
// Uses dynamic import("hls.js") so the main bundle stays fast and Safari/iOS can use
// native HLS playback directly without downloading the extra JS chunk.

export function isHlsUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const clean = url.trim().split("#")[0].split("?")[0].toLowerCase();
  return clean.endsWith(".m3u8");
}

export type HlsAttachOptions = {
  onError?: (message: string) => void;
};

/**
 * Attaches an HLS (.m3u8) stream to the provided HTMLMediaElement using native HLS
 * where supported (Safari/iOS) or hls.js with small-chunk adaptive buffering everywhere else.
 * Returns a cleanup function that must be called on unmount or source change.
 */
export function attachHlsStream(
  el: HTMLMediaElement,
  url: string,
  options: HlsAttachOptions = {}
): () => void {
  if (!isHlsUrl(url)) {
    return () => {};
  }

  // Native HLS support (Safari / iOS)
  if (el.canPlayType("application/vnd.apple.mpegurl")) {
    el.src = url;
    return () => {};
  }

  let cancelled = false;
  let destroyInstance: (() => void) | null = null;

  void import("hls.js")
    .then(mod => {
      if (cancelled) return;
      const Hls = mod.default;
      if (!Hls || !Hls.isSupported()) {
        el.src = url;
        return;
      }

      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        maxBufferLength: 10,
        maxMaxBufferLength: 30,
        maxBufferSize: 30 * 1000 * 1000,
        backBufferLength: 30,
        startFragPrefetch: true,
        fragLoadingMaxRetry: 4,
        manifestLoadingMaxRetry: 4,
        levelLoadingMaxRetry: 4,
        xhrSetup(xhr) {
          xhr.withCredentials = false;
        }
      });

      let netRetries = 0;
      let mediaRetries = 0;

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data?.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && netRetries < 3) {
          netRetries += 1;
          hls.startLoad();
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
          mediaRetries += 1;
          hls.recoverMediaError();
          return;
        }
        try {
          hls.destroy();
        } catch {}
        options.onError?.("Adaptive stream interrupted. Please tap Retry.");
      });

      hls.loadSource(url);
      hls.attachMedia(el);
      destroyInstance = () => {
        try {
          hls.destroy();
        } catch {}
      };
    })
    .catch(() => {
      if (!cancelled) {
        el.src = url;
      }
    });

  return () => {
    cancelled = true;
    destroyInstance?.();
    destroyInstance = null;
  };
}
