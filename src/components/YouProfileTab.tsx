import React, { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { ChannelVideo } from "./ChannelProfile";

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
};

function cleanInitial(name: string): string {
  const s = (name || "").trim().replace(/^@+/, "");
  return s ? s.charAt(0).toUpperCase() : "U";
}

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
  onOpenMonetization
}: Props) {
  const [likedIds, setLikedIds] = useState<string[]>([]);
  const [showLikedList, setShowLikedList] = useState(false);
  const [likedMenuOpen, setLikedMenuOpen] = useState(false);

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

  const watchLaterVideos = watchLaterIds
    .map(id => videos.find(v => v.id === id))
    .filter((v): v is ChannelVideo => Boolean(v));

  const openItem = (v: ChannelVideo) => {
    if (v.is_short) {
      onOpenShort(v, videos.filter(x => x.is_short));
    } else {
      onOpenVideo(v);
    }
  };

  const firstLikedThumb = likedVideos[0]?.thumbnail_url || null;
  const firstWatchLaterThumb = watchLaterVideos[0]?.thumbnail_url || null;

  return (
    <section style={{ minHeight: "calc(100dvh - 64px)", paddingBottom: 88, background: "#0f0f0f", color: "#fff" }}>
      {/* Dedicated Top Header Bar */}
      <header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 30,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "10px 14px",
          background: "rgba(15,15,15,0.95)",
          backdropFilter: "blur(8px)",
          borderBottom: "1px solid #1f1f2b"
        }}
      >
        <button
          type="button"
          onClick={onOpenAccounts}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            background: "none",
            border: 0,
            color: "#fff",
            fontSize: 18,
            fontWeight: 700,
            cursor: "pointer",
            padding: "4px 2px"
          }}
          aria-label="Switch accounts"
        >
          <span>Accounts</span>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <button
            type="button"
            className="topicon"
            aria-label="Notifications"
            onClick={onOpenNotifications}
            style={{ position: "relative" }}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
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
                  background: "#ef4444",
                  color: "#fff",
                  fontSize: 10,
                  fontWeight: 800,
                  display: "grid",
                  placeItems: "center",
                  padding: "0 4px",
                  border: "1.5px solid #0f0f0f"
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
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="7" />
              <path d="M21 21l-4.35-4.35" />
            </svg>
          </button>

          <button
            type="button"
            className="topicon"
            aria-label="Settings"
            onClick={onOpenSettings}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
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
            background: "#231b35",
            borderBottom: "1px solid #4c3a80",
            fontSize: 12.5,
            color: "#e9d5ff"
          }}
        >
          <span>🕶️ Incognito is on — history paused</span>
          <button
            type="button"
            onClick={onTurnOffIncognito}
            style={{
              background: "#8b5cf6",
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

      {/* User Info Section */}
      <div style={{ padding: "18px 16px 14px", display: "flex", alignItems: "center", gap: 16 }}>
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={displayName}
            style={{
              width: 72,
              height: 72,
              borderRadius: "50%",
              objectFit: "cover",
              border: "2px solid #8b5cf6",
              flex: "none"
            }}
          />
        ) : (
          <div
            style={{
              width: 72,
              height: 72,
              borderRadius: "50%",
              background: color,
              color: "#fff",
              display: "grid",
              placeItems: "center",
              fontSize: 30,
              fontWeight: 800,
              border: "2px solid #8b5cf6",
              flex: "none"
            }}
          >
            {cleanInitial(displayName)}
          </div>
        )}

        <div style={{ minWidth: 0, flex: 1 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {displayName}
          </h1>
          <div style={{ fontSize: 13.5, color: "#a1a1aa", marginTop: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {handle} · {fmt(subscriberCount)} {subscriberCount === 1 ? "subscriber" : "subscribers"}
          </div>
          <div style={{ fontSize: 12, color: "#71717a", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {userEmail}
          </div>
        </div>
      </div>

      {/* MIVO Studio • Earn Entry Point */}
      {onOpenMonetization && (
        <div style={{ padding: "0 16px 14px" }}>
          <button
            type="button"
            onClick={onOpenMonetization}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              background: "linear-gradient(135deg, #1b172a 0%, #151520 100%)",
              border: "1px solid rgba(124, 58, 237, 0.45)",
              borderRadius: 14,
              padding: "12px 14px",
              color: "#fff",
              cursor: "pointer",
              textAlign: "left"
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
              <span
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  background: "#7C3AED",
                  color: "#fff",
                  display: "grid",
                  placeItems: "center",
                  flex: "none"
                }}
              >
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M9 8h6M9 11h6M13 8a3 3 0 0 1 0 6H9l5 4" />
                </svg>
              </span>
              <span style={{ minWidth: 0 }}>
                <span style={{ display: "block", fontSize: 14.5, fontWeight: 700, color: "#fff" }}>
                  MIVO Studio • Earn
                </span>
                <span style={{ display: "block", fontSize: 12, color: "#c4b5fd", marginTop: 1 }}>
                  Track milestones &amp; Creator Partner Program
                </span>
              </span>
            </div>
            <span style={{ color: "#c4b5fd", fontSize: 20, lineHeight: 1, flex: "none" }}>›</span>
          </button>
        </div>
      )}

      {/* Two Pill Buttons side-by-side */}
      <div style={{ display: "flex", gap: 10, padding: "0 16px 18px" }}>
        <button
          type="button"
          onClick={onViewChannel}
          style={{
            flex: 1,
            background: "#272736",
            color: "#fff",
            border: "1px solid #39394b",
            borderRadius: 999,
            padding: "10px 14px",
            fontSize: 13.5,
            fontWeight: 700,
            cursor: "pointer"
          }}
        >
          View channel
        </button>
        <button
          type="button"
          onClick={onOpenAccountRecovery}
          style={{
            flex: 1,
            background: "#272736",
            color: "#fff",
            border: "1px solid #39394b",
            borderRadius: 999,
            padding: "10px 14px",
            fontSize: 13.5,
            fontWeight: 700,
            cursor: "pointer"
          }}
        >
          Account &amp; Recovery
        </button>
      </div>

      {/* History Section */}
      <div style={{ padding: "4px 0 18px" }}>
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
            color: "#fff",
            padding: "8px 16px 10px",
            fontSize: 18,
            fontWeight: 700,
            cursor: "pointer"
          }}
        >
          <span>History</span>
          <span style={{ color: "#a1a1aa", fontSize: 18 }}>›</span>
        </button>

        {historyVideos.length === 0 ? (
          <p style={{ margin: "0 16px", fontSize: 13, color: "#9ca3af" }}>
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
                style={{
                  width: 156,
                  flex: "none",
                  cursor: "pointer"
                }}
              >
                <div
                  style={{
                    position: "relative",
                    width: "100%",
                    aspectRatio: "16 / 9",
                    borderRadius: 10,
                    overflow: "hidden",
                    background: "#1c1c28"
                  }}
                >
                  {v.thumbnail_url ? (
                    <img
                      src={v.thumbnail_url}
                      alt={v.title}
                      loading="lazy"
                      style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                    />
                  ) : (
                    <video
                      src={`${v.video_url}#t=0.5`}
                      preload="metadata"
                      muted
                      playsInline
                      style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                    />
                  )}
                  <span
                    style={{
                      position: "absolute",
                      right: 6,
                      bottom: 6,
                      background: "rgba(0,0,0,0.8)",
                      color: "#fff",
                      fontSize: 10.5,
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
                    fontSize: 13,
                    fontWeight: 600,
                    color: "#fff",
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
                <div style={{ fontSize: 11.5, color: "#9ca3af", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {channelNameOf(v)}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Divider */}
      <div style={{ height: 1, background: "#1f1f2b", margin: "2px 16px 14px" }} />

      {/* Library Section */}
      <div style={{ padding: "0 16px" }}>
        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Library</div>

        {/* Liked videos */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "8px 0",
            cursor: "pointer",
            position: "relative"
          }}
          onClick={() => setShowLikedList(s => !s)}
        >
          <div
            style={{
              width: 82,
              aspectRatio: "16 / 9",
              borderRadius: 8,
              overflow: "hidden",
              background: "#231b35",
              display: "grid",
              placeItems: "center",
              flex: "none",
              border: "1px solid #39394b"
            }}
          >
            {firstLikedThumb ? (
              <img src={firstLikedThumb} alt="Liked videos" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            ) : (
              <svg viewBox="0 0 24 24" width="22" height="22" fill="#a78bfa">
                <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
              </svg>
            )}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Liked videos</div>
            <div style={{ fontSize: 12.5, color: "#a1a1aa", marginTop: 2 }}>
              {privacyLikedPrivate ? "Private" : "Public"} · {likedVideos.length} videos
            </div>
          </div>
          <button
            type="button"
            aria-label="Liked videos options"
            onClick={e => {
              e.stopPropagation();
              setLikedMenuOpen(o => !o);
            }}
            style={{
              background: "none",
              border: 0,
              color: "#d4d4d8",
              fontSize: 20,
              padding: "4px 8px",
              cursor: "pointer"
            }}
          >
            ⋮
          </button>

          {likedMenuOpen && (
            <div
              onClick={e => e.stopPropagation()}
              style={{
                position: "absolute",
                right: 4,
                top: 52,
                zIndex: 20,
                background: "#232332",
                border: "1px solid #3c3c52",
                borderRadius: 10,
                padding: 6,
                minWidth: 170,
                boxShadow: "0 10px 28px rgba(0,0,0,0.55)"
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setLikedMenuOpen(false);
                  setShowLikedList(true);
                }}
                style={{ width: "100%", textAlign: "left", background: "none", border: 0, color: "#fff", padding: "9px 10px", fontSize: 13, cursor: "pointer" }}
              >
                View liked videos
              </button>
              <button
                type="button"
                onClick={() => {
                  setLikedMenuOpen(false);
                  onOpenSettings();
                }}
                style={{ width: "100%", textAlign: "left", background: "none", border: 0, color: "#fff", padding: "9px 10px", fontSize: 13, cursor: "pointer" }}
              >
                Privacy settings
              </button>
            </div>
          )}
        </div>

        {/* Expandable liked videos list */}
        {showLikedList && (
          <div style={{ margin: "6px 0 12px 6px", paddingLeft: 10, borderLeft: "2px solid #8b5cf6", display: "flex", flexDirection: "column", gap: 8 }}>
            {likedVideos.length === 0 ? (
              <p style={{ margin: 0, fontSize: 12.5, color: "#9ca3af" }}>No liked videos yet.</p>
            ) : (
              likedVideos.slice(0, 12).map(v => (
                <div
                  key={v.id}
                  onClick={() => openItem(v)}
                  style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}
                >
                  <div style={{ width: 64, aspectRatio: "16 / 9", borderRadius: 6, overflow: "hidden", background: "#1c1c28", flex: "none" }}>
                    {v.thumbnail_url ? (
                      <img src={v.thumbnail_url} alt={v.title} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    ) : (
                      <video src={`${v.video_url}#t=0.5`} preload="metadata" muted playsInline style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    )}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {v.title}
                    </div>
                    <div style={{ fontSize: 11.5, color: "#9ca3af" }}>{channelNameOf(v)}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Watch later */}
        <div
          style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", cursor: "pointer" }}
          onClick={onOpenWatchLater}
        >
          <div
            style={{
              width: 82,
              aspectRatio: "16 / 9",
              borderRadius: 8,
              overflow: "hidden",
              background: "#1c1c28",
              display: "grid",
              placeItems: "center",
              flex: "none",
              border: "1px solid #39394b"
            }}
          >
            {firstWatchLaterThumb ? (
              <img src={firstWatchLaterThumb} alt="Watch later" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            ) : (
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#c4b5fd" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
            )}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Watch later</div>
            <div style={{ fontSize: 12.5, color: "#a1a1aa", marginTop: 2 }}>
              {watchLaterVideos.length} saved videos
            </div>
          </div>
          <span style={{ color: "#a1a1aa", fontSize: 18 }}>›</span>
        </div>

        {/* Playlists */}
        <div
          style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", cursor: "pointer" }}
          onClick={onOpenPlaylists}
        >
          <div
            style={{
              width: 82,
              aspectRatio: "16 / 9",
              borderRadius: 8,
              background: "#1c1c28",
              display: "grid",
              placeItems: "center",
              flex: "none",
              border: "1px solid #39394b"
            }}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#c4b5fd" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 6h12M4 12h12M4 18h8" />
              <path d="M18 14l4 2.5L18 19v-5z" />
            </svg>
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Playlists</div>
            <div style={{ fontSize: 12.5, color: "#a1a1aa", marginTop: 2 }}>
              View &amp; manage your playlists
            </div>
          </div>
          <span style={{ color: "#a1a1aa", fontSize: 18 }}>›</span>
        </div>
      </div>
    </section>
  );
}
