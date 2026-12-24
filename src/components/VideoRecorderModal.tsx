import React, { useCallback, useEffect, useRef, useState } from "react";

type RecordMode = "short" | "long";
type TimerOption = 0 | 3 | 10;
type FacingMode = "user" | "environment";
type RecordState = "idle" | "countdown" | "recording" | "paused" | "preview";

type Props = {
  initialMode?: RecordMode;
  onUseVideo: (file: File, mode: RecordMode) => void;
  onClose: () => void;
};

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const isIOS =
    typeof navigator !== "undefined" &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

  // Prefer mp4 on iOS Safari; webm on Android Chrome / desktop
  const candidates = isIOS
    ? [
        "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
        "video/mp4",
        "video/webm;codecs=vp8,opus",
        "video/webm"
      ]
    : [
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm",
        "video/mp4"
      ];

  for (const mime of candidates) {
    if (
      typeof MediaRecorder.isTypeSupported === "function" &&
      MediaRecorder.isTypeSupported(mime)
    ) {
      return mime;
    }
  }
  return "";
}

function fmtSec(total: number): string {
  const s = Math.max(0, Math.floor(total));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export default function VideoRecorderModal({
  initialMode = "short",
  onUseVideo,
  onClose
}: Props) {
  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const countdownTimerRef = useRef<number | null>(null);
  const elapsedTimerRef = useRef<number | null>(null);
  const recordedUrlRef = useRef<string>("");

  const [mode, setMode] = useState<RecordMode>(initialMode);
  const [facing, setFacing] = useState<FacingMode>("user");
  const [micEnabled, setMicEnabled] = useState(true);
  const [timerSec, setTimerSec] = useState<TimerOption>(0);
  const [state, setState] = useState<RecordState>("idle");
  const [countdownLeft, setCountdownLeft] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState("");
  const [mimeUsed, setMimeUsed] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [cameraReady, setCameraReady] = useState(false);
  const [pauseSupported, setPauseSupported] = useState(true);
  const [hasMultipleCameras, setHasMultipleCameras] = useState(true);

  const maxDurationSec = mode === "short" ? 60 : 600;

  const stopTimers = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (elapsedTimerRef.current !== null) {
      window.clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
  }, []);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => {
        try {
          track.stop();
        } catch {}
      });
      streamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const revokeRecordedUrl = useCallback(() => {
    if (recordedUrlRef.current) {
      try {
        URL.revokeObjectURL(recordedUrlRef.current);
      } catch {}
      recordedUrlRef.current = "";
    }
    setRecordedUrl("");
  }, []);

  const startCamera = useCallback(
    async (targetFacing: FacingMode, targetMode: RecordMode, withMic: boolean) => {
      setErrorMsg("");
      setCameraReady(false);

      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setErrorMsg(
          "Camera recording is not supported in this browser. Please try Chrome on Android or Safari on iPhone over HTTPS."
        );
        return;
      }

      if (typeof MediaRecorder === "undefined") {
        setErrorMsg(
          "Video recording (MediaRecorder) is not available in this browser. You can still upload a video from your gallery."
        );
        return;
      }

      stopStream();

      const videoConstraints: MediaTrackConstraints =
        targetMode === "short"
          ? {
              facingMode: { ideal: targetFacing },
              width: { ideal: 720 },
              height: { ideal: 1280 }
            }
          : {
              facingMode: { ideal: targetFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 }
            };

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: withMic
        });
        streamRef.current = stream;
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          liveVideoRef.current.play().catch(() => {});
        }
        setCameraReady(true);

        if (navigator.mediaDevices.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
          const cams = devices.filter(d => d.kind === "videoinput");
          setHasMultipleCameras(cams.length !== 1);
        }
      } catch (err) {
        const name = err instanceof Error ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setErrorMsg(
            "Camera or microphone permission was denied. Please allow access in your browser settings and try again."
          );
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          setErrorMsg("No camera was found on this device.");
        } else if (name === "NotReadableError") {
          setErrorMsg(
            "Camera is currently in use by another app. Close the other app and try again."
          );
        } else {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Could not access camera. Please try again."
          );
        }
      }
    },
    [stopStream]
  );

  // Start camera when modal opens or settings change in idle state
  useEffect(() => {
    if (state !== "idle") return;
    startCamera(facing, mode, micEnabled);
  }, [facing, mode, micEnabled, state, startCamera]);

  // Cleanup everything on unmount
  useEffect(() => {
    return () => {
      stopTimers();
      try {
        if (recorderRef.current && recorderRef.current.state !== "inactive") {
          recorderRef.current.stop();
        }
      } catch {}
      stopStream();
      revokeRecordedUrl();
    };
  }, [stopTimers, stopStream, revokeRecordedUrl]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && state !== "recording" && state !== "paused") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, onClose]);

  const stopRecording = useCallback(() => {
    stopTimers();
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {}
    }
  }, [stopTimers]);

  const beginRecording = useCallback(() => {
    const stream = streamRef.current;
    if (!stream) {
      setErrorMsg("Camera stream is not ready yet.");
      setState("idle");
      return;
    }

    const mimeType = pickSupportedMimeType();
    chunksRef.current = [];
    setErrorMsg("");
    setElapsedSec(0);

    try {
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      setPauseSupported(
        typeof recorder.pause === "function" &&
          typeof recorder.resume === "function"
      );

      recorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onerror = () => {
        stopTimers();
        setErrorMsg("Recording failed. Please try again.");
        setState("idle");
      };

      recorder.onstop = () => {
        stopTimers();
        const actualMime =
          recorder.mimeType || mimeType || "video/webm";
        const blob = new Blob(chunksRef.current, { type: actualMime });
        chunksRef.current = [];

        if (blob.size === 0) {
          setErrorMsg("No video data was recorded. Please try again.");
          setState("idle");
          return;
        }

        revokeRecordedUrl();
        const url = URL.createObjectURL(blob);
        recordedUrlRef.current = url;
        setMimeUsed(actualMime);
        setRecordedBlob(blob);
        setRecordedUrl(url);
        stopStream();
        setState("preview");
      };

      recorderRef.current = recorder;
      recorder.start(250);
      setState("recording");

      elapsedTimerRef.current = window.setInterval(() => {
        setElapsedSec(prev => {
          const next = prev + 1;
          if (next >= maxDurationSec) {
            window.setTimeout(() => stopRecording(), 0);
          }
          return next;
        });
      }, 1000);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Could not start recording on this browser."
      );
      setState("idle");
    }
  }, [maxDurationSec, revokeRecordedUrl, stopRecording, stopStream, stopTimers]);

  const handleRecordTap = () => {
    if (!cameraReady) return;
    if (timerSec === 0) {
      beginRecording();
      return;
    }
    setCountdownLeft(timerSec);
    setState("countdown");
    let remaining = timerSec;
    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        stopTimers();
        setCountdownLeft(0);
        beginRecording();
      } else {
        setCountdownLeft(remaining);
      }
    }, 1000);
  };

  const handleCancelCountdown = () => {
    stopTimers();
    setCountdownLeft(0);
    setState("idle");
  };

  const handlePauseResume = () => {
    const rec = recorderRef.current;
    if (!rec || !pauseSupported) return;
    try {
      if (rec.state === "recording") {
        rec.pause();
        if (elapsedTimerRef.current !== null) {
          window.clearInterval(elapsedTimerRef.current);
          elapsedTimerRef.current = null;
        }
        setState("paused");
      } else if (rec.state === "paused") {
        rec.resume();
        elapsedTimerRef.current = window.setInterval(() => {
          setElapsedSec(prev => {
            const next = prev + 1;
            if (next >= maxDurationSec) {
              window.setTimeout(() => stopRecording(), 0);
            }
            return next;
          });
        }, 1000);
        setState("recording");
      }
    } catch {
      setPauseSupported(false);
      setErrorMsg("Pause/Resume is not supported on this browser version.");
    }
  };

  const handleRetake = () => {
    revokeRecordedUrl();
    setRecordedBlob(null);
    setElapsedSec(0);
    setErrorMsg("");
    setState("idle");
  };

  const handleUseVideo = () => {
    if (!recordedBlob) return;
    if (recordedBlob.size > 20 * 1024 * 1024) {
      setErrorMsg(
        "Recorded video is larger than 20 MB. Please record a shorter clip or publish via a YouTube link."
      );
      return;
    }
    const isMp4 = mimeUsed.includes("mp4");
    const ext = isMp4 ? "mp4" : "webm";
    const fileName = `mivo-${mode}-${Date.now()}.${ext}`;
    const file = new File([recordedBlob], fileName, {
      type: isMp4 ? "video/mp4" : "video/webm"
    });
    stopStream();
    revokeRecordedUrl();
    onUseVideo(file, mode);
  };

  const handleSafeClose = () => {
    stopTimers();
    try {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
    } catch {}
    stopStream();
    revokeRecordedUrl();
    onClose();
  };

  const pillStyle = (active: boolean): React.CSSProperties => ({
    background: active ? "#8b5cf6" : "rgba(255,255,255,0.12)",
    color: "#fff",
    border: active ? "1px solid #c4b5fd" : "1px solid rgba(255,255,255,0.2)",
    borderRadius: 999,
    padding: "6px 12px",
    fontSize: 12.5,
    fontWeight: 700,
    cursor: "pointer"
  });

  const roundBtnStyle: React.CSSProperties = {
    width: 44,
    height: 44,
    borderRadius: "50%",
    background: "rgba(20,20,30,0.72)",
    color: "#fff",
    border: "1px solid rgba(255,255,255,0.24)",
    display: "grid",
    placeItems: "center",
    cursor: "pointer"
  };

  const isShort = mode === "short";
  const progressPct = Math.min(100, (elapsedSec / maxDurationSec) * 100);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100,
        background: "#09090d",
        color: "#fff",
        display: "flex",
        flexDirection: "column",
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)"
      }}
      role="dialog"
      aria-label="Record Video"
    >
      {/* Top Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "10px 14px",
          gap: 10,
          zIndex: 5
        }}
      >
        <button
          type="button"
          onClick={handleSafeClose}
          aria-label="Close camera"
          style={roundBtnStyle}
        >
          ✕
        </button>

        {state === "recording" || state === "paused" ? (
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              background: "rgba(0,0,0,0.65)",
              border: "1px solid rgba(255,255,255,0.2)",
              borderRadius: 999,
              padding: "6px 14px",
              fontSize: 13.5,
              fontWeight: 700
            }}
          >
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: "50%",
                background: state === "recording" ? "#ef4444" : "#f59e0b"
              }}
            />
            <span>
              {state === "paused" ? "PAUSED" : "REC"} · {fmtSec(elapsedSec)}
              {isShort ? " / 01:00" : ""}
            </span>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              disabled={state !== "idle"}
              onClick={() => setMode("short")}
              style={pillStyle(isShort)}
            >
              Short 9:16
            </button>
            <button
              type="button"
              disabled={state !== "idle"}
              onClick={() => setMode("long")}
              style={pillStyle(!isShort)}
            >
              Video 16:9
            </button>
          </div>
        )}

        <button
          type="button"
          aria-label={micEnabled ? "Mute microphone" : "Unmute microphone"}
          disabled={state === "recording" || state === "paused" || state === "preview"}
          onClick={() => setMicEnabled(m => !m)}
          style={{
            ...roundBtnStyle,
            opacity:
              state === "recording" || state === "paused" || state === "preview"
                ? 0.45
                : 1
          }}
        >
          {micEnabled ? (
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="23" />
              <line x1="8" y1="23" x2="16" y2="23" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#fca5a5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="1" y1="1" x2="23" y2="23" />
              <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
              <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
              <line x1="12" y1="19" x2="12" y2="23" />
              <line x1="8" y1="23" x2="16" y2="23" />
            </svg>
          )}
        </button>
      </div>

      {/* Progress line while recording */}
      {(state === "recording" || state === "paused") && (
        <div
          style={{
            height: 4,
            width: "100%",
            background: "rgba(255,255,255,0.14)"
          }}
        >
          <div
            style={{
              height: "100%",
              width: `${progressPct}%`,
              background: "linear-gradient(90deg, #ef4444, #a78bfa)",
              transition: "width 250ms linear"
            }}
          />
        </div>
      )}

      {/* Main Viewport */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "8px 12px",
          position: "relative"
        }}
      >
        {state === "preview" && recordedUrl ? (
          <video
            src={recordedUrl}
            controls
            playsInline
            style={{
              maxWidth: "100%",
              maxHeight: "100%",
              width: isShort ? "auto" : "100%",
              height: isShort ? "100%" : "auto",
              aspectRatio: isShort ? "9 / 16" : "16 / 9",
              borderRadius: 14,
              background: "#000",
              objectFit: "contain"
            }}
          />
        ) : (
          <div
            style={{
              position: "relative",
              width: isShort ? "auto" : "100%",
              height: isShort ? "100%" : "auto",
              maxWidth: "100%",
              maxHeight: "100%",
              aspectRatio: isShort ? "9 / 16" : "16 / 9",
              background: "#12121a",
              borderRadius: 14,
              overflow: "hidden",
              border: "1px solid #2e2e40",
              display: "flex",
              alignItems: "center",
              justifyContent: "center"
            }}
          >
            <video
              ref={liveVideoRef}
              autoPlay
              muted
              playsInline
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                transform: facing === "user" ? "scaleX(-1)" : "none"
              }}
            />

            {!cameraReady && !errorMsg && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "grid",
                  placeItems: "center",
                  background: "rgba(9,9,13,0.72)",
                  fontSize: 14,
                  color: "#d4d4d8"
                }}
              >
                Starting camera...
              </div>
            )}

            {state === "countdown" && countdownLeft > 0 && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "rgba(0,0,0,0.45)",
                  gap: 14
                }}
              >
                <div
                  style={{
                    fontSize: 82,
                    fontWeight: 800,
                    color: "#fff",
                    textShadow: "0 4px 20px rgba(139,92,246,0.9)"
                  }}
                >
                  {countdownLeft}
                </div>
                <button
                  type="button"
                  onClick={handleCancelCountdown}
                  style={pillStyle(false)}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Error banner */}
      {errorMsg && (
        <div
          style={{
            margin: "0 14px 8px",
            padding: "10px 12px",
            borderRadius: 10,
            background: "#3b1b22",
            border: "1px solid #ef4444",
            color: "#fecaca",
            fontSize: 12.5,
            lineHeight: 1.45,
            textAlign: "center"
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* Timer selector row (idle only) */}
      {state === "idle" && (
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            gap: 8,
            padding: "4px 14px 10px"
          }}
        >
          <span style={{ fontSize: 12, color: "#a1a1aa" }}>Timer:</span>
          {([0, 3, 10] as TimerOption[]).map(t => (
            <button
              key={t}
              type="button"
              onClick={() => setTimerSec(t)}
              style={pillStyle(timerSec === t)}
            >
              {t === 0 ? "Off" : `${t}s`}
            </button>
          ))}
        </div>
      )}

      {/* Bottom Controls */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 24,
          padding: "10px 18px 20px"
        }}
      >
        {state === "preview" ? (
          <>
            <button
              type="button"
              onClick={handleRetake}
              style={{
                background: "#272736",
                color: "#fff",
                border: "1px solid #3c3c52",
                borderRadius: 999,
                padding: "12px 24px",
                fontSize: 14.5,
                fontWeight: 700,
                cursor: "pointer"
              }}
            >
              Retake
            </button>
            <button
              type="button"
              onClick={handleUseVideo}
              style={{
                background: "linear-gradient(90deg, #7c3aed, #8b5cf6)",
                color: "#fff",
                border: 0,
                borderRadius: 999,
                padding: "12px 28px",
                fontSize: 14.5,
                fontWeight: 700,
                cursor: "pointer"
              }}
            >
              Use Video →
            </button>
          </>
        ) : state === "recording" || state === "paused" ? (
          <>
            {pauseSupported && (
              <button
                type="button"
                onClick={handlePauseResume}
                aria-label={state === "paused" ? "Resume recording" : "Pause recording"}
                style={{
                  ...roundBtnStyle,
                  width: 54,
                  height: 54,
                  background: state === "paused" ? "#8b5cf6" : "rgba(255,255,255,0.16)"
                }}
              >
                {state === "paused" ? (
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                    <rect x="6" y="4" width="4" height="16" rx="1" />
                    <rect x="14" y="4" width="4" height="16" rx="1" />
                  </svg>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={stopRecording}
              aria-label="Stop recording"
              style={{
                width: 74,
                height: 74,
                borderRadius: "50%",
                background: "transparent",
                border: "4px solid #fff",
                display: "grid",
                placeItems: "center",
                cursor: "pointer"
              }}
            >
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 6,
                  background: "#ef4444"
                }}
              />
            </button>

            <div style={{ width: pauseSupported ? 54 : 0 }} />
          </>
        ) : (
          <>
            <div style={{ width: 48 }} />

            <button
              type="button"
              disabled={!cameraReady || state === "countdown"}
              onClick={handleRecordTap}
              aria-label="Start recording"
              style={{
                width: 74,
                height: 74,
                borderRadius: "50%",
                background: "transparent",
                border: "4px solid #fff",
                display: "grid",
                placeItems: "center",
                cursor: cameraReady ? "pointer" : "not-allowed",
                opacity: cameraReady ? 1 : 0.45
              }}
            >
              <span
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: "50%",
                  background: "#ef4444"
                }}
              />
            </button>

            <button
              type="button"
              disabled={state !== "idle" || !hasMultipleCameras}
              onClick={() =>
                setFacing(f => (f === "user" ? "environment" : "user"))
              }
              aria-label="Switch camera"
              title="Switch camera"
              style={{
                ...roundBtnStyle,
                width: 48,
                height: 48,
                opacity: state !== "idle" || !hasMultipleCameras ? 0.4 : 1
              }}
            >
              <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <path d="M9 13a3 3 0 0 1 5.12-2.12L15 12" />
                <path d="M15 12v-3h-3" />
                <path d="M15 15a3 3 0 0 1-5.12 2.12L9 16" />
                <path d="M9 16v3h3" />
              </svg>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
