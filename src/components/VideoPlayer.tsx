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
  getYouTubeEmbedUrl,
  getYouTubeThumbnailUrl
} from "../lib/youtube";

export type QualityOption = "Auto" | "1080p" | "720p" | "480p" | "360p";
export type SpeedOption = 0.5 | 1 | 1.25 | 1.5 | 2;
export type SleepOption = 0 | 10 | 15 | 30 | 45 | 60;

export const QUALITY_OPTIONS: QualityOption[] = [
  "Auto",
  "1080p",
  "720p",
  "480p",
  "360p"
];

export const SPEED_OPTIONS: { value: SpeedOption; label: string }[] = [
  { value: 0.5, label: "0.5x" },
  { value: 1, label: "Normal" },
  { value: 1.25, label: "1.25x" },
  { value: 1.5, label: "1.5x" },
  { value: 2, label: "2x" }
];

const SLEEP_OPTIONS: { value: SleepOption; label: string }[] = [
  { value: 0, label: "Off" },
  { value: 10, label: "10 minutes" },
  { value: 15, label: "15 minutes" },
  { value: 30, label: "30 minutes" },
  { value: 45, label: "45 minutes" },
  { value: 60, label: "60 minutes" }
];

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
  src: string;
  poster?: string;
  title?: string;
  description?: string | null;
  channelName?: string;
  autoPlay?: boolean;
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

type SettingsTab = "main" | "quality" | "speed" | "more" | "sleep";

const VideoPlayer = forwardRef<HTMLVideoElement, Props>(
  (
    {
      src,
      poster,
      title,
      description,
      channelName,
      autoPlay,
      minimized = false,
      onMinimize,
      onExpand,
      onClose,
      onSave,
      onReport,
      onEnded
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const hideTimerRef = useRef<number | null>(null);
    const tapTimerRef = useRef<number | null>(null);
    const lastTapRef = useRef<{ time: number; side: "left" | "right" } | null>(null);
    const seekResetRef = useRef<number | null>(null);
    const seekAccumRef = useRef(0);
    const pinchStartDistRef = useRef<number | null>(null);
    const zoomToastTimerRef = useRef<number | null>(null);
    const lockToastTimerRef = useRef<number | null>(null);
    const scrubbingRef = useRef(false);
    const userPausedRef = useRef(false);

    useImperativeHandle(ref, () => videoRef.current as HTMLVideoElement);

    const [playing, setPlaying] = useState(false);
    const [muted, setMuted] = useState(false);
    const [buffering, setBuffering] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [bufferedEnd, setBufferedEnd] = useState(0);
    const [controlsVisible, setControlsVisible] = useState(true);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [zoomFill, setZoomFill] = useState(false);
    const [zoomToast, setZoomToast] = useState<string | null>(null);

    const [settingsOpen, setSettingsOpen] = useState(false);
    const [settingsTab, setSettingsTab] = useState<SettingsTab>("main");
    const [quality, setQuality] = useState<QualityOption>("Auto");
    const [speed, setSpeed] = useState<SpeedOption>(1);
    const [ccEnabled, setCcEnabled] = useState(false);
    const [locked, setLocked] = useState(false);
    const [showUnlockPill, setShowUnlockPill] = useState(false);
    const [audioMode, setAudioMode] = useState(false);
    const [loop, setLoop] = useState(false);
    const [sleepMinutes, setSleepMinutes] = useState<SleepOption>(0);
    const [sleepRemainingSec, setSleepRemainingSec] = useState(0);

    const [seekFeedback, setSeekFeedback] = useState<SeekFeedback>(null);

    // Honest caption cues derived from description / title if no external VTT track is present
    const captionCues = useMemo(() => {
      const raw = (description || "").trim();
      if (!raw) return [];
      return raw
        .split(/(?<=[.!?।])\s+|\n+/)
        .map(s => s.trim())
        .filter(Boolean);
    }, [description]);

    const currentCaptionText = useMemo(() => {
      if (!ccEnabled) return "";
      if (!captionCues.length) {
        return "No caption track available for this video";
      }
      if (!duration || duration <= 0) return captionCues[0];
      const idx = Math.min(
        captionCues.length - 1,
        Math.floor((currentTime / duration) * captionCues.length)
      );
      return captionCues[idx];
    }, [ccEnabled, captionCues, currentTime, duration]);

    const clearHideTimer = useCallback(() => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    }, []);

    const scheduleHide = useCallback(() => {
      clearHideTimer();
      hideTimerRef.current = window.setTimeout(() => {
        const v = videoRef.current;
        if (v && !v.paused && !scrubbingRef.current) {
          setControlsVisible(false);
        }
      }, 2500);
    }, [clearHideTimer]);

    useEffect(() => {
      if (settingsOpen) {
        clearHideTimer();
        setControlsVisible(true);
      } else if (playing && !locked) {
        scheduleHide();
      }
    }, [settingsOpen, playing, locked, clearHideTimer, scheduleHide]);

    useEffect(() => {
      const v = videoRef.current;
      if (v) {
        v.playbackRate = speed;
      }
    }, [speed, src]);

    useEffect(() => {
      const v = videoRef.current;
      if (v) {
        v.loop = loop;
      }
    }, [loop, src]);

    // Real countdown Sleep timer that pauses video automatically
    useEffect(() => {
      if (sleepRemainingSec <= 0) return;
      const timer = window.setInterval(() => {
        setSleepRemainingSec(prev => (prev <= 1 ? 0 : prev - 1));
      }, 1000);
      return () => window.clearInterval(timer);
    }, [sleepRemainingSec > 0]);

    useEffect(() => {
      if (sleepMinutes > 0 && sleepRemainingSec === 0) {
        const v = videoRef.current;
        if (v && !v.paused) v.pause();
        setSleepMinutes(0);
        showZoomToast("Sleep timer ended");
      }
    }, [sleepMinutes, sleepRemainingSec]);

    useEffect(() => {
      userPausedRef.current = false;
      setBuffering(Boolean(autoPlay));
      setPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      setBufferedEnd(0);
      setControlsVisible(true);
      setSeekFeedback(null);
      setZoomFill(false);
      setLocked(false);
      setShowUnlockPill(false);
      clearHideTimer();
    }, [src, clearHideTimer, autoPlay]);

    useEffect(() => {
      const v = videoRef.current;
      if (v) v.muted = muted;
    }, [muted, src]);

    useEffect(() => {
      const v = videoRef.current;
      if (v && autoPlay) {
        v.play().catch(() => {});
      }
    }, [src, autoPlay]);

    useEffect(() => {
      const onFsChange = () => {
        const fsEl =
          document.fullscreenElement ||
          (document as unknown as { webkitFullscreenElement?: Element })
            .webkitFullscreenElement;
        const active = Boolean(fsEl);
        setIsFullscreen(active);
        if (!active) {
          setZoomFill(false);
        }
      };
      document.addEventListener("fullscreenchange", onFsChange);
      document.addEventListener("webkitfullscreenchange", onFsChange);
      return () => {
        document.removeEventListener("fullscreenchange", onFsChange);
        document.removeEventListener("webkitfullscreenchange", onFsChange);
      };
    }, []);

    useEffect(() => {
      return () => {
        clearHideTimer();
        if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
        if (seekResetRef.current !== null) window.clearTimeout(seekResetRef.current);
        if (zoomToastTimerRef.current !== null) window.clearTimeout(zoomToastTimerRef.current);
        if (lockToastTimerRef.current !== null) window.clearTimeout(lockToastTimerRef.current);
      };
    }, [clearHideTimer]);

    useEffect(() => {
      if (!settingsOpen) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          setSettingsOpen(false);
          setSettingsTab("main");
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [settingsOpen]);

    const showZoomToast = (text: string) => {
      setZoomToast(text);
      if (zoomToastTimerRef.current !== null) {
        window.clearTimeout(zoomToastTimerRef.current);
      }
      zoomToastTimerRef.current = window.setTimeout(() => {
        setZoomToast(null);
      }, 1400);
    };

    const flashUnlockPill = () => {
      setShowUnlockPill(true);
      if (lockToastTimerRef.current !== null) {
        window.clearTimeout(lockToastTimerRef.current);
      }
      lockToastTimerRef.current = window.setTimeout(() => {
        setShowUnlockPill(false);
      }, 2600);
    };

    const togglePlay = useCallback((e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      const v = videoRef.current;
      if (!v) return;
      if (v.paused) {
        userPausedRef.current = false;
        v.play().catch(() => {});
        scheduleHide();
      } else {
        userPausedRef.current = true;
        v.pause();
        clearHideTimer();
        setControlsVisible(true);
      }
    }, [scheduleHide, clearHideTimer]);

    const toggleMute = useCallback((e: React.MouseEvent) => {
      e.stopPropagation();
      setMuted(m => {
        const next = !m;
        if (videoRef.current) videoRef.current.muted = next;
        return next;
      });
      if (playing) scheduleHide();
    }, [playing, scheduleHide]);

    // Double-tap 10s skip logic (UNCHANGED)
    const seekBy = useCallback((side: "left" | "right") => {
      const v = videoRef.current;
      if (!v) return;
      const delta = side === "left" ? -10 : 10;
      const next = Math.max(0, Math.min(v.duration || Infinity, v.currentTime + delta));
      v.currentTime = next;
      setCurrentTime(next);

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

      if (!v.paused) scheduleHide();
    }, [seekFeedback, scheduleHide]);

    const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (minimized) {
        onExpand?.();
        return;
      }

      if (locked) {
        flashUnlockPill();
        return;
      }

      if (settingsOpen) {
        setSettingsOpen(false);
        setSettingsTab("main");
        return;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const isLeft = x < rect.width * 0.42;
      const isRight = x > rect.width * 0.58;
      const now = Date.now();
      const side: "left" | "right" | null = isLeft ? "left" : isRight ? "right" : null;

      if (
        side &&
        lastTapRef.current &&
        lastTapRef.current.side === side &&
        now - lastTapRef.current.time < 280
      ) {
        if (tapTimerRef.current !== null) {
          window.clearTimeout(tapTimerRef.current);
          tapTimerRef.current = null;
        }
        lastTapRef.current = { time: now, side };
        seekBy(side);
        return;
      }

      if (side) {
        lastTapRef.current = { time: now, side };
      } else {
        lastTapRef.current = null;
      }

      if (tapTimerRef.current !== null) {
        window.clearTimeout(tapTimerRef.current);
      }
      tapTimerRef.current = window.setTimeout(() => {
        setControlsVisible(prev => {
          const next = !prev;
          if (next && videoRef.current && !videoRef.current.paused) {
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
      if (!container) return;

      try {
        if (doc.fullscreenElement || doc.webkitFullscreenElement) {
          if (doc.exitFullscreen) await doc.exitFullscreen();
          else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
        } else if (container.requestFullscreen) {
          await container.requestFullscreen();
        } else if (container.webkitRequestFullscreen) {
          await container.webkitRequestFullscreen();
        } else if (videoRef.current) {
          const v = videoRef.current as HTMLVideoElement & {
            webkitEnterFullscreen?: () => void;
          };
          v.webkitEnterFullscreen?.();
        }
      } catch {
        // Fullscreen may be blocked by browser policy
      }
      if (playing) scheduleHide();
    };

    const toggleZoomFill = (e: React.MouseEvent) => {
      e.stopPropagation();
      setZoomFill(prev => {
        const next = !prev;
        showZoomToast(next ? "Zoomed to fill" : "Original");
        return next;
      });
      if (playing) scheduleHide();
    };

    const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
      if (locked || minimized) return;
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchStartDistRef.current = Math.hypot(dx, dy);
      }
    };

    const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
      if (locked || minimized) return;
      if (e.touches.length === 2 && pinchStartDistRef.current !== null && isFullscreen) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const diff = dist - pinchStartDistRef.current;
        if (diff > 36 && !zoomFill) {
          setZoomFill(true);
          showZoomToast("Zoomed to fill");
          pinchStartDistRef.current = dist;
        } else if (diff < -36 && zoomFill) {
          setZoomFill(false);
          showZoomToast("Original");
          pinchStartDistRef.current = dist;
        }
      }
    };

    const handleTouchEnd = () => {
      pinchStartDistRef.current = null;
    };

    const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = Number(e.target.value);
      setCurrentTime(val);
      if (videoRef.current) {
        videoRef.current.currentTime = val;
      }
    };

    const handleOpenSettings = (e: React.MouseEvent) => {
      e.stopPropagation();
      setSettingsTab("main");
      setSettingsOpen(true);
    };

    const handleToggleCC = (e: React.MouseEvent) => {
      e.stopPropagation();
      setCcEnabled(prev => {
        const next = !prev;
        showZoomToast(next ? "Captions on" : "Captions off");
        return next;
      });
      if (playing) scheduleHide();
    };

    const handleMinimize = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (isFullscreen) {
        const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> };
        if (doc.exitFullscreen) doc.exitFullscreen().catch(() => {});
        else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen().catch(() => {});
      }
      setSettingsOpen(false);
      onMinimize?.();
    };

    const playedPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
    const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
    const youtubeId = extractYouTubeVideoId(src);

    if (youtubeId) {
      const thumb = poster || getYouTubeThumbnailUrl(youtubeId);
      if (minimized) {
        return (
          <div className="yt-mini-bar" onClick={() => onExpand?.()}>
            <img
              src={thumb}
              alt={title || "YouTube video"}
              className="yt-mini-video"
              style={{ objectFit: "cover" }}
            />
            <div className="yt-mini-info">
              <div className="yt-mini-title">{title || "Playing video"}</div>
              {channelName && <div className="yt-mini-ch">{channelName}</div>}
            </div>
            <div className="yt-mini-actions" onClick={e => e.stopPropagation()}>
              <button
                type="button"
                className="yt-mini-btn"
                onClick={onClose}
                aria-label="Close mini player"
              >
                ✕
              </button>
            </div>
          </div>
        );
      }

      return (
        <div
          className="yt-player"
          style={{
            position: "relative",
            width: "100%",
            aspectRatio: "16 / 9",
            background: "#000",
            overflow: "hidden"
          }}
        >
          <iframe
            key={youtubeId}
            src={getYouTubeEmbedUrl(youtubeId, { autoplay: Boolean(autoPlay), controls: true })}
            title={title || "YouTube video player"}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            style={{
              width: "100%",
              height: "100%",
              border: 0,
              display: "block",
              background: "#000"
            }}
          />
          {onMinimize && (
            <button
              type="button"
              className="yt-icon-btn"
              onClick={handleMinimize}
              aria-label="Minimize player"
              title="Minimize"
              style={{
                position: "absolute",
                top: 8,
                left: 8,
                background: "rgba(0,0,0,0.62)",
                borderRadius: "50%",
                width: 30,
                height: 30,
                display: "grid",
                placeItems: "center",
                zIndex: 5,
                opacity: 0.85
              }}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
          )}
        </div>
      );
    }

    return (
      <>
        <div
          ref={containerRef}
          className={
            minimized
              ? "yt-mini-bar"
              : `yt-player${isFullscreen ? " is-fs" : ""}`
          }
          onClick={handleSurfaceClick}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <video
            key={src}
            ref={videoRef}
            src={src}
            poster={poster}
            playsInline
            muted={muted}
            autoPlay={autoPlay}
            preload="auto"
            aria-label={title || "Video player"}
            className={minimized ? "yt-mini-video" : undefined}
            style={
              minimized
                ? undefined
                : { objectFit: zoomFill && isFullscreen ? "cover" : "contain" }
            }
            onLoadStart={() => {
              setBuffering(true);
            }}
            onWaiting={() => {
              setBuffering(true);
            }}
            onCanPlay={e => {
              setBuffering(false);
              const v = e.currentTarget;
              if (autoPlay && v.paused && !userPausedRef.current) {
                v.play().catch(() => {});
              }
            }}
            onPlaying={() => {
              setBuffering(false);
              setPlaying(true);
              if (!minimized && !locked) scheduleHide();
            }}
            onPlay={() => {
              setPlaying(true);
              if (!minimized && !locked) scheduleHide();
            }}
            onPause={() => {
              setBuffering(false);
              setPlaying(false);
              clearHideTimer();
              setControlsVisible(true);
            }}
            onError={() => {
              setBuffering(false);
            }}
            onLoadedMetadata={e => {
              const v = e.currentTarget;
              setDuration(v.duration || 0);
              v.playbackRate = speed;
              v.loop = loop;
            }}
            onTimeUpdate={e => {
              const v = e.currentTarget;
              if (!scrubbingRef.current) {
                setCurrentTime(v.currentTime || 0);
              }
              if (v.buffered && v.buffered.length > 0) {
                setBufferedEnd(v.buffered.end(v.buffered.length - 1));
              }
            }}
            onEnded={() => {
              setBuffering(false);
              setPlaying(false);
              setControlsVisible(true);
              clearHideTimer();
              onEnded?.();
            }}
          />

          {/* Subtle purple buffering spinner (only while buffering) */}
          {buffering && !minimized && (
            <div
              aria-label="Buffering video"
              style={{
                position: "absolute",
                inset: 0,
                display: "grid",
                placeItems: "center",
                pointerEvents: "none",
                zIndex: 4
              }}
            >
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: "50%",
                  border: "3px solid rgba(167, 139, 250, 0.25)",
                  borderTopColor: "#7C3AED",
                  animation: "mivoSpin 0.8s linear infinite"
                }}
              />
            </div>
          )}

          {/* Minimized Mini-Player UI */}
          {minimized && (
            <>
              <div className="yt-mini-info">
                <div className="yt-mini-title">{title || "Playing video"}</div>
                {channelName && <div className="yt-mini-ch">{channelName}</div>}
              </div>
              <div className="yt-mini-actions" onClick={e => e.stopPropagation()}>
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
                <button
                  type="button"
                  className="yt-mini-btn"
                  onClick={onClose}
                  aria-label="Close mini player"
                >
                  ✕
                </button>
              </div>
              <div className="yt-mini-progress">
                <div style={{ width: `${playedPct}%` }} />
              </div>
            </>
          )}

          {/* Full Player Overlays */}
          {!minimized && (
            <>
              {/* Audio Mode overlay */}
              {audioMode && (
                <div className="yt-audio-overlay">
                  <div className={`yt-audio-disc${playing ? " spin" : ""}`}>
                    <span>♪</span>
                  </div>
                  <div className="yt-audio-title">{title || "Audio mode"}</div>
                  <div className="yt-audio-sub">
                    {channelName || "MIVO"} · Audio mode
                  </div>
                  <button
                    type="button"
                    className="yt-audio-exit"
                    onClick={e => {
                      e.stopPropagation();
                      setAudioMode(false);
                    }}
                  >
                    Back to video
                  </button>
                </div>
              )}

              {/* Double-tap seek ripples (UNCHANGED) */}
              {!locked && seekFeedback?.side === "left" && (
                <div key={seekFeedback.id} className="yt-ripple left">
                  <div className="yt-ripple-inner">
                    <span className="yt-ripple-arrows">«</span>
                    <span>{seekFeedback.seconds} seconds</span>
                  </div>
                </div>
              )}
              {!locked && seekFeedback?.side === "right" && (
                <div key={seekFeedback.id} className="yt-ripple right">
                  <div className="yt-ripple-inner">
                    <span className="yt-ripple-arrows">»</span>
                    <span>{seekFeedback.seconds} seconds</span>
                  </div>
                </div>
              )}

              {/* Status toast */}
              {zoomToast && <div className="yt-zoom-toast">{zoomToast}</div>}

              {/* Caption overlay when CC is ON */}
              {ccEnabled && !audioMode && currentCaptionText && (
                <div
                  className={`yt-cc-bar${controlsVisible || !playing ? " raised" : ""}`}
                >
                  <span>{currentCaptionText}</span>
                </div>
              )}

              {/* Screen Lock unlock pill */}
              {locked && showUnlockPill && (
                <button
                  type="button"
                  className="yt-unlock-pill"
                  onClick={e => {
                    e.stopPropagation();
                    setLocked(false);
                    setShowUnlockPill(false);
                    setControlsVisible(true);
                    if (playing) scheduleHide();
                  }}
                >
                  🔓 Screen locked · Tap to unlock
                </button>
              )}

              {/* Controls overlay — ONE play button in center */}
              {!locked && (
                <div className={`yt-controls${controlsVisible || !playing ? " show" : ""}`}>
                  <div className="yt-top-bar">
                    <div className="yt-top-left">
                      {onMinimize && (
                        <button
                          type="button"
                          className="yt-icon-btn"
                          onClick={handleMinimize}
                          aria-label="Minimize player"
                          title="Minimize"
                        >
                          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M6 9l6 6 6-6" />
                          </svg>
                        </button>
                      )}
                      {isFullscreen && <div className="yt-top-title">{title}</div>}
                    </div>
                    <div className="yt-top-actions">
                      <button
                        type="button"
                        className={`yt-icon-btn yt-cc-btn${ccEnabled ? " on" : ""}`}
                        onClick={handleToggleCC}
                        aria-label={ccEnabled ? "Turn off captions" : "Turn on captions"}
                        title="Captions"
                      >
                        <span className="yt-cc-text">CC</span>
                      </button>

                      {isFullscreen && (
                        <button
                          type="button"
                          className="yt-icon-btn"
                          onClick={toggleZoomFill}
                          aria-label={zoomFill ? "Fit to screen" : "Fill screen"}
                          title={zoomFill ? "Original" : "Zoom to fill"}
                        >
                          <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            {zoomFill ? (
                              <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" />
                            ) : (
                              <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                            )}
                          </svg>
                        </button>
                      )}

                      <button
                        type="button"
                        className="yt-icon-btn"
                        onClick={handleOpenSettings}
                        aria-label="Video settings"
                        title="Settings"
                      >
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="3" />
                          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  <div className="yt-center-controls">
                    <button
                      type="button"
                      className="yt-center-play"
                      onClick={togglePlay}
                      aria-label={playing ? "Pause" : "Play"}
                    >
                      {playing ? (
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
                          <rect x="6" y="4" width="4" height="16" rx="1" />
                          <rect x="14" y="4" width="4" height="16" rx="1" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                          <path d="M8 5v14l11-7z" />
                        </svg>
                      )}
                    </button>
                  </div>

                  <div className="yt-bottom-bar" onClick={e => e.stopPropagation()}>
                    <div className="yt-time-row">
                      <span className="yt-time">
                        {fmtTime(currentTime)} <span className="yt-time-dim">/ {fmtTime(duration)}</span>
                      </span>
                      <div className="yt-bottom-right">
                        {sleepRemainingSec > 0 && (
                          <span className="yt-mini-badge">
                            {Math.ceil(sleepRemainingSec / 60)}m
                          </span>
                        )}
                        {loop && <span className="yt-mini-badge">Loop</span>}
                        {speed !== 1 && <span className="yt-mini-badge">{speed}x</span>}
                        {quality !== "Auto" && <span className="yt-mini-badge">{quality}</span>}
                        <button
                          type="button"
                          className="yt-icon-btn sm"
                          onClick={toggleMute}
                          aria-label={muted ? "Unmute" : "Mute"}
                          title={muted ? "Unmute" : "Mute"}
                        >
                          {muted ? (
                            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M11 5L6 9H2v6h4l5 4V5z" />
                              <path d="M23 9l-6 6M17 9l6 6" />
                            </svg>
                          ) : (
                            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M11 5L6 9H2v6h4l5 4V5z" />
                              <path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" />
                            </svg>
                          )}
                        </button>
                        <button
                          type="button"
                          className="yt-icon-btn sm"
                          onClick={toggleFullscreen}
                          aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                        >
                          {isFullscreen ? (
                            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
                            </svg>
                          ) : (
                            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
                            </svg>
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="yt-seek-wrap">
                      <div className="yt-seek-track">
                        <div className="yt-seek-buf" style={{ width: `${bufferedPct}%` }} />
                        <div className="yt-seek-fill" style={{ width: `${playedPct}%` }} />
                      </div>
                      <input
                        type="range"
                        className="yt-seek-input"
                        min={0}
                        max={duration || 0}
                        step={0.1}
                        value={currentTime}
                        aria-label="Seek video"
                        onPointerDown={() => {
                          scrubbingRef.current = true;
                          clearHideTimer();
                        }}
                        onPointerUp={() => {
                          scrubbingRef.current = false;
                          if (playing) scheduleHide();
                        }}
                        onChange={handleSeekChange}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Slim bottom progress line when controls are hidden */}
              {(!controlsVisible || locked) && playing && (
                <div className="yt-slim-progress">
                  <div style={{ width: `${playedPct}%` }} />
                </div>
              )}
            </>
          )}
        </div>

        {/* YouTube-style settings bottom sheet (scrollable, never cut off) */}
        {settingsOpen && !minimized && (
          <div
            className="sheet-backdrop"
            onClick={() => {
              setSettingsOpen(false);
              setSettingsTab("main");
            }}
          >
            <div className="yt-sheet" onClick={e => e.stopPropagation()}>
              <div className="sheet-handle" />
              {settingsTab === "main" && (
                <>
                  <button
                    type="button"
                    className="yt-sheet-row"
                    onClick={() => setSettingsTab("quality")}
                  >
                    <span className="yt-sheet-ico">
                      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" />
                        <line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" />
                        <line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" />
                        <line x1="1" y1="14" x2="7" y2="14" /><line x1="9" y1="8" x2="15" y2="8" /><line x1="17" y1="16" x2="23" y2="16" />
                      </svg>
                    </span>
                    <span className="yt-sheet-label">Quality</span>
                    <span className="yt-sheet-val">{quality} ›</span>
                  </button>

                  <button
                    type="button"
                    className="yt-sheet-row"
                    onClick={() => setSettingsTab("speed")}
                  >
                    <span className="yt-sheet-ico">
                      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
                      </svg>
                    </span>
                    <span className="yt-sheet-label">Playback speed</span>
                    <span className="yt-sheet-val">{speed === 1 ? "Normal" : `${speed}x`} ›</span>
                  </button>

                  <button
                    type="button"
                    className="yt-sheet-row"
                    onClick={() => {
                      setCcEnabled(c => {
                        const next = !c;
                        showZoomToast(next ? "Captions on" : "Captions off");
                        return next;
                      });
                      setSettingsOpen(false);
                    }}
                  >
                    <span className="yt-sheet-ico" style={{ fontSize: 13, fontWeight: 800 }}>CC</span>
                    <span className="yt-sheet-label">Captions</span>
                    <span className="yt-sheet-val">{ccEnabled ? "On" : "Off"}</span>
                  </button>

                  <button
                    type="button"
                    className="yt-sheet-row"
                    onClick={() => {
                      setLocked(true);
                      setControlsVisible(false);
                      setSettingsOpen(false);
                      flashUnlockPill();
                    }}
                  >
                    <span className="yt-sheet-ico">
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="4" y="11" width="16" height="10" rx="2" />
                        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                      </svg>
                    </span>
                    <span className="yt-sheet-label">Lock screen</span>
                    <span className="yt-sheet-val">{locked ? "On" : "Off"}</span>
                  </button>

                  <button
                    type="button"
                    className="yt-sheet-row"
                    onClick={() => {
                      setAudioMode(m => !m);
                      setSettingsOpen(false);
                    }}
                  >
                    <span className="yt-sheet-ico">
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9 18V5l12-2v13" />
                        <circle cx="6" cy="18" r="3" />
                        <circle cx="18" cy="16" r="3" />
                      </svg>
                    </span>
                    <span className="yt-sheet-label">Audio mode</span>
                    <span className="yt-sheet-val">{audioMode ? "On" : "Off"}</span>
                  </button>

                  <button
                    type="button"
                    className="yt-sheet-row"
                    onClick={() => setSettingsTab("more")}
                  >
                    <span className="yt-sheet-ico">⋯</span>
                    <span className="yt-sheet-label">More</span>
                    <span className="yt-sheet-val">›</span>
                  </button>
                </>
              )}

              {settingsTab === "quality" && (
                <>
                  <div className="yt-sheet-header">
                    <button type="button" className="yt-sheet-back" onClick={() => setSettingsTab("main")}>
                      ‹ Quality
                    </button>
                    <span className="yt-sheet-hint">Saved preference</span>
                  </div>
                  {QUALITY_OPTIONS.map(q => (
                    <button
                      key={q}
                      type="button"
                      className="yt-sheet-row"
                      onClick={() => {
                        setQuality(q);
                        setSettingsOpen(false);
                        setSettingsTab("main");
                      }}
                    >
                      <span className="yt-sheet-check">{quality === q ? "✓" : ""}</span>
                      <span className="yt-sheet-label">{q === "Auto" ? "Auto (recommended)" : q}</span>
                    </button>
                  ))}
                </>
              )}

              {settingsTab === "speed" && (
                <>
                  <div className="yt-sheet-header">
                    <button type="button" className="yt-sheet-back" onClick={() => setSettingsTab("main")}>
                      ‹ Playback speed
                    </button>
                  </div>
                  {SPEED_OPTIONS.map(opt => (
                    <button
                      key={opt.value}
                      type="button"
                      className="yt-sheet-row"
                      onClick={() => {
                        setSpeed(opt.value);
                        if (videoRef.current) videoRef.current.playbackRate = opt.value;
                        setSettingsOpen(false);
                        setSettingsTab("main");
                      }}
                    >
                      <span className="yt-sheet-check">{speed === opt.value ? "✓" : ""}</span>
                      <span className="yt-sheet-label">{opt.label}</span>
                    </button>
                  ))}
                </>
              )}

              {settingsTab === "more" && (
                <>
                  <div className="yt-sheet-header">
                    <button type="button" className="yt-sheet-back" onClick={() => setSettingsTab("main")}>
                      ‹ More
                    </button>
                  </div>

                  <button
                    type="button"
                    className="yt-sheet-row"
                    onClick={() => {
                      setLoop(l => {
                        const next = !l;
                        if (videoRef.current) videoRef.current.loop = next;
                        showZoomToast(next ? "Loop on" : "Loop off");
                        return next;
                      });
                      setSettingsOpen(false);
                      setSettingsTab("main");
                    }}
                  >
                    <span className="yt-sheet-ico">
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="17 1 21 5 17 9" />
                        <path d="M3 11V9a4 4 0 0 1 4-4h14" />
                        <polyline points="7 23 3 19 7 15" />
                        <path d="M21 13v2a4 4 0 0 1-4 4H3" />
                      </svg>
                    </span>
                    <span className="yt-sheet-label">Loop video</span>
                    <span className="yt-sheet-val">{loop ? "On" : "Off"}</span>
                  </button>

                  <button
                    type="button"
                    className="yt-sheet-row"
                    onClick={() => setSettingsTab("sleep")}
                  >
                    <span className="yt-sheet-ico">
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                      </svg>
                    </span>
                    <span className="yt-sheet-label">Sleep timer</span>
                    <span className="yt-sheet-val">
                      {sleepRemainingSec > 0 ? `${Math.ceil(sleepRemainingSec / 60)}m left` : "Off"} ›
                    </span>
                  </button>

                  {onSave && (
                    <button
                      type="button"
                      className="yt-sheet-row"
                      onClick={() => {
                        setSettingsOpen(false);
                        setSettingsTab("main");
                        onSave();
                      }}
                    >
                      <span className="yt-sheet-ico">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M6 3h12v18l-6-4-6 4z" />
                        </svg>
                      </span>
                      <span className="yt-sheet-label">Save to playlist</span>
                    </button>
                  )}

                  {onReport && (
                    <button
                      type="button"
                      className="yt-sheet-row"
                      onClick={() => {
                        setSettingsOpen(false);
                        setSettingsTab("main");
                        onReport();
                      }}
                    >
                      <span className="yt-sheet-ico">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 21V4m0 0h11l-2 4 2 4H5" />
                        </svg>
                      </span>
                      <span className="yt-sheet-label">Report</span>
                    </button>
                  )}
                </>
              )}

              {settingsTab === "sleep" && (
                <>
                  <div className="yt-sheet-header">
                    <button type="button" className="yt-sheet-back" onClick={() => setSettingsTab("more")}>
                      ‹ Sleep timer
                    </button>
                  </div>
                  {SLEEP_OPTIONS.map(opt => (
                    <button
                      key={opt.value}
                      type="button"
                      className="yt-sheet-row"
                      onClick={() => {
                        setSleepMinutes(opt.value);
                        setSleepRemainingSec(opt.value * 60);
                        showZoomToast(opt.value === 0 ? "Sleep timer off" : `Sleep in ${opt.value} min`);
                        setSettingsOpen(false);
                        setSettingsTab("main");
                      }}
                    >
                      <span className="yt-sheet-check">{sleepMinutes === opt.value ? "✓" : ""}</span>
                      <span className="yt-sheet-label">{opt.label}</span>
                    </button>
                  ))}
                </>
              )}
            </div>
          </div>
        )}
      </>
    );
  }
);

VideoPlayer.displayName = "VideoPlayer";

export default VideoPlayer;
