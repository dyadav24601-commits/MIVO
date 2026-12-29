import { useEffect, useRef, useState } from "react";
import { supabase, fetchChannelSubCount } from "../lib/supabase";
import { SmartCardThumb } from "./VideoThumbFallback";
import { extractYouTubeVideoId } from "../lib/youtube";
import {
  getCachedDuration,
  saveCachedDuration,
  fetchYouTubeDuration,
  persistDurationToSupabase,
  isEffectiveShortVideo
} from "../lib/durations";
import type { CommunityPost } from "./CommunityPostModal";
import SubscriptionBellButton from "./SubscriptionBellButton";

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
  duration?: number | null;
};

type Props = {
  channelId: string;
  channelName: string;
  handle: string;
  color: string;
  avatarLetter: string;
  avatarUrl?: string;
  bannerUrl?: string;
  websiteUrl?: string;
  socialLinks?: { instagram?: string; youtube?: string; twitter?: string };
  about?: string;
  videos: ChannelVideo[];
  isOwner: boolean;
  currentUserId: string | null;
  subscriberCount?: number;
  onSubCountChange?: (count: number) => void;
  userEmail?: string;
  historyIds?: string[];
  watchLaterIds?: string[];
  initialTab?: "videos" | "shorts" | "posts" | "history" | "watchlater" | "playlists" | "dashboard";
  postsRefreshKey?: number;
  onCreatePost?: () => void;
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
  onDeleteVideo?: (v: ChannelVideo) => void;
  onAnalytics?: (v: ChannelVideo) => void;
  isAppOwner?: boolean;
  onOpenOwnerDashboard?: () => void;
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
  onAnalytics,
  onMore
}: {
  video: ChannelVideo;
  fmt: (n: number) => string;
  timeAgo: (d: string) => string;
  fmtTime: (s: number) => string;
  onOpen: () => void;
  actionLabel?: string;
  onAction?: () => void;
  onAnalytics?: () => void;
  onMore?: () => void;
}) {
  const ytId = extractYouTubeVideoId(video.video_url);
  const initialDur = Number(video.duration || 0) > 0
    ? Math.round(Number(video.duration))
    : getCachedDuration(video.id, ytId);
  const [dur, setDur] = useState(initialDur);

  useEffect(() => {
    const known = Number(video.duration || 0) > 0
      ? Math.round(Number(video.duration))
      : getCachedDuration(video.id, ytId);
    if (known > 0) {
      setDur(known);
      return;
    }
    if (!ytId) return;
    let cancelled = false;
    fetchYouTubeDuration(ytId).then(secs => {
      if (cancelled || secs <= 0) return;
      setDur(secs);
      saveCachedDuration(video.id, secs, ytId);
      if (!(Number(video.duration || 0) > 0)) {
        void persistDurationToSupabase(video.id, secs);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [video.id, video.video_url, video.duration, ytId]);

  return (
    <article className="ch-vcard">
      <div className="ch-vthumb" onClick={onOpen} style={{ overflow: "hidden" }}>
        <SmartCardThumb
          videoId={video.id}
          videoUrl={video.video_url}
          thumbnailUrl={video.thumbnail_url}
          ownerUserId={video.user_id}
          title={video.title}
          aspectRatio="16 / 9"
          eager={true}
          onDuration={d => {
            if (d > 0) {
              const secs = Math.round(d);
              setDur(secs);
              saveCachedDuration(video.id, secs, ytId);
            }
          }}
        />
        {dur > 0 && <span className="dur">{fmtTime(dur)}</span>}
      </div>
      <div className="ch-vmeta">
        <div className="ch-vtext" onClick={onOpen}>
          <div className="ch-vtitle">{video.title}</div>
          <div className="ch-vsub">
            {fmt(video.views || 0)} {Number(video.views || 0) === 1 ? "view" : "views"} · {timeAgo(video.created_at)}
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
              background: "#F3E8FF",
              color: "#1F2937",
              border: "1px solid #DDD6FE",
              borderRadius: 14,
              padding: "5px 10px",
              fontSize: 11.5,
              flex: "none"
            }}
          >
            {actionLabel}
          </button>
        )}
        {onMore && (
          <button
            type="button"
            aria-label={`More options for ${video.title}`}
            title="More options"
            onClick={e => {
              e.stopPropagation();
              onMore();
            }}
            style={{
              background: "transparent",
              color: "#4C1D95",
              border: 0,
              borderRadius: "50%",
              width: 32,
              height: 32,
              fontSize: 19,
              lineHeight: 1,
              cursor: "pointer",
              flex: "none",
              display: "grid",
              placeItems: "center"
            }}
          >
            ⋮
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

type TabId = "videos" | "shorts" | "posts" | "history" | "watchlater" | "playlists" | "dashboard";

export default function ChannelProfile({
  channelId,
  channelName,
  handle,
  color,
  avatarLetter,
  avatarUrl,
  bannerUrl,
  websiteUrl,
  socialLinks,
  about,
  videos,
  isOwner,
  currentUserId,
  subscriberCount,
  onSubCountChange,
  historyIds = [],
  watchLaterIds = [],
  initialTab,
  postsRefreshKey = 0,
  onCreatePost,
  onRemoveWatchLater,
  onOpenPlaylists,
  onEditProfile,
  fmt,
  timeAgo,
  fmtTime,
  onBack,
  onOpenVideo,
  onOpenShort,
  onMoreVideo,
  onDeleteVideo,
  onAnalytics,
  isAppOwner = false,
  onOpenOwnerDashboard,
  onRequireLogin
}: Props) {
  const [tab, setTab] = useState<TabId>(initialTab || "videos");
  const [subCount, setSubCount] = useState(() =>
    typeof subscriberCount === "number" && subscriberCount >= 0 ? Math.floor(subscriberCount) : 0
  );
  useEffect(() => {
    if (typeof subscriberCount === "number" && subscriberCount >= 0) {
      setSubCount(Math.floor(subscriberCount));
    }
  }, [subscriberCount]);
  const [subscribed, setSubscribed] = useState(false);
  const [subError, setSubError] = useState("");
  const subBusyRef = useRef(false);
  const [totalWatchSec, setTotalWatchSec] = useState(0);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [postsError, setPostsError] = useState("");
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editingPostText, setEditingPostText] = useState("");
  const [editingPostBusy, setEditingPostBusy] = useState(false);
  const [likedPostIds, setLikedPostIds] = useState<string[]>([]);
  const [menuVideo, setMenuVideo] = useState<ChannelVideo | null>(null);

  useEffect(() => {
    if (!menuVideo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuVideo(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuVideo]);

  useEffect(() => {
    const sb = supabase;
    if (!sb || !currentUserId) {
      setLikedPostIds([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error } = await sb
        .from("community_post_likes")
        .select("post_id")
        .eq("user_id", currentUserId);
      if (cancelled || error) return;
      setLikedPostIds((data || []).map((r: { post_id: string }) => r.post_id));
    })();
    return () => {
      cancelled = true;
    };
  }, [currentUserId, channelId, postsRefreshKey]);

  const channelVideos = videos.filter(v => v.user_id === channelId);
  const longVideos = channelVideos.filter(v => !isEffectiveShortVideo(v, extractYouTubeVideoId(v.video_url)));
  const shortVideos = channelVideos.filter(v => isEffectiveShortVideo(v, extractYouTubeVideoId(v.video_url)));
  const totalViews = channelVideos.reduce((sum, v) => sum + Number(v.views || 0), 0);
  const shortsViews = shortVideos.reduce((sum, v) => sum + Number(v.views || 0), 0);
  const totalWatchHours = totalWatchSec / 3600;

  useEffect(() => {
    const sb = supabase;
    if (!sb || !isOwner || !currentUserId || channelId !== currentUserId) {
      setTotalWatchSec(0);
      return;
    }
    const videoIds = channelVideos.map(v => v.id);
    if (videoIds.length === 0) {
      setTotalWatchSec(0);
      return;
    }
    let cancelled = false;
    sb.auth.getSession().then(async ({ data: sessionData }) => {
      const token = sessionData?.session?.access_token;
      let sum = 0;
      let loaded = false;

      if (token) {
        const results = await Promise.all(
          videoIds.map(async vid => {
            try {
              const r = await fetch(`/api/analytics?video_id=${encodeURIComponent(vid)}`, {
                headers: { Authorization: `Bearer ${token}` }
              });
              if (!r.ok) return 0;
              const j = (await r.json().catch(() => null)) as {
                rows?: { event_type?: string; watch_seconds?: number | null }[];
              } | null;
              return (j?.rows || []).reduce(
                (acc, row) =>
                  row.event_type === "watch_time"
                    ? acc + Number(row.watch_seconds || 0)
                    : acc,
                0
              );
            } catch {
              return 0;
            }
          })
        );
        sum = results.reduce((a, b) => a + b, 0);
        loaded = true;
      }

      if (!loaded) {
        const { data, error } = await sb
          .from("video_analytics_events")
          .select("watch_seconds")
          .in("video_id", videoIds)
          .eq("event_type", "watch_time");
        if (!error && data) {
          sum = (data as { watch_seconds: number | null }[]).reduce(
            (acc, r) => acc + Number(r.watch_seconds || 0),
            0
          );
        }
      }

      if (!cancelled) setTotalWatchSec(sum);
    });
    return () => {
      cancelled = true;
    };
  }, [isOwner, currentUserId, channelId, channelVideos.length]);

  const historyVideos = historyIds
    .map(id => videos.find(v => v.id === id))
    .filter((v): v is ChannelVideo => Boolean(v));

  const watchLaterVideos = watchLaterIds
    .map(id => videos.find(v => v.id === id))
    .filter((v): v is ChannelVideo => Boolean(v));

  const topVideos = [...channelVideos]
    .sort((a, b) => Number(b.views || 0) - Number(a.views || 0));

  useEffect(() => {
    if (initialTab) {
      setTab(initialTab);
    } else {
      setTab(longVideos.length > 0 || shortVideos.length === 0 ? "videos" : "shorts");
    }
  }, [channelId, initialTab]);

  useEffect(() => {
    const sb = supabase;
    if (!sb || !channelId) return;
    let cancelled = false;
    setPostsLoading(true);
    setPostsError("");

    const loadPosts = async () => {
      const { data, error } = await sb
        .from("community_posts")
        .select("id, user_id, content, image_url, likes_count, created_at")
        .eq("user_id", channelId)
        .order("created_at", { ascending: false });

      if (cancelled) return;
      if (error) {
        setPostsError("Posts load error: " + error.message);
        setPosts([]);
      } else {
        setPosts((data || []) as CommunityPost[]);
      }
      setPostsLoading(false);
    };

    loadPosts();
    return () => {
      cancelled = true;
    };
  }, [channelId, postsRefreshKey]);

  const togglePostLike = async (post: CommunityPost) => {
    const sb = supabase;
    if (!sb || !onRequireLogin() || !currentUserId) return;

    const prevLikedIds = likedPostIds;
    const prevLikesCount = Number(post.likes_count || 0);
    const alreadyLiked = prevLikedIds.includes(post.id);
    const nextLikes = Math.max(0, prevLikesCount + (alreadyLiked ? -1 : 1));
    const nextLikedIds = alreadyLiked
      ? prevLikedIds.filter(id => id !== post.id)
      : [...prevLikedIds, post.id];

    setPostsError("");
    setLikedPostIds(nextLikedIds);
    setPosts(prev => prev.map(p => (p.id === post.id ? { ...p, likes_count: nextLikes } : p)));

    const { error } = alreadyLiked
      ? await sb
          .from("community_post_likes")
          .delete()
          .eq("post_id", post.id)
          .eq("user_id", currentUserId)
      : await sb
          .from("community_post_likes")
          .upsert(
            { post_id: post.id, user_id: currentUserId },
            { onConflict: "post_id,user_id", ignoreDuplicates: true }
          );

    if (error) {
      // Revert optimistic state on error
      setLikedPostIds(prevLikedIds);
      setPosts(prev => prev.map(p => (p.id === post.id ? { ...p, likes_count: prevLikesCount } : p)));
      setPostsError("Like update error: " + error.message);
      return;
    }

    // Re-sync authoritative count from community_posts (maintained by DB trigger)
    const { data: updatedPost } = await sb
      .from("community_posts")
      .select("likes_count")
      .eq("id", post.id)
      .maybeSingle();
    if (updatedPost && typeof updatedPost.likes_count === "number") {
      setPosts(prev =>
        prev.map(p =>
          p.id === post.id ? { ...p, likes_count: updatedPost.likes_count } : p
        )
      );
    }
  };

  const deletePost = async (post: CommunityPost) => {
    const sb = supabase;
    if (!sb || !onRequireLogin()) return;
    if (!isOwner || post.user_id !== currentUserId) return;
    if (!window.confirm("क्या आप यह post हटाना चाहते हैं?")) return;

    setPostsError("");
    const { error } = await sb
      .from("community_posts")
      .delete()
      .eq("id", post.id)
      .eq("user_id", currentUserId);

    if (error) {
      setPostsError("Delete post error: " + error.message);
      return;
    }

    // Best-effort Storage cleanup if post had an uploaded image in current user's folder
    if (post.image_url) {
      const marker = "/storage/v1/object/public/videos/";
      const idx = post.image_url.indexOf(marker);
      if (idx !== -1) {
        const rawPath = decodeURIComponent(post.image_url.slice(idx + marker.length).split("?")[0]);
        if (rawPath.startsWith(`${currentUserId}/posts/`)) {
          await sb.storage.from("videos").remove([rawPath]).catch(() => {});
        }
      }
    }

    setPosts(prev => prev.filter(p => p.id !== post.id));
  };

  const saveEditedPost = async (post: CommunityPost) => {
    const sb = supabase;
    if (!sb || !onRequireLogin()) return;
    if (!isOwner || post.user_id !== currentUserId) return;
    const trimmed = editingPostText.trim();
    if (!trimmed && !post.image_url) {
      setPostsError("Post text cannot be empty.");
      return;
    }
    setEditingPostBusy(true);
    setPostsError("");
    const { error } = await sb
      .from("community_posts")
      .update({ content: trimmed })
      .eq("id", post.id)
      .eq("user_id", currentUserId);
    setEditingPostBusy(false);
    if (error) {
      setPostsError("Update post error: " + error.message);
      return;
    }
    setPosts(prev => prev.map(p => (p.id === post.id ? { ...p, content: trimmed } : p)));
    setEditingPostId(null);
    setEditingPostText("");
  };

  useEffect(() => {
    const sb = supabase;
    if (!sb || !channelId) return;
    let cancelled = false;

    const load = async () => {
      const subRes = await fetchChannelSubCount(channelId);
      if (!cancelled && subRes.ok) {
        const clean = Math.max(0, subRes.count);
        setSubCount(clean);
        onSubCountChange?.(clean);
      }

      if (currentUserId && currentUserId !== channelId) {
        const { data, error } = await sb
          .from("subscriptions")
          .select("channel_id")
          .eq("user_id", currentUserId)
          .eq("channel_id", channelId)
          .maybeSingle();
        if (!cancelled && !error) setSubscribed(Boolean(data));
      } else if (!cancelled) {
        setSubscribed(false);
      }
    };

    load();
    const onSync = () => {
      if (document.visibilityState === "hidden") return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      void load();
    };
    window.addEventListener("online", onSync);
    document.addEventListener("visibilitychange", onSync);
    const timer = window.setInterval(onSync, 25000);
    return () => {
      cancelled = true;
      window.removeEventListener("online", onSync);
      document.removeEventListener("visibilitychange", onSync);
      window.clearInterval(timer);
    };
  }, [channelId, currentUserId, onSubCountChange]);

  const toggleSub = async () => {
    const sb = supabase;
    if (!sb || !onRequireLogin()) return;
    if (!currentUserId || currentUserId === channelId) return;
    if (subBusyRef.current) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setSubError("You are offline. Reconnect to update subscription.");
      return;
    }

    subBusyRef.current = true;
    setSubError("");
    try {
      if (subscribed) {
        const { error } = await sb
          .from("subscriptions")
          .delete()
          .eq("user_id", currentUserId)
          .eq("channel_id", channelId);
        if (error) {
          setSubError("Unsubscribe error: " + error.message);
          return;
        }
        setSubscribed(false);
      } else {
        const { error } = await sb
          .from("subscriptions")
          .upsert(
            { user_id: currentUserId, channel_id: channelId },
            { onConflict: "user_id,channel_id", ignoreDuplicates: true }
          );
        if (
          error &&
          error.code !== "23505" &&
          !error.message.toLowerCase().includes("duplicate")
        ) {
          setSubError("Subscribe error: " + error.message);
          return;
        }
        setSubscribed(true);
      }

      // Always sync exact subscriber count via privacy-safe aggregate RPC
      const subRes = await fetchChannelSubCount(channelId);
      if (subRes.ok) {
        const clean = Math.max(0, subRes.count);
        setSubCount(clean);
        onSubCountChange?.(clean);
      }
    } catch (err) {
      setSubError(err instanceof Error ? err.message : "Could not update subscription.");
    } finally {
      subBusyRef.current = false;
    }
  };

  return (
    <section className="ch-page">
      <div
        className="ch-banner"
        style={{
          position: "relative",
          background: bannerUrl
            ? "#FFFFFF"
            : `linear-gradient(135deg, ${color}cc 0%, #F5F3FF 55%, #FFFFFF 100%)`,
          overflow: "hidden"
        }}
      >
        {bannerUrl ? (
          <img
            src={bannerUrl}
            alt={`${channelName} banner`}
            onError={e => { e.currentTarget.style.display = "none"; }}
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
        ) : (
          <div className="ch-banner-glow" />
        )}

        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          style={{
            position: "absolute",
            top: 10,
            left: 10,
            zIndex: 4,
            width: 36,
            height: 36,
            borderRadius: "50%",
            background: "rgba(0,0,0,0.4)",
            backdropFilter: "blur(6px)",
            WebkitBackdropFilter: "blur(6px)",
            color: "#FFFFFF",
            border: "1px solid rgba(255,255,255,0.22)",
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
            padding: 0
          }}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H5" />
            <path d="M12 19l-7-7 7-7" />
          </svg>
        </button>

        {isOwner && onEditProfile && (
          <button
            type="button"
            onClick={onEditProfile}
            style={{
              position: "absolute",
              right: 12,
              bottom: 10,
              background: "rgba(15,15,22,0.82)",
              backdropFilter: "blur(6px)",
              WebkitBackdropFilter: "blur(6px)",
              color: "#FFFFFF",
              border: "1px solid rgba(255,255,255,0.48)",
              borderRadius: 18,
              padding: "6px 13px",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
              boxShadow: "0 2px 10px rgba(0,0,0,0.4)",
              display: "inline-flex",
              alignItems: "center",
              gap: 5
            }}
          >
            <span aria-hidden="true">✎</span>
            <span>Edit Banner</span>
          </button>
        )}
      </div>

      <div className="ch-header">
        <div className="ch-avatar-wrap">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={channelName}
              referrerPolicy="no-referrer"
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
            <span>{fmt(subCount)} {Number(subCount) === 1 ? "subscriber" : "subscribers"}</span>
            <span>·</span>
            <span>{channelVideos.length} videos</span>
          </div>
          {about && (
            <p style={{ margin: "6px 0 0", fontSize: 13, color: "#374151", lineHeight: 1.45 }}>
              {about}
            </p>
          )}
          {(websiteUrl || socialLinks?.instagram || socialLinks?.youtube || socialLinks?.twitter) && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
              {websiteUrl && (
                <a
                  href={websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: 11.5, color: "#5B21B6", background: "#F3E8FF", border: "1px solid #C4B5FD", borderRadius: 14, padding: "3px 10px", textDecoration: "none" }}
                >
                  🔗 Website
                </a>
              )}
              {socialLinks?.instagram && (
                <a
                  href={socialLinks.instagram}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: 11.5, color: "#5B21B6", background: "#F3E8FF", border: "1px solid #C4B5FD", borderRadius: 14, padding: "3px 10px", textDecoration: "none" }}
                >
                  Instagram
                </a>
              )}
              {socialLinks?.youtube && (
                <a
                  href={socialLinks.youtube}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: 11.5, color: "#5B21B6", background: "#F3E8FF", border: "1px solid #C4B5FD", borderRadius: 14, padding: "3px 10px", textDecoration: "none" }}
                >
                  YouTube
                </a>
              )}
              {socialLinks?.twitter && (
                <a
                  href={socialLinks.twitter}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: 11.5, color: "#5B21B6", background: "#F3E8FF", border: "1px solid #C4B5FD", borderRadius: 14, padding: "3px 10px", textDecoration: "none" }}
                >
                  X / Twitter
                </a>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="ch-actions" style={{ display: "flex", gap: 10, flexWrap: "nowrap", alignItems: "center" }}>
        {!isOwner ? (
          <SubscriptionBellButton
            subscribed={subscribed}
            channelId={channelId}
            channelName={channelName}
            userId={currentUserId}
            className="ch-sub-btn"
            onToggleSubscribe={toggleSub}
          />
        ) : (
          <>
            {onEditProfile && (
              <button
                type="button"
                className="ch-sub-btn"
                style={{ flex: 1, maxWidth: "none", padding: "10px 14px", whiteSpace: "nowrap" }}
                onClick={onEditProfile}
              >
                Edit profile
              </button>
            )}
            <button
              type="button"
              className="ch-sub-btn is-sub"
              style={{ flex: 1, maxWidth: "none", padding: "10px 14px", whiteSpace: "nowrap" }}
              onClick={() => setTab("dashboard")}
            >
              📊 Creator Studio
            </button>
          </>
        )}
      </div>

      {isOwner && isAppOwner && onOpenOwnerDashboard && (
        <div style={{ padding: "0 16px 8px" }}>
          <button
            type="button"
            onClick={onOpenOwnerDashboard}
            style={{
              width: "100%",
              background: "linear-gradient(135deg, #6D28D9 0%, #4F46E5 100%)",
              color: "#FFFFFF",
              border: 0,
              borderRadius: 22,
              padding: "9px 14px",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 7,
              boxShadow: "0 4px 12px rgba(109, 40, 217, 0.25)"
            }}
          >
            <span aria-hidden="true">🔒</span>
            <span>Owner Dashboard</span>
          </button>
        </div>
      )}

      {subError && (
        <p style={{ color: "#B91C1C", fontSize: 12.5, padding: "0 16px", margin: "4px 0 0" }}>
          {subError}
        </p>
      )}

      <div className="ch-tabs" style={{ overflowX: "auto", scrollbarWidth: "none", padding: "0 6px", gap: 0 }}>
        <button
          type="button"
          className={tab === "videos" ? "on" : ""}
          style={{ flex: "none", whiteSpace: "nowrap", padding: "11px 9px", fontSize: 12.5 }}
          onClick={() => setTab("videos")}
        >
          Videos{longVideos.length > 0 ? ` (${longVideos.length})` : ""}
        </button>
        <button
          type="button"
          className={tab === "shorts" ? "on" : ""}
          style={{ flex: "none", whiteSpace: "nowrap", padding: "11px 9px", fontSize: 12.5 }}
          onClick={() => setTab("shorts")}
        >
          Shorts{shortVideos.length > 0 ? ` (${shortVideos.length})` : ""}
        </button>
        <button
          type="button"
          className={tab === "posts" ? "on" : ""}
          style={{ flex: "none", whiteSpace: "nowrap", padding: "11px 9px", fontSize: 12.5 }}
          onClick={() => setTab("posts")}
        >
          Posts{posts.length > 0 ? ` (${posts.length})` : ""}
        </button>
        {isOwner && (
          <>
            <button
              type="button"
              className={tab === "history" ? "on" : ""}
              style={{ flex: "none", whiteSpace: "nowrap", padding: "11px 9px", fontSize: 12.5 }}
              onClick={() => setTab("history")}
            >
              History ({historyVideos.length})
            </button>
            <button
              type="button"
              className={tab === "watchlater" ? "on" : ""}
              style={{ flex: "none", whiteSpace: "nowrap", padding: "11px 9px", fontSize: 12.5 }}
              onClick={() => setTab("watchlater")}
            >
              Watch later ({watchLaterVideos.length})
            </button>
            <button
              type="button"
              className={tab === "playlists" ? "on" : ""}
              style={{ flex: "none", whiteSpace: "nowrap", padding: "11px 9px", fontSize: 12.5 }}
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
              style={{ flex: "none", whiteSpace: "nowrap", padding: "11px 9px", fontSize: 12.5 }}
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
                onMore={
                  isOwner && v.user_id === currentUserId
                    ? () => setMenuVideo(v)
                    : onMoreVideo
                      ? () => onMoreVideo(v)
                      : undefined
                }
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
                  style={{ position: "relative" }}
                  onClick={() => onOpenShort(v, shortVideos)}
                >
                  <SmartCardThumb
                    videoId={v.id}
                    videoUrl={v.video_url}
                    thumbnailUrl={v.thumbnail_url}
                    ownerUserId={v.user_id}
                    title={v.title}
                    aspectRatio="9 / 16"
                    eager={true}
                  />
                  {(isOwner && v.user_id === currentUserId || onMoreVideo) && (
                    <button
                      type="button"
                      aria-label={`More options for ${v.title}`}
                      title="More options"
                      onClick={e => {
                        e.stopPropagation();
                        if (isOwner && v.user_id === currentUserId) setMenuVideo(v);
                        else onMoreVideo?.(v);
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
                  <div className="shelftitle">
                    <div className="shelf-name" style={{ color: "#ffffff", textShadow: "0 1px 2px rgba(0,0,0,0.55)" }}>{v.title}</div>
                    <div className="shelf-views" style={{ color: "#e4e4e7" }}>{fmt(v.views || 0)} {Number(v.views || 0) === 1 ? "view" : "views"}</div>
                  </div>
                </div>
            ))
          )}
        </div>
      )}

      {tab === "posts" && (
        <div style={{ padding: "14px", display: "flex", flexDirection: "column", gap: 14 }}>
          {isOwner && onCreatePost && (
            <button
              type="button"
              className="ch-sub-btn"
              style={{ width: "fit-content", padding: "9px 18px" }}
              onClick={onCreatePost}
            >
              + Create a post
            </button>
          )}

          {postsError && (
            <p style={{ color: "#B91C1C", fontSize: 12.5, margin: 0 }}>{postsError}</p>
          )}

          {postsLoading ? (
            <p className="ch-empty">Loading posts...</p>
          ) : posts.length === 0 ? (
            <p className="ch-empty">
              {isOwner ? "अभी कोई post नहीं है। अपना पहला community post share करें!" : "No posts yet."}
            </p>
          ) : (
            posts.map(post => {
              const isLiked = likedPostIds.includes(post.id);
              const isPostOwner = isOwner && currentUserId === post.user_id;
              return (
                <article
                  key={post.id}
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid #E9D5FF",
                    borderRadius: 14,
                    padding: 14,
                    color: "#0F0F0F"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt={channelName}
                        referrerPolicy="no-referrer"
                        onError={e => { e.currentTarget.style.display = "none"; }}
                        style={{ width: 34, height: 34, borderRadius: "50%", objectFit: "cover", flex: "none", background: "#F3E8FF" }}
                      />
                    ) : (
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: "50%",
                          background: color,
                          color: "#fff",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontWeight: 700,
                          fontSize: 14,
                          flex: "none"
                        }}
                      >
                        {(avatarLetter || "U").replace(/^@+/, "").charAt(0).toUpperCase() || "U"}
                      </div>
                    )}
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {channelName}
                      </div>
                      <div style={{ fontSize: 11.5, color: "#6B7280" }}>
                        {timeAgo(post.created_at)}
                      </div>
                    </div>
                  </div>

                  {editingPostId === post.id ? (
                    <div style={{ marginBottom: 10 }}>
                      <textarea
                        value={editingPostText}
                        disabled={editingPostBusy}
                        maxLength={2000}
                        onChange={e => setEditingPostText(e.target.value)}
                        style={{
                          width: "100%",
                          minHeight: 86,
                          padding: 10,
                          borderRadius: 10,
                          border: "1px solid #C4B5FD",
                          background: "#FAF8FF",
                          color: "#0F0F0F",
                          fontSize: 14,
                          fontFamily: "inherit",
                          resize: "vertical"
                        }}
                      />
                      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                        <button
                          type="button"
                          disabled={editingPostBusy}
                          onClick={() => saveEditedPost(post)}
                          style={{
                            background: "#8b5cf6",
                            color: "#fff",
                            border: 0,
                            borderRadius: 18,
                            padding: "6px 14px",
                            fontSize: 12.5,
                            fontWeight: 700,
                            cursor: "pointer"
                          }}
                        >
                          {editingPostBusy ? "Saving..." : "Save"}
                        </button>
                        <button
                          type="button"
                          disabled={editingPostBusy}
                          onClick={() => {
                            setEditingPostId(null);
                            setEditingPostText("");
                          }}
                          style={{
                            background: "#F3E8FF",
                            color: "#0F0F0F",
                            border: 0,
                            borderRadius: 18,
                            padding: "6px 14px",
                            fontSize: 12.5,
                            fontWeight: 600,
                            cursor: "pointer"
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    post.content && (
                      <p style={{ margin: "0 0 10px", fontSize: 14, lineHeight: 1.55, whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "#0F0F0F" }}>
                        {post.content}
                      </p>
                    )
                  )}

                  {post.image_url && (
                    <img
                      src={post.image_url}
                      alt="Community post"
                      loading="lazy"
                      onError={e => { e.currentTarget.style.display = "none"; }}
                      style={{
                        width: "100%",
                        maxHeight: 420,
                        objectFit: "cover",
                        borderRadius: 12,
                        border: "1px solid #E9D5FF",
                        background: "#F5F3FF",
                        display: "block",
                        marginBottom: 10
                      }}
                    />
                  )}

                  <div style={{ display: "flex", alignItems: "center", gap: 8, paddingTop: 4 }}>
                    <button
                      type="button"
                      onClick={() => togglePostLike(post)}
                      style={{
                        background: isLiked ? "#DDD6FE" : "#F3E8FF",
                        color: isLiked ? "#4C1D95" : "#1F2937",
                        border: `1px solid ${isLiked ? "#8b5cf6" : "#DDD6FE"}`,
                        borderRadius: 18,
                        padding: "6px 14px",
                        fontSize: 12.5,
                        fontWeight: 600,
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6
                      }}
                    >
                      <span>👍</span>
                      <span>{fmt(post.likes_count || 0)}</span>
                    </button>

                    {isPostOwner && editingPostId !== post.id && (
                      <div style={{ display: "flex", gap: 6, marginLeft: "auto" }}>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPostId(post.id);
                            setEditingPostText(post.content || "");
                          }}
                          style={{
                            background: "#F3E8FF",
                            color: "#4C1D95",
                            border: "1px solid #C4B5FD",
                            borderRadius: 18,
                            padding: "6px 12px",
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: "pointer"
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => deletePost(post)}
                          style={{
                            background: "#FEE2E2",
                            color: "#B91C1C",
                            border: "1px solid #FECACA",
                            borderRadius: 18,
                            padding: "6px 12px",
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: "pointer"
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })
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

          <h3 style={{ margin: "18px 0 10px", fontSize: 15 }}>Monetization Progress</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {/* Shorts Track */}
            <div style={{ background: "#FAF8FF", border: "1px solid #DDD6FE", borderRadius: 12, padding: 13 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: "#4C1D95", marginBottom: 10 }}>
                ⚡ Shorts Track (500 Subs + 5,000 Shorts Views)
              </div>
              <div style={{ marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#374151", marginBottom: 4 }}>
                  <span>Subscribers</span>
                  <span>{fmt(subCount)} / 500</span>
                </div>
                <div style={{ height: 7, borderRadius: 999, background: "#EDE9FE", overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${Math.min(100, (subCount / 500) * 100)}%`, borderRadius: 999, background: "linear-gradient(90deg, #7c3aed, #a78bfa)" }} />
                </div>
              </div>
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#374151", marginBottom: 4 }}>
                  <span>Shorts Views</span>
                  <span>{fmt(shortsViews)} / 5,000</span>
                </div>
                <div style={{ height: 7, borderRadius: 999, background: "#EDE9FE", overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${Math.min(100, (shortsViews / 5000) * 100)}%`, borderRadius: 999, background: "linear-gradient(90deg, #7c3aed, #a78bfa)" }} />
                </div>
              </div>
            </div>

            {/* Long Video Track */}
            <div style={{ background: "#FAF8FF", border: "1px solid #DDD6FE", borderRadius: 12, padding: 13 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: "#4C1D95", marginBottom: 10 }}>
                🎥 Long Video Track (1,000 Subs + 3,000 Watch Hours)
              </div>
              <div style={{ marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#374151", marginBottom: 4 }}>
                  <span>Subscribers</span>
                  <span>{fmt(subCount)} / 1,000</span>
                </div>
                <div style={{ height: 7, borderRadius: 999, background: "#EDE9FE", overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${Math.min(100, (subCount / 1000) * 100)}%`, borderRadius: 999, background: "linear-gradient(90deg, #7c3aed, #a78bfa)" }} />
                </div>
              </div>
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#374151", marginBottom: 4 }}>
                  <span>Watch Hours</span>
                  <span>{totalWatchHours.toFixed(1)}h / 3,000h</span>
                </div>
                <div style={{ height: 7, borderRadius: 999, background: "#EDE9FE", overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${Math.min(100, (totalWatchHours / 3000) * 100)}%`, borderRadius: 999, background: "linear-gradient(90deg, #7c3aed, #a78bfa)" }} />
                </div>
              </div>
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
                    background: "#FAF8FF",
                    border: "1px solid #E9D5FF",
                    borderRadius: 12,
                    padding: "11px 14px",
                    color: "#0F0F0F"
                  }}
                >
                  <div
                    style={{ minWidth: 0, flex: 1, cursor: "pointer" }}
                    onClick={() => (v.is_short ? onOpenShort(v, shortVideos) : onOpenVideo(v))}
                  >
                    <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {v.title}
                    </div>
                    <div style={{ fontSize: 12, color: "#6B7280", marginTop: 2 }}>
                      {isEffectiveShortVideo(v, extractYouTubeVideoId(v.video_url)) ? "Short" : "Long video"} · {fmt(v.views || 0)} {Number(v.views || 0) === 1 ? "view" : "views"} · {timeAgo(v.created_at)}
                    </div>
                  </div>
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
                      width: 32,
                      height: 32,
                      fontSize: 19,
                      lineHeight: 1,
                      display: "grid",
                      placeItems: "center",
                      cursor: "pointer",
                      flex: "none"
                    }}
                  >
                    ⋮
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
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
            {isOwner && onAnalytics && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = menuVideo;
                  setMenuVideo(null);
                  onAnalytics(target);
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
                  color: "#4C1D95",
                  fontSize: 14.5,
                  fontWeight: 600,
                  cursor: "pointer",
                  textAlign: "left"
                }}
              >
                <span aria-hidden="true" style={{ fontSize: 17 }}>📊</span>
                <span>Analytics</span>
              </button>
            )}
            {isOwner && onDeleteVideo && menuVideo.user_id === currentUserId && (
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
