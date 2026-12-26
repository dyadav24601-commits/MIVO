export type ShortsFilter = {
  id: string;
  name: string;
  css: string;
  swatch: string;
};

/**
 * All 16 official YouTube Shorts color filters (live preview + baked into recorded video canvas).
 */
export const SHORTS_FILTERS: ShortsFilter[] = [
  { id: "normal", name: "Normal", css: "none", swatch: "linear-gradient(135deg, #6366f1, #ec4899)" },
  { id: "pop", name: "Pop", css: "contrast(1.25) saturate(1.45)", swatch: "linear-gradient(135deg, #f43f5e, #facc15)" },
  { id: "crush", name: "Crush", css: "contrast(1.45) brightness(0.95) saturate(1.1)", swatch: "linear-gradient(135deg, #7c2d12, #f97316)" },
  { id: "slate", name: "Slate", css: "saturate(0.55) contrast(1.15) hue-rotate(-10deg)", swatch: "linear-gradient(135deg, #334155, #94a3b8)" },
  { id: "sepia", name: "Sepia", css: "sepia(0.75) contrast(1.1)", swatch: "linear-gradient(135deg, #78350f, #d6b28e)" },
  { id: "dawn", name: "Dawn", css: "sepia(0.3) saturate(1.4) brightness(1.08) hue-rotate(-8deg)", swatch: "linear-gradient(135deg, #fb7185, #fde68a)" },
  { id: "dream", name: "Dream", css: "brightness(1.12) contrast(0.92) saturate(1.25) blur(0.3px)", swatch: "linear-gradient(135deg, #c084fc, #fbcfe8)" },
  { id: "glamour", name: "Glamour", css: "brightness(1.1) contrast(1.18) saturate(1.2) sepia(0.15)", swatch: "linear-gradient(135deg, #db2777, #f5d0fe)" },
  { id: "beam", name: "Beam", css: "brightness(1.22) contrast(1.15) saturate(1.3)", swatch: "linear-gradient(135deg, #38bdf8, #fef08a)" },
  { id: "dusk", name: "Dusk", css: "brightness(0.88) contrast(1.2) hue-rotate(15deg) saturate(1.25)", swatch: "linear-gradient(135deg, #312e81, #be185d)" },
  { id: "noir", name: "Noir", css: "grayscale(1) contrast(1.5) brightness(0.92)", swatch: "linear-gradient(135deg, #09090b, #71717a)" },
  { id: "docu", name: "Docu", css: "grayscale(1) contrast(1.15) brightness(1.05)", swatch: "linear-gradient(135deg, #27272a, #d4d4d8)" },
  { id: "haunt", name: "Haunt", css: "hue-rotate(95deg) saturate(0.7) contrast(1.25) brightness(0.9)", swatch: "linear-gradient(135deg, #064e3b, #65a30d)" },
  { id: "vista", name: "Vista", css: "saturate(1.35) contrast(1.15) hue-rotate(-5deg)", swatch: "linear-gradient(135deg, #0284c7, #22c55e)" },
  { id: "bubbly", name: "Bubbly", css: "saturate(1.6) brightness(1.1) contrast(1.05)", swatch: "linear-gradient(135deg, #ec4899, #22d3ee)" },
  { id: "silver", name: "Silver", css: "grayscale(0.85) brightness(1.1) contrast(1.25)", swatch: "linear-gradient(135deg, #52525b, #f4f4f5)" }
];

export type OverlayTextItem = {
  id: string;
  text: string;
  color: string;
  bgStyle: "none" | "pill" | "solid";
  x: number; // normalized 0..1
  y: number; // normalized 0..1
};

export function getFilterCssById(filterId: string): string {
  return SHORTS_FILTERS.find(f => f.id === filterId)?.css || "none";
}

export function drawTextOverlaysOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  overlays: OverlayTextItem[]
) {
  if (!overlays.length) return;
  ctx.save();
  ctx.filter = "none";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const fontSize = Math.max(18, Math.round(width * 0.068));
  ctx.font = `800 ${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

  for (const item of overlays) {
    const clean = item.text.trim();
    if (!clean) continue;
    const cx = Math.max(0.1, Math.min(0.9, item.x)) * width;
    const cy = Math.max(0.08, Math.min(0.92, item.y)) * height;

    const lines = clean.split("\n").slice(0, 4);
    const lineH = fontSize * 1.24;
    const totalH = lines.length * lineH;
    const maxW = lines.reduce((m, line) => Math.max(m, ctx.measureText(line).width), 0);

    if (item.bgStyle !== "none") {
      const padX = fontSize * 0.48;
      const padY = fontSize * 0.28;
      const rectW = Math.min(width * 0.92, maxW + padX * 2);
      const rectH = totalH + padY * 2;
      const rx = cx - rectW / 2;
      const ry = cy - rectH / 2;
      const radius = item.bgStyle === "pill" ? Math.min(20, rectH / 2) : 10;

      ctx.beginPath();
      ctx.moveTo(rx + radius, ry);
      ctx.arcTo(rx + rectW, ry, rx + rectW, ry + rectH, radius);
      ctx.arcTo(rx + rectW, ry + rectH, rx, ry + rectH, radius);
      ctx.arcTo(rx, ry + rectH, rx, ry, radius);
      ctx.arcTo(rx, ry, rx + rectW, ry, radius);
      ctx.closePath();

      if (item.bgStyle === "pill") {
        ctx.fillStyle = "rgba(15, 10, 30, 0.72)";
      } else {
        ctx.fillStyle = item.color.toLowerCase() === "#ffffff" ? "#6D28D9" : "#FFFFFF";
      }
      ctx.fill();
    }

    lines.forEach((line, i) => {
      const ly = cy - totalH / 2 + lineH * (i + 0.5);
      if (item.bgStyle === "none") {
        ctx.lineWidth = Math.max(3, Math.round(fontSize * 0.14));
        ctx.strokeStyle = item.color.toLowerCase() === "#000000" ? "rgba(255,255,255,0.85)" : "rgba(0,0,0,0.85)";
        ctx.lineJoin = "round";
        ctx.strokeText(line, cx, ly);
      }
      ctx.fillStyle = item.color;
      ctx.fillText(line, cx, ly);
    });
  }

  ctx.restore();
}

export function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const isIOS =
    typeof navigator !== "undefined" &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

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

/**
 * Stitches one or more recorded video segments (and optionally bakes filter,
 * draggable text overlays, and background music) into a single vertical 9:16 File.
 * If there's only 1 segment with no unbaked edits, returns the original File directly (instant!).
 */
export async function exportEditedShort(opts: {
  segments: Array<{ blob: Blob; url: string; speed: number; bakedFilter?: boolean }>;
  filterCss: string;
  overlays: OverlayTextItem[];
  musicUrl?: string | null;
  musicVolume?: number;
  onProgress?: (pct: number) => void;
}): Promise<File> {
  const { segments, filterCss, overlays, musicUrl, musicVolume = 0.7, onProgress } = opts;
  if (segments.length === 0) {
    throw new Error("No video segments to export.");
  }

  const hasFilterToBake = filterCss !== "none" && segments.some(s => !s.bakedFilter);
  const needsCanvasBake =
    segments.length > 1 || hasFilterToBake || overlays.length > 0 || Boolean(musicUrl);

  if (!needsCanvasBake || typeof MediaRecorder === "undefined") {
    const first = segments[0];
    const ext = first.blob.type.includes("mp4") ? "mp4" : "webm";
    onProgress?.(100);
    return new File([first.blob], `mivo-short-${Date.now()}.${ext}`, {
      type: first.blob.type || `video/${ext}`
    });
  }

  const width = 540;
  const height = 960;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    const first = segments[0];
    const ext = first.blob.type.includes("mp4") ? "mp4" : "webm";
    return new File([first.blob], `mivo-short-${Date.now()}.${ext}`, {
      type: first.blob.type || `video/${ext}`
    });
  }

  const stream = canvas.captureStream(30);

  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  let musicEl: HTMLAudioElement | null = null;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AC) {
      audioCtx = new AC();
      audioDest = audioCtx.createMediaStreamDestination();
      if (musicUrl) {
        musicEl = document.createElement("audio");
        musicEl.src = musicUrl;
        musicEl.loop = true;
        musicEl.crossOrigin = "anonymous";
        musicEl.volume = Math.max(0, Math.min(1, musicVolume));
        const mSrc = audioCtx.createMediaElementSource(musicEl);
        const gain = audioCtx.createGain();
        gain.gain.value = Math.max(0, Math.min(1, musicVolume));
        mSrc.connect(gain);
        gain.connect(audioDest);
      }
      const audioTrack = audioDest.stream.getAudioTracks()[0];
      if (audioTrack) stream.addTrack(audioTrack);
    }
  } catch {
    // Proceed video-only if Web Audio mixing is unavailable
  }

  const mimeType = pickRecorderMimeType();
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1_800_000 })
    : new MediaRecorder(stream);

  const chunks: Blob[] = [];
  recorder.ondataavailable = e => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      const outType = mimeType || chunks[0]?.type || "video/webm";
      resolve(new Blob(chunks, { type: outType }));
    };
    recorder.onerror = () => reject(new Error("Could not encode Short video."));
  });

  recorder.start(100);
  if (musicEl) {
    try { await musicEl.play(); } catch {}
  }

  const drawCover = (vid: HTMLVideoElement, cssFilter: string) => {
    const vw = vid.videoWidth || width;
    const vh = vid.videoHeight || height;
    const targetRatio = width / height;
    const srcRatio = vw / vh;
    let sx = 0;
    let sy = 0;
    let sw = vw;
    let sh = vh;
    if (srcRatio > targetRatio) {
      sw = vh * targetRatio;
      sx = (vw - sw) / 2;
    } else {
      sh = vw / targetRatio;
      sy = (vh - sh) / 2;
    }
    ctx.save();
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    ctx.filter = cssFilter || "none";
    ctx.drawImage(vid, sx, sy, sw, sh, 0, 0, width, height);
    ctx.restore();
    drawTextOverlaysOnCanvas(ctx, width, height, overlays);
  };

  try {
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const segFilter = seg.bakedFilter ? "none" : filterCss;
      onProgress?.(Math.round((i / segments.length) * 90));

      await new Promise<void>(resolveSeg => {
        const v = document.createElement("video");
        v.src = seg.url;
        v.playsInline = true;
        v.muted = Boolean(musicUrl);
        v.playbackRate = seg.speed || 1;
        let finished = false;
        let rafId = 0;
        let vidSource: MediaElementAudioSourceNode | null = null;

        const finishSeg = () => {
          if (finished) return;
          finished = true;
          if (rafId) cancelAnimationFrame(rafId);
          try { v.pause(); } catch {}
          try { vidSource?.disconnect(); } catch {}
          v.removeAttribute("src");
          resolveSeg();
        };

        const loopDraw = () => {
          if (finished) return;
          if (v.readyState >= 2) drawCover(v, segFilter);
          if (v.ended) {
            finishSeg();
            return;
          }
          rafId = requestAnimationFrame(loopDraw);
        };

        v.onended = finishSeg;
        v.onerror = finishSeg;
        v.oncanplay = () => {
          if (finished) return;
          if (audioCtx && audioDest && !musicUrl) {
            try {
              vidSource = audioCtx.createMediaElementSource(v);
              vidSource.connect(audioDest);
            } catch {}
          }
          v.play()
            .then(() => {
              rafId = requestAnimationFrame(loopDraw);
            })
            .catch(finishSeg);
        };

        window.setTimeout(finishSeg, 65000);
      });
    }
  } finally {
    if (musicEl) {
      try { musicEl.pause(); } catch {}
    }
    if (recorder.state !== "inactive") {
      try { recorder.stop(); } catch {}
    }
    try { stream.getTracks().forEach(t => t.stop()); } catch {}
    if (audioCtx) {
      try { await audioCtx.close(); } catch {}
    }
  }

  const outBlob = await stopPromise;
  onProgress?.(100);
  const ext = outBlob.type.includes("mp4") ? "mp4" : "webm";
  return new File([outBlob], `mivo-short-${Date.now()}.${ext}`, {
    type: outBlob.type || `video/${ext}`
  });
}
