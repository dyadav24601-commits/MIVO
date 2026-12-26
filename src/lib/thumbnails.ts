/**
 * Captures a frame from a local video File at `seekSeconds` (default 1.0s)
 * using an off-screen HTML5 <video> and <canvas>, and returns a JPEG File.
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

    const captureFrame = () => {
      if (settled || drawAttempted) return;
      if (!v.videoWidth || !v.videoHeight) return;
      drawAttempted = true;
      try {
        const maxDim = 1280;
        const longest = Math.max(v.videoWidth, v.videoHeight);
        const scale = longest > maxDim ? maxDim / longest : 1;
        const width = Math.max(1, Math.round(v.videoWidth * scale));
        const height = Math.max(1, Math.round(v.videoHeight * scale));

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(v, 0, 0, width, height);

        canvas.toBlob(
          blob => {
            if (!blob || blob.size === 0) {
              finish(null);
              return;
            }
            const ext = blob.type === "image/webp" ? "webp" : "jpg";
            const thumbFile = new File(
              [blob],
              `auto-thumb-${Date.now()}.${ext}`,
              { type: blob.type || "image/jpeg" }
            );
            finish(thumbFile);
          },
          "image/jpeg",
          0.82
        );
      } catch {
        finish(null);
      }
    };

    const timer = window.setTimeout(() => {
      if (!drawAttempted && v.videoWidth > 0 && v.videoHeight > 0 && v.readyState >= 2) {
        captureFrame();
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
        if (v.readyState >= 2) captureFrame();
      }
    };

    v.onseeked = () => {
      captureFrame();
    };

    v.onloadeddata = () => {
      if (seekIssued) return;
      captureFrame();
    };

    v.onerror = () => finish(null);
    v.src = url;
  });
