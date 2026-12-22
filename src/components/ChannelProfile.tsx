import React, { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

export type ChannelVideo = {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  category: string | null;
  channel_name: string | null;
  is_short: boolean;
  video_url: string;
  thumbnail_url: string | null;
  views: number;
  created_at: string;
  is_premium: boolean | null;
  price_inr: number | null;
  allow_download?: boolean | null;
};

type Props = {
  channelId: string;
  channelName: string;
  handle: string;
  color: string;
  avatarLetter: string;
  avatarUrl?: string;
  about?: string;
  videos: ChannelVideo[];
  isOwner: boolean;
  currentUserId: string | null;
  userEmail?: string;
  historyIds?: string[];
  watchLaterIds?: string[];
  onRemoveWatchLater?: (id: string) => void;
  onOpenPlaylists?: () => void;
  onEditProfile?: () => void;
  fmt: (n: number) => string;
  timeAgo: (d: string) => string;
  fmtTime: (s: number) => string;
  onBack: () => void;
  onOpenVideo: (v: ChannelVideo) => void;
  onOpenShort: (v: ChannelVideo, list: ChannelVideo[]) => void;
  onMoreVideo?: (v: ChannelVideo) => void;
  onAnalytics?: (v: ChannelVideo) => void;
  onRequireLogin: () => boolean;
  onLogout?: () => void;
};

function ChannelVideoCard({
  video,
  fmt,
  timeAgo,
  fmtTime,
  onOpen,
  actionLabel,
  onAction,
  onAnalytics
}: {
  video: ChannelVideo;
  fmt: (n: number) => string;
  timeAgo: (d: string) => string;
  fmtTime: (s: number) => string;
  onOpen: () => void;
  actionLabel?: string;
  onAction?: () => void;
  onAnalytics?: () => void;
}) {
  const [dur, setDur] = useState(0);
  return (
    <article className="ch-vcard">
      <div className="ch-vthumb" onClick={onOpen}>
        {video.thumbnail_url ? (
          <img
            src={video.thumbnail_url}
            alt={video.title}
            loading="lazy"
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
        ) : (
          <video
            src={`${video.video_url}#t=0.5`}
            preload="metadata"
            muted
            playsInline
            onLoadedMetadata={e => setDur(e.currentTarget.duration || 0)}
          />
        )}
        {dur > 0 && <span className="dur">{fmtTime(dur)}</span>}
      </div>
      <div className="ch-vmeta">
        <div className="ch-vtext" onClick={onOpen}>
          <div className="ch-vtitle">{video.title}</div>
          <div className="ch-vsub">
            {fmt(video.views || 0)} views · {timeAgo(video.created_at)}
          </div>
        </div>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              onAction();
            }}
            style={{
              background: "#272734",
              color: "#e4e4e7",
              border: "1px solid #3c3c4d",
              borderRadius: 14,
              padding: "5px 10px",
              fontSize: 11.5,
              flex: "none"
            }}
          >
            {actionLabel}
          </button>
        )}
      </div>
      {onAnalytics && (
        <div style={{ padding: "4px 12px 0" }}>
          <button
            type="button"
            className="card-analytics-btn"
            onClick={e => {
              e.stopPropagation();
              onAnalytics();
            }}
          >
            📊 Analytics
          </button>
        </div>
      )}
    </article>
  );
}

type TabId = "videos" | "shorts" | "history" | "watchlater" | "playlists" | "dashboard";

export default function ChannelProfile({
  channelId,
  channelName,
  handle,
  color,
  avatarLetter,
  avatarUrl,
  about,
  videos,
  isOwner,
  currentUserId,
  userEmail,
  historyIds = [],
  watchLaterIds = [],
  onRemoveWatchLater,
  onOpenPlaylists,
  onEditProfile,
  fmt,
  timeAgo,
  fmtTime,
  onBack,
  onOpenVideo,
  onOpenShort,
  onAnalytics,
  onRequireLogin,
  onLogout
}: Props) {
  const [tab, setTab] = useState<TabId>("videos");
  const [subCount, setSubCount] = useState(0);
  const [subscribed, setSubscribed] = useState(false);
  const [subError, setSubError] = useState("");

  const channelVideos = videos.filter(v => v.user_id === channelId);
  const longVideos = channelVideos.filter(v => !v.is_short);
  const shortVideos = channelVideos.filter(v => v.is_short);
  const totalViews = channelVideos.reduce((sum, v) => sum + Number(v.views || 0), 0);

  const historyVideos = historyIds
    .map(id => videos.find(v => v.id === id))
    .filter((v): v is ChannelVideo => Boolean(v));

  const watchLaterVideos = watchLaterIds
    .map(id => videos.find(v => v.id === id))
    .filter((v): v is ChannelVideo => Boolean(v));

  const topVideos = [...channelVideos]
    .sort((a, b) => Number(b.views || 0) - Number(a.views || 0));

  useEffect(() => {
    setTab(longVideos.length > 0 || shortVideos.length === 0 ? "videos" : "shorts");
  }, [channelId]);

  useEffect(() => {
    const sb = supabase;
    if (!sb || !channelId) return;
    let cancelled = false;

    const load = async () => {
      const { count } = await sb
        .from("subscriptions")
        .select("user_id", { count: "exact", head: true })
        .eq("channel_id", channelId);
      if (!cancelled) setSubCount(count || 0);

      if (currentUserId && currentUserId !== channelId) {
        const { data } = await sb
          .from("subscriptions")
          .select("channel_id")
          .eq("user_id", currentUserId)
          .eq("channel_id", channelId)
          .maybeSingle();
        if (!cancelled) setSubscribed(Boolean(data));
      } else if (!cancelled) {
        setSubscribed(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [channelId, currentUserId]);

  const toggleSub = async () => {
    if (!supabase || !onRequireLogin()) return;
    if (currentUserId === channelId) return;
    setSubError("");

    if (subscribed) {
      const { error } = await supabase
        .from("subscriptions")
        .delete()
        .eq("user_id", currentUserId)
        .eq("channel_id", channelId);
      if (error) {
        setSubError("Unsubscribe error: " + error.message);
        return;
      }
      setSubscribed(false);
      setSubCount(c => Math.max(0, c - 1));
    } else {
      const { error } = await supabase.from("subscriptions").insert({
        user_id: currentUserId,
        channel_id: channelId
      });
      if (error) {
        setSubError("Subscribe error: " + error.message);
        return;
      }
      setSubscribed(true);
      setSubCount(c => c + 1);
    }
  };

  return (
    <section className="ch-page">
      <div className="ch-topbar">
        <button type="button" className="topicon" onClick={onBack} aria-label="Back">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <span className="ch-topbar-name">{channelName}</span>
      </div>

      <div
        className="ch-banner"
        style={{
          background: `linear-gradient(135deg, ${color}cc 0%, #1c1630 55%, #0f0f15 100%)`
        }}
      >
        <div className="ch-banner-glow" />
      </div>

      <div className="ch-header">
        <div className="ch-avatar-wrap">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={channelName}
              className="ch-avatar"
              style={{ objectFit: "cover" }}
            />
          ) : (
            <div className="ch-avatar" style={{ background: color }}>
              {(avatarLetter || "U").replace(/^@+/, "").charAt(0).toUpperCase() || "U"}
            </div>
          )}
        </div>

        <div className="ch-info">
          <h1 className="ch-name">{channelName}</h1>
          <div className="ch-meta">
            <span>{handle}</span>
            <span>·</span>
            <span>{fmt(subCount)} subscribers</span>
            <span>·</span>
            <span>{channelVideos.length} videos</span>
          </div>
          {isOwner && userEmail && (
            <div className="ch-email">{userEmail}</div>
          )}
          {about && (
            <p style={{ margin: "6px 0 0", fontSize: 13, color: "#d4d4d8", lineHeight: 1.45 }}>
              {about}
            </p>
          )}
        </div>
      </div>

      <div className="ch-actions" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {!isOwner ? (
          <button
            type="button"
            className={`ch-sub-btn${subscribed ? " is-sub" : ""}`}
            onClick={toggleSub}
          >
            {subscribed ? "Subscribed" : "Subscribe"}
          </button>
        ) : (
          <>
            {onEditProfile && (
              <button
                type="button"
                className="ch-sub-btn"
                style={{ width: "auto", padding: "10px 18px" }}
                onClick={onEditProfile}
              >
                Edit profile
              </button>
            )}
            <button
              type="button"
              className="ch-sub-btn is-sub"
              style={{ width: "auto", padding: "10px 18px" }}
              onClick={() => setTab("dashboard")}
            >
              📊 Creator Studio
            </button>
            {onLogout && (
              <button
                type="button"
                className="ch-sub-btn is-sub"
                style={{ width: "auto", padding: "10px 18px" }}
                onClick={onLogout}
              >
                Logout
              </button>
            )}
          </>
        )}
      </div>

      {subError && (
        <p style={{ color: "#fca5a5", fontSize: 12.5, padding: "0 16px", margin: "4px 0 0" }}>
          {subError}
        </p>
      )}

      <div className="ch-tabs" style={{ overflowX: "auto", scrollbarWidth: "none" }}>
        <button
          type="button"
          className={tab === "videos" ? "on" : ""}
          style={{ flex: "none", whiteSpace: "nowrap" }}
          onClick={() => setTab("videos")}
        >
          Videos {longVideos.length > 0 ? `(${longVideos.length})` : ""}
        </button>
        <button
          type="button"
          className={tab === "shorts" ? "on" : ""}
          style={{ flex: "none", whiteSpace: "nowrap" }}
          onClick={() => setTab("shorts")}
        >
          Shorts {shortVideos.length > 0 ? `(${shortVideos.length})` : ""}
        </button>
        {isOwner && (
          <>
            <button
              type="button"
              className={tab === "history" ? "on" : ""}
              style={{ flex: "none", whiteSpace: "nowrap" }}
              onClick={() => setTab("history")}
            >
              History ({historyVideos.length})
            </button>
            <button
              type="button"
              className={tab === "watchlater" ? "on" : ""}
              style={{ flex: "none", whiteSpace: "nowrap" }}
              onClick={() => setTab("watchlater")}
            >
              Watch later ({watchLaterVideos.length})
            </button>
            <button
              type="button"
              className={tab === "playlists" ? "on" : ""}
              style={{ flex: "none", whiteSpace: "nowrap" }}
              onClick={() => {
                setTab("playlists");
                onOpenPlaylists?.();
              }}
            >
              Playlists
            </button>
            <button
              type="button"
              className={tab === "dashboard" ? "on" : ""}
              style={{ flex: "none", whiteSpace: "nowrap" }}
              onClick={() => setTab("dashboard")}
            >
              Creator dashboard
            </button>
          </>
        )}
      </div>

      {tab === "videos" && (
        <div className="ch-videos-list">
          {longVideos.length === 0 ? (
            <p className="ch-empty">No videos uploaded yet.</p>
          ) : (
            longVideos.map(v => (
              <ChannelVideoCard
                key={v.id}
                video={v}
                fmt={fmt}
                timeAgo={timeAgo}
                fmtTime={fmtTime}
                onOpen={() => onOpenVideo(v)}
                onAnalytics={isOwner && onAnalytics ? () => onAnalytics(v) : undefined}
              />
            ))
          )}
        </div>
      )}

      {tab === "shorts" && (
        <div className="ch-shorts-grid">
          {shortVideos.length === 0 ? (
            <p className="ch-empty" style={{ gridColumn: "1 / -1" }}>
              No Shorts uploaded yet.
            </p>
          ) : (
            shortVideos.map(v => (
              <div
                key={v.id}
                className="shelfcard"
                onClick={() => onOpenShort(v, shortVideos)}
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
                  />
                )}
                <div className="shelftitle">
                  <div className="shelf-name">{v.title}</div>
                  <div className="shelf-views">{fmt(v.views || 0)} views</div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {isOwner && tab === "history" && (
        <div className="ch-videos-list">
          {historyVideos.length === 0 ? (
            <p className="ch-empty">अभी कोई History नहीं है। वीडियो देखें और वे यहाँ दिखेंगे।</p>
          ) : (
            historyVideos.map(v => (
              <ChannelVideoCard
                key={v.id}
                video={v}
                fmt={fmt}
                timeAgo={timeAgo}
                fmtTime={fmtTime}
                onOpen={() => (v.is_short ? onOpenShort(v, videos.filter(x => x.is_short)) : onOpenVideo(v))}
              />
            ))
          )}
        </div>
      )}

      {isOwner && tab === "watchlater" && (
        <div className="ch-videos-list">
          {watchLaterVideos.length === 0 ? (
            <p className="ch-empty">Watch later खाली है। वीडियो या Shorts से Save करके यहाँ जोड़ें।</p>
          ) : (
            watchLaterVideos.map(v => (
              <ChannelVideoCard
                key={v.id}
                video={v}
                fmt={fmt}
                timeAgo={timeAgo}
                fmtTime={fmtTime}
                onOpen={() => (v.is_short ? onOpenShort(v, videos.filter(x => x.is_short)) : onOpenVideo(v))}
                actionLabel="Remove"
                onAction={() => onRemoveWatchLater?.(v.id)}
              />
            ))
          )}
        </div>
      )}

      {isOwner && tab === "playlists" && (
        <div style={{ padding: "20px 16px" }}>
          <button
            type="button"
            className="ch-sub-btn"
            onClick={() => onOpenPlaylists?.()}
          >
            Open My Playlists
          </button>
        </div>
      )}

      {isOwner && tab === "dashboard" && (
        <div style={{ padding: "16px 14px" }}>
          <div className="dash-grid">
            <div className="dash-card">
              <div className="dash-num">{fmt(totalViews)}</div>
              <div className="dash-label">Total views</div>
            </div>
            <div className="dash-card">
              <div className="dash-num">{fmt(subCount)}</div>
              <div className="dash-label">Subscribers</div>
            </div>
            <div className="dash-card">
              <div className="dash-num">{longVideos.length}</div>
              <div className="dash-label">Long videos</div>
            </div>
            <div className="dash-card">
              <div className="dash-num">{shortVideos.length}</div>
              <div className="dash-label">Shorts</div>
            </div>
          </div>

          <h3 style={{ margin: "18px 0 10px", fontSize: 15 }}>Your videos analytics</h3>
          {topVideos.length === 0 ? (
            <p className="ch-empty" style={{ padding: "8px 0" }}>
              अभी कोई वीडियो upload नहीं है।
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {topVideos.map(v => (
                <div
                  key={v.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    background: "#1b1b26",
                    border: "1px solid #2e2e40",
                    borderRadius: 12,
                    padding: "11px 14px",
                    color: "#fff"
                  }}
                >
                  <div
                    style={{ minWidth: 0, flex: 1, cursor: "pointer" }}
                    onClick={() => (v.is_short ? onOpenShort(v, shortVideos) : onOpenVideo(v))}
                  >
                    <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {v.title}
                    </div>
                    <div style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>
                      {v.is_short ? "Short" : "Long video"} · {fmt(v.views || 0)} views · {timeAgo(v.created_at)}
                    </div>
                  </div>
                  {onAnalytics && (
                    <button
                      type="button"
                      className="card-analytics-btn"
                      onClick={() => onAnalytics(v)}
                    >
                      📊 Analytics
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
