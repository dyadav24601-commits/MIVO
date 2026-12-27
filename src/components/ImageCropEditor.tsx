import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  BANNER_ASPECT,
  DESKTOP_BANNER_SAFE_RATIO,
  MAX_ZOOM,
  MIN_ZOOM,
  clampCropState,
  computeCropGeometry,
  exportCroppedImageFile,
  zoomCropStateAnchored,
  type CropMode,
  type CropState
} from "../lib/imageCrop";

type Props = {
  mode: CropMode;
  src: string;
  preferredMime?: string;
  displayName?: string;
  onSave: (croppedFile: File, previewUrl: string) => void;
  onCancel: () => void;
};

type TouchPoint = { x: number; y: number };

function touchDist(a: TouchPoint, b: TouchPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export default function ImageCropEditor({
  mode,
  src,
  preferredMime,
  displayName = "MIVO Creator",
  onSave,
  onCancel
}: Props) {
  const isBanner = mode === "banner";
  const isRemoteHttp = /^https?:\/\//i.test(src);

  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
  } | null>(null);
  const pinchRef = useRef<{
    startDist: number;
    startZoom: number;
  } | null>(null);
  const desktopPreviewRef = useRef<HTMLDivElement>(null);
  const mobilePreviewRef = useRef<HTMLDivElement>(null);

  const [natSize, setNatSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({
    w: isBanner ? 340 : 250,
    h: isBanner ? Math.round(340 / BANNER_ASPECT) : 250
  });
  const [previewWidths, setPreviewWidths] = useState<{ desktop: number; mobile: number }>({
    desktop: 220,
    mobile: 130
  });
  const [crop, setCrop] = useState<CropState>({ offsetX: 0, offsetY: 0, zoom: 1 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [imgLoaded, setImgLoaded] = useState(false);

  const measureBoxes = useCallback(() => {
    const stage = stageRef.current;
    if (stage) {
      const rect = stage.getBoundingClientRect();
      if (rect.width > 20 && rect.height > 20) {
        setBoxSize({ w: rect.width, h: rect.height });
      }
    }
    const dRect = desktopPreviewRef.current?.getBoundingClientRect();
    const mRect = mobilePreviewRef.current?.getBoundingClientRect();
    if ((dRect && dRect.width > 0) || (mRect && mRect.width > 0)) {
      setPreviewWidths(prev => ({
        desktop: dRect && dRect.width > 0 ? dRect.width : prev.desktop,
        mobile: mRect && mRect.width > 0 ? mRect.width : prev.mobile
      }));
    }
  }, []);

  useLayoutEffect(() => {
    measureBoxes();
    window.addEventListener("resize", measureBoxes);
    return () => window.removeEventListener("resize", measureBoxes);
  }, [measureBoxes]);

  useEffect(() => {
    setImgLoaded(false);
    setNatSize({ w: 0, h: 0 });
    setCrop({ offsetX: 0, offsetY: 0, zoom: 1 });
    setError("");
  }, [src]);

  // Keep offsets clamped if viewport resizes
  useEffect(() => {
    if (!natSize.w || !natSize.h || !boxSize.w || !boxSize.h) return;
    setCrop(prev => clampCropState(prev, natSize.w, natSize.h, boxSize.w, boxSize.h));
  }, [natSize, boxSize]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  const geom = computeCropGeometry(natSize.w, natSize.h, boxSize.w, boxSize.h, crop.zoom);

  const applyZoom = useCallback(
    (nextZoom: number) => {
      if (!natSize.w || !natSize.h) return;
      setCrop(prev => zoomCropStateAnchored(prev, nextZoom, natSize.w, natSize.h, boxSize.w, boxSize.h));
    },
    [natSize, boxSize]
  );

  // Mouse drag handlers (desktop)
  const onMouseDown = (e: React.MouseEvent) => {
    if (!imgLoaded || busy) return;
    e.preventDefault();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origOffsetX: crop.offsetX,
      origOffsetY: crop.offsetY
    };
  };

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag || !natSize.w || !natSize.h) return;
      const next = clampCropState(
        {
          offsetX: drag.origOffsetX + (e.clientX - drag.startX),
          offsetY: drag.origOffsetY + (e.clientY - drag.startY),
          zoom: crop.zoom
        },
        natSize.w,
        natSize.h,
        boxSize.w,
        boxSize.h
      );
      setCrop(next);
    };
    const onMouseUp = () => {
      dragRef.current = null;
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [natSize, boxSize, crop.zoom]);

  // Touch drag + two-finger pinch-to-zoom handlers (mobile)
  const onTouchStart = (e: React.TouchEvent) => {
    if (!imgLoaded || busy) return;
    if (e.touches.length === 1) {
      pinchRef.current = null;
      const t = e.touches[0];
      dragRef.current = {
        startX: t.clientX,
        startY: t.clientY,
        origOffsetX: crop.offsetX,
        origOffsetY: crop.offsetY
      };
    } else if (e.touches.length >= 2) {
      dragRef.current = null;
      const a = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      const b = { x: e.touches[1].clientX, y: e.touches[1].clientY };
      pinchRef.current = {
        startDist: Math.max(10, touchDist(a, b)),
        startZoom: crop.zoom
      };
    }
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (!imgLoaded || busy || !natSize.w || !natSize.h) return;
    if (e.touches.length >= 2 && pinchRef.current) {
      const a = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      const b = { x: e.touches[1].clientX, y: e.touches[1].clientY };
      const dist = touchDist(a, b);
      const nextZoom = pinchRef.current.startZoom * (dist / pinchRef.current.startDist);
      setCrop(prev => zoomCropStateAnchored(prev, nextZoom, natSize.w, natSize.h, boxSize.w, boxSize.h));
      return;
    }
    if (e.touches.length === 1 && dragRef.current) {
      const t = e.touches[0];
      const next = clampCropState(
        {
          offsetX: dragRef.current.origOffsetX + (t.clientX - dragRef.current.startX),
          offsetY: dragRef.current.origOffsetY + (t.clientY - dragRef.current.startY),
          zoom: crop.zoom
        },
        natSize.w,
        natSize.h,
        boxSize.w,
        boxSize.h
      );
      setCrop(next);
    }
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2) pinchRef.current = null;
    if (e.touches.length === 1) {
      const t = e.touches[0];
      dragRef.current = {
        startX: t.clientX,
        startY: t.clientY,
        origOffsetX: crop.offsetX,
        origOffsetY: crop.offsetY
      };
    } else if (e.touches.length === 0) {
      dragRef.current = null;
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    if (!imgLoaded || busy) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.14 : -0.14;
    applyZoom(crop.zoom + step);
  };

  const handleReset = () => {
    setCrop({ offsetX: 0, offsetY: 0, zoom: 1 });
  };

  const handleConfirm = async () => {
    const img = imgRef.current;
    if (!img || !imgLoaded || busy) return;
    setBusy(true);
    setError("");
    try {
      const file = await exportCroppedImageFile({
        image: img,
        mode,
        crop,
        boxW: boxSize.w,
        boxH: boxSize.h,
        preferredMime,
        fileNameBase: isBanner ? "banner" : "avatar"
      });
      const previewUrl = URL.createObjectURL(file);
      onSave(file, previewUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Crop export failed.";
      if (/tainted|security|cross-origin/i.test(msg)) {
        setError("Is external photo ko browser crop nahi karne de raha. Kripya apne device se nayi photo chunein.");
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  // Helper to mirror the exact crop viewport inside preview cards (Desktop, Mobile, Circle)
  const renderMirroredImg = (targetW: number) => {
    if (!natSize.w || !natSize.h || !boxSize.w) return null;
    const ratio = targetW / boxSize.w;
    return (
      <img
        src={src}
        alt=""
        draggable={false}
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width: geom.dispW * ratio,
          height: geom.dispH * ratio,
          maxWidth: "none",
          maxHeight: "none",
          transform: `translate(calc(-50% + ${crop.offsetX * ratio}px), calc(-50% + ${crop.offsetY * ratio}px))`,
          userSelect: "none",
          pointerEvents: "none"
        }}
      />
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isBanner ? "Crop banner image" : "Crop profile photo"}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 120,
        background: "rgba(10, 10, 15, 0.94)",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "center",
        padding: "14px 12px calc(18px + env(safe-area-inset-bottom, 0px))",
        overscrollBehavior: "contain"
      }}
      onClick={e => {
        e.stopPropagation();
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: isBanner ? 580 : 420,
          maxHeight: "94dvh",
          overflowY: "auto",
          background: "#161622",
          border: "1px solid #3c3163",
          borderRadius: 18,
          padding: "14px 14px 16px",
          color: "#FFFFFF",
          boxShadow: "0 20px 50px rgba(0,0,0,0.65)"
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            paddingBottom: 10,
            borderBottom: "1px solid #2b2740"
          }}
        >
          <div>
            <div style={{ fontSize: 16, fontWeight: 800, color: "#FFFFFF" }}>
              {isBanner ? "Adjust Banner Image" : "Adjust Profile Photo"}
            </div>
            <div style={{ fontSize: 11.5, color: "#C4B5FD", marginTop: 2 }}>
              Drag to position · Pinch or slide to zoom
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Cancel crop"
            style={{
              background: "rgba(255,255,255,0.08)",
              color: "#FFFFFF",
              border: "1px solid rgba(255,255,255,0.16)",
              borderRadius: "50%",
              width: 34,
              height: 34,
              fontSize: 16,
              cursor: "pointer"
            }}
          >
            ✕
          </button>
        </div>

        {/* Interactive Crop Stage */}
        <div style={{ marginTop: 14, display: "flex", justifyContent: "center" }}>
          <div
            ref={stageRef}
            onMouseDown={onMouseDown}
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
            onTouchCancel={onTouchEnd}
            onWheel={onWheel}
            style={{
              position: "relative",
              width: isBanner ? "100%" : "min(270px, 76vw)",
              aspectRatio: isBanner ? `${BANNER_ASPECT}` : "1 / 1",
              background: "#0B0B10",
              borderRadius: isBanner ? 12 : 16,
              overflow: "hidden",
              touchAction: "none",
              userSelect: "none",
              cursor: imgLoaded ? "grab" : "default",
              border: "1.5px solid #7C3AED"
            }}
          >
            <img
              ref={imgRef}
              src={src}
              alt={isBanner ? "Banner crop source" : "Avatar crop source"}
              crossOrigin={isRemoteHttp ? "anonymous" : undefined}
              draggable={false}
              onLoad={e => {
                const el = e.currentTarget;
                setNatSize({ w: el.naturalWidth || el.width, h: el.naturalHeight || el.height });
                setImgLoaded(true);
                measureBoxes();
              }}
              onError={() => {
                setError("Image load nahi hui. Kripya apne device se valid image chunein.");
                setImgLoaded(false);
              }}
              style={{
                position: "absolute",
                left: "50%",
                top: "50%",
                width: imgLoaded ? geom.dispW : "100%",
                height: imgLoaded ? geom.dispH : "100%",
                maxWidth: "none",
                maxHeight: "none",
                objectFit: imgLoaded ? undefined : "contain",
                transform: imgLoaded
                  ? `translate(calc(-50% + ${crop.offsetX}px), calc(-50% + ${crop.offsetY}px))`
                  : "translate(-50%, -50%)",
                userSelect: "none",
                pointerEvents: "none"
              }}
            />

            {/* Overlay Guides */}
            {isBanner ? (
              <>
                {/* Top & bottom dimmer showing desktop wide-strip safe area */}
                <div
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    inset: 0,
                    pointerEvents: "none",
                    display: "flex",
                    flexDirection: "column"
                  }}
                >
                  <div style={{ flex: 1, background: "rgba(10,10,15,0.34)" }} />
                  <div
                    style={{
                      height: `${Math.round(DESKTOP_BANNER_SAFE_RATIO * 100)}%`,
                      borderTop: "1.5px dashed rgba(221,214,254,0.85)",
                      borderBottom: "1.5px dashed rgba(221,214,254,0.85)",
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "flex-end",
                      padding: "3px 6px"
                    }}
                  >
                    <span
                      style={{
                        fontSize: 9.5,
                        fontWeight: 700,
                        color: "#EDE9FE",
                        background: "rgba(15,15,24,0.68)",
                        padding: "1px 6px",
                        borderRadius: 6
                      }}
                    >
                      Desktop &amp; Mobile Safe Area
                    </span>
                  </div>
                  <div style={{ flex: 1, background: "rgba(10,10,15,0.34)" }} />
                </div>
              </>
            ) : (
              /* Circular Cutout Mask for Profile Photo */
              <div
                aria-hidden="true"
                style={{
                  position: "absolute",
                  inset: 0,
                  borderRadius: "50%",
                  border: "2px solid #A78BFA",
                  boxShadow: "0 0 0 9999px rgba(10, 10, 15, 0.66)",
                  pointerEvents: "none"
                }}
              />
            )}
          </div>
        </div>

        {/* Zoom Controls */}
        <div
          style={{
            marginTop: 14,
            display: "flex",
            alignItems: "center",
            gap: 8,
            background: "rgba(255,255,255,0.05)",
            padding: "8px 10px",
            borderRadius: 12,
            border: "1px solid #2b2740"
          }}
        >
          <button
            type="button"
            disabled={!imgLoaded || busy || crop.zoom <= MIN_ZOOM}
            onClick={() => applyZoom(crop.zoom - 0.15)}
            aria-label="Zoom out"
            style={{
              width: 32,
              height: 32,
              borderRadius: "50%",
              background: "#262238",
              color: "#FFFFFF",
              border: "1px solid #4c4175",
              fontSize: 18,
              lineHeight: 1,
              cursor: crop.zoom > MIN_ZOOM ? "pointer" : "default",
              opacity: crop.zoom > MIN_ZOOM ? 1 : 0.45,
              flexShrink: 0
            }}
          >
            −
          </button>
          <input
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.02}
            value={crop.zoom}
            disabled={!imgLoaded || busy}
            aria-label="Zoom level"
            onChange={e => applyZoom(parseFloat(e.target.value))}
            style={{
              flex: 1,
              accentColor: "#8B5CF6",
              cursor: "pointer"
            }}
          />
          <button
            type="button"
            disabled={!imgLoaded || busy || crop.zoom >= MAX_ZOOM}
            onClick={() => applyZoom(crop.zoom + 0.15)}
            aria-label="Zoom in"
            style={{
              width: 32,
              height: 32,
              borderRadius: "50%",
              background: "#262238",
              color: "#FFFFFF",
              border: "1px solid #4c4175",
              fontSize: 18,
              lineHeight: 1,
              cursor: crop.zoom < MAX_ZOOM ? "pointer" : "default",
              opacity: crop.zoom < MAX_ZOOM ? 1 : 0.45,
              flexShrink: 0
            }}
          >
            +
          </button>
          <span style={{ fontSize: 11.5, color: "#DDD6FE", minWidth: 34, textAlign: "right", fontWeight: 700 }}>
            {crop.zoom.toFixed(1)}×
          </span>
          <button
            type="button"
            disabled={!imgLoaded || busy}
            onClick={handleReset}
            style={{
              background: "transparent",
              color: "#C4B5FD",
              border: "1px solid #4c4175",
              borderRadius: 14,
              padding: "4px 9px",
              fontSize: 11.5,
              fontWeight: 700,
              cursor: "pointer",
              flexShrink: 0
            }}
          >
            Reset
          </button>
        </div>

        {/* Live Device Previews */}
        {isBanner ? (
          <div
            style={{
              marginTop: 12,
              display: "grid",
              gridTemplateColumns: "1.45fr 1fr",
              gap: 10,
              alignItems: "start"
            }}
          >
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#C4B5FD", marginBottom: 4 }}>
                Desktop Preview
              </div>
              <div
                ref={desktopPreviewRef}
                style={{
                  position: "relative",
                  width: "100%",
                  aspectRatio: "16 / 3.1",
                  borderRadius: 8,
                  overflow: "hidden",
                  background: "#0B0B10",
                  border: "1px solid #4c4175"
                }}
              >
                {imgLoaded && renderMirroredImg(previewWidths.desktop)}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#C4B5FD", marginBottom: 4 }}>
                Mobile Preview
              </div>
              <div
                ref={mobilePreviewRef}
                style={{
                  position: "relative",
                  width: "100%",
                  aspectRatio: `${BANNER_ASPECT}`,
                  borderRadius: 8,
                  overflow: "hidden",
                  background: "#0B0B10",
                  border: "1px solid #4c4175"
                }}
              >
                {imgLoaded && renderMirroredImg(previewWidths.mobile)}
              </div>
            </div>
          </div>
        ) : (
          <div
            style={{
              marginTop: 12,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 18,
              padding: "8px 0 2px"
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
              <div
                style={{
                  position: "relative",
                  width: 68,
                  height: 68,
                  borderRadius: "50%",
                  overflow: "hidden",
                  background: "#0B0B10",
                  border: "2px solid #8B5CF6"
                }}
              >
                {imgLoaded && renderMirroredImg(68)}
              </div>
              <span style={{ fontSize: 10.5, color: "#C4B5FD" }}>Profile</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div
                style={{
                  position: "relative",
                  width: 38,
                  height: 38,
                  borderRadius: "50%",
                  overflow: "hidden",
                  background: "#0B0B10",
                  border: "1.5px solid #8B5CF6",
                  flexShrink: 0
                }}
              >
                {imgLoaded && renderMirroredImg(38)}
              </div>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#FFFFFF", maxWidth: 150, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {displayName}
                </div>
                <div style={{ fontSize: 10.5, color: "#A1A1AA" }}>Feed &amp; Comments</div>
              </div>
            </div>
          </div>
        )}

        {error && (
          <p style={{ color: "#FCA5A5", fontSize: 12, lineHeight: 1.45, marginTop: 10, marginBottom: 0 }}>
            {error}
          </p>
        )}

        {/* Save / Cancel Actions */}
        <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
          <button
            type="button"
            disabled={!imgLoaded || busy}
            onClick={handleConfirm}
            style={{
              flex: 1,
              background: "linear-gradient(135deg, #7C3AED 0%, #4F46E5 100%)",
              color: "#FFFFFF",
              border: 0,
              borderRadius: 22,
              padding: "11px 16px",
              fontSize: 14,
              fontWeight: 700,
              cursor: !imgLoaded || busy ? "default" : "pointer",
              opacity: !imgLoaded || busy ? 0.6 : 1
            }}
          >
            {busy ? "Processing..." : "Save"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            style={{
              background: "#262238",
              color: "#FFFFFF",
              border: "1px solid #4c4175",
              borderRadius: 22,
              padding: "11px 18px",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer"
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
