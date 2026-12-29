import React, { useEffect, useState } from "react";
import { supabase, fetchChannelSubCount } from "../lib/supabase";
import type { ChannelVideo } from "./ChannelProfile";
import { MicIcon } from "./VoiceSearchModal";
import { SmartCardThumb } from "./VideoThumbFallback";
import { isOwnerEmail } from "../lib/ownerAnalytics";
import { extractYouTubeVideoId } from "../lib/youtube";
import { isEffectiveShortVideo } from "../lib/durations";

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
  onDeleteVideo?: (v: ChannelVideo) => void;
  onTurnOffIncognito: () => void;
  subscriberCount?: number;
  onSubCountChange?: (count: number) => void;
  onOpenMonetization?: () => void;
  onOpenOwnerDashboard?: () => void;
  canInstallApp?: boolean;
  onInstallApp?: () => void;
  iosInstallHint?: boolean;
  onOpenVoiceSearch?: () => void;
  missingThumbCount?: number;
  onBackfillThumbnails?: (
    onProgress: (done: number, total: number, healed: number) => void
  ) => Promise<{ total: number; healed: number; failed: number }>;
};

function cleanInitial(name: string): string {
  const s = (name || "").trim().replace(/^@+/, "");
  return s ? s.charAt(0).toUpperCase() : "U";
}

function VideoThumb({
  video,
  alt,
  aspectRatio = "16 / 9",
  compact = false,
  eager = true
}: {
  video: ChannelVideo;
  alt: string;
  aspectRatio?: string;
  compact?: boolean;
  eager?: boolean;
}) {
  return (
    <SmartCardThumb
      videoId={video.id}
      videoUrl={video.video_url}
      thumbnailUrl={video.thumbnail_url}
      ownerUserId={video.user_id}
      title={alt || video.title}
      aspectRatio={aspectRatio}
      compact={compact}
      eager={eager}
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
  userEmail,
  displayName,
  handle,
  avatarUrl,
  color,
  videos,
  historyIds,
  watchLaterIds,
  incognitoMode,
  privacyLikedPrivate,
  unreadNotifs = 0,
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
  onDeleteVideo,
  onTurnOffIncognito,
  subscriberCount = 0,
  onSubCountChange,
  onOpenMonetization,
  onOpenOwnerDashboard,
  canInstallApp = false,
  onInstallApp,
  iosInstallHint = false,
  onOpenVoiceSearch,
  missingThumbCount = 0,
  onBackfillThumbnails
}: Props) {
  const [likedIds, setLikedIds] = useState<string[]>([]);
  const [liveSubCount, setLiveSubCount] = useState(Math.max(0, Math.floor(subscriberCount || 0)));
  const [showLikedShortsList, setShowLikedShortsList] = useState(false);
  const [activeTab, setActiveTab] = useState<"videos" | "shorts" | "history" | "saved">("videos");
  const [backfillBusy, setBackfillBusy] = useState(false);
  const [backfillStatus, setBackfillStatus] = useState("");
  const [menuVideo, setMenuVideo] = useState<ChannelVideo | null>(null);

  useEffect(() => {
    setLiveSubCount(Math.max(0, Math.floor(subscriberCount || 0)));
  }, [subscriberCount]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const syncSubs = async () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      const res = await fetchChannelSubCount(userId);
      if (!cancelled && res.ok) {
        const clean = Math.max(0, res.count);
        setLiveSubCount(clean);
        onSubCountChange?.(clean);
      }
    };
    void syncSubs();
    const onFocusOrOnline = () => {
      if (document.visibilityState === "hidden") return;
      void syncSubs();
    };
    window.addEventListener("online", onFocusOrOnline);
    document.addEventListener("visibilitychange", onFocusOrOnline);
    return () => {
      cancelled = true;
      window.removeEventListener("online", onFocusOrOnline);
      document.removeEventListener("visibilitychange", onFocusOrOnline);
    };
  }, [userId, onSubCountChange]);

  useEffect(() => {
    if (!menuVideo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuVideo(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuVideo]);

  const runThumbBackfill = async () => {
    if (!onBackfillThumbnails || backfillBusy) return;
    setBackfillBusy(true);
    setBackfillStatus("Scanning...");
    try {
      const res = await onBackfillThumbnails((done, total, healed) => {
        setBackfillStatus(total === 0 ? "All set!" : `${done}/${total} (${healed} saved)`);
      });
      if (res.total === 0) {
        setBackfillStatus("All thumbnails up to date");
      } else {
        setBackfillStatus(`Saved ${res.healed}/${res.total} thumbnails`);
      }
    } catch {
      setBackfillStatus("Failed — try again");
    } finally {
      setBackfillBusy(false);
    }
  };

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
    .filter((v): v is ChannelVideo => Boolean(v));

  const likedVideos = likedIds
    .map(id => videos.find(v => v.id === id))
    .filter((v): v is ChannelVideo => Boolean(v));

  const likedShorts = likedVideos.filter(v => v.is_short);

  const watchLaterVideos = watchLaterIds
    .map(id => videos.find(v => v.id === id))
    .filter((v): v is ChannelVideo => Boolean(v));

  const myUploads = videos.filter(v => v.user_id === userId);
  const myLongVideos = myUploads.filter(v => !isEffectiveShortVideo(v, extractYouTubeVideoId(v.video_url)));
  const myShortVideos = myUploads.filter(v => isEffectiveShortVideo(v, extractYouTubeVideoId(v.video_url)));

  const fmtDur = (raw?: number | null) => {
    const s = Math.round(Number(raw || 0));
    if (!Number.isFinite(s) || s <= 0) return "";
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
    return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
  };

  const openItem = (v: ChannelVideo, shortList?: ChannelVideo[]) => {
    if (v.is_short) {
      onOpenShort(v, shortList && shortList.length > 0 ? shortList : videos.filter(x => x.is_short));
    } else {
      onOpenVideo(v);
    }
  };

  const safeSubs = Math.max(0, Math.floor(liveSubCount || 0));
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

      {/* 1. Privacy-Safe Profile Header (no plain-text email!) — tap avatar/name to open Public Channel */}
      <div style={{ padding: "20px 16px 14px", display: "flex", alignItems: "center", gap: 16 }}>
        <button
          type="button"
          onClick={onViewChannel}
          aria-label={`Open ${displayName} public channel`}
          style={{
            width: 76,
            height: 76,
            borderRadius: "50%",
            padding: 3,
            border: 0,
            background: "linear-gradient(135deg, #7C3AED 0%, #6366F1 60%, #A855F7 100%)",
            boxShadow: "0 0 20px rgba(124, 58, 237, 0.25)",
            flex: "none",
            cursor: "pointer"
          }}
        >
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={displayName}
              referrerPolicy="no-referrer"
              onError={e => { e.currentTarget.style.display = "none"; }}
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
        </button>

        <div
          role="button"
          tabIndex={0}
          onClick={onViewChannel}
          onKeyDown={e => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onViewChannel();
            }
          }}
          style={{ minWidth: 0, flex: 1, cursor: "pointer" }}
        >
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
            {fmt(safeSubs)} {safeSubs === 1 ? "subscriber" : "subscribers"} · {myUploads.length} {myUploads.length === 1 ? "Upload" : "Uploads"}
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

      {isOwnerEmail(userEmail) && onOpenOwnerDashboard && (
        <div style={{ padding: "0 16px 12px" }}>
          <button
            type="button"
            onClick={onOpenOwnerDashboard}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              background: "linear-gradient(135deg, #4C1D95 0%, #6D28D9 60%, #4F46E5 100%)",
              border: 0,
              borderRadius: 14,
              padding: "12px 14px",
              color: "#FFFFFF",
              cursor: "pointer",
              textAlign: "left",
              boxShadow: "0 6px 16px rgba(109, 40, 217, 0.22)"
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 0 }}>
              <span
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  background: "rgba(255,255,255,0.18)",
                  display: "grid",
                  placeItems: "center",
                  fontSize: 17,
                  flex: "none"
                }}
                aria-hidden="true"
              >
                🔒
              </span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: 800, color: "#FFFFFF" }}>
                  Owner Dashboard
                </div>
                <div style={{ fontSize: 11.5, color: "#E9D5FF", marginTop: 1 }}>
                  Private visitors, users, creators &amp; engagement analytics
                </div>
              </div>
            </div>
            <span style={{ color: "#FFFFFF", fontSize: 22, lineHeight: 1, flex: "none" }}>›</span>
          </button>
        </div>
      )}

      {/* YouTube-Style Profile Tabs directly below MIVO Studio • Earn */}
      <div
        role="tablist"
        aria-label="Profile sections"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          borderBottom: "1px solid #EDE9FE",
          background: "#FFFFFF",
          marginTop: 2,
          position: "sticky",
          top: "calc(56px + env(safe-area-inset-top, 0px))",
          zIndex: 20
        }}
      >
        {(
          [
            { key: "videos", label: "Videos" },
            { key: "shorts", label: "Shorts" },
            { key: "history", label: "History" },
            { key: "saved", label: "Saved" }
          ] as const
        ).map(tab => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.key)}
              style={{
                background: "none",
                border: 0,
                borderBottom: isActive ? "2.5px solid #6D28D9" : "2.5px solid transparent",
                color: isActive ? "#6D28D9" : "#6B7280",
                fontWeight: isActive ? 700 : 600,
                fontSize: 13.5,
                padding: "12px 4px 10px",
                cursor: "pointer",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                transition: "color 0.15s ease, border-color 0.15s ease"
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content Area */}
      <div style={{ padding: "14px 16px 8px" }}>
        {/* VIDEOS TAB (default — uploaded long videos first) */}
        {activeTab === "videos" && (
          <div role="tabpanel" aria-label="Videos">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: "#0F0F0F" }}>
                Your Videos ({myLongVideos.length})
              </span>
              {onBackfillThumbnails && (missingThumbCount > 0 || backfillStatus) && (
                <button
                  type="button"
                  disabled={backfillBusy}
                  onClick={() => void runThumbBackfill()}
                  style={{
                    background: backfillBusy ? "#EDE9FE" : "#6D28D9",
                    color: backfillBusy ? "#4C1D95" : "#FFFFFF",
                    border: 0,
                    borderRadius: 999,
                    padding: "5px 11px",
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: backfillBusy ? "wait" : "pointer",
                    whiteSpace: "nowrap"
                  }}
                >
                  {backfillBusy
                    ? backfillStatus || "Generating..."
                    : backfillStatus || `Generate Missing Thumbnails (${missingThumbCount})`}
                </button>
              )}
            </div>
            {myLongVideos.length === 0 ? (
              <div
                style={{
                  background: "#FAF8FF",
                  border: "1px solid #EDE9FE",
                  borderRadius: 14,
                  padding: "24px 16px",
                  textAlign: "center"
                }}
              >
                <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "#0F0F0F" }}>
                  No uploaded videos yet
                </p>
                <p style={{ margin: "6px 0 0", fontSize: 12.5, color: "#6B7280" }}>
                  Tap the <strong>+</strong> button below to upload a video or share a YouTube link.
                </p>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {myLongVideos.map(v => {
                  const durLabel = fmtDur(v.duration);
                  return (
                    <article
                      key={v.id}
                      onClick={() => openItem(v)}
                      style={{
                        display: "flex",
                        gap: 12,
                        cursor: "pointer",
                        alignItems: "flex-start"
                      }}
                    >
                      <div
                        style={{
                          position: "relative",
                          width: 148,
                          aspectRatio: "16 / 9",
                          borderRadius: 10,
                          overflow: "hidden",
                          background: "#F5F3FF",
                          border: "1px solid #EDE9FE",
                          flex: "none"
                        }}
                      >
                        <VideoThumb video={v} alt={v.title} />
                        {durLabel && (
                          <span
                            style={{
                              position: "absolute",
                              right: 5,
                              bottom: 5,
                              background: "rgba(0,0,0,0.82)",
                              color: "#FFFFFF",
                              fontSize: 10.5,
                              fontWeight: 700,
                              padding: "1px 5px",
                              borderRadius: 4
                            }}
                          >
                            {durLabel}
                          </span>
                        )}
                      </div>
                      <div style={{ minWidth: 0, flex: 1, paddingTop: 2, display: "flex", alignItems: "flex-start", gap: 4 }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              fontSize: 13.5,
                              fontWeight: 700,
                              color: "#0F0F0F",
                              lineHeight: 1.32,
                              display: "-webkit-box",
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: "vertical",
                              overflow: "hidden"
                            }}
                          >
                            {v.title}
                          </div>
                          <div style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>
                            {fmt(v.views || 0)} {Number(v.views || 0) === 1 ? "view" : "views"}
                          </div>
                        </div>
                        {onDeleteVideo && v.user_id === userId && (
                          <button
                            type="button"
                            aria-label={`More options for ${v.title}`}
                            title="More options"
                            onClick={e => {
                              e.stopPropagation();
                              setMenuVideo(v);
                            }}
                            style={{
                              background: "transparent",
                              color: "#4C1D95",
                              border: 0,
                              borderRadius: "50%",
                              width: 30,
                              height: 30,
                              fontSize: 19,
                              lineHeight: 1,
                              display: "grid",
                              placeItems: "center",
                              cursor: "pointer",
                              flex: "none",
                              marginTop: -2,
                              marginRight: -4
                            }}
                          >
                            ⋮
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SHORTS TAB (uploaded Shorts in clean 2-column grid) */}
        {activeTab === "shorts" && (
          <div role="tabpanel" aria-label="Shorts">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: "#0F0F0F" }}>
                Your Shorts ({myShortVideos.length})
              </span>
            </div>
            {myShortVideos.length === 0 ? (
              <div
                style={{
                  background: "#FAF8FF",
                  border: "1px solid #EDE9FE",
                  borderRadius: 14,
                  padding: "24px 16px",
                  textAlign: "center"
                }}
              >
                <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "#0F0F0F" }}>
                  No Shorts uploaded yet
                </p>
                <p style={{ margin: "6px 0 0", fontSize: 12.5, color: "#6B7280" }}>
                  Tap <strong>+</strong> to create or import a vertical 9:16 Short.
                </p>
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                  gap: 10
                }}
              >
                {myShortVideos.map(v => (
                  <article
                    key={v.id}
                    onClick={() => openItem(v, myShortVideos)}
                    style={{
                      position: "relative",
                      aspectRatio: "9 / 16",
                      borderRadius: 12,
                      overflow: "hidden",
                      background: "#F5F3FF",
                      border: "1px solid #EDE9FE",
                      cursor: "pointer"
                    }}
                  >
                    <VideoThumb video={v} alt={v.title} aspectRatio="9 / 16" />
                    <span
                      style={{
                        position: "absolute",
                        top: 8,
                        left: 8,
                        background: "#6D28D9",
                        color: "#FFFFFF",
                        fontSize: 10,
                        fontWeight: 700,
                        padding: "2px 7px",
                        borderRadius: 999,
                        zIndex: 2
                      }}
                    >
                      Shorts
                    </span>
                    {onDeleteVideo && v.user_id === userId && (
                      <button
                        type="button"
                        aria-label={`More options for ${v.title}`}
                        title="More options"
                        onClick={e => {
                          e.stopPropagation();
                          setMenuVideo(v);
                        }}
                        style={{
                          position: "absolute",
                          top: 6,
                          right: 6,
                          background: "rgba(15,15,22,0.62)",
                          color: "#FFFFFF",
                          border: "1px solid rgba(255,255,255,0.22)",
                          borderRadius: "50%",
                          width: 28,
                          height: 28,
                          fontSize: 16,
                          lineHeight: 1,
                          display: "grid",
                          placeItems: "center",
                          cursor: "pointer",
                          zIndex: 3
                        }}
                      >
                        ⋮
                      </button>
                    )}
                    <div
                      style={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        bottom: 0,
                        padding: "28px 9px 9px",
                        background: "linear-gradient(to top, rgba(0,0,0,0.86) 0%, rgba(0,0,0,0.38) 60%, transparent 100%)",
                        zIndex: 2
                      }}
                    >
                      <div
                        style={{
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: "#FFFFFF",
                          lineHeight: 1.28,
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                          textShadow: "0 1px 3px rgba(0,0,0,0.65)"
                        }}
                      >
                        {v.title}
                      </div>
                      <div style={{ fontSize: 11, color: "rgba(255,255,255,0.88)", marginTop: 3 }}>
                        {fmt(v.views || 0)} {Number(v.views || 0) === 1 ? "view" : "views"}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* HISTORY TAB */}
        {activeTab === "history" && (
          <div role="tabpanel" aria-label="History">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: "#0F0F0F" }}>
                Watch History ({historyVideos.length})
              </span>
              <button
                type="button"
                onClick={onOpenHistory}
                style={{
                  background: "none",
                  border: 0,
                  color: "#6D28D9",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  padding: 0
                }}
              >
                See all ›
              </button>
            </div>
            {historyVideos.length === 0 ? (
              <div
                style={{
                  background: "#FAF8FF",
                  border: "1px solid #EDE9FE",
                  borderRadius: 14,
                  padding: "24px 16px",
                  textAlign: "center"
                }}
              >
                <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "#0F0F0F" }}>
                  No watch history yet
                </p>
                <p style={{ margin: "6px 0 0", fontSize: 12.5, color: "#6B7280" }}>
                  Videos and Shorts you watch will show up here.
                </p>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {historyVideos.map(v => {
                  const durLabel = fmtDur(v.duration);
                  return (
                    <article
                      key={v.id}
                      onClick={() => openItem(v)}
                      style={{
                        display: "flex",
                        gap: 12,
                        cursor: "pointer",
                        alignItems: "flex-start"
                      }}
                    >
                      <div
                        style={{
                          position: "relative",
                          width: 140,
                          aspectRatio: "16 / 9",
                          borderRadius: 10,
                          overflow: "hidden",
                          background: "#F5F3FF",
                          border: "1px solid #EDE9FE",
                          flex: "none"
                        }}
                      >
                        <VideoThumb video={v} alt={v.title} />
                        <span
                          style={{
                            position: "absolute",
                            right: 5,
                            bottom: 5,
                            background: v.is_short ? "#6D28D9" : "rgba(0,0,0,0.82)",
                            color: "#FFFFFF",
                            fontSize: 10,
                            fontWeight: 700,
                            padding: "1px 5px",
                            borderRadius: 4
                          }}
                        >
                          {v.is_short ? "Short" : durLabel || fmt(v.views || 0)}
                        </span>
                      </div>
                      <div style={{ minWidth: 0, flex: 1, paddingTop: 2 }}>
                        <div
                          style={{
                            fontSize: 13,
                            fontWeight: 700,
                            color: "#0F0F0F",
                            lineHeight: 1.32,
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden"
                          }}
                        >
                          {v.title}
                        </div>
                        <div style={{ fontSize: 11.5, color: "#6B7280", marginTop: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {channelNameOf(v)}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SAVED TAB (Saved Videos + Liked Shorts + Playlists) */}
        {activeTab === "saved" && (
          <div role="tabpanel" aria-label="Saved">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: "#0F0F0F" }}>
                Saved Videos ({watchLaterVideos.length})
              </span>
              <button
                type="button"
                onClick={onOpenWatchLater}
                style={{
                  background: "none",
                  border: 0,
                  color: "#6D28D9",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  padding: 0
                }}
              >
                See all ›
              </button>
            </div>

            {watchLaterVideos.length === 0 ? (
              <div
                style={{
                  background: "#FAF8FF",
                  border: "1px solid #EDE9FE",
                  borderRadius: 14,
                  padding: "20px 16px",
                  textAlign: "center",
                  marginBottom: 14
                }}
              >
                <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: "#0F0F0F" }}>
                  No saved videos yet
                </p>
                <p style={{ margin: "5px 0 0", fontSize: 12.5, color: "#6B7280" }}>
                  Bookmark videos to watch them later right here.
                </p>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 16 }}>
                {watchLaterVideos.map(v => {
                  const durLabel = fmtDur(v.duration);
                  return (
                    <article
                      key={v.id}
                      onClick={() => openItem(v)}
                      style={{
                        display: "flex",
                        gap: 12,
                        cursor: "pointer",
                        alignItems: "flex-start"
                      }}
                    >
                      <div
                        style={{
                          position: "relative",
                          width: 140,
                          aspectRatio: "16 / 9",
                          borderRadius: 10,
                          overflow: "hidden",
                          background: "#F5F3FF",
                          border: "1px solid #EDE9FE",
                          flex: "none"
                        }}
                      >
                        <VideoThumb video={v} alt={v.title} />
                        <span
                          style={{
                            position: "absolute",
                            right: 5,
                            bottom: 5,
                            background: v.is_short ? "#6D28D9" : "rgba(0,0,0,0.82)",
                            color: "#FFFFFF",
                            fontSize: 10,
                            fontWeight: 700,
                            padding: "1px 5px",
                            borderRadius: 4
                          }}
                        >
                          {v.is_short ? "Short" : durLabel || fmt(v.views || 0)}
                        </span>
                      </div>
                      <div style={{ minWidth: 0, flex: 1, paddingTop: 2 }}>
                        <div
                          style={{
                            fontSize: 13,
                            fontWeight: 700,
                            color: "#0F0F0F",
                            lineHeight: 1.32,
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden"
                          }}
                        >
                          {v.title}
                        </div>
                        <div style={{ fontSize: 11.5, color: "#6B7280", marginTop: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {channelNameOf(v)}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Divider */}
            <div style={{ height: 1, background: "#EDE9FE", margin: "4px 0 12px" }} />

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: "#4C1D95" }}>More in Your Vault</span>
              <span style={{ fontSize: 11.5, color: "#6B7280" }}>
                {privacyLikedPrivate ? "Private" : "Public"}
              </span>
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
                  width: 64,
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
                {likedShorts[0] ? (
                  <VideoThumb video={likedShorts[0]} alt="Liked Shorts" compact />
                ) : (
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="#a78bfa">
                    <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
                  </svg>
                )}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>Liked Shorts</div>
                <div style={{ fontSize: 12, color: "#6B7280", marginTop: 1 }}>
                  {likedShorts.length} {likedShorts.length === 1 ? "Short" : "Shorts"} · {likedVideos.length} total {likedVideos.length === 1 ? "like" : "likes"}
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
                        <VideoThumb video={v} alt={v.title} compact />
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

            {/* Playlists */}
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
                  width: 64,
                  aspectRatio: "16 / 9",
                  borderRadius: 8,
                  background: "#F3E8FF",
                  display: "grid",
                  placeItems: "center",
                  flex: "none",
                  border: "1px solid rgba(124, 58, 237, 0.3)"
                }}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#5B21B6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 6h12M4 12h12M4 18h8" />
                  <path d="M18 14l4 2.5L18 19v-5z" />
                </svg>
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>Playlists</div>
                <div style={{ fontSize: 12, color: "#6B7280", marginTop: 1 }}>
                  Organize &amp; manage your collections
                </div>
              </div>
              <span style={{ color: "#5B21B6", fontSize: 18 }}>›</span>
            </div>
          </div>
        )}

        {/* Install MIVO App (auto-hidden once installed) */}
        {canInstallApp && onInstallApp && (
          <div style={{ marginTop: 16 }}>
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

      {menuVideo && (
        <div
          role="presentation"
          onClick={() => setMenuVideo(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 115,
            background: "rgba(10,10,15,0.52)",
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "center"
          }}
        >
          <div
            role="menu"
            onClick={e => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 520,
              background: "#FFFFFF",
              borderTopLeftRadius: 18,
              borderTopRightRadius: 18,
              padding: "10px 14px calc(18px + env(safe-area-inset-bottom, 0px))",
              boxShadow: "0 -12px 32px rgba(0,0,0,0.28)"
            }}
          >
            <div style={{ width: 38, height: 4, borderRadius: 99, background: "#D1D5DB", margin: "0 auto 10px" }} />
            <div
              style={{
                fontSize: 13.5,
                fontWeight: 700,
                color: "#0F0F0F",
                padding: "4px 6px 10px",
                borderBottom: "1px solid #F3F4F6",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis"
              }}
            >
              {menuVideo.title}
            </div>
            {onDeleteVideo && menuVideo.user_id === userId && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = menuVideo;
                  setMenuVideo(null);
                  onDeleteVideo(target);
                }}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "13px 8px",
                  background: "transparent",
                  border: 0,
                  borderRadius: 10,
                  color: "#DC2626",
                  fontSize: 14.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  textAlign: "left"
                }}
              >
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                  <path d="M10 11v6M14 11v6" />
                  <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                </svg>
                <span>Delete</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setMenuVideo(null)}
              style={{
                width: "100%",
                marginTop: 4,
                padding: "11px",
                background: "#F3E8FF",
                color: "#4C1D95",
                border: 0,
                borderRadius: 12,
                fontSize: 13.5,
                fontWeight: 700,
                cursor: "pointer"
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
