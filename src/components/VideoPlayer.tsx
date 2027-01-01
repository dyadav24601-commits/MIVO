import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from "react";
import {
  extractYouTubeVideoId,
  formatYouTubePlayerError,
  getYouTubeWatchUrl,
  loadYouTubeIframeApi,
  resolveCleanThumbnail,
  sendYouTubeCommand,
  type YTPlayerInstance
} from "../lib/youtube";
import {
  clearYtDiag,
  formatYtDiagReport,
  getYtDiagEntries,
  logYtDiag,
  subscribeYtDiag,
  ytDiagStateName
} from "../lib/ytDiag";
import {
  isIdriveMediaUrl,
  requestSignedMediaUrl,
  useResolvedMediaState,
  useResolvedMediaUrl
} from "../lib/mediaUrls";
import { attachHlsController, isHlsUrl, type HlsController } from "../lib/hlsPlayer";
import {
  clearMediaSession,
  isAudioUrl,
  saveLastPlaybackState,
  setMediaSessionMetadataAndHandlers,
  setMediaSessionPlaybackState,
  setMediaSessionPositionState,
  stopNativeAndroidAudio,
  syncNativeAndroidAudio,
  updateNativeAndroidAudioState,
  type RepeatMode
} from "../lib/audioMedia";
import { MivoThumbFallback } from "./VideoThumbFallback";

export type QualityOption = "Auto" | "480p" | "360p" | "240p" | "144p";
export type SpeedOption = 0.5 | 1 | 1.25 | 1.5 | 2;
export type SleepOption = 0 | 10 | 15 | 30 | 45 | 60;

export const MIVO_MUTE_PREF_KEY = "mivo_user_muted";

export function readUserMutedPref(): boolean {
  try {
    return localStorage.getItem(MIVO_MUTE_PREF_KEY) === "true";
  } catch {
    return false;
  }
}

export function writeUserMutedPref(muted: boolean): void {
  try {
    localStorage.setItem(MIVO_MUTE_PREF_KEY, String(Boolean(muted)));
  } catch {}
}

export const QUALITY_OPTIONS: QualityOption[] = [
  "Auto",
  "480p",
  "360p",
  "240p",
  "144p"
];

export const SPEED_OPTIONS: { value: SpeedOption; label: string }[] = [
  { value: 0.5, label: "0.5x" },
  { value: 1, label: "Normal" },
  { value: 1.25, label: "1.25x" },
  { value: 1.5, label: "1.5x" },
  { value: 2, label: "2x" }
];

type PlayerQuality = {
  id: string;
  label: string;
  ytCode: string;
};

const PLAYER_QUALITY_OPTIONS: PlayerQuality[] = [
  { id: "auto", label: "Auto", ytCode: "auto" },
  { id: "480p", label: "480p", ytCode: "large" },
  { id: "360p", label: "360p", ytCode: "medium" },
  { id: "240p", label: "240p", ytCode: "small" },
  { id: "144p", label: "144p", ytCode: "tiny" }
];

const PLAYER_SPEED_OPTIONS: { value: number; label: string }[] = [
  { value: 0.25, label: "0.25x" },
  { value: 0.5, label: "0.5x" },
  { value: 0.75, label: "0.75x" },
  { value: 1, label: "Normal" },
  { value: 1.25, label: "1.25x" },
  { value: 1.5, label: "1.5x" },
  { value: 1.75, label: "1.75x" },
  { value: 2, label: "2x" }
];

const YT_QUALITY_LABEL: Record<string, string> = {
  highres: "4K",
  hd2160: "2160p",
  hd1440: "1440p",
  hd1080: "1080p",
  hd720: "720p",
  large: "480p",
  medium: "360p",
  small: "240p",
  tiny: "144p"
};

const fmtTime = (s: number) => {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (h > 0) {
    return `${h}:${m < 10 ? "0" : ""}${m}:${sec < 10 ? "0" : ""}${sec}`;
  }
  return `${m}:${sec < 10 ? "0" : ""}${sec}`;
};

type Props = {
  videoId?: string;
  src: string;
  poster?: string;
  title?: string;
  description?: string | null;
  channelName?: string;
  autoPlay?: boolean;
  autoplayNext?: boolean;
  onToggleAutoplay?: () => void;
  audioOnly?: boolean;
  onToggleAudioOnly?: () => void;
  repeatMode?: RepeatMode;
  onCycleRepeat?: () => void;
  shuffle?: boolean;
  onToggleShuffle?: () => void;
  hasNext?: boolean;
  hasPrev?: boolean;
  onNext?: () => void;
  onPrev?: () => void;
  minimized?: boolean;
  onMinimize?: () => void;
  onExpand?: () => void;
  onClose?: () => void;
  onSave?: () => void;
  onReport?: () => void;
  onEnded?: () => void;
};

type SeekFeedback = {
  side: "left" | "right";
  seconds: number;
  id: number;
} | null;

type SheetView = "main" | "quality" | "speed";

const iconShadow: React.CSSProperties = {
  filter: "drop-shadow(0 1px 4px rgba(0,0,0,0.75))"
};

const bareBtn: React.CSSProperties = {
  background: "transparent",
  border: 0,
  color: "#fff",
  padding: 6,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent"
};

const VideoPlayer = forwardRef<HTMLVideoElement, Props>(
  (
    {
      videoId,
      src,
      poster,
      title,
      channelName,
      autoPlay,
      autoplayNext,
      onToggleAutoplay,
      audioOnly = false,
      onToggleAudioOnly,
      repeatMode = "off",
      onCycleRepeat,
      shuffle = false,
      onToggleShuffle,
      hasNext = false,
      hasPrev = false,
      onNext,
      onPrev,
      minimized = false,
      onMinimize,
      onExpand,
      onClose,
      onEnded
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLMediaElement>(null);
    const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
    const ytHostRef = useRef<HTMLDivElement>(null);
    const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
    const ytPollTimerRef = useRef<number | null>(null);
    const ytLastGoodTimeRef = useRef(0);
    const ytResumeAtRef = useRef(0);
    const autoPlayRef = useRef(Boolean(autoPlay));
    const hideTimerRef = useRef<number | null>(null);
    const tapTimerRef = useRef<number | null>(null);
    const lastTapRef = useRef<{ time: number; side: "left" | "right" } | null>(null);
    const seekResetRef = useRef<number | null>(null);
    const seekAccumRef = useRef(0);
    const scrubbingRef = useRef(false);
    const userPausedRef = useRef(false);
    const externalPauseRef = useRef(false);
    const ytPlayingRef = useRef(false);
    const ytTimeRef = useRef(0);
    const ytDurationRef = useRef(0);
    const ytTimersRef = useRef<number[]>([]);
    const curtainTimerRef = useRef<number | null>(null);
    const curtainActiveForPlayRef = useRef(false);
    const lockPillTimerRef = useRef<number | null>(null);
    const toastTimerRef = useRef<number | null>(null);
    const sheetDragStartRef = useRef<number | null>(null);
    const onEndedRef = useRef(onEnded);

    useEffect(() => {
      autoPlayRef.current = Boolean(autoPlay);
    }, [autoPlay]);

    useEffect(() => {
      onEndedRef.current = onEnded;
    }, [onEnded]);

    useImperativeHandle(ref, () => videoRef.current as HTMLVideoElement);

    const youtubeId = extractYouTubeVideoId(src);
    const isAudioFile = !youtubeId && isAudioUrl(src);
    const effectiveAudioMode = isAudioFile || audioOnly;
    const useAudioElement = !youtubeId && effectiveAudioMode;
    const { src: rawResolvedPoster, fallback: posterFallback } = resolveCleanThumbnail(poster, src);
    const mediaIsIdrive = !youtubeId && isIdriveMediaUrl(src);
    const mediaSignState = useResolvedMediaState(!youtubeId ? src : "");
    const resolvedPoster = useResolvedMediaUrl(rawResolvedPoster);
    const [resignedMediaSrc, setResignedMediaSrc] = useState<string | null>(null);
    const [videoError, setVideoError] = useState<string>("");
    const [hasFirstFrame, setHasFirstFrame] = useState<boolean>(false);
    const mediaResignTriedRef = useRef(false);
    const lockedMediaRef = useRef<{ key: string; url: string } | null>(null);
    const playStartedForKeyRef = useRef<string | null>(null);
    const hlsCtrlRef = useRef<HlsController | null>(null);
    const mediaLockKey = videoId || src;

    const effectiveMediaSrc = useMemo(() => {
      if (!mediaIsIdrive) return resignedMediaSrc || mediaSignState.url || src;
      if (resignedMediaSrc) {
        lockedMediaRef.current = { key: mediaLockKey, url: resignedMediaSrc };
        return resignedMediaSrc;
      }
      if (lockedMediaRef.current && lockedMediaRef.current.key === mediaLockKey && lockedMediaRef.current.url) {
        return lockedMediaRef.current.url;
      }
      if (mediaSignState.url) {
        lockedMediaRef.current = { key: mediaLockKey, url: mediaSignState.url };
        return mediaSignState.url;
      }
      return "";
    }, [mediaIsIdrive, mediaLockKey, resignedMediaSrc, mediaSignState.url, src]);

    const isHlsMedia = !youtubeId && !useAudioElement && isHlsUrl(effectiveMediaSrc);
    const safePosterAttr = resolvedPoster || (isIdriveMediaUrl(poster) ? undefined : poster) || undefined;
    const isMediaSigning = Boolean(mediaIsIdrive && mediaSignState.loading && !effectiveMediaSrc);

    useEffect(() => {
      setResignedMediaSrc(null);
      setVideoError("");
      setHasFirstFrame(false);
      mediaResignTriedRef.current = false;
      playStartedForKeyRef.current = null;
      if (lockedMediaRef.current && lockedMediaRef.current.key !== mediaLockKey) {
        lockedMediaRef.current = null;
      }
    }, [mediaLockKey, src]);

    useEffect(() => {
      if (youtubeId || useAudioElement || !effectiveMediaSrc || !isHlsMedia) {
        hlsCtrlRef.current = null;
        return;
      }
      const el = videoRef.current;
      if (!el) return;
      const ctrl = attachHlsController(el, effectiveMediaSrc, {
        onError: msg => {
          setBuffering(false);
          setPlaying(false);
          setVideoError(msg);
        },
        onLevelSwitched: height => {
          setReportedYtQuality(`${height}p`);
        }
      });
      hlsCtrlRef.current = ctrl;
      return () => {
        ctrl.destroy();
        if (hlsCtrlRef.current === ctrl) hlsCtrlRef.current = null;
      };
    }, [youtubeId, useAudioElement, effectiveMediaSrc, isHlsMedia]);

    const updateBufferedRange = (el: HTMLMediaElement) => {
      const b = el.buffered;
      if (!b || b.length === 0) return;
      const t = el.currentTime || 0;
      let bestEnd = 0;
      for (let i = 0; i < b.length; i++) {
        const start = b.start(i);
        const end = b.end(i);
        if (t >= start - 0.5 && t <= end + 0.5) {
          bestEnd = end;
          break;
        }
        if (end > bestEnd) bestEnd = end;
      }
      setBufferedEnd(bestEnd);
    };

    const [playing, setPlaying] = useState(false);
    const [muted, setMuted] = useState<boolean>(() => readUserMutedPref());
    const [autoplayBlocked, setAutoplayBlocked] = useState(false);
    const [needsUnmuteBtn, setNeedsUnmuteBtn] = useState(false);
    const autoplayMutedFallbackRef = useRef(false);
    const [buffering, setBuffering] = useState(false);
    const [audioError, setAudioError] = useState("");

    const tryAutoPlayOnce = useCallback(
      (el: HTMLMediaElement | null) => {
        if (!el || !autoPlay || userPausedRef.current || youtubeId) return;
        if (playStartedForKeyRef.current === mediaLockKey && !el.paused) return;
        playStartedForKeyRef.current = mediaLockKey;
        const preferMuted = readUserMutedPref();
        el.muted = preferMuted;
        if (!preferMuted) el.volume = 1.0;
        const p = el.play();
        if (p && typeof p.then === "function") {
          p.then(() => {
            setAutoplayBlocked(false);
            if (!preferMuted) {
              autoplayMutedFallbackRef.current = false;
              setNeedsUnmuteBtn(false);
            }
          }).catch(err => {
            if (err?.name === "AbortError") return;
            if (!preferMuted && !el.muted) {
              // Browser blocked autoplay with sound: keep playing muted and show "आवाज़ चालू करें"
              autoplayMutedFallbackRef.current = true;
              el.muted = true;
              setMuted(true);
              mutedRef.current = true;
              setNeedsUnmuteBtn(true);
              el.play()
                .then(() => setAutoplayBlocked(false))
                .catch(e2 => {
                  if (e2?.name === "AbortError") return;
                  setAutoplayBlocked(true);
                });
              return;
            }
            setAutoplayBlocked(true);
          });
        }
      },
      [autoPlay, mediaLockKey, youtubeId]
    );

    useEffect(() => {
      if (mediaIsIdrive && mediaSignState.failed && !effectiveMediaSrc && !useAudioElement) {
        setBuffering(false);
        setVideoError("Could not authorize video stream. Please tap Retry.");
      }
    }, [mediaIsIdrive, mediaSignState.failed, effectiveMediaSrc, useAudioElement]);

    const describeMediaError = (el: HTMLMediaElement | null): string => {
      const code = el?.error?.code;
      if (code === 2) return "Network error while streaming video. Please check your connection and retry.";
      if (code === 3) return "Video decoding error. This file format may not be supported on this browser.";
      if (code === 4) return "Video source could not be loaded or format is unsupported.";
      return "Unable to play video right now. Please tap Retry.";
    };

    const retryVideoPlayback = () => {
      setVideoError("");
      setBuffering(true);
      mediaResignTriedRef.current = true;
      if (mediaIsIdrive) {
        void requestSignedMediaUrl(src, true).then(fresh => {
          if (fresh) {
            setResignedMediaSrc(fresh);
          } else {
            setBuffering(false);
            setVideoError("Could not fetch a fresh streaming URL. Please check your connection and retry.");
          }
        });
      } else {
        const el = videoRef.current;
        if (el) {
          el.load();
          el.play().catch(() => {});
        }
      }
    };
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [bufferedEnd, setBufferedEnd] = useState(0);
    const [controlsVisible, setControlsVisible] = useState(true);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [autoLandscapeFs, setAutoLandscapeFs] = useState(false);
    const [manualFs, setManualFs] = useState(false);
    const manualFsLockedRef = useRef(false);
    const userDismissedLandscapeFsRef = useRef(false);
    const swipeStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
    const swipingRef = useRef(false);
    const suppressClickRef = useRef(false);
    const swipeDragYRef = useRef(0);
    const [swipeDragY, setSwipeDragY] = useState(0);
    const [isScrubbing, setIsScrubbing] = useState(false);
    const effectiveFullscreen = isFullscreen || autoLandscapeFs || manualFs;
    const [fillScreen, setFillScreen] = useState(false);
    const [pinchScale, setPinchScale] = useState<number | null>(null);
    const pinchStartDistRef = useRef<number | null>(null);
    const pinchStartScaleRef = useRef(1);
    const pinchingRef = useRef(false);
    const [seekFeedback, setSeekFeedback] = useState<SeekFeedback>(null);

    const pendingMediaSwitchRef = useRef<{
      src: string;
      time: number;
      resume: boolean;
      rate: number;
    } | null>(null);
    const currentTimeRef = useRef(0);
    const durationRef = useRef(0);
    const playbackRateRef = useRef(1);
    const onNextRef = useRef(onNext);
    const onPrevRef = useRef(onPrev);
    const onCloseRef = useRef(onClose);
    const hasNextRef = useRef(hasNext);
    const hasPrevRef = useRef(hasPrev);
    const lastPosPushRef = useRef(0);

    useEffect(() => {
      if (!effectiveFullscreen) {
        setFillScreen(false);
        setPinchScale(null);
        pinchingRef.current = false;
        pinchStartDistRef.current = null;
      }
    }, [effectiveFullscreen]);
    const [ytState, setYtState] = useState<number>(-1);
    const [ytError, setYtError] = useState<string>("");
    const [ytErrorCode, setYtErrorCode] = useState<number | null>(null);
    const [ytErrorResumeAt, setYtErrorResumeAt] = useState<number>(0);
    const [ytRetrySeed, setYtRetrySeed] = useState<number>(0);
    const [ytDiagOpen, setYtDiagOpen] = useState<boolean>(false);
    const [ytDiagCopied, setYtDiagCopied] = useState<boolean>(false);
    const [, setYtDiagTick] = useState<number>(0);
    const ytCreateCountRef = useRef<number>(0);
    const ytLastPollTimeRef = useRef<number>(-1);
    const ytStuckSinceRef = useRef<number>(0);
    const ytStuckLoggedRef = useRef<boolean>(false);
    const ytLastIframeSrcRef = useRef<string>("");
    const [curtainVisible, setCurtainVisible] = useState<boolean>(false);
    const [isStarted, setIsStarted] = useState<boolean>(false);
    const [posterFailed, setPosterFailed] = useState<boolean>(false);
    const [bufferingTimedOut, setBufferingTimedOut] = useState<boolean>(false);

    // YouTube-style settings bottom sheet state
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [sheetView, setSheetView] = useState<SheetView>("main");
    const [sheetDragY, setSheetDragY] = useState(0);
    const [selectedQuality, setSelectedQuality] = useState<string>("auto");
    const [reportedYtQuality, setReportedYtQuality] = useState<string>("");
    const [playbackRate, setPlaybackRate] = useState<number>(1);
    const [captionsOn, setCaptionsOn] = useState<boolean>(false);
    const [loopVideo, setLoopVideo] = useState<boolean>(false);
    const [locked, setLocked] = useState<boolean>(false);
    const [showUnlockBtn, setShowUnlockBtn] = useState<boolean>(false);
    const [internalAutoplay, setInternalAutoplay] = useState<boolean>(true);
    const [toastText, setToastText] = useState<string>("");

    const loopRef = useRef(loopVideo);
    const settingsOpenRef = useRef(settingsOpen);
    const lockedRef = useRef(locked);
    const mutedRef = useRef(muted);
    const userMutedRef = useRef(false);
    const curtainVisibleRef = useRef(curtainVisible);

    useEffect(() => {
      currentTimeRef.current = currentTime;
    }, [currentTime]);
    useEffect(() => {
      durationRef.current = duration;
    }, [duration]);
    useEffect(() => {
      playbackRateRef.current = playbackRate;
    }, [playbackRate]);
    useEffect(() => {
      onNextRef.current = onNext;
    }, [onNext]);
    useEffect(() => {
      onPrevRef.current = onPrev;
    }, [onPrev]);
    useEffect(() => {
      onCloseRef.current = onClose;
    }, [onClose]);
    useEffect(() => {
      hasNextRef.current = hasNext;
    }, [hasNext]);
    useEffect(() => {
      hasPrevRef.current = hasPrev;
    }, [hasPrev]);

    useEffect(() => {
      mutedRef.current = muted;
    }, [muted]);

    useEffect(() => {
      curtainVisibleRef.current = curtainVisible;
    }, [curtainVisible]);

    const effectiveLoop = loopVideo || repeatMode === "one";

    useEffect(() => {
      loopRef.current = effectiveLoop;
      if (videoRef.current) videoRef.current.loop = effectiveLoop;
    }, [effectiveLoop]);

    const captureMediaPositionBeforeSwitch = useCallback(() => {
      if (youtubeId) return;
      const el = videoRef.current;
      if (!el) return;
      const savedTime = Number.isFinite(el.currentTime) ? el.currentTime : currentTimeRef.current;
      const savedResume = !el.paused;
      const savedRate = Number.isFinite(el.playbackRate) && el.playbackRate > 0 ? el.playbackRate : playbackRateRef.current;
      pendingMediaSwitchRef.current = {
        src,
        time: savedTime,
        resume: savedResume,
        rate: savedRate
      };
      try {
        el.pause();
      } catch {
        // ignore
      }
    }, [src, youtubeId]);

    const applyPendingMediaSwitch = useCallback((el: HTMLMediaElement) => {
      const pending = pendingMediaSwitchRef.current;
      if (!pending || pending.src !== src) return;
      pendingMediaSwitchRef.current = null;
      try {
        el.playbackRate = pending.rate;
      } catch {
        // ignore
      }
      if (Number.isFinite(pending.time) && pending.time > 0) {
        try {
          el.currentTime = pending.time;
          setCurrentTime(pending.time);
        } catch {
          // ignore if seek not yet ready
        }
      }
      if (pending.resume && !userPausedRef.current) {
        el.play()
          .then(() => {
            setAutoplayBlocked(false);
            setPlaying(true);
          })
          .catch(() => setAutoplayBlocked(true));
      }
    }, [src]);

    const handleMediaSeekAbsolute = useCallback((sec: number) => {
      const clamped = Math.max(0, sec);
      setCurrentTime(clamped);
      currentTimeRef.current = clamped;
      if (youtubeId) {
        ytTimeRef.current = clamped;
        ytLastGoodTimeRef.current = clamped;
        if (ytPlayerRef.current?.seekTo) {
          ytPlayerRef.current.seekTo(clamped, true);
        } else {
          sendYouTubeCommand(ytIframeRef.current, "seekTo", [clamped, true]);
        }
      } else if (videoRef.current) {
        try {
          videoRef.current.currentTime = clamped;
        } catch {
          // ignore
        }
      }
      setMediaSessionPositionState(durationRef.current, clamped, playbackRateRef.current);
      lastPosPushRef.current = Date.now();
    }, [youtubeId]);

    const handleRemotePlay = useCallback(() => {
      userPausedRef.current = false;
      externalPauseRef.current = false;
      if (youtubeId) {
        if (ytPlayerRef.current?.playVideo) {
          ytPlayerRef.current.playVideo();
        } else {
          sendYouTubeCommand(ytIframeRef.current, "playVideo");
        }
        ytPlayingRef.current = true;
        setPlaying(true);
      } else if (videoRef.current) {
        videoRef.current.play().catch(() => {});
      }
    }, [youtubeId]);

    const handleRemotePause = useCallback(() => {
      userPausedRef.current = true;
      externalPauseRef.current = false;
      if (youtubeId) {
        if (ytPlayerRef.current?.pauseVideo) {
          ytPlayerRef.current.pauseVideo();
        } else {
          sendYouTubeCommand(ytIframeRef.current, "pauseVideo");
        }
        ytPlayingRef.current = false;
        setPlaying(false);
      } else if (videoRef.current) {
        videoRef.current.pause();
      }
    }, [youtubeId]);

    // 1) Register lock-screen MediaMetadata & action handlers ONLY when track identity
    //    or navigation availability changes (never on timeupdate ticks) so Android
    //    Chrome/WebView keeps the lock-screen notification stable without flickering.
    useEffect(() => {
      setMediaSessionMetadataAndHandlers({
        title: title || "MIVO",
        artist: channelName || "MIVO Creator",
        album: useAudioElement ? "MIVO Music" : "MIVO",
        artworkUrl: resolvedPoster || poster,
        onPlay: handleRemotePlay,
        onPause: handleRemotePause,
        onPrevious: () => {
          if (hasPrevRef.current && onPrevRef.current) onPrevRef.current();
          else handleMediaSeekAbsolute(0);
        },
        onNext: hasNext && onNext ? () => onNextRef.current?.() : undefined,
        onSeekBackward: () => handleMediaSeekAbsolute(currentTimeRef.current - 10),
        onSeekForward: () => handleMediaSeekAbsolute(currentTimeRef.current + 10),
        onSeekTo: sec => handleMediaSeekAbsolute(sec),
        onStop: onClose
          ? () => {
              userPausedRef.current = true;
              onCloseRef.current?.();
            }
          : undefined
      });
    }, [
      videoId,
      src,
      title,
      channelName,
      useAudioElement,
      resolvedPoster,
      poster,
      hasNext,
      onNext,
      onClose,
      handleRemotePlay,
      handleRemotePause,
      handleMediaSeekAbsolute
    ]);

    // 2) Keep OS lock-screen play/pause state in sync without resetting metadata
    useEffect(() => {
      setMediaSessionPlaybackState(playing);
      if (durationRef.current > 0) {
        setMediaSessionPositionState(durationRef.current, currentTimeRef.current, playbackRateRef.current);
        lastPosPushRef.current = Date.now();
      }
      if (useAudioElement) {
        updateNativeAndroidAudioState(playing, currentTimeRef.current, durationRef.current);
      }
    }, [playing, useAudioElement]);

    // 3) Throttle position updates (at most once per second) for lock-screen scrub bar
    useEffect(() => {
      if (!Number.isFinite(duration) || duration <= 0) return;
      const now = Date.now();
      if (now - lastPosPushRef.current < 1000) return;
      lastPosPushRef.current = now;
      setMediaSessionPositionState(duration, currentTime, playbackRate);
      if (useAudioElement) {
        updateNativeAndroidAudioState(playing, currentTime, duration);
      }
    }, [currentTime, duration, playbackRate, playing, useAudioElement]);

    // 4) Sync optional native Android Media3 Foreground Service (`MivoNativeAudioBridge.kt`)
    //    No-op on web browsers; activates automatically inside a Capacitor/WebView APK wrapper.
    useEffect(() => {
      if (!useAudioElement || !src) {
        stopNativeAndroidAudio();
        return;
      }
      syncNativeAndroidAudio({
        videoId,
        url: src,
        title: title || "MIVO",
        artist: channelName || "MIVO Creator",
        artworkUrl: resolvedPoster || poster,
        isPlaying: playing,
        positionSec: currentTimeRef.current,
        durationSec: durationRef.current,
        playbackRate: playbackRateRef.current,
        loop: effectiveLoop,
        hasNext,
        hasPrev
      });
    }, [
      useAudioElement,
      videoId,
      src,
      title,
      channelName,
      resolvedPoster,
      poster,
      effectiveLoop,
      hasNext,
      hasPrev
    ]);

    // Expose callback hook so native Android Lock Screen controls drive MIVO's active queue
    useEffect(() => {
      const w = window as unknown as {
        __mivoMediaBridge?: (action: string, arg?: number) => void;
      };
      w.__mivoMediaBridge = (action: string, arg?: number) => {
        if (action === "play") handleRemotePlay();
        else if (action === "pause") handleRemotePause();
        else if (action === "next" && onNextRef.current) onNextRef.current();
        else if (action === "prev") {
          if (hasPrevRef.current && onPrevRef.current) onPrevRef.current();
          else handleMediaSeekAbsolute(0);
        } else if (action === "seekTo" && typeof arg === "number") {
          handleMediaSeekAbsolute(arg);
        } else if (action === "stop" && onCloseRef.current) {
          userPausedRef.current = true;
          onCloseRef.current();
        }
      };
      return () => {
        delete w.__mivoMediaBridge;
      };
    }, [handleRemotePlay, handleRemotePause, handleMediaSeekAbsolute]);

    useEffect(() => {
      return () => {
        clearMediaSession();
        stopNativeAndroidAudio();
      };
    }, []);

    // Persist playback position when minimizing, locking screen, or closing app
    useEffect(() => {
      const persistNow = () => {
        if (!videoId) return;
        const pos = youtubeId ? ytTimeRef.current : (videoRef.current?.currentTime || currentTime);
        const dur = youtubeId ? ytDurationRef.current : (videoRef.current?.duration || duration);
        saveLastPlaybackState({
          videoId,
          title: title || "",
          currentTime: pos,
          duration: dur,
          wasPlaying: playing,
          updatedAt: Date.now()
        });
      };

      const onVisibility = () => {
        if (document.visibilityState === "hidden") {
          persistNow();
        } else if (
          document.visibilityState === "visible" &&
          externalPauseRef.current &&
          !userPausedRef.current &&
          !youtubeId &&
          videoRef.current &&
          videoRef.current.paused
        ) {
          // Attempt polite resume when returning after an OS/call interruption
          videoRef.current.play().then(() => {
            externalPauseRef.current = false;
          }).catch(() => {
            // Browser blocked auto-resume after call; user can tap Play or Bluetooth button
          });
        }
      };

      window.addEventListener("pagehide", persistNow);
      window.addEventListener("beforeunload", persistNow);
      document.addEventListener("visibilitychange", onVisibility);
      return () => {
        window.removeEventListener("pagehide", persistNow);
        window.removeEventListener("beforeunload", persistNow);
        document.removeEventListener("visibilitychange", onVisibility);
      };
    }, [videoId, title, youtubeId, playing, currentTime, duration]);

    useEffect(() => {
      settingsOpenRef.current = settingsOpen;
    }, [settingsOpen]);

    useEffect(() => {
      lockedRef.current = locked;
    }, [locked]);

    const effectiveAutoplay = autoplayNext !== undefined ? autoplayNext : internalAutoplay;

    const showToast = useCallback((msg: string) => {
      setToastText(msg);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => {
        setToastText("");
        toastTimerRef.current = null;
      }, 1500);
    }, []);

    const clearHideTimer = useCallback(() => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    }, []);

    const clearCurtainTimer = useCallback(() => {
      if (curtainTimerRef.current !== null) {
        window.clearTimeout(curtainTimerRef.current);
        curtainTimerRef.current = null;
      }
    }, []);

    const startCurtain = useCallback(() => {
      clearCurtainTimer();
      curtainActiveForPlayRef.current = true;
      curtainVisibleRef.current = false;
      setCurtainVisible(false);
      setIsStarted(true);
      if (userMutedRef.current || mutedRef.current) {
        sendYouTubeCommand(ytIframeRef.current, "mute");
      } else {
        sendYouTubeCommand(ytIframeRef.current, "unMute");
        sendYouTubeCommand(ytIframeRef.current, "setVolume", [100]);
      }
    }, [clearCurtainTimer]);

    const isCurrentlyPlaying = useCallback(() => {
      if (youtubeId) return ytPlayingRef.current;
      return Boolean(videoRef.current && !videoRef.current.paused);
    }, [youtubeId]);

    const scheduleHide = useCallback(() => {
      clearHideTimer();
      hideTimerRef.current = window.setTimeout(() => {
        if (isCurrentlyPlaying() && !scrubbingRef.current && !settingsOpenRef.current) {
          setControlsVisible(false);
        }
      }, 3000);
    }, [clearHideTimer, isCurrentlyPlaying]);

    const flashUnlockButton = useCallback(() => {
      setShowUnlockBtn(true);
      if (lockPillTimerRef.current !== null) window.clearTimeout(lockPillTimerRef.current);
      lockPillTimerRef.current = window.setTimeout(() => {
        setShowUnlockBtn(false);
        lockPillTimerRef.current = null;
      }, 2600);
    }, []);

    // Reset state whenever the active video changes (never reset on poster/metadata updates)
    const activeResetKey = youtubeId ? `yt:${youtubeId}` : `media:${src}`;
    useEffect(() => {
      userPausedRef.current = false;
      const startMuted = readUserMutedPref();
      userMutedRef.current = startMuted;
      mutedRef.current = startMuted;
      autoplayMutedFallbackRef.current = false;
      ytPlayingRef.current = false;
      ytTimeRef.current = 0;
      ytLastGoodTimeRef.current = 0;
      ytResumeAtRef.current = 0;
      ytDurationRef.current = 0;
      setMuted(startMuted);
      setNeedsUnmuteBtn(false);
      setAutoplayBlocked(false);
      setBuffering(false);
      setAudioError("");
      setBufferingTimedOut(false);
      setPosterFailed(false);
      setPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      setBufferedEnd(0);
      setControlsVisible(true);
      setSeekFeedback(null);
      setYtState(-1);
      setYtError("");
      setYtErrorCode(null);
      setYtErrorResumeAt(0);
      setYtRetrySeed(0);
      setSettingsOpen(false);
      setSheetView("main");
      setSheetDragY(0);
      setLocked(false);
      setShowUnlockBtn(false);
      setReportedYtQuality("");
      clearCurtainTimer();
      curtainActiveForPlayRef.current = false;
      curtainVisibleRef.current = false;
      setCurtainVisible(false);
      setIsStarted(Boolean(autoPlayRef.current));
      clearHideTimer();
    }, [activeResetKey, clearHideTimer, clearCurtainTimer]);

    // Never trap non-YouTube users under an infinite buffering spinner if a stream stalls
    useEffect(() => {
      if (youtubeId) {
        setBufferingTimedOut(false);
        return;
      }
      if (!buffering) {
        setBufferingTimedOut(false);
        return;
      }
      const timer = window.setTimeout(() => {
        setBufferingTimedOut(true);
      }, 6000);
      return () => window.clearTimeout(timer);
    }, [buffering, youtubeId]);

    useEffect(() => {
      const v = videoRef.current;
      if (v) {
        v.muted = muted;
        if (!muted) v.volume = 1.0;
      }
    }, [muted, src]);

    useEffect(() => {
      const v = videoRef.current;
      if (v) v.playbackRate = playbackRate;
    }, [playbackRate, src]);

    useEffect(() => {
      const v = videoRef.current;
      if (v && autoPlay && !youtubeId) {
        if (!userMutedRef.current) {
          v.muted = false;
          v.volume = 1.0;
        }
        v.play()
          .then(() => {
            setAutoplayBlocked(false);
            if (!userMutedRef.current) {
              autoplayMutedFallbackRef.current = false;
              setNeedsUnmuteBtn(false);
            }
          })
          .catch(err => {
            if (err?.name === "AbortError") return;
            if (!userMutedRef.current) {
              autoplayMutedFallbackRef.current = true;
              v.muted = true;
              setMuted(true);
              mutedRef.current = true;
              setNeedsUnmuteBtn(true);
              v.play()
                .then(() => setAutoplayBlocked(false))
                .catch(e2 => {
                  if (e2?.name === "AbortError") return;
                  setAutoplayBlocked(true);
                });
              return;
            }
            setAutoplayBlocked(true);
          });
      }
    }, [src, autoPlay, youtubeId]);

    useEffect(() => {
      if (settingsOpen) {
        clearHideTimer();
        setControlsVisible(true);
      } else if (isCurrentlyPlaying() && !locked) {
        scheduleHide();
      }
    }, [settingsOpen, locked, clearHideTimer, isCurrentlyPlaying, scheduleHide]);

    // Close sheet on Escape
    useEffect(() => {
      if (!settingsOpen) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          setSettingsOpen(false);
          setSheetView("main");
          setSheetDragY(0);
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [settingsOpen]);

    // Track fullscreen state
    useEffect(() => {
      const onFsChange = () => {
        const fsEl =
          document.fullscreenElement ||
          (document as unknown as { webkitFullscreenElement?: Element })
            .webkitFullscreenElement;
        setIsFullscreen(Boolean(fsEl));
        if (!fsEl && !manualFs) {
          manualFsLockedRef.current = false;
          const ori = (screen as Screen & { orientation?: { unlock?: () => void } }).orientation;
          ori?.unlock?.();
        }
      };
      document.addEventListener("fullscreenchange", onFsChange);
      document.addEventListener("webkitfullscreenchange", onFsChange);
      return () => {
        document.removeEventListener("fullscreenchange", onFsChange);
        document.removeEventListener("webkitfullscreenchange", onFsChange);
      };
    }, [manualFs]);

    // Auto fullscreen when rotating a mobile device to landscape, and keep manual
    // fullscreen / landscape lock active until the user explicitly exits fullscreen.
    useEffect(() => {
      if (typeof window === "undefined") return;
      const mq = window.matchMedia
        ? window.matchMedia("(orientation: landscape) and (max-height: 540px)")
        : null;

      const syncOrientation = () => {
        if (minimized || youtubeId) {
          setAutoLandscapeFs(false);
          return;
        }
        // If user explicitly entered fullscreen (with landscape lock), never auto-exit on resize/orientation events.
        if (manualFsLockedRef.current) {
          return;
        }
        const isMobileLandscape =
          window.innerWidth > window.innerHeight && window.innerHeight <= 540;
        const doc = document as Document & {
          webkitFullscreenElement?: Element;
          webkitExitFullscreen?: () => Promise<void>;
        };
        const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement;

        if (isMobileLandscape) {
          if (!userDismissedLandscapeFsRef.current) {
            setAutoLandscapeFs(true);
            const container = containerRef.current as
              | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> })
              | null;
            if (!fsEl && container?.requestFullscreen) {
              container.requestFullscreen().catch(() => {
                // Gesture-less native fullscreen may be blocked; CSS full-viewport fallback stays active.
              });
            }
          }
        } else {
          userDismissedLandscapeFsRef.current = false;
          setAutoLandscapeFs(false);
          if (fsEl) {
            if (doc.exitFullscreen) doc.exitFullscreen().catch(() => {});
            else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen().catch(() => {});
          }
        }
      };

      syncOrientation();
      window.addEventListener("resize", syncOrientation);
      window.addEventListener("orientationchange", syncOrientation);
      if (mq?.addEventListener) mq.addEventListener("change", syncOrientation);

      return () => {
        window.removeEventListener("resize", syncOrientation);
        window.removeEventListener("orientationchange", syncOrientation);
        if (mq?.removeEventListener) mq.removeEventListener("change", syncOrientation);
      };
    }, [minimized, youtubeId]);

    // Unlock orientation cleanly on unmount
    useEffect(() => {
      return () => {
        manualFsLockedRef.current = false;
        const ori = (screen as Screen & { orientation?: { unlock?: () => void } }).orientation;
        ori?.unlock?.();
      };
    }, []);

    // Elevate watch-player wrapper and lock background scroll while in auto-landscape or manual CSS fullscreen
    useEffect(() => {
      if (typeof document === "undefined") return;
      const active = (autoLandscapeFs || manualFs) && !minimized;
      if (active) {
        const prevOverflow = document.body.style.overflow;
        document.body.classList.add("mivo-auto-fs");
        document.body.style.overflow = "hidden";
        const onEsc = (e: KeyboardEvent) => {
          if (e.key === "Escape") {
            manualFsLockedRef.current = false;
            setManualFs(false);
            setAutoLandscapeFs(false);
            const ori = (screen as Screen & { orientation?: { unlock?: () => void } }).orientation;
            ori?.unlock?.();
          }
        };
        window.addEventListener("keydown", onEsc);
        return () => {
          window.removeEventListener("keydown", onEsc);
          document.body.classList.remove("mivo-auto-fs");
          document.body.style.overflow = prevOverflow;
        };
      }
      document.body.classList.remove("mivo-auto-fs");
      return undefined;
    }, [autoLandscapeFs, manualFs, minimized]);

    // Official YouTube IFrame Player API lifecycle: created ONCE per youtubeId
    // (or explicitly rebuilt ONLY when user clicks "दोबारा चलाएँ" after a fatal error).
    // Never depends on muted/playing/currentTime/poster/buffering/controlsVisible so the
    // iframe is never destroyed or reloaded during playback, seeking, or buffering.
    useEffect(() => {
      if (!youtubeId) {
        ytIframeRef.current = null;
        ytPlayerRef.current = null;
        return;
      }

      ytCreateCountRef.current += 1;
      const createIdx = ytCreateCountRef.current;
      ytLastPollTimeRef.current = -1;
      ytStuckSinceRef.current = 0;
      ytStuckLoggedRef.current = false;
      ytLastIframeSrcRef.current = "";

      logYtDiag("yt_effect_start", youtubeId, {
        createIdx,
        retrySeed: ytRetrySeed,
        resumeAt: Math.floor(ytResumeAtRef.current || 0),
        online: typeof navigator !== "undefined" ? navigator.onLine : null,
        vis: typeof document !== "undefined" ? document.visibilityState : null
      }, true);

      let disposed = false;
      const stopPolling = () => {
        if (ytPollTimerRef.current !== null) {
          window.clearInterval(ytPollTimerRef.current);
          ytPollTimerRef.current = null;
        }
      };

      const startPolling = () => {
        stopPolling();
        ytPollTimerRef.current = window.setInterval(() => {
          const p = ytPlayerRef.current;
          if (!p) return;
          try {
            const t = p.getCurrentTime?.();
            const dur = p.getDuration?.();
            const frac = p.getVideoLoadedFraction?.();
            const rawState = p.getPlayerState?.();
            const iframe = ytIframeRef.current;
            const rect = iframe?.getBoundingClientRect?.();

            if (iframe) {
              if (!iframe.isConnected) {
                logYtDiag("iframe_disconnected", youtubeId, { t: Math.round((t || 0) * 10) / 10 }, true);
              }
              if (rect && (rect.width < 10 || rect.height < 10) && !ytStuckLoggedRef.current) {
                logYtDiag("iframe_zero_size", youtubeId, {
                  w: Math.round(rect.width),
                  h: Math.round(rect.height),
                  t: Math.round((t || 0) * 10) / 10
                }, true);
              }
              if (ytLastIframeSrcRef.current && iframe.src !== ytLastIframeSrcRef.current) {
                logYtDiag("iframe_src_changed", youtubeId, {
                  t: Math.round((t || 0) * 10) / 10,
                  srcChanged: true
                }, true);
              }
              if (iframe.src) ytLastIframeSrcRef.current = iframe.src;
            }

            if (typeof t === "number" && Number.isFinite(t) && t >= 0) {
              // Detect time jumping backwards significantly (e.g. unexpected restart) or getting stuck during PLAYING/BUFFERING
              if (ytLastPollTimeRef.current > 5 && t < 1 && rawState === 1) {
                logYtDiag("yt_unexpected_reset_to_zero", youtubeId, {
                  prevT: Math.round(ytLastPollTimeRef.current * 10) / 10,
                  t: Math.round(t * 10) / 10,
                  state: ytDiagStateName(rawState)
                }, true);
              }
              if (rawState === 1 || rawState === 3) {
                if (ytLastPollTimeRef.current >= 0 && Math.abs(t - ytLastPollTimeRef.current) < 0.05) {
                  if (!ytStuckSinceRef.current) {
                    ytStuckSinceRef.current = Date.now();
                  } else if (!ytStuckLoggedRef.current && Date.now() - ytStuckSinceRef.current >= 4000) {
                    ytStuckLoggedRef.current = true;
                    logYtDiag("yt_time_stuck", youtubeId, {
                      state: ytDiagStateName(rawState),
                      t: Math.round(t * 10) / 10,
                      dur: typeof dur === "number" ? Math.round(dur) : null,
                      bufPct: typeof frac === "number" ? Math.round(frac * 100) : null,
                      stuckMs: Date.now() - ytStuckSinceRef.current,
                      online: typeof navigator !== "undefined" ? navigator.onLine : null,
                      vis: typeof document !== "undefined" ? document.visibilityState : null,
                      w: rect ? Math.round(rect.width) : null,
                      h: rect ? Math.round(rect.height) : null
                    }, true);
                  }
                } else {
                  if (ytStuckLoggedRef.current) {
                    logYtDiag("yt_time_resumed", youtubeId, {
                      state: ytDiagStateName(rawState),
                      t: Math.round(t * 10) / 10,
                      bufPct: typeof frac === "number" ? Math.round(frac * 100) : null
                    });
                  }
                  ytStuckSinceRef.current = 0;
                  ytStuckLoggedRef.current = false;
                }
              }
              ytLastPollTimeRef.current = t;
              ytTimeRef.current = t;
              if (t > 0) ytLastGoodTimeRef.current = t;
              if (!scrubbingRef.current) setCurrentTime(t);
            }
            if (typeof dur === "number" && Number.isFinite(dur) && dur > 0) {
              if (dur !== ytDurationRef.current) {
                ytDurationRef.current = dur;
                setDuration(dur);
              }
            }
            if (typeof frac === "number" && Number.isFinite(frac) && ytDurationRef.current > 0) {
              setBufferedEnd(frac * ytDurationRef.current);
            }
          } catch {
            // ignore transient cross-origin getter errors
          }
        }, 1000);
      };

      const createPlayer = async () => {
        const yt = await loadYouTubeIframeApi();
        if (disposed) {
          logYtDiag("yt_api_resolved_after_dispose", youtubeId, { createIdx });
          return;
        }
        if (!yt?.Player) {
          logYtDiag("yt_api_failed", youtubeId, {
            createIdx,
            online: typeof navigator !== "undefined" ? navigator.onLine : null
          }, true);
          setYtError("YouTube प्लेयर लोड नहीं हो सका। इंटरनेट कनेक्शन जाँचकर दोबारा चलाएँ।");
          setYtErrorCode(-1);
          setYtErrorResumeAt(Math.max(0, Math.floor(ytLastGoodTimeRef.current || ytTimeRef.current || 0)));
          return;
        }

        const hostEl = ytHostRef.current;
        if (!hostEl) {
          logYtDiag("yt_host_missing", youtubeId, { createIdx }, true);
          return;
        }
        // Mount inside a fresh imperative child div so React never clashes with YT.Player.destroy()
        hostEl.innerHTML = "";
        const target = document.createElement("div");
        target.style.width = "100%";
        target.style.height = "100%";
        hostEl.appendChild(target);

        const resumeStart = Math.max(0, Math.floor(ytResumeAtRef.current || 0));
        const preferMuted = readUserMutedPref();
        const origin =
          typeof window !== "undefined" && window.location?.origin
            ? window.location.origin
            : undefined;

        const playerVars: Record<string, string | number | undefined> = {
          autoplay: autoPlayRef.current || resumeStart > 0 ? 1 : 0,
          mute: preferMuted ? 1 : 0,
          controls: 1,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          fs: 1,
          iv_load_policy: 3,
          origin
        };
        if (resumeStart > 0) {
          playerVars.start = resumeStart;
        }

        logYtDiag("yt_player_new", youtubeId, {
          createIdx,
          resumeStart,
          preferMuted,
          autoplay: playerVars.autoplay
        });

        try {
          const instance = new yt.Player(target, {
            width: "100%",
            height: "100%",
            host: "https://www.youtube-nocookie.com",
            videoId: youtubeId,
            playerVars,
            events: {
              onReady: event => {
                if (disposed) return;
                const p = event.target;
                ytPlayerRef.current = p;
                const iframe = p.getIframe?.() || hostEl.querySelector("iframe");
                if (iframe) {
                  ytIframeRef.current = iframe;
                  ytLastIframeSrcRef.current = iframe.src || "";
                  iframe.setAttribute("allowfullscreen", "true");
                  iframe.setAttribute(
                    "allow",
                    "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  );
                  iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
                  iframe.style.width = "100%";
                  iframe.style.height = "100%";
                  iframe.style.border = "0";
                  iframe.style.display = "block";
                  iframe.style.background = "#000";
                }
                const rect = iframe?.getBoundingClientRect?.();
                const dur = p.getDuration?.() || 0;
                logYtDiag("yt_onReady", youtubeId, {
                  createIdx,
                  dur: Number.isFinite(dur) ? Math.round(dur) : 0,
                  preferMuted,
                  w: rect ? Math.round(rect.width) : null,
                  h: rect ? Math.round(rect.height) : null
                }, true);
                if (Number.isFinite(dur) && dur > 0) {
                  ytDurationRef.current = dur;
                  setDuration(dur);
                }
                // Apply user mute preference ONCE on ready (never repeatedly on play/seek/buffer)
                if (preferMuted) {
                  p.mute?.();
                } else {
                  p.unMute?.();
                  p.setVolume?.(100);
                }
                if (ytResumeAtRef.current > 0) {
                  const s = ytResumeAtRef.current;
                  ytResumeAtRef.current = 0;
                  p.seekTo?.(s, true);
                  p.playVideo?.();
                } else if (autoPlayRef.current && !userPausedRef.current) {
                  p.playVideo?.();
                }
              },
              onStateChange: event => {
                if (disposed) return;
                const p = event.target;
                const st = event.data;
                setYtState(st);

                let curT = 0;
                let curDur = 0;
                let bufPct = 0;
                let qual = "";
                try {
                  curT = p.getCurrentTime?.() || 0;
                  curDur = p.getDuration?.() || 0;
                  bufPct = Math.round((p.getVideoLoadedFraction?.() || 0) * 100);
                  qual = p.getPlaybackQuality?.() || "";
                } catch {}
                logYtDiag(`yt_state_${ytDiagStateName(st)}`, youtubeId, {
                  t: Number.isFinite(curT) ? Math.round(curT * 10) / 10 : null,
                  dur: Number.isFinite(curDur) ? Math.round(curDur) : null,
                  bufPct,
                  qual: qual || undefined,
                  online: typeof navigator !== "undefined" ? navigator.onLine : null,
                  vis: typeof document !== "undefined" ? document.visibilityState : null
                });

                if (st === 1) {
                  // PLAYING: never call mute/unMute/seekTo here so seeking & buffering stay rock-solid
                  ytStuckSinceRef.current = 0;
                  ytStuckLoggedRef.current = false;
                  setYtError("");
                  setYtErrorCode(null);
                  setAutoplayBlocked(false);
                  setBuffering(false);
                  setIsStarted(true);
                  ytPlayingRef.current = true;
                  setPlaying(true);
                  const dur = p.getDuration?.() || 0;
                  if (Number.isFinite(dur) && dur > 0) {
                    ytDurationRef.current = dur;
                    setDuration(dur);
                  }
                  const t = p.getCurrentTime?.() || 0;
                  if (Number.isFinite(t) && t > 0) {
                    ytTimeRef.current = t;
                    ytLastGoodTimeRef.current = t;
                    ytLastPollTimeRef.current = t;
                  }
                  startPolling();
                } else if (st === 2) {
                  // PAUSED: remember exact timestamp without touching iframe
                  stopPolling();
                  setBuffering(false);
                  ytPlayingRef.current = false;
                  setPlaying(false);
                  const t = p.getCurrentTime?.() || 0;
                  if (Number.isFinite(t) && t > 0) {
                    ytTimeRef.current = t;
                    ytLastGoodTimeRef.current = t;
                    setCurrentTime(t);
                  }
                } else if (st === 3) {
                  // BUFFERING: let YouTube buffer natively without restarting or covering the player
                  setBuffering(true);
                } else if (st === 0) {
                  stopPolling();
                  if (loopRef.current) {
                    ytTimeRef.current = 0;
                    ytLastGoodTimeRef.current = 0;
                    setCurrentTime(0);
                    p.seekTo?.(0, true);
                    p.playVideo?.();
                    return;
                  }
                  setBuffering(false);
                  ytPlayingRef.current = false;
                  setPlaying(false);
                  onEndedRef.current?.();
                }
              },
              onPlaybackQualityChange: event => {
                if (disposed) return;
                logYtDiag("yt_quality_change", youtubeId, {
                  qual: event.data,
                  t: Math.round((ytTimeRef.current || 0) * 10) / 10
                });
                const mapped = YT_QUALITY_LABEL[event.data];
                if (mapped) setReportedYtQuality(mapped);
              },
              onError: event => {
                if (disposed) return;
                stopPolling();
                const code = typeof event.data === "number" ? event.data : -1;
                let savedTime = Math.max(ytLastGoodTimeRef.current, ytTimeRef.current, 0);
                try {
                  const t = event.target?.getCurrentTime?.();
                  if (typeof t === "number" && Number.isFinite(t) && t > 0) {
                    savedTime = Math.max(savedTime, t);
                  }
                } catch {}
                const resumeSec = Math.max(0, Math.floor(savedTime));
                logYtDiag("yt_onError", youtubeId, {
                  code,
                  resumeSec,
                  lastGood: Math.round(ytLastGoodTimeRef.current * 10) / 10,
                  online: typeof navigator !== "undefined" ? navigator.onLine : null,
                  vis: typeof document !== "undefined" ? document.visibilityState : null
                }, true);
                ytLastGoodTimeRef.current = resumeSec;
                setYtErrorCode(code);
                setYtErrorResumeAt(resumeSec);
                setYtError(formatYouTubePlayerError(code));
                setBuffering(false);
                ytPlayingRef.current = false;
                setPlaying(false);
              }
            }
          });
          ytPlayerRef.current = instance;
        } catch (err) {
          logYtDiag("yt_new_player_throw", youtubeId, {
            err: err instanceof Error ? err.message : String(err),
            createIdx
          }, true);
          setYtError("YouTube प्लेयर शुरू नहीं हो सका। कृपया दोबारा चलाएँ।");
          setYtErrorCode(-1);
          setYtErrorResumeAt(Math.max(0, Math.floor(ytLastGoodTimeRef.current || ytTimeRef.current || 0)));
        }
      };

      void createPlayer();

      return () => {
        disposed = true;
        stopPolling();
        logYtDiag("yt_destroy", youtubeId, {
          createIdx,
          lastT: Math.round((ytLastGoodTimeRef.current || ytTimeRef.current || 0) * 10) / 10,
          dur: Math.round(ytDurationRef.current || 0)
        }, true);
        ytTimersRef.current.forEach(id => window.clearTimeout(id));
        ytTimersRef.current = [];
        try {
          ytPlayerRef.current?.destroy?.();
        } catch {}
        ytPlayerRef.current = null;
        ytIframeRef.current = null;
        if (ytHostRef.current) {
          ytHostRef.current.innerHTML = "";
        }
      };
    }, [youtubeId, ytRetrySeed]);

    // Read-only environment telemetry while a YouTube long video is open
    useEffect(() => {
      if (!youtubeId) return;
      const getT = () => Math.round((ytLastGoodTimeRef.current || ytTimeRef.current || 0) * 10) / 10;
      const onVis = () => {
        logYtDiag("env_visibility", youtubeId, { vis: document.visibilityState, t: getT() }, true);
      };
      const onOnline = () => {
        logYtDiag("env_online", youtubeId, { t: getT() }, true);
      };
      const onOffline = () => {
        logYtDiag("env_offline", youtubeId, { t: getT() }, true);
      };
      const onOrient = () => {
        const ori = (screen as Screen & { orientation?: { type?: string; angle?: number } }).orientation;
        logYtDiag("env_orientation", youtubeId, {
          type: ori?.type || null,
          angle: typeof ori?.angle === "number" ? ori.angle : null,
          w: window.innerWidth,
          h: window.innerHeight,
          t: getT()
        });
      };
      const onFs = () => {
        const fsEl =
          document.fullscreenElement ||
          (document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement;
        logYtDiag("env_fullscreen", youtubeId, {
          active: Boolean(fsEl),
          tag: fsEl?.tagName || null,
          t: getT()
        });
      };
      const onSwCtrl = () => {
        logYtDiag("env_sw_controllerchange", youtubeId, { t: getT() }, true);
      };
      const onWinErr = (e: ErrorEvent) => {
        logYtDiag("env_window_error", youtubeId, {
          msg: String(e.message || "").slice(0, 120),
          t: getT()
        }, true);
      };
      const onRej = (e: PromiseRejectionEvent) => {
        const reason = e.reason instanceof Error ? e.reason.message : String(e.reason || "");
        logYtDiag("env_unhandledrejection", youtubeId, {
          msg: reason.slice(0, 120),
          t: getT()
        }, true);
      };
      const onPageHide = () => {
        logYtDiag("env_pagehide", youtubeId, { t: getT() }, true);
      };

      document.addEventListener("visibilitychange", onVis);
      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      window.addEventListener("orientationchange", onOrient);
      document.addEventListener("fullscreenchange", onFs);
      document.addEventListener("webkitfullscreenchange", onFs);
      window.addEventListener("error", onWinErr);
      window.addEventListener("unhandledrejection", onRej);
      window.addEventListener("pagehide", onPageHide);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.addEventListener("controllerchange", onSwCtrl);
      }

      return () => {
        document.removeEventListener("visibilitychange", onVis);
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
        window.removeEventListener("orientationchange", onOrient);
        document.removeEventListener("fullscreenchange", onFs);
        document.removeEventListener("webkitfullscreenchange", onFs);
        window.removeEventListener("error", onWinErr);
        window.removeEventListener("unhandledrejection", onRej);
        window.removeEventListener("pagehide", onPageHide);
        if ("serviceWorker" in navigator) {
          navigator.serviceWorker.removeEventListener("controllerchange", onSwCtrl);
        }
      };
    }, [youtubeId]);

    useEffect(() => {
      if (!youtubeId) return;
      logYtDiag("prop_minimized", youtubeId, {
        minimized,
        t: Math.round((ytLastGoodTimeRef.current || ytTimeRef.current || 0) * 10) / 10
      });
    }, [youtubeId, minimized]);

    useEffect(() => {
      if (!youtubeId) return;
      logYtDiag("prop_audioOnly", youtubeId, {
        audioOnly,
        t: Math.round((ytLastGoodTimeRef.current || ytTimeRef.current || 0) * 10) / 10
      });
    }, [youtubeId, audioOnly]);

    useEffect(() => {
      if (!ytDiagOpen) return;
      return subscribeYtDiag(() => setYtDiagTick(n => n + 1));
    }, [ytDiagOpen]);

    // Clean up timers on unmount
    useEffect(() => {
      return () => {
        clearHideTimer();
        clearCurtainTimer();
        if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
        if (seekResetRef.current !== null) window.clearTimeout(seekResetRef.current);
        if (lockPillTimerRef.current !== null) window.clearTimeout(lockPillTimerRef.current);
        if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
        if (ytPollTimerRef.current !== null) {
          window.clearInterval(ytPollTimerRef.current);
          ytPollTimerRef.current = null;
        }
        ytTimersRef.current.forEach(id => window.clearTimeout(id));
        ytTimersRef.current = [];
      };
    }, [clearHideTimer, clearCurtainTimer]);

    const handleRetryYouTube = useCallback(
      (e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        if (!youtubeId) return;
        const resumeAt = Math.max(
          0,
          Math.floor(ytErrorResumeAt || ytLastGoodTimeRef.current || ytTimeRef.current || 0)
        );
        const code = ytErrorCode;
        setYtError("");
        setYtErrorCode(null);
        userPausedRef.current = false;
        const p = ytPlayerRef.current;
        if (p?.loadVideoById && code !== 5 && code !== -1) {
          try {
            p.loadVideoById({ videoId: youtubeId, startSeconds: resumeAt });
            ytPlayingRef.current = true;
            setPlaying(true);
            return;
          } catch {}
        }
        ytResumeAtRef.current = resumeAt;
        setYtRetrySeed(n => n + 1);
      },
      [youtubeId, ytErrorCode, ytErrorResumeAt]
    );

    const togglePlay = useCallback(
      (e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        if (lockedRef.current) return;
        if (youtubeId) {
          const p = ytPlayerRef.current;
          const iframe = ytIframeRef.current;
          if (!p && !iframe) return;
          if (ytPlayingRef.current) {
            userPausedRef.current = true;
            if (p?.pauseVideo) p.pauseVideo();
            else sendYouTubeCommand(iframe, "pauseVideo");
            ytPlayingRef.current = false;
            setPlaying(false);
            clearHideTimer();
            setControlsVisible(true);
          } else {
            userPausedRef.current = false;
            setIsStarted(true);
            curtainVisibleRef.current = false;
            setCurtainVisible(false);
            if (!userMutedRef.current) {
              mutedRef.current = false;
              setMuted(false);
              if (p?.unMute) p.unMute();
              else sendYouTubeCommand(iframe, "unMute");
              if (p?.setVolume) p.setVolume(100);
              else sendYouTubeCommand(iframe, "setVolume", [100]);
            }
            if (p?.playVideo) p.playVideo();
            else sendYouTubeCommand(iframe, "playVideo");
            setAutoplayBlocked(false);
            ytPlayingRef.current = true;
            setPlaying(true);
            setControlsVisible(true);
            scheduleHide();
          }
          return;
        }
        const v = videoRef.current;
        if (!v) return;
        if (v.paused) {
          userPausedRef.current = false;
          setIsStarted(true);
          curtainVisibleRef.current = false;
          setCurtainVisible(false);
          if (!userMutedRef.current) {
            v.muted = false;
            v.volume = 1.0;
            mutedRef.current = false;
            setMuted(false);
          }
          v.play()
            .then(() => setAutoplayBlocked(false))
            .catch(() => setAutoplayBlocked(true));
          scheduleHide();
        } else {
          userPausedRef.current = true;
          v.pause();
          clearHideTimer();
          setControlsVisible(true);
        }
      },
      [youtubeId, scheduleHide, clearHideTimer]
    );

    const handleTapToUnmutePlay = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        writeUserMutedPref(false);
        autoplayMutedFallbackRef.current = false;
        userMutedRef.current = false;
        userPausedRef.current = false;
        mutedRef.current = false;
        setMuted(false);
        setNeedsUnmuteBtn(false);
        setAutoplayBlocked(false);
        setIsStarted(true);
        curtainVisibleRef.current = false;
        setCurtainVisible(false);
        if (youtubeId) {
          const p = ytPlayerRef.current;
          if (p?.unMute) p.unMute();
          else sendYouTubeCommand(ytIframeRef.current, "unMute");
          if (p?.setVolume) p.setVolume(100);
          else sendYouTubeCommand(ytIframeRef.current, "setVolume", [100]);
          if (p?.playVideo) p.playVideo();
          else sendYouTubeCommand(ytIframeRef.current, "playVideo");
          ytPlayingRef.current = true;
          setPlaying(true);
          scheduleHide();
          return;
        }
        const v = videoRef.current;
        if (v) {
          v.muted = false;
          v.volume = 1.0;
          v.play().catch(() => {});
          scheduleHide();
        }
      },
      [youtubeId, scheduleHide]
    );

    const toggleMute = useCallback(
      (e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        setMuted(prev => {
          const next = !prev;
          writeUserMutedPref(next);
          autoplayMutedFallbackRef.current = false;
          setNeedsUnmuteBtn(false);
          userMutedRef.current = next;
          mutedRef.current = next;
          if (youtubeId) {
            const p = ytPlayerRef.current;
            if (next) {
              if (p?.mute) p.mute();
              else sendYouTubeCommand(ytIframeRef.current, "mute");
            } else {
              if (p?.unMute) p.unMute();
              else sendYouTubeCommand(ytIframeRef.current, "unMute");
              if (p?.setVolume) p.setVolume(100);
              else sendYouTubeCommand(ytIframeRef.current, "setVolume", [100]);
            }
          } else if (videoRef.current) {
            videoRef.current.muted = next;
            if (!next) videoRef.current.volume = 1.0;
          }
          showToast(next ? "Muted" : "Unmuted");
          return next;
        });
        if (isCurrentlyPlaying()) scheduleHide();
      },
      [youtubeId, isCurrentlyPlaying, scheduleHide, showToast]
    );

    const seekBy = useCallback(
      (side: "left" | "right", showRipple = true) => {
        if (lockedRef.current) return;
        const delta = side === "left" ? -10 : 10;
        let next = 0;

        if (youtubeId) {
          const dur = ytDurationRef.current;
          next = Math.max(0, Math.min(dur > 0 ? dur : Infinity, ytTimeRef.current + delta));
          ytTimeRef.current = next;
          setCurrentTime(next);
          sendYouTubeCommand(ytIframeRef.current, "seekTo", [next, true]);
        } else {
          const v = videoRef.current;
          if (!v) return;
          next = Math.max(0, Math.min(v.duration || Infinity, v.currentTime + delta));
          v.currentTime = next;
          setCurrentTime(next);
        }

        if (showRipple) {
          if (seekFeedback && seekFeedback.side === side) {
            seekAccumRef.current += 10;
          } else {
            seekAccumRef.current = 10;
          }
          setSeekFeedback({
            side,
            seconds: seekAccumRef.current,
            id: Date.now()
          });
          if (seekResetRef.current !== null) window.clearTimeout(seekResetRef.current);
          seekResetRef.current = window.setTimeout(() => {
            setSeekFeedback(null);
            seekAccumRef.current = 0;
          }, 700);
        }

        if (isCurrentlyPlaying()) scheduleHide();
      },
      [youtubeId, seekFeedback, isCurrentlyPlaying, scheduleHide]
    );

    const handlePlayerTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
      if (effectiveFullscreen && !minimized && !locked && !settingsOpen && e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        if (dist > 10) {
          pinchStartDistRef.current = dist;
          pinchStartScaleRef.current = pinchScale ?? (fillScreen ? (youtubeId ? 1.25 : 1.2) : 1);
          pinchingRef.current = true;
          swipeStartRef.current = null;
        }
        return;
      }
      if (minimized || locked || settingsOpen || effectiveFullscreen || !onMinimize) {
        swipeStartRef.current = null;
        return;
      }
      if (e.touches.length !== 1) {
        swipeStartRef.current = null;
        return;
      }
      const targetEl = e.target as HTMLElement | null;
      if (targetEl && (targetEl.closest("button") || targetEl.closest("input"))) {
        swipeStartRef.current = null;
        return;
      }
      const t = e.touches[0];
      swipeStartRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
      swipingRef.current = false;
    };

    const handlePlayerTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
      if (pinchingRef.current && e.touches.length === 2 && pinchStartDistRef.current) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const raw = pinchStartScaleRef.current * (dist / pinchStartDistRef.current);
        const clamped = Math.max(1.0, Math.min(2.2, raw));
        setPinchScale(clamped);
        return;
      }
      const start = swipeStartRef.current;
      if (!start || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      if (!swipingRef.current) {
        if (dy > 10 && dy > Math.abs(dx) * 1.2) {
          swipingRef.current = true;
        } else if (Math.abs(dx) > 14 && Math.abs(dx) > dy) {
          swipeStartRef.current = null;
          return;
        }
      }
      if (swipingRef.current && dy > 0) {
        const clamped = Math.min(dy, 220);
        swipeDragYRef.current = clamped;
        setSwipeDragY(clamped);
      }
    };

    const handlePlayerTouchEnd = () => {
      if (pinchingRef.current) {
        pinchingRef.current = false;
        pinchStartDistRef.current = null;
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 320);
        setPinchScale(prev => {
          const val = prev ?? 1;
          if (val > 1.12) {
            setFillScreen(true);
            showToast(val > 1.3 ? `Zoom ${val.toFixed(1)}×` : "Zoomed to fill");
            return val > 1.25 ? val : null;
          }
          setFillScreen(false);
          showToast("Original fit");
          return null;
        });
        return;
      }
      const start = swipeStartRef.current;
      swipeStartRef.current = null;
      if (!start || !swipingRef.current) {
        if (swipeDragYRef.current !== 0) {
          swipeDragYRef.current = 0;
          setSwipeDragY(0);
        }
        swipingRef.current = false;
        return;
      }
      const elapsed = Date.now() - start.time;
      const dragDist = swipeDragYRef.current;
      swipingRef.current = false;
      swipeDragYRef.current = 0;
      setSwipeDragY(0);
      if (dragDist >= 75 || (dragDist >= 45 && elapsed < 260)) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 350);
        if (tapTimerRef.current !== null) {
          window.clearTimeout(tapTimerRef.current);
          tapTimerRef.current = null;
        }
        onMinimize?.();
      }
    };

    const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (suppressClickRef.current) {
        suppressClickRef.current = false;
        return;
      }

      if (minimized) {
        onExpand?.();
        return;
      }

      if (locked) {
        flashUnlockButton();
        return;
      }

      if (settingsOpen) {
        setSettingsOpen(false);
        setSheetView("main");
        setSheetDragY(0);
        return;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const isLeft = x < rect.width * 0.4;
      const isRight = x > rect.width * 0.6;
      const now = Date.now();
      const side: "left" | "right" | null = isLeft ? "left" : isRight ? "right" : null;

      if (
        side &&
        lastTapRef.current &&
        lastTapRef.current.side === side &&
        now - lastTapRef.current.time < 300
      ) {
        if (tapTimerRef.current !== null) {
          window.clearTimeout(tapTimerRef.current);
          tapTimerRef.current = null;
        }
        lastTapRef.current = { time: now, side };
        seekBy(side, true);
        return;
      }

      lastTapRef.current = side ? { time: now, side } : null;

      if (tapTimerRef.current !== null) {
        window.clearTimeout(tapTimerRef.current);
      }
      tapTimerRef.current = window.setTimeout(() => {
        setControlsVisible(prev => {
          const next = !prev;
          if (next && isCurrentlyPlaying()) {
            scheduleHide();
          } else {
            clearHideTimer();
          }
          return next;
        });
        tapTimerRef.current = null;
      }, 220);
    };

    const toggleFullscreen = async (e: React.MouseEvent) => {
      e.stopPropagation();
      const container = containerRef.current as
        | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> })
        | null;
      const doc = document as Document & {
        webkitFullscreenElement?: Element;
        webkitExitFullscreen?: () => Promise<void>;
      };
      const ori = (screen as Screen & {
        orientation?: {
          lock?: (o: string) => Promise<void>;
          unlock?: () => void;
        };
      }).orientation;
      if (!container) return;

      const isMobileLandscape =
        typeof window !== "undefined" &&
        window.innerWidth > window.innerHeight &&
        window.innerHeight <= 540;

      try {
        if (doc.fullscreenElement || doc.webkitFullscreenElement || autoLandscapeFs || manualFs) {
          manualFsLockedRef.current = false;
          userDismissedLandscapeFsRef.current = isMobileLandscape;
          setAutoLandscapeFs(false);
          setManualFs(false);
          if (doc.fullscreenElement || doc.webkitFullscreenElement) {
            if (doc.exitFullscreen) await doc.exitFullscreen();
            else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
          }
          ori?.unlock?.();
        } else {
          // Lock fullscreen state BEFORE requestFullscreen/orientation.lock so resize/orientation
          // events fired mid-transition never reset the player back to portrait mode.
          manualFsLockedRef.current = true;
          userDismissedLandscapeFsRef.current = false;
          let nativeEntered = false;
          try {
            if (container.requestFullscreen) {
              await container.requestFullscreen();
              nativeEntered = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
            } else if (container.webkitRequestFullscreen) {
              await container.webkitRequestFullscreen();
              nativeEntered = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
            } else if (!youtubeId && videoRef.current) {
              const v = videoRef.current as HTMLVideoElement & {
                webkitEnterFullscreen?: () => void;
              };
              if (v.webkitEnterFullscreen) {
                v.webkitEnterFullscreen();
                nativeEntered = true;
              }
            }
          } catch {
            nativeEntered = false;
          }
          if (!nativeEntered) {
            setManualFs(true);
          }
          if (ori?.lock) {
            ori.lock("landscape").catch(() => {});
          }
        }
      } catch {
        setManualFs(prev => {
          const next = !prev;
          manualFsLockedRef.current = next;
          return next;
        });
      }
      if (isCurrentlyPlaying()) scheduleHide();
    };

    const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = Number(e.target.value);
      const maxDur = Number.isFinite(duration) && duration > 0 ? duration : raw;
      const val = Math.max(0, Math.min(maxDur, Number.isFinite(raw) ? raw : 0));
      setCurrentTime(val);
      if (youtubeId) {
        ytTimeRef.current = val;
        sendYouTubeCommand(ytIframeRef.current, "seekTo", [val, true]);
      } else if (videoRef.current) {
        try {
          videoRef.current.currentTime = val;
        } catch {}
      }
    };

    const handleBack = (e: React.MouseEvent) => {
      e.stopPropagation();
      const ori = (screen as Screen & {
        orientation?: { unlock?: () => void };
      }).orientation;
      if (isFullscreen || autoLandscapeFs || manualFs) {
        const isMobileLandscape =
          typeof window !== "undefined" &&
          window.innerWidth > window.innerHeight &&
          window.innerHeight <= 540;
        manualFsLockedRef.current = false;
        userDismissedLandscapeFsRef.current = isMobileLandscape;
        setAutoLandscapeFs(false);
        setManualFs(false);
        const doc = document as Document & {
          webkitFullscreenElement?: Element;
          webkitExitFullscreen?: () => Promise<void>;
        };
        if (doc.fullscreenElement || doc.webkitFullscreenElement) {
          if (doc.exitFullscreen) doc.exitFullscreen().catch(() => {});
          else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen().catch(() => {});
        }
        ori?.unlock?.();
        return;
      }
      if (onMinimize) onMinimize();
      else onClose?.();
    };

    const handleAutoplayToggle = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (onToggleAutoplay) {
        onToggleAutoplay();
      } else {
        setInternalAutoplay(a => !a);
      }
      showToast(!effectiveAutoplay ? "Autoplay is on" : "Autoplay is off");
      if (isCurrentlyPlaying()) scheduleHide();
    };

    const openSettingsSheet = (e: React.MouseEvent) => {
      e.stopPropagation();
      setSheetView("main");
      setSheetDragY(0);
      setSettingsOpen(true);
    };

    const closeSettingsSheet = () => {
      setSettingsOpen(false);
      setSheetView("main");
      setSheetDragY(0);
    };

    const applyQuality = (opt: PlayerQuality) => {
      setSelectedQuality(opt.id);
      if (youtubeId) {
        sendYouTubeCommand(ytIframeRef.current, "setPlaybackQuality", [opt.ytCode]);
      } else if (isHlsMedia && hlsCtrlRef.current) {
        const targetHeight = opt.id === "auto" ? null : parseInt(opt.id, 10) || null;
        hlsCtrlRef.current.setTargetHeight(targetHeight);
      }
      showToast(`Quality: ${opt.label}`);
      closeSettingsSheet();
    };

    const applySpeed = (rate: number, label: string) => {
      setPlaybackRate(rate);
      if (youtubeId) {
        sendYouTubeCommand(ytIframeRef.current, "setPlaybackRate", [rate]);
      } else if (videoRef.current) {
        videoRef.current.playbackRate = rate;
      }
      showToast(`Speed: ${label}`);
      closeSettingsSheet();
    };

    const toggleCaptions = () => {
      setCaptionsOn(prev => {
        const next = !prev;
        if (youtubeId) {
          if (next) {
            sendYouTubeCommand(ytIframeRef.current, "loadModule", ["captions"]);
            sendYouTubeCommand(ytIframeRef.current, "setOption", ["captions", "track", { languageCode: "en" }]);
          } else {
            sendYouTubeCommand(ytIframeRef.current, "unloadModule", ["captions"]);
            sendYouTubeCommand(ytIframeRef.current, "setOption", ["captions", "track", {}]);
          }
        }
        showToast(next ? "Captions turned on" : "Captions turned off");
        return next;
      });
      closeSettingsSheet();
    };

    const toggleLoop = () => {
      setLoopVideo(prev => {
        const next = !prev;
        if (videoRef.current) videoRef.current.loop = next;
        showToast(next ? "Loop video is on" : "Loop video is off");
        return next;
      });
      closeSettingsSheet();
    };

    const lockScreen = () => {
      setLocked(true);
      setControlsVisible(false);
      closeSettingsSheet();
      flashUnlockButton();
    };

    const unlockScreen = (e: React.MouseEvent) => {
      e.stopPropagation();
      setLocked(false);
      setShowUnlockBtn(false);
      if (lockPillTimerRef.current !== null) {
        window.clearTimeout(lockPillTimerRef.current);
        lockPillTimerRef.current = null;
      }
      setControlsVisible(true);
      if (isCurrentlyPlaying()) scheduleHide();
    };

    const handleSheetTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
      sheetDragStartRef.current = e.touches[0].clientY;
    };

    const handleSheetTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
      if (sheetDragStartRef.current === null) return;
      const dy = e.touches[0].clientY - sheetDragStartRef.current;
      if (dy > 0) setSheetDragY(dy);
    };

    const handleSheetTouchEnd = () => {
      if (sheetDragY > 90) {
        closeSettingsSheet();
      } else {
        setSheetDragY(0);
      }
      sheetDragStartRef.current = null;
    };

    const qualitySummary =
      selectedQuality === "auto"
        ? reportedYtQuality
          ? `Auto (${reportedYtQuality})`
          : "Auto"
        : PLAYER_QUALITY_OPTIONS.find(q => q.id === selectedQuality)?.label || "Auto";

    const speedSummary =
      PLAYER_SPEED_OPTIONS.find(s => s.value === playbackRate)?.label || `${playbackRate}x`;

    const playedPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
    const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
    const isYoutubeFullMode = Boolean(youtubeId && !minimized && !effectiveAudioMode);
    const isBuffering = !youtubeId && !bufferingTimedOut && buffering;
    const overlayShown = !youtubeId && !locked && (controlsVisible || !playing);

    return (
      <>
        {isYoutubeFullMode && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              height: 40,
              padding: "0 8px",
              background: "#000000",
              color: "#ffffff",
              borderBottom: "1px solid rgba(255,255,255,0.08)"
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: 1 }}>
              <button
                type="button"
                onClick={handleBack}
                aria-label="Back"
                style={{ ...bareBtn, padding: 6, flexShrink: 0 }}
              >
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 12H5" />
                  <path d="M12 19l-7-7 7-7" />
                </svg>
              </button>
              <span
                style={{
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: "rgba(255,255,255,0.88)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis"
                }}
              >
                {title || "YouTube Video"}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                aria-label="Open YouTube diagnostic log"
                onClick={() => {
                  setYtDiagCopied(false);
                  setYtDiagOpen(true);
                }}
                style={{
                  background: "rgba(255,255,255,0.12)",
                  border: "1px solid rgba(255,255,255,0.22)",
                  color: "#e4e4e7",
                  borderRadius: 999,
                  padding: "4px 9px",
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: "pointer"
                }}
              >
                Log
              </button>
              {!isAudioFile && onToggleAudioOnly && (
                <button
                  type="button"
                  aria-label={audioOnly ? "Switch to video mode" : "Switch to audio mode"}
                  onClick={() => {
                    captureMediaPositionBeforeSwitch();
                    onToggleAudioOnly();
                  }}
                  style={{
                    background: audioOnly ? "rgba(124,58,237,0.85)" : "rgba(255,255,255,0.12)",
                    border: "1px solid rgba(255,255,255,0.22)",
                    color: "#fff",
                    borderRadius: 999,
                    padding: "4px 10px",
                    fontSize: 11.5,
                    fontWeight: 700,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    cursor: "pointer"
                  }}
                >
                  <span aria-hidden="true">🎧</span>
                  <span>{audioOnly ? "Video" : "Audio"}</span>
                </button>
              )}
            </div>
          </div>
        )}
        <div
          ref={containerRef}
          className={minimized ? "yt-mini-bar" : `yt-player${effectiveFullscreen ? " is-fs" : ""}`}
          style={
            minimized
              ? undefined
              : {
                  position: !youtubeId && (autoLandscapeFs || manualFs) ? "fixed" : "relative",
                  inset: !youtubeId && (autoLandscapeFs || manualFs) ? 0 : undefined,
                  display: !youtubeId && effectiveFullscreen ? "flex" : "block",
                  alignItems: !youtubeId && effectiveFullscreen ? "center" : undefined,
                  justifyContent: !youtubeId && effectiveFullscreen ? "center" : undefined,
                  width: !youtubeId && (autoLandscapeFs || manualFs) ? "100vw" : "100%",
                  maxWidth: !youtubeId && (autoLandscapeFs || manualFs) ? "none" : "100vw",
                  aspectRatio: !youtubeId && effectiveFullscreen ? undefined : "16 / 9",
                  height: !youtubeId && effectiveFullscreen ? "100dvh" : undefined,
                  zIndex: !youtubeId && (autoLandscapeFs || manualFs) ? 9999 : undefined,
                  transform:
                    !youtubeId && swipeDragY > 0
                      ? `translateY(${swipeDragY}px) scale(${Math.max(0.84, 1 - swipeDragY / 900)})`
                      : undefined,
                  opacity: !youtubeId && swipeDragY > 0 ? Math.max(0.55, 1 - swipeDragY / 420) : undefined,
                  transition: !youtubeId && swipeDragY > 0 ? "none" : "transform 0.22s ease, opacity 0.22s ease",
                  background: "#000",
                  overflow: "hidden",
                  userSelect: "none",
                  WebkitTapHighlightColor: "transparent",
                  touchAction: youtubeId ? "auto" : effectiveFullscreen ? "none" : "pan-y"
                }
          }
          onClick={minimized ? () => onExpand?.() : youtubeId ? undefined : handleSurfaceClick}
          onTouchStart={youtubeId && !minimized ? undefined : handlePlayerTouchStart}
          onTouchMove={youtubeId && !minimized ? undefined : handlePlayerTouchMove}
          onTouchEnd={youtubeId && !minimized ? undefined : handlePlayerTouchEnd}
          onTouchCancel={youtubeId && !minimized ? undefined : handlePlayerTouchEnd}
        >
          {/* Persistent media surface: NEVER unmounts when minimizing/expanding so audio & video continue seamlessly */}
          <div
            className={minimized ? "yt-mini-video" : undefined}
            style={
              minimized
                ? {
                    position: "relative",
                    width: 96,
                    height: 60,
                    flex: "none",
                    overflow: "hidden",
                    background: "#000"
                  }
                : {
                    position: "absolute",
                    inset: 0,
                    width: "100%",
                    height: "100%",
                    overflow: "hidden",
                    background: "#000"
                  }
            }
          >
          {youtubeId ? (
            <>
              <img
                src={`https://i.ytimg.com/vi/${encodeURIComponent(youtubeId)}/hqdefault.jpg`}
                alt=""
                aria-hidden="true"
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "contain",
                  background: "#000",
                  pointerEvents: "none",
                  zIndex: 0
                }}
              />
              {/* Official YouTube IFrame Player API mount container: kept mounted across minimize/expand, never recreated during playback */}
              <div
                ref={ytHostRef}
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  border: 0,
                  background: "transparent",
                  pointerEvents: minimized ? "none" : "auto",
                  zIndex: 1
                }}
              />
            </>
          ) : useAudioElement ? (
            effectiveMediaSrc ? (
            <audio
              key={`audio:${effectiveMediaSrc}`}
              ref={videoRef as React.RefObject<HTMLAudioElement>}
              src={effectiveMediaSrc}
              autoPlay={autoPlay}
              loop={effectiveLoop}
              preload="auto"
              aria-label={title || "Audio player"}
              onLoadStart={() => {
                setBuffering(true);
                setAudioError("");
              }}
              onLoadedData={() => setBuffering(false)}
              onWaiting={() => setBuffering(true)}
              onCanPlay={e => {
                setBuffering(false);
                const a = e.currentTarget;
                if (!userMutedRef.current) {
                  a.muted = false;
                  a.volume = 1.0;
                }
                if (pendingMediaSwitchRef.current && pendingMediaSwitchRef.current.src === src) {
                  applyPendingMediaSwitch(a);
                  return;
                }
                if (autoPlay && a.paused && !userPausedRef.current) {
                  a.play()
                    .then(() => setAutoplayBlocked(false))
                    .catch(() => setAutoplayBlocked(true));
                }
              }}
              onPlaying={e => {
                if (!userMutedRef.current) {
                  e.currentTarget.muted = false;
                  e.currentTarget.volume = 1.0;
                }
                externalPauseRef.current = false;
                setAudioError("");
                setIsStarted(true);
                setAutoplayBlocked(false);
                setBuffering(false);
                setPlaying(true);
              }}
              onPlay={e => {
                if (!userMutedRef.current) {
                  e.currentTarget.muted = false;
                  e.currentTarget.volume = 1.0;
                  mutedRef.current = false;
                  setMuted(false);
                }
                externalPauseRef.current = false;
                setAudioError("");
                setIsStarted(true);
                setAutoplayBlocked(false);
                setPlaying(true);
              }}
              onPause={() => {
                setBuffering(false);
                setPlaying(false);
                if (!userPausedRef.current) {
                  externalPauseRef.current = true;
                }
                clearHideTimer();
                setControlsVisible(true);
              }}
              onError={() => {
                if (isIdriveMediaUrl(src) && !mediaResignTriedRef.current) {
                  mediaResignTriedRef.current = true;
                  void requestSignedMediaUrl(src, true).then(fresh => {
                    if (fresh) {
                      setResignedMediaSrc(fresh);
                    } else {
                      setBuffering(false);
                      setPlaying(false);
                      setAudioError("Audio stream load nahi hua. Internet ya file URL jaanch kar dubara koshish karein.");
                    }
                  });
                  return;
                }
                setBuffering(false);
                setPlaying(false);
                setAudioError("Audio stream load nahi hua. Internet ya file URL jaanch kar dubara koshish karein.");
              }}
              onLoadedMetadata={e => {
                const a = e.currentTarget;
                if (!userMutedRef.current) {
                  a.muted = false;
                  a.volume = 1.0;
                }
                a.playbackRate = playbackRate;
                a.loop = effectiveLoop;
                setDuration(a.duration || 0);
                applyPendingMediaSwitch(a);
              }}
              onTimeUpdate={e => {
                const a = e.currentTarget;
                if (!scrubbingRef.current) {
                  setCurrentTime(a.currentTime || 0);
                }
                if (a.buffered && a.buffered.length > 0) {
                  setBufferedEnd(a.buffered.end(a.buffered.length - 1));
                }
              }}
              onEnded={() => {
                if (loopRef.current) return;
                setBuffering(false);
                setPlaying(false);
                setControlsVisible(true);
                clearHideTimer();
                onEnded?.();
              }}
            />
            ) : null
          ) : effectiveMediaSrc ? (
            <video
              key={`video:${videoId || src}`}
              ref={videoRef as React.RefObject<HTMLVideoElement>}
              src={isHlsMedia ? undefined : effectiveMediaSrc}
              poster={safePosterAttr}
              playsInline
              autoPlay={autoPlay}
              loop={effectiveLoop}
              preload="auto"
              aria-label={title || "Video player"}
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                display: "block",
                background: "#000",
                objectFit: effectiveFullscreen && fillScreen ? "cover" : "contain",
                opacity: hasFirstFrame ? 1 : 0,
                transformOrigin: "center center",
                transform:
                  effectiveFullscreen && pinchScale !== null
                    ? `scale(${pinchScale})`
                    : undefined,
                transition: pinchingRef.current ? "none" : "transform 0.2s ease, opacity 0.25s ease"
              }}
              onLoadStart={() => {
                setBuffering(true);
                setVideoError("");
              }}
              onLoadedData={e => {
                setBuffering(false);
                setHasFirstFrame(true);
                updateBufferedRange(e.currentTarget);
              }}
              onProgress={e => updateBufferedRange(e.currentTarget)}
              onSeeking={() => setBuffering(true)}
              onSeeked={e => {
                setBuffering(false);
                setHasFirstFrame(true);
                updateBufferedRange(e.currentTarget);
              }}
              onWaiting={() => {
                setBuffering(true);
              }}
              onStalled={() => {
                if (!userPausedRef.current) setBuffering(true);
              }}
              onCanPlay={e => {
                setBuffering(false);
                setVideoError("");
                updateBufferedRange(e.currentTarget);
                const v = e.currentTarget;
                if (!userMutedRef.current) {
                  v.muted = false;
                  v.volume = 1.0;
                }
                if (pendingMediaSwitchRef.current && pendingMediaSwitchRef.current.src === src) {
                  applyPendingMediaSwitch(v);
                  return;
                }
                tryAutoPlayOnce(v);
              }}
              onPlaying={e => {
                if (!userMutedRef.current && !autoplayMutedFallbackRef.current) {
                  e.currentTarget.muted = false;
                  e.currentTarget.volume = 1.0;
                }
                externalPauseRef.current = false;
                setVideoError("");
                setHasFirstFrame(true);
                setIsStarted(true);
                setAutoplayBlocked(false);
                setBuffering(false);
                setPlaying(true);
                if (!settingsOpenRef.current && !audioOnly) scheduleHide();
              }}
              onPlay={e => {
                if (!userMutedRef.current) {
                  e.currentTarget.muted = false;
                  e.currentTarget.volume = 1.0;
                  mutedRef.current = false;
                  setMuted(false);
                }
                externalPauseRef.current = false;
                setVideoError("");
                setIsStarted(true);
                setAutoplayBlocked(false);
                setPlaying(true);
                if (!settingsOpenRef.current && !audioOnly) scheduleHide();
              }}
              onPause={() => {
                setBuffering(false);
                setPlaying(false);
                if (!userPausedRef.current) {
                  externalPauseRef.current = true;
                }
                clearHideTimer();
                setControlsVisible(true);
              }}
              onError={e => {
                const el = e.currentTarget;
                setBuffering(false);
                setPlaying(false);
                setVideoError(describeMediaError(el));
              }}
              onLoadedMetadata={e => {
                const v = e.currentTarget;
                if (!userMutedRef.current) {
                  v.muted = false;
                  v.volume = 1.0;
                }
                v.playbackRate = playbackRate;
                v.loop = effectiveLoop;
                setDuration(v.duration || 0);
                updateBufferedRange(v);
                applyPendingMediaSwitch(v);
                if (!pendingMediaSwitchRef.current) {
                  tryAutoPlayOnce(v);
                }
              }}
              onTimeUpdate={e => {
                const v = e.currentTarget;
                if (v.currentTime > 0) {
                  setHasFirstFrame(true);
                  setBuffering(false);
                }
                if (!scrubbingRef.current) {
                  setCurrentTime(v.currentTime || 0);
                }
                updateBufferedRange(v);
              }}
              onEnded={() => {
                if (loopRef.current) return;
                setBuffering(false);
                setPlaying(false);
                setControlsVisible(true);
                clearHideTimer();
                onEnded?.();
              }}
            />
          ) : null}

          {/* Sleek cover image inside Mini Player for MP3/Audio Mode */}
          {minimized && effectiveAudioMode && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "linear-gradient(135deg, #4C1D95, #1E1B4B)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                zIndex: 5
              }}
            >
              {resolvedPoster && !posterFailed ? (
                <img
                  src={resolvedPoster}
                  alt={title || "Audio"}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  onError={() => setPosterFailed(true)}
                />
              ) : (
                <span style={{ fontSize: 22 }} aria-hidden="true">🎧</span>
              )}
            </div>
          )}

          {/* Audio Mode / MP3 Disc Overlay (keeps media element mounted for seamless background audio) */}
          {!minimized && effectiveAudioMode && (
            <div
              className="yt-audio-overlay"
              style={{ zIndex: 22, padding: "10px 14px", gap: 5 }}
              onClick={e => e.stopPropagation()}
            >
              {resolvedPoster && !posterFailed ? (
                <div
                  className={`yt-audio-disc${playing ? " spin" : ""}`}
                  style={{ overflow: "hidden", padding: 0, width: 72, height: 72 }}
                >
                  <img
                    src={resolvedPoster}
                    alt={title || "Audio cover"}
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    onError={() => setPosterFailed(true)}
                  />
                </div>
              ) : (
                <div className={`yt-audio-disc${playing ? " spin" : ""}`} aria-hidden="true">
                  🎧
                </div>
              )}
              <div className="yt-audio-title">{title || "Audio playing"}</div>
              <div className="yt-audio-sub">
                {channelName || "MIVO Music"} · {isAudioFile ? "Audio Track" : "Audio Mode"}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 4 }}>
                {onToggleShuffle && (
                  <button
                    type="button"
                    onClick={onToggleShuffle}
                    aria-label="Toggle shuffle"
                    title={shuffle ? "Shuffle On" : "Shuffle Off"}
                    style={{
                      background: shuffle ? "rgba(124,58,237,0.45)" : "rgba(255,255,255,0.12)",
                      border: `1px solid ${shuffle ? "#a78bfa" : "rgba(255,255,255,0.2)"}`,
                      color: shuffle ? "#ddd6fe" : "#fff",
                      borderRadius: "50%",
                      width: 34,
                      height: 34,
                      fontSize: 14,
                      cursor: "pointer"
                    }}
                  >
                    🔀
                  </button>
                )}
                {onPrev && (
                  <button
                    type="button"
                    onClick={onPrev}
                    disabled={!hasPrev}
                    aria-label="Previous track"
                    style={{
                      background: "rgba(255,255,255,0.14)",
                      border: "1px solid rgba(255,255,255,0.22)",
                      color: "#fff",
                      borderRadius: "50%",
                      width: 36,
                      height: 36,
                      fontSize: 14,
                      cursor: hasPrev ? "pointer" : "default",
                      opacity: hasPrev ? 1 : 0.4
                    }}
                  >
                    ⏮
                  </button>
                )}
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={playing ? "Pause" : "Play"}
                  style={{
                    background: "linear-gradient(135deg, #7C3AED, #4F46E5)",
                    border: "1px solid rgba(255,255,255,0.3)",
                    color: "#fff",
                    borderRadius: "50%",
                    width: 44,
                    height: 44,
                    display: "grid",
                    placeItems: "center",
                    cursor: "pointer"
                  }}
                >
                  {playing ? (
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                      <rect x="6" y="4" width="4" height="16" rx="1" />
                      <rect x="14" y="4" width="4" height="16" rx="1" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  )}
                </button>
                {onNext && (
                  <button
                    type="button"
                    onClick={onNext}
                    disabled={!hasNext}
                    aria-label="Next track"
                    style={{
                      background: "rgba(255,255,255,0.14)",
                      border: "1px solid rgba(255,255,255,0.22)",
                      color: "#fff",
                      borderRadius: "50%",
                      width: 36,
                      height: 36,
                      fontSize: 14,
                      cursor: hasNext ? "pointer" : "default",
                      opacity: hasNext ? 1 : 0.4
                    }}
                  >
                    ⏭
                  </button>
                )}
                {onCycleRepeat && (
                  <button
                    type="button"
                    onClick={onCycleRepeat}
                    aria-label={`Repeat mode: ${repeatMode}`}
                    title={`Repeat: ${repeatMode}`}
                    style={{
                      background: repeatMode !== "off" ? "rgba(124,58,237,0.45)" : "rgba(255,255,255,0.12)",
                      border: `1px solid ${repeatMode !== "off" ? "#a78bfa" : "rgba(255,255,255,0.2)"}`,
                      color: repeatMode !== "off" ? "#ddd6fe" : "#fff",
                      borderRadius: "50%",
                      width: 34,
                      height: 34,
                      fontSize: 13,
                      cursor: "pointer"
                    }}
                  >
                    {repeatMode === "one" ? "🔂" : "🔁"}
                  </button>
                )}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 2 }}>
                {!isAudioFile && onToggleAudioOnly && (
                  <button
                    type="button"
                    className="yt-audio-exit"
                    onClick={() => {
                      captureMediaPositionBeforeSwitch();
                      onToggleAudioOnly();
                    }}
                  >
                    Video Mode
                  </button>
                )}
                {onMinimize && (
                  <button type="button" className="yt-audio-exit" onClick={onMinimize}>
                    Mini Player
                  </button>
                )}
              </div>
              {audioError ? (
                <div style={{ fontSize: 10.5, color: "#fca5a5", maxWidth: "92%", lineHeight: 1.3 }}>
                  {audioError}{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setAudioError("");
                      const el = videoRef.current;
                      if (el) {
                        el.load();
                        el.play().catch(() => {});
                      }
                    }}
                    style={{
                      background: "rgba(255,255,255,0.16)",
                      border: "1px solid rgba(255,255,255,0.28)",
                      color: "#fff",
                      borderRadius: 10,
                      padding: "1px 8px",
                      fontSize: 10.5,
                      cursor: "pointer"
                    }}
                  >
                    Retry
                  </button>
                </div>
              ) : youtubeId ? (
                <div style={{ fontSize: 10.5, color: "#cbd5e1", maxWidth: "92%", lineHeight: 1.25 }}>
                  YouTube embeds stop on screen lock in browsers. Use MP3 uploads for background/lock-screen audio.
                </div>
              ) : (
                <div style={{ fontSize: 10.5, color: "#c4b5fd", maxWidth: "92%", lineHeight: 1.25 }}>
                  Audio-only stream active • video rendering off
                </div>
              )}
            </div>
          )}
          </div>

          {minimized ? (
            <>
              <div className="yt-mini-info">
                <div className="yt-mini-title">
                  {effectiveAudioMode ? "🎧 " : ""}
                  {title || "Playing media"}
                </div>
                {channelName && <div className="yt-mini-ch">{channelName}</div>}
              </div>
              <div className="yt-mini-actions" onClick={e => e.stopPropagation()}>
                {onPrev && (
                  <button
                    type="button"
                    className="yt-mini-btn"
                    onClick={onPrev}
                    disabled={!hasPrev}
                    aria-label="Previous"
                    style={{ width: 32, height: 32, fontSize: 14, opacity: hasPrev ? 1 : 0.35 }}
                  >
                    ⏮
                  </button>
                )}
                <button
                  type="button"
                  className="yt-mini-btn"
                  onClick={togglePlay}
                  aria-label={playing ? "Pause" : "Play"}
                >
                  {playing ? (
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                      <rect x="6" y="4" width="4" height="16" rx="1" />
                      <rect x="14" y="4" width="4" height="16" rx="1" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  )}
                </button>
                {onNext && (
                  <button
                    type="button"
                    className="yt-mini-btn"
                    onClick={onNext}
                    disabled={!hasNext}
                    aria-label="Next"
                    style={{ width: 32, height: 32, fontSize: 14, opacity: hasNext ? 1 : 0.35 }}
                  >
                    ⏭
                  </button>
                )}
                <button
                  type="button"
                  className="yt-mini-btn"
                  onClick={e => {
                    e.stopPropagation();
                    onClose?.();
                  }}
                  aria-label="Close mini player"
                >
                  ✕
                </button>
              </div>
              <div className="yt-mini-progress">
                <div style={{ width: `${playedPct}%`, background: "#7C3AED" }} />
              </div>
            </>
          ) : youtubeId ? (
            ytError && !effectiveAudioMode ? (
              <div
                role="alert"
                onClick={e => e.stopPropagation()}
                style={{
                  position: "absolute",
                  inset: 0,
                  zIndex: 35,
                  background: "rgba(0, 0, 0, 0.84)",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 12,
                  padding: "0 20px",
                  textAlign: "center",
                  color: "#fff"
                }}
              >
                <div style={{ fontSize: 13.5, fontWeight: 600, maxWidth: 320, lineHeight: 1.45 }}>
                  {ytError}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
                  <button
                    type="button"
                    onClick={handleRetryYouTube}
                    style={{
                      background: "linear-gradient(135deg, #7C3AED 0%, #4F46E5 100%)",
                      border: "1px solid rgba(255,255,255,0.28)",
                      color: "#ffffff",
                      borderRadius: 999,
                      padding: "9px 20px",
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: "pointer"
                    }}
                  >
                    {ytErrorResumeAt > 0
                      ? `दोबारा चलाएँ (${fmtTime(ytErrorResumeAt)} से)`
                      : "दोबारा चलाएँ"}
                  </button>
                  {(ytErrorCode === 101 || ytErrorCode === 150) && (
                    <a
                      href={getYouTubeWatchUrl(youtubeId, false)}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        background: "rgba(255,255,255,0.14)",
                        border: "1px solid rgba(255,255,255,0.28)",
                        color: "#ffffff",
                        borderRadius: 999,
                        padding: "9px 18px",
                        fontSize: 13,
                        fontWeight: 600,
                        textDecoration: "none"
                      }}
                    >
                      YouTube पर खोलें
                    </a>
                  )}
                </div>
              </div>
            ) : null
          ) : (
            <>

          {/* Clear, natural-color thumbnail poster until the first frame renders, fading smoothly into video */}
          {!youtubeId && !useAudioElement && !videoError && safePosterAttr && !posterFailed && (
            <img
              src={safePosterAttr}
              alt=""
              aria-hidden="true"
              onError={() => setPosterFailed(true)}
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: effectiveFullscreen && fillScreen ? "cover" : "contain",
                background: "#000",
                opacity: hasFirstFrame ? 0 : 1,
                transition: "opacity 0.25s ease",
                pointerEvents: "none",
                zIndex: 2
              }}
            />
          )}

          {/* Single centered neutral YouTube-style buffering spinner */}
          {(isBuffering || isMediaSigning) && !videoError && (
            <div
              aria-label="Buffering video"
              style={{
                position: "absolute",
                inset: 0,
                display: "grid",
                placeItems: "center",
                pointerEvents: "none",
                zIndex: 19
              }}
            >
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: "50%",
                  background: "rgba(0, 0, 0, 0.38)",
                  display: "grid",
                  placeItems: "center"
                }}
              >
                <div
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: "50%",
                    border: "2.5px solid rgba(255, 255, 255, 0.28)",
                    borderTopColor: "#ffffff",
                    animation: "mivoSpin 0.8s linear infinite"
                  }}
                />
              </div>
            </div>
          )}

          {/* Visible playback error overlay only on genuine fatal error */}
          {!youtubeId && !useAudioElement && videoError && (
            <div
              role="alert"
              onClick={e => e.stopPropagation()}
              style={{
                position: "absolute",
                inset: 0,
                zIndex: 35,
                background: "rgba(0, 0, 0, 0.78)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 10,
                padding: "0 20px",
                textAlign: "center",
                color: "#fff"
              }}
            >
              <div style={{ fontSize: 13.5, fontWeight: 600, maxWidth: 300, lineHeight: 1.4 }}>
                {videoError}
              </div>
              <button
                type="button"
                onClick={() => {
                  setBufferingTimedOut(false);
                  retryVideoPlayback();
                }}
                style={{
                  background: "#ffffff",
                  border: "none",
                  color: "#0f0f0f",
                  borderRadius: 999,
                  padding: "8px 22px",
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: "pointer"
                }}
              >
                Retry
              </button>
            </div>
          )}

          {/* Double-tap seek ripples */}
          {!locked && seekFeedback?.side === "left" && (
            <div key={seekFeedback.id} className="yt-ripple left">
              <div className="yt-ripple-inner">
                <span className="yt-ripple-arrows">«</span>
                <span>{seekFeedback.seconds}s</span>
              </div>
            </div>
          )}
          {!locked && seekFeedback?.side === "right" && (
            <div key={seekFeedback.id} className="yt-ripple right">
              <div className="yt-ripple-inner">
                <span className="yt-ripple-arrows">»</span>
                <span>{seekFeedback.seconds}s</span>
              </div>
            </div>
          )}

          {/* Overlay thumbnail before playback starts (unmounts instantaneously on tap/play) */}
          {youtubeId && !isStarted && curtainVisible && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "#000",
                zIndex: 15,
                pointerEvents: "none"
              }}
            >
              {resolvedPoster && !posterFailed ? (
                <img
                  src={resolvedPoster}
                  alt=""
                  onLoad={e => {
                    const nw = e.currentTarget.naturalWidth;
                    if (posterFallback && (nw === 0 || nw === 120) && e.currentTarget.src !== posterFallback) {
                      e.currentTarget.src = posterFallback;
                    } else if ((nw === 0 || nw === 120) && !posterFallback) {
                      setPosterFailed(true);
                    }
                  }}
                  onError={e => {
                    if (posterFallback && e.currentTarget.src !== posterFallback) {
                      e.currentTarget.src = posterFallback;
                    } else {
                      setPosterFailed(true);
                    }
                  }}
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                    display: "block"
                  }}
                />
              ) : (
                <MivoThumbFallback title={title || "Video"} />
              )}
            </div>
          )}

          {/* Brief status toast (speed / quality / captions / loop / mute) */}
          {toastText && (
            <div
              style={{
                position: "absolute",
                top: 48,
                left: "50%",
                transform: "translateX(-50%)",
                background: "rgba(24, 24, 27, 0.9)",
                color: "#fff",
                fontSize: 12,
                fontWeight: 600,
                padding: "5px 12px",
                borderRadius: 999,
                border: "1px solid rgba(255,255,255,0.16)",
                zIndex: 32,
                pointerEvents: "none",
                whiteSpace: "nowrap"
              }}
            >
              {toastText}
            </div>
          )}

          {/* Center "आवाज़ चालू करें" overlay when autoplay with sound is blocked */}
          {autoplayBlocked && !playing && !locked && !isBuffering && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                zIndex: 35,
                background: "rgba(15, 10, 30, 0.35)",
                pointerEvents: "auto"
              }}
              onClick={handleTapToUnmutePlay}
            >
              <button
                type="button"
                onClick={handleTapToUnmutePlay}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 9,
                  background: "linear-gradient(135deg, #7C3AED 0%, #4F46E5 100%)",
                  color: "#ffffff",
                  border: "1px solid rgba(255,255,255,0.32)",
                  borderRadius: 999,
                  padding: "11px 20px",
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  boxShadow: "0 8px 24px rgba(109, 40, 217, 0.48)"
                }}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" />
                </svg>
                <span>आवाज़ चालू करें</span>
              </button>
            </div>
          )}

          {/* Non-blocking "आवाज़ चालू करें" pill when browser forced muted playback */}
          {needsUnmuteBtn && !autoplayBlocked && !locked && (
            <button
              type="button"
              onClick={handleTapToUnmutePlay}
              style={{
                position: "absolute",
                top: 12,
                left: 12,
                zIndex: 36,
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                background: "rgba(15, 10, 30, 0.82)",
                color: "#ffffff",
                border: "1px solid rgba(255,255,255,0.35)",
                borderRadius: 999,
                padding: "8px 14px",
                fontSize: 12.5,
                fontWeight: 700,
                cursor: "pointer",
                boxShadow: "0 4px 16px rgba(0,0,0,0.45)"
              }}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 5L6 9H2v6h4l5 4V5z" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              </svg>
              <span>आवाज़ चालू करें</span>
            </button>
          )}

          {/* Screen Lock Unlock Button */}
          {locked && showUnlockBtn && (
            <button
              type="button"
              onClick={unlockScreen}
              style={{
                position: "absolute",
                left: "50%",
                bottom: 18,
                transform: "translateX(-50%)",
                zIndex: 32,
                background: "rgba(24, 24, 27, 0.92)",
                border: "1px solid rgba(255,255,255,0.28)",
                color: "#fff",
                borderRadius: 999,
                padding: "8px 18px",
                fontSize: 13,
                fontWeight: 600,
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                cursor: "pointer"
              }}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="4" y="11" width="16" height="10" rx="2" />
                <path d="M8 11V7a4 4 0 0 1 7.6-1.7" />
              </svg>
              Unlock
            </button>
          )}

          {/* Authentic YouTube Mobile Overlay */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              background:
                youtubeId && (ytState === 2 || ytState === 3 || ytState === 0)
                  ? "transparent"
                  : "rgba(0, 0, 0, 0.4)",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              opacity: !effectiveAudioMode && overlayShown && !(youtubeId && curtainVisible && playing) ? 1 : 0,
              pointerEvents: !effectiveAudioMode && overlayShown && !(youtubeId && curtainVisible && playing) ? "auto" : "none",
              transition: "opacity 0.22s ease",
              zIndex: 18
            }}
          >
            {/* Top Bar: Back arrow (left), Autoplay toggle + 3-dots menu (top-right z-30) */}
            <div
              onClick={e => e.stopPropagation()}
              style={{
                position: "relative",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "10px 12px 0",
                zIndex: 30
              }}
            >
              <button
                type="button"
                onClick={handleBack}
                aria-label="Back"
                style={{ ...bareBtn, ...iconShadow, padding: 4 }}
              >
                <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 12H5" />
                  <path d="M12 19l-7-7 7-7" />
                </svg>
              </button>

              <div
                style={{
                  position: "absolute",
                  top: 12,
                  right: 12,
                  zIndex: 30,
                  display: "flex",
                  alignItems: "center",
                  gap: 12
                }}
              >
                {/* Audio Mode toggle (only audio plays, video hidden) */}
                {!isAudioFile && onToggleAudioOnly && (
                  <button
                    type="button"
                    aria-label={audioOnly ? "Switch to video mode" : "Switch to audio mode"}
                    title={audioOnly ? "Video Mode" : "Audio Mode"}
                    onClick={e => {
                      e.stopPropagation();
                      captureMediaPositionBeforeSwitch();
                      onToggleAudioOnly();
                      showToast(audioOnly ? "Video mode" : "Audio mode");
                    }}
                    style={{
                      background: audioOnly ? "rgba(124,58,237,0.85)" : "rgba(0,0,0,0.45)",
                      border: "1px solid rgba(255,255,255,0.28)",
                      color: "#fff",
                      borderRadius: 999,
                      padding: "3px 8px",
                      fontSize: 11.5,
                      fontWeight: 700,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      cursor: "pointer",
                      ...iconShadow
                    }}
                  >
                    <span aria-hidden="true">🎧</span>
                    <span>{audioOnly ? "Video" : "Audio"}</span>
                  </button>
                )}

                {/* YouTube-style Autoplay pill toggle */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={effectiveAutoplay}
                  aria-label="Toggle autoplay"
                  onClick={handleAutoplayToggle}
                  style={{
                    background: "transparent",
                    border: 0,
                    padding: 2,
                    display: "flex",
                    alignItems: "center",
                    cursor: "pointer",
                    ...iconShadow
                  }}
                >
                  <span
                    style={{
                      position: "relative",
                      width: 34,
                      height: 18,
                      borderRadius: 999,
                      background: effectiveAutoplay ? "rgba(255,255,255,0.45)" : "rgba(255,255,255,0.22)",
                      display: "block",
                      transition: "background 0.2s ease"
                    }}
                  >
                    <span
                      style={{
                        position: "absolute",
                        top: -1,
                        left: effectiveAutoplay ? 15 : -1,
                        width: 20,
                        height: 20,
                        borderRadius: "50%",
                        background: effectiveAutoplay ? "#fff" : "#9ca3af",
                        display: "grid",
                        placeItems: "center",
                        transition: "left 0.2s ease, background 0.2s ease",
                        boxShadow: "0 1px 3px rgba(0,0,0,0.5)"
                      }}
                    >
                      {effectiveAutoplay ? (
                        <svg viewBox="0 0 24 24" width="11" height="11" fill="#181818">
                          <path d="M8 5v14l11-7z" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" width="11" height="11" fill="#181818">
                          <rect x="6" y="5" width="4" height="14" rx="1" />
                          <rect x="14" y="5" width="4" height="14" rx="1" />
                        </svg>
                      )}
                    </span>
                  </span>
                </button>

                {/* Vertical 3-dots Settings Button */}
                <button
                  type="button"
                  onClick={openSettingsSheet}
                  aria-label="Player settings"
                  title="More options"
                  style={{
                    ...bareBtn,
                    ...iconShadow,
                    padding: 4,
                    width: 30,
                    height: 30
                  }}
                >
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                    <circle cx="12" cy="5" r="1.9" />
                    <circle cx="12" cy="12" r="1.9" />
                    <circle cx="12" cy="19" r="1.9" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Minimal 3-icon Center Controls (no bulky circle backgrounds) */}
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 36,
                pointerEvents: "none"
              }}
            >
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  seekBy("left", false);
                }}
                aria-label="Rewind 10 seconds"
                style={{ ...bareBtn, ...iconShadow, pointerEvents: "auto" }}
              >
                <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                  <path d="M3 3v5h5" />
                  <text x="12" y="15.2" textAnchor="middle" fill="currentColor" stroke="none" fontSize="7.5" fontWeight="700" fontFamily="system-ui, sans-serif">
                    10
                  </text>
                </svg>
              </button>

              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? "Pause" : "Play"}
                style={{
                  ...bareBtn,
                  width: 52,
                  height: 52,
                  borderRadius: "50%",
                  background: "rgba(15, 10, 30, 0.55)",
                  color: "#ffffff",
                  boxShadow: "0 4px 16px rgba(0, 0, 0, 0.38)",
                  visibility: isBuffering || (autoplayBlocked && !playing && !locked) ? "hidden" : "visible",
                  pointerEvents: isBuffering || (autoplayBlocked && !playing && !locked) ? "none" : "auto"
                }}
              >
                {playing ? (
                  <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor">
                    <rect x="6" y="4.5" width="4" height="15" rx="1.2" />
                    <rect x="14" y="4.5" width="4" height="15" rx="1.2" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" style={{ marginLeft: 2 }}>
                    <path d="M7 4.5v15l12.5-7.5z" />
                  </svg>
                )}
              </button>

              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  seekBy("right", false);
                }}
                aria-label="Forward 10 seconds"
                style={{ ...bareBtn, ...iconShadow, pointerEvents: "auto" }}
              >
                <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
                  <path d="M21 3v5h-5" />
                  <text x="12" y="15.2" textAnchor="middle" fill="currentColor" stroke="none" fontSize="7.5" fontWeight="700" fontFamily="system-ui, sans-serif">
                    10
                  </text>
                </svg>
              </button>
            </div>

            {/* Slim Bottom Control Bar */}
            <div
              onClick={e => e.stopPropagation()}
              style={{
                position: "relative",
                zIndex: 2,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: effectiveFullscreen
                  ? "0 12px calc(32px + env(safe-area-inset-bottom, 0px))"
                  : "0 12px 30px"
              }}
            >
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 500,
                  color: "#fff",
                  fontVariantNumeric: "tabular-nums",
                  textShadow: "0 1px 3px rgba(0,0,0,0.75)"
                }}
              >
                {fmtTime(currentTime)}
                <span style={{ color: "rgba(255,255,255,0.68)", fontWeight: 400 }}>
                  {" / "}
                  {fmtTime(duration)}
                </span>
              </span>

              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? "Unmute" : "Mute"}
                  style={{ ...bareBtn, ...iconShadow, padding: 4 }}
                >
                  {muted ? (
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M11 5L6 9H2v6h4l5 4V5z" />
                      <path d="M23 9l-6 6M17 9l6 6" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M11 5L6 9H2v6h4l5 4V5z" />
                      <path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" />
                    </svg>
                  )}
                </button>

                {effectiveFullscreen && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      const next = !(fillScreen || pinchScale !== null);
                      setFillScreen(next);
                      setPinchScale(null);
                      showToast(next ? "Zoomed to fill" : "Original fit");
                      if (isCurrentlyPlaying() && !settingsOpenRef.current) scheduleHide();
                    }}
                    aria-label={fillScreen || pinchScale !== null ? "Fit to screen" : "Zoom to fill screen"}
                    style={{
                      ...bareBtn,
                      ...iconShadow,
                      padding: "4px 8px",
                      borderRadius: 999,
                      background: fillScreen || pinchScale !== null ? "rgba(124, 58, 237, 0.78)" : "rgba(255,255,255,0.16)",
                      border: "1px solid rgba(255,255,255,0.28)",
                      fontSize: 11,
                      fontWeight: 700,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4
                    }}
                  >
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      {fillScreen || pinchScale !== null ? (
                        <>
                          <polyline points="4 14 10 14 10 20" />
                          <polyline points="20 10 14 10 14 4" />
                          <line x1="14" y1="10" x2="21" y2="3" />
                          <line x1="3" y1="21" x2="10" y2="14" />
                        </>
                      ) : (
                        <>
                          <polyline points="15 3 21 3 21 9" />
                          <polyline points="9 21 3 21 3 15" />
                          <line x1="21" y1="3" x2="14" y2="10" />
                          <line x1="3" y1="21" x2="10" y2="14" />
                        </>
                      )}
                    </svg>
                    <span>{fillScreen || pinchScale !== null ? "Fit" : "Fill"}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label={effectiveFullscreen ? "Exit fullscreen" : "Fullscreen"}
                  style={{ ...bareBtn, ...iconShadow, padding: 4 }}
                >
                  {effectiveFullscreen ? (
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Sleek 4px purple progress seekbar inset 12px from edges and lifted off bottom so thumb never clips */}
          <div
            onClick={e => e.stopPropagation()}
            style={{
              position: "absolute",
              left: 12,
              right: 12,
              bottom: effectiveFullscreen ? "calc(14px + env(safe-area-inset-bottom, 0px))" : 12,
              height: 4,
              borderRadius: 999,
              background: "rgba(255,255,255,0.28)",
              zIndex: 20,
              pointerEvents: "none"
            }}
          >
            <div
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                bottom: 0,
                borderRadius: 999,
                width: `${bufferedPct}%`,
                background: "rgba(255,255,255,0.45)"
              }}
            />
            <div
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                bottom: 0,
                borderRadius: 999,
                width: `${playedPct}%`,
                background: "#7C3AED"
              }}
            />
            {(overlayShown || isScrubbing) && (
              <div
                style={{
                  position: "absolute",
                  left: `${playedPct}%`,
                  top: "50%",
                  transform: "translate(-50%, -50%)",
                  width: isScrubbing ? 14 : 12,
                  height: isScrubbing ? 14 : 12,
                  borderRadius: "50%",
                  background: isScrubbing ? "#c4b5fd" : "#a78bfa",
                  boxShadow: "0 0 6px rgba(0,0,0,0.75)",
                  transition: "width 0.12s ease, height 0.12s ease"
                }}
              />
            )}
          </div>

          {/* Invisible 28px-tall range input centered on the track for effortless tap/drag scrubbing */}
          {duration > 0 && (
            <input
              type="range"
              min={0}
              max={duration}
              step={0.1}
              value={Math.min(currentTime, duration)}
              aria-label="Seek video"
              onClick={e => e.stopPropagation()}
              onTouchStart={e => {
                e.stopPropagation();
                scrubbingRef.current = true;
                setIsScrubbing(true);
                clearHideTimer();
                setControlsVisible(true);
              }}
              onTouchMove={e => e.stopPropagation()}
              onTouchEnd={e => {
                e.stopPropagation();
                scrubbingRef.current = false;
                setIsScrubbing(false);
                if (isCurrentlyPlaying()) scheduleHide();
              }}
              onTouchCancel={e => {
                e.stopPropagation();
                scrubbingRef.current = false;
                setIsScrubbing(false);
                if (isCurrentlyPlaying()) scheduleHide();
              }}
              onPointerDown={() => {
                scrubbingRef.current = true;
                setIsScrubbing(true);
                clearHideTimer();
                setControlsVisible(true);
              }}
              onPointerUp={() => {
                scrubbingRef.current = false;
                setIsScrubbing(false);
                if (isCurrentlyPlaying()) scheduleHide();
              }}
              onPointerCancel={() => {
                scrubbingRef.current = false;
                setIsScrubbing(false);
                if (isCurrentlyPlaying()) scheduleHide();
              }}
              onChange={handleSeekChange}
              style={{
                position: "absolute",
                left: 12,
                right: 12,
                bottom: effectiveFullscreen ? "calc(2px + env(safe-area-inset-bottom, 0px))" : 0,
                width: "calc(100% - 24px)",
                height: 28,
                margin: 0,
                opacity: 0,
                cursor: "pointer",
                zIndex: 21,
                touchAction: "none",
                pointerEvents: overlayShown ? "auto" : "none"
              }}
            />
          )}
            </>
          )}
        </div>

        {/* YouTube-style Dark Bottom Sheet Menu (#181818, rounded top corners, draggable handle) */}
        {settingsOpen && (
          <div
            onClick={closeSettingsSheet}
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(0, 0, 0, 0.58)",
              zIndex: 80,
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "center"
            }}
          >
            <div
              onClick={e => e.stopPropagation()}
              onTouchStart={handleSheetTouchStart}
              onTouchMove={handleSheetTouchMove}
              onTouchEnd={handleSheetTouchEnd}
              style={{
                width: "100%",
                maxWidth: 520,
                maxHeight: "76vh",
                overflowY: "auto",
                background: "#181818",
                borderRadius: "18px 18px 0 0",
                padding: "8px 0 calc(16px + env(safe-area-inset-bottom, 0px))",
                color: "#fff",
                boxShadow: "0 -8px 32px rgba(0,0,0,0.65)",
                transform: `translateY(${sheetDragY}px)`,
                transition: sheetDragStartRef.current === null ? "transform 0.2s ease" : "none"
              }}
            >
              {/* Draggable Handle Bar */}
              <div
                style={{
                  width: 40,
                  height: 4,
                  borderRadius: 999,
                  background: "rgba(255,255,255,0.32)",
                  margin: "4px auto 12px"
                }}
              />

              {sheetView === "main" && (
                <div>
                  {/* 1. Quality */}
                  <button
                    type="button"
                    onClick={() => setSheetView("quality")}
                    style={sheetRowStyle}
                  >
                    <span style={sheetIconStyle}>
                      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="3" />
                        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                      </svg>
                    </span>
                    <span style={sheetLabelStyle}>Quality</span>
                    <span style={sheetValueStyle}>{qualitySummary} ›</span>
                  </button>

                  {/* 2. Playback speed */}
                  <button
                    type="button"
                    onClick={() => setSheetView("speed")}
                    style={sheetRowStyle}
                  >
                    <span style={sheetIconStyle}>
                      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 7v5l3 2" />
                      </svg>
                    </span>
                    <span style={sheetLabelStyle}>Playback speed</span>
                    <span style={sheetValueStyle}>{speedSummary} ›</span>
                  </button>

                  {/* 3. Captions / Subtitles */}
                  <button
                    type="button"
                    onClick={toggleCaptions}
                    style={sheetRowStyle}
                  >
                    <span style={{ ...sheetIconStyle, fontSize: 12, fontWeight: 800, border: "1.5px solid #fff", borderRadius: 4, width: 22, height: 17 }}>
                      CC
                    </span>
                    <span style={sheetLabelStyle}>Captions / Subtitles</span>
                    <span style={{ ...sheetValueStyle, color: captionsOn ? "#a78bfa" : "#a1a1aa" }}>
                      {captionsOn ? "On" : "Off"}
                    </span>
                  </button>

                  {/* 4. Loop video */}
                  <button
                    type="button"
                    onClick={toggleLoop}
                    style={sheetRowStyle}
                  >
                    <span style={sheetIconStyle}>
                      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="17 1 21 5 17 9" />
                        <path d="M3 11V9a4 4 0 0 1 4-4h14" />
                        <polyline points="7 23 3 19 7 15" />
                        <path d="M21 13v2a4 4 0 0 1-4 4H3" />
                      </svg>
                    </span>
                    <span style={sheetLabelStyle}>Loop video</span>
                    <span style={{ ...sheetValueStyle, color: loopVideo ? "#a78bfa" : "#a1a1aa" }}>
                      {loopVideo ? "On" : "Off"}
                    </span>
                  </button>

                  {!isAudioFile && onToggleAudioOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        captureMediaPositionBeforeSwitch();
                        onToggleAudioOnly();
                        closeSettingsSheet();
                      }}
                      style={sheetRowStyle}
                    >
                      <span style={sheetIconStyle} aria-hidden="true">🎧</span>
                      <span style={sheetLabelStyle}>Audio Mode (audio only)</span>
                      <span style={{ ...sheetValueStyle, color: audioOnly ? "#a78bfa" : "#a1a1aa" }}>
                        {audioOnly ? "On" : "Off"}
                      </span>
                    </button>
                  )}

                  {onCycleRepeat && (
                    <button
                      type="button"
                      onClick={() => {
                        onCycleRepeat();
                        showToast(
                          repeatMode === "off"
                            ? "Repeat: All"
                            : repeatMode === "all"
                              ? "Repeat: One"
                              : "Repeat: Off"
                        );
                      }}
                      style={sheetRowStyle}
                    >
                      <span style={sheetIconStyle} aria-hidden="true">
                        {repeatMode === "one" ? "🔂" : "🔁"}
                      </span>
                      <span style={sheetLabelStyle}>Repeat</span>
                      <span style={{ ...sheetValueStyle, color: repeatMode !== "off" ? "#a78bfa" : "#a1a1aa" }}>
                        {repeatMode === "one" ? "One" : repeatMode === "all" ? "All" : "Off"}
                      </span>
                    </button>
                  )}

                  {onToggleShuffle && (
                    <button
                      type="button"
                      onClick={() => {
                        onToggleShuffle();
                        showToast(shuffle ? "Shuffle off" : "Shuffle on");
                      }}
                      style={sheetRowStyle}
                    >
                      <span style={sheetIconStyle} aria-hidden="true">🔀</span>
                      <span style={sheetLabelStyle}>Shuffle queue</span>
                      <span style={{ ...sheetValueStyle, color: shuffle ? "#a78bfa" : "#a1a1aa" }}>
                        {shuffle ? "On" : "Off"}
                      </span>
                    </button>
                  )}

                  {/* 5. Lock screen */}
                  <button
                    type="button"
                    onClick={lockScreen}
                    style={sheetRowStyle}
                  >
                    <span style={sheetIconStyle}>
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="4" y="11" width="16" height="10" rx="2" />
                        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                      </svg>
                    </span>
                    <span style={sheetLabelStyle}>Lock screen</span>
                    <span style={sheetValueStyle}>Tap to lock</span>
                  </button>

                  {/* 6. Audio / Mute */}
                  <button
                    type="button"
                    onClick={() => {
                      toggleMute();
                      closeSettingsSheet();
                    }}
                    style={sheetRowStyle}
                  >
                    <span style={sheetIconStyle}>
                      {muted ? (
                        <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 5L6 9H2v6h4l5 4V5z" />
                          <path d="M23 9l-6 6M17 9l6 6" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 5L6 9H2v6h4l5 4V5z" />
                          <path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" />
                        </svg>
                      )}
                    </span>
                    <span style={sheetLabelStyle}>Audio</span>
                    <span style={{ ...sheetValueStyle, color: muted ? "#f87171" : "#a78bfa" }}>
                      {muted ? "Muted" : "On"}
                    </span>
                  </button>
                </div>
              )}

              {sheetView === "quality" && (
                <div>
                  <button
                    type="button"
                    onClick={() => setSheetView("main")}
                    style={sheetHeaderStyle}
                  >
                    ‹ Quality
                  </button>
                  {PLAYER_QUALITY_OPTIONS.map(opt => {
                    const active = selectedQuality === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => applyQuality(opt)}
                        style={sheetRowStyle}
                      >
                        <span style={{ ...sheetIconStyle, color: "#a78bfa", fontWeight: 700 }}>
                          {active ? "✓" : ""}
                        </span>
                        <span style={{ ...sheetLabelStyle, color: active ? "#fff" : "#e4e4e7", fontWeight: active ? 700 : 400 }}>
                          {opt.id === "auto" && reportedYtQuality ? `Auto (${reportedYtQuality})` : opt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {sheetView === "speed" && (
                <div>
                  <button
                    type="button"
                    onClick={() => setSheetView("main")}
                    style={sheetHeaderStyle}
                  >
                    ‹ Playback speed
                  </button>
                  {PLAYER_SPEED_OPTIONS.map(opt => {
                    const active = playbackRate === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => applySpeed(opt.value, opt.label)}
                        style={sheetRowStyle}
                      >
                        <span style={{ ...sheetIconStyle, color: "#a78bfa", fontWeight: 700 }}>
                          {active ? "✓" : ""}
                        </span>
                        <span style={{ ...sheetLabelStyle, color: active ? "#fff" : "#e4e4e7", fontWeight: active ? 700 : 400 }}>
                          {opt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {ytDiagOpen && youtubeId && (() => {
          const iframe = ytIframeRef.current;
          const rect = iframe?.getBoundingClientRect?.();
          const fsEl =
            typeof document !== "undefined"
              ? document.fullscreenElement ||
                (document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement
              : null;
          const ori =
            typeof screen !== "undefined"
              ? (screen as Screen & { orientation?: { type?: string; angle?: number } }).orientation
              : undefined;
          const snapshot = {
            videoId: youtubeId,
            createCount: ytCreateCountRef.current,
            retrySeed: ytRetrySeed,
            state: ytDiagStateName(ytState),
            t: `${Math.round(currentTime * 10) / 10}s`,
            lastGoodT: `${Math.round(ytLastGoodTimeRef.current * 10) / 10}s`,
            dur: `${Math.round(duration)}s`,
            bufPct: `${Math.round(bufferedPct)}%`,
            quality: reportedYtQuality || "auto",
            ytError: ytError ? `${ytErrorCode}: ${ytError}` : "none",
            iframeConnected: Boolean(iframe?.isConnected),
            iframeSize: rect ? `${Math.round(rect.width)}x${Math.round(rect.height)}` : "none",
            online: typeof navigator !== "undefined" ? navigator.onLine : null,
            vis: typeof document !== "undefined" ? document.visibilityState : null,
            fullscreen: fsEl ? fsEl.tagName : "none",
            orientation: ori ? `${ori.type || ""} ${typeof ori.angle === "number" ? ori.angle : ""}`.trim() : "n/a",
            minimized,
            audioOnly
          };
          const diagEntries = getYtDiagEntries().slice().reverse();
          const reportText = formatYtDiagReport(snapshot);

          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="YouTube Diagnostic Log"
              onClick={() => setYtDiagOpen(false)}
              style={{
                position: "fixed",
                inset: 0,
                background: "rgba(0, 0, 0, 0.72)",
                zIndex: 10000,
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "center"
              }}
            >
              <div
                onClick={e => e.stopPropagation()}
                style={{
                  width: "100%",
                  maxWidth: 640,
                  maxHeight: "82vh",
                  background: "#121216",
                  color: "#f4f4f5",
                  borderRadius: "16px 16px 0 0",
                  borderTop: "1px solid rgba(255,255,255,0.14)",
                  display: "flex",
                  flexDirection: "column",
                  paddingBottom: "calc(12px + env(safe-area-inset-bottom, 0px))"
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "12px 14px",
                    borderBottom: "1px solid rgba(255,255,255,0.1)"
                  }}
                >
                  <strong style={{ fontSize: 14 }}>YouTube Log ({diagEntries.length})</strong>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(reportText);
                          setYtDiagCopied(true);
                          window.setTimeout(() => setYtDiagCopied(false), 2000);
                        } catch {
                          const ta = document.createElement("textarea");
                          ta.value = reportText;
                          ta.style.position = "fixed";
                          ta.style.opacity = "0";
                          document.body.appendChild(ta);
                          ta.select();
                          try {
                            document.execCommand("copy");
                            setYtDiagCopied(true);
                            window.setTimeout(() => setYtDiagCopied(false), 2000);
                          } catch {}
                          document.body.removeChild(ta);
                        }
                      }}
                      style={{
                        background: ytDiagCopied ? "#16a34a" : "#7c3aed",
                        color: "#fff",
                        border: 0,
                        borderRadius: 999,
                        padding: "5px 12px",
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: "pointer"
                      }}
                    >
                      {ytDiagCopied ? "Copied" : "Copy"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        clearYtDiag();
                        setYtDiagTick(n => n + 1);
                      }}
                      style={{
                        background: "rgba(255,255,255,0.12)",
                        color: "#fca5a5",
                        border: 0,
                        borderRadius: 999,
                        padding: "5px 10px",
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: "pointer"
                      }}
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setYtDiagOpen(false)}
                      style={{
                        background: "rgba(255,255,255,0.12)",
                        color: "#fff",
                        border: 0,
                        borderRadius: 999,
                        padding: "5px 10px",
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: "pointer"
                      }}
                    >
                      Close
                    </button>
                  </div>
                </div>
                <div
                  style={{
                    padding: "8px 14px",
                    fontSize: 11,
                    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                    color: "#c4b5fd",
                    background: "rgba(124,58,237,0.12)",
                    borderBottom: "1px solid rgba(255,255,255,0.08)",
                    lineHeight: 1.5,
                    userSelect: "text",
                    WebkitUserSelect: "text"
                  }}
                >
                  {`id=${snapshot.videoId} creates=${snapshot.createCount} state=${snapshot.state} t=${snapshot.t}/${snapshot.dur} buf=${snapshot.bufPct} qual=${snapshot.quality} err=${snapshot.ytError} iframe=${snapshot.iframeConnected ? snapshot.iframeSize : "DETACHED"} online=${snapshot.online} vis=${snapshot.vis} fs=${snapshot.fullscreen} ori=${snapshot.orientation}`}
                </div>
                <div
                  style={{
                    overflowY: "auto",
                    padding: "8px 14px",
                    fontSize: 11,
                    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                    lineHeight: 1.5,
                    userSelect: "text",
                    WebkitUserSelect: "text",
                    flex: 1
                  }}
                >
                  {diagEntries.length === 0 ? (
                    <div style={{ color: "#a1a1aa", padding: "12px 0" }}>No events logged yet.</div>
                  ) : (
                    diagEntries.map((entry, idx) => {
                      const isAlert =
                        entry.event.includes("error") ||
                        entry.event.includes("Error") ||
                        entry.event.includes("stuck") ||
                        entry.event.includes("disconnect") ||
                        entry.event.includes("zero_size") ||
                        entry.event.includes("reset_to_zero") ||
                        entry.event.includes("offline") ||
                        entry.event.includes("src_changed") ||
                        entry.event.includes("destroy") ||
                        entry.event.includes("sw_controllerchange");
                      return (
                        <div
                          key={`${entry.epochMs}-${idx}`}
                          style={{
                            padding: "4px 0",
                            borderBottom: "1px solid rgba(255,255,255,0.06)",
                            color: isAlert ? "#fca5a5" : "#e4e4e7",
                            wordBreak: "break-word"
                          }}
                        >
                          <span style={{ color: "#a1a1aa" }}>[{entry.ts}]</span>{" "}
                          <strong>{entry.event}</strong>
                          {entry.data
                            ? " " +
                              Object.entries(entry.data)
                                .filter(([, v]) => v !== undefined)
                                .map(([k, v]) => `${k}=${String(v)}`)
                                .join(" ")
                            : ""}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </>
    );
  }
);

const sheetRowStyle: React.CSSProperties = {
  width: "100%",
  background: "transparent",
  border: 0,
  color: "#fff",
  display: "flex",
  alignItems: "center",
  gap: 14,
  padding: "13px 20px",
  textAlign: "left",
  fontSize: 15,
  cursor: "pointer"
};

const sheetIconStyle: React.CSSProperties = {
  width: 24,
  height: 24,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  color: "#e4e4e7"
};

const sheetLabelStyle: React.CSSProperties = {
  flex: 1,
  fontSize: 15,
  color: "#f4f4f5"
};

const sheetValueStyle: React.CSSProperties = {
  fontSize: 13,
  color: "#a1a1aa",
  flexShrink: 0
};

const sheetHeaderStyle: React.CSSProperties = {
  width: "100%",
  background: "transparent",
  border: 0,
  borderBottom: "1px solid rgba(255,255,255,0.08)",
  color: "#fff",
  padding: "6px 20px 14px",
  marginBottom: 4,
  fontSize: 16,
  fontWeight: 600,
  textAlign: "left",
  cursor: "pointer"
};

VideoPlayer.displayName = "VideoPlayer";

export default VideoPlayer;
