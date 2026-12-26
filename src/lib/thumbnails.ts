const MAX_AUTO_THUMB_BYTES = 50 * 1024; // 50 KB target for fast loading and low egress

const canvasToJpegBlob = (canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> =>
  new Promise(resolve => {
    try {
      canvas.toBlob(blob => resolve(blob), "image/jpeg", quality);
    } catch {
      resolve(null);
    }
  });

/**
 * Captures a frame from a local video File at `seekSeconds` (default 1.0s)
 * using an off-screen HTML5 <video> and <canvas>, and iteratively compresses
 * it to a lightweight JPEG File (< 50 KB whenever possible).
 * Returns null cleanly if the browser cannot decode the video or draw the frame.
 */
export const captureVideoThumbnailBlob = (
  file: File,
  seekSeconds = 1.0
): Promise<File | null> =>
  new Promise(resolve => {
    if (typeof document === "undefined" || !file) {
      resolve(null);
      return;
    }

    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "auto";
    v.muted = true;
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.setAttribute("muted", "");

    let settled = false;
    let drawAttempted = false;
    let seekIssued = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      v.onloadedmetadata = null;
      v.onloadeddata = null;
      v.onseeked = null;
      v.onerror = null;
      try {
        v.pause();
        v.removeAttribute("src");
        v.load();
      } catch {
        // Ignore cleanup failures
      }
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore revoke failures
      }
    };

    const finish = (result: File | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const captureFrame = async () => {
      if (settled || drawAttempted) return;
      if (!v.videoWidth || !v.videoHeight) return;
      drawAttempted = true;
      try {
        const attempts: Array<{ maxDim: number; quality: number }> = [
          { maxDim: 720, quality: 0.72 },
          { maxDim: 720, quality: 0.56 },
          { maxDim: 640, quality: 0.48 },
          { maxDim: 540, quality: 0.42 },
          { maxDim: 480, quality: 0.36 },
          { maxDim: 420, quality: 0.30 }
        ];

        const longest = Math.max(v.videoWidth, v.videoHeight);
        let bestBlob: Blob | null = null;

        for (const { maxDim, quality } of attempts) {
          const scale = longest > maxDim ? maxDim / longest : 1;
          const width = Math.max(1, Math.round(v.videoWidth * scale));
          const height = Math.max(1, Math.round(v.videoHeight * scale));

          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) continue;

          ctx.drawImage(v, 0, 0, width, height);
          const blob = await canvasToJpegBlob(canvas, quality);
          if (!blob || blob.size === 0) continue;

          bestBlob = blob;
          if (blob.size <= MAX_AUTO_THUMB_BYTES) break;
        }

        if (!bestBlob || bestBlob.size === 0) {
          finish(null);
          return;
        }

        const thumbFile = new File(
          [bestBlob],
          `auto-thumb-${Date.now()}.jpg`,
          { type: "image/jpeg" }
        );
        finish(thumbFile);
      } catch {
        finish(null);
      }
    };

    const timer = window.setTimeout(() => {
      if (!drawAttempted && v.videoWidth > 0 && v.videoHeight > 0 && v.readyState >= 2) {
        void captureFrame();
      } else {
        finish(null);
      }
    }, 8000);

    v.onloadedmetadata = () => {
      const dur = v.duration;
      let target = seekSeconds;
      if (Number.isFinite(dur) && dur > 0) {
        if (dur <= seekSeconds) {
          target = Math.max(0.05, Math.min(dur * 0.5, 0.5));
        } else {
          target = seekSeconds;
        }
      }
      try {
        seekIssued = true;
        v.currentTime = target;
      } catch {
        seekIssued = false;
        if (v.readyState >= 2) void captureFrame();
      }
    };

    v.onseeked = () => {
      void captureFrame();
    };

    v.onloadeddata = () => {
      if (seekIssued) return;
      void captureFrame();
    };

    v.onerror = () => finish(null);
    v.src = url;
  });
