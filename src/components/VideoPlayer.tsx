import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from "react";
import {
  extractYouTubeVideoId,
  getYouTubeEmbedUrl,
  getYouTubeThumbnailUrl,
  sendYouTubeCommand,
  subscribeYouTubeIframe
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

const iconShadow: React.CSSProperties = {
  filter: "drop-shadow(0 1px 4px rgba(0,0,0,0.7))"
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
      src,
      poster,
      title,
      channelName,
      autoPlay,
      minimized = false,
      onExpand,
      onClose,
      onEnded
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const ytIframeRef = useRef<HTMLIFrameElement>(null);
    const hideTimerRef = useRef<number | null>(null);
    const tapTimerRef = useRef<number | null>(null);
    const lastTapRef = useRef<{ time: number; side: "left" | "right" } | null>(null);
    const seekResetRef = useRef<number | null>(null);
    const seekAccumRef = useRef(0);
    const scrubbingRef = useRef(false);
    const userPausedRef = useRef(false);
    const ytPlayingRef = useRef(false);
    const ytTimeRef = useRef(0);
    const ytDurationRef = useRef(0);
    const ytTimersRef = useRef<number[]>([]);
    const onEndedRef = useRef(onEnded);

    useEffect(() => {
      onEndedRef.current = onEnded;
    }, [onEnded]);

    useImperativeHandle(ref, () => videoRef.current as HTMLVideoElement);

    const youtubeId = extractYouTubeVideoId(src);

    const [playing, setPlaying] = useState(false);
    const [muted, setMuted] = useState(false);
    const [buffering, setBuffering] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [bufferedEnd, setBufferedEnd] = useState(0);
    const [controlsVisible, setControlsVisible] = useState(true);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [seekFeedback, setSeekFeedback] = useState<SeekFeedback>(null);
    const [ytState, setYtState] = useState<number>(-1);
    const [curtainVisible, setCurtainVisible] = useState<boolean>(Boolean(youtubeId));
    const curtainTimerRef = useRef<number | null>(null);
    const curtainActiveForPlayRef = useRef(false);

    const clearCurtainTimer = useCallback(() => {
      if (curtainTimerRef.current !== null) {
        window.clearTimeout(curtainTimerRef.current);
        curtainTimerRef.current = null;
      }
    }, []);

    const startFourSecondCurtain = useCallback(() => {
      clearCurtainTimer();
      setCurtainVisible(true);
      curtainActiveForPlayRef.current = true;
      curtainTimerRef.current = window.setTimeout(() => {
        setCurtainVisible(false);
        curtainTimerRef.current = null;
      }, 4000);
    }, [clearCurtainTimer]);

    const clearHideTimer = useCallback(() => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    }, []);

    const isCurrentlyPlaying = useCallback(() => {
      if (youtubeId) return ytPlayingRef.current;
      return Boolean(videoRef.current && !videoRef.current.paused);
    }, [youtubeId]);

    const scheduleHide = useCallback(() => {
      clearHideTimer();
      hideTimerRef.current = window.setTimeout(() => {
        if (isCurrentlyPlaying() && !scrubbingRef.current) {
          setControlsVisible(false);
        }
      }, 2500);
    }, [clearHideTimer, isCurrentlyPlaying]);

    // Reset state whenever source changes
    useEffect(() => {
      userPausedRef.current = false;
      ytPlayingRef.current = false;
      ytTimeRef.current = 0;
      ytDurationRef.current = 0;
      setBuffering(Boolean(autoPlay && !youtubeId));
      setPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      setBufferedEnd(0);
      setControlsVisible(true);
      setSeekFeedback(null);
      setYtState(-1);
      clearCurtainTimer();
      curtainActiveForPlayRef.current = false;
      setCurtainVisible(Boolean(youtubeId));
      clearHideTimer();
    }, [src, youtubeId, autoPlay, clearHideTimer, clearCurtainTimer]);

    useEffect(() => {
      const v = videoRef.current;
      if (v) v.muted = muted;
    }, [muted, src]);

    useEffect(() => {
      const v = videoRef.current;
      if (v && autoPlay && !youtubeId) {
        v.play().catch(() => {});
      }
    }, [src, autoPlay, youtubeId]);

    // Track fullscreen state
    useEffect(() => {
      const onFsChange = () => {
        const fsEl =
          document.fullscreenElement ||
          (document as unknown as { webkitFullscreenElement?: Element })
            .webkitFullscreenElement;
        setIsFullscreen(Boolean(fsEl));
      };
      document.addEventListener("fullscreenchange", onFsChange);
      document.addEventListener("webkitfullscreenchange", onFsChange);
      return () => {
        document.removeEventListener("fullscreenchange", onFsChange);
        document.removeEventListener("webkitfullscreenchange", onFsChange);
      };
    }, []);

    // YouTube IFrame postMessage listener
    useEffect(() => {
      if (!youtubeId || minimized) return;
      const onMessage = (event: MessageEvent) => {
        const iframe = ytIframeRef.current;
        if (!iframe || event.source !== iframe.contentWindow) return;

        let payload: unknown = event.data;
        if (typeof payload === "string") {
          try {
            payload = JSON.parse(payload);
          } catch {
            return;
          }
        }
        if (!payload || typeof payload !== "object") return;
        const msg = payload as {
          event?: string;
          info?: {
            currentTime?: number;
            duration?: number;
            playerState?: number;
            videoLoadedFraction?: number;
          };
        };

        if (msg.event === "onReady") {
          subscribeYouTubeIframe(iframe);
          if (!muted) {
            sendYouTubeCommand(iframe, "unMute");
            sendYouTubeCommand(iframe, "setVolume", [100]);
          }
          if (autoPlay) {
            sendYouTubeCommand(iframe, "playVideo");
          }
        }

        const info = msg.info;
        if (!info || typeof info !== "object") return;

        if (typeof info.duration === "number" && Number.isFinite(info.duration) && info.duration > 0) {
          ytDurationRef.current = info.duration;
          setDuration(info.duration);
        }

        if (
          typeof info.currentTime === "number" &&
          Number.isFinite(info.currentTime) &&
          !scrubbingRef.current
        ) {
          ytTimeRef.current = info.currentTime;
          setCurrentTime(info.currentTime);
        }

        if (
          typeof info.videoLoadedFraction === "number" &&
          Number.isFinite(info.videoLoadedFraction) &&
          ytDurationRef.current > 0
        ) {
          setBufferedEnd(info.videoLoadedFraction * ytDurationRef.current);
        }

        if (typeof info.playerState === "number") {
          setYtState(info.playerState);
          if (info.playerState === 1) {
            setBuffering(false);
            ytPlayingRef.current = true;
            setPlaying(true);
            if (!curtainActiveForPlayRef.current) {
              startFourSecondCurtain();
            }
            scheduleHide();
          } else if (info.playerState === 2) {
            setBuffering(false);
            ytPlayingRef.current = false;
            setPlaying(false);
            clearHideTimer();
            setControlsVisible(true);
          } else if (info.playerState === 3) {
            setBuffering(true);
          } else if (info.playerState === 0) {
            setBuffering(false);
            ytPlayingRef.current = false;
            setPlaying(false);
            curtainActiveForPlayRef.current = false;
            clearHideTimer();
            setControlsVisible(true);
            onEndedRef.current?.();
          }
        }
      };

      window.addEventListener("message", onMessage);
      return () => {
        window.removeEventListener("message", onMessage);
        ytTimersRef.current.forEach(id => window.clearTimeout(id));
        ytTimersRef.current = [];
      };
    }, [youtubeId, minimized, autoPlay, muted, scheduleHide, clearHideTimer, startFourSecondCurtain]);

    // Clean up timers on unmount
    useEffect(() => {
      return () => {
        clearHideTimer();
        clearCurtainTimer();
        if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
        if (seekResetRef.current !== null) window.clearTimeout(seekResetRef.current);
        ytTimersRef.current.forEach(id => window.clearTimeout(id));
        ytTimersRef.current = [];
      };
    }, [clearHideTimer, clearCurtainTimer]);

    const handleYouTubeLoad = useCallback(() => {
      ytTimersRef.current.forEach(id => window.clearTimeout(id));
      ytTimersRef.current = [];
      const ping = () => subscribeYouTubeIframe(ytIframeRef.current);
      ping();
      [250, 800, 1600].forEach(delay => {
        ytTimersRef.current.push(window.setTimeout(ping, delay));
      });
    }, []);

    const togglePlay = useCallback(
      (e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        if (youtubeId) {
          const iframe = ytIframeRef.current;
          if (!iframe) return;
          if (ytPlayingRef.current) {
            sendYouTubeCommand(iframe, "pauseVideo");
            ytPlayingRef.current = false;
            setPlaying(false);
            clearHideTimer();
            setControlsVisible(true);
          } else {
            sendYouTubeCommand(iframe, "playVideo");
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
          v.play().catch(() => {});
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

    const toggleMute = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        setMuted(prev => {
          const next = !prev;
          if (youtubeId) {
            sendYouTubeCommand(ytIframeRef.current, next ? "mute" : "unMute");
          } else if (videoRef.current) {
            videoRef.current.muted = next;
          }
          return next;
        });
        if (isCurrentlyPlaying()) scheduleHide();
      },
      [youtubeId, isCurrentlyPlaying, scheduleHide]
    );

    const seekBy = useCallback(
      (side: "left" | "right", showRipple = true) => {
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

    const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (minimized) {
        onExpand?.();
        return;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const isLeft = x < rect.width * 0.35;
      const isRight = x > rect.width * 0.65;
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
      if (!container) return;

      try {
        if (doc.fullscreenElement || doc.webkitFullscreenElement) {
          if (doc.exitFullscreen) await doc.exitFullscreen();
          else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
        } else if (container.requestFullscreen) {
          await container.requestFullscreen();
        } else if (container.webkitRequestFullscreen) {
          await container.webkitRequestFullscreen();
        } else if (!youtubeId && videoRef.current) {
          const v = videoRef.current as HTMLVideoElement & {
            webkitEnterFullscreen?: () => void;
          };
          v.webkitEnterFullscreen?.();
        }
      } catch {
        // Fullscreen may be blocked by browser policy
      }
      if (isCurrentlyPlaying()) scheduleHide();
    };

    const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = Number(e.target.value);
      setCurrentTime(val);
      if (youtubeId) {
        ytTimeRef.current = val;
        sendYouTubeCommand(ytIframeRef.current, "seekTo", [val, true]);
      } else if (videoRef.current) {
        videoRef.current.currentTime = val;
      }
    };

    const playedPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
    const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
    const overlayShown = controlsVisible || !playing;

    if (minimized) {
      const thumb = poster || (youtubeId ? getYouTubeThumbnailUrl(youtubeId) : undefined);
      return (
        <div className="yt-mini-bar" onClick={() => onExpand?.()}>
          {youtubeId ? (
            <img
              src={thumb}
              alt={title || "Playing video"}
              className="yt-mini-video"
              style={{ objectFit: "cover" }}
            />
          ) : (
            <video
              key={src}
              ref={videoRef}
              src={src}
              poster={poster}
              playsInline
              muted={muted}
              autoPlay={autoPlay}
              className="yt-mini-video"
            />
          )}
          <div className="yt-mini-info">
            <div className="yt-mini-title">{title || "Playing video"}</div>
            {channelName && <div className="yt-mini-ch">{channelName}</div>}
          </div>
          <div className="yt-mini-actions" onClick={e => e.stopPropagation()}>
            {!youtubeId && (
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
            )}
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
            <div style={{ width: `${playedPct}%`, background: "#7C3AED" }} />
          </div>
        </div>
      );
    }

    return (
      <div
        ref={containerRef}
        className={`yt-player${isFullscreen ? " is-fs" : ""}`}
        style={{
          position: "relative",
          width: "100%",
          aspectRatio: isFullscreen ? undefined : "16 / 9",
          height: isFullscreen ? "100dvh" : undefined,
          background: "#000",
          overflow: "hidden",
          userSelect: "none",
          WebkitTapHighlightColor: "transparent"
        }}
        onClick={handleSurfaceClick}
      >
        {/* Media surface: YouTube embed (scaled 1.12 to crop native chrome) or direct <video> */}
        {youtubeId ? (
          <iframe
            key={youtubeId}
            ref={ytIframeRef}
            onLoad={handleYouTubeLoad}
            src={getYouTubeEmbedUrl(youtubeId, {
              autoplay: Boolean(autoPlay),
              muted: false,
              controls: false,
              enableJsApi: true
            })}
            title={title || "Video player"}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            style={{
              position: "absolute",
              top: "-60%",
              left: "-15%",
              width: "130%",
              height: "220%",
              border: 0,
              display: "block",
              background: "#000",
              pointerEvents: "none",
              zIndex: 1
            }}
          />
        ) : (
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
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              display: "block",
              background: "#000",
              objectFit: "contain"
            }}
            onLoadStart={() => setBuffering(true)}
            onWaiting={() => setBuffering(true)}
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
              scheduleHide();
            }}
            onPlay={() => {
              setPlaying(true);
              scheduleHide();
            }}
            onPause={() => {
              setBuffering(false);
              setPlaying(false);
              clearHideTimer();
              setControlsVisible(true);
            }}
            onError={() => setBuffering(false)}
            onLoadedMetadata={e => {
              setDuration(e.currentTarget.duration || 0);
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
        )}

        {/* Buffering spinner */}
        {buffering && (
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
                width: 34,
                height: 34,
                borderRadius: "50%",
                border: "2.5px solid rgba(124, 58, 237, 0.25)",
                borderTopColor: "#7C3AED",
                animation: "mivoSpin 0.8s linear infinite"
              }}
            />
          </div>
        )}

        {/* Double-tap seek ripples */}
        {seekFeedback?.side === "left" && (
          <div key={seekFeedback.id} className="yt-ripple left">
            <div className="yt-ripple-inner">
              <span className="yt-ripple-arrows">«</span>
              <span>{seekFeedback.seconds}s</span>
            </div>
          </div>
        )}
        {seekFeedback?.side === "right" && (
          <div key={seekFeedback.id} className="yt-ripple right">
            <div className="yt-ripple-inner">
              <span className="yt-ripple-arrows">»</span>
              <span>{seekFeedback.seconds}s</span>
            </div>
          </div>
        )}

        {/* Dark cover when paused, buffering, or ended so native YouTube UI never shows */}
        {youtubeId && (ytState === 2 || ytState === 3 || ytState === 0) && (
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              background: "rgba(0, 0, 0, 0.65)",
              zIndex: 12,
              pointerEvents: "none"
            }}
          />
        )}

        {/* Mandatory 4-second solid black loading curtain hiding YouTube initial title & watermark */}
        {youtubeId && (
          <div
            aria-hidden={!curtainVisible}
            style={{
              position: "absolute",
              inset: 0,
              background: "#000",
              zIndex: 15,
              display: "grid",
              placeItems: "center",
              opacity: curtainVisible ? 1 : 0,
              pointerEvents: "none",
              transition: "opacity 0.35s ease"
            }}
          >
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: "50%",
                border: "3px solid rgba(124, 58, 237, 0.28)",
                borderTopColor: "#7C3AED",
                animation: "mivoSpin 0.8s linear infinite"
              }}
            />
          </div>
        )}

        {/* Minimalist YouTube mobile overlay (fades in bg-black/40, auto-hides after 2.5s) */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: youtubeId && (ytState === 2 || ytState === 3 || ytState === 0) ? "transparent" : "rgba(0, 0, 0, 0.4)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "flex-end",
            opacity: overlayShown && !(youtubeId && curtainVisible && playing) ? 1 : 0,
            pointerEvents: overlayShown && !(youtubeId && curtainVisible && playing) ? "auto" : "none",
            transition: "opacity 0.22s ease",
            zIndex: 18
          }}
        >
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
              style={{ ...bareBtn, ...iconShadow, pointerEvents: "auto", padding: 8 }}
            >
              {playing ? (
                <svg viewBox="0 0 24 24" width="36" height="36" fill="currentColor">
                  <rect x="6" y="4" width="4" height="16" rx="1.2" />
                  <rect x="14" y="4" width="4" height="16" rx="1.2" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="36" height="36" fill="currentColor">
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
              padding: "0 10px 8px"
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

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                style={{ ...bareBtn, ...iconShadow, padding: 4 }}
              >
                {isFullscreen ? (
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

        {/* Thin sleek 2px purple progress seekbar flush along the very bottom border */}
        <div
          onClick={e => e.stopPropagation()}
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: 2,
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
              width: `${playedPct}%`,
              background: "#7C3AED"
            }}
          />
          {overlayShown && (
            <div
              style={{
                position: "absolute",
                left: `${playedPct}%`,
                top: "50%",
                transform: "translate(-50%, -50%)",
                width: 9,
                height: 9,
                borderRadius: "50%",
                background: "#a78bfa",
                boxShadow: "0 0 4px rgba(0,0,0,0.6)"
              }}
            />
          )}
        </div>

        {/* Invisible tall range input along bottom edge for effortless tap/drag scrubbing */}
        {duration > 0 && (
          <input
            type="range"
            min={0}
            max={duration}
            step={0.1}
            value={Math.min(currentTime, duration)}
            aria-label="Seek video"
            onClick={e => e.stopPropagation()}
            onPointerDown={() => {
              scrubbingRef.current = true;
              clearHideTimer();
              setControlsVisible(true);
            }}
            onPointerUp={() => {
              scrubbingRef.current = false;
              if (isCurrentlyPlaying()) scheduleHide();
            }}
            onPointerCancel={() => {
              scrubbingRef.current = false;
              if (isCurrentlyPlaying()) scheduleHide();
            }}
            onChange={handleSeekChange}
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              width: "100%",
              height: 18,
              margin: 0,
              opacity: 0,
              cursor: "pointer",
              zIndex: 21,
              pointerEvents: overlayShown ? "auto" : "none"
            }}
          />
        )}
      </div>
    );
  }
);

VideoPlayer.displayName = "VideoPlayer";

export default VideoPlayer;
