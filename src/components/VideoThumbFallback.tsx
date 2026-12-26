import { useEffect, useState } from "react";
import { extractYouTubeVideoId, resolveCleanThumbnail } from "../lib/youtube";

export function MivoThumbFallback({
  title,
  compact = false,
  aspectRatio
}: {
  title: string;
  compact?: boolean;
  aspectRatio?: string;
}) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        aspectRatio,
        background: "linear-gradient(135deg, #6D28D9 0%, #4F46E5 55%, #312E81 100%)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: compact ? "4px" : "12px 14px",
        textAlign: "center",
        gap: compact ? 0 : 8,
        position: "relative",
        overflow: "hidden"
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: compact ? 22 : 40,
          height: compact ? 22 : 40,
          borderRadius: compact ? 7 : 12,
          background: "rgba(255,255,255,0.18)",
          border: "1px solid rgba(255,255,255,0.3)",
          display: "grid",
          placeItems: "center",
          flex: "none"
        }}
      >
        <svg
          viewBox="0 0 24 24"
          width={compact ? 11 : 19}
          height={compact ? 11 : 19}
          fill="#ffffff"
          aria-hidden="true"
        >
          <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z" />
        </svg>
      </div>
      {!compact && (
        <div
          style={{
            color: "#ffffff",
            fontSize: 12.5,
            fontWeight: 700,
            lineHeight: 1.28,
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            maxWidth: "92%",
            textShadow: "0 1px 4px rgba(0,0,0,0.28)"
          }}
        >
          {title}
        </div>
      )}
    </div>
  );
}

export function SmartCardThumb({
  videoId,
  videoUrl,
  thumbnailUrl,
  title,
  aspectRatio,
  eager = false,
  compact = false,
  onDuration
}: {
  videoId?: string;
  videoUrl: string;
  thumbnailUrl?: string | null;
  title: string;
  aspectRatio?: string;
  eager?: boolean;
  compact?: boolean;
  onDuration?: (dur: number) => void;
}) {
  const [failed, setFailed] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const isYt = Boolean(extractYouTubeVideoId(videoUrl));
  const { src: thumb, fallback: thumbFallback } = resolveCleanThumbnail(thumbnailUrl, videoUrl);

  useEffect(() => {
    setFailed(false);
    setVideoFailed(false);
  }, [videoId, videoUrl, thumbnailUrl]);

  if (thumb && !failed) {
    return (
      <img
        src={thumb}
        alt={title}
        loading={eager ? "eager" : "lazy"}
        decoding={eager ? "sync" : "async"}
        onLoad={e => {
          const nw = e.currentTarget.naturalWidth;
          if (thumbFallback && (nw === 0 || nw === 120) && e.currentTarget.src !== thumbFallback) {
            e.currentTarget.src = thumbFallback;
          } else if ((nw === 0 || nw === 120) && !thumbFallback) {
            setFailed(true);
          } else if (nw === 120 && e.currentTarget.src === thumbFallback) {
            setFailed(true);
          }
        }}
        onError={e => {
          if (thumbFallback && e.currentTarget.src !== thumbFallback) {
            e.currentTarget.src = thumbFallback;
          } else {
            setFailed(true);
          }
        }}
        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", aspectRatio }}
      />
    );
  }

  if (!isYt && videoUrl && !videoFailed) {
    const frameSrc = videoUrl.includes("#") ? videoUrl : `${videoUrl}#t=0.5`;
    return (
      <video
        src={frameSrc}
        preload="metadata"
        muted
        playsInline
        className="w-full h-full object-cover"
        onLoadedMetadata={e => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) onDuration?.(d);
        }}
        onError={() => setVideoFailed(true)}
        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", aspectRatio }}
      />
    );
  }

  return <MivoThumbFallback title={title} compact={compact} aspectRatio={aspectRatio} />;
}
