import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  SHORTS_FILTERS,
  exportEditedShort,
  getFilterCssById,
  pickRecorderMimeType,
  type OverlayTextItem
} from "../lib/shortsFilters";
import { captureVideoThumbnailBlob } from "../lib/thumbnails";

type StudioStep = "camera" | "edit" | "details";
type FacingMode = "user" | "environment";
type SpeedVal = 0.3 | 0.5 | 1 | 2 | 3;
type TimerVal = 0 | 3 | 10 | 20;
type VisibilityVal = "public" | "unlisted" | "private";

type RecordedSegment = {
  id: string;
  blob: Blob;
  url: string;
  durationSec: number;
  filterId: string;
  speed: SpeedVal;
  bakedFilter: boolean;
};

export type ShortsPublishPayload = {
  videoFile: File;
  thumbnailFile: File | null;
  title: string;
  description: string;
  visibility: VisibilityVal;
  category: string;
  durationSec: number;
};

type Props = {
  categories: string[];
  onPublishShort: (
    payload: ShortsPublishPayload,
    onProgress: (pct: number, msg?: string) => void
  ) => Promise<string | null>;
  onClose: () => void;
};

const SPEED_OPTIONS: SpeedVal[] = [0.3, 0.5, 1, 2, 3];
const TIMER_OPTIONS: TimerVal[] = [0, 3, 10, 20];
const TEXT_COLORS = ["#FFFFFF", "#000000", "#FDE047", "#A78BFA", "#F43F5E", "#38BDF8"];
const TAG_SUGGESTIONS = ["#shorts", "#viral", "#trending", "#mivo"];

function fmtSec(total: number): string {
  const s = Math.max(0, Math.floor(total));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

export default function VideoRecorderModal({ categories, onPublishShort, onClose }: Props) {
  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const bakeCanvasRef = useRef<HTMLCanvasElement>(null);
  const bakeRafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const clipStartMsRef = useRef(0);
  const elapsedTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const soundRef = useRef<HTMLInputElement>(null);
  const thumbInputRef = useRef<HTMLInputElement>(null);
  const nativeCamRef = useRef<HTMLInputElement>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const previewMusicRef = useRef<HTMLAudioElement>(null);
  const previewFrameBoxRef = useRef<HTMLDivElement>(null);
  const holdStartRef = useRef<number>(0);
  const holdTriggeredRef = useRef(false);
  const dragOverlayRef = useRef<{ id: string; startX: number; startY: number; origX: number; origY: number } | null>(null);

  const [step, setStep] = useState<StudioStep>("camera");
  const [maxDuration, setMaxDuration] = useState<15 | 60>(15);
  const [facing, setFacing] = useState<FacingMode>("user");
  const [speed, setSpeed] = useState<SpeedVal>(1);
  const [timerSec, setTimerSec] = useState<TimerVal>(0);
  const [micEnabled, setMicEnabled] = useState(true);
  const [flashOn, setFlashOn] = useState(false);

  const [filterId, setFilterId] = useState("normal");
  const [showFilters, setShowFilters] = useState(false);
  const [showSpeedBar, setShowSpeedBar] = useState(false);
  const [showTimerBar, setShowTimerBar] = useState(false);
  const [liveThumbDataUrl, setLiveThumbDataUrl] = useState("");

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [recording, setRecording] = useState(false);
  const [activeClipSec, setActiveClipSec] = useState(0);
  const [countdownLeft, setCountdownLeft] = useState(0);
  const [segments, setSegments] = useState<RecordedSegment[]>([]);
  const segmentsRef = useRef<RecordedSegment[]>([]);
  segmentsRef.current = segments;

  const [toast, setToast] = useState("");

  // Edit / Preview state
  const [previewIdx, setPreviewIdx] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(true);
  const [overlays, setOverlays] = useState<OverlayTextItem[]>([]);
  const [showTextEditor, setShowTextEditor] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [draftColor, setDraftColor] = useState("#FFFFFF");
  const [draftBg, setDraftBg] = useState<"none" | "pill" | "solid">("pill");

  const [musicName, setMusicName] = useState("");
  const [musicUrl, setMusicUrl] = useState("");
  const [musicVolume, setMusicVolume] = useState(0.7);
  const musicUrlRef = useRef("");

  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);

  // Add Details state
  const [finalVideoFile, setFinalVideoFile] = useState<File | null>(null);
  const [autoThumbFile, setAutoThumbFile] = useState<File | null>(null);
  const [customThumbFile, setCustomThumbFile] = useState<File | null>(null);
  const [thumbPreviewUrl, setThumbPreviewUrl] = useState("");
  const thumbPreviewUrlRef = useRef("");
  const [caption, setCaption] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<VisibilityVal>("public");
  const [category, setCategory] = useState(
    categories.find(c => c !== "All" && c !== "Trending") || "Entertainment"
  );
  const [uploading, setUploading] = useState(false);
  const publishLockRef = useRef(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadMsg, setUploadMsg] = useState("");

  const totalRecordedSec = segments.reduce((sum, s) => sum + s.durationSec, 0);
  const totalWithActiveSec = totalRecordedSec + (recording ? activeClipSec : 0);
  const currentFilterCss = getFilterCssById(filterId);
  const filterIdRef = useRef(filterId);
  filterIdRef.current = filterId;
  const facingRef = useRef(facing);
  facingRef.current = facing;

  const showToastMsg = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(""), 2000);
  }, []);

  const clearTimers = useCallback(() => {
    if (elapsedTimerRef.current !== null) {
      window.clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (bakeRafRef.current !== null) {
      cancelAnimationFrame(bakeRafRef.current);
      bakeRafRef.current = null;
    }
  }, []);

  const stopCameraStream = useCallback(() => {
    if (bakeRafRef.current !== null) {
      cancelAnimationFrame(bakeRafRef.current);
      bakeRafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => {
        try { t.stop(); } catch {}
      });
      streamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setFlashOn(false);
  }, []);

  const startCamera = useCallback(
    async (targetFacing: FacingMode, withMic: boolean) => {
      setCameraError("");
      setCameraReady(false);
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraError("Camera preview is not supported in this browser. Pick a video from Gallery or use Native Camera below.");
        return;
      }
      if (typeof MediaRecorder === "undefined") {
        setCameraError("In-app recording is unavailable in this browser. You can still use Native Camera or Gallery below.");
        return;
      }
      stopCameraStream();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 720 },
            height: { ideal: 1280 }
          },
          audio: withMic
        });
        streamRef.current = stream;
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          await liveVideoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch (err) {
        const name = err instanceof Error ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setCameraError("Camera/mic permission denied. Allow access in browser settings or pick a video from Gallery.");
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          setCameraError("No camera found on this device. You can upload a video from your Gallery.");
        } else {
          setCameraError("Could not start camera. Try Gallery or Native Camera below.");
        }
      }
    },
    [stopCameraStream]
  );

  // Start camera only while on camera step and not recording
  useEffect(() => {
    if (step !== "camera") {
      stopCameraStream();
      return;
    }
    if (!recording && countdownLeft === 0) {
      void startCamera(facing, micEnabled);
    }
  }, [step, facing, micEnabled, startCamera, stopCameraStream]);

  // Periodically capture a tiny live frame snapshot for the 16 filter thumbnails
  useEffect(() => {
    if (step !== "camera" || !cameraReady || !showFilters) return;
    const snap = () => {
      const v = liveVideoRef.current;
      if (!v || !v.videoWidth || !v.videoHeight) return;
      try {
        const c = document.createElement("canvas");
        c.width = 72;
        c.height = 96;
        const ctx = c.getContext("2d");
        if (!ctx) return;
        if (facingRef.current === "user") {
          ctx.translate(c.width, 0);
          ctx.scale(-1, 1);
        }
        const vr = v.videoWidth / v.videoHeight;
        const cr = c.width / c.height;
        let sx = 0;
        let sy = 0;
        let sw = v.videoWidth;
        let sh = v.videoHeight;
        if (vr > cr) {
          sw = v.videoHeight * cr;
          sx = (v.videoWidth - sw) / 2;
        } else {
          sh = v.videoWidth / cr;
          sy = (v.videoHeight - sh) / 2;
        }
        ctx.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
        setLiveThumbDataUrl(c.toDataURL("image/jpeg", 0.55));
      } catch {}
    };
    snap();
    const id = window.setInterval(snap, 1200);
    return () => window.clearInterval(id);
  }, [step, cameraReady, showFilters]);

  // Cleanup everything on unmount
  useEffect(() => {
    return () => {
      clearTimers();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      try {
        if (recorderRef.current && recorderRef.current.state !== "inactive") {
          recorderRef.current.stop();
        }
      } catch {}
      stopCameraStream();
      segmentsRef.current.forEach(s => {
        try { URL.revokeObjectURL(s.url); } catch {}
      });
      if (musicUrlRef.current) {
        try { URL.revokeObjectURL(musicUrlRef.current); } catch {}
      }
      if (thumbPreviewUrlRef.current) {
        try { URL.revokeObjectURL(thumbPreviewUrlRef.current); } catch {}
      }
    };
  }, [clearTimers, stopCameraStream]);

  // Sync background music during edit preview
  useEffect(() => {
    const a = previewMusicRef.current;
    if (!a || !musicUrl || step !== "edit") return;
    a.volume = Math.max(0, Math.min(1, musicVolume));
    if (previewPlaying) {
      a.play().catch(() => {});
    } else {
      a.pause();
    }
  }, [musicUrl, musicVolume, previewPlaying, step]);

  const stopActiveSegment = useCallback(() => {
    if (elapsedTimerRef.current !== null) {
      window.clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
    if (bakeRafRef.current !== null) {
      cancelAnimationFrame(bakeRafRef.current);
      bakeRafRef.current = null;
    }
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try { rec.stop(); } catch {}
    }
    setRecording(false);
    setActiveClipSec(0);
  }, []);

  const beginSegmentRecording = useCallback(() => {
    const camStream = streamRef.current;
    const vidEl = liveVideoRef.current;
    if (!camStream || !vidEl) {
      showToastMsg("Camera is not ready yet");
      return;
    }
    const remaining = maxDuration - segmentsRef.current.reduce((s, c) => s + c.durationSec, 0);
    if (remaining <= 0.3) {
      showToastMsg(`Max ${maxDuration}s reached. Tap ✓ to continue.`);
      return;
    }

    const canvas = bakeCanvasRef.current;
    let recordStream: MediaStream = camStream;
    let baked = false;

    // Bake live YouTube Shorts color filter into the recorded video stream via <canvas>
    if (canvas && typeof canvas.captureStream === "function" && vidEl.videoWidth > 0) {
      const cw = 540;
      const ch = 960;
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        baked = true;
        const drawLoop = () => {
          const v = liveVideoRef.current;
          if (!v) return;
          const vw = v.videoWidth || cw;
          const vh = v.videoHeight || ch;
          const targetR = cw / ch;
          const srcR = vw / vh;
          let sx = 0;
          let sy = 0;
          let sw = vw;
          let sh = vh;
          if (srcR > targetR) {
            sw = vh * targetR;
            sx = (vw - sw) / 2;
          } else {
            sh = vw / targetR;
            sy = (vh - sh) / 2;
          }
          ctx.save();
          ctx.fillStyle = "#000";
          ctx.fillRect(0, 0, cw, ch);
          if (facingRef.current === "user") {
            ctx.translate(cw, 0);
            ctx.scale(-1, 1);
          }
          ctx.filter = getFilterCssById(filterIdRef.current);
          ctx.drawImage(v, sx, sy, sw, sh, 0, 0, cw, ch);
          ctx.restore();
          bakeRafRef.current = requestAnimationFrame(drawLoop);
        };
        drawLoop();
        const canvasStream = canvas.captureStream(30);
        if (micEnabled) {
          camStream.getAudioTracks().forEach(track => canvasStream.addTrack(track));
        }
        recordStream = canvasStream;
      }
    }

    const mimeType = pickRecorderMimeType();
    let rec: MediaRecorder;
    try {
      rec = mimeType
        ? new MediaRecorder(recordStream, { mimeType, videoBitsPerSecond: 1_800_000 })
        : new MediaRecorder(recordStream);
    } catch {
      showToastMsg("Recording failed to start");
      if (bakeRafRef.current !== null) {
        cancelAnimationFrame(bakeRafRef.current);
        bakeRafRef.current = null;
      }
      return;
    }

    chunksRef.current = [];
    clipStartMsRef.current = Date.now();
    const capturedFilter = filterIdRef.current;
    const capturedSpeed = speed;

    rec.ondataavailable = e => {
      if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
    };

    rec.onstop = () => {
      const elapsed = Math.max(0.4, (Date.now() - clipStartMsRef.current) / 1000);
      const outType = mimeType || chunksRef.current[0]?.type || "video/webm";
      const blob = new Blob(chunksRef.current, { type: outType });
      if (blob.size > 0) {
        const url = URL.createObjectURL(blob);
        setSegments(prev => [
          ...prev,
          {
            id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            blob,
            url,
            durationSec: Math.min(elapsed, remaining),
            filterId: capturedFilter,
            speed: capturedSpeed,
            bakedFilter: baked
          }
        ]);
      }
    };

    recorderRef.current = rec;
    rec.start(150);
    setRecording(true);
    setActiveClipSec(0);
    setShowFilters(false);
    setShowSpeedBar(false);
    setShowTimerBar(false);

    elapsedTimerRef.current = window.setInterval(() => {
      const sec = (Date.now() - clipStartMsRef.current) / 1000;
      setActiveClipSec(sec);
      const total = segmentsRef.current.reduce((s, c) => s + c.durationSec, 0) + sec;
      if (total >= maxDuration) {
        stopActiveSegment();
        showToastMsg(`${maxDuration}s reached!`);
      }
    }, 80);
  }, [maxDuration, micEnabled, showToastMsg, speed, stopActiveSegment]);

  const handleTriggerRecord = useCallback(() => {
    if (countdownLeft > 0) {
      if (countdownTimerRef.current !== null) {
        window.clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      setCountdownLeft(0);
      return;
    }
    if (recording) {
      stopActiveSegment();
      return;
    }
    if (timerSec > 0) {
      let left = timerSec;
      setCountdownLeft(left);
      countdownTimerRef.current = window.setInterval(() => {
        left -= 1;
        if (left <= 0) {
          if (countdownTimerRef.current !== null) {
            window.clearInterval(countdownTimerRef.current);
            countdownTimerRef.current = null;
          }
          setCountdownLeft(0);
          beginSegmentRecording();
        } else {
          setCountdownLeft(left);
        }
      }, 1000);
    } else {
      beginSegmentRecording();
    }
  }, [countdownLeft, recording, timerSec, beginSegmentRecording, stopActiveSegment]);

  const handleUndoLastClip = () => {
    if (recording || segments.length === 0) return;
    setSegments(prev => {
      const removed = prev[prev.length - 1];
      if (removed) {
        try { URL.revokeObjectURL(removed.url); } catch {}
      }
      return prev.slice(0, -1);
    });
    showToastMsg("Removed last clip");
  };

  const handleToggleFlash = async () => {
    const stream = streamRef.current;
    const track = stream?.getVideoTracks?.()[0];
    if (!track) {
      showToastMsg("Flash not supported on this device");
      return;
    }
    try {
      const caps = typeof track.getCapabilities === "function"
        ? (track.getCapabilities() as { torch?: boolean })
        : {};
      if (!caps.torch) {
        showToastMsg("Flash not supported on this camera");
        return;
      }
      const next = !flashOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet]
      });
      setFlashOn(next);
    } catch {
      showToastMsg("Flash not supported on this device");
    }
  };

  const handlePickGalleryVideo = (picked: File | null) => {
    if (!picked) return;
    if (!picked.type.startsWith("video/")) {
      showToastMsg("Please select a valid video file");
      return;
    }
    const url = URL.createObjectURL(picked);
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.muted = true;
    probe.playsInline = true;
    probe.onloadedmetadata = () => {
      const dur = Number.isFinite(probe.duration) && probe.duration > 0 ? Math.min(probe.duration, 60) : 15;
      segmentsRef.current.forEach(s => {
        try { URL.revokeObjectURL(s.url); } catch {}
      });
      setSegments([
        {
          id: `gallery-${Date.now()}`,
          blob: picked,
          url,
          durationSec: dur,
          filterId: "normal",
          speed: 1,
          bakedFilter: false
        }
      ]);
      setPreviewIdx(0);
      setPreviewPlaying(true);
      setStep("edit");
      probe.removeAttribute("src");
    };
    probe.onerror = () => {
      segmentsRef.current.forEach(s => {
        try { URL.revokeObjectURL(s.url); } catch {}
      });
      setSegments([
        {
          id: `gallery-${Date.now()}`,
          blob: picked,
          url,
          durationSec: 15,
          filterId: "normal",
          speed: 1,
          bakedFilter: false
        }
      ]);
      setPreviewIdx(0);
      setPreviewPlaying(true);
      setStep("edit");
      probe.removeAttribute("src");
    };
    probe.src = url;
  };

  const handlePickSound = (picked: File | null) => {
    if (!picked) return;
    if (musicUrlRef.current) {
      try { URL.revokeObjectURL(musicUrlRef.current); } catch {}
    }
    const nextUrl = URL.createObjectURL(picked);
    musicUrlRef.current = nextUrl;
    setMusicUrl(nextUrl);
    setMusicName(picked.name.replace(/\.[^.]+$/, "").slice(0, 28));
    showToastMsg("Sound added!");
  };

  const clearSound = () => {
    if (musicUrlRef.current) {
      try { URL.revokeObjectURL(musicUrlRef.current); } catch {}
      musicUrlRef.current = "";
    }
    setMusicUrl("");
    setMusicName("");
  };

  const handleGoToEdit = () => {
    if (recording) stopActiveSegment();
    if (segmentsRef.current.length === 0) {
      showToastMsg("Record at least one clip first");
      return;
    }
    setPreviewIdx(0);
    setPreviewPlaying(true);
    setStep("edit");
  };

  const handleAddTextOverlay = () => {
    const clean = draftText.trim();
    if (!clean) {
      setShowTextEditor(false);
      return;
    }
    setOverlays(prev => [
      ...prev,
      {
        id: `txt-${Date.now()}`,
        text: clean,
        color: draftColor,
        bgStyle: draftBg,
        x: 0.5,
        y: Math.min(0.75, 0.28 + prev.length * 0.14)
      }
    ]);
    setDraftText("");
    setShowTextEditor(false);
  };

  const handleGoToDetails = async () => {
    if (segments.length === 0 || exporting) return;
    setExporting(true);
    setExportPct(5);
    try {
      const exported = await exportEditedShort({
        segments: segments.map(s => ({
          blob: s.blob,
          url: s.url,
          speed: s.speed,
          bakedFilter: s.bakedFilter
        })),
        filterCss: currentFilterCss,
        overlays,
        musicUrl: musicUrl || null,
        musicVolume,
        onProgress: pct => setExportPct(pct)
      });
      setFinalVideoFile(exported);
      const capturedThumb = await captureVideoThumbnailBlob(exported, 0.8, 40 * 1024);
      setAutoThumbFile(capturedThumb);
      setCustomThumbFile(null);
      if (thumbPreviewUrlRef.current) {
        try { URL.revokeObjectURL(thumbPreviewUrlRef.current); } catch {}
      }
      if (capturedThumb) {
        const tUrl = URL.createObjectURL(capturedThumb);
        thumbPreviewUrlRef.current = tUrl;
        setThumbPreviewUrl(tUrl);
      } else {
        thumbPreviewUrlRef.current = "";
        setThumbPreviewUrl("");
      }
      setStep("details");
    } catch (err) {
      showToastMsg(err instanceof Error ? err.message : "Could not prepare video");
    } finally {
      setExporting(false);
      setExportPct(0);
    }
  };

  const handlePickCustomThumb = (picked: File | null) => {
    if (!picked || !picked.type.startsWith("image/")) {
      showToastMsg("Pick a valid image file");
      return;
    }
    setCustomThumbFile(picked);
    if (thumbPreviewUrlRef.current) {
      try { URL.revokeObjectURL(thumbPreviewUrlRef.current); } catch {}
    }
    const url = URL.createObjectURL(picked);
    thumbPreviewUrlRef.current = url;
    setThumbPreviewUrl(url);
  };

  const handleUploadShort = async () => {
    if (!finalVideoFile || uploading || publishLockRef.current) return;
    if (!caption.trim()) {
      setUploadMsg("Add a caption or title for your Short.");
      return;
    }
    publishLockRef.current = true;
    setUploading(true);
    setUploadPct(2);
    setUploadMsg("Uploading Short...");
    try {
      const err = await onPublishShort(
        {
          videoFile: finalVideoFile,
          thumbnailFile: customThumbFile || autoThumbFile,
          title: caption.trim(),
          description: description.trim(),
          visibility,
          category,
          durationSec: Math.round(totalRecordedSec)
        },
        (pct, msg) => {
          setUploadPct(pct);
          if (msg) setUploadMsg(msg);
        }
      );
      if (err) {
        setUploadMsg(err);
        setUploadPct(0);
        return;
      }
      onClose();
    } finally {
      publishLockRef.current = false;
      setUploading(false);
    }
  };

  const activeSegment = segments[previewIdx] || segments[0];
  const progressPct = (segSec: number) => Math.min(100, (segSec / maxDuration) * 100);
  const uploadableCategories = categories.filter(c => c !== "All" && c !== "Trending");

  return (
    <div
      role="dialog"
      aria-label="YouTube Shorts Studio"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 130,
        background: "#000000",
        color: "#FFFFFF",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        userSelect: "none",
        WebkitTapHighlightColor: "transparent"
      }}
    >
      {/* Hidden inputs */}
      <input
        ref={galleryRef}
        type="file"
        accept="video/*"
        style={{ display: "none" }}
        onChange={e => {
          const f = e.target.files?.[0] || null;
          e.currentTarget.value = "";
          handlePickGalleryVideo(f);
        }}
      />
      <input
        ref={nativeCamRef}
        type="file"
        accept="video/*"
        capture="environment"
        style={{ display: "none" }}
        onChange={e => {
          const f = e.target.files?.[0] || null;
          e.currentTarget.value = "";
          handlePickGalleryVideo(f);
        }}
      />
      <input
        ref={soundRef}
        type="file"
        accept="audio/*,video/*"
        style={{ display: "none" }}
        onChange={e => {
          const f = e.target.files?.[0] || null;
          e.currentTarget.value = "";
          handlePickSound(f);
        }}
      />
      <input
        ref={thumbInputRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={e => {
          const f = e.target.files?.[0] || null;
          e.currentTarget.value = "";
          handlePickCustomThumb(f);
        }}
      />
      <canvas ref={bakeCanvasRef} style={{ display: "none" }} />

      {/* Brief floating toast */}
      {toast && (
        <div
          style={{
            position: "absolute",
            top: "calc(72px + env(safe-area-inset-top, 0px))",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 50,
            background: "rgba(15, 10, 30, 0.88)",
            border: "1px solid rgba(167, 139, 250, 0.45)",
            color: "#FFFFFF",
            fontSize: 12.5,
            fontWeight: 700,
            padding: "6px 14px",
            borderRadius: 999,
            whiteSpace: "nowrap",
            pointerEvents: "none"
          }}
        >
          {toast}
        </div>
      )}

      {/* ================= STEP 1: CAMERA STUDIO ================= */}
      {step === "camera" && (
        <div style={{ position: "relative", flex: 1, overflow: "hidden", background: "#000" }}>
          {/* Live filtered camera preview */}
          <video
            ref={liveVideoRef}
            autoPlay
            muted
            playsInline
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              display: "block",
              filter: currentFilterCss,
              transform: facing === "user" ? "scaleX(-1)" : undefined
            }}
          />

          {/* Top Segmented Progress Bar + Controls */}
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              zIndex: 15,
              padding: "calc(10px + env(safe-area-inset-top, 0px)) 12px 14px",
              background: "linear-gradient(to bottom, rgba(0,0,0,0.68) 0%, transparent 100%)"
            }}
          >
            {/* Segmented bar showing each recorded clip */}
            <div
              style={{
                width: "100%",
                height: 4,
                borderRadius: 999,
                background: "rgba(255,255,255,0.28)",
                display: "flex",
                overflow: "hidden",
                gap: 2,
                marginBottom: 12
              }}
            >
              {segments.map(seg => (
                <div
                  key={seg.id}
                  style={{
                    width: `${progressPct(seg.durationSec)}%`,
                    height: "100%",
                    background: "#EF4444",
                    flexShrink: 0,
                    borderRight: "1.5px solid #FFFFFF"
                  }}
                />
              ))}
              {recording && activeClipSec > 0 && (
                <div
                  style={{
                    width: `${progressPct(activeClipSec)}%`,
                    height: "100%",
                    background: "#F87171",
                    flexShrink: 0
                  }}
                />
              )}
            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <button
                type="button"
                aria-label="Close studio"
                onClick={onClose}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: "50%",
                  background: "rgba(0,0,0,0.45)",
                  border: 0,
                  color: "#FFFFFF",
                  fontSize: 18,
                  display: "grid",
                  placeItems: "center",
                  cursor: "pointer"
                }}
              >
                ✕
              </button>

              <button
                type="button"
                onClick={() => soundRef.current?.click()}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  background: "rgba(0,0,0,0.5)",
                  backdropFilter: "blur(6px)",
                  border: "1px solid rgba(255,255,255,0.22)",
                  color: "#FFFFFF",
                  borderRadius: 999,
                  padding: "6px 14px",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  maxWidth: 180,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap"
                }}
              >
                <span>♪</span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                  {musicName || "Add sound"}
                </span>
              </button>

              <button
                type="button"
                disabled={recording}
                onClick={() => setMaxDuration(d => (d === 15 ? 60 : 15))}
                style={{
                  background: "rgba(0,0,0,0.5)",
                  border: "1px solid rgba(255,255,255,0.3)",
                  color: "#FFFFFF",
                  borderRadius: 999,
                  padding: "6px 11px",
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: recording ? "default" : "pointer",
                  minWidth: 46
                }}
              >
                {maxDuration}s
              </button>
            </div>
          </div>

          {/* Right-Side Studio Toolbar */}
          <div
            style={{
              position: "absolute",
              right: 10,
              top: "calc(88px + env(safe-area-inset-top, 0px))",
              zIndex: 15,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 14
            }}
          >
            <button
              type="button"
              disabled={recording}
              onClick={() => setFacing(f => (f === "user" ? "environment" : "user"))}
              style={toolBtnStyle}
              aria-label="Flip camera"
            >
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
                <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                <path d="M16 16h5v5" />
              </svg>
              <span>Flip</span>
            </button>

            <button
              type="button"
              disabled={recording}
              onClick={() => {
                setShowSpeedBar(s => !s);
                setShowTimerBar(false);
                setShowFilters(false);
              }}
              style={toolBtnStyle}
              aria-label="Recording speed"
            >
              <span style={{ fontSize: 13.5, fontWeight: 800 }}>{speed}x</span>
              <span>Speed</span>
            </button>

            <button
              type="button"
              disabled={recording}
              onClick={() => {
                setShowTimerBar(t => !t);
                setShowSpeedBar(false);
                setShowFilters(false);
              }}
              style={toolBtnStyle}
              aria-label="Countdown timer"
            >
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="13" r="8" />
                <path d="M12 9v4l2 2M9 2h6" />
              </svg>
              <span>{timerSec > 0 ? `${timerSec}s` : "Timer"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowFilters(f => !f);
                setShowSpeedBar(false);
                setShowTimerBar(false);
              }}
              style={{
                ...toolBtnStyle,
                color: filterId !== "normal" || showFilters ? "#C4B5FD" : "#FFFFFF"
              }}
              aria-label="Filters"
            >
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="8" r="5" />
                <circle cx="8" cy="15" r="5" />
                <circle cx="16" cy="15" r="5" />
              </svg>
              <span>Filters</span>
            </button>

            <button
              type="button"
              onClick={() => void handleToggleFlash()}
              style={{
                ...toolBtnStyle,
                color: flashOn ? "#FDE047" : "#FFFFFF"
              }}
              aria-label="Flash"
            >
              <svg viewBox="0 0 24 24" width="22" height="22" fill={flashOn ? "#FDE047" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
              </svg>
              <span>Flash</span>
            </button>

            <button
              type="button"
              disabled={recording}
              onClick={() => setMicEnabled(m => !m)}
              style={{
                ...toolBtnStyle,
                color: micEnabled ? "#FFFFFF" : "#FCA5A5"
              }}
              aria-label="Microphone"
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                {!micEnabled && <line x1="2" y1="2" x2="22" y2="22" />}
              </svg>
              <span>{micEnabled ? "Mic" : "Muted"}</span>
            </button>
          </div>

          {/* Countdown overlay */}
          {countdownLeft > 0 && (
            <div
              onClick={handleTriggerRecord}
              style={{
                position: "absolute",
                inset: 0,
                zIndex: 25,
                display: "grid",
                placeItems: "center",
                background: "rgba(0,0,0,0.35)"
              }}
            >
              <div style={{ fontSize: 96, fontWeight: 900, textShadow: "0 4px 20px rgba(0,0,0,0.8)" }}>
                {countdownLeft}
              </div>
              <div style={{ position: "absolute", bottom: 130, fontSize: 13, color: "rgba(255,255,255,0.85)" }}>
                Tap to cancel
              </div>
            </div>
          )}

          {/* Camera Error Fallback */}
          {cameraError && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                zIndex: 12,
                background: "rgba(10,10,18,0.92)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                padding: 24,
                textAlign: "center",
                gap: 12
              }}
            >
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "#E4E4E7", maxWidth: 300 }}>
                {cameraError}
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
                <button
                  type="button"
                  onClick={() => nativeCamRef.current?.click()}
                  style={primaryPillStyle}
                >
                  Open Phone Camera
                </button>
                <button
                  type="button"
                  onClick={() => galleryRef.current?.click()}
                  style={{ ...primaryPillStyle, background: "#27272A" }}
                >
                  Pick from Gallery
                </button>
              </div>
            </div>
          )}

          {/* Speed selector strip */}
          {showSpeedBar && (
            <div
              style={{
                position: "absolute",
                left: 16,
                right: 16,
                bottom: "calc(132px + env(safe-area-inset-bottom, 0px))",
                zIndex: 20,
                display: "flex",
                justifyContent: "space-between",
                background: "rgba(15, 10, 30, 0.85)",
                backdropFilter: "blur(8px)",
                borderRadius: 999,
                padding: 5,
                border: "1px solid rgba(255,255,255,0.18)"
              }}
            >
              {SPEED_OPTIONS.map(s => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setSpeed(s);
                    setShowSpeedBar(false);
                    showToastMsg(`Speed: ${s}x`);
                  }}
                  style={{
                    flex: 1,
                    background: speed === s ? "#7C3AED" : "transparent",
                    color: "#FFFFFF",
                    border: 0,
                    borderRadius: 999,
                    padding: "7px 4px",
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: "pointer"
                  }}
                >
                  {s}x
                </button>
              ))}
            </div>
          )}

          {/* Timer selector strip */}
          {showTimerBar && (
            <div
              style={{
                position: "absolute",
                left: 16,
                right: 16,
                bottom: "calc(132px + env(safe-area-inset-bottom, 0px))",
                zIndex: 20,
                display: "flex",
                justifyContent: "space-between",
                background: "rgba(15, 10, 30, 0.85)",
                backdropFilter: "blur(8px)",
                borderRadius: 999,
                padding: 5,
                border: "1px solid rgba(255,255,255,0.18)"
              }}
            >
              {TIMER_OPTIONS.map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTimerSec(t);
                    setShowTimerBar(false);
                    showToastMsg(t === 0 ? "Timer Off" : `Timer: ${t}s`);
                  }}
                  style={{
                    flex: 1,
                    background: timerSec === t ? "#7C3AED" : "transparent",
                    color: "#FFFFFF",
                    border: 0,
                    borderRadius: 999,
                    padding: "7px 4px",
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: "pointer"
                  }}
                >
                  {t === 0 ? "Off" : `${t}s`}
                </button>
              ))}
            </div>
          )}

          {/* 16 Official YouTube Shorts Filters Horizontal Carousel */}
          {showFilters && (
            <div
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: "calc(126px + env(safe-area-inset-bottom, 0px))",
                zIndex: 20,
                background: "linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.4) 80%, transparent 100%)",
                padding: "10px 12px 12px"
              }}
            >
              <div
                style={{
                  display: "flex",
                  gap: 10,
                  overflowX: "auto",
                  scrollbarWidth: "none",
                  paddingBottom: 2
                }}
              >
                {SHORTS_FILTERS.map(f => {
                  const selected = filterId === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFilterId(f.id)}
                      style={{
                        flex: "none",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 5,
                        background: "none",
                        border: 0,
                        padding: 0,
                        cursor: "pointer",
                        color: "#FFFFFF"
                      }}
                    >
                      <div
                        style={{
                          width: 54,
                          height: 68,
                          borderRadius: 10,
                          overflow: "hidden",
                          border: selected ? "2.5px solid #A78BFA" : "1.5px solid rgba(255,255,255,0.35)",
                          boxShadow: selected ? "0 0 12px rgba(124, 58, 237, 0.7)" : "none",
                          background: f.swatch
                        }}
                      >
                        {liveThumbDataUrl && (
                          <img
                            src={liveThumbDataUrl}
                            alt={f.name}
                            style={{
                              width: "100%",
                              height: "100%",
                              objectFit: "cover",
                              display: "block",
                              filter: f.css
                            }}
                          />
                        )}
                      </div>
                      <span
                        style={{
                          fontSize: 10.5,
                          fontWeight: selected ? 800 : 600,
                          color: selected ? "#C4B5FD" : "#F4F4F5",
                          textShadow: "0 1px 3px rgba(0,0,0,0.9)"
                        }}
                      >
                        {f.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Bottom Capture Controls */}
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 18,
              padding: "16px 20px calc(22px + env(safe-area-inset-bottom, 0px))",
              background: "linear-gradient(to top, rgba(0,0,0,0.75) 0%, transparent 100%)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between"
            }}
          >
            {/* Bottom-left Gallery Picker square thumbnail button */}
            <button
              type="button"
              disabled={recording}
              onClick={() => galleryRef.current?.click()}
              aria-label="Pick video from gallery"
              style={{
                width: 48,
                height: 48,
                borderRadius: 12,
                background: "rgba(255,255,255,0.16)",
                border: "2px solid rgba(255,255,255,0.65)",
                color: "#FFFFFF",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 2,
                cursor: recording ? "default" : "pointer",
                opacity: recording ? 0.45 : 1
              }}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <path d="M21 15l-5-5L5 21" />
              </svg>
              <span style={{ fontSize: 9, fontWeight: 700 }}>Gallery</span>
            </button>

            {/* Center Shutter Button (Tap or Hold to Record Segment) */}
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
              <button
                type="button"
                aria-label={recording ? "Pause recording" : "Record clip"}
                onPointerDown={() => {
                  holdTriggeredRef.current = false;
                  holdStartRef.current = Date.now();
                }}
                onPointerUp={() => {
                  const heldMs = Date.now() - holdStartRef.current;
                  if (heldMs > 380 && recording) {
                    holdTriggeredRef.current = true;
                    stopActiveSegment();
                  }
                }}
                onClick={() => {
                  if (holdTriggeredRef.current) {
                    holdTriggeredRef.current = false;
                    return;
                  }
                  handleTriggerRecord();
                }}
                style={{
                  width: 78,
                  height: 78,
                  borderRadius: "50%",
                  background: "transparent",
                  border: "4px solid #FFFFFF",
                  padding: 5,
                  cursor: "pointer",
                  display: "grid",
                  placeItems: "center"
                }}
              >
                <div
                  style={{
                    width: recording ? 30 : 60,
                    height: recording ? 30 : 60,
                    borderRadius: recording ? 8 : "50%",
                    background: "#EF4444",
                    transition: "all 0.16s ease"
                  }}
                />
              </button>
              <span style={{ fontSize: 11, fontWeight: 700, color: "rgba(255,255,255,0.9)" }}>
                {fmtSec(totalWithActiveSec)} / {maxDuration}s
              </span>
            </div>

            {/* Right controls: Undo Last Clip + Checkmark (✓) */}
            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 96, justifyContent: "flex-end" }}>
              {segments.length > 0 && !recording && (
                <button
                  type="button"
                  onClick={handleUndoLastClip}
                  aria-label="Undo last clip"
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: "50%",
                    background: "rgba(0,0,0,0.55)",
                    border: "1px solid rgba(255,255,255,0.3)",
                    color: "#FFFFFF",
                    display: "grid",
                    placeItems: "center",
                    cursor: "pointer",
                    fontSize: 16
                  }}
                >
                  ⌫
                </button>
              )}
              <button
                type="button"
                disabled={segments.length === 0 && !recording}
                onClick={handleGoToEdit}
                aria-label="Next step"
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: "50%",
                  background: segments.length > 0 || recording ? "#7C3AED" : "rgba(255,255,255,0.22)",
                  border: 0,
                  color: "#FFFFFF",
                  fontSize: 22,
                  fontWeight: 900,
                  display: "grid",
                  placeItems: "center",
                  cursor: segments.length > 0 || recording ? "pointer" : "not-allowed",
                  opacity: segments.length > 0 || recording ? 1 : 0.45
                }}
              >
                ✓
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= STEP 2: PREVIEW & EDIT ================= */}
      {step === "edit" && activeSegment && (
        <div style={{ position: "relative", flex: 1, overflow: "hidden", background: "#000" }}>
          <div
            ref={previewFrameBoxRef}
            onClick={() => {
              const v = previewVideoRef.current;
              if (!v) return;
              if (v.paused) {
                v.play().catch(() => {});
                setPreviewPlaying(true);
              } else {
                v.pause();
                setPreviewPlaying(false);
              }
            }}
            style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}
          >
            <video
              key={activeSegment.id}
              ref={previewVideoRef}
              src={activeSegment.url}
              autoPlay
              playsInline
              loop={segments.length === 1}
              muted={Boolean(musicUrl)}
              onEnded={() => {
                if (segments.length > 1) {
                  setPreviewIdx(i => (i + 1) % segments.length);
                }
              }}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                display: "block",
                filter: activeSegment.bakedFilter ? "none" : currentFilterCss
              }}
            />
            {musicUrl && (
              <audio ref={previewMusicRef} src={musicUrl} loop style={{ display: "none" }} />
            )}

            {/* Draggable Text Overlays */}
            {overlays.map(item => (
              <div
                key={item.id}
                onClick={e => e.stopPropagation()}
                onPointerDown={e => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  dragOverlayRef.current = {
                    id: item.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: item.x,
                    origY: item.y
                  };
                }}
                onPointerMove={e => {
                  const st = dragOverlayRef.current;
                  const box = previewFrameBoxRef.current;
                  if (!st || st.id !== item.id || !box) return;
                  e.stopPropagation();
                  const rect = box.getBoundingClientRect();
                  const nx = Math.max(0.1, Math.min(0.9, st.origX + (e.clientX - st.startX) / rect.width));
                  const ny = Math.max(0.08, Math.min(0.88, st.origY + (e.clientY - st.startY) / rect.height));
                  setOverlays(prev => prev.map(o => (o.id === item.id ? { ...o, x: nx, y: ny } : o)));
                }}
                onPointerUp={() => { dragOverlayRef.current = null; }}
                onPointerCancel={() => { dragOverlayRef.current = null; }}
                style={{
                  position: "absolute",
                  left: `${item.x * 100}%`,
                  top: `${item.y * 100}%`,
                  transform: "translate(-50%, -50%)",
                  maxWidth: "86%",
                  padding: item.bgStyle === "none" ? "2px 4px" : "6px 14px",
                  borderRadius: item.bgStyle === "pill" ? 999 : item.bgStyle === "solid" ? 10 : 0,
                  background:
                    item.bgStyle === "pill"
                      ? "rgba(15, 10, 30, 0.72)"
                      : item.bgStyle === "solid"
                      ? item.color.toLowerCase() === "#ffffff"
                        ? "#6D28D9"
                        : "#FFFFFF"
                      : "transparent",
                  color: item.color,
                  fontSize: 22,
                  fontWeight: 800,
                  textAlign: "center",
                  whiteSpace: "pre-wrap",
                  textShadow: item.bgStyle === "none" ? "0 2px 6px rgba(0,0,0,0.85)" : "none",
                  cursor: "grab",
                  touchAction: "none",
                  zIndex: 10
                }}
              >
                {item.text}
                <button
                  type="button"
                  aria-label="Remove text"
                  onClick={e => {
                    e.stopPropagation();
                    setOverlays(prev => prev.filter(o => o.id !== item.id));
                  }}
                  style={{
                    position: "absolute",
                    top: -10,
                    right: -10,
                    width: 20,
                    height: 20,
                    borderRadius: "50%",
                    background: "#EF4444",
                    color: "#FFFFFF",
                    border: 0,
                    fontSize: 11,
                    cursor: "pointer",
                    display: "grid",
                    placeItems: "center"
                  }}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>

          {/* Edit Top Bar */}
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              zIndex: 15,
              padding: "calc(12px + env(safe-area-inset-top, 0px)) 14px 12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              background: "linear-gradient(to bottom, rgba(0,0,0,0.68) 0%, transparent 100%)"
            }}
          >
            <button
              type="button"
              onClick={() => setStep("camera")}
              style={{
                width: 36,
                height: 36,
                borderRadius: "50%",
                background: "rgba(0,0,0,0.5)",
                border: 0,
                color: "#FFFFFF",
                fontSize: 19,
                cursor: "pointer"
              }}
              aria-label="Back to camera"
            >
              ←
            </button>
            <span style={{ fontSize: 13.5, fontWeight: 700 }}>
              Preview &amp; Edit · {fmtSec(totalRecordedSec)}
            </span>
            <span style={{ width: 36 }} />
          </div>

          {/* Music status strip */}
          {musicUrl && (
            <div
              style={{
                position: "absolute",
                left: 14,
                right: 14,
                bottom: "calc(86px + env(safe-area-inset-bottom, 0px))",
                zIndex: 16,
                background: "rgba(15, 10, 30, 0.85)",
                border: "1px solid rgba(167, 139, 250, 0.45)",
                borderRadius: 12,
                padding: "8px 12px",
                display: "flex",
                alignItems: "center",
                gap: 10
              }}
            >
              <span style={{ fontSize: 13 }}>♪</span>
              <span style={{ fontSize: 12, fontWeight: 700, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {musicName}
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={musicVolume}
                onChange={e => setMusicVolume(Number(e.target.value))}
                style={{ width: 70 }}
                aria-label="Music volume"
              />
              <button
                type="button"
                onClick={clearSound}
                style={{ background: "none", border: 0, color: "#FCA5A5", fontSize: 14, cursor: "pointer" }}
                aria-label="Remove sound"
              >
                ✕
              </button>
            </div>
          )}

          {/* Inline Text Overlay Composer */}
          {showTextEditor && (
            <div
              onClick={e => e.stopPropagation()}
              style={{
                position: "absolute",
                inset: 0,
                zIndex: 30,
                background: "rgba(0,0,0,0.78)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                padding: 20,
                gap: 14
              }}
            >
              <textarea
                autoFocus
                rows={2}
                value={draftText}
                onChange={e => setDraftText(e.target.value)}
                placeholder="Type text to place on your Short..."
                style={{
                  width: "100%",
                  maxWidth: 320,
                  background: "rgba(255,255,255,0.12)",
                  color: draftColor,
                  border: "1px solid rgba(255,255,255,0.3)",
                  borderRadius: 12,
                  padding: "12px 14px",
                  fontSize: 20,
                  fontWeight: 800,
                  textAlign: "center",
                  fontFamily: "inherit",
                  outline: "none"
                }}
              />
              <div style={{ display: "flex", gap: 10 }}>
                {TEXT_COLORS.map(c => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setDraftColor(c)}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      background: c,
                      border: draftColor === c ? "3px solid #A78BFA" : "1.5px solid rgba(255,255,255,0.5)",
                      cursor: "pointer"
                    }}
                    aria-label={`Text color ${c}`}
                  />
                ))}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {(["none", "pill", "solid"] as const).map(st => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setDraftBg(st)}
                    style={{
                      padding: "6px 14px",
                      borderRadius: 999,
                      border: draftBg === st ? "2px solid #A78BFA" : "1px solid rgba(255,255,255,0.28)",
                      background: draftBg === st ? "#6D28D9" : "rgba(255,255,255,0.12)",
                      color: "#FFFFFF",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer"
                    }}
                  >
                    {st === "none" ? "Outline" : st === "pill" ? "Pill BG" : "Solid BG"}
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button
                  type="button"
                  onClick={() => setShowTextEditor(false)}
                  style={{ ...primaryPillStyle, background: "#27272A" }}
                >
                  Cancel
                </button>
                <button type="button" onClick={handleAddTextOverlay} style={primaryPillStyle}>
                  Done
                </button>
              </div>
            </div>
          )}

          {/* Filter Strip on Edit screen */}
          {showFilters && (
            <div
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: "calc(82px + env(safe-area-inset-bottom, 0px))",
                zIndex: 20,
                background: "rgba(0,0,0,0.75)",
                padding: "10px 12px"
              }}
            >
              <div style={{ display: "flex", gap: 8, overflowX: "auto", scrollbarWidth: "none" }}>
                {SHORTS_FILTERS.map(f => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilterId(f.id)}
                    style={{
                      flex: "none",
                      padding: "6px 12px",
                      borderRadius: 999,
                      border: filterId === f.id ? "2px solid #A78BFA" : "1px solid rgba(255,255,255,0.25)",
                      background: filterId === f.id ? "#6D28D9" : "rgba(255,255,255,0.12)",
                      color: "#FFFFFF",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer"
                    }}
                  >
                    {f.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Bottom Edit Toolbar + Next Button */}
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 18,
              padding: "12px 14px calc(18px + env(safe-area-inset-bottom, 0px))",
              background: "linear-gradient(to top, rgba(0,0,0,0.88) 0%, transparent 100%)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button
                type="button"
                onClick={() => {
                  setShowFilters(false);
                  setShowTextEditor(true);
                }}
                style={editChipStyle}
              >
                Aa Text
              </button>
              <button
                type="button"
                onClick={() => soundRef.current?.click()}
                style={editChipStyle}
              >
                ♪ Sound
              </button>
              <button
                type="button"
                onClick={() => setShowFilters(f => !f)}
                style={editChipStyle}
              >
                ✦ Filters
              </button>
            </div>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleGoToDetails()}
              style={{
                ...primaryPillStyle,
                opacity: exporting ? 0.7 : 1
              }}
            >
              {exporting ? `Preparing ${exportPct}%` : "Next →"}
            </button>
          </div>
        </div>
      )}

      {/* ================= STEP 3: ADD DETAILS & UPLOAD ================= */}
      {step === "details" && (
        <div
          style={{
            flex: 1,
            background: "#FFFFFF",
            color: "#0F0F0F",
            overflowY: "auto",
            WebkitOverflowScrolling: "touch",
            display: "flex",
            flexDirection: "column"
          }}
        >
          <header
            style={{
              position: "sticky",
              top: 0,
              zIndex: 10,
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "calc(12px + env(safe-area-inset-top, 0px)) 14px 12px",
              background: "#FAF8FF",
              borderBottom: "1px solid #EDE9FE"
            }}
          >
            <button
              type="button"
              disabled={uploading}
              onClick={() => setStep("edit")}
              style={{
                width: 36,
                height: 36,
                borderRadius: "50%",
                background: "#F3E8FF",
                border: "1px solid #DDD6FE",
                color: "#5B21B6",
                fontSize: 18,
                cursor: "pointer"
              }}
              aria-label="Back to edit"
            >
              ←
            </button>
            <strong style={{ fontSize: 17, fontWeight: 800 }}>Add details</strong>
          </header>

          <div style={{ padding: "16px 16px calc(32px + env(safe-area-inset-bottom, 0px))", maxWidth: 520, width: "100%", margin: "0 auto" }}>
            {/* Thumbnail Selector + Caption Row */}
            <div style={{ display: "flex", gap: 14, alignItems: "flex-start", marginBottom: 16 }}>
              <div
                style={{
                  position: "relative",
                  width: 96,
                  aspectRatio: "9 / 16",
                  borderRadius: 12,
                  overflow: "hidden",
                  background: "#18181B",
                  border: "1px solid #DDD6FE",
                  flex: "none"
                }}
              >
                {thumbPreviewUrl && (
                  <img
                    src={thumbPreviewUrl}
                    alt="Short thumbnail"
                    style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                  />
                )}
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => thumbInputRef.current?.click()}
                  style={{
                    position: "absolute",
                    left: 6,
                    right: 6,
                    bottom: 6,
                    background: "rgba(15, 10, 30, 0.85)",
                    color: "#FFFFFF",
                    border: "1px solid rgba(255,255,255,0.28)",
                    borderRadius: 999,
                    padding: "4px 6px",
                    fontSize: 10,
                    fontWeight: 700,
                    cursor: "pointer"
                  }}
                >
                  Edit cover
                </button>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <label style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: "#4C1D95", marginBottom: 6 }}>
                  Caption your Short
                </label>
                <textarea
                  rows={3}
                  disabled={uploading}
                  value={caption}
                  onChange={e => setCaption(e.target.value)}
                  placeholder="Write a catchy title... #shorts"
                  style={{
                    width: "100%",
                    border: "1px solid #DDD6FE",
                    borderRadius: 12,
                    padding: "10px 12px",
                    fontSize: 14,
                    fontFamily: "inherit",
                    color: "#0F0F0F",
                    background: "#FFFFFF",
                    resize: "vertical",
                    boxSizing: "border-box"
                  }}
                />
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                  {TAG_SUGGESTIONS.map(tag => (
                    <button
                      key={tag}
                      type="button"
                      disabled={uploading}
                      onClick={() => {
                        setCaption(prev => (prev.toLowerCase().includes(tag) ? prev : `${prev.trim()} ${tag}`.trim()));
                      }}
                      style={{
                        background: "#F3E8FF",
                        color: "#5B21B6",
                        border: "1px solid #DDD6FE",
                        borderRadius: 999,
                        padding: "3px 10px",
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: "pointer"
                      }}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <label style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: "#4C1D95", marginBottom: 6 }}>
              Description (optional)
            </label>
            <textarea
              rows={2}
              disabled={uploading}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Tell viewers about your Short..."
              style={{
                width: "100%",
                border: "1px solid #DDD6FE",
                borderRadius: 12,
                padding: "10px 12px",
                fontSize: 13.5,
                fontFamily: "inherit",
                color: "#0F0F0F",
                background: "#FFFFFF",
                marginBottom: 14,
                boxSizing: "border-box"
              }}
            />

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: "#4C1D95" }}>
                Visibility
                <select
                  disabled={uploading}
                  value={visibility}
                  onChange={e => setVisibility(e.target.value as VisibilityVal)}
                  style={selectStyle}
                >
                  <option value="public">Public</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="private">Private</option>
                </select>
              </label>

              <label style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: "#4C1D95" }}>
                Category
                <select
                  disabled={uploading}
                  value={category}
                  onChange={e => setCategory(e.target.value)}
                  style={selectStyle}
                >
                  {uploadableCategories.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>

            {(uploading || uploadPct > 0) && (
              <div style={{ marginBottom: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, color: "#5B21B6", marginBottom: 5 }}>
                  <span>{uploadMsg || "Uploading..."}</span>
                  <strong>{uploadPct}%</strong>
                </div>
                <div style={{ height: 8, borderRadius: 999, background: "#EDE9FE", overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${Math.min(100, Math.max(0, uploadPct))}%`,
                      height: "100%",
                      background: "linear-gradient(90deg, #7C3AED, #6D28D9)",
                      transition: "width 0.18s ease"
                    }}
                  />
                </div>
              </div>
            )}

            {!uploading && uploadMsg && (
              <p style={{ margin: "0 0 12px", fontSize: 13, color: "#B91C1C", fontWeight: 600 }}>
                {uploadMsg}
              </p>
            )}

            <button
              type="button"
              disabled={uploading || !finalVideoFile}
              onClick={() => void handleUploadShort()}
              style={{
                width: "100%",
                padding: "13px 18px",
                borderRadius: 999,
                border: 0,
                background: uploading
                  ? "#C4B5FD"
                  : "linear-gradient(90deg, #7C3AED 0%, #6D28D9 100%)",
                color: "#FFFFFF",
                fontSize: 15,
                fontWeight: 800,
                cursor: uploading ? "wait" : "pointer",
                boxShadow: "0 8px 20px rgba(109, 40, 217, 0.28)"
              }}
            >
              {uploading ? `Uploading ${uploadPct}%...` : "Upload Short"}
            </button>
            <p style={{ margin: "10px 0 0", textAlign: "center", fontSize: 11.5, color: "#6B7280" }}>
              Auto-compressed JPEG thumbnail (&lt;40 KB) · Cached permanently
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

const toolBtnStyle: React.CSSProperties = {
  background: "none",
  border: 0,
  color: "#FFFFFF",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: 3,
  fontSize: 10.5,
  fontWeight: 700,
  cursor: "pointer",
  filter: "drop-shadow(0 1px 4px rgba(0,0,0,0.9))",
  padding: 0
};

const editChipStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.16)",
  backdropFilter: "blur(6px)",
  border: "1px solid rgba(255,255,255,0.28)",
  color: "#FFFFFF",
  borderRadius: 999,
  padding: "8px 13px",
  fontSize: 12.5,
  fontWeight: 700,
  cursor: "pointer",
  whiteSpace: "nowrap"
};

const primaryPillStyle: React.CSSProperties = {
  background: "linear-gradient(90deg, #7C3AED 0%, #6D28D9 100%)",
  color: "#FFFFFF",
  border: 0,
  borderRadius: 999,
  padding: "9px 18px",
  fontSize: 13.5,
  fontWeight: 800,
  cursor: "pointer",
  whiteSpace: "nowrap"
};

const selectStyle: React.CSSProperties = {
  display: "block",
  width: "100%",
  marginTop: 6,
  border: "1px solid #DDD6FE",
  borderRadius: 10,
  padding: "9px 10px",
  fontSize: 13.5,
  color: "#0F0F0F",
  background: "#FFFFFF"
};
