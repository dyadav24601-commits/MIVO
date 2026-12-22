import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from "react";

export type QualityOption = "Auto" | "1080p" | "720p" | "480p" | "360p";
export type SpeedOption = 0.5 | 1 | 1.25 | 1.5 | 2;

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
  onEnded?: () => void;
  onMinimize?: () => void;
};

type SeekFeedback = {
  side: "left" | "right";
  seconds: number;
  id: number;
} | null;

const VideoPlayer = forwardRef<HTMLVideoElement, Props>(
  ({ src, poster, title, onEnded, onMinimize }, ref) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const hideTimerRef = useRef<number | null>(null);
    const tapTimerRef = useRef<number | null>(null);
    const lastTapRef = useRef<{ time: number; side: "left" | "right" } | null>(null);
    const seekResetRef = useRef<number | null>(null);
    const seekAccumRef = useRef(0);
    const pinchStartDistRef = useRef<number | null>(null);
    const zoomToastTimerRef = useRef<number | null>(null);
    const scrubbingRef = useRef(false);

    useImperativeHandle(ref, () => videoRef.current as HTMLVideoElement);

    const [playing, setPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [bufferedEnd, setBufferedEnd] = useState(0);
    const [controlsVisible, setControlsVisible] = useState(true);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [zoomFill, setZoomFill] = useState(false);
    const [zoomToast, setZoomToast] = useState<string | null>(null);
    const [muted, setMuted] = useState(false);
    const [captionsOn, setCaptionsOn] = useState(false);

    const [settingsOpen, setSettingsOpen] = useState(false);
    const [settingsTab, setSettingsTab] = useState<"main" | "quality" | "speed">("main");
    const [quality, setQuality] = useState<QualityOption>("Auto");
    const [speed, setSpeed] = useState<SpeedOption>(1);

    const [seekFeedback, setSeekFeedback] = useState<SeekFeedback>(null);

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
      }, 3000);
    }, [clearHideTimer]);

    useEffect(() => {
      if (settingsOpen) {
        clearHideTimer();
        setControlsVisible(true);
      } else if (playing) {
        scheduleHide();
      }
    }, [settingsOpen, playing, clearHideTimer, scheduleHide]);

    useEffect(() => {
      const v = videoRef.current;
      if (v) {
        v.playbackRate = speed;
      }
    }, [speed, src]);

    useEffect(() => {
      setPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      setBufferedEnd(0);
      setControlsVisible(true);
      setSeekFeedback(null);
      setZoomFill(false);
      clearHideTimer();
    }, [src, clearHideTimer]);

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
      }, 1200);
    };

    const togglePlay = useCallback((e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      const v = videoRef.current;
      if (!v) return;
      if (v.paused) {
        v.play().catch(() => {});
        scheduleHide();
      } else {
        v.pause();
        clearHideTimer();
        setControlsVisible(true);
      }
    }, [scheduleHide, clearHideTimer]);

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
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchStartDistRef.current = Math.hypot(dx, dy);
      }
    };

    const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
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

    const toggleMute = (e: React.MouseEvent) => {
      e.stopPropagation();
      const v = videoRef.current;
      if (!v) return;
      v.muted = !v.muted;
      setMuted(v.muted);
      showZoomToast(v.muted ? "Muted" : "Sound on");
      if (playing) scheduleHide();
    };

    const toggleCaptions = (e: React.MouseEvent) => {
      e.stopPropagation();
      setCaptionsOn(prev => {
        const next = !prev;
        const v = videoRef.current;
        if (v && v.textTracks && v.textTracks.length > 0) {
          for (let i = 0; i < v.textTracks.length; i++) {
            v.textTracks[i].mode = next ? "showing" : "disabled";
          }
          showZoomToast(next ? "Captions on (CC)" : "Captions off");
        } else {
          showZoomToast(next ? "CC on (no track)" : "CC off");
        }
        return next;
      });
      if (playing) scheduleHide();
    };

    const handleMinimize = async (e: React.MouseEvent) => {
      e.stopPropagation();
      const doc = document as Document & {
        webkitFullscreenElement?: Element;
        webkitExitFullscreen?: () => Promise<void>;
      };
      try {
        if (doc.fullscreenElement || doc.webkitFullscreenElement) {
          if (doc.exitFullscreen) await doc.exitFullscreen();
          else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
          return;
        }
      } catch {
        // ignore fullscreen exit error
      }
      onMinimize?.();
    };

    const handleOpenSettings = (e: React.MouseEvent) => {
      e.stopPropagation();
      setSettingsTab("main");
      setSettingsOpen(true);
    };

    const playedPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
    const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;

    return (
      <>
        <div
          ref={containerRef}
          className={`yt-player${isFullscreen ? " is-fs" : ""}`}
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
            preload="metadata"
            aria-label={title || "Video player"}
            style={{ objectFit: zoomFill && isFullscreen ? "cover" : "contain" }}
            onPlay={() => {
              setPlaying(true);
              scheduleHide();
            }}
            onPause={() => {
              setPlaying(false);
              clearHideTimer();
              setControlsVisible(true);
            }}
            onLoadedMetadata={e => {
              const v = e.currentTarget;
              setDuration(v.duration || 0);
              v.playbackRate = speed;
              setMuted(v.muted);
            }}
            onVolumeChange={e => {
              setMuted(e.currentTarget.muted);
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
              setPlaying(false);
              setControlsVisible(true);
              clearHideTimer();
              onEnded?.();
            }}
          />

          {/* Double-tap seek ripples */}
          {seekFeedback?.side === "left" && (
            <div key={seekFeedback.id} className="yt-ripple left">
              <div className="yt-ripple-inner">
                <span className="yt-ripple-arrows">«</span>
                <span>{seekFeedback.seconds} seconds</span>
              </div>
            </div>
          )}
          {seekFeedback?.side === "right" && (
            <div key={seekFeedback.id} className="yt-ripple right">
              <div className="yt-ripple-inner">
                <span className="yt-ripple-arrows">»</span>
                <span>{seekFeedback.seconds} seconds</span>
              </div>
            </div>
          )}

          {/* Pinch-to-zoom toast */}
          {zoomToast && <div className="yt-zoom-toast">{zoomToast}</div>}

          {/* Controls overlay */}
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
                    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                )}
                <div className="yt-top-title">{isFullscreen ? title : ""}</div>
              </div>
              <div className="yt-top-actions">
                <button
                  type="button"
                  className={`yt-icon-btn yt-cc-btn${captionsOn ? " is-on" : ""}`}
                  onClick={toggleCaptions}
                  aria-label={captionsOn ? "Turn off captions" : "Turn on captions"}
                  title="Captions (CC)"
                >
                  <span className="yt-cc-box">CC</span>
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
                  <svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor">
                    <rect x="6" y="4" width="4" height="16" rx="1" />
                    <rect x="14" y="4" width="4" height="16" rx="1" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                )}
              </button>
            </div>

            <div className="yt-bottom-bar yt-bottom-flush" onClick={e => e.stopPropagation()}>
              <div className="yt-time-row">
                <span className="yt-time">
                  {fmtTime(currentTime)} <span className="yt-time-dim">/ {fmtTime(duration)}</span>
                </span>
                <div className="yt-bottom-right">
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
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M11 5L6 9H2v6h4l5 4V5z" />
                        <path d="M23 9l-6 6M17 9l6 6" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M11 5L6 9H2v6h4l5 4V5z" />
                        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                        <path d="M19 5a9 9 0 0 1 0 14" />
                      </svg>
                    )}
                  </button>
                  <button
                    type="button"
                    className="yt-icon-btn sm"
                    onClick={toggleFullscreen}
                    aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                    title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                  >
                    {isFullscreen ? (
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              <div className="yt-seek-wrap yt-seek-flush">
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

          {/* Slim bottom progress line when controls are hidden */}
          {!controlsVisible && playing && (
            <div className="yt-slim-progress">
              <div style={{ width: `${playedPct}%` }} />
            </div>
          )}
        </div>

        {/* YouTube-style settings bottom sheet */}
        {settingsOpen && (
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
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="4" y1="21" x2="4" y2="14" />
                        <line x1="4" y1="10" x2="4" y2="3" />
                        <line x1="12" y1="21" x2="12" y2="12" />
                        <line x1="12" y1="8" x2="12" y2="3" />
                        <line x1="20" y1="21" x2="20" y2="16" />
                        <line x1="20" y1="12" x2="20" y2="3" />
                        <line x1="1" y1="14" x2="7" y2="14" />
                        <line x1="9" y1="8" x2="15" y2="8" />
                        <line x1="17" y1="16" x2="23" y2="16" />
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
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 7v5l3 2" />
                      </svg>
                    </span>
                    <span className="yt-sheet-label">Playback speed</span>
                    <span className="yt-sheet-val">
                      {speed === 1 ? "Normal" : `${speed}x`} ›
                    </span>
                  </button>

                  {isFullscreen && (
                    <button
                      type="button"
                      className="yt-sheet-row"
                      onClick={() => {
                        setZoomFill(z => {
                          const next = !z;
                          showZoomToast(next ? "Zoomed to fill" : "Original");
                          return next;
                        });
                        setSettingsOpen(false);
                      }}
                    >
                      <span className="yt-sheet-ico">
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                        </svg>
                      </span>
                      <span className="yt-sheet-label">Zoom to fill screen</span>
                      <span className="yt-sheet-val">{zoomFill ? "On" : "Off"}</span>
                    </button>
                  )}
                </>
              )}

              {settingsTab === "quality" && (
                <>
                  <div className="yt-sheet-header">
                    <button
                      type="button"
                      className="yt-sheet-back"
                      onClick={() => setSettingsTab("main")}
                    >
                      ‹ Quality
                    </button>
                    <span className="yt-sheet-hint">Selected preference</span>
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
                      <span className="yt-sheet-label">
                        {q === "Auto" ? "Auto (recommended)" : q}
                      </span>
                    </button>
                  ))}
                </>
              )}

              {settingsTab === "speed" && (
                <>
                  <div className="yt-sheet-header">
                    <button
                      type="button"
                      className="yt-sheet-back"
                      onClick={() => setSettingsTab("main")}
                    >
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
            </div>
          </div>
        )}
      </>
    );
  }
);

VideoPlayer.displayName = "VideoPlayer";

export default VideoPlayer;
