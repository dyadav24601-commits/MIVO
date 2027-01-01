import React, { useEffect, useRef, useState } from "react";

type Props = {
  file: File;
  videoUrl: string;
  maxDurationSec?: number;
  onBack: () => void;
  onClose: () => void;
  onDone: (resultFile: File, trimStartSec: number, trimEndSec: number, note?: string) => void;
};

const fmtSec = (s: number) => {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
};

export default function ShortTrimStep({
  file,
  videoUrl,
  maxDurationSec = 60,
  onBack,
  onClose,
  onDone
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [duration, setDuration] = useState(0);
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(0);
  const [currentSec, setCurrentSec] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [trimming, setTrimming] = useState(false);
  const [trimPct, setTrimPct] = useState(0);
  const [trimNote, setTrimNote] = useState("");
  const abortRef = useRef(false);

  useEffect(() => {
    abortRef.current = false;
    setStartSec(0);
    setEndSec(0);
    setCurrentSec(0);
    setDuration(0);
    setTrimNote("");
    return () => {
      abortRef.current = true;
    };
  }, [videoUrl]);

  const onLoadedMetadata = () => {
    const el = videoRef.current;
    if (!el) return;
    const d = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
    setDuration(d);
    const initialEnd = d > 0 ? Math.min(d, maxDurationSec) : 0;
    setStartSec(0);
    setEndSec(initialEnd);
    setCurrentSec(0);
    el.currentTime = 0;
    el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  };

  const onTimeUpdate = () => {
    const el = videoRef.current;
    if (!el || trimming) return;
    const t = el.currentTime;
    setCurrentSec(t);
    if (endSec > startSec && t >= endSec) {
      el.currentTime = startSec;
      if (playing) el.play().catch(() => {});
    }
  };

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el || trimming) return;
    if (el.paused) {
      if (el.currentTime >= endSec || el.currentTime < startSec) {
        el.currentTime = startSec;
      }
      el.play().then(() => setPlaying(true)).catch(() => {});
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  const updateStart = (val: number) => {
    const clamped = Math.max(0, Math.min(val, Math.max(0, endSec - 1)));
    setStartSec(clamped);
    let nextEnd = endSec;
    if (nextEnd - clamped > maxDurationSec) {
      nextEnd = Math.min(duration, clamped + maxDurationSec);
      setEndSec(nextEnd);
    }
    if (videoRef.current) {
      videoRef.current.currentTime = clamped;
      setCurrentSec(clamped);
    }
  };

  const updateEnd = (val: number) => {
    const minEnd = Math.min(duration, startSec + 1);
    const maxEnd = Math.min(duration, startSec + maxDurationSec);
    const clamped = Math.max(minEnd, Math.min(val, maxEnd));
    setEndSec(clamped);
    if (videoRef.current && videoRef.current.currentTime > clamped) {
      videoRef.current.currentTime = startSec;
      setCurrentSec(startSec);
    }
  };

  const applyPreset = (len: number) => {
    if (duration <= 0) return;
    const targetLen = Math.min(len, duration, maxDurationSec);
    const nextEnd = Math.min(duration, startSec + targetLen);
    const nextStart = Math.max(0, nextEnd - targetLen);
    setStartSec(nextStart);
    setEndSec(nextEnd);
    if (videoRef.current) {
      videoRef.current.currentTime = nextStart;
      setCurrentSec(nextStart);
    }
  };

  const selectedLen = Math.max(0, endSec - startSec);
  const isUntrimmed =
    duration <= 0 || (startSec <= 0.15 && endSec >= duration - 0.2);

  const exportTrimmedFile = async (): Promise<File | null> => {
    type CaptureVideo = HTMLVideoElement & {
      captureStream?: () => MediaStream;
      mozCaptureStream?: () => MediaStream;
    };
    const srcEl = document.createElement("video") as CaptureVideo;
    srcEl.src = videoUrl;
    srcEl.muted = false;
    srcEl.playsInline = true;
    srcEl.preload = "auto";
    srcEl.crossOrigin = "anonymous";

    await new Promise<void>((resolve, reject) => {
      srcEl.onloadedmetadata = () => resolve();
      srcEl.onerror = () => reject(new Error("Could not load video for trimming"));
    });

    const getStream = srcEl.captureStream || srcEl.mozCaptureStream;
    if (typeof getStream !== "function" || typeof MediaRecorder === "undefined") {
      return null;
    }

    const candidates = [
      "video/webm;codecs=vp8,opus",
      "video/webm;codecs=vp9,opus",
      "video/webm",
      "video/mp4"
    ];
    const mimeType = candidates.find(m => {
      try {
        return MediaRecorder.isTypeSupported(m);
      } catch {
        return false;
      }
    });

    const stream = getStream.call(srcEl);
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 })
      : new MediaRecorder(stream);

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = ev => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || mimeType || "video/webm" }));
      recorder.onerror = () => reject(new Error("MediaRecorder failed"));
    });

    await new Promise<void>(resolve => {
      srcEl.onseeked = () => resolve();
      srcEl.currentTime = startSec;
    });

    if (abortRef.current) return null;

    recorder.start(250);
    await srcEl.play();

    const clipDur = Math.max(0.5, endSec - startSec);
    await new Promise<void>(resolve => {
      const tick = window.setInterval(() => {
        if (abortRef.current || srcEl.ended || srcEl.currentTime >= endSec - 0.05) {
          window.clearInterval(tick);
          resolve();
          return;
        }
        const pct = Math.min(98, Math.round(((srcEl.currentTime - startSec) / clipDur) * 100));
        setTrimPct(Math.max(2, pct));
      }, 120);
    });

    try { srcEl.pause(); } catch {}
    if (recorder.state !== "inactive") {
      try { recorder.stop(); } catch {}
    }
    try { stream.getTracks().forEach(t => t.stop()); } catch {}

    const blob = await donePromise;
    if (abortRef.current || blob.size === 0) return null;
    const ext = (blob.type || "").includes("mp4") ? "mp4" : "webm";
    const baseName = (file.name || "short").replace(/\.[^.]+$/, "");
    return new File([blob], `${baseName}_trimmed.${ext}`, {
      type: blob.type || "video/webm"
    });
  };

  const handleNext = async () => {
    if (trimming) return;
    setTrimNote("");
    if (isUntrimmed) {
      onDone(file, 0, duration);
      return;
    }

    // Pause preview video while exporting trimmed clip
    if (videoRef.current) {
      videoRef.current.pause();
      setPlaying(false);
    }

    setTrimming(true);
    setTrimPct(2);
    try {
      const trimmed = await exportTrimmedFile();
      if (abortRef.current) return;
      if (!trimmed) {
        onDone(
          file,
          startSec,
          endSec,
          "इस ब्राउज़र में वीडियो ट्रिम करना सपोर्ट नहीं है, इसलिए ओरिजिनल फ़ाइल आगे बढ़ाई गई है।"
        );
        return;
      }
      setTrimPct(100);
      onDone(trimmed, 0, selectedLen);
    } catch {
      if (abortRef.current) return;
      onDone(
        file,
        startSec,
        endSec,
        "ट्रिम पूरा नहीं हो पाया, इसलिए ओरिजिनल फ़ाइल आगे बढ़ाई गई है।"
      );
    } finally {
      if (!abortRef.current) setTrimming(false);
    }
  };

  return (
    <section
      style={{
        maxWidth: 520,
        margin: "0 auto",
        background: "#FFFFFF",
        border: "1px solid #DDD6FE",
        borderRadius: 18,
        overflow: "hidden",
        boxShadow: "0 10px 30px rgba(76, 29, 149, 0.1)"
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          padding: "12px 14px",
          borderBottom: "1px solid #EDE9FE",
          background: "#FAF5FF"
        }}
      >
        <button
          type="button"
          onClick={onBack}
          disabled={trimming}
          aria-label="Back"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            background: "#F3E8FF",
            color: "#4C1D95",
            border: "1px solid #DDD6FE",
            borderRadius: 999,
            padding: "6px 12px",
            fontSize: 13,
            fontWeight: 700,
            cursor: "pointer"
          }}
        >
          ← बदलें
        </button>

        <div style={{ textAlign: "center", minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: "#1F2937" }}>
            Short ट्रिम करें
          </div>
          <div style={{ fontSize: 11.5, color: "#5B21B6", fontWeight: 600 }}>
            अधिकतम {maxDurationSec}s · चुना गया: {selectedLen.toFixed(1)}s
          </div>
        </div>

        <button
          type="button"
          aria-label="Close trim"
          disabled={trimming}
          onClick={onClose}
          style={{
            background: "#F3E8FF",
            color: "#4C1D95",
            border: "1px solid #DDD6FE",
            borderRadius: "50%",
            width: 34,
            height: 34,
            fontSize: 16,
            fontWeight: 700,
            cursor: "pointer",
            display: "grid",
            placeItems: "center",
            flex: "none"
          }}
        >
          ✕
        </button>
      </div>

      {/* 9:16 Video Preview */}
      <div style={{ padding: "14px 16px 8px", display: "flex", justifyContent: "center", background: "#FFFFFF" }}>
        <div
          onClick={togglePlay}
          style={{
            position: "relative",
            width: "100%",
            maxWidth: 250,
            aspectRatio: "9 / 16",
            background: "#0F0A1E",
            borderRadius: 16,
            overflow: "hidden",
            border: "2px solid #DDD6FE",
            cursor: "pointer"
          }}
        >
          <video
            ref={videoRef}
            src={videoUrl}
            playsInline
            muted={false}
            onLoadedMetadata={onLoadedMetadata}
            onTimeUpdate={onTimeUpdate}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "contain",
              display: "block"
            }}
          />
          {!playing && !trimming && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "grid",
                placeItems: "center",
                background: "rgba(0,0,0,0.28)",
                pointerEvents: "none"
              }}
            >
              <div
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: "50%",
                  background: "rgba(124, 58, 237, 0.9)",
                  color: "#fff",
                  display: "grid",
                  placeItems: "center",
                  fontSize: 22
                }}
              >
                ▶
              </div>
            </div>
          )}
          <div
            style={{
              position: "absolute",
              bottom: 8,
              left: 8,
              right: 8,
              display: "flex",
              justifyContent: "space-between",
              fontSize: 11.5,
              fontWeight: 700,
              color: "#fff",
              textShadow: "0 1px 4px rgba(0,0,0,0.9)"
            }}
          >
            <span>{fmtSec(currentSec)}</span>
            <span>{fmtSec(endSec)} / {fmtSec(duration)}</span>
          </div>
        </div>
      </div>

      {/* Trim Range Controls */}
      <div style={{ padding: "8px 16px 14px" }}>
        {duration > 0 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center", marginBottom: 12 }}>
            {[15, 30, 60].map(sec => (
              <button
                key={sec}
                type="button"
                disabled={trimming}
                onClick={() => applyPreset(sec)}
                style={{
                  padding: "6px 12px",
                  borderRadius: 999,
                  border: "1px solid #C4B5FD",
                  background: Math.abs(selectedLen - Math.min(sec, duration)) < 0.6 ? "#6D28D9" : "#F5F3FF",
                  color: Math.abs(selectedLen - Math.min(sec, duration)) < 0.6 ? "#FFFFFF" : "#4C1D95",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer"
                }}
              >
                {sec}s
              </button>
            ))}
          </div>
        )}

        <div
          style={{
            background: "#FAF5FF",
            border: "1px solid #E9D5FF",
            borderRadius: 12,
            padding: 12,
            display: "flex",
            flexDirection: "column",
            gap: 10
          }}
        >
          <label style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: "#374151" }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
              <span>शुरुआत (Start)</span>
              <span style={{ color: "#6D28D9" }}>{fmtSec(startSec)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0, duration)}
              step={0.1}
              value={startSec}
              disabled={trimming || duration <= 0}
              onChange={e => updateStart(Number(e.target.value))}
              style={{ width: "100%", accentColor: "#7C3AED" }}
            />
          </label>

          <label style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: "#374151" }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
              <span>अंत (End)</span>
              <span style={{ color: "#6D28D9" }}>{fmtSec(endSec)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0, duration)}
              step={0.1}
              value={endSec}
              disabled={trimming || duration <= 0}
              onChange={e => updateEnd(Number(e.target.value))}
              style={{ width: "100%", accentColor: "#7C3AED" }}
            />
          </label>
        </div>

        {trimming && (
          <div style={{ marginTop: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, fontWeight: 700, color: "#4C1D95", marginBottom: 5 }}>
              <span>Short ट्रिम हो रहा है… (कृपया प्रतीक्षा करें)</span>
              <span>{trimPct}%</span>
            </div>
            <div style={{ width: "100%", height: 8, borderRadius: 999, background: "#EDE9FE", overflow: "hidden" }}>
              <div
                style={{
                  width: `${trimPct}%`,
                  height: "100%",
                  background: "linear-gradient(90deg, #7C3AED, #4F46E5)",
                  transition: "width 150ms ease"
                }}
              />
            </div>
          </div>
        )}

        {trimNote && (
          <p style={{ fontSize: 12.5, color: "#5B21B6", marginTop: 8, marginBottom: 0 }}>
            {trimNote}
          </p>
        )}
      </div>

      {/* Sticky Bottom Action Bar */}
      <div
        style={{
          display: "flex",
          gap: 10,
          padding: "12px 16px",
          borderTop: "1px solid #EDE9FE",
          background: "#FFFFFF"
        }}
      >
        <button
          type="button"
          disabled={trimming}
          onClick={() => onDone(file, 0, duration)}
          style={{
            padding: "11px 14px",
            borderRadius: 999,
            border: "1px solid #DDD6FE",
            background: "#F5F3FF",
            color: "#4C1D95",
            fontSize: 13,
            fontWeight: 700,
            cursor: "pointer"
          }}
        >
          स्किप करें
        </button>
        <button
          type="button"
          disabled={trimming}
          onClick={handleNext}
          style={{
            flex: 1,
            padding: "11px 18px",
            borderRadius: 999,
            border: 0,
            background: "linear-gradient(90deg, #7C3AED 0%, #4F46E5 100%)",
            color: "#FFFFFF",
            fontSize: 14,
            fontWeight: 800,
            cursor: trimming ? "not-allowed" : "pointer",
            opacity: trimming ? 0.72 : 1
          }}
        >
          {trimming ? `ट्रिम हो रहा है… ${trimPct}%` : isUntrimmed ? "अगला →" : "ट्रिम करके आगे बढ़ें →"}
        </button>
      </div>
    </section>
  );
}
