import { useEffect, useRef, useState } from "react";
import { extractYouTubeVideoId, resolveCleanThumbnail } from "../lib/youtube";
import {
  autoHealVideoThumbnail,
  getHealedThumbnailUrl,
  subscribeThumbnailHealed
} from "../lib/thumbnails";
import {
  isIdriveMediaUrl,
  requestSignedMediaUrl,
  useResolvedMediaState,
  useResolvedMediaUrl
} from "../lib/mediaUrls";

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
  const [videoFrameFailed, setVideoFrameFailed] = useState(false);
  const [fallbackStep, setFallbackStep] = useState(0);
  const [healedUrl, setHealedUrl] = useState<string | null>(() => getHealedThumbnailUrl(videoId));
  const [signedOverrideThumb, setSignedOverrideThumb] = useState<string | null>(null);
  const [signedOverrideVideo, setSignedOverrideVideo] = useState<string | null>(null);
  const thumbResignTriedRef = useRef(false);
  const videoResignTriedRef = useRef(false);

  const ytId = extractYouTubeVideoId(videoUrl);
  const isYt = Boolean(ytId);
  const { src: rawThumb, fallback: thumbFallback } = resolveCleanThumbnail(thumbnailUrl, videoUrl);
  const thumbState = useResolvedMediaState(rawThumb);
  const resolvedThumb = thumbState.url;
  const resolvedHealed = useResolvedMediaUrl(healedUrl);
  const videoState = useResolvedMediaState(!isYt ? videoUrl : "");
  const resolvedVideo = videoState.url;
  const ytMqFallback = ytId ? `https://img.youtube.com/vi/${encodeURIComponent(ytId)}/mqdefault.jpg` : null;

  const isThumbSigning = Boolean(rawThumb && isIdriveMediaUrl(rawThumb) && thumbState.loading && !signedOverrideThumb);
  const primaryThumb = signedOverrideThumb || (rawThumb ? resolvedThumb : resolvedHealed) || null;
  const candidateSrcs = [primaryThumb, thumbFallback, ytMqFallback].filter(
    (u, idx, arr): u is string => Boolean(u) && arr.indexOf(u) === idx
  );
  const activeThumb = candidateSrcs[fallbackStep] || null;
  const effectiveVideoUrl = signedOverrideVideo || resolvedVideo;

  useEffect(() => {
    setFailed(false);
    setVideoFrameFailed(false);
    setFallbackStep(0);
    setSignedOverrideThumb(null);
    setSignedOverrideVideo(null);
    thumbResignTriedRef.current = false;
    videoResignTriedRef.current = false;
    setHealedUrl(getHealedThumbnailUrl(videoId));
  }, [videoId, videoUrl, thumbnailUrl]);

  useEffect(() => {
    if (!videoId) return;
    return subscribeThumbnailHealed(videoId, url => {
      setHealedUrl(url);
      setFailed(false);
      setFallbackStep(0);
    });
  }, [videoId]);

  const isOfflineNow = typeof navigator !== "undefined" && navigator.onLine === false;

  useEffect(() => {
    if (!videoId || !effectiveVideoUrl || isYt || isOfflineNow) return;
    if (isThumbSigning) return;
    if (primaryThumb && !failed) return;
    let cancelled = false;
    void autoHealVideoThumbnail({
      videoId,
      videoUrl: effectiveVideoUrl,
      ownerUserId,
      seekSeconds: 0.5
    }).then(url => {
      if (cancelled || !url) return;
      setHealedUrl(url);
      setFailed(false);
      setFallbackStep(0);
    });
    return () => {
      cancelled = true;
    };
  }, [videoId, effectiveVideoUrl, ownerUserId, isYt, isOfflineNow, isThumbSigning, primaryThumb, failed]);

  const advanceOrFail = () => {
    if (rawThumb && isIdriveMediaUrl(rawThumb) && !thumbResignTriedRef.current && !isOfflineNow) {
      thumbResignTriedRef.current = true;
      void requestSignedMediaUrl(rawThumb, true).then(fresh => {
        if (fresh) {
          setSignedOverrideThumb(fresh);
          setFailed(false);
          setFallbackStep(0);
        } else if (fallbackStep + 1 < candidateSrcs.length) {
          setFallbackStep(s => s + 1);
        } else {
          setFailed(true);
        }
      });
      return;
    }
    if (fallbackStep + 1 < candidateSrcs.length) {
      setFallbackStep(s => s + 1);
    } else {
      setFailed(true);
    }
  };

  if (isThumbSigning) {
    return <ThumbLoadingBox compact={compact} aspectRatio={aspectRatio} />;
  }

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

  // Fallback for direct uploaded videos / Shorts: render first video frame instead of a blank purple box
  if (!isYt && effectiveVideoUrl && !videoFrameFailed && !isOfflineNow) {
    const frameSrc = effectiveVideoUrl.includes("#")
      ? effectiveVideoUrl
      : `${effectiveVideoUrl}#t=0.5`;
    return (
      <video
        key={frameSrc}
        src={frameSrc}
        preload="metadata"
        muted
        playsInline
        aria-label={title}
        onError={() => {
          if (isIdriveMediaUrl(videoUrl) && !videoResignTriedRef.current) {
            videoResignTriedRef.current = true;
            void requestSignedMediaUrl(videoUrl, true).then(fresh => {
              if (fresh) setSignedOverrideVideo(fresh);
              else setVideoFrameFailed(true);
            });
            return;
          }
          setVideoFrameFailed(true);
        }}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          display: "block",
          background: "#000",
          pointerEvents: "none",
          aspectRatio
        }}
      />
    );
  }

  if (!isYt && isIdriveMediaUrl(videoUrl) && videoState.loading && !isOfflineNow) {
    return <ThumbLoadingBox compact={compact} aspectRatio={aspectRatio} />;
  }

  return <MivoThumbFallback title={title} compact={compact} aspectRatio={aspectRatio} />;
}
