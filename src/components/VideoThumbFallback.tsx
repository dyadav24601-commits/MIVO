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
  const [fallbackStep, setFallbackStep] = useState(0);
  const [healedUrl, setHealedUrl] = useState<string | null>(() => getHealedThumbnailUrl(videoId));
  const [healFailed, setHealFailed] = useState(false);

  const ytId = extractYouTubeVideoId(videoUrl);
  const isYt = Boolean(ytId);
  const { src: rawThumb, fallback: thumbFallback } = resolveCleanThumbnail(thumbnailUrl, videoUrl);
  const ytMqFallback = ytId ? `https://img.youtube.com/vi/${encodeURIComponent(ytId)}/mqdefault.jpg` : null;
  const candidateSrcs = [rawThumb || healedUrl || null, thumbFallback, ytMqFallback].filter(
    (u, idx, arr): u is string => Boolean(u) && arr.indexOf(u) === idx
  );
  const activeThumb = candidateSrcs[fallbackStep] || null;

  useEffect(() => {
    setFailed(false);
    setFallbackStep(0);
    setHealFailed(false);
    setHealedUrl(getHealedThumbnailUrl(videoId));
  }, [videoId, videoUrl, thumbnailUrl]);

  useEffect(() => {
    if (!videoId) return;
    return subscribeThumbnailHealed(videoId, url => {
      setHealedUrl(url);
      setFailed(false);
      setFallbackStep(0);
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
    // Safety timeout so a stalled video metadata/frame capture never leaves a blank box
    const timeoutId = window.setTimeout(() => {
      if (!cancelled) setHealFailed(true);
    }, 8000);
    void autoHealVideoThumbnail({
      videoId,
      videoUrl,
      ownerUserId,
      seekSeconds: 0.5
    }).then(url => {
      window.clearTimeout(timeoutId);
      if (cancelled) return;
      if (url) {
        setHealedUrl(url);
        setFailed(false);
        setFallbackStep(0);
      } else {
        setHealFailed(true);
      }
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [videoId, videoUrl, ownerUserId, isYt, isOfflineNow, rawThumb, healedUrl, failed]);

  const advanceOrFail = () => {
    if (fallbackStep + 1 < candidateSrcs.length) {
      setFallbackStep(s => s + 1);
    } else {
      setFailed(true);
    }
  };

  if (activeThumb && !failed) {
    return (
      <img
        key={activeThumb}
        src={activeThumb}
        alt={title}
        loading={eager ? "eager" : "lazy"}
        decoding={eager ? "sync" : "async"}
        onLoad={e => {
          const nw = e.currentTarget.naturalWidth;
          if (nw === 0 || (isYt && nw === 120)) {
            advanceOrFail();
          }
        }}
        onError={advanceOrFail}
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
