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
  videos: ChannelVideo[];
  isOwner: boolean;
  currentUserId: string | null;
  userEmail?: string;
  fmt: (n: number) => string;
  timeAgo: (d: string) => string;
  fmtTime: (s: number) => string;
  onBack: () => void;
  onOpenVideo: (v: ChannelVideo) => void;
  onOpenShort: (v: ChannelVideo, list: ChannelVideo[]) => void;
  onMoreVideo: (v: ChannelVideo) => void;
  onRequireLogin: () => boolean;
  onLogout?: () => void;
};

function ChannelVideoCard({
  video,
  fmt,
  timeAgo,
  fmtTime,
  onOpen,
  onMore
}: {
  video: ChannelVideo;
  fmt: (n: number) => string;
  timeAgo: (d: string) => string;
  fmtTime: (s: number) => string;
  onOpen: () => void;
  onMore: () => void;
}) {
  const [dur, setDur] = useState(0);
  return (
    <article className="ch-vcard">
      <div className="ch-vthumb" onClick={onOpen}>
        <video
          src={`${video.video_url}#t=0.5`}
          poster={video.thumbnail_url || undefined}
          preload="metadata"
          muted
          playsInline
          onLoadedMetadata={e => setDur(e.currentTarget.duration || 0)}
        />
        {dur > 0 && <span className="dur">{fmtTime(dur)}</span>}
      </div>
      <div className="ch-vmeta">
        <div className="ch-vtext" onClick={onOpen}>
          <div className="ch-vtitle">{video.title}</div>
          <div className="ch-vsub">
            {fmt(video.views || 0)} views · {timeAgo(video.created_at)}
          </div>
        </div>
        <button
          type="button"
          className="card-more"
          aria-label="More options"
          onClick={e => {
            e.stopPropagation();
            onMore();
          }}
        >
          ⋮
        </button>
      </div>
    </article>
  );
}

export default function ChannelProfile({
  channelId,
  channelName,
  handle,
  color,
  avatarLetter,
  videos,
  isOwner,
  currentUserId,
  userEmail,
  fmt,
  timeAgo,
  fmtTime,
  onBack,
  onOpenVideo,
  onOpenShort,
  onMoreVideo,
  onRequireLogin,
  onLogout
}: Props) {
  const [tab, setTab] = useState<"videos" | "shorts">("videos");
  const [subCount, setSubCount] = useState(0);
  const [subscribed, setSubscribed] = useState(false);

  const channelVideos = videos.filter(v => v.user_id === channelId);
  const longVideos = channelVideos.filter(v => !v.is_short);
  const shortVideos = channelVideos.filter(v => v.is_short);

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

    if (subscribed) {
      const { error } = await supabase
        .from("subscriptions")
        .delete()
        .eq("user_id", currentUserId)
        .eq("channel_id", channelId);
      if (error) return alert(error.message);
      setSubscribed(false);
      setSubCount(c => Math.max(0, c - 1));
    } else {
      const { error } = await supabase.from("subscriptions").insert({
        user_id: currentUserId,
        channel_id: channelId
      });
      if (error) return alert(error.message);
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
          <div className="ch-avatar" style={{ background: color }}>
            {avatarLetter}
          </div>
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
        </div>
      </div>

      <div className="ch-actions">
        {!isOwner ? (
          <button
            type="button"
            className={`ch-sub-btn${subscribed ? " is-sub" : ""}`}
            onClick={toggleSub}
          >
            {subscribed ? "Subscribed" : "Subscribe"}
          </button>
        ) : (
          onLogout && (
            <button type="button" className="ch-sub-btn is-sub" onClick={onLogout}>
              Logout
            </button>
          )
        )}
      </div>

      <div className="ch-tabs">
        <button
          type="button"
          className={tab === "videos" ? "on" : ""}
          onClick={() => setTab("videos")}
        >
          Videos {longVideos.length > 0 ? `(${longVideos.length})` : ""}
        </button>
        <button
          type="button"
          className={tab === "shorts" ? "on" : ""}
          onClick={() => setTab("shorts")}
        >
          Shorts {shortVideos.length > 0 ? `(${shortVideos.length})` : ""}
        </button>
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
                onMore={() => onMoreVideo(v)}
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
                <video
                  src={`${v.video_url}#t=0.5`}
                  poster={v.thumbnail_url || undefined}
                  preload="metadata"
                  muted
                  playsInline
                />
                <div className="shelftitle">
                  <div className="shelf-name">{v.title}</div>
                  <div className="shelf-views">{fmt(v.views || 0)} views</div>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}
