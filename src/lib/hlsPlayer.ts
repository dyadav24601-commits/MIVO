// Lightweight lazy-loaded hls.js helper for true chunked/segmented .m3u8 streaming
// with adaptive buffer control (maxBufferLength: 10s, maxMaxBufferLength: 30s),
// private IDrive e2 manifest rewriting via /api/s3-sign, real quality level switching,
// and automatic network/media error recovery.
//
// Uses dynamic import("hls.js") so the main bundle stays fast and Safari/iOS can use
// native HLS playback directly without downloading the extra JS chunk.

export function isHlsUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const clean = url.trim().split("#")[0].split("?")[0].toLowerCase();
  return clean.endsWith(".m3u8");
}

function isIdriveHostUrl(url: string): boolean {
  return (
    /\/\/[^/]*idrivee2(?:-\d+)?\.com\//i.test(url) ||
    /\/\/[^/]*e2-\d+\.dev\//i.test(url) ||
    /\/\/[^/]*\.idrivecloud\.io\//i.test(url) ||
    /\/mivo-videos\//i.test(url)
  );
}

/**
 * Ensures private IDrive e2 .m3u8 manifests route through GET /api/s3-sign so child
 * playlists and every .ts/.m4s segment URL are signed automatically while video bytes
 * still stream directly from IDrive e2.
 */
export function resolveHlsManifestUrl(url: string): string {
  const trimmed = url.trim();
  if (!isHlsUrl(trimmed)) return trimmed;
  if (trimmed.includes("/api/s3-sign?")) return trimmed;
  if (isIdriveHostUrl(trimmed)) {
    const cleanBase = trimmed.split("#")[0].split("?")[0];
    return `/api/s3-sign?url=${encodeURIComponent(cleanBase)}`;
  }
  return trimmed;
}

export type HlsLevelOption = {
  index: number;
  height: number;
  width: number;
  bitrate: number;
  label: string;
};

export type HlsAttachOptions = {
  onError?: (message: string) => void;
  onLevels?: (levels: HlsLevelOption[]) => void;
  onLevelSwitched?: (height: number, auto: boolean) => void;
};

export type HlsController = {
  destroy: () => void;
  /** Pass -1 for Auto (adaptive bitrate), or a specific level index. */
  setLevel: (levelIndex: number) => void;
  /** Convenience helper: pass e.g. 240, 360, 720, or null for Auto. */
  setTargetHeight: (height: number | null) => void;
};

/**
 * Attaches an HLS (.m3u8) stream and returns a controller for cleanup & quality switching.
 */
export function attachHlsController(
  el: HTMLMediaElement,
  url: string,
  options: HlsAttachOptions = {}
): HlsController {
  if (!isHlsUrl(url)) {
    return { destroy: () => {}, setLevel: () => {}, setTargetHeight: () => {} };
  }

  const manifestUrl = resolveHlsManifestUrl(url);

  // Native HLS support (Safari / iOS)
  if (el.canPlayType("application/vnd.apple.mpegurl")) {
    el.src = manifestUrl;
    return { destroy: () => {}, setLevel: () => {}, setTargetHeight: () => {} };
  }

  let cancelled = false;
  let hlsRef: {
    destroy: () => void;
    currentLevel: number;
    levels: Array<{ height?: number; width?: number; bitrate?: number }>;
  } | null = null;
  let pendingTargetHeight: number | null | undefined = undefined;
  let pendingLevelIndex: number | undefined = undefined;
  let isAutoMode = true;

  const applyTargetHeight = (
    hls: NonNullable<typeof hlsRef>,
    height: number | null
  ) => {
    if (height === null) {
      isAutoMode = true;
      hls.currentLevel = -1;
      return;
    }
    const levels = hls.levels || [];
    let bestIdx = -1;
    let bestDiff = Number.POSITIVE_INFINITY;
    levels.forEach((lv, idx) => {
      const h = Number(lv.height || 0);
      const w = Number(lv.width || 0);
      // scale=w=...:h=...:force_original_aspect_ratio=decrease always caps height at the tier label (144/240/360/480)
      const tier = h > 0 ? h : w;
      const diff = Math.abs(tier - height);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = idx;
      }
    });
    if (bestIdx >= 0) {
      isAutoMode = false;
      hls.currentLevel = bestIdx;
    }
  };

  void import("hls.js")
    .then(mod => {
      if (cancelled) return;
      const Hls = mod.default;
      if (!Hls || !Hls.isSupported()) {
        el.src = manifestUrl;
        return;
      }

      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        startLevel: 2,
        abrBandWidthFactor: 0.85,
        abrBandWidthUpFactor: 0.7,
        abrEwmaDefaultEstimate: 500000,
        maxBufferLength: 15,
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
      hlsRef = hls;

      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        const list: HlsLevelOption[] = (data?.levels || []).map((lv, index) => {
          const w = Number(lv.width || 0);
          const h = Number(lv.height || 0);
          const tier = h > 0 ? h : w;
          return {
            index,
            width: w,
            height: h,
            bitrate: Number(lv.bitrate || 0),
            label: tier > 0 ? `${tier}p` : `Level ${index + 1}`
          };
        });
        options.onLevels?.(list);
        if (pendingLevelIndex !== undefined) {
          isAutoMode = pendingLevelIndex === -1;
          hls.currentLevel = pendingLevelIndex;
        } else if (pendingTargetHeight !== undefined) {
          applyTargetHeight(hls, pendingTargetHeight);
        }
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
        const lv = hls.levels?.[data.level];
        if (!lv) return;
        const w = Number(lv.width || 0);
        const h = Number(lv.height || 0);
        const tier = h > 0 ? h : w;
        if (tier > 0) {
          options.onLevelSwitched?.(tier, isAutoMode);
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
        hlsRef = null;
        options.onError?.("Adaptive stream interrupted. Please tap Retry.");
      });

      hls.loadSource(manifestUrl);
      hls.attachMedia(el);
    })
    .catch(() => {
      if (!cancelled) {
        el.src = manifestUrl;
      }
    });

  return {
    destroy: () => {
      cancelled = true;
      try {
        hlsRef?.destroy();
      } catch {}
      hlsRef = null;
    },
    setLevel: (levelIndex: number) => {
      pendingLevelIndex = levelIndex;
      pendingTargetHeight = undefined;
      if (hlsRef) {
        isAutoMode = levelIndex === -1;
        hlsRef.currentLevel = levelIndex;
      }
    },
    setTargetHeight: (height: number | null) => {
      pendingTargetHeight = height;
      pendingLevelIndex = undefined;
      if (hlsRef) {
        applyTargetHeight(hlsRef, height);
      }
    }
  };
}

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
  return attachHlsController(el, url, options).destroy;
}
