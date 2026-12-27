// Background Audio, Queue, Repeat/Shuffle, and W3C Media Session helpers for MIVO.
// Works with zero paid APIs across Web / PWA / Chrome Android / iOS Safari.

export type RepeatMode = "off" | "all" | "one";

export type MediaKind = "audio" | "video" | "youtube";

export const AUDIO_EXTENSIONS_RE = /\.(?:mp3|m4a|aac|wav|ogg|opus|flac)(?:[?#].*)?$/i;

const BG_AUDIO_PREFS_KEY = "mivo_bg_audio_prefs_v1";
const LAST_PLAYBACK_KEY = "mivo_last_playback_state_v1";

export type BgAudioPrefs = {
  repeatMode: RepeatMode;
  shuffle: boolean;
  audioMode: boolean;
};

export type LastPlaybackState = {
  videoId: string;
  title: string;
  currentTime: number;
  duration: number;
  wasPlaying: boolean;
  updatedAt: number;
};

export function isAudioUrl(url: string | null | undefined): boolean {
  const clean = (url || "").trim();
  if (!clean) return false;
  if (/^data:audio\//i.test(clean)) return true;
  if (clean.includes("/audio/")) return true;
  return AUDIO_EXTENSIONS_RE.test(clean);
}

export function isAudioFile(file: File | null | undefined): boolean {
  if (!file) return false;
  if (file.type && file.type.toLowerCase().startsWith("audio/")) return true;
  return AUDIO_EXTENSIONS_RE.test(file.name || "");
}

export function nextRepeatMode(current: RepeatMode): RepeatMode {
  if (current === "off") return "all";
  if (current === "all") return "one";
  return "off";
}

export function loadBgAudioPrefs(): BgAudioPrefs {
  try {
    const raw = localStorage.getItem(BG_AUDIO_PREFS_KEY);
    if (!raw) return { repeatMode: "off", shuffle: false, audioMode: false };
    const parsed = JSON.parse(raw) as Partial<BgAudioPrefs>;
    const repeatMode: RepeatMode =
      parsed.repeatMode === "all" || parsed.repeatMode === "one" ? parsed.repeatMode : "off";
    return {
      repeatMode,
      shuffle: Boolean(parsed.shuffle),
      audioMode: Boolean(parsed.audioMode)
    };
  } catch {
    return { repeatMode: "off", shuffle: false, audioMode: false };
  }
}

export function saveBgAudioPrefs(prefs: BgAudioPrefs): void {
  try {
    localStorage.setItem(BG_AUDIO_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function saveLastPlaybackState(state: LastPlaybackState): void {
  if (!state.videoId) return;
  try {
    localStorage.setItem(
      LAST_PLAYBACK_KEY,
      JSON.stringify({
        ...state,
        currentTime: Number.isFinite(state.currentTime) ? Math.max(0, state.currentTime) : 0,
        duration: Number.isFinite(state.duration) ? Math.max(0, state.duration) : 0,
        updatedAt: Date.now()
      })
    );
  } catch {
    // ignore storage errors
  }
}

export function loadLastPlaybackState(): LastPlaybackState | null {
  try {
    const raw = localStorage.getItem(LAST_PLAYBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastPlaybackState>;
    if (!parsed || typeof parsed.videoId !== "string" || !parsed.videoId) return null;
    return {
      videoId: parsed.videoId,
      title: typeof parsed.title === "string" ? parsed.title : "",
      currentTime: Number.isFinite(parsed.currentTime) ? Math.max(0, Number(parsed.currentTime)) : 0,
      duration: Number.isFinite(parsed.duration) ? Math.max(0, Number(parsed.duration)) : 0,
      wasPlaying: Boolean(parsed.wasPlaying),
      updatedAt: Number.isFinite(parsed.updatedAt) ? Number(parsed.updatedAt) : 0
    };
  } catch {
    return null;
  }
}

export function clearLastPlaybackState(): void {
  try {
    localStorage.removeItem(LAST_PLAYBACK_KEY);
  } catch {
    // ignore
  }
}

/**
 * Picks the next track index in a queue respecting repeat mode and shuffle.
 * Returns -1 when playback should stop (e.g., end of queue with repeat = "off").
 */
export function getNextQueueIndex(
  queueLength: number,
  currentIndex: number,
  repeatMode: RepeatMode,
  shuffle: boolean,
  rng: () => number = Math.random
): number {
  if (queueLength <= 0) return -1;
  if (repeatMode === "one" && currentIndex >= 0 && currentIndex < queueLength) {
    return currentIndex;
  }
  if (queueLength === 1) {
    return repeatMode === "all" ? 0 : -1;
  }
  if (shuffle) {
    let pick = Math.floor(rng() * queueLength);
    if (pick === currentIndex) {
      pick = (pick + 1) % queueLength;
    }
    return pick;
  }
  const nextIdx = currentIndex + 1;
  if (nextIdx < queueLength) return nextIdx;
  return repeatMode === "all" ? 0 : -1;
}

/**
 * Picks the previous track index in a queue respecting repeat mode.
 */
export function getPrevQueueIndex(
  queueLength: number,
  currentIndex: number,
  repeatMode: RepeatMode
): number {
  if (queueLength <= 0) return -1;
  if (queueLength === 1) return 0;
  const prevIdx = currentIndex - 1;
  if (prevIdx >= 0) return prevIdx;
  return repeatMode === "all" ? queueLength - 1 : 0;
}

export type MediaSessionSyncInput = {
  title: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  isPlaying: boolean;
  duration: number;
  position: number;
  playbackRate?: number;
  onPlay?: () => void;
  onPause?: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  onSeekBackward?: () => void;
  onSeekForward?: () => void;
  onSeekTo?: (seconds: number) => void;
  onStop?: () => void;
};

function safeSetActionHandler(
  ms: MediaSession,
  action: MediaSessionAction,
  handler: MediaSessionActionHandler | null
): void {
  try {
    ms.setActionHandler(action, handler);
  } catch {
    // Some older browsers/WebViews do not support every MediaSession action
  }
}

function buildArtwork(artworkUrl?: string): MediaImage[] {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const list: MediaImage[] = [];
  if (artworkUrl && /^https?:\/\//i.test(artworkUrl)) {
    list.push({ src: artworkUrl, sizes: "512x512" });
  }
  if (origin) {
    list.push({ src: `${origin}/icon-192.png?v=2`, sizes: "192x192", type: "image/png" });
    list.push({ src: `${origin}/icon-512.png?v=2`, sizes: "512x512", type: "image/png" });
  }
  return list;
}

/**
 * Syncs lock-screen notification metadata, Bluetooth/headphone controls, and
 * playback progress with the browser/OS Media Session API.
 */
export function syncMediaSession(input: MediaSessionSyncInput): boolean {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) {
    return false;
  }
  const ms = navigator.mediaSession;
  try {
    if (typeof MediaMetadata !== "undefined") {
      ms.metadata = new MediaMetadata({
        title: input.title || "MIVO",
        artist: input.artist || "MIVO Creator",
        album: input.album || "MIVO",
        artwork: buildArtwork(input.artworkUrl)
      });
    }
  } catch {
    // Ignore metadata constructor errors on restricted WebViews
  }

  try {
    ms.playbackState = input.isPlaying ? "playing" : "paused";
  } catch {
    // ignore
  }

  safeSetActionHandler(ms, "play", input.onPlay ? () => input.onPlay?.() : null);
  safeSetActionHandler(ms, "pause", input.onPause ? () => input.onPause?.() : null);
  safeSetActionHandler(ms, "previoustrack", input.onPrevious ? () => input.onPrevious?.() : null);
  safeSetActionHandler(ms, "nexttrack", input.onNext ? () => input.onNext?.() : null);
  safeSetActionHandler(
    ms,
    "seekbackward",
    input.onSeekBackward ? () => input.onSeekBackward?.() : null
  );
  safeSetActionHandler(
    ms,
    "seekforward",
    input.onSeekForward ? () => input.onSeekForward?.() : null
  );
  safeSetActionHandler(
    ms,
    "seekto",
    input.onSeekTo
      ? details => {
          if (typeof details.seekTime === "number" && Number.isFinite(details.seekTime)) {
            input.onSeekTo?.(Math.max(0, details.seekTime));
          }
        }
      : null
  );
  safeSetActionHandler(ms, "stop", input.onStop ? () => input.onStop?.() : null);

  if (
    typeof ms.setPositionState === "function" &&
    Number.isFinite(input.duration) &&
    input.duration > 0
  ) {
    const safePos = Math.max(0, Math.min(input.duration, Number.isFinite(input.position) ? input.position : 0));
    const safeRate =
      input.playbackRate && Number.isFinite(input.playbackRate) && input.playbackRate > 0
        ? input.playbackRate
        : 1;
    try {
      ms.setPositionState({
        duration: input.duration,
        playbackRate: safeRate,
        position: safePos
      });
    } catch {
      // Position state may throw on invalid transitions in some WebViews
    }
  }

  return true;
}

export function clearMediaSession(): void {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  const ms = navigator.mediaSession;
  try {
    ms.playbackState = "none";
    ms.metadata = null;
  } catch {
    // ignore
  }
  const actions: MediaSessionAction[] = [
    "play",
    "pause",
    "previoustrack",
    "nexttrack",
    "seekbackward",
    "seekforward",
    "seekto",
    "stop"
  ];
  for (const action of actions) {
    safeSetActionHandler(ms, action, null);
  }
}

/**
 * Reads duration (in seconds) from an uploaded MP3/audio file using an off-screen <audio> element.
 */
export function readAudioFileDuration(file: File): Promise<number> {
  if (typeof document === "undefined") return Promise.resolve(0);
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement("audio");
    audio.preload = "metadata";
    let done = false;

    const finish = (secs: number) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      try {
        audio.removeAttribute("src");
        audio.load();
      } catch {
        // ignore
      }
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(secs) && secs > 0 ? Math.round(secs) : 0);
    };

    const timer = window.setTimeout(() => finish(0), 8000);
    audio.onloadedmetadata = () => finish(audio.duration || 0);
    audio.onerror = () => finish(0);
    audio.src = url;
  });
}
