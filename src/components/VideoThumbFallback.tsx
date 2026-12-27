import { useEffect, useState } from "react";
import { extractYouTubeVideoId, resolveCleanThumbnail } from "../lib/youtube";
import {
  autoHealVideoThumbnail,
  getHealedThumbnailUrl,
  subscribeThumbnailHealed
} from "../lib/thumbnails";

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

export function ThumbLoadingBox({
  compact = false,
  aspectRatio
}: {
  compact?: boolean;
  aspectRatio?: string;
}) {
  return (
    <div
      aria-label="Loading thumbnail"
      style={{
        width: "100%",
        height: "100%",
        aspectRatio,
        background: "linear-gradient(135deg, #F5F3FF 0%, #EDE9FE 50%, #F5F3FF 100%)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden"
      }}
    >
      <svg
        viewBox="0 0 24 24"
        width={compact ? 16 : 26}
        height={compact ? 16 : 26}
        fill="rgba(109,40,217,0.32)"
        aria-hidden="true"
      >
        <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z" />
      </svg>
    </div>
  );
}

export function SmartCardThumb({
  videoId,
  videoUrl,
  thumbnailUrl,
  ownerUserId,
  title,
  aspectRatio,
  eager = false,
  compact = false,
  onDuration: _onDuration
}: {
  videoId?: string;
  videoUrl: string;
  thumbnailUrl?: string | null;
  ownerUserId?: string | null;
  title: string;
  aspectRatio?: string;
  eager?: boolean;
  compact?: boolean;
  onDuration?: (dur: number) => void;
}) {
  const [failed, setFailed] = useState(false);
  const [healedUrl, setHealedUrl] = useState<string | null>(() => getHealedThumbnailUrl(videoId));
  const [healFailed, setHealFailed] = useState(false);

  const isYt = Boolean(extractYouTubeVideoId(videoUrl));
  const { src: rawThumb, fallback: thumbFallback } = resolveCleanThumbnail(thumbnailUrl, videoUrl);
  const thumb = rawThumb || healedUrl || null;

  useEffect(() => {
    setFailed(false);
    setHealFailed(false);
    setHealedUrl(getHealedThumbnailUrl(videoId));
  }, [videoId, videoUrl, thumbnailUrl]);

  useEffect(() => {
    if (!videoId) return;
    return subscribeThumbnailHealed(videoId, url => {
      setHealedUrl(url);
      setFailed(false);
      setHealFailed(false);
    });
  }, [videoId]);

  const isOfflineNow = typeof navigator !== "undefined" && navigator.onLine === false;

  useEffect(() => {
    if (!videoId || !videoUrl || isYt) return;
    if (isOfflineNow) {
      setHealFailed(true);
      return;
    }
    if (rawThumb && !failed) return;
    if (healedUrl && !failed) return;
    let cancelled = false;
    void autoHealVideoThumbnail({
      videoId,
      videoUrl,
      ownerUserId,
      seekSeconds: 0.5
    }).then(url => {
      if (cancelled) return;
      if (url) {
        setHealedUrl(url);
        setFailed(false);
      } else {
        setHealFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [videoId, videoUrl, ownerUserId, isYt, isOfflineNow, rawThumb, healedUrl, failed]);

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
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          display: "block",
          background: "#F5F3FF",
          aspectRatio
        }}
      />
    );
  }

  if (!isYt && videoUrl && !healFailed && !isOfflineNow) {
    return <ThumbLoadingBox compact={compact} aspectRatio={aspectRatio} />;
  }

  return <MivoThumbFallback title={title} compact={compact} aspectRatio={aspectRatio} />;
}
