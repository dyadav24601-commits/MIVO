import React, { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { ChannelVideo } from "./ChannelProfile";
import { extractYouTubeVideoId, resolveCleanThumbnail } from "../lib/youtube";
import { MicIcon } from "./VoiceSearchModal";

type Props = {
  userId: string;
  userEmail: string;
  displayName: string;
  handle: string;
  avatarUrl?: string;
  color: string;
  videos: ChannelVideo[];
  historyIds: string[];
  watchLaterIds: string[];
  incognitoMode: boolean;
  privacyLikedPrivate: boolean;
  unreadNotifs?: number;
  channelNameOf: (v: ChannelVideo) => string;
  fmt: (n: number) => string;
  onOpenAccounts: () => void;
  onOpenNotifications: () => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onViewChannel: () => void;
  onOpenAccountRecovery: () => void;
  onOpenHistory: () => void;
  onOpenWatchLater: () => void;
  onOpenPlaylists: () => void;
  onOpenVideo: (v: ChannelVideo) => void;
  onOpenShort: (v: ChannelVideo, list: ChannelVideo[]) => void;
  onTurnOffIncognito: () => void;
  subscriberCount?: number;
  onOpenMonetization?: () => void;
  canInstallApp?: boolean;
  onInstallApp?: () => void;
  iosInstallHint?: boolean;
  onOpenVoiceSearch?: () => void;
};

function cleanInitial(name: string): string {
  const s = (name || "").trim().replace(/^@+/, "");
  return s ? s.charAt(0).toUpperCase() : "U";
}

function resolveThumb(v: ChannelVideo | undefined): string | null {
  if (!v) return null;
  return resolveCleanThumbnail(v.thumbnail_url, v.video_url).src;
}

function VideoThumb({
  video,
  alt,
  aspectRatio = "16 / 9"
}: {
  video: ChannelVideo;
  alt: string;
  aspectRatio?: string;
}) {
  const { src: thumb, fallback: thumbFallback } = resolveCleanThumbnail(
    video.thumbnail_url,
    video.video_url
  );
  const isYt = Boolean(extractYouTubeVideoId(video.video_url));
  if (thumb) {
    return (
      <img
        src={thumb}
        alt={alt}
        loading="lazy"
        onError={e => {
          if (thumbFallback && e.currentTarget.src !== thumbFallback) {
            e.currentTarget.src = thumbFallback;
          }
        }}
        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", aspectRatio }}
      />
    );
  }
  if (isYt) {
    return (
      <div style={{ width: "100%", height: "100%", background: "#F3E8FF", aspectRatio }} />
    );
  }
  return (
    <video
      src={`${video.video_url}#t=0.5`}
      preload="metadata"
      muted
      playsInline
      style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", aspectRatio }}
    />
  );
}

const glassPillStyle: React.CSSProperties = {
  flex: "none",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
  whiteSpace: "nowrap",
  background: "#F3E8FF",
  backdropFilter: "blur(8px)",
  WebkitBackdropFilter: "blur(8px)",
  color: "#0F0F0F",
  border: "1px solid #DDD6FE",
  borderRadius: 999,
  padding: "9px 14px",
  fontSize: 12.5,
  fontWeight: 600,
  cursor: "pointer"
};

export default function YouProfileTab({
  userId,
  displayName,
  handle,
  avatarUrl,
  color,
  videos,
  historyIds,
  watchLaterIds,
  incognitoMode,
  privacyLikedPrivate,
  unreadNotifs = 1,
  channelNameOf,
  fmt,
  onOpenAccounts,
  onOpenNotifications,
  onOpenSearch,
  onOpenSettings,
  onViewChannel,
  onOpenAccountRecovery,
  onOpenHistory,
  onOpenWatchLater,
  onOpenPlaylists,
  onOpenVideo,
  onOpenShort,
  onTurnOffIncognito,
  subscriberCount = 0,
  onOpenMonetization,
  canInstallApp = false,
  onInstallApp,
  iosInstallHint = false,
  onOpenVoiceSearch
}: Props) {
  const [likedIds, setLikedIds] = useState<string[]>([]);
  const [showLikedShortsList, setShowLikedShortsList] = useState(false);
  const [showUploadsList, setShowUploadsList] = useState(false);

  useEffect(() => {
    const sb = supabase;
    if (!sb || !userId) return;
    let cancelled = false;
    sb.from("likes")
      .select("video_id")
      .eq("user_id", userId)
      .eq("value", 1)
      .then(({ data, error }) => {
        if (cancelled || error || !data) return;
        setLikedIds((data as { video_id: string }[]).map(r => r.video_id));
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const historyVideos = historyIds
    .map(id => videos.find(v => v.id === id))
    .filter((v): v is ChannelVideo => Boolean(v))
    .slice(0, 15);

  const likedVideos = likedIds
    .map(id => videos.find(v => v.id === id))
    .filter((v): v is ChannelVideo => Boolean(v));

  const likedShorts = likedVideos.filter(v => v.is_short);

  const watchLaterVideos = watchLaterIds
    .map(id => videos.find(v => v.id === id))
    .filter((v): v is ChannelVideo => Boolean(v));

  const myUploads = videos.filter(v => v.user_id === userId);

  const openItem = (v: ChannelVideo) => {
    if (v.is_short) {
      onOpenShort(v, videos.filter(x => x.is_short));
    } else {
      onOpenVideo(v);
    }
  };

  const firstLikedShortThumb = resolveThumb(likedShorts[0]);
  const firstWatchLaterThumb = resolveThumb(watchLaterVideos[0]);
  const firstUploadThumb = resolveThumb(myUploads[0]);

  const safeSubs = Math.max(0, Math.floor(subscriberCount || 0));
  const levelLabel = safeSubs >= 100 ? "Level 2 • Partner Ready" : `Level 1 • ${fmt(safeSubs)}/100 Subs`;
  const displayHandle = handle.startsWith("@") ? handle : `@${handle}`;

  return (
    <section
      style={{
        minHeight: "calc(100dvh - 64px)",
        paddingBottom: "calc(110px + env(safe-area-inset-bottom, 0px))",
        background: "#FFFFFF",
        color: "#0F0F0F"
      }}
    >
      {/* Dedicated Top Header Bar */}
      <header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 30,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "calc(10px + env(safe-area-inset-top, 0px)) 14px 10px",
          background: "rgba(250, 248, 255, 0.96)",
          backdropFilter: "blur(10px)",
          borderBottom: "1px solid #EDE9FE"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <strong style={{ fontSize: 19, fontWeight: 800, color: "#0F0F0F", letterSpacing: "-0.02em" }}>
            Profile
          </strong>
          <span
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: "#ddd6fe",
              background: "#F3E8FF",
              border: "1px solid rgba(124, 58, 237, 0.25)",
              borderRadius: 999,
              padding: "2px 7px"
            }}
          >
            MIVO
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <button
            type="button"
            className="topicon"
            aria-label="Notifications"
            onClick={onOpenNotifications}
            style={{ position: "relative" }}
          >
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            {unreadNotifs > 0 && (
              <span
                style={{
                  position: "absolute",
                  top: 6,
                  right: 6,
                  minWidth: 16,
                  height: 16,
                  borderRadius: 999,
                  background: "#7C3AED",
                  color: "#fff",
                  fontSize: 10,
                  fontWeight: 800,
                  display: "grid",
                  placeItems: "center",
                  padding: "0 4px",
                  border: "1.5px solid #FFFFFF"
                }}
              >
                {unreadNotifs > 9 ? "9+" : unreadNotifs}
              </span>
            )}
          </button>

          <button
            type="button"
            className="topicon"
            aria-label="Search"
            onClick={onOpenSearch}
          >
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="7" />
              <path d="M21 21l-4.35-4.35" />
            </svg>
          </button>

          {onOpenVoiceSearch && (
            <button
              type="button"
              className="topicon"
              aria-label="Voice search"
              title="Voice search"
              onClick={onOpenVoiceSearch}
            >
              <MicIcon size={20} />
            </button>
          )}

          <button
            type="button"
            className="topicon"
            aria-label="Settings"
            onClick={onOpenSettings}
          >
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>
      </header>

      {/* Incognito active notice */}
      {incognitoMode && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            padding: "9px 14px",
            background: "#F3E8FF",
            borderBottom: "1px solid #C4B5FD",
            fontSize: 12.5,
            color: "#4C1D95"
          }}
        >
          <span>Incognito is on — history paused</span>
          <button
            type="button"
            onClick={onTurnOffIncognito}
            style={{
              background: "#7C3AED",
              color: "#fff",
              border: 0,
              borderRadius: 14,
              padding: "4px 10px",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer"
            }}
          >
            Turn off
          </button>
        </div>
      )}

      {/* 1. Privacy-Safe Profile Header (no plain-text email!) */}
      <div style={{ padding: "20px 16px 14px", display: "flex", alignItems: "center", gap: 16 }}>
        <div
          style={{
            width: 76,
            height: 76,
            borderRadius: "50%",
            padding: 3,
            background: "linear-gradient(135deg, #7C3AED 0%, #6366F1 60%, #A855F7 100%)",
            boxShadow: "0 0 20px rgba(124, 58, 237, 0.25)",
            flex: "none"
          }}
        >
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={displayName}
              style={{
                width: "100%",
                height: "100%",
                borderRadius: "50%",
                objectFit: "cover",
                display: "block",
                border: "2px solid #FFFFFF",
                boxSizing: "border-box"
              }}
            />
          ) : (
            <div
              style={{
                width: "100%",
                height: "100%",
                borderRadius: "50%",
                background: color,
                color: "#fff",
                display: "grid",
                placeItems: "center",
                fontSize: 28,
                fontWeight: 800,
                border: "2px solid #FFFFFF",
                boxSizing: "border-box"
              }}
            >
              {cleanInitial(displayName)}
            </div>
          )}
        </div>

        <div style={{ minWidth: 0, flex: 1 }}>
          <h1
            style={{
              margin: 0,
              fontSize: 22,
              fontWeight: 800,
              color: "#0F0F0F",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              letterSpacing: "-0.02em"
            }}
          >
            {displayName}
          </h1>
          <div
            style={{
              fontSize: 13.5,
              color: "#5B21B6",
              fontWeight: 500,
              marginTop: 2,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis"
            }}
          >
            {displayHandle}
          </div>
          <div style={{ fontSize: 12.5, color: "#6B7280", marginTop: 3 }}>
            {fmt(safeSubs)} {safeSubs === 1 ? "Subscriber" : "Subscribers"} · {myUploads.length} {myUploads.length === 1 ? "Upload" : "Uploads"}
          </div>
        </div>
      </div>

      {/* 2. Distinct MIVO Glass Action Pills */}
      <div
        style={{
          display: "flex",
          gap: 8,
          padding: "2px 16px 16px",
          overflowX: "auto",
          scrollbarWidth: "none"
        }}
      >
        <button type="button" onClick={onOpenAccounts} style={glassPillStyle}>
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#5B21B6" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />
          </svg>
          Switch Account
        </button>

        <button type="button" onClick={onViewChannel} style={glassPillStyle}>
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#5B21B6" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="8" r="4" />
            <path d="M4 20a8 8 0 0 1 16 0" />
          </svg>
          Public Channel
        </button>

        <button type="button" onClick={onOpenAccountRecovery} style={glassPillStyle}>
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#5B21B6" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 2l7 4v6c0 5-3.5 9.5-7 10-3.5-.5-7-5-7-10V6l7-4z" />
          </svg>
          Account &amp; Security
        </button>
      </div>

      {/* 3. Original "MIVO Creator Hub" Card with Purple-to-Indigo Gradient Border */}
      {onOpenMonetization && (
        <div style={{ padding: "0 16px 18px" }}>
          <div
            style={{
              padding: 1.5,
              borderRadius: 16,
              background: "linear-gradient(135deg, #7C3AED 0%, #6366F1 55%, #3B82F6 100%)",
              boxShadow: "0 8px 24px rgba(124, 58, 237, 0.22)"
            }}
          >
            <button
              type="button"
              onClick={onOpenMonetization}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                background: "linear-gradient(135deg, #FAF8FF 0%, #FFFFFF 100%)",
                border: 0,
                borderRadius: 14.5,
                padding: "14px",
                color: "#0F0F0F",
                cursor: "pointer",
                textAlign: "left"
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                <span
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    background: "linear-gradient(135deg, #7C3AED 0%, #6366F1 100%)",
                    color: "#fff",
                    display: "grid",
                    placeItems: "center",
                    flex: "none"
                  }}
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M9 8h6M9 11h6M13 8a3 3 0 0 1 0 6H9l5 4" />
                  </svg>
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 15, fontWeight: 800, color: "#0F0F0F" }}>
                      MIVO Studio • Earn
                    </span>
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        color: "#4C1D95",
                        background: "#EDE9FE",
                        border: "1px solid rgba(167, 139, 250, 0.45)",
                        borderRadius: 999,
                        padding: "2px 8px",
                        whiteSpace: "nowrap"
                      }}
                    >
                      {levelLabel}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: "#6B7280", marginTop: 3 }}>
                    MIVO Creator Hub · Track partner milestones
                  </div>
                </div>
              </div>
              <span style={{ color: "#5B21B6", fontSize: 22, lineHeight: 1, flex: "none" }}>›</span>
            </button>
          </div>
        </div>
      )}

      {/* Watch History Carousel */}
      <div style={{ padding: "2px 0 16px" }}>
        <button
          type="button"
          onClick={onOpenHistory}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            background: "none",
            border: 0,
            color: "#0F0F0F",
            padding: "6px 16px 10px",
            fontSize: 17,
            fontWeight: 700,
            cursor: "pointer"
          }}
        >
          <span>Watch History</span>
          <span style={{ color: "#5B21B6", fontSize: 13, fontWeight: 600 }}>See all ›</span>
        </button>

        {historyVideos.length === 0 ? (
          <p style={{ margin: "0 16px", fontSize: 13, color: "#6B7280" }}>
            No watch history yet. Videos and Shorts you watch will appear here.
          </p>
        ) : (
          <div
            style={{
              display: "flex",
              gap: 12,
              overflowX: "auto",
              padding: "0 16px 4px",
              scrollbarWidth: "none"
            }}
          >
            {historyVideos.map(v => (
              <article
                key={v.id}
                onClick={() => openItem(v)}
                style={{ width: 152, flex: "none", cursor: "pointer" }}
              >
                <div
                  style={{
                    position: "relative",
                    width: "100%",
                    aspectRatio: "16 / 9",
                    borderRadius: 10,
                    overflow: "hidden",
                    background: "#F5F3FF",
                    border: "1px solid #EDE9FE"
                  }}
                >
                  <VideoThumb video={v} alt={v.title} />
                  <span
                    style={{
                      position: "absolute",
                      right: 6,
                      bottom: 6,
                      background: "rgba(0,0,0,0.8)",
                      color: "#fff",
                      fontSize: 10,
                      fontWeight: 700,
                      padding: "2px 6px",
                      borderRadius: 4
                    }}
                  >
                    {v.is_short ? "Short" : fmt(v.views || 0)}
                  </span>
                </div>
                <div
                  style={{
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: "#0F0F0F",
                    marginTop: 6,
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                    overflow: "hidden",
                    lineHeight: 1.3
                  }}
                >
                  {v.title}
                </div>
                <div style={{ fontSize: 11, color: "#6B7280", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {channelNameOf(v)}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Divider */}
      <div style={{ height: 1, background: "#EDE9FE", margin: "2px 16px 14px" }} />

      {/* 4. My Vault Section (Saved Videos, Liked Shorts, My Uploads) */}
      <div style={{ padding: "0 16px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
          <div style={{ fontSize: 17, fontWeight: 800, letterSpacing: "-0.01em" }}>My Vault</div>
          <span style={{ fontSize: 11.5, color: "#6B7280" }}>
            {privacyLikedPrivate ? "Private" : "Public"}
          </span>
        </div>

        {/* Saved Videos */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "10px 12px",
            borderRadius: 12,
            background: "#FFFFFF",
            border: "1px solid #EDE9FE",
            marginBottom: 10,
            cursor: "pointer"
          }}
          onClick={onOpenWatchLater}
        >
          <div
            style={{
              width: 72,
              aspectRatio: "16 / 9",
              borderRadius: 8,
              overflow: "hidden",
              background: "#F3E8FF",
              display: "grid",
              placeItems: "center",
              flex: "none",
              border: "1px solid rgba(124, 58, 237, 0.3)"
            }}
          >
            {firstWatchLaterThumb ? (
              <img src={firstWatchLaterThumb} alt="Saved Videos" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            ) : (
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#5B21B6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
              </svg>
            )}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 14.5, fontWeight: 700 }}>Saved Videos</div>
            <div style={{ fontSize: 12, color: "#6B7280", marginTop: 2 }}>
              {watchLaterVideos.length} {watchLaterVideos.length === 1 ? "video" : "videos"} bookmarked
            </div>
          </div>
          <span style={{ color: "#5B21B6", fontSize: 18 }}>›</span>
        </div>

        {/* Liked Shorts */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "10px 12px",
            borderRadius: 12,
            background: "#FFFFFF",
            border: "1px solid #EDE9FE",
            marginBottom: showLikedShortsList ? 6 : 10,
            cursor: "pointer"
          }}
          onClick={() => setShowLikedShortsList(s => !s)}
        >
          <div
            style={{
              width: 72,
              aspectRatio: "16 / 9",
              borderRadius: 8,
              overflow: "hidden",
              background: "#F3E8FF",
              display: "grid",
              placeItems: "center",
              flex: "none",
              border: "1px solid rgba(124, 58, 237, 0.3)"
            }}
          >
            {firstLikedShortThumb ? (
              <img src={firstLikedShortThumb} alt="Liked Shorts" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            ) : (
              <svg viewBox="0 0 24 24" width="20" height="20" fill="#a78bfa">
                <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
              </svg>
            )}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 14.5, fontWeight: 700 }}>Liked Shorts</div>
            <div style={{ fontSize: 12, color: "#6B7280", marginTop: 2 }}>
              {likedShorts.length} {likedShorts.length === 1 ? "Short" : "Shorts"} · {likedVideos.length} total likes
            </div>
          </div>
          <span style={{ color: "#5B21B6", fontSize: 18 }}>
            {showLikedShortsList ? "⌄" : "›"}
          </span>
        </div>

        {showLikedShortsList && (
          <div style={{ margin: "0 0 12px 10px", paddingLeft: 10, borderLeft: "2px solid #7C3AED", display: "flex", flexDirection: "column", gap: 8 }}>
            {likedShorts.length === 0 ? (
              <p style={{ margin: 0, fontSize: 12.5, color: "#6B7280" }}>No liked Shorts yet.</p>
            ) : (
              likedShorts.slice(0, 12).map(v => (
                <div
                  key={v.id}
                  onClick={() => openItem(v)}
                  style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}
                >
                  <div style={{ width: 60, aspectRatio: "16 / 9", borderRadius: 6, overflow: "hidden", background: "#F3E8FF", flex: "none" }}>
                    <VideoThumb video={v} alt={v.title} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {v.title}
                    </div>
                    <div style={{ fontSize: 11, color: "#6B7280" }}>{channelNameOf(v)}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* My Uploads */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "10px 12px",
            borderRadius: 12,
            background: "#FFFFFF",
            border: "1px solid #EDE9FE",
            marginBottom: showUploadsList ? 6 : 10,
            cursor: "pointer"
          }}
          onClick={() => setShowUploadsList(s => !s)}
        >
          <div
            style={{
              width: 72,
              aspectRatio: "16 / 9",
              borderRadius: 8,
              overflow: "hidden",
              background: "#F3E8FF",
              display: "grid",
              placeItems: "center",
              flex: "none",
              border: "1px solid rgba(124, 58, 237, 0.3)"
            }}
          >
            {firstUploadThumb ? (
              <img src={firstUploadThumb} alt="My Uploads" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            ) : (
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#5B21B6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
            )}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 14.5, fontWeight: 700 }}>My Uploads</div>
            <div style={{ fontSize: 12, color: "#6B7280", marginTop: 2 }}>
              {myUploads.length} published {myUploads.length === 1 ? "item" : "items"}
            </div>
          </div>
          <span style={{ color: "#5B21B6", fontSize: 18 }}>
            {showUploadsList ? "⌄" : "›"}
          </span>
        </div>

        {showUploadsList && (
          <div style={{ margin: "0 0 12px 10px", paddingLeft: 10, borderLeft: "2px solid #7C3AED", display: "flex", flexDirection: "column", gap: 8 }}>
            {myUploads.length === 0 ? (
              <p style={{ margin: 0, fontSize: 12.5, color: "#6B7280" }}>You haven&apos;t published any videos or Shorts yet.</p>
            ) : (
              myUploads.slice(0, 12).map(v => (
                <div
                  key={v.id}
                  onClick={() => openItem(v)}
                  style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}
                >
                  <div style={{ width: 60, aspectRatio: "16 / 9", borderRadius: 6, overflow: "hidden", background: "#F3E8FF", flex: "none" }}>
                    <VideoThumb video={v} alt={v.title} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {v.title}
                    </div>
                    <div style={{ fontSize: 11, color: "#6B7280" }}>
                      {v.is_short ? "Short" : "Video"} · {fmt(v.views || 0)} views
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Playlists shortcut */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "10px 12px",
            borderRadius: 12,
            background: "#FFFFFF",
            border: "1px solid #EDE9FE",
            cursor: "pointer"
          }}
          onClick={onOpenPlaylists}
        >
          <div
            style={{
              width: 72,
              aspectRatio: "16 / 9",
              borderRadius: 8,
              background: "#F3E8FF",
              display: "grid",
              placeItems: "center",
              flex: "none",
              border: "1px solid rgba(124, 58, 237, 0.3)"
            }}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#5B21B6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 6h12M4 12h12M4 18h8" />
              <path d="M18 14l4 2.5L18 19v-5z" />
            </svg>
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 14.5, fontWeight: 700 }}>Playlists</div>
            <div style={{ fontSize: 12, color: "#6B7280", marginTop: 2 }}>
              Organize &amp; manage your collections
            </div>
          </div>
          <span style={{ color: "#5B21B6", fontSize: 18 }}>›</span>
        </div>

        {/* Install MIVO App (auto-hidden once installed) */}
        {canInstallApp && onInstallApp && (
          <div style={{ marginTop: 12 }}>
            <button
              type="button"
              onClick={onInstallApp}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "11px 12px",
                borderRadius: 12,
                background: "linear-gradient(135deg, #F3E8FF 0%, #FAF8FF 100%)",
                border: "1px solid rgba(124, 58, 237, 0.25)",
                color: "#0F0F0F",
                cursor: "pointer",
                textAlign: "left"
              }}
            >
              <img
                src="/icons/mivo-icon.svg"
                alt="MIVO"
                style={{ width: 40, height: 40, borderRadius: 10, flex: "none" }}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 14.5, fontWeight: 700 }}>Install MIVO App</div>
                <div style={{ fontSize: 12, color: "#5B21B6", marginTop: 2 }}>
                  Add to home screen for instant full-screen launch
                </div>
              </div>
              <span style={{ color: "#5B21B6", fontSize: 18 }}>›</span>
            </button>
            {iosInstallHint && (
              <p style={{ margin: "8px 4px 0", fontSize: 12, color: "#374151", lineHeight: 1.45 }}>
                On iPhone / iPad: tap <strong>Share</strong> in Safari, then choose <strong>Add to Home Screen</strong>.
              </p>
            )}
          </div>
        )}
      </div>
      <div style={{ height: "110px", width: "100%", flexShrink: 0 }} aria-hidden="true" />
    </section>
  );
}
