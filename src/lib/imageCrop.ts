// Pure crop math and high-quality canvas exporter for MIVO Banner & Profile Photo editors.

export type CropMode = "banner" | "avatar";

export type CropState = {
  offsetX: number;
  offsetY: number;
  zoom: number;
};

export type CropGeometry = {
  coverScale: number;
  scale: number;
  dispW: number;
  dispH: number;
  maxX: number;
  maxY: number;
};

export type SourceCropRect = {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
};

export const BANNER_ASPECT = 16 / 5; // 3.2 : 1 — matches mobile channel banner cleanly
export const DESKTOP_BANNER_SAFE_RATIO = 0.62; // Middle ~62% height mirrors desktop wide strip (~5.2:1)
export const AVATAR_ASPECT = 1; // 1 : 1 square exported for circular display everywhere

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 3.5;

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_ZOOM;
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
}

export function computeCropGeometry(
  natW: number,
  natH: number,
  boxW: number,
  boxH: number,
  zoom: number
): CropGeometry {
  if (natW <= 0 || natH <= 0 || boxW <= 0 || boxH <= 0) {
    return { coverScale: 1, scale: 1, dispW: boxW, dispH: boxH, maxX: 0, maxY: 0 };
  }
  const safeZoom = clampZoom(zoom);
  const coverScale = Math.max(boxW / natW, boxH / natH);
  const scale = coverScale * safeZoom;
  const dispW = natW * scale;
  const dispH = natH * scale;
  const maxX = Math.max(0, (dispW - boxW) / 2);
  const maxY = Math.max(0, (dispH - boxH) / 2);
  return { coverScale, scale, dispW, dispH, maxX, maxY };
}

export function clampCropState(
  state: CropState,
  natW: number,
  natH: number,
  boxW: number,
  boxH: number
): CropState {
  const zoom = clampZoom(state.zoom);
  const geom = computeCropGeometry(natW, natH, boxW, boxH, zoom);
  const offsetX = Math.max(-geom.maxX, Math.min(geom.maxX, Number.isFinite(state.offsetX) ? state.offsetX : 0));
  const offsetY = Math.max(-geom.maxY, Math.min(geom.maxY, Number.isFinite(state.offsetY) ? state.offsetY : 0));
  return { offsetX, offsetY, zoom };
}

/**
 * Adjusts offset proportionally when zooming so the image point under the viewport
 * center stays anchored smoothly instead of jumping.
 */
export function zoomCropStateAnchored(
  prev: CropState,
  nextZoomRaw: number,
  natW: number,
  natH: number,
  boxW: number,
  boxH: number
): CropState {
  const nextZoom = clampZoom(nextZoomRaw);
  const prevZoom = clampZoom(prev.zoom);
  const ratio = prevZoom > 0 ? nextZoom / prevZoom : 1;
  return clampCropState(
    {
      offsetX: prev.offsetX * ratio,
      offsetY: prev.offsetY * ratio,
      zoom: nextZoom
    },
    natW,
    natH,
    boxW,
    boxH
  );
}

/**
 * Converts the interactive crop viewport state into exact natural-image pixel coordinates
 * for crisp `<canvas>` export.
 */
export function computeSourceCropRect(
  state: CropState,
  natW: number,
  natH: number,
  boxW: number,
  boxH: number
): SourceCropRect {
  const clamped = clampCropState(state, natW, natH, boxW, boxH);
  const { scale } = computeCropGeometry(natW, natH, boxW, boxH, clamped.zoom);
  const sw = Math.min(natW, boxW / scale);
  const sh = Math.min(natH, boxH / scale);
  const rawSx = (natW - sw) / 2 - clamped.offsetX / scale;
  const rawSy = (natH - sh) / 2 - clamped.offsetY / scale;
  const sx = Math.max(0, Math.min(natW - sw, rawSx));
  const sy = Math.max(0, Math.min(natH - sh, rawSy));
  return { sx, sy, sw, sh };
}

export function computeExportDimensions(
  mode: CropMode,
  srcW: number,
  srcH: number
): { outW: number; outH: number } {
  if (mode === "banner") {
    const outW = Math.min(1920, Math.max(960, Math.round(srcW || 1600)));
    const outH = Math.round(outW / BANNER_ASPECT);
    return { outW, outH };
  }
  const base = Math.max(srcW || 800, srcH || 800);
  const side = Math.min(800, Math.max(400, Math.round(base)));
  return { outW: side, outH: side };
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise(resolve => {
    canvas.toBlob(blob => resolve(blob), type, quality);
  });
}

export type ExportCropOptions = {
  image: HTMLImageElement;
  mode: CropMode;
  crop: CropState;
  boxW: number;
  boxH: number;
  preferredMime?: string;
  fileNameBase?: string;
  maxBytes?: number;
};

/**
 * Renders the cropped region onto an off-screen high-resolution canvas while preserving
 * sharpness and keeping output safely below Supabase Storage bucket size limits.
 */
export async function exportCroppedImageFile(opts: ExportCropOptions): Promise<File> {
  const {
    image,
    mode,
    crop,
    boxW,
    boxH,
    preferredMime = "image/jpeg",
    fileNameBase = mode === "banner" ? "banner" : "avatar",
    maxBytes = mode === "banner" ? 5.5 * 1024 * 1024 : 4.5 * 1024 * 1024
  } = opts;

  const natW = image.naturalWidth || image.width;
  const natH = image.naturalHeight || image.height;
  if (!natW || !natH) {
    throw new Error("Image dimensions could not be read.");
  }

  const rect = computeSourceCropRect(crop, natW, natH, boxW, boxH);
  const { outW, outH } = computeExportDimensions(mode, rect.sw, rect.sh);

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas context unavailable.");
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const isPng = preferredMime.toLowerCase() === "image/png";
  if (!isPng) {
    ctx.fillStyle = "#0F0F13";
    ctx.fillRect(0, 0, outW, outH);
  }

  ctx.drawImage(image, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, outW, outH);

  let blob: Blob | null = null;
  let finalMime = "image/jpeg";
  let ext = "jpg";

  if (isPng) {
    const pngBlob = await canvasToBlob(canvas, "image/png");
    if (pngBlob && pngBlob.size <= maxBytes) {
      blob = pngBlob;
      finalMime = "image/png";
      ext = "png";
    }
  }

  if (!blob) {
    const useWebp = preferredMime.toLowerCase() === "image/webp";
    const candidates: Array<{ mime: string; ext: string; quality: number }> = useWebp
      ? [
          { mime: "image/webp", ext: "webp", quality: 0.92 },
          { mime: "image/webp", ext: "webp", quality: 0.86 },
          { mime: "image/jpeg", ext: "jpg", quality: 0.9 },
          { mime: "image/jpeg", ext: "jpg", quality: 0.82 }
        ]
      : [
          { mime: "image/jpeg", ext: "jpg", quality: 0.92 },
          { mime: "image/jpeg", ext: "jpg", quality: 0.86 },
          { mime: "image/jpeg", ext: "jpg", quality: 0.78 }
        ];

    for (const c of candidates) {
      const attempt = await canvasToBlob(canvas, c.mime, c.quality);
      if (!attempt) continue;
      blob = attempt;
      finalMime = c.mime;
      ext = c.ext;
      if (attempt.size <= maxBytes) break;
    }
  }

  if (!blob) {
    throw new Error("Could not export cropped image. If this is an external image, please choose a photo from your device.");
  }

  const safeBase = fileNameBase.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32) || mode;
  return new File([blob], `${safeBase}-${Date.now()}.${ext}`, { type: finalMime });
}
