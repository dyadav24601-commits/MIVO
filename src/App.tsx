import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  supabase,
  supabaseConfigError,
  formatSupabaseError,
  formatPublishError,
  isAbortLikeError,
  fetchChannelSubCount,
  fetchChannelSubCountsBatch,
  recordVideoViewAtomic
} from "./lib/supabase";
import {
  extractTimestampsFromText,
  generateChapters,
  generateHashtags,
  generateUploadMetadataFromContext,
  isSyntheticPlaceholderPack,
  readDuration,
  fmtStamp,
  saveAIPack,
  loadAIPack,
  type AIPack
} from "./lib/aiAssist";
import YTVideoPlayer, {
  QUALITY_OPTIONS,
  readUserMutedPref,
  writeUserMutedPref,
  type QualityOption,
  type SpeedOption
} from "./components/VideoPlayer";
import ChannelProfile from "./components/ChannelProfile";
import CommunityPostModal from "./components/CommunityPostModal";
import { type ShortsPublishPayload } from "./components/VideoRecorderModal";
const VideoRecorderModal = React.lazy(() => import("./components/VideoRecorderModal"));
const ShortTrimStep = React.lazy(() => import("./components/ShortTrimStep"));
import SubscriptionBellButton from "./components/SubscriptionBellButton";
const MonetizationDashboard = React.lazy(() => import("./components/MonetizationDashboard"));
import AccountSwitcherSheet from "./components/AccountSwitcherSheet";
const SettingsPage = React.lazy(() => import("./components/SettingsPage"));
import YouProfileTab from "./components/YouProfileTab";
import VoiceSearchModal, {
  MicIcon,
  isVoiceSearchSupported
} from "./components/VoiceSearchModal";
import { MivoThumbFallback, SmartCardThumb, ThumbLoadingBox } from "./components/VideoThumbFallback";
import OfflinePage from "./components/OfflinePage";
import {
  getCachedDuration,
  saveCachedDuration,
  persistDurationToSupabase,
  fetchYouTubeDuration,
  probeDirectVideoDuration,
  markDurationColumnMissing,
  isDurationColumnMissingError
} from "./lib/durations";
import {
  autoHealVideoThumbnail,
  backfillMissingThumbnails,
  captureVideoThumbnailBlob,
  getHealedThumbnailUrl,
  setActiveThumbnailUserId,
  subscribeAnyThumbnailHealed,
  subscribeThumbnailHealed
} from "./lib/thumbnails";
import { uploadToIdriveS3, formatFileSize } from "./lib/s3Upload";
import {
  isIdriveMediaUrl,
  prefetchSignedMediaUrls,
  requestSignedMediaUrl,
  useResolvedMediaState,
  useResolvedMediaUrl
} from "./lib/mediaUrls";
import { attachHlsController, isHlsUrl, type HlsController } from "./lib/hlsPlayer";
import InfoPage, {
  SiteFooter,
  INFO_PAGE_PATHS,
  getInfoPageFromPath,
  type InfoPageKey
} from "./components/InfoPages";
import {
  extractYouTubeVideoId,
  isYouTubeShortsUrl,
  getYouTubeThumbnailUrl,
  getYouTubeFallbackThumbnailUrl,
  fetchYouTubeMetadata,
  resolveCleanThumbnail,
  getYouTubeEmbedUrl,
  getYouTubeWatchUrl,
  normalizeVideoUrl,
  sendYouTubeCommand,
  subscribeYouTubeIframe,
  type YouTubeMetadata
} from "./lib/youtube";
import { usePwaInstall } from "./lib/usePwaInstall";
import {
  clearLastPlaybackState,
  getNextQueueIndex,
  getPrevQueueIndex,
  isAudioFile,
  isAudioUrl,
  loadBgAudioPrefs,
  loadLastPlaybackState,
  nextRepeatMode,
  normalizeAudioMimeType,
  readAudioFileDuration,
  saveBgAudioPrefs,
  type RepeatMode
} from "./lib/audioMedia";
import { deleteVideoFromSupabase } from "./lib/videoDelete";
import {
  OWNER_DASHBOARD_PATH,
  getOrCreateVisitorKey,
  isOwnerDashboardPath,
  isOwnerEmail,
  trackDailyAppVisit
} from "./lib/ownerAnalytics";
import {
  deleteNotification,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  showBrowserNotificationIfPermitted,
  type AppNotification
} from "./lib/notifications";
const OwnerDashboard = React.lazy(() => import("./components/OwnerDashboard"));
import {
  getAccountSession,
  loadSavedAccounts,
  loadSettings,
  removeAccountSession,
  removeSavedAccount,
  saveAccountSession,
  saveSettings,
  upsertSavedAccount,
  type MivoSettings,
  type SavedAccount
} from "./lib/settingsStore";
const AIStudioPanel = React.lazy(() => import("./components/AIStudioPanel"));
const VideoAnalyticsModal = React.lazy(() => import("./components/VideoAnalyticsModal"));
import { type EditableProfile } from "./components/EditProfileModal";
const EditProfileModal = React.lazy(() => import("./components/EditProfileModal"));
import {
  trackImpression,
  trackViewStart,
  trackWatchTime,
  trackRetentionBucket,
  trackDropOff,
  trackSeek,
  trackShare,
  trackNewSubscriber,
  type TrafficSource
} from "./lib/analytics";

import type { CommunityPost } from "./components/CommunityPostModal";

type Video = {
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
  visibility?: string | null;
  scheduled_at?: string | null;
  duration?: number | null;
};

type Comment = {
  id: string;
  user_id: string;
  content: string;
  created_at: string;
};

type Playlist = {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
};

const categories = [
  "All", "Trending", "News", "Horror", "Comedy", "Vlogs",
  "Music", "Gaming", "Tech", "Education", "Entertainment"
];

const topTabs = [
  "All", "Trending", "News", "Horror", "Comedy", "Vlogs",
  "Music", "Gaming", "Tech", "Education", "Entertainment"
];

const cleanVideoTitle = (raw: string): string =>
  (raw || "")
    .replace(
      /^\s*(?:\*{1,2}|[-•]\s*)?(?:(?:video\s*)?(?:title|description)\s*(?:\(\s*(?:टाइटल|डिस्क्रिप्शन|विवरण)\s*\))?|(?:टाइटल|डिस्क्रिप्शन|वीडियो\s*टाइटल|वीडियो\s*डिस्क्रिप्शन|विवरण)\s*(?:\(\s*(?:title|description)\s*\))?)\s*[:：\-–—]\s*(?:\*{1,2})?\s*/i,
      ""
    )
    .trimStart();

const navigation = [
  "Home", "Shorts", "Subscriptions", "History",
  "Playlists", "Your Channel", "Explore", "Series", "Live"
];

const button: React.CSSProperties = {
  background: "#8b5cf6",
  color: "white",
  border: 0,
  borderRadius: 9,
  padding: "11px 16px",
  cursor: "pointer",
  margin: 4
};

const input: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: 12,
  marginTop: 10,
  borderRadius: 10,
  border: "1px solid #DDD6FE",
  background: "#FAF8FF",
  color: "#0f0f0f"
};

const timeAgo = (date: string) => {
  const ts = new Date(date).getTime();
  if (!Number.isFinite(ts)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return Math.floor(seconds / 60) + " min ago";
  if (seconds < 86400) return Math.floor(seconds / 3600) + " hours ago";
  return Math.floor(seconds / 86400) + " days ago";
};

const fmt = (n: number) =>
  n >= 1000000 ? (n / 1000000).toFixed(1) + "M" :
  n >= 1000 ? (n / 1000).toFixed(1) + "K" : String(n);

const fmtTime = (s: number) => {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return m + ":" + (sec < 10 ? "0" : "") + sec;
};

const fmtCount = (n: number | null | undefined, singular: string, plural: string) => {
  const num = Number(n || 0);
  return `${fmt(num)} ${num === 1 ? singular : plural}`;
};

const hash = (s: string) => {
  const str = String(s || "");
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
};

const handleOf = (id: string) =>
  "@user" + String(10000 + (hash(id) % 90000));

const channelNameOf = (v: Pick<Video, "channel_name" | "user_id">) =>
  v.channel_name?.trim() || handleOf(v.user_id);

const normalizeEmail = (value: string) => value.trim().toLowerCase();

const isValidEmail = (value: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const formatAuthError = (msg: string) => {
  const lower = (msg || "").toLowerCase();
  if (lower.includes("invalid login credentials")) {
    return "गलत Email या Password। कृपया दोनों दोबारा जाँचें, या नीचे 'Forgot password?' दबाकर नया password बनाएँ।";
  }
  if (lower.includes("email not confirmed")) {
    return "आपका Email अभी verify नहीं हुआ है। अपना Inbox और Spam folder खोलें, confirmation link पर क्लिक करें, फिर Login करें।";
  }
  if (lower.includes("user already registered") || lower.includes("already exists")) {
    return "इस Email से account पहले से बना है। कृपया 'Login' पर जाकर साइन इन करें या 'Forgot password?' इस्तेमाल करें।";
  }
  if (lower.includes("invalid format") || lower.includes("invalid email") || lower.includes("unable to validate email")) {
    return "यह Email सही नहीं लग रहा। पूरा Email लिखें (जैसे name@gmail.com) और दोबारा कोशिश करें।";
  }
  if (lower.includes("rate limit") || lower.includes("too many requests") || lower.includes("email rate limit")) {
    return "थोड़ी देर में बहुत ज़्यादा प्रयास हुए हैं। कृपया 5–10 मिनट रुककर फिर कोशिश करें।";
  }
  if (lower.includes("password should be at least") || lower.includes("weak password")) {
    return "Password कम से कम 6 अक्षरों का होना चाहिए। थोड़ा मज़बूत password चुनकर दोबारा कोशिश करें।";
  }
  if (lower.includes("same password") || lower.includes("should be different from the old")) {
    return "नया password पुराने password से अलग होना चाहिए। कोई दूसरा password लिखें।";
  }
  if (lower.includes("token has expired") || lower.includes("otp_expired") || lower.includes("expired") || lower.includes("invalid grant")) {
    return "यह reset link पुराना (expire) हो गया है। कृपया 'Forgot password?' दबाकर नया link मँगाएँ।";
  }
  if (lower.includes("provider is not enabled") || lower.includes("unsupported provider")) {
    return "Google Login अभी चालू नहीं है। Supabase → Authentication → Providers → Google को Enable करें या Email/Password से Login करें।";
  }
  if (lower.includes("access_denied")) {
    return "Google Login रद्द (cancel) हो गया। कृपया दोबारा 'Continue with Google' दबाएँ।";
  }
  if (lower.includes("disallowed_useragent")) {
    return "इस ऐप/इन-ऐप ब्राउज़र में Google Login ब्लॉक है। कृपया Chrome या Safari में खोलकर Login करें, या Email/Password का उपयोग करें।";
  }
  if (lower.includes("redirect_uri_mismatch")) {
    return "Google OAuth Redirect URI सही नहीं है। Google Cloud Console में https://ujtxfkruyhcxnmygnlrs.supabase.co/auth/v1/callback जोड़ें।";
  }
  if (lower.includes("unauthorized_client") || lower.includes("invalid_client")) {
    return "Google OAuth Client ID या Secret गलत है। Supabase में Google provider की सेटिंग जाँचें।";
  }
  if (lower.includes("redirect") && lower.includes("not allowed")) {
    return "यह वेबसाइट डोमेन Supabase Redirect URLs में नहीं जुड़ा है। Supabase → Authentication → URL Configuration जाँचें।";
  }
  if (lower.includes("exchange") || lower.includes("code verifier") || lower.includes("bad_oauth_callback")) {
    return "Google Login सत्र पूरा नहीं हो सका। कृपया दोबारा 'Continue with Google' दबाएँ।";
  }
  if (lower.includes("server_error") || lower.includes("temporarily_unavailable")) {
    return "Google Login सर्वर में अस्थायी समस्या आई है। कृपया कुछ देर बाद दोबारा कोशिश करें।";
  }
  if (lower.includes("signups not allowed") || lower.includes("signup is disabled")) {
    return "अभी नए accounts बनाना बंद है। कृपया बाद में कोशिश करें या admin से संपर्क करें।";
  }
  if (lower.includes("failed to fetch") || lower.includes("network")) {
    return "इंटरनेट कनेक्शन कमजोर है या server से जुड़ा नहीं जा सका। अपना नेटवर्क जाँचकर दोबारा कोशिश करें।";
  }
  return msg
    ? `समस्या आई: ${msg}। कृपया दोबारा कोशिश करें।`
    : "Login में समस्या आई। कृपया कुछ देर बाद दोबारा कोशिश करें।";
};

const isEmbeddedWebView = (): boolean => {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /\bwv\b|FBAN|FBAV|Instagram|Line\/|WhatsApp|Snapchat|Twitter|MicroMessenger/i.test(ua);
};

const AUTH_RETURN_STATE_KEY = "mivo_auth_return_state_v1";
const AUTH_RETURN_TTL_MS = 10 * 60 * 1000;

const AUTH_RETURN_INFO_PAGES: ReadonlyArray<InfoPageKey> = ["about", "contact", "privacy", "terms"];

type AuthReturnState = {
  active: string;
  selectedChannel: { id: string; name: string } | null;
  showYouTab: boolean;
  playingId: string | null;
  miniPlayer: boolean;
  shortsOpen: boolean;
  shortVideoId: string | null;
  showSettings: boolean;
  showPlaylists: boolean;
  showUpload: boolean;
  ownerDashOpen: boolean;
  infoPage: InfoPageKey | null;
  scrollY: number;
  savedAt: number;
};

const saveAuthReturnState = (state: Omit<AuthReturnState, "savedAt">) => {
  try {
    sessionStorage.setItem(
      AUTH_RETURN_STATE_KEY,
      JSON.stringify({ ...state, savedAt: Date.now() })
    );
  } catch {}
};

const clearAuthReturnState = () => {
  try {
    sessionStorage.removeItem(AUTH_RETURN_STATE_KEY);
  } catch {}
};

const consumeAuthReturnState = (): AuthReturnState | null => {
  try {
    const raw = sessionStorage.getItem(AUTH_RETURN_STATE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(AUTH_RETURN_STATE_KEY);
    const parsed = JSON.parse(raw) as Partial<AuthReturnState>;
    if (!parsed || typeof parsed.savedAt !== "number") return null;
    if (Date.now() - parsed.savedAt > AUTH_RETURN_TTL_MS) return null;
    const rawInfoPage = typeof parsed.infoPage === "string" ? parsed.infoPage : "";
    const safeInfoPage = AUTH_RETURN_INFO_PAGES.includes(rawInfoPage as InfoPageKey)
      ? (rawInfoPage as InfoPageKey)
      : null;
    return {
      active: typeof parsed.active === "string" && parsed.active ? parsed.active : "Home",
      selectedChannel:
        parsed.selectedChannel &&
        typeof parsed.selectedChannel.id === "string" &&
        typeof parsed.selectedChannel.name === "string"
          ? parsed.selectedChannel
          : null,
      showYouTab: Boolean(parsed.showYouTab),
      playingId: typeof parsed.playingId === "string" ? parsed.playingId : null,
      miniPlayer: Boolean(parsed.miniPlayer),
      shortsOpen: Boolean(parsed.shortsOpen),
      shortVideoId: typeof parsed.shortVideoId === "string" ? parsed.shortVideoId : null,
      showSettings: Boolean(parsed.showSettings),
      showPlaylists: Boolean(parsed.showPlaylists),
      showUpload: Boolean(parsed.showUpload),
      ownerDashOpen: Boolean(parsed.ownerDashOpen),
      infoPage: safeInfoPage,
      scrollY: typeof parsed.scrollY === "number" && Number.isFinite(parsed.scrollY) ? Math.max(0, parsed.scrollY) : 0,
      savedAt: parsed.savedAt
    };
  } catch {
    return null;
  }
};

const getAuthMsgTone = (msg: string): "success" | "info" | "error" => {
  if (msg.includes("Account बन गया") || msg.includes("भेज दिया") || msg.includes("Login सफल")) return "success";
  if (msg.includes("Google पेज खुल रहा है") || msg.includes("Google लॉगिन विंडो") || msg.includes("सुरक्षित करें")) return "info";
  return "error";
};

const colorOf = (id: string) =>
  ["#8b5cf6", "#ef4444", "#10b981", "#f59e0b", "#3b82f6", "#ec4899"][
    hash(id) % 6
  ];

const Ic = ({ d, size = 24, fill = "none" }:
  { d: string; size?: number; fill?: string }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill={fill}
    stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round">
    <path d={d} />
  </svg>
);

const P = {
  home: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10",
  like: "M7 11v9H4v-9h3zm0 0l4-8c1.5 0 2.5 1.2 2 3l-.7 3H19a2 2 0 0 1 2 2.4l-1.3 6A2 2 0 0 1 17.7 20H7",
  dislike: "M17 13V4h3v9h-3zm0 0l-4 8c-1.5 0-2.5-1.2-2-3l.7-3H5a2 2 0 0 1-2-2.4l1.3-6A2 2 0 0 1 6.3 4H17",
  comment: "M4 4h16v12H8l-4 4z",
  save: "M6 3h12v18l-6-4-6 4z",
  share: "M4 12v7h16v-7M12 3v12M7 8l5-5 5 5",
  download: "M12 3v12m0 0l-4-4m4 4l4-4M4 19h16",
  flag: "M5 21V4m0 0h11l-2 4 2 4H5",
  more: "M12 5v.01M12 12v.01M12 19v.01",
  back: "M15 5l-7 7 7 7",
  plus: "M12 5v14M5 12h14",
  subs: "M4 6h16M6 3h12M4 9h16v11H4z",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0",
  user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8",
  trash: "M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14",
  menu: "M3 6h18M3 12h18M3 18h18",
  close: "M6 6l12 12M18 6L6 18",
  play: "M6 4l14 8-14 8V4z",
  pause: "M6 4h4v16H6zM14 4h4v16h-4z",
  volume: "M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M19 5a9 9 0 0 1 0 14",
  mute: "M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6",
  fullscreen: "M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3",
  exitFullscreen: "M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3",
  history: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2",
  playlist: "M3 6h12M3 12h12M3 18h8M17 14v7M14 17.5h6",
  explore: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm3.5 6.5l-2 5-5 2 2-5 5-2z",
  series: "M4 5h16v11H4zM8 19h8M12 16v3",
  live: "M12 12a1 1 0 1 0 0 .01M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.5 5.5a9 9 0 0 0 0 13M18.5 5.5a9 9 0 0 1 0 13"
};

const ShortsIcon = ({ size = 24 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round">
    <rect x="6" y="2" width="12" height="20" rx="4" />
    <path d="M10 9l5 3-5 3z" />
  </svg>
);

const initialOf = (name?: string | null, id = "u") => {
  const cleaned = (name || "").trim().replace(/^@+/, "");
  if (cleaned) return cleaned.charAt(0).toUpperCase();
  return handleOf(id).replace(/^@+/, "").charAt(0).toUpperCase() || "U";
};

const Avatar = ({ id, name, avatarUrl, size = 36 }:
  { id: string; name?: string | null; avatarUrl?: string | null; size?: number }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const retryTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setImgFailed(false);
    setRetryCount(0);
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [avatarUrl]);

  const handleImgError = () => {
    if (retryCount < 1 && avatarUrl) {
      if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        setRetryCount(c => c + 1);
      }, 1500);
      return;
    }
    setImgFailed(true);
  };

  const label = initialOf(name, id);
  if (avatarUrl && !imgFailed) {
    return (
      <img
        key={retryCount}
        src={avatarUrl}
        alt={name || label}
        referrerPolicy="no-referrer"
        decoding="async"
        onError={handleImgError}
        style={{
          width: size, height: size, borderRadius: "50%",
          objectFit: "cover", flex: "none", display: "block"
        }}
      />
    );
  }
  return (
    <div style={{
      width: size, height: size, borderRadius: "50%",
      background: colorOf(id), flex: "none",
      display: "flex", alignItems: "center", justifyContent: "center",
      fontWeight: 700, fontSize: size * 0.42, color: "#fff"
    }}>
      {label}
    </div>
  );
};

/* ---------- Home feed: lightweight thumbnail-only video card (zero inline autoplay) ---------- */
function FeedCard({
  video,
  onOpen,
  onChannel,
  onMore,
  onAnalytics,
  displayName,
  avatarUrl,
  eager
}: {
  video: Video;
  onOpen: (v: Video) => void;
  onChannel: (v: Video) => void;
  onMore?: (v: Video) => void;
  onAnalytics?: (v: Video) => void;
  alwaysReadDuration?: boolean;
  displayName?: string;
  avatarUrl?: string;
  eager?: boolean;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const impressedRef = useRef(false);

  const ytId = extractYouTubeVideoId(video.video_url);
  const knownDur = Number(video.duration || 0) > 0
    ? Math.round(Number(video.duration))
    : getCachedDuration(video.id, ytId);

  const [dur, setDur] = useState<number>(knownDur);
  const [imgFailed, setImgFailed] = useState(false);
  const [healedThumb, setHealedThumb] = useState<string | null>(() => getHealedThumbnailUrl(video.id));
  const [healFailed, setHealFailed] = useState(false);

  const { src: cleanThumbSrc, fallback: cleanThumbFallback } = resolveCleanThumbnail(
    video.thumbnail_url,
    video.video_url
  );
  const resolvedThumb = cleanThumbSrc || healedThumb || null;

  useEffect(() => {
    setImgFailed(false);
    setHealFailed(false);
    setHealedThumb(getHealedThumbnailUrl(video.id));
    const nextDur = Number(video.duration || 0) > 0
      ? Math.round(Number(video.duration))
      : getCachedDuration(video.id, ytId);
    if (nextDur > 0) {
      setDur(nextDur);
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
  }, [video.id, video.thumbnail_url, video.video_url, video.duration, ytId]);

  useEffect(() => {
    return subscribeThumbnailHealed(video.id, url => {
      setHealedThumb(url);
      setImgFailed(false);
      setHealFailed(false);
    });
  }, [video.id]);

  const cardOffline = typeof navigator !== "undefined" && navigator.onLine === false;

  useEffect(() => {
    if (ytId || !video.video_url) return;
    if (cardOffline) {
      setHealFailed(true);
      return;
    }
    if (cleanThumbSrc && !imgFailed) return;
    if (healedThumb && !imgFailed) return;
    let cancelled = false;
    void autoHealVideoThumbnail({
      videoId: video.id,
      videoUrl: video.video_url,
      ownerUserId: video.user_id,
      seekSeconds: 0.5
    }).then(url => {
      if (cancelled) return;
      if (url) {
        setHealedThumb(url);
        setImgFailed(false);
      } else {
        setHealFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [video.id, video.video_url, video.user_id, ytId, cardOffline, cleanThumbSrc, healedThumb, imgFailed]);

  // One-shot impression analytics
  useEffect(() => {
    const el = boxRef.current;
    if (!el || impressedRef.current) return;
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !impressedRef.current) {
          impressedRef.current = true;
          trackImpression(video.id);
          io.disconnect();
        }
      },
      { threshold: 0.35 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [video.id]);

  return (
    <article className="feedcard">
      <div
        ref={boxRef}
        className="feedthumb"
        style={{
          background: "#F5F3FF",
          borderRadius: 12,
          overflow: "hidden"
        }}
        onClick={() => onOpen(video)}
      >
        {resolvedThumb && !imgFailed ? (
          <img
            src={resolvedThumb}
            alt={video.title}
            loading={eager ? "eager" : "lazy"}
            decoding={eager ? "sync" : "async"}
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", background: "#F5F3FF" }}
            onLoad={e => {
              const nw = e.currentTarget.naturalWidth;
              if (cleanThumbFallback && (nw === 0 || nw === 120) && e.currentTarget.src !== cleanThumbFallback) {
                e.currentTarget.src = cleanThumbFallback;
              } else if ((nw === 0 || nw === 120) && !cleanThumbFallback) {
                setImgFailed(true);
              } else if (nw === 120 && e.currentTarget.src === cleanThumbFallback) {
                setImgFailed(true);
              }
            }}
            onError={e => {
              if (cleanThumbFallback && e.currentTarget.src !== cleanThumbFallback) {
                e.currentTarget.src = cleanThumbFallback;
              } else {
                setImgFailed(true);
              }
            }}
          />
        ) : !ytId && video.video_url && !healFailed && !cardOffline ? (
          <ThumbLoadingBox />
        ) : (
          <MivoThumbFallback title={video.title} />
        )}
        {dur > 0 && <span className="dur">{fmtTime(dur)}</span>}
      </div>
      <div className="feedrow">
        <button
          type="button"
          className="avatar-btn"
          aria-label={`Open ${displayName || channelNameOf(video)}`}
          onClick={e => { e.stopPropagation(); onChannel(video); }}
        >
          <Avatar
            id={video.user_id}
            name={displayName || video.channel_name}
            avatarUrl={avatarUrl || undefined}
            size={36}
          />
        </button>
        <div className="feedtext" onClick={() => onOpen(video)}>
          <div className="feedtitle">{video.title}</div>
          <div className="feedmeta">
            <span
              className="ch-link"
              onClick={e => { e.stopPropagation(); onChannel(video); }}
            >
              {displayName || channelNameOf(video)}
            </span>
            {" · "}{fmtCount(video.views, "view", "views")} · {timeAgo(video.created_at)}
          </div>
        </div>
        {onMore && (
          <button
            type="button"
            className="card-more"
            aria-label="More options"
            title="More options"
            onClick={e => {
              e.stopPropagation();
              onMore(video);
            }}
            style={{
              width: 34,
              height: 34,
              borderRadius: "50%",
              background: "transparent",
              border: 0,
              color: "#5B21B6",
              display: "grid",
              placeItems: "center",
              flex: "none",
              cursor: "pointer"
            }}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
              <circle cx="12" cy="5" r="2" />
              <circle cx="12" cy="12" r="2" />
              <circle cx="12" cy="19" r="2" />
            </svg>
          </button>
        )}
      </div>

      {onAnalytics && (
        <div style={{ padding: "2px 12px 2px 58px" }}>
          <button
            type="button"
            className="card-analytics-btn"
            onClick={e => {
              e.stopPropagation();
              onAnalytics(video);
            }}
          >
            📊 Analytics
          </button>
        </div>
      )}
    </article>
  );
}

/* ---------- Shorts shelf inside Home ---------- */
function Shelf({ shorts, onOpen, onViewAll, onMore, title = "MIVO Shorts" }: {
  shorts: Video[];
  onOpen: (v: Video) => void;
  onViewAll?: () => void;
  onMore?: (v: Video) => void;
  title?: string;
}) {
  return (
    <section className="shelf" style={{ gridColumn: "1 / -1", padding: "4px 0 6px" }}>
      <div className="shelfhead" style={{ padding: "0 2px 10px" }}>
        <div className="shelfhead-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span
            style={{
              width: 28,
              height: 28,
              borderRadius: 9,
              background: "linear-gradient(135deg, #7C3AED, #4F46E5)",
              color: "#ffffff",
              display: "inline-grid",
              placeItems: "center",
              boxShadow: "0 2px 8px rgba(109, 40, 217, 0.28)",
              flex: "none"
            }}
          >
            <ShortsIcon size={16} />
          </span>
          <span style={{ fontWeight: 800, fontSize: 17, color: "#0f0f0f", letterSpacing: "-0.2px" }}>
            {title}
          </span>
        </div>
        {onViewAll && (
          <button type="button" className="shelfhead-btn" onClick={onViewAll}>
            View all
          </button>
        )}
      </div>
      <div className="shelfgrid">
        {shorts.map(v => (
          <div
            key={v.id}
            className="shelfcard"
            onClick={() => onOpen(v)}
            style={{
              position: "relative",
              borderRadius: 14,
              overflow: "hidden",
              border: "1px solid #EDE9FE",
              boxShadow: "0 3px 10px rgba(109, 40, 217, 0.08)"
            }}
          >
            <SmartCardThumb
              videoId={v.id}
              videoUrl={v.video_url}
              thumbnailUrl={v.thumbnail_url}
              ownerUserId={v.user_id}
              title={v.title}
            />
            <span
              style={{
                position: "absolute",
                top: 8,
                left: 8,
                zIndex: 2,
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                background: "#6D28D9",
                color: "#ffffff",
                fontSize: 10,
                fontWeight: 700,
                padding: "3px 7px",
                borderRadius: 999,
                boxShadow: "0 2px 6px rgba(15, 10, 30, 0.35)"
              }}
            >
              <ShortsIcon size={11} />
              Shorts
            </span>
            {onMore && (
              <button
                type="button"
                aria-label="More options"
                title="More options"
                onClick={e => {
                  e.stopPropagation();
                  onMore(v);
                }}
                style={{
                  position: "absolute",
                  top: 6,
                  right: 6,
                  zIndex: 3,
                  width: 30,
                  height: 30,
                  borderRadius: "50%",
                  border: 0,
                  background: "rgba(15, 10, 30, 0.52)",
                  color: "#ffffff",
                  display: "grid",
                  placeItems: "center",
                  cursor: "pointer",
                  backdropFilter: "blur(4px)"
                }}
              >
                <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true">
                  <circle cx="12" cy="5" r="2" />
                  <circle cx="12" cy="12" r="2" />
                  <circle cx="12" cy="19" r="2" />
                </svg>
              </button>
            )}
            <div className="shelftitle">
              <div className="shelftitle-text">{v.title}</div>
              <div className="shelftitle-views">
                {fmtCount(v.views, "view", "views")}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function HomeCommunityPostCard({
  post,
  creatorName,
  avatarUrl,
  onOpenChannel
}: {
  post: CommunityPost;
  creatorName: string;
  avatarUrl?: string;
  onOpenChannel: () => void;
}) {
  return (
    <article
      style={{
        gridColumn: "1 / -1",
        background: "#FFFFFF",
        border: "1px solid #E9D5FF",
        borderRadius: 16,
        padding: "14px 16px",
        boxShadow: "0 4px 16px rgba(109, 40, 217, 0.06)",
        color: "#0F0F0F"
      }}
    >
      <div
        onClick={onOpenChannel}
        style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, cursor: "pointer" }}
      >
        <Avatar id={post.user_id} name={creatorName} avatarUrl={avatarUrl || undefined} size={36} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: "#0F0F0F" }}>{creatorName}</span>
            <span
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                background: "#F3E8FF",
                color: "#6D28D9",
                border: "1px solid #DDD6FE",
                padding: "1.5px 7px",
                borderRadius: 999
              }}
            >
              Community Post
            </span>
          </div>
          <div style={{ fontSize: 11.5, color: "#6B7280", marginTop: 1 }}>
            {timeAgo(post.created_at)}
          </div>
        </div>
      </div>
      {post.content && (
        <p style={{ margin: "0 0 10px", fontSize: 14, lineHeight: 1.5, color: "#1F2937", whiteSpace: "pre-wrap" }}>
          {post.content}
        </p>
      )}
      {post.image_url && (
        <div
          onClick={onOpenChannel}
          style={{
            borderRadius: 12,
            overflow: "hidden",
            border: "1px solid #EDE9FE",
            marginBottom: 10,
            cursor: "pointer",
            background: "#F5F3FF"
          }}
        >
          <img
            src={post.image_url}
            alt="Community post"
            loading="lazy"
            onError={e => { e.currentTarget.style.display = "none"; }}
            style={{ width: "100%", maxHeight: 340, objectFit: "cover", display: "block", background: "#F5F3FF" }}
          />
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12.5, color: "#5B21B6", fontWeight: 600 }}>
        <span>♥ {fmtCount(post.likes_count, "like", "likes")}</span>
        <button
          type="button"
          onClick={onOpenChannel}
          style={{
            background: "#F5F3FF",
            color: "#6D28D9",
            border: "1px solid #DDD6FE",
            borderRadius: 999,
            padding: "5px 12px",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer"
          }}
        >
          View channel ›
        </button>
      </div>
    </article>
  );
}


/* ---------- Full-screen Shorts ---------- */
type ShortUI = {
  liked: boolean;
  likeCount: number;
  disliked: boolean;
  dislikeCount: number;
  commentCount: number;
  subscribed: boolean;
  isMine: boolean;
  userId: string | null;
  creatorName?: string;
  creatorHandle?: string;
  creatorAvatarUrl?: string;
  channelSubCount?: number;
};

type ShortActions = {
  onLike: () => void;
  onDislike: () => void;
  onComment: () => void;
  onSave: () => void;
  onShare: () => void;
  onReport: () => void;
  onSub: () => void;
  onDelete: () => void;
  onChannel: (v: Video) => void;
  onMenu: () => void;
  onNotInterested?: (v: Video) => void;
  onBlockChannel?: (v: Video) => void;
  onFeedback?: (v: Video) => void;
};

const fmtShortTime = (s: number) => {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (h > 0) return `${h}:${m < 10 ? "0" : ""}${m}:${sec < 10 ? "0" : ""}${sec}`;
  return `${m}:${sec < 10 ? "0" : ""}${sec}`;
};

const scrollAppToTopInstant = () => {
  if (typeof window === "undefined") return;
  try {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  } catch {
    try { window.scrollTo(0, 0); } catch {}
  }
  try { document.documentElement.scrollTop = 0; } catch {}
  try { document.body.scrollTop = 0; } catch {}
  try {
    const root = document.getElementById("root");
    if (root && root.scrollTop > 0) root.scrollTop = 0;
  } catch {}
};

function ShortItem({ video, active, preloadMode, muted, onUnmuteAll, playbackRate, quality, clearScreen, ccEnabled, onRestoreScreen, ui, actions }: {
  video: Video;
  active: boolean;
  preloadMode: "auto" | "metadata" | "none";
  muted: boolean;
  onUnmuteAll: () => void;
  playbackRate: SpeedOption;
  quality: QualityOption;
  clearScreen: boolean;
  ccEnabled: boolean;
  onRestoreScreen: () => void;
  ui: ShortUI;
  actions: ShortActions;
}) {
  const vid = useRef<HTMLVideoElement>(null);
  const shortHlsCtrlRef = useRef<HlsController | null>(null);
  const ytIframeRef = useRef<HTMLIFrameElement>(null);
  const ytTimersRef = useRef<number[]>([]);
  const ytPlayingRef = useRef(true);
  const activeRef = useRef(active);
  activeRef.current = active;
  const mutedFallbackRef = useRef(false);
  const [needsUnmuteBtn, setNeedsUnmuteBtn] = useState(false);
  const scrubbingRef = useRef(false);
  const pulseTimer = useRef<number | null>(null);
  const [curTime, setCurTime] = useState(0);
  const [dur, setDur] = useState<number>(() => {
    const raw = Number(video.duration || 0);
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  });
  const [pulseIcon, setPulseIcon] = useState<"play" | "pause" | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [posterVideoFailed, setPosterVideoFailed] = useState(false);
  const [healedThumb, setHealedThumb] = useState<string | null>(() => getHealedThumbnailUrl(video.id));
  const [healFailed, setHealFailed] = useState(false);
  const [resignedVideoUrl, setResignedVideoUrl] = useState<string | null>(null);
  const [resignedThumbUrl, setResignedThumbUrl] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string>("");
  const [hasFirstFrame, setHasFirstFrame] = useState<boolean>(false);
  const [buffering, setBuffering] = useState<boolean>(false);
  const videoResignTriedRef = useRef(false);
  const thumbResignTriedRef = useRef(false);
  const lockedVideoRef = useRef<{ id: string; url: string } | null>(null);
  const playStartedForIdRef = useRef<string | null>(null);
  const userPausedRef = useRef(false);
  const tapTouchRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const ytId = extractYouTubeVideoId(video.video_url);
  const shortIsIdriveVideo = !ytId && isIdriveMediaUrl(video.video_url);
  const { src: rawYtThumb, fallback: ytThumbFallback } = resolveCleanThumbnail(video.thumbnail_url, video.video_url);
  const shortVideoSignState = useResolvedMediaState(!ytId ? video.video_url : "");
  const shortThumbSignState = useResolvedMediaState(rawYtThumb);
  const signedShortVideo = shortVideoSignState.url;
  const signedShortThumb = shortThumbSignState.url;

  const effectiveVideoUrl = useMemo(() => {
    if (ytId) return video.video_url;
    if (!shortIsIdriveVideo) return video.video_url;
    if (resignedVideoUrl) {
      lockedVideoRef.current = { id: video.id, url: resignedVideoUrl };
      return resignedVideoUrl;
    }
    if (lockedVideoRef.current && lockedVideoRef.current.id === video.id && lockedVideoRef.current.url) {
      return lockedVideoRef.current.url;
    }
    if (signedShortVideo) {
      lockedVideoRef.current = { id: video.id, url: signedShortVideo };
      return signedShortVideo;
    }
    return "";
  }, [ytId, shortIsIdriveVideo, video.id, video.video_url, resignedVideoUrl, signedShortVideo]);

  const isShortHls = !ytId && isHlsUrl(effectiveVideoUrl);
  const isShortThumbSigning = Boolean(rawYtThumb && isIdriveMediaUrl(rawYtThumb) && shortThumbSignState.loading && !resignedThumbUrl);
  const isShortVideoSigning = Boolean(shortIsIdriveVideo && shortVideoSignState.loading && !effectiveVideoUrl);
  const effectiveThumbUrl = resignedThumbUrl || (rawYtThumb ? signedShortThumb : healedThumb) || null;
  const ytThumb = effectiveThumbUrl;

  const playShortOnce = (el: HTMLVideoElement | null, force = false) => {
    if (!el || !activeRef.current || ytId || userPausedRef.current) return;
    if (!force && playStartedForIdRef.current === video.id && !el.paused) return;
    playStartedForIdRef.current = video.id;
    const shouldMute = muted || mutedFallbackRef.current;
    el.muted = shouldMute;
    if (!shouldMute) el.volume = 1.0;
    el.playbackRate = playbackRate;
    const p = el.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        if (!activeRef.current) {
          el.muted = true;
          el.pause();
          return;
        }
        if (!shouldMute) {
          mutedFallbackRef.current = false;
          setNeedsUnmuteBtn(false);
        }
      }).catch(err => {
        if (err?.name === "AbortError") return;
        if (!activeRef.current) {
          el.muted = true;
          el.pause();
          return;
        }
        if (!el.muted) {
          mutedFallbackRef.current = true;
          el.muted = true;
          setNeedsUnmuteBtn(true);
          el.play()
            .then(() => {
              if (!activeRef.current) {
                el.muted = true;
                el.pause();
              }
            })
            .catch(e2 => {
              if (e2?.name === "AbortError") return;
            });
        }
      });
    }
  };

  useEffect(() => {
    setCurTime(0);
    const raw = Number(video.duration || 0);
    setDur(Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0);
    setThumbFailed(false);
    setPosterVideoFailed(false);
    setHealFailed(false);
    setVideoError("");
    setHasFirstFrame(false);
    setBuffering(false);
    setResignedVideoUrl(null);
    setResignedThumbUrl(null);
    mutedFallbackRef.current = false;
    setNeedsUnmuteBtn(false);
    videoResignTriedRef.current = false;
    thumbResignTriedRef.current = false;
    playStartedForIdRef.current = null;
    if (lockedVideoRef.current && lockedVideoRef.current.id !== video.id) {
      lockedVideoRef.current = null;
    }
    userPausedRef.current = false;
    setHealedThumb(getHealedThumbnailUrl(video.id));
    ytPlayingRef.current = true;
  }, [video.id, video.video_url, video.thumbnail_url, video.duration]);

  useEffect(() => {
    if (ytId || !effectiveVideoUrl || !isShortHls || (!active && preloadMode !== "metadata")) {
      shortHlsCtrlRef.current = null;
      return;
    }
    const el = vid.current;
    if (!el) return;
    const ctrl = attachHlsController(el, effectiveVideoUrl, {
      onError: msg => {
        if (active) {
          setBuffering(false);
          setVideoError(msg);
        }
      }
    });
    shortHlsCtrlRef.current = ctrl;
    const targetHeight = quality === "Auto" ? null : parseInt(quality, 10) || null;
    if (targetHeight !== null) ctrl.setTargetHeight(targetHeight);
    return () => {
      ctrl.destroy();
      if (shortHlsCtrlRef.current === ctrl) shortHlsCtrlRef.current = null;
    };
  }, [ytId, effectiveVideoUrl, isShortHls, active, preloadMode]);

  const qualityChangedRef = useRef(false);
  useEffect(() => {
    if (!isShortHls || !shortHlsCtrlRef.current) return;
    if (!qualityChangedRef.current) {
      qualityChangedRef.current = true;
      if (quality === "Auto") return;
    }
    const targetHeight = quality === "Auto" ? null : parseInt(quality, 10) || null;
    shortHlsCtrlRef.current.setTargetHeight(targetHeight);
  }, [isShortHls, quality]);

  useEffect(() => {
    if (shortIsIdriveVideo && shortVideoSignState.failed && !effectiveVideoUrl && active) {
      setVideoError("Could not authorize Short stream. Tap Retry.");
    }
  }, [shortIsIdriveVideo, shortVideoSignState.failed, effectiveVideoUrl, active]);

  useEffect(() => {
    const v = vid.current;
    if (!v || ytId || !effectiveVideoUrl) return;
    v.setAttribute("playsinline", "true");
    v.setAttribute("webkit-playsinline", "true");
    v.playsInline = true;
    if (active) {
      if (!userPausedRef.current && v.readyState >= 2) {
        playShortOnce(v);
      }
    } else {
      playStartedForIdRef.current = null;
      v.muted = true;
      v.pause();
      setNeedsUnmuteBtn(false);
    }
  }, [active, effectiveVideoUrl, ytId]);

  useEffect(() => {
    if (vid.current) {
      if (active) {
        const shouldMute = muted;
        if (!shouldMute) {
          mutedFallbackRef.current = false;
          setNeedsUnmuteBtn(false);
        }
        vid.current.muted = shouldMute;
        if (!shouldMute) vid.current.volume = 1.0;
      } else {
        vid.current.muted = true;
      }
    }
    if (ytId) {
      if (active) {
        if (muted) {
          setNeedsUnmuteBtn(false);
          sendYouTubeCommand(ytIframeRef.current, "mute");
        } else {
          sendYouTubeCommand(ytIframeRef.current, "unMute");
          sendYouTubeCommand(ytIframeRef.current, "setVolume", [100]);
        }
      } else if (ytIframeRef.current) {
        sendYouTubeCommand(ytIframeRef.current, "mute");
        sendYouTubeCommand(ytIframeRef.current, "pauseVideo");
      }
    }
  }, [muted, ytId, active]);

  useEffect(() => {
    if (vid.current) vid.current.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    if (!ytId || !active) return;
    const onMessage = (event: MessageEvent) => {
      const iframe = ytIframeRef.current;
      if (!iframe || event.source !== iframe.contentWindow) return;
      let payload: unknown = event.data;
      if (typeof payload === "string") {
        try { payload = JSON.parse(payload); } catch { return; }
      }
      if (!payload || typeof payload !== "object") return;
      const msg = payload as {
        event?: string;
        info?: { currentTime?: number; duration?: number; playerState?: number; muted?: boolean };
      };
      if (msg.event === "onReady") {
        subscribeYouTubeIframe(iframe);
        if (muted) {
          sendYouTubeCommand(iframe, "mute");
        } else {
          sendYouTubeCommand(iframe, "unMute");
          sendYouTubeCommand(iframe, "setVolume", [100]);
        }
      }
      const info = msg.info;
      if (!info || typeof info !== "object") return;
      if (typeof info.muted === "boolean" && !muted) {
        setNeedsUnmuteBtn(info.muted && ytPlayingRef.current);
      }
      if (typeof info.duration === "number" && Number.isFinite(info.duration) && info.duration > 0) {
        setDur(info.duration);
      }
      if (typeof info.currentTime === "number" && Number.isFinite(info.currentTime) && !scrubbingRef.current) {
        setCurTime(info.currentTime);
      }
      if (typeof info.playerState === "number") {
        if (info.playerState === 1) {
          ytPlayingRef.current = true;
          if (!muted) {
            sendYouTubeCommand(iframe, "unMute");
            sendYouTubeCommand(iframe, "setVolume", [100]);
          }
        } else if (info.playerState === 2 || info.playerState === 0) {
          ytPlayingRef.current = false;
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      // Strictly stop & mute background Short when swiping away
      if (ytIframeRef.current) {
        sendYouTubeCommand(ytIframeRef.current, "mute");
        sendYouTubeCommand(ytIframeRef.current, "pauseVideo");
      }
      window.removeEventListener("message", onMessage);
      ytTimersRef.current.forEach(id => window.clearTimeout(id));
      ytTimersRef.current = [];
    };
  }, [ytId, active, muted]);

  useEffect(() => {
    return () => {
      if (pulseTimer.current !== null) window.clearTimeout(pulseTimer.current);
      ytTimersRef.current.forEach(id => window.clearTimeout(id));
      ytTimersRef.current = [];
    };
  }, []);

  const handleYtLoad = () => {
    ytTimersRef.current.forEach(id => window.clearTimeout(id));
    ytTimersRef.current = [];
    const ping = () => subscribeYouTubeIframe(ytIframeRef.current);
    ping();
    [250, 800, 1600].forEach(delay => {
      ytTimersRef.current.push(window.setTimeout(ping, delay));
    });
  };

  const triggerPulse = (kind: "play" | "pause") => {
    setPulseIcon(kind);
    if (pulseTimer.current !== null) window.clearTimeout(pulseTimer.current);
    pulseTimer.current = window.setTimeout(() => setPulseIcon(null), 800);
  };

  const tap = () => {
    if (clearScreen) {
      onRestoreScreen();
      return;
    }
    if (ytId) {
      const iframe = ytIframeRef.current;
      if (!iframe) return;
      if (ytPlayingRef.current) {
        sendYouTubeCommand(iframe, "pauseVideo");
        ytPlayingRef.current = false;
        triggerPulse("pause");
      } else {
        sendYouTubeCommand(iframe, "playVideo");
        ytPlayingRef.current = true;
        triggerPulse("play");
      }
      return;
    }
    const v = vid.current;
    if (!v) return;
    if (v.paused) {
      userPausedRef.current = false;
      v.play().catch(err => {
        if (err?.name === "AbortError") return;
        v.muted = true;
        v.play().catch(e2 => {
          if (e2?.name === "AbortError") return;
        });
      });
      triggerPulse("play");
    } else {
      userPausedRef.current = true;
      v.pause();
      triggerPulse("pause");
    }
  };

  const handleShortSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    setCurTime(val);
    if (ytId) {
      sendYouTubeCommand(ytIframeRef.current, "seekTo", [val, true]);
    } else if (vid.current) {
      vid.current.currentTime = val;
    }
  };

  const pct = dur > 0 ? Math.min(100, (curTime / dur) * 100) : 0;

  const captionText = ccEnabled
    ? (cleanVideoTitle(video.description || "").trim() || "No caption track available for this Short")
    : "";

  const renderPosterFallback = () =>
    isShortThumbSigning ? (
      <ThumbLoadingBox />
    ) : ytThumb && !thumbFailed ? (
      <img
        src={ytThumb}
        alt={video.title}
        onLoad={e => {
          const nw = e.currentTarget.naturalWidth;
          if (ytThumbFallback && (nw === 0 || nw === 120) && e.currentTarget.src !== ytThumbFallback) {
            e.currentTarget.src = ytThumbFallback;
          } else if ((nw === 0 || nw === 120) && !ytThumbFallback) {
            setThumbFailed(true);
          }
        }}
        onError={e => {
          if (rawYtThumb && isIdriveMediaUrl(rawYtThumb) && !thumbResignTriedRef.current) {
            thumbResignTriedRef.current = true;
            void requestSignedMediaUrl(rawYtThumb, true).then(fresh => {
              if (fresh) {
                setResignedThumbUrl(fresh);
                setThumbFailed(false);
              } else {
                setThumbFailed(true);
              }
            });
            return;
          }
          if (ytThumbFallback && e.currentTarget.src !== ytThumbFallback) {
            e.currentTarget.src = ytThumbFallback;
          } else {
            setThumbFailed(true);
          }
        }}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          background: "#F5F3FF",
          display: "block",
          pointerEvents: "none"
        }}
      />
    ) : !ytId && effectiveVideoUrl && !posterVideoFailed && !(typeof navigator !== "undefined" && navigator.onLine === false) ? (
      <video
        key={`poster:${effectiveVideoUrl}`}
        src={effectiveVideoUrl.includes("#") ? effectiveVideoUrl : `${effectiveVideoUrl}#t=0.1`}
        preload="metadata"
        muted
        playsInline
        aria-label={video.title}
        onError={() => {
          if (isIdriveMediaUrl(video.video_url) && !videoResignTriedRef.current) {
            videoResignTriedRef.current = true;
            void requestSignedMediaUrl(video.video_url, true).then(fresh => {
              if (fresh) setResignedVideoUrl(fresh);
              else setPosterVideoFailed(true);
            });
            return;
          }
          setPosterVideoFailed(true);
        }}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          background: "#000",
          display: "block",
          pointerEvents: "none"
        }}
      />
    ) : isShortVideoSigning ? (
      <ThumbLoadingBox />
    ) : (
      <MivoThumbFallback title={video.title} />
    );

  useEffect(() => {
    return subscribeThumbnailHealed(video.id, url => {
      setHealedThumb(url);
      setThumbFailed(false);
      setHealFailed(false);
    });
  }, [video.id]);

  const retryShortPlayback = () => {
    setVideoError("");
    videoResignTriedRef.current = true;
    if (isIdriveMediaUrl(video.video_url)) {
      void requestSignedMediaUrl(video.video_url, true).then(fresh => {
        if (fresh) setResignedVideoUrl(fresh);
        else setVideoError("Could not load fresh streaming URL. Tap Retry.");
      });
    } else if (vid.current) {
      vid.current.load();
      vid.current.play().catch(() => {});
    }
  };

  return (
    <div className="shortitem">
      <div className="shortbox">
        {ytId ? (
          active ? (
            <div
              style={{
                width: "100%",
                height: "100%",
                overflow: "hidden",
                background: "#000",
                position: "relative",
                pointerEvents: "none"
              }}
            >
              <img
                src={`https://i.ytimg.com/vi/${encodeURIComponent(ytId)}/hqdefault.jpg`}
                alt=""
                aria-hidden="true"
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  pointerEvents: "none",
                  zIndex: 0
                }}
              />
              <iframe
                key={ytId}
                ref={ytIframeRef}
                onLoad={handleYtLoad}
                src={getYouTubeEmbedUrl(ytId, {
                  autoplay: true,
                  muted: !active || muted,
                  loop: true,
                  controls: false,
                  showinfo: false,
                  ivLoadPolicy: 3,
                  disablekb: true,
                  fs: false,
                  enableJsApi: true
                })}
                title={video.title || "YouTube Short"}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  maxWidth: "100%",
                  border: 0,
                  background: "transparent",
                  display: "block",
                  zIndex: 1,
                  pointerEvents: "none",
                  transform: "scale(1.22)",
                  transformOrigin: "center center"
                }}
              />
            </div>
          ) : (
            renderPosterFallback()
          )
        ) : (active || preloadMode === "metadata") ? (
          effectiveVideoUrl ? (
            <>
              <video
                key={`short:${video.id}`}
                ref={vid}
                src={isShortHls ? undefined : effectiveVideoUrl}
                poster={effectiveThumbUrl || healedThumb || undefined}
                autoPlay={active}
                muted={active ? muted : true}
                loop
                playsInline
                preload={active ? "auto" : "metadata"}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "contain",
                  background: "#000",
                  display: "block",
                  opacity: hasFirstFrame ? 1 : 0,
                  transition: "opacity 0.25s ease",
                  pointerEvents: "none"
                }}
                onLoadStart={() => {
                  if (active) setBuffering(true);
                }}
                onLoadedData={() => {
                  setHasFirstFrame(true);
                  setBuffering(false);
                }}
                onWaiting={() => {
                  if (active) setBuffering(true);
                }}
                onStalled={() => {
                  if (active && !userPausedRef.current) setBuffering(true);
                }}
                onSeeking={() => {
                  if (active) setBuffering(true);
                }}
                onSeeked={() => {
                  setHasFirstFrame(true);
                  setBuffering(false);
                }}
                onCanPlay={e => {
                  setVideoError("");
                  setBuffering(false);
                  const v = e.currentTarget;
                  if (v.readyState >= 2) setHasFirstFrame(true);
                  playShortOnce(v);
                }}
                onPlaying={() => {
                  setVideoError("");
                  setHasFirstFrame(true);
                  setBuffering(false);
                }}
                onError={e => {
                  const code = e.currentTarget.error?.code;
                  setBuffering(false);
                  if (active) {
                    setVideoError(
                      code === 2
                        ? "Network error while streaming Short."
                        : code === 3
                        ? "Video format decode error on this browser."
                        : code === 4
                        ? "Short video source could not be loaded."
                        : "Unable to play this Short. Tap Retry."
                    );
                  }
                }}
                onLoadedMetadata={e => {
                  const v = e.currentTarget;
                  const d = v.duration;
                  if (Number.isFinite(d) && d > 0) setDur(d);
                  playShortOnce(v);
                  if (active && !video.thumbnail_url && !healedThumb && !healFailed && !(typeof navigator !== "undefined" && navigator.onLine === false)) {
                    void autoHealVideoThumbnail({
                      videoId: video.id,
                      videoUrl: effectiveVideoUrl,
                      ownerUserId: video.user_id,
                      seekSeconds: 0.5
                    }).then(url => {
                      if (url) setHealedThumb(url);
                      else setHealFailed(true);
                    });
                  }
                }}
                onTimeUpdate={e => {
                  const v = e.currentTarget;
                  if (v.currentTime > 0) {
                    setHasFirstFrame(true);
                    setBuffering(false);
                  }
                  if (Number.isFinite(v.duration) && v.duration > 0) setDur(v.duration);
                  if (!scrubbingRef.current) setCurTime(v.currentTime || 0);
                }}
              />
              {!active && (
                <div style={{ position: "absolute", inset: 0, zIndex: 2, pointerEvents: "none" }}>
                  {renderPosterFallback()}
                </div>
              )}
              {active && !videoError && (effectiveThumbUrl || healedThumb) && (
                <img
                  src={effectiveThumbUrl || healedThumb || undefined}
                  alt=""
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    inset: 0,
                    width: "100%",
                    height: "100%",
                    objectFit: "contain",
                    background: "#000",
                    opacity: hasFirstFrame ? 0 : 1,
                    transition: "opacity 0.25s ease",
                    zIndex: 2,
                    pointerEvents: "none"
                  }}
                />
              )}
              {active && (buffering || !hasFirstFrame) && !videoError && (
                <div
                  aria-label="Loading Short"
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "grid",
                    placeItems: "center",
                    pointerEvents: "none",
                    zIndex: 4
                  }}
                >
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: "50%",
                      background: "rgba(0, 0, 0, 0.38)",
                      display: "grid",
                      placeItems: "center"
                    }}
                  >
                    <div
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: "50%",
                        border: "2.5px solid rgba(255, 255, 255, 0.28)",
                        borderTopColor: "#ffffff",
                        animation: "mivoSpin 0.8s linear infinite"
                      }}
                    />
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              {renderPosterFallback()}
              {active && isShortVideoSigning && !videoError && (
                <div
                  aria-label="Preparing Short"
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "grid",
                    placeItems: "center",
                    pointerEvents: "none",
                    zIndex: 4
                  }}
                >
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: "50%",
                      background: "rgba(0, 0, 0, 0.38)",
                      display: "grid",
                      placeItems: "center"
                    }}
                  >
                    <div
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: "50%",
                        border: "2.5px solid rgba(255, 255, 255, 0.28)",
                        borderTopColor: "#ffffff",
                        animation: "mivoSpin 0.8s linear infinite"
                      }}
                    />
                  </div>
                </div>
              )}
            </>
          )
        ) : (
          renderPosterFallback()
        )}

        {active && !ytId && videoError && (
          <div
            role="alert"
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 15,
              background: "rgba(0, 0, 0, 0.78)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
              padding: "0 24px",
              textAlign: "center",
              color: "#fff"
            }}
          >
            <div style={{ fontSize: 13.5, fontWeight: 600, maxWidth: 280 }}>{videoError}</div>
            <button
              type="button"
              onClick={retryShortPlayback}
              style={{
                background: "#ffffff",
                border: "none",
                color: "#0f0f0f",
                borderRadius: 999,
                padding: "8px 22px",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer"
              }}
            >
              Retry
            </button>
          </div>
        )}

        {/* Transparent touch-capture overlay so only MIVO controls and Play/Pause handle taps across all Shorts */}
        {active && !clearScreen && (
          <div
            aria-label="Toggle Play or Pause"
            onTouchStart={e => {
              if (e.touches.length !== 1) return;
              tapTouchRef.current = {
                x: e.touches[0].clientX,
                y: e.touches[0].clientY,
                moved: false
              };
            }}
            onTouchMove={e => {
              const st = tapTouchRef.current;
              if (!st || e.touches.length !== 1) return;
              if (
                Math.abs(e.touches[0].clientY - st.y) > 10 ||
                Math.abs(e.touches[0].clientX - st.x) > 10
              ) {
                st.moved = true;
              }
            }}
            onClick={() => {
              const st = tapTouchRef.current;
              tapTouchRef.current = null;
              if (st?.moved) return;
              tap();
            }}
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 3,
              background: "transparent",
              touchAction: "pan-y",
              cursor: "pointer"
            }}
          />
        )}

        {!clearScreen && <div className="short-scrim" />}

        {clearScreen && (
          <button
            type="button"
            className="short-clear-pill"
            onClick={onRestoreScreen}
          >
            Tap to show controls
          </button>
        )}

        {ccEnabled && !clearScreen && captionText && (
          <div className="short-cc-bar">
            <span>{captionText.slice(0, 140)}</span>
          </div>
        )}

        {!clearScreen && pulseIcon && (
          <div className="short-pulse anim">
            {pulseIcon === "play" ? (
              <svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor">
                <path d="M8 5v14l11-7z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor">
                <rect x="6" y="4" width="4" height="16" rx="1" />
                <rect x="14" y="4" width="4" height="16" rx="1" />
              </svg>
            )}
          </div>
        )}

        {!clearScreen && (
          <>
            <div className="rail">
              <button type="button" onClick={e => { e.stopPropagation(); actions.onLike(); }} aria-label="Like">
                <span className={`rail-ico${ui.liked ? " active" : ""}`}>
                  <Ic d={P.like} size={22} fill={ui.liked ? "#a78bfa" : "none"} />
                </span>
                <span>{fmt(ui.likeCount)}</span>
              </button>
              <button type="button" onClick={e => { e.stopPropagation(); actions.onComment(); }} aria-label="Comments">
                <span className="rail-ico">
                  <Ic d={P.comment} size={22} />
                </span>
                <span>{ui.commentCount > 0 ? fmt(ui.commentCount) : "Comment"}</span>
              </button>
              <button type="button" onClick={e => { e.stopPropagation(); actions.onSave(); }} aria-label="Save">
                <span className="rail-ico">
                  <Ic d={P.save} size={22} />
                </span>
                <span>Save</span>
              </button>
              <button type="button" onClick={e => { e.stopPropagation(); actions.onShare(); }} aria-label="Share">
                <span className="rail-ico">
                  <Ic d={P.share} size={22} />
                </span>
                <span>Share</span>
              </button>
            </div>

            <div className="shortinfo">
              <div className="short-ch-row">
                <button
                  type="button"
                  className="short-ch-btn"
                  onClick={e => { e.stopPropagation(); actions.onChannel(video); }}
                >
                  <Avatar
                    id={video.user_id}
                    name={ui.creatorName || video.channel_name}
                    avatarUrl={ui.creatorAvatarUrl || undefined}
                    size={32}
                  />
                  <span className="short-ch-name">
                    {ui.creatorHandle || ui.creatorName || channelNameOf(video)}
                  </span>
                </button>
                <SubscriptionBellButton
                  subscribed={ui.subscribed}
                  channelId={video.user_id}
                  channelName={ui.creatorName || channelNameOf(video)}
                  userId={ui.userId}
                  className="subbtn"
                  onToggleSubscribe={actions.onSub}
                />
              </div>

              <div className="shorttitle">
                {((video.title || "").replace(/#[\p{L}\p{M}\p{N}_]+/gu, "").replace(/\s{2,}/g, " ").trim()) || video.title}
              </div>
            </div>

            {active && needsUnmuteBtn && (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  mutedFallbackRef.current = false;
                  setNeedsUnmuteBtn(false);
                  onUnmuteAll();
                  if (ytId) {
                    sendYouTubeCommand(ytIframeRef.current, "unMute");
                    sendYouTubeCommand(ytIframeRef.current, "setVolume", [100]);
                    sendYouTubeCommand(ytIframeRef.current, "playVideo");
                    ytPlayingRef.current = true;
                  } else if (vid.current) {
                    vid.current.muted = false;
                    vid.current.volume = 1.0;
                    vid.current.play().catch(() => {});
                  }
                }}
                style={{
                  position: "absolute",
                  left: "50%",
                  top: "50%",
                  transform: "translate(-50%, -50%)",
                  zIndex: 12,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  background: "linear-gradient(135deg, #7C3AED 0%, #4F46E5 100%)",
                  color: "#fff",
                  border: "1px solid rgba(255,255,255,0.35)",
                  borderRadius: 999,
                  padding: "10px 18px",
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  boxShadow: "0 8px 24px rgba(109, 40, 217, 0.5)"
                }}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" />
                </svg>
                <span>आवाज़ चालू करें</span>
              </button>
            )}

            <div
              onClick={e => e.stopPropagation()}
              style={{
                position: "absolute",
                left: 12,
                bottom: 24,
                zIndex: 8,
                fontSize: 11.5,
                fontWeight: 600,
                color: "rgba(255,255,255,0.95)",
                fontVariantNumeric: "tabular-nums",
                textShadow: "0 1px 3px rgba(0,0,0,0.9)",
                pointerEvents: "none"
              }}
            >
              {fmtShortTime(curTime)}
              <span style={{ color: "rgba(255,255,255,0.68)", fontWeight: 400 }}>
                {" / "}
                {fmtShortTime(dur)}
              </span>
            </div>

            <div
              className="shortbar-track"
              style={{
                left: 12,
                right: 12,
                bottom: 12,
                height: 3.5,
                borderRadius: 999,
                overflow: "visible",
                zIndex: 9,
                background: "rgba(255,255,255,0.28)"
              }}
            >
              <div className="shortbar" style={{ width: pct + "%", position: "relative", borderRadius: 999 }}>
                <span
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    right: -5,
                    top: "50%",
                    transform: "translateY(-50%)",
                    width: 10,
                    height: 10,
                    borderRadius: "50%",
                    background: "#a78bfa",
                    boxShadow: "0 0 0 2px rgba(255,255,255,0.88)"
                  }}
                />
              </div>
            </div>
            {dur > 0 && (
              <input
                type="range"
                min={0}
                max={dur}
                step={0.1}
                value={Math.min(curTime, dur)}
                aria-label="Seek Short"
                onClick={e => e.stopPropagation()}
                onTouchStart={e => {
                  e.stopPropagation();
                  scrubbingRef.current = true;
                }}
                onTouchMove={e => e.stopPropagation()}
                onTouchEnd={e => {
                  e.stopPropagation();
                  scrubbingRef.current = false;
                }}
                onTouchCancel={e => {
                  e.stopPropagation();
                  scrubbingRef.current = false;
                }}
                onPointerDown={e => {
                  e.stopPropagation();
                  scrubbingRef.current = true;
                }}
                onPointerUp={e => {
                  e.stopPropagation();
                  scrubbingRef.current = false;
                }}
                onPointerCancel={e => {
                  e.stopPropagation();
                  scrubbingRef.current = false;
                }}
                onChange={handleShortSeek}
                style={{
                  position: "absolute",
                  left: 12,
                  right: 12,
                  bottom: 0,
                  width: "calc(100% - 24px)",
                  height: 28,
                  margin: 0,
                  opacity: 0,
                  cursor: "pointer",
                  touchAction: "none",
                  zIndex: 10
                }}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ShortsViewer({ list, start, onClose, onActive, muted, onToggleMuted, onUnmuteAll, ui, actions }: {
  list: Video[];
  start: number;
  onClose: () => void;
  onActive: (v: Video) => void;
  muted: boolean;
  onToggleMuted: () => void;
  onUnmuteAll: () => void;
  ui: ShortUI;
  actions: ShortActions;
}) {
  const sc = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const safeStart = Math.max(0, Math.min(start, Math.max(0, list.length - 1)));
  const [idx, setIdx] = useState(safeStart);
  const idxRef = useRef(safeStart);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuTab, setMenuTab] = useState<"main" | "quality" | "desc" | "feedback">("main");
  const [quality, setQuality] = useState<QualityOption>("Auto");
  const [clearScreen, setClearScreen] = useState(false);
  const [ccEnabled, setCcEnabled] = useState(false);
  const [feedbackText, setFeedbackText] = useState("");
  const [feedbackMsg, setFeedbackMsg] = useState("");

  const activeVideo = list[idx];

  useEffect(() => {
    idxRef.current = idx;
    if (list[idx]) onActive(list[idx]);
  }, [idx]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  useEffect(() => {
    const el = sc.current;
    if (el) {
      el.scrollTo({
        top: safeStart * el.clientHeight,
        behavior: "auto"
      });
    }

    const onResize = () => {
      const container = sc.current;
      if (!container || !container.clientHeight) return;
      container.scrollTo({
        top: idxRef.current * container.clientHeight,
        behavior: "auto"
      });
    };

    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, [safeStart]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = sc.current;
      if (!el || !el.clientHeight) return;
      if (e.key === "ArrowDown" && idxRef.current < list.length - 1) {
        e.preventDefault();
        el.scrollTo({ top: (idxRef.current + 1) * el.clientHeight, behavior: "smooth" });
      } else if (e.key === "ArrowUp" && idxRef.current > 0) {
        e.preventDefault();
        el.scrollTo({ top: (idxRef.current - 1) * el.clientHeight, behavior: "smooth" });
      } else if (e.key === "Escape") {
        if (clearScreen) setClearScreen(false);
        else if (menuOpen) setMenuOpen(false);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [list.length, onClose, menuOpen, clearScreen]);

  useEffect(() => {
    const nearby = list.slice(idx, idx + 3);
    if (nearby.length > 0) {
      void prefetchSignedMediaUrls(nearby.flatMap(v => [v.video_url, v.thumbnail_url]));
    }
  }, [idx, list]);

  const onScroll = () => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const el = sc.current;
      if (!el || !el.clientHeight) return;
      const raw = Math.round(el.scrollTop / el.clientHeight);
      const next = Math.max(0, Math.min(list.length - 1, raw));
      if (next !== idxRef.current) setIdx(next);
    });
  };

  const wrappedActions: ShortActions = {
    ...actions,
    onMenu: () => {
      setMenuTab("main");
      setFeedbackMsg("");
      setMenuOpen(true);
    }
  };

  const submitFeedback = () => {
    if (!feedbackText.trim()) return;
    try {
      const prev = JSON.parse(localStorage.getItem("mivo_feedback") || "[]");
      prev.unshift({
        videoId: activeVideo?.id,
        text: feedbackText.trim(),
        createdAt: new Date().toISOString()
      });
      localStorage.setItem("mivo_feedback", JSON.stringify(prev.slice(0, 50)));
    } catch {}
    setFeedbackText("");
    setFeedbackMsg("आपका Feedback इस डिवाइस पर सेव कर लिया गया है। धन्यवाद!");
  };

  return (
    <div className="shortsview">
      {!clearScreen && (
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            zIndex: 8,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "calc(12px + env(safe-area-inset-top, 0px)) 12px 0",
            pointerEvents: "none"
          }}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shorts"
            style={{
              pointerEvents: "auto",
              width: 36,
              height: 36,
              borderRadius: "50%",
              background: "rgba(0,0,0,0.38)",
              border: 0,
              color: "#fff",
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
              filter: "drop-shadow(0 1px 3px rgba(0,0,0,0.85))"
            }}
          >
            <Ic d={P.back} size={22} />
          </button>
          <button
            type="button"
            onClick={onToggleMuted}
            aria-label={muted ? "Unmute" : "Mute"}
            style={{
              pointerEvents: "auto",
              width: 36,
              height: 36,
              borderRadius: "50%",
              background: "rgba(0,0,0,0.38)",
              border: 0,
              color: "#fff",
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
              filter: "drop-shadow(0 1px 3px rgba(0,0,0,0.85))"
            }}
          >
            {muted ? (
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 5L6 9H2v6h4l5 4V5z" />
                <path d="M23 9l-6 6M17 9l6 6" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 5L6 9H2v6h4l5 4V5z" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" />
              </svg>
            )}
          </button>
        </div>
      )}
      <div className="shortscroll" ref={sc} onScroll={onScroll}>
        {list.map((v, i) => (
          <ShortItem
            key={v.id}
            video={v}
            active={i === idx}
            preloadMode={i === idx ? "auto" : i === idx + 1 ? "metadata" : "none"}
            muted={muted}
            onUnmuteAll={onUnmuteAll}
            playbackRate={1}
            quality={quality}
            clearScreen={clearScreen}
            ccEnabled={ccEnabled}
            onRestoreScreen={() => setClearScreen(false)}
            ui={i === idx ? ui : {
              liked: false, likeCount: 0,
              disliked: false, dislikeCount: 0,
              commentCount: 0, subscribed: false, isMine: false,
              userId: null
            }}
            actions={wrappedActions}
          />
        ))}
      </div>

      {menuOpen && (
        <div
          className="sheet-backdrop"
          onClick={() => { setMenuOpen(false); setMenuTab("main"); }}
        >
          <div className="yt-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-handle" />
            {menuTab === "main" && (
              <>
                <button type="button" className="yt-sheet-row" onClick={() => setMenuTab("desc")}>
                  <span className="yt-sheet-ico">📄</span>
                  <span className="yt-sheet-label">Description</span>
                  <span className="yt-sheet-val">›</span>
                </button>
                <button
                  type="button"
                  className="yt-sheet-row"
                  onClick={() => { setClearScreen(true); setMenuOpen(false); }}
                >
                  <span className="yt-sheet-ico">⛶</span>
                  <span className="yt-sheet-label">Clear screen</span>
                </button>
                <button
                  type="button"
                  className="yt-sheet-row"
                  onClick={() => { setCcEnabled(c => !c); setMenuOpen(false); }}
                >
                  <span className="yt-sheet-ico" style={{ fontSize: 13, fontWeight: 800 }}>CC</span>
                  <span className="yt-sheet-label">Captions</span>
                  <span className="yt-sheet-val">{ccEnabled ? "On" : "Off"}</span>
                </button>
                <button type="button" className="yt-sheet-row" onClick={() => setMenuTab("quality")}>
                  <span className="yt-sheet-ico">⚙</span>
                  <span className="yt-sheet-label">Quality</span>
                  <span className="yt-sheet-val">{quality} ›</span>
                </button>
                {activeVideo && actions.onNotInterested && (
                  <button
                    type="button"
                    className="yt-sheet-row"
                    onClick={() => {
                      setMenuOpen(false);
                      actions.onNotInterested?.(activeVideo);
                    }}
                  >
                    <span className="yt-sheet-ico">🚫</span>
                    <span className="yt-sheet-label">Not interested</span>
                  </button>
                )}
                {activeVideo && actions.onBlockChannel && !ui.isMine && (
                  <button
                    type="button"
                    className="yt-sheet-row"
                    onClick={() => {
                      setMenuOpen(false);
                      actions.onBlockChannel?.(activeVideo);
                    }}
                  >
                    <span className="yt-sheet-ico">⊘</span>
                    <span className="yt-sheet-label">Don't recommend channel</span>
                  </button>
                )}
                <button
                  type="button"
                  className="yt-sheet-row"
                  onClick={() => { setMenuOpen(false); actions.onReport(); }}
                >
                  <span className="yt-sheet-ico"><Ic d={P.flag} size={20} /></span>
                  <span className="yt-sheet-label">Report</span>
                </button>
                <button type="button" className="yt-sheet-row" onClick={() => { setFeedbackMsg(""); setMenuTab("feedback"); }}>
                  <span className="yt-sheet-ico">💬</span>
                  <span className="yt-sheet-label">Feedback</span>
                  <span className="yt-sheet-val">›</span>
                </button>
                {ui.isMine && (
                  <button
                    type="button"
                    className="yt-sheet-row danger"
                    onClick={() => { setMenuOpen(false); actions.onDelete(); }}
                  >
                    <span className="yt-sheet-ico"><Ic d={P.trash} size={20} /></span>
                    <span className="yt-sheet-label">Delete Short</span>
                  </button>
                )}
              </>
            )}

            {menuTab === "desc" && activeVideo && (
              <div style={{ padding: "8px 18px 12px" }}>
                <div className="yt-sheet-header" style={{ padding: "0 0 10px" }}>
                  <button type="button" className="yt-sheet-back" onClick={() => setMenuTab("main")}>
                    ‹ Description
                  </button>
                </div>
                <div style={{ fontSize: 15, fontWeight: 700, marginTop: 10 }}>
                  {activeVideo.title}
                </div>
                <div style={{ fontSize: 12.5, color: "#a1a1aa", marginTop: 4 }}>
                  {channelNameOf(activeVideo)} · {fmtCount(activeVideo.views, "view", "views")} · {timeAgo(activeVideo.created_at)}
                  {activeVideo.category ? ` · ${activeVideo.category}` : ""}
                </div>
                <p style={{ fontSize: 14, color: "#e4e4e7", lineHeight: 1.55, marginTop: 12 }}>
                  {cleanVideoTitle(activeVideo.description || "").trim() || "कोई description नहीं लिखा गया है।"}
                </p>
              </div>
            )}

            {menuTab === "quality" && (
              <>
                <div className="yt-sheet-header">
                  <button type="button" className="yt-sheet-back" onClick={() => setMenuTab("main")}>
                    ‹ Quality
                  </button>
                </div>
                {QUALITY_OPTIONS.map(q => (
                  <button
                    key={q}
                    type="button"
                    className="yt-sheet-row"
                    onClick={() => { setQuality(q); setMenuOpen(false); setMenuTab("main"); }}
                  >
                    <span className="yt-sheet-check">{quality === q ? "✓" : ""}</span>
                    <span className="yt-sheet-label">{q === "Auto" ? "Auto (recommended)" : q}</span>
                  </button>
                ))}
              </>
            )}

            {menuTab === "feedback" && (
              <div style={{ padding: "8px 18px 12px" }}>
                <div className="yt-sheet-header" style={{ padding: "0 0 10px" }}>
                  <button type="button" className="yt-sheet-back" onClick={() => setMenuTab("main")}>
                    ‹ Feedback
                  </button>
                </div>
                <textarea
                  value={feedbackText}
                  onChange={e => setFeedbackText(e.target.value)}
                  placeholder="इस Short या ऐप के बारे में अपना सुझाव लिखें..."
                  style={{ ...input, minHeight: 90, resize: "vertical", marginTop: 12 }}
                />
                {feedbackMsg && (
                  <p style={{ color: "#4ade80", fontSize: 13, marginTop: 8 }}>{feedbackMsg}</p>
                )}
                <button
                  type="button"
                  style={{ ...button, width: "100%", margin: "12px 0 0" }}
                  onClick={submitFeedback}
                >
                  Send Feedback
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const VIDEOS_CACHE_KEY = "mivo_videos_cache_v1";

const loadCachedVideos = (): Video[] => {
  try {
    const raw = localStorage.getItem(VIDEOS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Video[]) : [];
  } catch {
    return [];
  }
};

const saveCachedVideos = (list: Video[]) => {
  try {
    localStorage.setItem(VIDEOS_CACHE_KEY, JSON.stringify(list.slice(0, 60)));
  } catch {
    // Ignore storage quota errors
  }
};

/* ---------- App ---------- */
export default function App() {
  const initialCachedRef = useRef<Video[] | null>(null);
  if (initialCachedRef.current === null) {
    initialCachedRef.current = loadCachedVideos();
  }
  const [active, setActive] = useState("Home");
  const [videos, setVideos] = useState<Video[]>(initialCachedRef.current);
  const [playing, setPlaying] = useState<Video | null>(null);
  const [loading, setLoading] = useState(
    () => !(typeof navigator !== "undefined" && navigator.onLine === false) && (initialCachedRef.current?.length ?? 0) === 0
  );
  const retryTimerRef = useRef<number | null>(null);
  const videosCountRef = useRef(initialCachedRef.current.length);
  videosCountRef.current = videos.length;

  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState("");
  const [userDisplayName, setUserDisplayName] = useState("");
  const [userAvatarUrl, setUserAvatarUrl] = useState("");
  const [userUsername, setUserUsername] = useState("");
  const [userAbout, setUserAbout] = useState("");
  const [userBannerUrl, setUserBannerUrl] = useState("");
  const [userWebsiteUrl, setUserWebsiteUrl] = useState("");
  const [userSocialLinks, setUserSocialLinks] = useState<{ instagram?: string; youtube?: string; twitter?: string }>({});
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [profilesMap, setProfilesMap] = useState<
    Record<
      string,
      {
        full_name?: string | null;
        username?: string | null;
        about?: string | null;
        avatar_url?: string | null;
        banner_url?: string | null;
        website_url?: string | null;
        social_links?: { instagram?: string; youtube?: string; twitter?: string } | null;
      }
    >
  >(() => {
    try {
      const raw = localStorage.getItem("mivo_profiles_cache_v1");
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  });

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [showSearch, setShowSearch] = useState(false);
  const [showNotifs, setShowNotifs] = useState(false);

  const [showAuth, setShowAuth] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "signup" | "forgot" | "reset">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [authMsg, setAuthMsg] = useState("");
  const [googleBusy, setGoogleBusy] = useState(false);
  const googleRedirectTimerRef = useRef<number | null>(null);
  const googlePopupRef = useRef<Window | null>(null);
  const googlePopupPollRef = useRef<number | null>(null);
  const lastAuthUserIdRef = useRef<string | null>(null);
  const [watchLater, setWatchLater] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("mivo_watch_later") || "[]");
    } catch {
      return [];
    }
  });
  const [hiddenShorts, setHiddenShorts] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("mivo_hidden_shorts") || "[]");
    } catch {
      return [];
    }
  });
  const [blockedChannels, setBlockedChannels] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("mivo_blocked_channels") || "[]");
    } catch {
      return [];
    }
  });
  const [hiddenVideos, setHiddenVideos] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("mivo_hidden_videos") || "[]");
    } catch {
      return [];
    }
  });
  const [undoAction, setUndoAction] = useState<{ label: string; run: () => void } | null>(null);

  const [showCreateSheet, setShowCreateSheet] = useState(false);
  const [showShortsStudio, setShowShortsStudio] = useState(false);
  const [showPostComposer, setShowPostComposer] = useState(false);
  const [showMonetization, setShowMonetization] = useState(false);
  const [showYouTab, setShowYouTab] = useState(false);
  const [showAccountSwitcher, setShowAccountSwitcher] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialView, setSettingsInitialView] = useState<"main" | "account">("main");
  const [settings, setSettings] = useState<MivoSettings>(() => loadSettings());
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>(() => loadSavedAccounts());
  const [switchingAccountId, setSwitchingAccountId] = useState<string | null>(null);
  const videoActionsReqRef = useRef(0);
  const [postsRefreshKey, setPostsRefreshKey] = useState(0);
  const [channelInitialTab, setChannelInitialTab] = useState<"videos" | "shorts" | "posts" | "dashboard" | undefined>(undefined);
  const [showUpload, setShowUpload] = useState(false);
  const [uploadSource, setUploadSource] = useState<"youtube" | "file">("youtube");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [infoPage, setInfoPage] = useState<InfoPageKey | null>(() =>
    getInfoPageFromPath(window.location.pathname)
  );
  const [authReady, setAuthReady] = useState<boolean>(() => !supabase);
  const [ownerDashOpen, setOwnerDashOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? isOwnerDashboardPath(window.location.pathname) : false
  );

  // Record at most 1 unique visit per visitor per IST day (guests + signed-in users)
  useEffect(() => {
    if (!supabase) return;
    void trackDailyAppVisit(supabase, window.location.pathname);
  }, []);

  // Strict route guard for /owner-dashboard: only dyadav24601@gmail.com may access
  useEffect(() => {
    if (!authReady) return;
    const onOwnerRoute = isOwnerDashboardPath(window.location.pathname);
    if ((ownerDashOpen || onOwnerRoute) && (!userId || !isOwnerEmail(userEmail))) {
      setOwnerDashOpen(false);
      if (onOwnerRoute) {
        try {
          window.history.replaceState({}, "", "/");
        } catch {}
      }
      setActive("Home");
    }
  }, [authReady, ownerDashOpen, userId, userEmail]);
  const [file, setFile] = useState<File | null>(null);
  const [videoPreview, setVideoPreview] = useState("");
  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [thumbPreview, setThumbPreview] = useState("");
  const [autoThumbFile, setAutoThumbFile] = useState<File | null>(null);
  const [autoThumbPreview, setAutoThumbPreview] = useState("");
  const autoThumbReqRef = useRef(0);
  const uploadInFlightRef = useRef(false);
  const studioPublishInFlightRef = useRef(false);
  const [ytMeta, setYtMeta] = useState<YouTubeMetadata | null>(null);
  const ytMetaReqRef = useRef(0);
  const lastAutoTitleRef = useRef("");
  const [title, setTitle] = useState("");
  const [uploadDescription, setUploadDescription] = useState("");
  const [uploadVisibility, setUploadVisibility] = useState<"public" | "unlisted" | "private" | "schedule">("public");
  const [scheduledAt, setScheduledAt] = useState<string>("");
  const [feedPosts, setFeedPosts] = useState<CommunityPost[]>([]);
  const [allowDownload, setAllowDownload] = useState(false);
  const [uploadCategory, setUploadCategory] = useState("Comedy");
  const [uploadKind, setUploadKind] = useState("long");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadMsg, setUploadMsg] = useState("");
  const [uploadStep, setUploadStep] = useState<"trim" | "details">("details");
  const [trimNote, setTrimNote] = useState("");
  const [bgUpload, setBgUpload] = useState<{
    active: boolean;
    title: string;
    kind: string;
    progress: number;
    status: string;
    error: string;
    done: boolean;
  } | null>(null);
  const bgUploadHideTimerRef = useRef<number | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const thumbRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryVideoRef = useRef<HTMLInputElement>(null);
  const galleryShortRef = useRef<HTMLInputElement>(null);
  const galleryAudioRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!bgUpload?.active || typeof window === "undefined") return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "अपलोड चल रहा है। टैब या ऐप बंद करने पर अपलोड रुक सकता है।";
      return e.returnValue;
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [bgUpload?.active]);

  useEffect(() => {
    return () => {
      if (bgUploadHideTimerRef.current !== null) {
        window.clearTimeout(bgUploadHideTimerRef.current);
      }
    };
  }, []);
  const closeEarnInfoRef = useRef<(() => boolean) | null>(null);
  const [subFilterChannelId, setSubFilterChannelId] = useState<string | null>(null);
  const [subChannelCounts, setSubChannelCounts] = useState<Record<string, number>>({});
  const navSnapshotStackRef = useRef<Array<{
    active: string;
    selectedChannel: { id: string; name: string } | null;
    showYouTab: boolean;
    playing: Video | null;
    miniPlayer: boolean;
    shortsOpen: boolean;
    shortsList: Video[];
    shortsStart: number;
    scrollY: number;
  }>>([]);
  const pushNavState = (nav: string, replace = false) => {
    try {
      const next = { ...(window.history.state || {}), mivoNav: nav };
      if (replace) {
        window.history.replaceState(next, "");
      } else {
        window.history.pushState(next, "");
      }
    } catch {}
  };
  const [sideCollapsed, setSideCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const pwa = usePwaInstall();
  const [showVoiceSearch, setShowVoiceSearch] = useState(false);
  const openVoiceSearch = () => {
    if (!isVoiceSearchSupported()) {
      setMessage("Voice search is not supported in this browser. Please try Chrome or Edge.");
      return;
    }
    setShowNotifs(false);
    pushNavState("voiceSearch");
    setShowVoiceSearch(true);
  };
  const handleVoiceSearchResult = (query: string) => {
    const clean = query.trim();
    if (!clean) return;
    setSearch(clean);
    setShowSearch(true);
    if (playing) setMiniPlayer(true);
    setShortsOpen(false);
    setShowUpload(false);
    setShowAuth(false);
    setShowYouTab(false);
    setShowSettings(false);
    setSelectedChannel(null);
    setInfoPage(null);
    setActive("Home");
    window.scrollTo(0, 0);
  };
  const [installBannerDismissed, setInstallBannerDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem("mivo_install_dismissed") === "1";
    } catch {
      return false;
    }
  });

  const youtubeVideoId = extractYouTubeVideoId(youtubeUrl);
  const youtubeAutoThumb = youtubeVideoId ? getYouTubeThumbnailUrl(youtubeVideoId) : "";

  const popStateHandlerRef = useRef<() => void>(() => {});
  useEffect(() => {
    const onPopState = () => {
      popStateHandlerRef.current();
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const openInfoPage = (page: InfoPageKey | null) => {
    setInfoPage(page);
    setMobileDrawerOpen(false);
    if (playing) setMiniPlayer(true);
    setShortsOpen(false);
    setShowUpload(false);
    setShowAuth(false);
    setShowPlaylists(false);
    setShowYouTab(false);
    setShowSettings(false);
    setSelectedChannel(null);
    const targetPath = page ? INFO_PAGE_PATHS[page] : "/";
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, "", targetPath);
    }
    window.scrollTo(0, 0);
  };

  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [disliked, setDisliked] = useState(false);
  const [dislikeCount, setDislikeCount] = useState(0);
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentCount, setCommentCount] = useState(0);
  const [commentText, setCommentText] = useState("");
  const [commentSubmitting, setCommentSubmitting] = useState(false);

  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine === false : false
  );
  const [hasOnlineFeed, setHasOnlineFeed] = useState(false);
  const [backOnlineToast, setBackOnlineToast] = useState(false);
  const viewingInFlightRef = useRef<Set<string>>(new Set());
  const backOnlineTimerRef = useRef<number | null>(null);

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadNotifsCount, setUnreadNotifsCount] = useState(0);
  const [notifsLoading, setNotifsLoading] = useState(false);
  const [notifsError, setNotifsError] = useState("");
  const [notifsNeedsSql, setNotifsNeedsSql] = useState(false);
  const [notifsBusy, setNotifsBusy] = useState(false);

  const reactionBusyRef = useRef(false);
  const commentBusyRef = useRef(false);
  const subBusyRef = useRef(false);
  const loadVideoActionsRef = useRef<((v: Video, silent?: boolean) => Promise<void>) | null>(null);
  const loadSubsRef = useRef<(() => Promise<void>) | null>(null);
  const loadMySubCountRef = useRef<((uid: string | null) => Promise<void>) | null>(null);
  const loadNotifsRef = useRef<((uid: string | null, silent?: boolean) => Promise<void>) | null>(null);
  const activeWatchVideoRef = useRef<Video | null>(null);
  const userIdRef = useRef<string | null>(null);
  const notifySubsSettingRef = useRef<boolean>(true);

  const [subscribed, setSubscribed] = useState(false);
  const [channelSubCount, setChannelSubCount] = useState(0);
  const [mySubCount, setMySubCount] = useState(0);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [subIds, setSubIds] = useState<string[]>([]);
  const [playlistName, setPlaylistName] = useState("");
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [message, setMessage] = useState("");

  const [showReport, setShowReport] = useState(false);
  const [reportTarget, setReportTarget] = useState<Video | null>(null);
  const [reportReason, setReportReason] = useState("spam");
  const [reportNote, setReportNote] = useState("");
  const [reportMsg, setReportMsg] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportOk, setReportOk] = useState(false);

  const [shortsOpen, setShortsOpen] = useState(false);
  const [shortsMuted, setShortsMuted] = useState<boolean>(() => readUserMutedPref());

  useEffect(() => {
    if (typeof window !== "undefined" && "scrollRestoration" in window.history) {
      try {
        window.history.scrollRestoration = "manual";
      } catch {}
    }
  }, []);

  const [shortsList, setShortsList] = useState<Video[]>([]);
  const [shortsStart, setShortsStart] = useState(0);
  const [curShort, setCurShort] = useState<Video | null>(null);
  const [showComments, setShowComments] = useState(false);
  const [selectedChannel, setSelectedChannel] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [moreVideo, setMoreVideo] = useState<Video | null>(null);
  const [analyticsVideo, setAnalyticsVideo] = useState<Video | null>(null);
  const [watchMoreOpen, setWatchMoreOpen] = useState(false);
  const [miniPlayer, setMiniPlayer] = useState(false);

  useLayoutEffect(() => {
    if (playing && !miniPlayer) {
      scrollAppToTopInstant();
    }
  }, [playing?.id, miniPlayer]);
  const [autoplayNext, setAutoplayNext] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("mivo_autoplay_next");
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });
  const [playbackQueue, setPlaybackQueue] = useState<Video[]>([]);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(() => loadBgAudioPrefs().repeatMode);
  const [shuffle, setShuffle] = useState<boolean>(() => loadBgAudioPrefs().shuffle);
  const [audioMode, setAudioMode] = useState<boolean>(() => loadBgAudioPrefs().audioMode);
  const playHistoryIdsRef = useRef<string[]>([]);

  useEffect(() => {
    try {
      localStorage.setItem("mivo_autoplay_next", String(autoplayNext));
    } catch {}
  }, [autoplayNext]);

  useEffect(() => {
    saveBgAudioPrefs({ repeatMode, shuffle, audioMode });
  }, [repeatMode, shuffle, audioMode]);

  const viewed = useRef<Set<string>>(new Set());
  const deepLinked = useRef(false);

  const [history, setHistory] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("mivo_history") || "[]");
    } catch {
      return [];
    }
  });

  const [showPlaylists, setShowPlaylists] = useState(false);
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [playlistVideoIds, setPlaylistVideoIds] = useState<string[]>([]);
  const [playlistBusy, setPlaylistBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Video | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteNotice, setDeleteNotice] = useState<{ text: string; kind: "ok" | "warn" } | null>(null);

  const [aiBusy, setAiBusy] = useState(false);
  const [aiPack, setAiPack] = useState<AIPack | null>(null);
  const [aiNote, setAiNote] = useState("");
  const [aiOpen, setAiOpen] = useState(false);
  const playerRef = useRef<HTMLVideoElement>(null);
  const scheduleSilentRetry = React.useCallback(() => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    if (retryTimerRef.current !== null) return;
    retryTimerRef.current = window.setTimeout(() => {
      retryTimerRef.current = null;
      loadVideos(true);
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (backOnlineTimerRef.current !== null) {
        window.clearTimeout(backOnlineTimerRef.current);
        backOnlineTimerRef.current = null;
      }
    };
  }, []);

  const loadVideos = async (silent = false) => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (!supabase) {
      setLoadError(formatSupabaseError(supabaseConfigError || "No connection"));
      setLoading(false);
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setIsOffline(true);
      setLoadError("You are offline. Reconnect to load videos.");
      setLoading(false);
      return;
    }

    if (!silent && videosCountRef.current === 0) {
      setLoading(true);
    }
    try {
      const { data, error } = await supabase
        .from("videos")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) {
        const msg = formatSupabaseError(error);
        console.warn("Silent video fetch retry:", msg);
        setLoadError(msg);
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          setIsOffline(true);
        } else {
          scheduleSilentRetry();
        }
      } else if (data) {
        setIsOffline(false);
        setLoadError("");
        setHasOnlineFeed(true);
        const list = (data as Video[]).map(v => ({
          ...v,
          title: cleanVideoTitle(v.title || "").trim() || "Untitled Video",
          description: v.description ? cleanVideoTitle(v.description).trim() || null : null,
          video_url: normalizeVideoUrl(v.video_url, Boolean(v.is_short)),
          is_short: Boolean(v.is_short),
          views: Math.max(0, Math.floor(Number(v.views || 0)))
        }));
        setVideos(list);
        saveCachedVideos(list);
        void prefetchSignedMediaUrls(
          list.flatMap(v => [v.video_url, v.thumbnail_url])
        );
        // Keep active playing/Short view count synced with fresh DB list
        const viewsById = new Map(list.map(v => [v.id, v.views]));
        setPlaying(prev => {
          if (!prev) return prev;
          const dbViews = viewsById.get(prev.id);
          return typeof dbViews === "number" && dbViews !== prev.views ? { ...prev, views: dbViews } : prev;
        });
        setCurShort(prev => {
          if (!prev) return prev;
          const dbViews = viewsById.get(prev.id);
          return typeof dbViews === "number" && dbViews !== prev.views ? { ...prev, views: dbViews } : prev;
        });

        // Silently load community posts to interleave in the mixed Home feed
        void supabase
          .from("community_posts")
          .select("id,user_id,content,image_url,likes_count,created_at")
          .order("created_at", { ascending: false })
          .limit(20)
          .then(
            ({ data: pData }) => {
              if (Array.isArray(pData)) setFeedPosts(pData as CommunityPost[]);
            },
            () => {}
          );

        if (!deepLinked.current) {
          deepLinked.current = true;
          const id = new URLSearchParams(window.location.search).get("video");
          const found = list.find(v => v.id === id);
          if (found) {
            openVideo(found, list);
          } else {
            const ret = consumeAuthReturnState();
            if (ret) {
              setActive(ret.active || "Home");
              setShowYouTab(ret.showYouTab);
              setSelectedChannel(ret.selectedChannel);
              if (ret.showSettings) setShowSettings(true);
              if (ret.showPlaylists) setShowPlaylists(true);
              if (ret.showUpload) setShowUpload(true);
              if (ret.ownerDashOpen) setOwnerDashOpen(true);
              if (ret.infoPage) setInfoPage(ret.infoPage);
              if (ret.shortsOpen && ret.shortVideoId) {
                const shortList = list.filter(v => v.is_short);
                const foundShort = shortList.find(v => v.id === ret.shortVideoId);
                if (foundShort) openShorts(foundShort, shortList);
              } else if (ret.playingId) {
                const foundVid = list.find(v => v.id === ret.playingId);
                if (foundVid) {
                  openVideo(foundVid, list);
                  if (ret.miniPlayer) setMiniPlayer(true);
                }
              }
              if (ret.scrollY > 0) {
                requestAnimationFrame(() => {
                  window.setTimeout(() => {
                    window.scrollTo({ top: ret.scrollY, behavior: "auto" });
                  }, 60);
                });
              }
            }
          }
        }
      }
    } catch (err) {
      const msg = formatSupabaseError(err);
      console.warn("Silent video fetch error:", msg);
      setLoadError(msg);
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setIsOffline(true);
      } else {
        scheduleSilentRetry();
      }
    } finally {
      setLoading(false);
    }
  };

  const loadProfilesRef = useRef<(() => void) | null>(null);

  const handleRetryConnection = () => {
    const offlineNow = typeof navigator !== "undefined" && navigator.onLine === false;
    if (offlineNow) {
      setIsOffline(true);
      setLoadError("You are offline. Reconnect to load videos.");
      return;
    }
    setIsOffline(false);
    setLoadError("");
    setLoading(true);
    void loadVideos(false);
    loadProfilesRef.current?.();
    const aw = activeWatchVideoRef.current;
    if (aw) void loadVideoActionsRef.current?.(aw, true);
    const uid = userIdRef.current;
    if (uid) {
      void loadMySubCountRef.current?.(uid);
      void loadSubsRef.current?.();
      void loadNotifsRef.current?.(uid, true);
    }
  };

  useEffect(() => {
    const onOffline = () => {
      setIsOffline(true);
      setBackOnlineToast(false);
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
    const onOnline = () => {
      setIsOffline(false);
      setLoadError("");
      setBackOnlineToast(true);
      if (backOnlineTimerRef.current !== null) {
        window.clearTimeout(backOnlineTimerRef.current);
      }
      backOnlineTimerRef.current = window.setTimeout(() => {
        setBackOnlineToast(false);
        backOnlineTimerRef.current = null;
      }, 2800);
      void loadVideos(false);
      loadProfilesRef.current?.();
      const aw = activeWatchVideoRef.current;
      if (aw) void loadVideoActionsRef.current?.(aw, true);
      const uid = userIdRef.current;
      if (uid) {
        void loadMySubCountRef.current?.(uid);
        void loadSubsRef.current?.();
        void loadNotifsRef.current?.(uid, true);
      }
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);


  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    type AuthMeta = {
      full_name?: string;
      name?: string;
      username?: string;
      about?: string;
      avatar_url?: string;
      picture?: string;
      banner_url?: string;
      website_url?: string;
      social_links?: { instagram?: string; youtube?: string; twitter?: string };
    };
    type AuthUserLike = {
      id: string;
      email?: string | null;
      user_metadata?: unknown;
      identities?: Array<{ provider?: string; identity_data?: unknown }> | null;
    };

    const getAuthProfileData = (user?: AuthUserLike | null) => {
      const meta = (user?.user_metadata || {}) as AuthMeta;
      const identities = Array.isArray(user?.identities) ? user!.identities : [];
      const googleId = identities.find(i => i?.provider === "google") || identities[0];
      const idData = (googleId?.identity_data || {}) as AuthMeta;
      const authName = (
        meta.full_name ||
        meta.name ||
        idData.full_name ||
        idData.name ||
        ""
      ).trim();
      const authAvatar = (
        meta.avatar_url ||
        meta.picture ||
        idData.avatar_url ||
        idData.picture ||
        ""
      ).trim();
      const authUsername = (meta.username || "").trim();
      return { meta, authName, authAvatar, authUsername };
    };

    const syncedAuthUsers = new Set<string>();
    const syncOwnProfileFromAuth = async (user?: AuthUserLike | null) => {
      if (!supabase || !user?.id || syncedAuthUsers.has(user.id)) return;
      const { authName, authAvatar } = getAuthProfileData(user);
      syncedAuthUsers.add(user.id);
      try {
        const { data: existingRaw, error: selectErr } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", user.id)
          .maybeSingle();
        if (selectErr) {
          // Never treat a network/RLS error as a missing profile or upsert over DB data!
          syncedAuthUsers.delete(user.id);
          console.warn("Profile read skipped (keeping existing data):", selectErr.message);
          return;
        }
        const existing = (existingRaw || null) as Record<string, unknown> | null;
        const existingFullName = typeof existing?.full_name === "string" ? existing.full_name.trim() : "";
        const existingAvatar = typeof existing?.avatar_url === "string" ? existing.avatar_url.trim() : "";
        const existingUsername = typeof existing?.username === "string" ? existing.username.trim() : "";
        const existingAbout =
          typeof existing?.about === "string"
            ? existing.about
            : typeof existing?.bio === "string"
              ? existing.bio
              : "";
        const existingBanner = typeof existing?.banner_url === "string" ? existing.banner_url.trim() : "";
        const existingWebsite = typeof existing?.website_url === "string" ? existing.website_url.trim() : "";
        const existingSocial =
          existing?.social_links && typeof existing.social_links === "object"
            ? (existing.social_links as { instagram?: string; youtube?: string; twitter?: string })
            : undefined;

        // Never overwrite a name or photo the user customized!
        const nextName = existingFullName || authName;
        const nextAvatar = existingAvatar || authAvatar;
        const needsName = !existingFullName && Boolean(authName);
        const needsAvatar = !existingAvatar && Boolean(authAvatar);

        if ((needsName || needsAvatar) && (!existing || needsName || needsAvatar)) {
          const payload: Record<string, unknown> = { id: user.id };
          if (needsName) payload.full_name = authName;
          if (needsAvatar) payload.avatar_url = authAvatar;
          let { error: upErr } = await supabase.from("profiles").upsert(payload);
          if (
            upErr &&
            /full_name/i.test(upErr.message) &&
            /(column|schema cache|does not exist)/i.test(upErr.message)
          ) {
            if (needsAvatar) {
              const retry = await supabase.from("profiles").upsert({
                id: user.id,
                avatar_url: authAvatar
              });
              upErr = retry.error;
            } else {
              upErr = null;
            }
          }
          if (upErr) {
            console.warn("Profile auto-sync skipped:", upErr.message);
          }
        }

        if (mounted) {
          if (nextName) setUserDisplayName(prev => existingFullName || prev || nextName);
          if (nextAvatar) setUserAvatarUrl(prev => existingAvatar || prev || nextAvatar);
          if (existingUsername && !existingUsername.includes("@")) {
            setUserUsername(existingUsername);
          }
          if (existingAbout) setUserAbout(existingAbout);
          if (existingBanner) setUserBannerUrl(existingBanner);
          if (existingWebsite) setUserWebsiteUrl(existingWebsite);
          if (existingSocial) setUserSocialLinks(existingSocial);
          if (nextName || nextAvatar || (existingUsername && !existingUsername.includes("@"))) {
            setProfilesMap(prev => {
              const prevRow = prev[user.id];
              const merged = {
                ...prev,
                [user.id]: {
                  ...prevRow,
                  full_name: existingFullName || prevRow?.full_name?.trim() || nextName || null,
                  avatar_url: existingAvatar || prevRow?.avatar_url?.trim() || nextAvatar || null,
                  username:
                    (existingUsername && !existingUsername.includes("@") ? existingUsername : null) ||
                    prevRow?.username?.trim() ||
                    null,
                  about: existingAbout || prevRow?.about || null,
                  banner_url: existingBanner || prevRow?.banner_url || null,
                  website_url: existingWebsite || prevRow?.website_url || null,
                  social_links: existingSocial || prevRow?.social_links || null
                }
              };
              try {
                localStorage.setItem("mivo_profiles_cache_v1", JSON.stringify(merged));
              } catch {}
              return merged;
            });
          }
        }
      } catch {
        // Allow retry when connection returns; never overwrite profile state
        syncedAuthUsers.delete(user.id);
      }
    };

    const applyAuthUserState = (user?: AuthUserLike | null) => {
      const nextUid = user?.id ?? null;
      if (!nextUid) {
        lastAuthUserIdRef.current = null;
        setUserId(null);
        setUserEmail("");
        setUserDisplayName("");
        setUserAvatarUrl("");
        setUserUsername("");
        setUserAbout("");
        setUserBannerUrl("");
        setUserWebsiteUrl("");
        setUserSocialLinks({});
        return;
      }

      const prevUid = lastAuthUserIdRef.current;
      lastAuthUserIdRef.current = nextUid;
      setUserId(nextUid);
      setUserEmail(user?.email ?? "");

      // Same authenticated user (TOKEN_REFRESHED / repeated SIGNED_IN):
      // keep DB-loaded/edited profile state intact instead of overwriting with stale metadata.
      if (prevUid === nextUid) return;

      const { meta, authName, authAvatar, authUsername } = getAuthProfileData(user);
      let cachedRow: Record<string, unknown> | null = null;
      try {
        const rawCache = localStorage.getItem("mivo_profiles_cache_v1");
        if (rawCache) {
          const parsed = JSON.parse(rawCache) as Record<string, Record<string, unknown>>;
          if (parsed && parsed[nextUid] && typeof parsed[nextUid] === "object") {
            cachedRow = parsed[nextUid];
          }
        }
      } catch {}

      const cachedName = typeof cachedRow?.full_name === "string" ? cachedRow.full_name.trim() : "";
      const cachedAvatar = typeof cachedRow?.avatar_url === "string" ? cachedRow.avatar_url.trim() : "";
      const cachedUsername = typeof cachedRow?.username === "string" ? cachedRow.username.trim() : "";
      const cachedAbout = typeof cachedRow?.about === "string" ? cachedRow.about : "";
      const cachedBanner = typeof cachedRow?.banner_url === "string" ? cachedRow.banner_url.trim() : "";
      const cachedWebsite = typeof cachedRow?.website_url === "string" ? cachedRow.website_url.trim() : "";
      const cachedSocial =
        cachedRow?.social_links && typeof cachedRow.social_links === "object"
          ? (cachedRow.social_links as { instagram?: string; youtube?: string; twitter?: string })
          : null;

      setUserDisplayName(cachedName || authName);
      setUserAvatarUrl(cachedAvatar || authAvatar);
      setUserUsername((cachedUsername && !cachedUsername.includes("@") ? cachedUsername : "") || authUsername);
      setUserAbout(cachedAbout || meta?.about || "");
      setUserBannerUrl(cachedBanner || meta?.banner_url || "");
      setUserWebsiteUrl(cachedWebsite || meta?.website_url || "");
      setUserSocialLinks(
        cachedSocial ||
          (meta?.social_links && typeof meta.social_links === "object" ? meta.social_links : {})
      );
    };

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!mounted) return;
        if (error) {
          console.warn("Session restore warning:", error.message);
          return;
        }
        applyAuthUserState(data.session?.user);
        if (data.session?.user) {
          if (data.session.access_token && data.session.refresh_token) {
            saveAccountSession(data.session.user.id, data.session.user.email || "", {
              access_token: data.session.access_token,
              refresh_token: data.session.refresh_token,
              expires_at: data.session.expires_at
            });
          }
          void syncOwnProfileFromAuth(data.session.user);
        }
      })
      .catch(err => {
        console.warn("Session restore error:", err);
      })
      .finally(() => {
        if (mounted) setAuthReady(true);
      });

    const onPageShow = () => {
      if (googleRedirectTimerRef.current !== null) {
        window.clearTimeout(googleRedirectTimerRef.current);
        googleRedirectTimerRef.current = null;
      }
      setGoogleBusy(false);
    };
    window.addEventListener("pageshow", onPageShow);

    if (typeof window !== "undefined") {
      const searchParams = new URLSearchParams(window.location.search);
      const rawHash = window.location.hash.startsWith("#")
        ? window.location.hash.slice(1)
        : window.location.hash;
      const hashParams = new URLSearchParams(rawHash);
      const oauthErr =
        searchParams.get("error_description") ||
        hashParams.get("error_description") ||
        searchParams.get("error") ||
        hashParams.get("error") ||
        searchParams.get("error_code") ||
        hashParams.get("error_code");
      if (oauthErr) {
        const readable = oauthErr.replace(/\+/g, " ");
        console.warn("OAuth return error:", readable);
        setAuthMode("login");
        setAuthMsg(formatAuthError(readable));
        setShowAuth(true);
        setPlaying(null);
        setShortsOpen(false);
        setSelectedChannel(null);
        // Clean stale error params from URL without reloading
        ["error", "error_code", "error_description"].forEach(k => {
          searchParams.delete(k);
          hashParams.delete(k);
        });
        const cleanSearch = searchParams.toString();
        const cleanHash = hashParams.toString();
        const nextUrl =
          window.location.pathname +
          (cleanSearch ? `?${cleanSearch}` : "") +
          (cleanHash ? `#${cleanHash}` : "");
        try {
          window.history.replaceState(null, "", nextUrl);
        } catch {
          // ignore history error
        }
      }
    }

    const hasRecoveryInUrl =
      typeof window !== "undefined" &&
      (window.location.hash.includes("type=recovery") ||
        new URLSearchParams(window.location.search).get("type") === "recovery");
    if (hasRecoveryInUrl) {
      setAuthMode("reset");
      setAuthMsg("नया password बनाकर अपना account सुरक्षित करें।");
      setShowAuth(true);
    }

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!mounted) return;
        applyAuthUserState(session?.user);
        if (session?.user && (event === "SIGNED_IN" || event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED")) {
          if (session.access_token && session.refresh_token) {
            saveAccountSession(session.user.id, session.user.email || "", {
              access_token: session.access_token,
              refresh_token: session.refresh_token,
              expires_at: session.expires_at
            });
          }
          void syncOwnProfileFromAuth(session.user);
          if (event === "SIGNED_IN") {
            setGoogleBusy(false);
            setAuthMsg("");
            setShowAuth(false);
            setShowAccountSwitcher(false);
            if (googlePopupPollRef.current !== null) {
              window.clearInterval(googlePopupPollRef.current);
              googlePopupPollRef.current = null;
            }
            if (googleRedirectTimerRef.current !== null) {
              window.clearTimeout(googleRedirectTimerRef.current);
              googleRedirectTimerRef.current = null;
            }
            googlePopupRef.current = null;
          }
        }

        if (event === "PASSWORD_RECOVERY") {
          setAuthMode("reset");
          setAuthMsg("नया password बनाकर Save करें — save होते ही आप लॉग-इन हो जाएँगे।");
          setShowAuth(true);
          setPlaying(null);
          setShortsOpen(false);
          setSelectedChannel(null);
        }
      }
    );

    const stopPopupWait = () => {
      if (googlePopupPollRef.current !== null) {
        window.clearInterval(googlePopupPollRef.current);
        googlePopupPollRef.current = null;
      }
      if (googleRedirectTimerRef.current !== null) {
        window.clearTimeout(googleRedirectTimerRef.current);
        googleRedirectTimerRef.current = null;
      }
      googlePopupRef.current = null;
    };

    let lastHandledOAuthToken = "";
    const handleOAuthPopupPayload = async (
      payload: { type?: string; access_token?: string; refresh_token?: string; error?: string } | null | undefined
    ) => {
      if (!mounted || !supabase) return;
      if (!payload || typeof payload !== "object") return;
      if (payload.type === "MIVO_OAUTH_ERROR") {
        stopPopupWait();
        clearAuthReturnState();
        setGoogleBusy(false);
        setAuthMsg(formatAuthError(payload.error || "Google login failed."));
        return;
      }
      if (payload.type !== "MIVO_OAUTH_DONE") return;
      if (payload.access_token && payload.access_token === lastHandledOAuthToken) return;
      if (payload.access_token) lastHandledOAuthToken = payload.access_token;

      stopPopupWait();
      clearAuthReturnState();
      try {
        if (payload.access_token && payload.refresh_token) {
          const { data, error } = await supabase.auth.setSession({
            access_token: payload.access_token,
            refresh_token: payload.refresh_token
          });
          if (!error && data?.session?.user) {
            saveAccountSession(data.session.user.id, data.session.user.email || "", {
              access_token: data.session.access_token,
              refresh_token: data.session.refresh_token,
              expires_at: data.session.expires_at
            });
            applyAuthUserState(data.session.user);
            void syncOwnProfileFromAuth(data.session.user);
            setShowAuth(false);
            setShowAccountSwitcher(false);
            setAuthMsg("");
            setGoogleBusy(false);
            return;
          }
        }
        const { data } = await supabase.auth.getSession();
        if (data?.session?.user) {
          if (data.session.access_token && data.session.refresh_token) {
            saveAccountSession(data.session.user.id, data.session.user.email || "", {
              access_token: data.session.access_token,
              refresh_token: data.session.refresh_token,
              expires_at: data.session.expires_at
            });
          }
          applyAuthUserState(data.session.user);
          void syncOwnProfileFromAuth(data.session.user);
          setShowAuth(false);
          setShowAccountSwitcher(false);
          setAuthMsg("");
        }
      } catch (err) {
        console.warn("OAuth popup session apply error:", err);
      } finally {
        if (mounted) setGoogleBusy(false);
      }
    };

    const onOAuthPopupMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      void handleOAuthPopupPayload(event.data);
    };

    let authChannel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        authChannel = new BroadcastChannel("mivo-auth-channel");
        authChannel.onmessage = (event: MessageEvent) => {
          void handleOAuthPopupPayload(event.data);
        };
      }
    } catch {
      authChannel = null;
    }

    const onAuthStorageSync = (event: StorageEvent) => {
      if (!mounted || !supabase) return;
      if (event.key !== "mivo-auth-token" || !event.newValue) return;
      void supabase.auth.getSession().then(({ data }) => {
        if (!mounted || !data?.session?.user) return;
        if (data.session.access_token && data.session.refresh_token) {
          saveAccountSession(data.session.user.id, data.session.user.email || "", {
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
            expires_at: data.session.expires_at
          });
        }
        applyAuthUserState(data.session.user);
        void syncOwnProfileFromAuth(data.session.user);
        stopPopupWait();
        clearAuthReturnState();
        setShowAuth(false);
        setShowAccountSwitcher(false);
        setAuthMsg("");
        setGoogleBusy(false);
      }).catch(() => {});
    };

    window.addEventListener("message", onOAuthPopupMessage);
    window.addEventListener("storage", onAuthStorageSync);

    const loadProfiles = async () => {
      if (!supabase) return;
      type ProfRow = {
        id: string;
        full_name?: string | null;
        username?: string | null;
        about?: string | null;
        avatar_url?: string | null;
        banner_url?: string | null;
        website_url?: string | null;
        social_links?: { instagram?: string; youtube?: string; twitter?: string } | null;
      };
      // Use select("*") so live DBs using `bio` (without `full_name`/`about`) never 400.
      // Strictly pick only public fields so emails are never stored or exposed.
      const { data, error } = await supabase.from("profiles").select("*");
      if (error || !data || !mounted) return;
      setProfilesMap(prev => {
        const next: Record<string, Omit<ProfRow, "id">> = { ...prev };
        for (const raw of data as Array<Record<string, unknown>>) {
          const id = typeof raw.id === "string" ? raw.id : "";
          if (!id) continue;
          const rawUser = typeof raw.username === "string" ? raw.username.trim() : null;
          const safeUser = rawUser && !rawUser.includes("@") ? rawUser : null;
          const prevRow = prev[id];
          next[id] = {
            full_name:
              (typeof raw.full_name === "string" ? raw.full_name.trim() : "") ||
              prevRow?.full_name?.trim() ||
              null,
            username: safeUser || prevRow?.username?.trim() || null,
            about:
              typeof raw.about === "string"
                ? raw.about
                : typeof raw.bio === "string"
                  ? raw.bio
                  : prevRow?.about ?? null,
            avatar_url:
              (typeof raw.avatar_url === "string" ? raw.avatar_url.trim() : "") ||
              prevRow?.avatar_url?.trim() ||
              null,
            banner_url:
              (typeof raw.banner_url === "string" ? raw.banner_url.trim() : "") ||
              prevRow?.banner_url?.trim() ||
              null,
            website_url:
              (typeof raw.website_url === "string" ? raw.website_url.trim() : "") ||
              prevRow?.website_url?.trim() ||
              null,
            social_links:
              raw.social_links && typeof raw.social_links === "object"
                ? (raw.social_links as { instagram?: string; youtube?: string; twitter?: string })
                : prevRow?.social_links ?? null
          };
        }
        try {
          localStorage.setItem("mivo_profiles_cache_v1", JSON.stringify(next));
        } catch {}
        return next;
      });
    };

    loadProfilesRef.current = () => {
      void loadProfiles();
    };
    loadVideos();
    loadProfiles();

    return () => {
      mounted = false;
      loadProfilesRef.current = null;
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("message", onOAuthPopupMessage);
      window.removeEventListener("storage", onAuthStorageSync);
      try {
        authChannel?.close();
      } catch {}
      stopPopupWait();
      listener.subscription.unsubscribe();
    };
  }, []);

  const requireLogin = () => {
    if (userId) return true;
    setAuthMsg("");
    setShowAuth(true);
    setPlaying(null);
    setShortsOpen(false);
    setShowComments(false);
    return false;
  };

  const signUp = async () => {
    if (!supabase) return;
    const cleanEmail = normalizeEmail(email);
    setAuthMsg("");

    if (!cleanEmail || !isValidEmail(cleanEmail)) {
      setAuthMsg("कृपया सही Gmail/Email address डालें।");
      return;
    }
    if (password.length < 6) {
      setAuthMsg("Password कम से कम 6 अक्षरों का होना चाहिए।");
      return;
    }

    setBusy(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            full_name: fullName.trim() || undefined,
            avatar_url: photoUrl.trim() || undefined
          }
        }
      });

      if (error) {
        setAuthMsg(formatAuthError(error.message));
        return;
      }

      if (data.session?.user) {
        const u = data.session.user;
        const initName = fullName.trim();
        const initAvatar = photoUrl.trim();
        lastAuthUserIdRef.current = u.id;
        setUserId(u.id);
        setUserEmail(u.email ?? cleanEmail);
        setUserDisplayName(initName);
        setUserAvatarUrl(initAvatar);
        setUserUsername("");
        setUserAbout("");
        setUserBannerUrl("");
        setUserWebsiteUrl("");
        setUserSocialLinks({});
        if (initName || initAvatar) {
          setProfilesMap(prev => {
            const next = {
              ...prev,
              [u.id]: {
                ...prev[u.id],
                full_name: initName || prev[u.id]?.full_name || null,
                avatar_url: initAvatar || prev[u.id]?.avatar_url || null
              }
            };
            try {
              localStorage.setItem("mivo_profiles_cache_v1", JSON.stringify(next));
            } catch {}
            return next;
          });
          // Create initial profile row only if absent so existing rows are never overwritten
          void (async () => {
            try {
              const { data: existing, error: selErr } = await supabase
                .from("profiles")
                .select("id")
                .eq("id", u.id)
                .maybeSingle();
              if (selErr || existing) return;
              await supabase.from("profiles").upsert({
                id: u.id,
                ...(initName ? { full_name: initName } : {}),
                ...(initAvatar ? { avatar_url: initAvatar } : {}),
                updated_at: new Date().toISOString()
              });
            } catch {}
          })();
        }
        setShowAuth(false);
        setAuthMsg("");
        setEmail("");
        setPassword("");
        setFullName("");
        setPhotoUrl("");
        return;
      }

      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        setAuthMsg("यह Email पहले से registered है। कृपया Login करें।");
        return;
      }

      setAuthMsg("Account बन गया! कृपया अपना Gmail inbox/spam जाँचें और verify करने के बाद Login करें।");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setAuthMsg(formatAuthError(msg));
    } finally {
      setBusy(false);
    }
  };

  const startGoogleOAuthSmooth = async (opts?: { loginHint?: string; fromSwitcher?: boolean }) => {
    if (!supabase) {
      const errMsg = formatAuthError(supabaseConfigError || "Supabase configuration missing");
      if (opts?.fromSwitcher) setMessage(errMsg);
      else setAuthMsg(errMsg);
      return;
    }
    if (googlePopupPollRef.current !== null) {
      window.clearInterval(googlePopupPollRef.current);
      googlePopupPollRef.current = null;
    }
    if (googleRedirectTimerRef.current !== null) {
      window.clearTimeout(googleRedirectTimerRef.current);
      googleRedirectTimerRef.current = null;
    }

    // Save exact screen/video/Short/scroll position in case a mobile browser/PWA blocks popups and falls back to redirect
    saveAuthReturnState({
      active,
      selectedChannel,
      showYouTab,
      playingId: playing?.id || null,
      miniPlayer,
      shortsOpen,
      shortVideoId: curShort?.id || shortsList[shortsStart]?.id || null,
      showSettings,
      showPlaylists,
      showUpload,
      ownerDashOpen,
      infoPage,
      scrollY: typeof window !== "undefined" ? window.scrollY || 0 : 0
    });

    const inWebView = isEmbeddedWebView();
    const isStandalone =
      typeof window !== "undefined" &&
      (window.matchMedia?.("(display-mode: standalone)").matches ||
        Boolean((navigator as Navigator & { standalone?: boolean }).standalone));

    // Open popup synchronously inside click gesture so browsers allow it (skip in embedded WebViews / standalone PWA)
    let popup: Window | null = null;
    if (!inWebView && !isStandalone && typeof window !== "undefined") {
      try {
        const popupW = 500;
        const popupH = 620;
        const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - popupW) / 2));
        const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - popupH) / 2));
        popup = window.open(
          "about:blank",
          "mivo-google-auth",
          `popup=yes,width=${popupW},height=${popupH},left=${left},top=${top},resizable=yes,scrollbars=yes`
        );
      } catch {
        popup = null;
      }
    }

    if (opts?.fromSwitcher) {
      setMessage(
        popup && !popup.closed
          ? `Google लॉगिन विंडो खुली है (${opts.loginHint || ""})...`
          : `Opening Google sign-in for ${opts.loginHint || "account"}...`
      );
    } else {
      setAuthMsg(
        popup && !popup.closed
          ? "Google लॉगिन विंडो खुली है... लॉगिन होते ही यही स्क्रीन अपने-आप अपडेट हो जाएगी।"
          : inWebView
            ? "Google पेज खुल रहा है... (इन-ऐप ब्राउज़र/WebView में दिक्कत आए तो Chrome/Safari में खोलें या Email/Password से Login करें।)"
            : "Google पेज खुल रहा है..."
      );
    }
    setGoogleBusy(true);

    try {
      const queryParams: Record<string, string> = opts?.loginHint
        ? { login_hint: opts.loginHint }
        : { prompt: "select_account" };

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: window.location.origin,
          skipBrowserRedirect: true,
          queryParams
        }
      });

      if (error || !data?.url) {
        if (popup && !popup.closed) {
          try { popup.close(); } catch {}
        }
        clearAuthReturnState();
        const errMsg = formatAuthError(error?.message || "Could not start Google login.");
        if (opts?.fromSwitcher) setMessage(errMsg);
        else setAuthMsg(errMsg);
        setGoogleBusy(false);
        return;
      }

      if (popup && !popup.closed) {
        googlePopupRef.current = popup;
        try {
          popup.location.href = data.url;
        } catch {
          try { popup.close(); } catch {}
          googlePopupRef.current = null;
          window.location.assign(data.url);
          return;
        }
        googlePopupPollRef.current = window.setInterval(() => {
          const w = googlePopupRef.current;
          if (!w || w.closed) {
            if (googlePopupPollRef.current !== null) {
              window.clearInterval(googlePopupPollRef.current);
              googlePopupPollRef.current = null;
            }
            googlePopupRef.current = null;
            setGoogleBusy(false);
            setAuthMsg(prev => (prev.includes("Google लॉगिन विंडो") ? "" : prev));
          }
        }, 500);
        return;
      }

      // Popup was blocked or running in standalone PWA/WebView: seamlessly fall back to redirect while return state restores exact position
      window.location.assign(data.url);
      googleRedirectTimerRef.current = window.setTimeout(() => {
        googleRedirectTimerRef.current = null;
        setGoogleBusy(false);
      }, 15000);
    } catch (err) {
      if (popup && !popup.closed) {
        try { popup.close(); } catch {}
      }
      const msg = err instanceof Error ? err.message : "";
      console.error("Google OAuth exception:", err);
      if (opts?.fromSwitcher) setMessage(formatAuthError(msg));
      else setAuthMsg(formatAuthError(msg));
      setGoogleBusy(false);
    }
  };

  const loginWithGoogle = async () => {
    await startGoogleOAuthSmooth();
  };

  const forgotPassword = async () => {
    if (!supabase) return;
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail || !isValidEmail(cleanEmail)) {
      setAuthMsg("Reset link मँगाने के लिए पहले सही Email लिखें (जैसे name@gmail.com)।");
      return;
    }
    setBusy(true);
    setAuthMsg("");
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: window.location.origin
      });
      if (error) setAuthMsg(formatAuthError(error.message));
      else {
        setAuthMsg(
          "Reset link आपके Email पर भेज दिया गया है! अपना Inbox और Spam folder खोलकर उस link पर क्लिक करें और नया password बनाएँ।"
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setAuthMsg(formatAuthError(msg));
    } finally {
      setBusy(false);
    }
  };

  const saveNewPassword = async () => {
    if (!supabase) return;
    setAuthMsg("");
    if (newPassword.length < 6) {
      setAuthMsg("नया password कम से कम 6 अक्षरों का होना चाहिए।");
      return;
    }
    if (newPassword !== confirmPassword) {
      setAuthMsg("दोनों password एक जैसे नहीं हैं। कृपया दोबारा जाँचकर लिखें।");
      return;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.updateUser({
        password: newPassword
      });
      if (error) {
        setAuthMsg(formatAuthError(error.message));
        return;
      }

      // Remove recovery hash/query cleanly from browser URL
      if (typeof window !== "undefined") {
        window.history.replaceState({}, document.title, window.location.pathname);
      }

      setNewPassword("");
      setConfirmPassword("");
      setAuthMode("login");
      setShowAuth(false);

      const u = data.user;
      if (u) {
        const meta = u.user_metadata as
          | { full_name?: string; name?: string; username?: string; about?: string; avatar_url?: string; picture?: string; banner_url?: string; website_url?: string; social_links?: { instagram?: string; youtube?: string; twitter?: string } }
          | undefined;
        setUserId(u.id);
        setUserEmail(u.email ?? "");
        setUserDisplayName(meta?.full_name || meta?.name || "");
        setUserAvatarUrl(meta?.avatar_url || meta?.picture || "");
        setUserUsername(meta?.username || "");
        setUserAbout(meta?.about || "");
        setUserBannerUrl(meta?.banner_url || "");
        setUserWebsiteUrl(meta?.website_url || "");
        setUserSocialLinks(meta?.social_links && typeof meta.social_links === "object" ? meta.social_links : {});
        setActive("Your Channel");
        setSelectedChannel(null);
        setShowYouTab(true);
        loadMySubCount(u.id);
      }
      setMessage("नया password सेव हो गया! अब आप अपने account में लॉग-इन हैं।");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setAuthMsg(formatAuthError(msg));
    } finally {
      setBusy(false);
    }
  };

  const toggleWatchLater = (videoId: string) => {
    setWatchLater(prev => {
      const exists = prev.includes(videoId);
      const next = exists ? prev.filter(id => id !== videoId) : [videoId, ...prev];
      try {
        localStorage.setItem("mivo_watch_later", JSON.stringify(next));
      } catch {}
      setMessage(exists ? "Watch later से हटाया गया।" : "Watch later में सेव हो गया।");
      return next;
    });
  };

  const hideShort = (video: Video) => {
    const nextHidden = [...new Set([...hiddenShorts, video.id])];
    setHiddenShorts(nextHidden);
    try {
      localStorage.setItem("mivo_hidden_shorts", JSON.stringify(nextHidden));
    } catch {}
    const remaining = shortsList.filter(v => v.id !== video.id);
    if (remaining.length === 0) {
      closeShorts();
      setMessage("अब कोई और Short उपलब्ध नहीं है।");
    } else {
      setShortsList(remaining);
      setShortsStart(s => Math.min(s, remaining.length - 1));
      setMessage("यह Short अब feed में नहीं दिखाया जाएगा।");
    }
  };

  const blockChannelShorts = (video: Video) => {
    const nextBlocked = [...new Set([...blockedChannels, video.user_id])];
    setBlockedChannels(nextBlocked);
    try {
      localStorage.setItem("mivo_blocked_channels", JSON.stringify(nextBlocked));
    } catch {}
    const remaining = shortsList.filter(v => v.user_id !== video.user_id);
    if (remaining.length === 0) {
      closeShorts();
      setMessage(`${channelNameOf(video)} के Shorts अब recommend नहीं होंगे।`);
    } else {
      setShortsList(remaining);
      setShortsStart(s => Math.min(s, remaining.length - 1));
      setMessage(`${channelNameOf(video)} के Shorts अब recommend नहीं होंगे।`);
    }
  };

  const markNotInterested = (video: Video) => {
    if (video.is_short) {
      const nextHidden = [...new Set([...hiddenShorts, video.id])];
      setHiddenShorts(nextHidden);
      try {
        localStorage.setItem("mivo_hidden_shorts", JSON.stringify(nextHidden));
      } catch {}
      setUndoAction({
        label: "Undo",
        run: () => {
          setHiddenShorts(prev => {
            const restored = prev.filter(id => id !== video.id);
            try {
              localStorage.setItem("mivo_hidden_shorts", JSON.stringify(restored));
            } catch {}
            return restored;
          });
          setUndoAction(null);
          setMessage("Video restored to feed.");
        }
      });
    } else {
      const nextHidden = [...new Set([...hiddenVideos, video.id])];
      setHiddenVideos(nextHidden);
      try {
        localStorage.setItem("mivo_hidden_videos", JSON.stringify(nextHidden));
      } catch {}
      setUndoAction({
        label: "Undo",
        run: () => {
          setHiddenVideos(prev => {
            const restored = prev.filter(id => id !== video.id);
            try {
              localStorage.setItem("mivo_hidden_videos", JSON.stringify(restored));
            } catch {}
            return restored;
          });
          setUndoAction(null);
          setMessage("Video restored to feed.");
        }
      });
    }
    setMessage("Video hidden");
  };

  const dontRecommendChannel = (video: Video) => {
    const chName = channelNameOf(video);
    const nextBlocked = [...new Set([...blockedChannels, video.user_id])];
    setBlockedChannels(nextBlocked);
    try {
      localStorage.setItem("mivo_blocked_channels", JSON.stringify(nextBlocked));
    } catch {}
    setUndoAction({
      label: "Undo",
      run: () => {
        setBlockedChannels(prev => {
          const restored = prev.filter(id => id !== video.user_id);
          try {
            localStorage.setItem("mivo_blocked_channels", JSON.stringify(restored));
          } catch {}
          return restored;
        });
        setUndoAction(null);
        setMessage(`${chName} restored to feed.`);
      }
    });
    setMessage(`Won't recommend ${chName}`);
  };

  const logIn = async () => {
    if (!supabase) return;
    const cleanEmail = normalizeEmail(email);
    setAuthMsg("");

    if (!cleanEmail || !isValidEmail(cleanEmail)) {
      setAuthMsg("कृपया सही Gmail/Email address डालें।");
      return;
    }
    if (!password) {
      setAuthMsg("कृपया Password डालें।");
      return;
    }

    setBusy(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password
      });

      if (error) {
        setAuthMsg(formatAuthError(error.message));
        return;
      }

      if (data.session?.user) {
        const u = data.session.user;
        const meta = u.user_metadata as
          | {
              full_name?: string;
              name?: string;
              username?: string;
              about?: string;
              avatar_url?: string;
              picture?: string;
              banner_url?: string;
              website_url?: string;
              social_links?: { instagram?: string; youtube?: string; twitter?: string };
            }
          | undefined;
        let cachedRow: Record<string, unknown> | null = null;
        try {
          const rawCache = localStorage.getItem("mivo_profiles_cache_v1");
          if (rawCache) {
            const parsed = JSON.parse(rawCache) as Record<string, Record<string, unknown>>;
            if (parsed && parsed[u.id] && typeof parsed[u.id] === "object") {
              cachedRow = parsed[u.id];
            }
          }
        } catch {}
        const cName = typeof cachedRow?.full_name === "string" ? cachedRow.full_name.trim() : "";
        const cAvatar = typeof cachedRow?.avatar_url === "string" ? cachedRow.avatar_url.trim() : "";
        const cUsername = typeof cachedRow?.username === "string" ? cachedRow.username.trim() : "";
        const cAbout = typeof cachedRow?.about === "string" ? cachedRow.about : "";
        const cBanner = typeof cachedRow?.banner_url === "string" ? cachedRow.banner_url.trim() : "";
        const cWebsite = typeof cachedRow?.website_url === "string" ? cachedRow.website_url.trim() : "";
        const cSocial =
          cachedRow?.social_links && typeof cachedRow.social_links === "object"
            ? (cachedRow.social_links as { instagram?: string; youtube?: string; twitter?: string })
            : null;

        lastAuthUserIdRef.current = u.id;
        setUserId(u.id);
        setUserEmail(u.email ?? cleanEmail);
        setUserDisplayName(cName || meta?.full_name || meta?.name || "");
        setUserAvatarUrl(cAvatar || meta?.avatar_url || meta?.picture || "");
        setUserUsername((cUsername && !cUsername.includes("@") ? cUsername : "") || meta?.username || "");
        setUserAbout(cAbout || meta?.about || "");
        setUserBannerUrl(cBanner || meta?.banner_url || "");
        setUserWebsiteUrl(cWebsite || meta?.website_url || "");
        setUserSocialLinks(
          cSocial ||
            (meta?.social_links && typeof meta.social_links === "object" ? meta.social_links : {})
        );
        setActive("Your Channel");
        setSelectedChannel(null);
        setShowYouTab(true);
        loadMySubCount(u.id);
        loadProfilesRef.current?.();
      }
      setShowAuth(false);
      setAuthMsg("");
      setEmail("");
      setPassword("");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setAuthMsg(formatAuthError(msg));
    } finally {
      setBusy(false);
    }
  };

  const switchToSavedAccount = async (acc: SavedAccount) => {
    if (!supabase) {
      setMessage(formatAuthError(supabaseConfigError || "Supabase configuration missing"));
      return;
    }
    if (switchingAccountId) return;
    setSwitchingAccountId(acc.id);
    setMessage("");
    try {
      // Save the current active account's latest rotated tokens so switching back is instant
      try {
        const { data: cur } = await supabase.auth.getSession();
        if (cur?.session?.user && cur.session.access_token && cur.session.refresh_token) {
          saveAccountSession(cur.session.user.id, cur.session.user.email || "", {
            access_token: cur.session.access_token,
            refresh_token: cur.session.refresh_token,
            expires_at: cur.session.expires_at
          });
        }
      } catch {
        // Continue switching even if reading current session fails
      }

      const stored = getAccountSession(acc.id, acc.email);
      if (stored) {
        const { data, error } = await supabase.auth.setSession({
          access_token: stored.access_token,
          refresh_token: stored.refresh_token
        });
        if (!error && data?.session?.user) {
          if (data.session.access_token && data.session.refresh_token) {
            saveAccountSession(data.session.user.id, data.session.user.email || acc.email, {
              access_token: data.session.access_token,
              refresh_token: data.session.refresh_token,
              expires_at: data.session.expires_at
            });
          }
          setSavedAccounts(
            upsertSavedAccount({
              ...acc,
              id: data.session.user.id,
              email: data.session.user.email || acc.email,
              lastUsedAt: Date.now()
            })
          );
          setShowAccountSwitcher(false);
          setShowAuth(false);
          setAuthMsg("");
          setMessage(`Switched to ${acc.name}`);
          void loadVideos(true);
          void loadPlaylists();
          void loadSubs();
          return;
        }
        // Stored session expired/revoked — clear stale tokens before OAuth fallback
        removeAccountSession(acc.id, acc.email);
      }

      // No valid stored session: trigger smooth popup-first Google OAuth directly with login_hint (never show password login)
      setShowAccountSwitcher(false);
      await startGoogleOAuthSmooth({ loginHint: acc.email, fromSwitcher: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not switch account.";
      setMessage(formatAuthError(msg));
    } finally {
      setSwitchingAccountId(null);
    }
  };

  const logOut = async () => {
    if (!supabase) return;
    if (userId || userEmail) {
      removeAccountSession(userId || "", userEmail);
    }
    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch (err) {
      console.warn("Sign out warning:", err);
    }
    setUserId(null);
    setUserEmail("");
    setPlaying(null);
    setShortsOpen(false);
    setShowComments(false);
    setShowPlaylists(false);
    setSubIds([]);
    setPlaylists([]);
    setCommentText("");
    setMessage("");
    setActive("Home");
  };

  const handleDeleteAccount = async (): Promise<string | null> => {
    if (!supabase) return "Supabase client is not configured.";
    const deletedUid = userId;
    if (!deletedUid) return "Please sign in first to delete your account.";

    try {
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (sessionErr || !accessToken) {
        return "Login session expired. Please sign in again and retry.";
      }

      const resp = await fetch("/api/delete-account", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ confirm: "DELETE" })
      });

      const payload = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!resp.ok || !payload?.ok) {
        return payload?.error || `Account delete failed (HTTP ${resp.status}).`;
      }

      try {
        removeSavedAccount(deletedUid);
        removeAccountSession(deletedUid, userEmail);
      } catch {}
      try {
        localStorage.removeItem(VIDEOS_CACHE_KEY);
        localStorage.removeItem("mivo_profiles_cache_v1");
        localStorage.removeItem("mivo_history");
        localStorage.removeItem("mivo_watch_later");
      } catch {}

      try {
        await supabase.auth.signOut();
      } catch {}

      setVideos(prev => prev.filter(v => v.user_id !== deletedUid));
      setProfilesMap(prev => {
        const next = { ...prev };
        delete next[deletedUid];
        return next;
      });
      setHistory([]);
      setWatchLater([]);
      setUserId(null);
      setUserEmail("");
      setPlaying(null);
      setShortsOpen(false);
      setShowComments(false);
      setShowPlaylists(false);
      setShowReport(false);
      setReportTarget(null);
      setShowSettings(false);
      setShowYouTab(false);
      setSelectedChannel(null);
      setMoreVideo(null);
      setSubIds([]);
      setPlaylists([]);
      setCommentText("");
      setActive("Home");
      setMessage("आपका अकाउंट और उससे जुड़ा डेटा स्थायी रूप से हटा दिया गया है।");
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Could not reach account delete server.";
    }
  };

  const clearThumb = () => {
    if (thumbPreview) {
      try { URL.revokeObjectURL(thumbPreview); } catch {}
    }
    setThumbFile(null);
    setThumbPreview("");
    if (thumbRef.current) thumbRef.current.value = "";
  };

  const onPickThumb = (selected: File | null) => {
    clearThumb();
    if (!selected) return;
    if (!selected.type.startsWith("image/")) {
      setUploadMsg("Thumbnail के लिए सही image फाइल चुनें (JPG/PNG/WebP)।");
      return;
    }
    if (selected.size > 5 * 1024 * 1024) {
      setUploadMsg("Thumbnail 5 MB से छोटा होना चाहिए।");
      return;
    }
    setUploadMsg("");
    setThumbFile(selected);
    try {
      setThumbPreview(URL.createObjectURL(selected));
    } catch {}
  };

  const clearVideo = () => {
    autoThumbReqRef.current += 1;
    if (videoPreview) {
      try { URL.revokeObjectURL(videoPreview); } catch {}
    }
    if (autoThumbPreview) {
      try { URL.revokeObjectURL(autoThumbPreview); } catch {}
    }
    setFile(null);
    setVideoPreview("");
    setAutoThumbFile(null);
    setAutoThumbPreview("");
    if (fileRef.current) fileRef.current.value = "";
  };

  const onPickVideo = (selected: File | null, preserveKind = false) => {
    clearVideo();
    if (!selected) return;
    const pickedAudio = isAudioFile(selected);
    const hasVideoExt = /\.(mp4|m4v|webm|mov|3gp|3gpp|ogv|mkv)$/i.test(selected.name || "");
    if (!pickedAudio && !selected.type.startsWith("video/") && !hasVideoExt) {
      setUploadMsg("सही वीडियो या ऑडियो फाइल चुनें (MP4 / WebM / MOV / MP3 / M4A / WAV / OGG)।");
      return;
    }
    setUploadMsg("");
    setFile(selected);
    if (pickedAudio) {
      setUploadKind("audio");
      setUploadCategory(prev => (prev === "Comedy" ? "Music" : prev));
      setTitle(prev => {
        if (prev.trim()) return prev;
        return selected.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
      });
      return;
    }
    const reqId = ++autoThumbReqRef.current;
    try {
      const objectUrl = URL.createObjectURL(selected);
      setVideoPreview(objectUrl);
      if (!preserveKind) {
        // Auto-detect vertical (9:16) vs horizontal (16:9) video orientation when picked generically
        const probe = document.createElement("video");
        probe.preload = "metadata";
        probe.muted = true;
        probe.playsInline = true;
        probe.onloadedmetadata = () => {
          if (probe.videoWidth > 0 && probe.videoHeight > 0) {
            setUploadKind(probe.videoHeight > probe.videoWidth ? "short" : "long");
          }
          probe.src = "";
        };
        probe.onerror = () => {
          probe.src = "";
        };
        probe.src = objectUrl;
      }
    } catch {}

    // Auto-capture a thumbnail frame at 1.0s for instant preview and upload
    void captureVideoThumbnailBlob(selected, 1.0).then(captured => {
      if (!captured || autoThumbReqRef.current !== reqId) return;
      try {
        const previewUrl = URL.createObjectURL(captured);
        setAutoThumbFile(captured);
        setAutoThumbPreview(prev => {
          if (prev) {
            try { URL.revokeObjectURL(prev); } catch {}
          }
          return previewUrl;
        });
      } catch {
        setAutoThumbFile(captured);
      }
    });
  };

  const onChangeYoutubeUrl = (val: string) => {
    setYoutubeUrl(val);
    setUploadMsg("");
    const isShortLink = isYouTubeShortsUrl(val);
    if (isShortLink) {
      setUploadKind("short");
    }

    const ytId = extractYouTubeVideoId(val);
    if (!ytId) {
      ytMetaReqRef.current += 1;
      setYtMeta(null);
      setAiNote("");
      return;
    }

    if (ytMeta?.videoId === ytId) return;

    const reqId = ++ytMetaReqRef.current;
    setYtMeta(null);
    setAiNote("Fetching video details from YouTube...");
    void fetchYouTubeMetadata(ytId).then(meta => {
      if (ytMetaReqRef.current !== reqId) return;
      if (!meta) {
        setAiNote("");
        return;
      }
      setYtMeta(meta);
      const cleanedRealTitle = cleanVideoTitle(meta.title).trim();
      setTitle(prev => {
        const trimmedPrev = prev.trim();
        if (!trimmedPrev || trimmedPrev === lastAutoTitleRef.current) {
          lastAutoTitleRef.current = cleanedRealTitle;
          return cleanedRealTitle;
        }
        return prev;
      });
      const detected = generateUploadMetadataFromContext({
        sourceTitle: meta.title,
        authorName: meta.authorName,
        isShort: isShortLink || uploadKind === "short"
      });
      if (detected.suggestedCategory && categories.includes(detected.suggestedCategory)) {
        setUploadCategory(detected.suggestedCategory);
      }
      setAiNote(
        meta.authorName
          ? `Fetched: "${cleanedRealTitle.slice(0, 56)}" · ${meta.authorName}`
          : `Fetched: "${cleanedRealTitle.slice(0, 64)}"`
      );
    });
  };

  const resetUploadForm = () => {
    ytMetaReqRef.current += 1;
    lastAutoTitleRef.current = "";
    setYtMeta(null);
    clearVideo();
    clearThumb();
    setYoutubeUrl("");
    setTitle("");
    setUploadDescription("");
    setUploadVisibility("public");
    setScheduledAt("");
    setAllowDownload(false);
    setUploadProgress(0);
    setAiPack(null);
    setAiNote("");
    setUploadMsg("");
    setTrimNote("");
    setUploadStep("details");
  };

  const openCreateSheet = () => {
    if (!requireLogin()) return;
    if (!showCreateSheet) pushNavState("createSheet");
    setShowCreateSheet(true);
  };

  const openShortsStudio = () => {
    const fromCreateSheet = showCreateSheet;
    setShowCreateSheet(false);
    if (!requireLogin()) return;
    setPlaying(null);
    setShortsOpen(false);
    setShowComments(false);
    setShowUpload(false);
    setShowAuth(false);
    pushNavState("shortsStudio", fromCreateSheet);
    setShowShortsStudio(true);
  };

  const openUploadWithKind = (kind: "long" | "short" | "audio", source: "youtube" | "file" = "youtube") => {
    const fromCreateSheet = showCreateSheet;
    setShowCreateSheet(false);
    if (!requireLogin()) return;
    if (bgUploadHideTimerRef.current !== null) {
      window.clearTimeout(bgUploadHideTimerRef.current);
      bgUploadHideTimerRef.current = null;
    }
    setUploadSource(source);
    clearVideo();
    clearThumb();
    setYoutubeUrl("");
    setTitle("");
    setUploadDescription("");
    setUploadVisibility("public");
    setScheduledAt("");
    setAllowDownload(false);
    setAiPack(null);
    setAiNote("");
    setUploadMsg("");
    setTrimNote("");
    setUploadKind(kind);
    if (kind === "audio") {
      setUploadCategory(prev => (prev === "Comedy" ? "Music" : prev));
    }
    setUploadStep("details");
    setInfoPage(null);
    setPlaying(null);
    setShortsOpen(false);
    setShowComments(false);
    pushNavState("upload", fromCreateSheet);
    setShowUpload(true);
    setShowAuth(false);
  };

  const onPickFromCreate = (kind: "long" | "short" | "audio", selected: File | null) => {
    const fromCreateSheet = showCreateSheet;
    setShowCreateSheet(false);
    if (!selected) return;
    if (!requireLogin()) return;
    clearThumb();
    setYoutubeUrl("");
    setTitle("");
    setUploadDescription("");
    setUploadVisibility("public");
    setScheduledAt("");
    setAllowDownload(false);
    setAiPack(null);
    setAiNote("");
    setUploadMsg("");
    setTrimNote("");
    setUploadSource("file");
    setUploadKind(kind);
    if (kind === "audio") {
      setUploadCategory(prev => (prev === "Comedy" ? "Music" : prev));
    }
    onPickVideo(selected, true);
    setUploadStep(kind === "short" ? "trim" : "details");
    setInfoPage(null);
    setPlaying(null);
    setShortsOpen(false);
    setShowComments(false);
    setShowAuth(false);
    pushNavState("upload", fromCreateSheet);
    setShowUpload(true);
  };

  const handleShortTrimDone = (resultFile: File, trimStartSec: number, _trimEndSec: number, note?: string) => {
    setTrimNote(note || "");
    if (resultFile !== file) {
      if (videoPreview) {
        try { URL.revokeObjectURL(videoPreview); } catch {}
      }
      if (autoThumbPreview) {
        try { URL.revokeObjectURL(autoThumbPreview); } catch {}
      }
      setFile(resultFile);
      try {
        setVideoPreview(URL.createObjectURL(resultFile));
      } catch {}
      setAutoThumbFile(null);
      setAutoThumbPreview("");
      const reqId = ++autoThumbReqRef.current;
      void captureVideoThumbnailBlob(resultFile, 0.5).then(captured => {
        if (!captured || autoThumbReqRef.current !== reqId) return;
        setAutoThumbFile(captured);
        try {
          setAutoThumbPreview(URL.createObjectURL(captured));
        } catch {}
      });
    } else if (trimStartSec > 0.2) {
      const reqId = ++autoThumbReqRef.current;
      void captureVideoThumbnailBlob(resultFile, trimStartSec + 0.5).then(captured => {
        if (!captured || autoThumbReqRef.current !== reqId) return;
        setAutoThumbFile(captured);
        try {
          setAutoThumbPreview(URL.createObjectURL(captured));
        } catch {}
      });
    }
    setUploadKind("short");
    setUploadStep("details");
  };

  const onRecordWithCamera = (selected: File | null) => {
    onPickFromCreate("short", selected);
  };

  const openUpload = () => {
    openCreateSheet();
  };

  const openPostComposer = () => {
    const fromCreateSheet = showCreateSheet;
    setShowCreateSheet(false);
    if (!requireLogin()) return;
    pushNavState("postComposer", fromCreateSheet);
    setShowPostComposer(true);
  };

  const openMonetization = () => {
    setMobileDrawerOpen(false);
    if (!showMonetization) pushNavState("monetization");
    setShowMonetization(true);
  };

  const openMoreVideo = (v: Video) => {
    if (!moreVideo) pushNavState("moreMenu");
    setMoreVideo(v);
  };

  const openComments = () => {
    if (!showComments) pushNavState("comments");
    setShowComments(true);
  };

  const openSettingsModal = (view: "main" | "account" = "main") => {
    setSettingsInitialView(view);
    if (!showSettings) pushNavState("settings");
    setShowSettings(true);
  };

  const openAccountSwitcherModal = () => {
    if (!showAccountSwitcher) pushNavState("accounts");
    setShowAccountSwitcher(true);
  };

  const openAnalyticsModal = (v: Video) => {
    if (!analyticsVideo) pushNavState("analytics");
    setAnalyticsVideo(v);
  };

  // Upload video/audio/thumbnail directly to IDrive e2 (S3-compatible) with real-time XHR / chunked progress
  const uploadMediaToS3 = async (
    folder: "long" | "shorts" | "audio" | "thumbnails",
    blob: File,
    contentType: string,
    onProgress: (pct: number) => void,
    onStatus?: (msg: string) => void
  ): Promise<{ publicUrl: string | null; key: string | null; error: { message: string } | null }> => {
    return uploadToIdriveS3({
      folder,
      file: blob,
      fileName: blob.name,
      contentType,
      onProgress,
      onStatus
    });
  };

  const wasRecentlySavedVideo = async (
    uid: string,
    videoUrl: string,
    cleanTitle: string
  ): Promise<boolean> => {
    if (!supabase || !uid || !videoUrl || !cleanTitle) return false;
    try {
      const sinceIso = new Date(Date.now() - 60_000).toISOString();
      const { data, error } = await supabase
        .from("videos")
        .select("id")
        .eq("user_id", uid)
        .eq("video_url", videoUrl)
        .eq("title", cleanTitle)
        .gte("created_at", sinceIso)
        .limit(1);
      return !error && Array.isArray(data) && data.length > 0;
    } catch {
      return false;
    }
  };

  const uploadVideo = async () => {
    if (uploadInFlightRef.current) return;
    if (!requireLogin()) return;
    if (!supabase) return;

    const isYoutubeMode = uploadSource === "youtube";
    const cleanTitle = cleanVideoTitle(title).trim();

    if (!cleanTitle) {
      setUploadProgress(0);
      setUploadMsg("पहले वीडियो का title लिखें।");
      return;
    }

    const pickedAudioUpload = !isYoutubeMode && isAudioFile(file);

    if (isYoutubeMode) {
      if (!youtubeVideoId) {
        setUploadProgress(0);
        setUploadMsg("कृपया सही YouTube या YouTube Shorts लिंक paste करें।");
        return;
      }
    } else {
      if (!file) {
        setUploadProgress(0);
        setUploadMsg(uploadKind === "audio" ? "पहले कोई MP3 / ऑडियो फाइल चुनें।" : "पहले कोई वीडियो फाइल चुनें।");
        return;
      }
      const hasVideoExt = /\.(mp4|m4v|webm|mov|3gp|3gpp|ogv|mkv)$/i.test(file.name || "");
      if (!pickedAudioUpload && !file.type.startsWith("video/") && !hasVideoExt) {
        setUploadProgress(0);
        setUploadMsg("सही वीडियो या ऑडियो फाइल चुनें (MP4 / WebM / MOV / MP3 / M4A / WAV / OGG)।");
        return;
      }
    }

    if (thumbFile) {
      if (!thumbFile.type.startsWith("image/")) {
        setUploadProgress(0);
        setUploadMsg("Thumbnail के लिए सही image फाइल चुनें।");
        return;
      }
      if (thumbFile.size > 5 * 1024 * 1024) {
        setUploadProgress(0);
        setUploadMsg("Thumbnail 5 MB से छोटा होना चाहिए।");
        return;
      }
    }

    let scheduledIso: string | null = null;
    if (uploadVisibility === "schedule") {
      if (!scheduledAt) {
        setUploadProgress(0);
        setUploadMsg("Please choose a publish date and time for your scheduled video.");
        return;
      }
      const parsedTs = new Date(scheduledAt).getTime();
      if (!Number.isFinite(parsedTs) || parsedTs <= Date.now()) {
        setUploadProgress(0);
        setUploadMsg("Scheduled publish time must be in the future.");
        return;
      }
      scheduledIso = new Date(parsedTs).toISOString();
    }

    uploadInFlightRef.current = true;
    setBusy(true);
    const startPct = isYoutubeMode ? 25 : 2;
    const startStatus = isYoutubeMode
      ? "YouTube लिंक सेव हो रहा है..."
      : pickedAudioUpload
        ? "ऑडियो अपलोड हो रहा है..."
        : uploadKind === "short"
          ? "Short अपलोड हो रहा है..."
          : "वीडियो अपलोड हो रहा है...";

    if (bgUploadHideTimerRef.current !== null) {
      window.clearTimeout(bgUploadHideTimerRef.current);
      bgUploadHideTimerRef.current = null;
    }

    const updateProgress = (pct: number) => {
      const safe = Math.max(0, Math.min(100, pct));
      setUploadProgress(safe);
      setBgUpload(prev => (prev ? { ...prev, progress: safe } : prev));
    };
    const updateStatus = (msg: string) => {
      setUploadMsg(msg);
      setBgUpload(prev => (prev ? { ...prev, status: msg } : prev));
    };
    const failUpload = (errMsg: string) => {
      setUploadProgress(0);
      setUploadMsg(errMsg);
      setBgUpload({
        active: false,
        title: cleanTitle,
        kind: uploadKind,
        progress: 0,
        status: "अपलोड रुक गया",
        error: errMsg,
        done: false
      });
    };
    const completeUpload = async (successText: string) => {
      setUploadProgress(100);
      setBgUpload({
        active: false,
        title: cleanTitle,
        kind: uploadKind,
        progress: 100,
        status: successText,
        error: "",
        done: true
      });
      resetUploadForm();
      setShowUpload(false);
      setMessage(successText);
      bgUploadHideTimerRef.current = window.setTimeout(() => {
        setBgUpload(prev => (prev && prev.done ? null : prev));
        bgUploadHideTimerRef.current = null;
      }, 4500);
      await loadVideos();
    };

    setUploadProgress(startPct);
    setUploadMsg(startStatus);
    setBgUpload({
      active: true,
      title: cleanTitle,
      kind: uploadKind,
      progress: startPct,
      status: startStatus,
      error: "",
      done: false
    });
    // Close upload screen right away so user can keep browsing MIVO while upload continues in background
    setShowUpload(false);

    try {
      // Ensure we have an active, non-expired auth session before writing
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      const activeUid = sessionData?.session?.user?.id || userId;
      if (sessionErr || !sessionData?.session?.access_token || !activeUid) {
        failUpload("Save error: Your login session expired. Please sign in again and retry.");
        return;
      }

      let finalVideoUrl = "";
      const isShortYt = uploadKind === "short" || isYouTubeShortsUrl(youtubeUrl);
      let thumbnailUrl: string | null = isYoutubeMode && youtubeVideoId ? getYouTubeThumbnailUrl(youtubeVideoId) : null;

      if (isYoutubeMode && youtubeVideoId) {
        finalVideoUrl = getYouTubeWatchUrl(youtubeVideoId, isShortYt);
      } else if (file) {
        const folder = pickedAudioUpload ? "audio" : uploadKind === "short" ? "shorts" : "long";

        const uploadContentType = pickedAudioUpload
          ? normalizeAudioMimeType(file)
          : file.type || "video/mp4";

        const { publicUrl: uploadedVideoUrl, error: uploadError } =
          await uploadMediaToS3(
            folder,
            file,
            uploadContentType,
            pct => updateProgress(Math.max(2, Math.round(pct * 0.78))),
            msg => updateStatus(msg)
          );

        if (uploadError || !uploadedVideoUrl) {
          failUpload(
            (pickedAudioUpload ? "Audio upload error: " : "Video upload error: ") +
              (uploadError?.message || "Upload failed.")
          );
          return;
        }
        finalVideoUrl = uploadedVideoUrl;
      }

      // Use custom thumbnail/cover if selected; otherwise auto-capture a frame at 1.0s for direct video uploads
      let thumbToUpload: File | null = thumbFile;
      let isAutoThumb = false;
      if (!thumbToUpload && !isYoutubeMode && !pickedAudioUpload && file) {
        updateStatus("थंबनेल बन रहा है...");
        thumbToUpload = autoThumbFile || (await captureVideoThumbnailBlob(file, 1.0));
        isAutoThumb = Boolean(thumbToUpload);
      }

      if (thumbToUpload) {
        updateStatus(isAutoThumb ? "ऑटो थंबनेल अपलोड हो रहा है..." : "थंबनेल अपलोड हो रहा है...");

        const { publicUrl: uploadedThumbUrl, error: thumbError } =
          await uploadMediaToS3(
            "thumbnails",
            thumbToUpload,
            thumbToUpload.type || "image/jpeg",
            pct => updateProgress((isYoutubeMode ? 55 : 78) + Math.round(pct * (isYoutubeMode ? 0.3 : 0.16)))
          );

        if (thumbError || !uploadedThumbUrl) {
          if (!isAutoThumb) {
            failUpload("Thumbnail upload error: " + (thumbError?.message || "Upload failed."));
            return;
          }
          // If auto-generated thumbnail upload fails transiently, still publish video
        } else {
          thumbnailUrl = uploadedThumbUrl;
        }
      }

      updateProgress(isYoutubeMode ? 75 : 92);
      updateStatus(pickedAudioUpload ? "ऑडियो डिटेल सेव हो रही है..." : "वीडियो डिटेल पढ़ी जा रही है...");

      let isShortUpload = pickedAudioUpload ? false : isYoutubeMode ? isShortYt : uploadKind === "short";
      let detectedDurationSec = 0;
      if (!isYoutubeMode && file) {
        if (pickedAudioUpload) {
          try {
            const dur = await readAudioFileDuration(file);
            if (Number.isFinite(dur) && dur > 0) {
              detectedDurationSec = Math.round(dur);
            }
          } catch {
            // Optional duration metadata
          }
        } else {
          try {
            const dur = await readDuration(file);
            if (Number.isFinite(dur) && dur > 0) {
              detectedDurationSec = Math.round(dur);
            }
            if (isShortUpload && dur > 60) {
              isShortUpload = false;
            }
          } catch {
            // If local file metadata could not be read, try probing the uploaded URL below
          }
          if (detectedDurationSec <= 0 && finalVideoUrl) {
            try {
              const probed = await Promise.race([
                probeDirectVideoDuration(finalVideoUrl),
                new Promise<number>(resolve => window.setTimeout(() => resolve(0), 4000))
              ]);
              if (Number.isFinite(probed) && probed > 0) {
                detectedDurationSec = Math.round(probed);
              }
            } catch {
              // Optional fallback; continue publishing cleanly
            }
          }
        }
      } else {
        const ytIdForDur = extractYouTubeVideoId(finalVideoUrl);
        if (ytIdForDur) {
          try {
            // Cap optional duration lookup so slow/blocked metadata calls never stall publishing
            const secs = await Promise.race([
              fetchYouTubeDuration(ytIdForDur),
              new Promise<number>(resolve => window.setTimeout(() => resolve(0), 3500))
            ]);
            if (Number.isFinite(secs) && secs > 0) {
              detectedDurationSec = Math.round(secs);
              saveCachedDuration("", detectedDurationSec, ytIdForDur);
            }
          } catch {
            // Optional metadata lookup; continue publishing even if unavailable
          }
        }
      }

      updateProgress(96);
      updateStatus(isShortUpload ? "Short सेव हो रहा है..." : "वीडियो सेव हो रहा है...");

      const basePayload = {
        user_id: activeUid,
        title: cleanTitle,
        description: cleanVideoTitle(uploadDescription).trim() || null,
        category: uploadCategory,
        is_short: isShortUpload,
        video_url: finalVideoUrl,
        thumbnail_url: thumbnailUrl,
        allow_download: isYoutubeMode ? false : allowDownload
      };

      const persistedVisibility = uploadVisibility === "schedule" ? "scheduled" : uploadVisibility;
      const withOptionalFields = {
        ...basePayload,
        visibility: persistedVisibility,
        ...(scheduledIso ? { scheduled_at: scheduledIso } : {}),
        ...(detectedDurationSec > 0 ? { duration: detectedDurationSec } : {})
      };

      let { error } = await supabase.from("videos").insert(withOptionalFields);

      // Safe fallback if public.videos does not yet have a `duration` column
      if (error && isDurationColumnMissingError(error.message)) {
        markDurationColumnMissing();
        const retryNoDur = await supabase.from("videos").insert({
          ...basePayload,
          visibility: persistedVisibility,
          ...(scheduledIso ? { scheduled_at: scheduledIso } : {})
        });
        error = retryNoDur.error;
      }

      // Safe fallback if public.videos does not yet have a `scheduled_at` column
      if (
        error &&
        /scheduled_at/i.test(error.message) &&
        /(column|schema cache|does not exist)/i.test(error.message)
      ) {
        const retryVis = await supabase.from("videos").insert({
          ...basePayload,
          visibility: persistedVisibility
        });
        error = retryVis.error;
      }

      // Safe fallback if public.videos does not yet have a `visibility` column
      if (
        error &&
        /visibility/i.test(error.message) &&
        /(column|schema cache|does not exist)/i.test(error.message)
      ) {
        const retry = await supabase.from("videos").insert(basePayload);
        error = retry.error;
      }

      if (error) {
        if (isAbortLikeError(error)) {
          const alreadySaved = await wasRecentlySavedVideo(activeUid, finalVideoUrl, cleanTitle);
          if (alreadySaved) {
            await completeUpload(isShortUpload ? "Short अपलोड पूरा हुआ!" : "वीडियो अपलोड पूरा हुआ!");
            return;
          }
        }
        failUpload("Save error: " + formatPublishError(error));
        return;
      }

      await completeUpload(isShortUpload ? "Short अपलोड पूरा हुआ!" : "वीडियो अपलोड पूरा हुआ!");
    } catch (err) {
      failUpload("Save error: " + formatPublishError(err));
    } finally {
      uploadInFlightRef.current = false;
      setBusy(false);
    }
  };

  const publishShortFromStudio = async (
    payload: ShortsPublishPayload,
    onProgress: (pct: number, msg?: string) => void
  ): Promise<string | null> => {
    if (studioPublishInFlightRef.current) return "Upload already in progress.";
    if (!requireLogin()) return "Please sign in first.";
    if (!supabase || !userId) return "Supabase is not configured.";

    studioPublishInFlightRef.current = true;

    try {
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      const activeUid = sessionData?.session?.user?.id || userId;
      if (sessionErr || !sessionData?.session?.access_token || !activeUid) {
        return "Save error: Your login session expired. Please sign in again and retry.";
      }

      onProgress(5, "Uploading Short...");

      let lastShortPct = 5;
      const { publicUrl: finalVideoUrl, error: vErr } = await uploadMediaToS3(
        "shorts",
        payload.videoFile,
        payload.videoFile.type || "video/webm",
        pct => {
          lastShortPct = Math.max(5, Math.round(pct * 0.78));
          onProgress(lastShortPct, "Uploading Short...");
        },
        msg => onProgress(lastShortPct, msg)
      );
      if (vErr || !finalVideoUrl) {
        return "Video upload error: " + (vErr?.message || "Upload failed.");
      }

      let thumbnailUrl: string | null = null;
      let shortThumbFile: File | null = payload.thumbnailFile;
      if (!shortThumbFile) {
        onProgress(79, "Generating thumbnail...");
        shortThumbFile = await captureVideoThumbnailBlob(payload.videoFile, 0.8, 40 * 1024);
      }
      if (shortThumbFile) {
        onProgress(80, "Uploading thumbnail...");
        const { publicUrl: uploadedThumbUrl, error: tErr } = await uploadMediaToS3(
          "thumbnails",
          shortThumbFile,
          shortThumbFile.type || "image/jpeg",
          pct => onProgress(80 + Math.round(pct * 0.14), "Uploading thumbnail...")
        );
        if (!tErr && uploadedThumbUrl) {
          thumbnailUrl = uploadedThumbUrl;
        }
      }

      onProgress(95, "Saving Short...");
      const cleanTitle = cleanVideoTitle(payload.title).trim();
      const basePayload = {
        user_id: activeUid,
        title: cleanTitle,
        description: cleanVideoTitle(payload.description).trim() || null,
        category: payload.category || "Entertainment",
        is_short: true,
        video_url: finalVideoUrl,
        thumbnail_url: thumbnailUrl,
        allow_download: false
      };

      const withOptional = {
        ...basePayload,
        visibility: payload.visibility,
        ...(payload.durationSec > 0 ? { duration: payload.durationSec } : {})
      };

      let { error } = await supabase.from("videos").insert(withOptional);
      if (error && isDurationColumnMissingError(error.message)) {
        markDurationColumnMissing();
        const retry = await supabase.from("videos").insert({
          ...basePayload,
          visibility: payload.visibility
        });
        error = retry.error;
      }
      if (
        error &&
        /visibility/i.test(error.message) &&
        /(column|schema cache|does not exist)/i.test(error.message)
      ) {
        const retry = await supabase.from("videos").insert(basePayload);
        error = retry.error;
      }

      if (error) {
        if (isAbortLikeError(error)) {
          const alreadySaved = await wasRecentlySavedVideo(activeUid, finalVideoUrl, cleanTitle);
          if (alreadySaved) {
            onProgress(100, "Published!");
            setActive("Home");
            setMessage("Short published successfully!");
            await loadVideos();
            return null;
          }
        }
        return "Save error: " + formatPublishError(error);
      }

      onProgress(100, "Published!");
      setActive("Home");
      setMessage("Short published successfully!");
      await loadVideos();
      return null;
    } catch (err) {
      return "Save error: " + formatPublishError(err);
    } finally {
      studioPublishInFlightRef.current = false;
    }
  };

  const updateSettings = (patch: Partial<MivoSettings>) => {
    setSettings(prev => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      if (patch.autoplayNext !== undefined) {
        setAutoplayNext(patch.autoplayNext);
      }
      return next;
    });
  };

  useEffect(() => {
    if (!userId || !userEmail) return;
    const p = profilesMap[userId];
    const name = userDisplayName.trim() || p?.full_name?.trim() || userEmail.split("@")[0] || "User";
    const avatar = userAvatarUrl.trim() || p?.avatar_url?.trim() || undefined;
    setSavedAccounts(upsertSavedAccount({
      id: userId,
      email: userEmail,
      name,
      avatarUrl: avatar,
      lastUsedAt: Date.now()
    }));
  }, [userId, userEmail, userDisplayName, userAvatarUrl, profilesMap]);

  const registerView = async (video: Video) => {
    if (!settings.incognitoMode && !settings.watchHistoryPaused) {
      setHistory(h => {
        const updated = [video.id, ...h.filter(id => id !== video.id)]
          .slice(0, 100);
        try {
          localStorage.setItem("mivo_history", JSON.stringify(updated));
        } catch {}
        return updated;
      });
    }

    if (!supabase) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      viewed.current.delete(video.id);
      return;
    }
    if (viewingInFlightRef.current.has(video.id)) return;
    viewingInFlightRef.current.add(video.id);

    try {
      const res = await recordVideoViewAtomic(video.id, getOrCreateVisitorKey());
      if (!res.ok) {
        viewed.current.delete(video.id);
        return;
      }
      if (res.views === null) return;
      const nextViews = Math.max(0, Math.floor(res.views));

      setVideos(prev => {
        const next = prev.map(v => (v.id === video.id ? { ...v, views: nextViews } : v));
        saveCachedVideos(next);
        return next;
      });
      setShortsList(prev => prev.map(v =>
        v.id === video.id ? { ...v, views: nextViews } : v
      ));
      setPlaying(prev =>
        prev && prev.id === video.id
          ? { ...prev, views: nextViews }
          : prev
      );
      setCurShort(prev =>
        prev && prev.id === video.id
          ? { ...prev, views: nextViews }
          : prev
      );
    } catch (err) {
      viewed.current.delete(video.id);
      console.warn("registerView error:", err);
    } finally {
      viewingInFlightRef.current.delete(video.id);
    }
  };

  const resetActions = () => {
    setComments([]);
    setCommentCount(0);
    setCommentsLoading(false);
    setCommentsError("");
    setLiked(false);
    setLikeCount(0);
    setDisliked(false);
    setDislikeCount(0);
    setSubscribed(false);
    setChannelSubCount(0);
  };

  const runUploadAI = async () => {
    const rawKeywords = title
      .replace(/#[\p{L}\p{M}\p{N}_]+/gu, "")
      .replace(/\s{2,}/g, " ")
      .trim();
    const hasLink = uploadSource === "youtube" && Boolean(youtubeVideoId);
    const hasFile = uploadSource === "file" && Boolean(file);

    if (!rawKeywords && !hasLink && !hasFile) {
      setAiNote("Paste a video link or type a few keywords in the Title box first.");
      return;
    }

    setAiBusy(true);
    setAiNote(hasLink ? "Fetching real video details from YouTube..." : "Generating title, description & tags...");

    try {
      const cat = uploadCategory || "Entertainment";
      const isShortFmt = uploadKind === "short" || isYouTubeShortsUrl(youtubeUrl);

      // 1) Fetch real YouTube / Shorts title and channel name first
      let resolvedMeta: YouTubeMetadata | null = null;
      if (hasLink && youtubeVideoId) {
        resolvedMeta =
          ytMeta && ytMeta.videoId === youtubeVideoId
            ? ytMeta
            : await fetchYouTubeMetadata(youtubeVideoId);
        if (resolvedMeta) {
          setYtMeta(resolvedMeta);
        }
      }

      const fileStem = file?.name
        ? file.name
            .replace(/\.[^.]+$/, "")
            .replace(/[_-]+/g, " ")
            .replace(/\s{2,}/g, " ")
            .trim()
        : "";

      const sourceTitle = resolvedMeta?.title || rawKeywords || fileStem;
      if (!sourceTitle) {
        setAiNote(
          "Could not fetch this YouTube video's title (it may be private or blocked). Please type a few keywords in the Title box and tap AI Generate again."
        );
        return;
      }

      // Only pass userKeywords separately if user actually typed something distinct from auto-filled title
      const userKeywords =
        resolvedMeta &&
        rawKeywords &&
        rawKeywords !== lastAutoTitleRef.current &&
        rawKeywords !== cleanVideoTitle(resolvedMeta.title).trim()
          ? rawKeywords
          : "";

      // Optional chapters if direct file metadata is readable
      let chapters: AIPack["chapters"] = [];
      if (file) {
        try {
          const duration = await readDuration(file);
          chapters = generateChapters(duration);
        } catch {
          chapters = [];
        }
      }

      const generated = generateUploadMetadataFromContext({
        sourceTitle,
        userKeywords,
        authorName: resolvedMeta?.authorName || "",
        category: cat,
        isShort: isShortFmt,
        chapters
      });

      const nextTitle = cleanVideoTitle(generated.title);
      lastAutoTitleRef.current = nextTitle;
      setTitle(nextTitle);
      setUploadDescription(cleanVideoTitle(generated.description));
      if (generated.suggestedCategory && categories.includes(generated.suggestedCategory)) {
        setUploadCategory(generated.suggestedCategory);
      }
      setAiPack({
        chapters,
        hashtags: generated.hashtags,
        takeaways: []
      });

      const sourceSummary = resolvedMeta
        ? `Based on "${resolvedMeta.title.slice(0, 48)}"${resolvedMeta.authorName ? ` by ${resolvedMeta.authorName}` : ""}`
        : "Based on your video details";
      setAiNote(
        `✨ ${sourceSummary}${generated.detectedTopicLabel ? ` (${generated.detectedTopicLabel})` : ""}. Edit anything before publishing.`
      );
    } catch {
      setAiNote("Could not generate right now. Please try typing a keyword in the Title box.");
    } finally {
      setAiBusy(false);
    }
  };

  const applyAIHashtags = () => {
    if (!aiPack) return;
    setTitle(t => {
      const base = t.replace(/#[\p{L}\p{M}\p{N}_]+/gu, "").trimEnd();
      return (base + " " + aiPack.hashtags.join(" ")).trim();
    });
  };

  const openWatchAI = () => {
    if (!playing) return;
    if (aiOpen) {
      setAiOpen(false);
      return;
    }
    const existing = loadAIPack(playing.title);
    if (existing && !isSyntheticPlaceholderPack(existing) && existing.chapters.length >= 2) {
      setAiPack(existing);
      setAiOpen(true);
      return;
    }
    const realDescChapters = extractTimestampsFromText(
      playing.description,
      playerRef.current?.duration || playing.duration || 0
    );
    const pack: AIPack = {
      chapters: realDescChapters,
      hashtags: generateHashtags(`${playing.title} ${playing.description || ""}`, playing.category || ""),
      takeaways: []
    };
    setAiPack(pack);
    setAiOpen(true);
  };

  const saveWatchAI = (packToSave?: AIPack) => {
    const targetPack = packToSave || aiPack;
    if (targetPack && targetPack.chapters.length > 0 && playing) {
      setAiPack(targetPack);
      saveAIPack(playing.title, targetPack);
      setAiNote("AI Key Moments सेव हो गए — अगली बार यहीं दिखेंगे।");
    }
  };

  const jumpTo = (time: number) => {
    const targetSec = Math.max(0, Math.round(time));
    const v = playerRef.current;
    if (v && typeof v.currentTime === "number") {
      try {
        v.currentTime = targetSec;
        v.play().catch(() => {});
        return;
      } catch {
        // fall through to iframe seek
      }
    }
    const ytIframe = document.querySelector(".watch-player-wrap iframe") as HTMLIFrameElement | null;
    if (ytIframe) {
      sendYouTubeCommand(ytIframe, "seekTo", [targetSec, true]);
      sendYouTubeCommand(ytIframe, "playVideo");
    }
  };

  const loadMySubCount = async (uid: string | null) => {
    if (!supabase || !uid) {
      setMySubCount(0);
      return;
    }
    try {
      const res = await fetchChannelSubCount(uid);
      if (res.ok) setMySubCount(res.count);
    } catch (err) {
      console.warn("loadMySubCount error:", err);
    }
  };

  const loadNotifications = async (uid: string | null, silent = false) => {
    if (!supabase || !uid) {
      setNotifications([]);
      setUnreadNotifsCount(0);
      setNotifsError("");
      setNotifsNeedsSql(false);
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      if (!silent) setNotifsError("You are offline. Reconnect to load notifications.");
      return;
    }
    if (!silent) {
      setNotifsLoading(true);
      setNotifsError("");
    }
    const res = await fetchNotifications(supabase as unknown as Parameters<typeof fetchNotifications>[0], uid);
    if (!silent) setNotifsLoading(false);
    if (res.ok) {
      setNotifsError("");
      setNotifsNeedsSql(false);
      setNotifications(res.items);
      setUnreadNotifsCount(res.unreadCount);
    } else {
      setNotifsNeedsSql(res.needsSql);
      if (!silent) setNotifsError(res.error);
    }
  };

  const loadVideoActions = async (video: Video, silent = false) => {
    if (!supabase) return;
    const reqId = ++videoActionsReqRef.current;
    if (!silent) {
      setCommentsLoading(true);
      setCommentsError("");
    }

    // Load comments independently so likes/subs latency never traps Comments in a loading spinner
    const commentsPromise = Promise.all([
      supabase
        .from("comments")
        .select("*")
        .eq("video_id", video.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("comments")
        .select("id", { count: "exact", head: true })
        .eq("video_id", video.id)
    ])
      .then(([commentsResult, commentCountResult]) => {
        if (reqId !== videoActionsReqRef.current) return;
        if (commentsResult.error) {
          setCommentsError(
            typeof navigator !== "undefined" && navigator.onLine === false
              ? "You are offline. Reconnect to load comments."
              : "Comments लोड नहीं हो सके। कृपया दोबारा कोशिश करें।"
          );
        } else {
          const rows = (commentsResult.data || []) as Comment[];
          setCommentsError("");
          setComments(rows);
          if (!commentCountResult.error && typeof commentCountResult.count === "number") {
            setCommentCount(Math.max(0, commentCountResult.count));
          } else {
            setCommentCount(rows.length);
          }
        }
      })
      .catch(() => {
        if (reqId !== videoActionsReqRef.current) return;
        setCommentsError(
          typeof navigator !== "undefined" && navigator.onLine === false
            ? "You are offline. Reconnect to load comments."
            : "Comments लोड नहीं हो सके। कृपया दोबारा कोशिश करें।"
        );
      })
      .finally(() => {
        if (!silent && reqId === videoActionsReqRef.current) {
          setCommentsLoading(false);
        }
      });

    try {
      const [likesResult, dislikesResult, subRes, videoRowResult] = await Promise.all([
        supabase.from("likes")
          .select("user_id", { count: "exact", head: true })
          .eq("video_id", video.id)
          .eq("value", 1),

        supabase.from("likes")
          .select("user_id", { count: "exact", head: true })
          .eq("video_id", video.id)
          .eq("value", -1),

        fetchChannelSubCount(video.user_id),

        supabase.from("videos")
          .select("views")
          .eq("id", video.id)
          .maybeSingle()
      ]);

      if (reqId !== videoActionsReqRef.current) return;

      if (!likesResult.error && typeof likesResult.count === "number") {
        setLikeCount(Math.max(0, likesResult.count));
      }
      if (!dislikesResult.error && typeof dislikesResult.count === "number") {
        setDislikeCount(Math.max(0, dislikesResult.count));
      }
      if (subRes.ok) {
        setChannelSubCount(Math.max(0, subRes.count));
      }
      if (!videoRowResult.error && videoRowResult.data && typeof videoRowResult.data.views === "number") {
        const dbViews = Math.max(0, Math.floor(Number(videoRowResult.data.views)));
        setVideos(prev => {
          let changed = false;
          const next = prev.map(v => {
            if (v.id === video.id && v.views !== dbViews) {
              changed = true;
              return { ...v, views: dbViews };
            }
            return v;
          });
          if (changed) saveCachedVideos(next);
          return changed ? next : prev;
        });
        setShortsList(prev => prev.map(v => (v.id === video.id && v.views !== dbViews ? { ...v, views: dbViews } : v)));
        setPlaying(prev => (prev && prev.id === video.id && prev.views !== dbViews ? { ...prev, views: dbViews } : prev));
        setCurShort(prev => (prev && prev.id === video.id && prev.views !== dbViews ? { ...prev, views: dbViews } : prev));
      }

      if (!userId) {
        setLiked(false);
        setDisliked(false);
        setSubscribed(false);
        await commentsPromise;
        return;
      }

      const [myLike, subscriptionResult] = await Promise.all([
        supabase.from("likes")
          .select("value")
          .eq("video_id", video.id)
          .eq("user_id", userId)
          .maybeSingle(),

        supabase.from("subscriptions")
          .select("channel_id")
          .eq("user_id", userId)
          .eq("channel_id", video.user_id)
          .maybeSingle()
      ]);

      if (reqId !== videoActionsReqRef.current) return;

      if (!myLike.error) {
        setLiked(myLike.data?.value === 1);
        setDisliked(myLike.data?.value === -1);
      }
      if (!subscriptionResult.error) {
        setSubscribed(!!subscriptionResult.data);
      }
      await commentsPromise;
    } catch (err) {
      if (reqId === videoActionsReqRef.current) {
        console.warn("loadVideoActions error:", err);
      }
      await commentsPromise;
    }
  };

  const captureNavSnapshot = () => {
    navSnapshotStackRef.current.push({
      active,
      selectedChannel,
      showYouTab,
      playing,
      miniPlayer,
      shortsOpen,
      shortsList,
      shortsStart,
      scrollY: typeof window !== "undefined" ? window.scrollY : 0
    });
    // Keep stack bounded
    if (navSnapshotStackRef.current.length > 30) {
      navSnapshotStackRef.current.shift();
    }
  };

  const restoreNavSnapshot = (): boolean => {
    const snap = navSnapshotStackRef.current.pop();
    if (!snap) return false;
    setActive(snap.active);
    setSelectedChannel(snap.selectedChannel);
    setShowYouTab(snap.showYouTab);
    setPlaying(snap.playing);
    setMiniPlayer(snap.miniPlayer);
    setShortsOpen(snap.shortsOpen);
    if (snap.shortsList.length > 0) {
      setShortsList(snap.shortsList);
      setShortsStart(snap.shortsStart);
    }
    setShowComments(false);
    setShowReport(false);
    setMoreVideo(null);
    setCurShort(null);
    window.requestAnimationFrame(() => {
      window.scrollTo(0, snap.scrollY || 0);
    });
    return true;
  };

  const playVideo = async (
    video: Video,
    source?: TrafficSource,
    opts?: { skipHistory?: boolean; queue?: Video[]; keepMini?: boolean }
  ) => {
    if (!opts?.skipHistory && (!playing || playing.id !== video.id || miniPlayer)) {
      captureNavSnapshot();
      pushNavState("video");
    }
    if (playing && playing.id !== video.id) {
      playHistoryIdsRef.current = [playing.id, ...playHistoryIdsRef.current.filter(id => id !== playing.id)].slice(0, 30);
    }
    if (opts?.queue && opts.queue.length > 0) {
      setPlaybackQueue(opts.queue.filter(v => !v.is_short));
    }
    if (isAudioUrl(video.video_url)) {
      setAudioMode(true);
    }
    setPlaying(video);
    if (!opts?.keepMini) setMiniPlayer(false);
    setShortsOpen(false);
    setShowComments(false);
    setShowUpload(false);
    setShowAuth(false);
    setShowPlaylists(false);
    setShowReport(false);
    setSelectedChannel(null);
    setMoreVideo(null);
    setWatchMoreOpen(false);
    resetActions();
    setMessage("");
    if (!opts?.keepMini) {
      scrollAppToTopInstant();
    }

    setAiOpen(false);
    setAiNote("");
    setAiPack(loadAIPack(video.title));

    const hasVideoParam =
      typeof window !== "undefined" &&
      Boolean(new URLSearchParams(window.location.search).get("video"));
    const resolvedSource: TrafficSource =
      source ||
      (search.trim()
        ? "search"
        : hasVideoParam
        ? document.referrer && !document.referrer.includes(window.location.host)
          ? "external"
          : "share"
        : "home");

    trackViewStart(video.id, resolvedSource);
    if (!viewed.current.has(video.id)) {
      viewed.current.add(video.id);
      registerView(video);
    }
    await loadVideoActions(video);
  };

  const openChannel = (v: Pick<Video, "user_id" | "channel_name">) => {
    if (!selectedChannel || selectedChannel.id !== v.user_id) {
      captureNavSnapshot();
      pushNavState("channel");
    }
    setSelectedChannel({ id: v.user_id, name: channelNameOf(v) });
    // Keep playing media alive in the persistent Mini Player when visiting a channel
    if (playing) setMiniPlayer(true);
    setShortsOpen(false);
    setShowComments(false);
    setShowUpload(false);
    setShowAuth(false);
    setShowPlaylists(false);
    setShowReport(false);
    setMoreVideo(null);
    setMessage("");
    window.scrollTo(0, 0);
  };

  const shareAnyVideo = async (v: Video) => {
    const url = window.location.origin + "/?video=" + v.id;
    try {
      if (navigator.share) {
        await navigator.share({ title: v.title, url });
      } else {
        await navigator.clipboard.writeText(url);
        alert("Video link copied!");
      }
    } catch {}
  };

  const openShorts = (start?: Video, source?: Video[]) => {
    const nowMs = Date.now();
    const list = (source || videos).filter(v => {
      if (!v.is_short || hiddenShorts.includes(v.id) || blockedChannels.includes(v.user_id)) return false;
      if (!source) {
        const sMs = v.scheduled_at ? new Date(v.scheduled_at).getTime() : NaN;
        if (Number.isFinite(sMs) && sMs > nowMs) return false;
        if (v.visibility === "private" || v.visibility === "unlisted") return false;
      }
      return true;
    });

    if (list.length === 0) {
      setMessage("अभी कोई Short वीडियो नहीं है। Upload में Short Video चुनकर डालें।");
      setActive("Home");
      return;
    }

    const i = start ? Math.max(0, list.findIndex(v => v.id === start.id)) : 0;

    if (!shortsOpen) {
      captureNavSnapshot();
      pushNavState("short");
    }

    setMessage("");
    setShortsList(list);
    setShortsStart(i);
    setSelectedChannel(null);
    setMoreVideo(null);
    setCurShort(null);
    setPlaying(null);
    setShowUpload(false);
    setShowAuth(false);
    setShowPlaylists(false);
    setShowReport(false);
    setShowComments(false);
    setShortsOpen(true);
  };

  const openVideo = (video: Video, source?: Video[]) => {
    if (video.is_short) openShorts(video, source);
    else playVideo(video, undefined, source && source.length > 0 ? { queue: source } : undefined);
  };

  const closeShorts = () => {
    setShortsOpen(false);
    setShowComments(false);
    setShowReport(false);
    setCurShort(null);
    if (!restoreNavSnapshot()) {
      setActive("Home");
    }
  };

  const onShortActive = (video: Video) => {
    setCurShort(video);
    resetActions();
    loadVideoActions(video);

    if (!viewed.current.has(video.id)) {
      viewed.current.add(video.id);
      registerView(video);
    }
  };

  useEffect(() => {
    userIdRef.current = userId;
    notifySubsSettingRef.current = Boolean(settings.notifySubs);
    loadVideoActionsRef.current = loadVideoActions;
    loadSubsRef.current = loadSubs;
    loadMySubCountRef.current = loadMySubCount;
    loadNotifsRef.current = loadNotifications;
  });

  useEffect(() => {
    const t = shortsOpen ? curShort : playing;
    if (t) loadVideoActions(t);
    if (userId) {
      loadMySubCount(userId);
      void loadSubs();
      void loadNotifications(userId, true);
    } else {
      setMySubCount(0);
      setNotifications([]);
      setUnreadNotifsCount(0);
      setNotifsError("");
      setNotifsNeedsSql(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!supabase || !userId) return;
    const channel = supabase
      .channel(`mivo-notifs-${userId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `recipient_id=eq.${userId}` },
        payload => {
          const row = payload.new as AppNotification | null;
          if (!row?.id) return;
          setNotifications(prev => (prev.some(n => n.id === row.id) ? prev : [row, ...prev].slice(0, 50)));
          if (!row.is_read) {
            setUnreadNotifsCount(n => n + 1);
            if (notifySubsSettingRef.current) {
              void showBrowserNotificationIfPermitted(row);
            }
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "notifications", filter: `recipient_id=eq.${userId}` },
        () => {
          void loadNotifsRef.current?.(userId, true);
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "notifications", filter: `recipient_id=eq.${userId}` },
        () => {
          void loadNotifsRef.current?.(userId, true);
        }
      )
      .subscribe();
    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [userId]);

  const activeWatchVideo = shortsOpen ? curShort : playing;
  activeWatchVideoRef.current = activeWatchVideo;

  useEffect(() => {
    if (!supabase || !activeWatchVideo) return;
    const vid = activeWatchVideo.id;
    const chanId = activeWatchVideo.user_id;

    const channel = supabase
      .channel(`mivo-live-${vid}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "likes", filter: `video_id=eq.${vid}` },
        () => {
          loadVideoActions(activeWatchVideo, true);
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "comments", filter: `video_id=eq.${vid}` },
        () => {
          loadVideoActions(activeWatchVideo, true);
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "subscriptions", filter: `channel_id=eq.${chanId}` },
        () => {
          loadVideoActions(activeWatchVideo, true);
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "videos", filter: `id=eq.${vid}` },
        payload => {
          const updated = payload.new as Partial<Video> | null;
          if (!updated || typeof updated.views !== "number") return;
          const nextViews = Math.max(0, Math.floor(Number(updated.views)));
          setVideos(prev => {
            const next = prev.map(v => (v.id === vid ? { ...v, views: nextViews } : v));
            saveCachedVideos(next);
            return next;
          });
          setShortsList(prev => prev.map(v => v.id === vid ? { ...v, views: nextViews } : v));
          setPlaying(prev => prev && prev.id === vid ? { ...prev, views: nextViews } : prev);
          setCurShort(prev => prev && prev.id === vid ? { ...prev, views: nextViews } : prev);
        }
      )
      .subscribe();

    // Cross-account privacy-safe sync (subscriptions RLS only emits Realtime to row owner)
    const syncCounts = () => {
      if (document.visibilityState === "hidden") return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      const cur = activeWatchVideoRef.current;
      if (cur && cur.id === vid) void loadVideoActionsRef.current?.(cur, true);
    };
    document.addEventListener("visibilitychange", syncCounts);
    const pollId = window.setInterval(syncCounts, 25000);

    return () => {
      document.removeEventListener("visibilitychange", syncCounts);
      window.clearInterval(pollId);
      supabase?.removeChannel(channel);
    };
  }, [activeWatchVideo?.id]);

  const target = () => (shortsOpen ? curShort : playing);

  const setReaction = async (val: 1 | -1) => {
    if (!supabase) return;
    const t = target();
    if (!t || !requireLogin()) return;
    if (reactionBusyRef.current) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setMessage("You are offline. Reconnect to update your reaction.");
      return;
    }

    const current = liked ? 1 : disliked ? -1 : 0;
    reactionBusyRef.current = true;

    try {
      if (current === val) {
        const { error } = await supabase.from("likes")
          .delete()
          .eq("video_id", t.id)
          .eq("user_id", userId);

        if (error) {
          setMessage("Like update error: " + error.message);
          void loadVideoActions(t, true);
          return;
        }

        if (val === 1) {
          setLiked(false);
          setLikeCount(n => Math.max(0, n - 1));
        } else {
          setDisliked(false);
          setDislikeCount(n => Math.max(0, n - 1));
        }
      } else {
        const { error } = await supabase.from("likes").upsert(
          {
            video_id: t.id,
            user_id: userId,
            value: val
          },
          { onConflict: "video_id,user_id" }
        );

        if (error) {
          setMessage("Like update error: " + error.message);
          void loadVideoActions(t, true);
          return;
        }

        if (val === 1) {
          setLiked(true);
          setLikeCount(n => n + 1);
          if (current === -1) {
            setDisliked(false);
            setDislikeCount(n => Math.max(0, n - 1));
          }
        } else {
          setDisliked(true);
          setDislikeCount(n => n + 1);
          if (current === 1) {
            setLiked(false);
            setLikeCount(n => Math.max(0, n - 1));
          }
        }
      }
      await loadVideoActions(t, true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to update reaction.";
      setMessage("Like update error: " + msg);
    } finally {
      reactionBusyRef.current = false;
    }
  };

  const toggleLike = () => setReaction(1);
  const toggleDislike = () => setReaction(-1);

  const openReportFor = (videoOverride?: Video) => {
    const t = videoOverride || target();
    if (!t) return;
    if (!requireLogin()) return;
    setReportTarget(t);
    setReportReason("spam");
    setReportNote("");
    setReportMsg("");
    setReportOk(false);
    setReportBusy(false);
    pushNavState("report");
    setShowReport(true);
  };

  const openReport = () => openReportFor();

  const submitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) {
      setReportOk(false);
      setReportMsg("Supabase कॉन्फ़िगर नहीं है।");
      return;
    }
    const t = reportTarget || target();
    if (!t) {
      setReportOk(false);
      setReportMsg("रिपोर्ट करने के लिए कोई वीडियो चुना नहीं गया है।");
      return;
    }
    if (!requireLogin() || !userId) return;

    const allowedReasons = ["spam", "inappropriate", "harassment", "copyright", "other"];
    const safeReason = allowedReasons.includes(reportReason) ? reportReason : "other";
    const cleanNote = reportNote.trim();
    if (cleanNote.length > 1000) {
      setReportOk(false);
      setReportMsg("अतिरिक्त जानकारी 1000 अक्षरों से ज़्यादा नहीं हो सकती।");
      return;
    }

    setReportBusy(true);
    setReportOk(false);
    setReportMsg("");
    try {
      const { error } = await supabase.from("reports").insert({
        reporter_id: userId,
        video_id: t.id,
        reason: safeReason,
        note: cleanNote || null
      });
      if (error) {
        const lower = (error.message || "").toLowerCase();
        if (
          error.code === "42P01" ||
          error.code === "PGRST205" ||
          lower.includes("could not find the table") ||
          lower.includes("does not exist")
        ) {
          setReportMsg(
            "Report सेवा अभी डेटाबेस में सेटअप नहीं है। कृपया एडमिन से supabase/reports_table.sql चलाने के लिए कहें।"
          );
        } else if (error.code === "42501" || lower.includes("row-level security")) {
          setReportMsg("रिपोर्ट भेजने की अनुमति नहीं मिली। कृपया दोबारा लॉगिन करके प्रयास करें।");
        } else {
          setReportMsg("रिपोर्ट भेजने में त्रुटि: " + error.message);
        }
        return;
      }
      setReportOk(true);
      setReportNote("");
      setReportMsg("आपकी रिपोर्ट सफलतापूर्वक भेज दी गई है। धन्यवाद!");
    } catch (err) {
      setReportMsg(
        "रिपोर्ट भेजने में त्रुटि: " + (err instanceof Error ? err.message : "कृपया बाद में प्रयास करें।")
      );
    } finally {
      setReportBusy(false);
    }
  };

  const addComment = async () => {
    if (!supabase) return;
    const t = target();
    if (!t || !requireLogin()) return;
    const body = commentText.trim();
    if (!body) return;
    if (commentBusyRef.current) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setMessage("You are offline. Your comment is saved in the input box — try again when online.");
      return;
    }

    commentBusyRef.current = true;
    setCommentSubmitting(true);
    try {
      const { error } = await supabase.from("comments").insert({
        video_id: t.id,
        user_id: userId,
        content: body
      });

      if (error) {
        setMessage("Comment error: " + error.message);
        return;
      }

      setCommentText("");
      await loadVideoActions(t, true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to post comment.";
      setMessage("Comment error: " + msg);
    } finally {
      commentBusyRef.current = false;
      setCommentSubmitting(false);
    }
  };

  const deleteComment = async (commentId: string) => {
    if (!supabase || !requireLogin()) return;
    if (commentBusyRef.current) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setMessage("You are offline. Reconnect to delete comments.");
      return;
    }

    commentBusyRef.current = true;
    try {
      const { error } = await supabase.from("comments")
        .delete()
        .eq("id", commentId)
        .eq("user_id", userId);

      if (error) {
        setMessage("Delete comment error: " + error.message);
        return;
      }

      const t = target();
      if (t) await loadVideoActions(t, true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete comment.";
      setMessage("Delete comment error: " + msg);
    } finally {
      commentBusyRef.current = false;
    }
  };

  const shareVideo = async () => {
    const t = target();
    if (!t) return;

    const url = window.location.origin + "/?video=" + t.id;
    trackShare(t.id);

    try {
      if (navigator.share) {
        await navigator.share({
          title: t.title,
          url
        });
      } else {
        await navigator.clipboard.writeText(url);
        setUndoAction(null);
        setMessage("Link copied!");
      }
    } catch (error) {
      console.log(error);
    }
  };

  useEffect(() => {
    const videoEl = playerRef.current;
    const vidId = playing?.id;
    if (!videoEl || !vidId) return;

    let lastTime = videoEl.currentTime || 0;
    const seenBuckets = new Set<number>();

    const onTimeUpdate = () => {
      const cur = videoEl.currentTime || 0;
      const dur = videoEl.duration || 0;
      const delta = cur - lastTime;

      if (delta > 0 && delta < 3) {
        trackWatchTime(vidId, delta);
      } else if (delta > 3) {
        trackSeek(vidId, "forward");
      } else if (delta < -3) {
        trackSeek(vidId, "back");
      }

      if (dur > 0) {
        const roundedDur = Math.round(dur);
        if (roundedDur > 0 && getCachedDuration(vidId) !== roundedDur) {
          saveCachedDuration(vidId, roundedDur);
          void persistDurationToSupabase(vidId, roundedDur);
          setVideos(prev =>
            prev.map(v => (v.id === vidId && !(Number(v.duration || 0) > 0) ? { ...v, duration: roundedDur } : v))
          );
        }
        const b = Math.min(9, Math.max(0, Math.floor((cur / dur) * 10)));
        if (!seenBuckets.has(b)) {
          seenBuckets.add(b);
          trackRetentionBucket(vidId, b);
        }
      }
      lastTime = cur;
    };

    const onPause = () => {
      const dur = videoEl.duration || 0;
      const cur = videoEl.currentTime || 0;
      if (dur > 0 && cur < dur * 0.95) {
        const b = Math.min(9, Math.max(0, Math.floor((cur / dur) * 10)));
        trackDropOff(vidId, b);
      }
    };

    videoEl.addEventListener("timeupdate", onTimeUpdate);
    videoEl.addEventListener("pause", onPause);
    return () => {
      videoEl.removeEventListener("timeupdate", onTimeUpdate);
      videoEl.removeEventListener("pause", onPause);
    };
  }, [playing?.id]);

  const toggleSubscribe = async () => {
    if (!supabase) return;
    const t = target();
    if (!t || !requireLogin()) return;

    if (t.user_id === userId) {
      setMessage("आप अपने चैनल को Subscribe नहीं कर सकते।");
      return;
    }
    if (subBusyRef.current) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setMessage("You are offline. Reconnect to update subscription.");
      return;
    }

    subBusyRef.current = true;
    try {
      if (subscribed) {
        const { error } = await supabase.from("subscriptions")
          .delete()
          .eq("user_id", userId)
          .eq("channel_id", t.user_id);

        if (error) {
          setMessage("Unsubscribe error: " + error.message);
          return;
        }
        setSubscribed(false);
        setSubIds(prev => prev.filter(id => id !== t.user_id));
      } else {
        const { error } = await supabase
          .from("subscriptions")
          .upsert(
            { user_id: userId, channel_id: t.user_id },
            { onConflict: "user_id,channel_id", ignoreDuplicates: true }
          );

        if (
          error &&
          error.code !== "23505" &&
          !error.message.toLowerCase().includes("duplicate")
        ) {
          setMessage("Subscribe error: " + error.message);
          return;
        }
        setSubscribed(true);
        if (!error) {
          trackNewSubscriber(t.id);
        }
        setSubIds(prev => prev.includes(t.user_id) ? prev : [...prev, t.user_id]);
      }
      await loadVideoActions(t, true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Subscription update failed.";
      setMessage("Subscribe error: " + msg);
    } finally {
      subBusyRef.current = false;
    }
  };

  const isQuietPlaylistError = (err: { code?: string; message?: string } | null | undefined): boolean => {
    if (!err) return false;
    const code = (err.code || "").trim();
    const msg = (err.message || "").toLowerCase();
    return (
      code === "42501" ||
      code === "42P01" ||
      code === "PGRST205" ||
      code === "PGRST116" ||
      msg.includes("permission denied") ||
      msg.includes("does not exist") ||
      msg.includes("could not find the table")
    );
  };

  const loadPlaylists = async () => {
    if (!supabase || !requireLogin()) return;

    const { data, error } = await supabase.from("video_playlists")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (error) {
      if (isQuietPlaylistError(error)) {
        console.warn("[playlists] video_playlists unavailable or missing grant:", error.code, error.message);
        setPlaylists([]);
        setActivePlaylistId(null);
        setPlaylistVideoIds([]);
        setShowPlaylists(true);
        return;
      }
      setMessage("Playlists load error: " + error.message);
      return;
    }

    setPlaylists((data || []) as Playlist[]);
    setActivePlaylistId(null);
    setPlaylistVideoIds([]);
    setShowPlaylists(true);
  };

  const openPlaylist = async (playlistId: string) => {
    if (!supabase || !requireLogin()) return;
    setActivePlaylistId(playlistId);
    setPlaylistBusy(true);
    try {
      const { data, error } = await supabase.from("playlist_videos")
        .select("video_id")
        .eq("playlist_id", playlistId);
      if (error) {
        if (isQuietPlaylistError(error)) {
          console.warn("[playlists] playlist_videos unavailable or missing grant:", error.code, error.message);
        } else {
          setMessage("Playlist videos load error: " + error.message);
        }
        setPlaylistVideoIds([]);
      } else {
        setPlaylistVideoIds((data || []).map((r: { video_id: string }) => r.video_id));
      }
    } finally {
      setPlaylistBusy(false);
    }
  };

  const removeFromPlaylist = async (playlistId: string, videoId: string) => {
    if (!supabase || !requireLogin()) return;
    const { error } = await supabase.from("playlist_videos")
      .delete()
      .eq("playlist_id", playlistId)
      .eq("video_id", videoId);
    if (error) {
      setMessage("Remove error: " + error.message);
      return;
    }
    setPlaylistVideoIds(prev => prev.filter(id => id !== videoId));
    setMessage("Video playlist से हटा दिया गया।");
  };

  const deletePlaylist = async (playlistId: string) => {
    if (!supabase || !requireLogin()) return;
    if (!window.confirm("क्या आप यह playlist हटाना चाहते हैं?")) return;
    const { error } = await supabase.from("video_playlists")
      .delete()
      .eq("id", playlistId)
      .eq("user_id", userId);
    if (error) {
      setMessage("Playlist delete error: " + error.message);
      return;
    }
    setPlaylists(prev => prev.filter(p => p.id !== playlistId));
    if (activePlaylistId === playlistId) {
      setActivePlaylistId(null);
      setPlaylistVideoIds([]);
    }
    setMessage("Playlist हटा दी गई।");
  };

  const createPlaylist = async () => {
    if (!supabase || !requireLogin()) return;
    if (!playlistName.trim()) return;

    const { error } = await supabase.from("video_playlists").insert({
      user_id: userId,
      name: playlistName.trim()
    });

    if (error) {
      setMessage("Playlist create error: " + error.message);
      return;
    }

    setPlaylistName("");
    await loadPlaylists();
  };

  const saveToPlaylist = async (playlistId: string) => {
    if (!supabase) return;
    const t = target();
    if (!t) return;

    const { error } = await supabase.from("playlist_videos").insert({
      playlist_id: playlistId,
      video_id: t.id
    });

    if (error) {
      setMessage("Save to playlist error: " + error.message);
      return;
    }

    setShowPlaylists(false);
    setMessage("Video playlist में सेव हो गया।");
  };

  const deleteVideo = (video: Video) => {
    if (!supabase || !requireLogin()) return;
    if (video.user_id !== userId) {
      setMessage("केवल वीडियो का मालिक ही अपना वीडियो Delete कर सकता है।");
      return;
    }
    setDeleteError("");
    setDeleteBusy(false);
    setDeleteTarget(video);
  };

  const confirmDeleteVideo = async () => {
    if (!supabase || !deleteTarget || deleteBusy) return;
    if (!userId) {
      setDeleteError("आपका login session समाप्त हो गया है। कृपया दोबारा लॉगिन करें।");
      return;
    }
    const targetVideo = deleteTarget;
    if (targetVideo.user_id !== userId) {
      setDeleteError("केवल वीडियो का मालिक ही अपना वीडियो Delete कर सकता है।");
      return;
    }

    setDeleteBusy(true);
    setDeleteError("");

    const result = await deleteVideoFromSupabase(supabase, targetVideo, userId);

    setDeleteBusy(false);

    if (!result.dbDeleted) {
      setDeleteError(result.error || "वीडियो Delete नहीं हो सकी। कृपया दोबारा प्रयास करें।");
      return;
    }

    // Remove video immediately from all React state lists AND persisted localStorage caches
    setVideos(prev => {
      const next = prev.filter(v => v.id !== targetVideo.id);
      saveCachedVideos(next);
      return next;
    });
    setShortsList(prev => prev.filter(v => v.id !== targetVideo.id));
    setPlaybackQueue(prev => prev.filter(v => v.id !== targetVideo.id));
    setPlaylistVideoIds(prev => prev.filter(id => id !== targetVideo.id));
    playHistoryIdsRef.current = playHistoryIdsRef.current.filter(id => id !== targetVideo.id);

    setHistory(prev => {
      const next = prev.filter(id => id !== targetVideo.id);
      try {
        localStorage.setItem("mivo_history", JSON.stringify(next));
      } catch {}
      return next;
    });
    setWatchLater(prev => {
      const next = prev.filter(id => id !== targetVideo.id);
      try {
        localStorage.setItem("mivo_watch_later", JSON.stringify(next));
      } catch {}
      return next;
    });

    const lastState = loadLastPlaybackState();
    if (lastState && lastState.videoId === targetVideo.id) {
      clearLastPlaybackState();
    }

    if (playing?.id === targetVideo.id) {
      setPlaying(null);
      setMiniPlayer(false);
    }
    if (shortsOpen && curShort?.id === targetVideo.id) {
      closeShorts();
    }

    setDeleteTarget(null);
    setDeleteError("");

    if (result.storageError) {
      const warnMsg = `वीडियो Database और लिस्ट से हट गई, लेकिन Storage फ़ाइल हटाने में समस्या आई: ${result.storageError}`;
      setMessage(warnMsg);
      setDeleteNotice({ text: warnMsg, kind: "warn" });
    } else {
      const okMsg = "वीडियो और संबंधित फ़ाइलें सफलतापूर्वक Delete हो गईं।";
      setMessage(okMsg);
      setDeleteNotice({ text: okMsg, kind: "ok" });
      window.setTimeout(() => {
        setDeleteNotice(prev => (prev && prev.text === okMsg ? null : prev));
      }, 3500);
    }
  };

  const loadSubs = async () => {
    if (!supabase || !userId) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const { data, error } = await supabase.from("subscriptions")
      .select("channel_id")
      .eq("user_id", userId);
    if (error) return;
    const ids = Array.from(
      new Set(
        (data || [])
          .map((r: { channel_id: string }) => r.channel_id)
          .filter((cid: string) => Boolean(cid) && cid !== userId)
      )
    );
    setSubIds(ids);
    if (ids.length === 0) {
      setSubChannelCounts({});
      setSubFilterChannelId(null);
      return;
    }
    setSubFilterChannelId(prev => (prev && ids.includes(prev) ? prev : null));
    const batch = await fetchChannelSubCountsBatch(ids);
    if (batch.ok) {
      setSubChannelCounts(prev => {
        const next: Record<string, number> = {};
        for (const cid of ids) {
          if (typeof batch.counts[cid] === "number") next[cid] = batch.counts[cid];
          else if (typeof prev[cid] === "number") next[cid] = prev[cid];
        }
        return next;
      });
    }
  };

  popStateHandlerRef.current = () => {
    // 1) Info modal inside MIVO Studio • Earn closes first
    if (closeEarnInfoRef.current?.()) {
      return;
    }
    // 2) Active sheets/modals in LIFO priority order
    if (editProfileOpen) { setEditProfileOpen(false); return; }
    if (showVoiceSearch) { setShowVoiceSearch(false); return; }
    if (showReport) { setShowReport(false); return; }
    if (analyticsVideo) { setAnalyticsVideo(null); return; }
    if (moreVideo) { setMoreVideo(null); return; }
    if (showComments) { setShowComments(false); return; }
    if (showShortsStudio) { setShowShortsStudio(false); return; }
    if (showCreateSheet) { setShowCreateSheet(false); return; }
    if (showPostComposer) { setShowPostComposer(false); return; }
    if (showAccountSwitcher) { setShowAccountSwitcher(false); return; }
    if (showMonetization) { setShowMonetization(false); return; }
    if (showSettings) { setShowSettings(false); return; }
    if (showUpload) { setShowUpload(false); return; }
    if (showAuth) { setShowAuth(false); return; }
    if (showPlaylists) { setShowPlaylists(false); return; }
    if (showNotifs) { setShowNotifs(false); return; }
    if (showSearch) { setShowSearch(false); return; }
    if (mobileDrawerOpen) { setMobileDrawerOpen(false); return; }
    if (ownerDashOpen && !isOwnerDashboardPath(window.location.pathname)) {
      setOwnerDashOpen(false);
      return;
    }

    // 3) Full-screen players / creator channel / profile tab: restore exact previous screen
    if (shortsOpen || (playing && !miniPlayer) || selectedChannel || showYouTab) {
      if (restoreNavSnapshot()) {
        setInfoPage(getInfoPageFromPath(window.location.pathname));
        setOwnerDashOpen(isOwnerDashboardPath(window.location.pathname) && isOwnerEmail(userEmail));
        return;
      }
      setShortsOpen(false);
      setCurShort(null);
      setPlaying(null);
      setMiniPlayer(false);
      setSelectedChannel(null);
      setShowYouTab(false);
      setActive("Home");
    }

    // 4) Sync URL-backed info pages and owner dashboard
    setInfoPage(getInfoPageFromPath(window.location.pathname));
    setOwnerDashOpen(isOwnerDashboardPath(window.location.pathname) && isOwnerEmail(userEmail));
  };

  const openOwnerDashboard = () => {
    if (!userId || !isOwnerEmail(userEmail)) {
      setOwnerDashOpen(false);
      if (isOwnerDashboardPath(window.location.pathname)) {
        try { window.history.replaceState({}, "", "/"); } catch {}
      }
      setActive("Home");
      return;
    }
    captureNavSnapshot();
    if (playing) setMiniPlayer(true);
    setShortsOpen(false);
    setShowUpload(false);
    setShowAuth(false);
    setShowPlaylists(false);
    setShowYouTab(false);
    setShowSettings(false);
    setShowMonetization(false);
    setSelectedChannel(null);
    setInfoPage(null);
    setMobileDrawerOpen(false);
    setShowSearch(false);
    setShowNotifs(false);
    setOwnerDashOpen(true);
    if (!isOwnerDashboardPath(window.location.pathname)) {
      window.history.pushState({}, "", OWNER_DASHBOARD_PATH);
    }
    window.scrollTo(0, 0);
  };

  const closeOwnerDashboard = () => {
    setOwnerDashOpen(false);
    if (isOwnerDashboardPath(window.location.pathname)) {
      window.history.replaceState({}, "", "/");
    }
    if (!restoreNavSnapshot()) {
      setActive("Home");
    }
  };

  const go = (tab: string) => {
    const prevShowYouTab = showYouTab;
    if (tab === "Your Channel" && userId && !prevShowYouTab) {
      captureNavSnapshot();
      pushNavState("profile");
    }
    setActive(tab);
    if (tab === "Shorts") {
      setPlaying(null);
      setMiniPlayer(false);
    } else if (playing) {
      setMiniPlayer(true);
    }
    setShortsOpen(false);
    setShowComments(false);
    setShowUpload(false);
    setShowAuth(false);
    setShowPlaylists(false);
    setShowNotifs(false);
    setShowYouTab(false);
    setShowSettings(false);
    setOwnerDashOpen(false);
    setMobileDrawerOpen(false);
    setInfoPage(null);
    if (tab !== "Subscriptions") {
      setSubFilterChannelId(null);
    }
    if (getInfoPageFromPath(window.location.pathname) || isOwnerDashboardPath(window.location.pathname)) {
      window.history.pushState({}, "", "/");
    }
    setSelectedChannel(null);
    setMoreVideo(null);
    setMessage("");

    if (tab === "Shorts") {
      openShorts();
      return;
    }

    if (tab === "Your Channel" || tab === "Playlists" ||
        tab === "Subscriptions") {
      if (!requireLogin()) return;
    }

    if (tab === "Your Channel" && userId) {
      setShowYouTab(true);
      loadMySubCount(userId);
      return;
    }

    if (tab === "Playlists") loadPlaylists();
    if (tab === "Subscriptions") loadSubs();
    if (tab === "Your Channel" && userId) loadMySubCount(userId);
  };

  const pickTab = (t: string) => {
    go("Home");
    setCategory(t);
  };

  const profileInfoOf = (uid: string, fallbackName?: string | null) => {
    const p = profilesMap[uid];
    const isMe = Boolean(userId && uid === userId);
    const uname = (isMe ? userUsername : "") || p?.username?.trim() || "";
    const safeUname = uname && !uname.includes("@") ? uname.replace(/^@+/, "") : "";
    const name =
      (isMe ? userDisplayName.trim() : "") ||
      p?.full_name?.trim() ||
      fallbackName?.trim() ||
      safeUname ||
      (isMe && userEmail ? userEmail.split("@")[0] : "") ||
      handleOf(uid);
    const handle = safeUname ? `@${safeUname}` : handleOf(uid);
    const avatarUrl = (isMe ? userAvatarUrl.trim() : "") || p?.avatar_url?.trim() || "";
    const about = (isMe ? userAbout : "") || p?.about?.trim() || "";
    const bannerUrl = (isMe ? userBannerUrl : "") || p?.banner_url?.trim() || "";
    const websiteUrl = (isMe ? userWebsiteUrl : "") || p?.website_url?.trim() || "";
    const socialLinks = (isMe ? userSocialLinks : undefined) || p?.social_links || undefined;
    return { name, handle, avatarUrl, about, bannerUrl, websiteUrl, socialLinks };
  };

  const tabSelected = (t: string) =>
    active === "Home" && category === t;

  const searchQuery = search.trim().toLowerCase();

  const filteredVideos = videos.filter(video => {
    const matchesTab =
      active === "Your Channel" ? video.user_id === userId :
      active === "History" ? history.includes(video.id) :
      active === "Subscriptions"
        ? subIds.includes(video.user_id) && (!subFilterChannelId || video.user_id === subFilterChannelId)
        :
      active === "Live" || active === "Series" ? false :
      true;

    const scheduledMs = video.scheduled_at ? new Date(video.scheduled_at).getTime() : NaN;
    const isFutureScheduled =
      Number.isFinite(scheduledMs) && scheduledMs > Date.now();
    const isUserDismissed =
      (active === "Home" || active === "Explore" || active === "Subscriptions") && (
        (video.is_short ? hiddenShorts.includes(video.id) : hiddenVideos.includes(video.id)) ||
        blockedChannels.includes(video.user_id)
      );
    const isHiddenFromFeed =
      isUserDismissed ||
      ((video.visibility === "private" || video.visibility === "unlisted" || isFutureScheduled) &&
        active !== "History" &&
        active !== "Watch Later" &&
        active !== "Liked");

    const matchesSearch = !searchQuery || (
      (video.title || "").toLowerCase().includes(searchQuery) ||
      (video.category || "").toLowerCase().includes(searchQuery) ||
      (video.channel_name || "").toLowerCase().includes(searchQuery) ||
      (video.description || "").toLowerCase().includes(searchQuery)
    );

    const matchesCategory =
      category === "All" || category === "Trending" ||
      (video.category || "").trim().toLowerCase() === category.toLowerCase();

    return matchesTab && !isHiddenFromFeed && matchesSearch && matchesCategory;
  });

  const myVideos = userId ? videos.filter(v => v.user_id === userId) : [];
  const myTotalViews = myVideos.reduce((sum, v) => sum + Number(v.views || 0), 0);
  const myMissingThumbCount = userId
    ? myVideos.filter(
        v =>
          Boolean(v.video_url) &&
          !extractYouTubeVideoId(v.video_url) &&
          !v.thumbnail_url &&
          !(/^https?:\/\//i.test(getHealedThumbnailUrl(v.id) || ""))
      ).length
    : 0;

  useEffect(() => {
    setActiveThumbnailUserId(userId || null);
  }, [userId]);

  useEffect(() => {
    return subscribeAnyThumbnailHealed((videoId, url) => {
      if (!/^https?:\/\//i.test(url)) return;
      setVideos(prev =>
        prev.map(v => (v.id === videoId && !v.thumbnail_url ? { ...v, thumbnail_url: url } : v))
      );
    });
  }, []);

  const handleBackfillThumbnails = async (
    onProgress: (done: number, total: number, healed: number) => void
  ) => {
    if (!userId) return { total: 0, healed: 0, failed: 0 };
    const res = await backfillMissingThumbnails(videos, userId, onProgress);
    if (res.healed > 0) {
      await loadVideos();
    }
    return res;
  };

  const feedVideos = category === "Trending"
    ? [...filteredVideos].sort((a, b) => (b.views || 0) - (a.views || 0))
    : filteredVideos;

  const showFeed = (!playing || miniPlayer) && !selectedChannel && !showAuth && !showUpload &&
    !showPlaylists && !shortsOpen && !showYouTab && !showSettings && !infoPage && !ownerDashOpen;

  const isHome = active === "Home" || active === "Explore";
  const longs = feedVideos.filter(v => !v.is_short);
  const shortsF = feedVideos.filter(v => v.is_short);

  const isPublishedPublic = (v: Video) => {
    const ms = v.scheduled_at ? new Date(v.scheduled_at).getTime() : NaN;
    if (Number.isFinite(ms) && ms > Date.now()) return false;
    return v.visibility !== "private" && v.visibility !== "unlisted";
  };

  const relatedVideos = playing
    ? videos.filter(v => v.id !== playing.id && !v.is_short && isPublishedPublic(v))
    : [];

  const activeQueue = playing
    ? (playbackQueue.length > 0 && playbackQueue.some(v => v.id === playing.id)
        ? playbackQueue
        : [playing, ...relatedVideos])
    : [];
  const activeQueueIndex = playing ? activeQueue.findIndex(v => v.id === playing.id) : -1;
  const hasNextTrack =
    activeQueue.length > 1 || (activeQueue.length === 1 && repeatMode === "all");
  const hasPrevTrack =
    activeQueue.length > 1 || playHistoryIdsRef.current.length > 0 || repeatMode === "all";

  const nextPreloadCandidate =
    playing && hasNextTrack && repeatMode !== "one"
      ? (() => {
          const ni = getNextQueueIndex(activeQueue.length, activeQueueIndex, repeatMode, shuffle);
          const cand = ni >= 0 ? activeQueue[ni] : null;
          if (!cand || cand.id === playing.id || extractYouTubeVideoId(cand.video_url)) return null;
          return cand;
        })()
      : null;
  const nextPreloadVideoUrl = useResolvedMediaUrl(nextPreloadCandidate?.video_url || "");

  const playNextTrack = (fromEnded = false) => {
    if (!playing || activeQueue.length === 0) return;
    if (fromEnded && repeatMode === "off" && !autoplayNext) return;
    const nextIdx = getNextQueueIndex(activeQueue.length, activeQueueIndex, repeatMode, shuffle);
    if (nextIdx < 0) return;
    const nextTrack = activeQueue[nextIdx];
    if (!nextTrack) return;
    void playVideo(nextTrack, undefined, {
      skipHistory: true,
      keepMini: miniPlayer
    });
  };

  const playPrevTrack = () => {
    if (!playing || activeQueue.length === 0) return;
    // Prefer real previously played track (great when Shuffle is enabled)
    while (playHistoryIdsRef.current.length > 0) {
      const prevId = playHistoryIdsRef.current.shift();
      const found = videos.find(v => v.id === prevId && !v.is_short);
      if (found && found.id !== playing.id) {
        void playVideo(found, undefined, { skipHistory: true, keepMini: miniPlayer });
        return;
      }
    }
    const prevIdx = getPrevQueueIndex(activeQueue.length, activeQueueIndex, repeatMode);
    if (prevIdx >= 0 && activeQueue[prevIdx]) {
      void playVideo(activeQueue[prevIdx], undefined, { skipHistory: true, keepMini: miniPlayer });
    }
  };

  const getShortsSlice = (shelfIdx: number, maxCount = 6) => {
    if (!shortsF.length) return [];
    if (shortsF.length <= maxCount) return shortsF;
    const start = (shelfIdx * 3) % shortsF.length;
    const out: Video[] = [];
    for (let k = 0; k < maxCount; k++) {
      out.push(shortsF[(start + k) % shortsF.length]);
    }
    return out;
  };

  const rows: React.ReactNode[] = [];
  if (isHome) {
    let shelfIdx = 0;
    let postIdx = 0;
    let insertedInitialShelf = false;
    const showMixedPosts = feedPosts.length > 0 && !searchQuery && category === "All";

    if (longs.length === 0 && shortsF.length > 0) {
      rows.push(
        <Shelf
          key="shelf-home-only"
          shorts={getShortsSlice(0, 8)}
          title="MIVO Shorts"
          onOpen={x => openShorts(x)}
          onViewAll={() => openShorts()}
          onMore={x => setMoreVideo(x)}
        />
      );
    } else {
      longs.forEach((v, i) => {
        rows.push(
          <FeedCard
            key={v.id}
            video={v}
            eager={i < 3}
            onOpen={x => openVideo(x)}
            onChannel={x => openChannel(x)}
            displayName={profileInfoOf(v.user_id, v.channel_name).name}
            avatarUrl={profileInfoOf(v.user_id, v.channel_name).avatarUrl}
            onMore={x => setMoreVideo(x)}
            onAnalytics={userId && v.user_id === userId ? x => setAnalyticsVideo(x) : undefined}
          />
        );

        // First 2 long videos -> MIVO Shorts Shelf
        if (i === 1 && shortsF.length > 0) {
          insertedInitialShelf = true;
          rows.push(
            <Shelf
              key={`shelf-home-${shelfIdx}`}
              shorts={getShortsSlice(shelfIdx)}
              title="MIVO Shorts"
              onOpen={x => openShorts(x)}
              onViewAll={() => openShorts()}
              onMore={x => setMoreVideo(x)}
            />
          );
          shelfIdx++;
        } else if (i > 1) {
          const afterFirstShelf = i - 1;
          // After next 2–3 long videos, show a Community Post card if posts exist
          if (showMixedPosts && afterFirstShelf % 3 === 0 && postIdx < feedPosts.length) {
            const post = feedPosts[postIdx];
            const creator = profileInfoOf(post.user_id, null);
            rows.push(
              <HomeCommunityPostCard
                key={`post-home-${post.id}`}
                post={post}
                creatorName={creator.name}
                avatarUrl={creator.avatarUrl || undefined}
                onOpenChannel={() => {
                  openChannel({ user_id: post.user_id, channel_name: creator.name });
                }}
              />
            );
            postIdx++;
          }
          // Repeat MIVO Shorts shelf every 4 long videos down the feed
          if (shortsF.length > 0 && afterFirstShelf % 4 === 0) {
            rows.push(
              <Shelf
                key={`shelf-home-${shelfIdx}`}
                shorts={getShortsSlice(shelfIdx)}
                title="MIVO Shorts"
                onOpen={x => openShorts(x)}
                onViewAll={() => openShorts()}
                onMore={x => setMoreVideo(x)}
              />
            );
            shelfIdx++;
          }
        }
      });

      // If there were only 1 long video, still show the MIVO Shorts shelf
      if (!insertedInitialShelf && shortsF.length > 0) {
        rows.push(
          <Shelf
            key="shelf-home-fallback"
            shorts={getShortsSlice(0)}
            title="MIVO Shorts"
            onOpen={x => openShorts(x)}
            onViewAll={() => openShorts()}
            onMore={x => setMoreVideo(x)}
          />
        );
      }

      // If there are few long videos (1–4) and community posts exist, show the latest post card too
      if (showMixedPosts && postIdx === 0 && feedPosts.length > 0) {
        const post = feedPosts[0];
        const creator = profileInfoOf(post.user_id, null);
        rows.push(
          <HomeCommunityPostCard
            key={`post-home-${post.id}`}
            post={post}
            creatorName={creator.name}
            avatarUrl={creator.avatarUrl || undefined}
            onOpenChannel={() => {
              openChannel({ user_id: post.user_id, channel_name: creator.name });
            }}
          />
        );
      }
    }
  } else if (active === "Subscriptions") {
    if (shortsF.length > 0) {
      rows.push(
        <Shelf
          key="shelf-subs-shorts"
          shorts={shortsF}
          title={subFilterChannelId ? `${profileInfoOf(subFilterChannelId).name} Shorts` : "Shorts from subscriptions"}
          onOpen={x => openShorts(x, shortsF)}
          onViewAll={() => openShorts(shortsF[0], shortsF)}
          onMore={x => openMoreVideo(x)}
        />
      );
    }
    longs.forEach((v, i) => {
      rows.push(
        <FeedCard
          key={v.id}
          video={v}
          eager={i < 3}
          onOpen={x => openVideo(x)}
          onChannel={x => openChannel(x)}
          displayName={profileInfoOf(v.user_id, v.channel_name).name}
          avatarUrl={profileInfoOf(v.user_id, v.channel_name).avatarUrl}
          onMore={x => openMoreVideo(x)}
          onAnalytics={userId && v.user_id === userId ? x => openAnalyticsModal(x) : undefined}
        />
      );
    });
  } else {
    filteredVideos.forEach((v, i) => {
      rows.push(
        <FeedCard
          key={v.id}
          video={v}
          eager={i < 3}
          onOpen={x => openVideo(x)}
          onChannel={x => openChannel(x)}
          displayName={profileInfoOf(v.user_id, v.channel_name).name}
          avatarUrl={profileInfoOf(v.user_id, v.channel_name).avatarUrl}
          onMore={x => openMoreVideo(x)}
          onAnalytics={userId && v.user_id === userId ? x => openAnalyticsModal(x) : undefined}
        />
      );
    });
  }

  const curShortProfile = curShort ? profileInfoOf(curShort.user_id, curShort.channel_name) : null;
  const shortUI: ShortUI = {
    liked,
    likeCount,
    disliked,
    dislikeCount,
    commentCount: Math.max(commentCount, comments.length),
    subscribed,
    isMine: !!curShort && curShort.user_id === userId,
    userId,
    creatorName: curShortProfile?.name,
    creatorHandle: curShortProfile?.handle,
    creatorAvatarUrl: curShortProfile?.avatarUrl || undefined,
    channelSubCount: curShort ? channelSubCount : undefined
  };

  const shortActions: ShortActions = {
    onLike: toggleLike,
    onDislike: toggleDislike,
    onComment: openComments,
    onSave: () => {
      if (curShort) toggleWatchLater(curShort.id);
    },
    onShare: shareVideo,
    onReport: openReport,
    onSub: toggleSubscribe,
    onDelete: () => { if (curShort) deleteVideo(curShort); },
    onChannel: v => openChannel(v),
    onMenu: () => {},
    onNotInterested: hideShort,
    onBlockChannel: blockChannelShorts
  };

  if (!supabase) {
    return (
      <div style={{
        minHeight: "100vh", background: "#FAF8FF", color: "#0F0F0F",
        display: "grid", placeItems: "center", padding: 24,
        fontFamily: "Roboto,Arial,sans-serif"
      }}>
        <div style={{
          maxWidth: 520, background: "#FFFFFF", border: "1px solid #E9D5FF", padding: 24,
          borderRadius: 14, boxShadow: "0 8px 24px rgba(109,40,217,0.1)"
        }}>
          <h2 style={{ color: "#6D28D9", marginTop: 0 }}>MIVO Setup अधूरा है</h2>
          <p style={{ color: "#374151", lineHeight: 1.6 }}>
            <code>VITE_SUPABASE_URL</code> और <code>VITE_SUPABASE_ANON_KEY</code>{" "}
            environment variables सेट नहीं हैं या गलत हैं। कृपया Vercel या लोकल <code>.env.local</code>{" "}
            में इन्हें जोड़कर ऐप को दोबारा चालू करें।
          </p>
          {supabaseConfigError && (
            <p style={{ color: "#f87171", fontSize: 13, marginTop: 10 }}>
              Error: {supabaseConfigError}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={playing ? "is-watching" : ""}
      style={{
        minHeight: "100dvh",
        paddingTop: "env(safe-area-inset-top, 0px)",
        background: "#ffffff",
        color: "#0f0f0f",
        fontFamily: "Roboto,Arial,sans-serif"
      }}
    >
      {/* Crisp opaque soft-lavender safe-area status bar cover so dark system icons stay crystal clear */}
      <div
        aria-hidden="true"
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          height: "env(safe-area-inset-top, 0px)",
          background: "#FAF8FF",
          zIndex: 60,
          pointerEvents: "none"
        }}
      />
      <style>{`
        *, *::before, *::after { box-sizing: border-box; }
        html {
          width: 100%;
          max-width: 100%;
          overflow-x: hidden;
          overflow-y: auto;
          position: relative;
          overscroll-behavior-x: none;
          -webkit-overflow-scrolling: touch;
          -webkit-text-size-adjust: 100%;
          text-size-adjust: 100%;
          touch-action: manipulation;
          margin: 0;
          padding: 0;
          background: #ffffff;
          color: #0f0f0f;
        }
        body {
          width: 100%;
          max-width: 100%;
          overflow-x: hidden;
          overflow-y: visible;
          position: relative;
          overscroll-behavior-x: none;
          -webkit-overflow-scrolling: touch;
          -webkit-text-size-adjust: 100%;
          text-size-adjust: 100%;
          touch-action: manipulation;
          margin: 0;
          padding: 0;
          background: #ffffff;
          color: #0f0f0f;
        }
        #root {
          width: 100%;
          max-width: 100%;
          min-height: 100dvh;
          height: auto;
          overflow-x: hidden;
          overflow-y: visible;
          position: relative;
          overscroll-behavior-x: none;
          margin: 0;
          padding: 0;
          background: #ffffff;
          color: #0f0f0f;
        }
        button { cursor: pointer; font-family: inherit; }
        .mivo-header {
          position:sticky;
          top:env(safe-area-inset-top, 0px);
          left:0; right:0; z-index:25;
          width:100%; max-width:100vw;
          height:56px;
          min-height:56px;
          background:#0F0F13;
          padding:0 12px;
          border-bottom:1px solid #272727;
          display:flex; align-items:center;
          justify-content:space-between; gap:10px;
          overflow:hidden;
        }
        .mivo-header-left {
          display:flex; align-items:center; gap:8px; min-width:0;
        }
        .mivo-logo {
          font-size:22px; font-weight:800; color:#a78bfa;
          cursor:pointer; letter-spacing:0.4px; white-space:nowrap;
        }
        .mivo-menu-btn { display:flex; }
        .mivo-searchbar {
          position:sticky; left:0; right:0;
          width:100%; max-width:100vw;
          top:calc(56px + env(safe-area-inset-top, 0px));
          z-index:24;
          background:#0f0f0f; padding:8px 12px;
          border-bottom:1px solid #272727;
          display:flex; align-items:center; gap:8px;
          overflow:hidden;
        }
        .layout {
          display:flex;
          min-height:calc(100dvh - 56px);
          height:auto;
          width:100%;
          max-width:100vw;
          overflow-x:clip;
          overflow-y:visible;
        }
        .side {
          position:sticky; top:calc(56px + env(safe-area-inset-top, 0px));
          height:calc(100vh - 56px - env(safe-area-inset-top, 0px));
          overflow-y:auto;
          width:220px; flex:none; padding:10px 8px;
          background:#0f0f0f;
          border-right:1px solid #252525;
          transition:width 0.18s ease;
          scrollbar-width:none;
        }
        .side::-webkit-scrollbar { display:none; }
        .side.collapsed { width:72px; padding:10px 6px; }
        .side button {
          display:flex; align-items:center; gap:14px;
          width:100%; text-align:left;
          padding:11px 12px; margin:2px 0;
          border:0; border-radius:10px;
          background:transparent; color:#ddd;
          font-size:14px; white-space:nowrap;
          overflow:hidden;
        }
        .side button:hover { background:#1f1f1f; color:#fff; }
        .side button.selected { background:#272727; color:#a78bfa; font-weight:600; }
        .side.collapsed button {
          flex-direction:column; justify-content:center;
          gap:4px; padding:10px 4px; font-size:10px; text-align:center;
        }
        .side.collapsed .side-label {
          max-width:100%; overflow:hidden; text-overflow:ellipsis;
        }
        .main {
          flex:1; min-width:0; width:100%; max-width:100%;
          height:auto; min-height:100dvh;
          overflow-x:clip; overflow-y:visible;
          padding:0 0 110px;
        }
        .pad { padding:16px; }
        .topicon {
          background:none; border:0; color:#fff;
          width:40px; height:40px; border-radius:50%;
          display:flex; align-items:center; justify-content:center;
          flex:none;
        }
        .topicon:hover { background:#272727; }
        .tabs {
          position:sticky; left:0; right:0;
          width:100%; max-width:100vw;
          height:48px; min-height:48px; max-height:48px;
          top:calc(56px + env(safe-area-inset-top, 0px));
          z-index:20;
          background:#0F0F13; display:flex; align-items:center; gap:8px;
          overflow-x:auto; padding:0 12px;
          margin:0;
          scrollbar-width:none; border-bottom:1px solid #222;
        }
        .tabs.tabs-below-search {
          top:calc(112px + env(safe-area-inset-top, 0px));
        }
        .tabs::-webkit-scrollbar { display:none; }
        .tabs button {
          background:#272727; border:0; color:#eee;
          font-size:13px; font-weight:600;
          padding:7px 14px; white-space:nowrap;
          border-radius:17px; border:1px solid #3a3a3a;
          flex:none;
        }
        .tabs button.pluspill {
          background:#8b5cf6; border-color:#8b5cf6; color:#fff;
        }
        .tabs button.on { background:#fff; color:#000; border-color:#fff; }
        .feed {
          display:grid;
          width:100%; max-width:100%; min-width:0;
          grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr));
          gap:24px 16px; padding:20px 16px 24px;
          overflow:hidden;
        }
        .shelf {
          grid-column:1/-1;
          width:100%; max-width:100%; min-width:0;
          margin:4px 0 8px; padding:0;
          overflow:hidden;
        }
        .shelfhead {
          display:flex; align-items:center; justify-content:space-between;
          padding:4px 2px 12px;
        }
        .shelfhead-title {
          display:flex; align-items:center; gap:8px;
          font-size:18px; font-weight:700;
        }
        .shelfhead-btn {
          background:#272727; color:#e4e4e7; border:1px solid #3a3a3a;
          border-radius:16px; padding:5px 12px; font-size:12px; font-weight:600;
        }
        .shelfhead-btn:hover { background:#333; color:#fff; }
        .shelfgrid {
          display:flex;
          width:100%; max-width:100%; min-width:0;
          overflow-x:auto;
          gap:10px;
          padding-bottom:2px;
          scroll-snap-type:x proximity;
          -webkit-overflow-scrolling:touch;
          scrollbar-width:none;
        }
        .shelfgrid::-webkit-scrollbar { display:none; }
        .shelfcard {
          position:relative;
          flex:0 0 148px;
          width:148px;
          min-height:0;
          aspect-ratio:9/16;
          border-radius:12px;
          overflow:hidden;
          background:#18181f;
          cursor:pointer;
          scroll-snap-align:start;
        }
        @media(min-width:769px) {
          .shelfgrid { gap:12px; }
          .shelfcard { flex:0 0 172px; width:172px; }
        }
        .shelfcard video,
        .shelfcard img {
          position:absolute; inset:0;
          width:100%; height:100%; object-fit:cover; display:block;
        }
        .shelftitle {
          position:absolute; left:0; right:0; bottom:0;
          padding:44px 10px 10px;
          background:linear-gradient(transparent,rgba(0,0,0,.92));
          color:#ffffff;
          pointer-events:none;
        }
        .shelftitle-text {
          font-size:13px; font-weight:600; line-height:1.3;
          color:#ffffff !important;
          text-shadow:0 1px 2px rgba(0,0,0,0.55);
          max-height:2.6em;
          display:-webkit-box; -webkit-line-clamp:2;
          -webkit-box-orient:vertical; overflow:hidden;
          text-overflow:ellipsis; word-break:break-word;
        }
        .shelftitle-views {
          font-size:11px; color:#e4e4e7 !important; margin-top:3px;
          text-shadow:0 1px 2px rgba(0,0,0,0.45);
        }
        .feedcard { min-width:0; width:100%; max-width:100%; overflow:hidden; }
        .feedrow {
          display:flex; align-items:flex-start;
          gap:10px; padding:10px 4px 2px;
        }
        .feedtext { min-width:0; flex:1; cursor:pointer; }
        .feedtitle {
          font-size:15px; font-weight:600; line-height:1.32;
          display:-webkit-box; -webkit-line-clamp:2;
          -webkit-box-orient:vertical; overflow:hidden;
        }
        .feedmeta {
          font-size:12px; color:#aaa; margin-top:4px;
          white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
        }
        .feedthumb {
          position:relative; width:100%; max-width:100%;
          aspect-ratio:16/9;
          background:#202020; border-radius:12px;
          overflow:hidden; cursor:pointer;
        }
        .feedthumb video,
        .feedthumb img {
          width:100%; height:100%; object-fit:cover; display:block;
        }
        .dur {
          position:absolute; right:10px; bottom:10px;
          background:rgba(0,0,0,.8); border-radius:6px;
          padding:2px 6px; font-size:12px; font-weight:600;
        }
        .mivo-player {
          position:relative; width:100%;
          background:#000; overflow:hidden;
          display:flex; align-items:center; justify-content:center;
        }
        .mivo-player video {
          width:100%; max-height:70vh;
          display:block; background:#000; cursor:pointer;
        }
        .mivo-player:fullscreen video,
        .mivo-player:-webkit-full-screen video {
          max-height:100vh; height:100vh; object-fit:contain;
        }
        .mivo-player-center {
          position:absolute; top:50%; left:50%;
          transform:translate(-50%,-50%);
          width:64px; height:64px; border-radius:50%;
          background:rgba(15,15,15,0.72); border:1px solid rgba(255,255,255,0.22);
          color:#fff; display:flex; align-items:center; justify-content:center;
          padding-left:4px;
        }
        .mivo-controls {
          position:absolute; left:0; right:0; bottom:0;
          padding:18px 12px 10px;
          background:linear-gradient(transparent, rgba(0,0,0,0.88));
          display:flex; flex-direction:column; gap:6px;
        }
        .mivo-seek {
          -webkit-appearance:none; appearance:none;
          width:100%; height:5px; border-radius:999px;
          outline:none; cursor:pointer; margin:0;
        }
        .mivo-seek::-webkit-slider-thumb {
          -webkit-appearance:none; appearance:none;
          width:14px; height:14px; border-radius:50%;
          background:#a78bfa; border:2px solid #fff; cursor:pointer;
        }
        .mivo-seek::-moz-range-thumb {
          width:14px; height:14px; border-radius:50%;
          background:#a78bfa; border:2px solid #fff; cursor:pointer;
        }
        .mivo-ctrl-row {
          display:flex; align-items:center; justify-content:space-between;
          gap:10px;
        }
        .mivo-ctrl-left {
          display:flex; align-items:center; gap:6px; min-width:0;
        }
        .mivo-ctrl-btn {
          background:none; border:0; color:#fff;
          width:36px; height:36px; border-radius:50%;
          display:flex; align-items:center; justify-content:center;
          flex:none;
        }
        .mivo-ctrl-btn:hover { background:rgba(255,255,255,0.14); }
        .mivo-ctrl-time {
          font-size:12px; color:#f4f4f5; font-variant-numeric:tabular-nums;
          white-space:nowrap;
        }
        .actionrow {
          display:flex; gap:8px; overflow-x:auto;
          padding:2px 0 12px; scrollbar-width:none;
        }
        .actionrow::-webkit-scrollbar { display:none; }
        .pillbtn {
          flex:none; display:inline-flex; align-items:center; gap:7px;
          background:#272727; color:#fff; border:0;
          border-radius:20px; padding:9px 16px;
          font-size:13.5px; font-weight:600;
          text-decoration:none; white-space:nowrap;
        }
        .pillbtn.danger { background:#3a1d1d; color:#f87171; }
        .pillbtn.ai {
          background:#2a1f45;
          border:1px solid #8b5cf6;
          color:#d8c9ff;
        }
        .aikeys {
          margin:0 0 14px; padding:14px;
          background:#1c1630; border:1px solid #4c3a80;
          border-radius:12px;
        }
        .keychip {
          display:inline-flex; align-items:center; gap:7px;
          background:#272727; color:#fff; border:1px solid #3a3a3a;
          border-radius:16px; padding:6px 12px; font-size:13px;
        }
        .keychip .stamp {
          background:#8b5cf6; color:#fff;
          border-radius:10px; padding:1px 7px;
          font-size:11.5px; font-weight:700;
        }
        .pillgroup {
          flex:none; display:inline-flex; align-items:stretch;
          background:#272727; border-radius:20px; overflow:hidden;
        }
        .pillgroup .pillbtn { background:none; border-radius:0; padding:9px 14px; }
        .pilldiv { width:1px; background:#4a4a4a; margin:6px 0; }
        .feedbar {
          position:absolute; left:0; bottom:0; height:2.5px;
          background:#7C3AED; z-index:3; pointer-events:none;
        }
        .bottomnav {
          display:grid;
          grid-template-columns:repeat(5, minmax(0, 1fr));
          align-items:center;
          box-sizing:border-box;
          width:100%; max-width:100vw;
          height:calc(60px + env(safe-area-inset-bottom, 0px));
          min-height:60px;
          padding:4px 2px calc(6px + env(safe-area-inset-bottom, 0px));
          position:fixed; bottom:0; left:0; right:0;
          background:#0F0F13; border-top:1px solid #272727;
          z-index:30;
          overflow:hidden;
        }
        .bottomnav button {
          background:none; border:0; color:#d4d4d8;
          display:flex; flex-direction:column; align-items:center;
          justify-content:center; gap:3px;
          height:50px; min-width:0; padding:2px;
        }
        .bottomnav button.on { color:#a78bfa; }
        .bottomnav .bn-label {
          font-size:10px; line-height:1.15; white-space:nowrap;
          overflow:hidden; text-overflow:ellipsis; max-width:100%;
        }
        .plusbtn {
          width:40px; height:40px; border-radius:50%;
          border:2px solid #a78bfa; background:#1c1630;
          display:flex; align-items:center; justify-content:center; color:#fff;
        }
        .shortsview {
          position:fixed; left:0; right:0; top:0;
          bottom:var(--nav,0px);
          background:#000; z-index:20; overflow:hidden;
          display:flex; flex-direction:column;
        }
        .shortscroll {
          flex:1; min-height:0; height:100%; max-height:100dvh; width:100%;
          overflow-y:scroll; overflow-x:hidden;
          scroll-snap-type:y mandatory;
          -webkit-overflow-scrolling:touch;
          touch-action:pan-y;
          overscroll-behavior-y:contain;
          scrollbar-width:none;
        }
        .shortscroll::-webkit-scrollbar { display:none; }
        .shortitem {
          height:100%; min-height:100%; width:100%;
          flex:0 0 100%;
          scroll-snap-align:start;
          scroll-snap-stop:always;
          display:flex; justify-content:center; align-items:center;
          background:#000; padding:0; overflow:hidden;
          touch-action:pan-y;
        }
        .shortbox {
          position:relative;
          width:100%; height:100%;
          max-height:100%; max-width:100%;
          margin:0 auto;
          background:#000; overflow:hidden;
        }
        @media(min-width:769px) and (min-height:541px) {
          .shortbox {
            aspect-ratio:9/16;
            width:auto; height:100%;
          }
        }
        .shortbox video,
        .shortbox iframe,
        .shortbox > img {
          width:100%; height:100%; object-fit:contain;
          display:block; border:0; background:#000;
        }
        .shorttop {
          position:absolute; top:0; left:0; right:0; z-index:5;
          display:flex; justify-content:space-between;
          padding:calc(56px + env(safe-area-inset-top, 0px)) 12px 12px;
          pointer-events:none;
        }
        .shorttop button {
          pointer-events:auto; background:rgba(0,0,0,.35);
          border:0; color:#fff; border-radius:50%;
          width:38px; height:38px; font-size:17px;
          display:flex; align-items:center; justify-content:center;
          filter:drop-shadow(0 1px 3px rgba(0,0,0,0.85));
        }
        .pauseicon {
          position:absolute; top:50%; left:50%;
          transform:translate(-50%,-50%); font-size:56px;
          color:rgba(255,255,255,.85); pointer-events:none;
        }
        .rail button {
          pointer-events:auto;
          background:none; border:0; color:#fff;
          display:flex; flex-direction:column;
          align-items:center; gap:2px;
          font-size:10px; line-height:1.15;
          white-space:nowrap; min-width:44px; padding:0;
          text-shadow:0 1px 3px rgba(0,0,0,.95);
        }
        .shortinfo .shorttitle {
          margin-top:6px; font-size:13.5px; font-weight:500;
          line-height:1.3; color:#fff;
          white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
        }
        .subbtn {
          background:#fff; color:#000; border:0;
          border-radius:999px; padding:6px 12px;
          font-weight:600; font-size:12px;
          white-space:nowrap; flex-shrink:0;
          pointer-events:auto;
        }
        .shortbar-track {
          position:absolute; left:12px; right:12px; bottom:12px;
          height:3.5px; border-radius:999px; background:rgba(255,255,255,0.26);
          overflow:visible; z-index:9; pointer-events:none;
        }
        .shortbar {
          height:100%; background:#7C3AED; border-radius:999px;
        }
        .sheet {
          position:fixed; left:0; right:0; bottom:0;
          height:65vh; background:#1c1c1c; color:#ffffff; z-index:40;
          border-radius:16px 16px 0 0; padding:14px;
          display:flex; flex-direction:column;
        }
        .skel-card { min-width:0; }
        .skel-box {
          background:#F5F3FF; border-radius:12px;
        }
        .skel-thumb { aspect-ratio:16/9; width:100%; }
        .skel-row { display:flex; gap:10px; padding:10px 4px 2px; align-items:center; }
        .skel-avatar { width:36px; height:36px; border-radius:50%; flex:none; }
        .skel-lines { flex:1; display:flex; flex-direction:column; gap:7px; }
        .skel-line { height:12px; border-radius:6px; }
        @keyframes mivoPulse {
          0%, 100% { opacity:0.6; }
          50% { opacity:1; }
        }
        @keyframes mivoSpin {
          to { transform:rotate(360deg); }
        }
        .mivo-spinner {
          width:18px; height:18px; border-radius:50%;
          border:2.5px solid rgba(167,139,250,0.28);
          border-top-color:#a78bfa;
          animation:mivoSpin 0.75s linear infinite;
          display:inline-block; flex:none;
        }
        .mivo-loading-row {
          display:flex; align-items:center; gap:10px;
          padding:12px 16px 0; color:#c4b5fd; font-size:13px;
        }
        .mivo-error-box {
          margin:16px; padding:18px;
          background:#24171c; border:1px solid #7f1d1d;
          border-radius:12px; color:#fecaca;
          display:flex; flex-direction:column; gap:10px;
          align-items:flex-start;
        }
        .mivo-filter-bar {
          display:flex; align-items:center; justify-content:space-between;
          gap:10px; padding:10px 16px 0;
          font-size:13px; color:#a1a1aa;
        }
        .mivo-clear-btn {
          background:#272727; color:#e4e4e7; border:1px solid #3a3a3a;
          border-radius:14px; padding:4px 10px; font-size:12px;
        }
        .mivo-toast {
          margin:12px 16px; padding:11px 14px;
          background:#1c1630; border:1px solid #4c3a80;
          border-radius:10px; color:#f4f4f5; font-size:13px;
          display:flex; align-items:center; justify-content:space-between; gap:10px;
        }
        .hidem { display:inline; }
        .side-backdrop { display:none; }
        .side-drawer-head { display:none; }
        @media(min-width:769px) and (min-height:541px) {
          .bottomnav { display:none; }
          .mivo-header { padding:0 20px; }
          .mivo-menu-btn { display:flex; }
          .mivo-searchbar { padding:8px 20px; }
        }
        @media(max-width:768px), (orientation:landscape) and (max-height:540px) {
          .side { display:none; }
          .side.mobile-open {
            display:flex;
            flex-direction:column;
            position:fixed;
            top:0; left:0; bottom:0;
            width:260px; max-width:82vw;
            height:100vh;
            background:#15151c;
            border-right:1px solid #2b2b3d;
            padding:12px 10px 24px;
            z-index:260;
            overflow-y:auto;
            box-shadow:8px 0 30px rgba(0,0,0,0.55);
          }
          .side-backdrop {
            display:block;
            position:fixed;
            inset:0;
            background:rgba(0,0,0,0.62);
            z-index:250;
          }
          .side-drawer-head {
            display:flex;
            align-items:center;
            justify-content:space-between;
            padding:4px 8px 12px;
            margin-bottom:6px;
            border-bottom:1px solid #262634;
          }
          .hidem { display:none; }
          .shortsview { --nav:calc(60px + env(safe-area-inset-bottom, 0px)); }
          .shortbox { max-width:100%; }
          .main { height:auto; min-height:100dvh; overflow-x:clip; overflow-y:visible; padding:0 0 calc(110px + env(safe-area-inset-bottom, 0px)); }
          .pad { padding:12px; }
          .feed { grid-template-columns:minmax(0, 1fr); width:100%; max-width:100%; padding:20px 12px 24px; gap:18px; }
          .feedrow { padding:10px 2px 2px; }
          .feedthumb, .skel-thumb { border-radius:12px; }
          .skel-row { padding:10px 2px 2px; }
          .shelf { padding:0; }
          .shelfgrid {
            display:flex;
            overflow-x:auto;
            gap:10px;
          }
          .mivo-error-box { margin:12px; }
          .mivo-filter-bar { padding:10px 12px 0; }
          .mivo-toast { margin:12px; }
          .mivo-player video { max-height:56vh; }
        }
        .avatar-btn {
          background:none; border:0; padding:0; flex:none; cursor:pointer;
          display:flex; align-items:center;
        }
        .ch-link { cursor:pointer; }
        .ch-link:hover { color:#fff; }
        .card-more {
          background:none; border:0; color:#aaa;
          width:32px; height:32px; flex:none;
          border-radius:50%; font-size:20px; line-height:1;
          display:flex; align-items:center; justify-content:center;
          padding:0;
        }
        .card-more:hover { background:#272727; color:#fff; }
        .shelf-more {
          position:absolute; top:6px; right:6px;
          width:30px; height:30px; border-radius:50%;
          background:rgba(0,0,0,0.45); border:0; color:#fff;
          font-size:18px; display:flex; align-items:center; justify-content:center;
        }
        .actionrow {
          display:flex; gap:8px; overflow-x:auto;
          flex-wrap:nowrap; -webkit-overflow-scrolling:touch;
          padding:4px 0 14px; scrollbar-width:none;
        }
        .actionrow::-webkit-scrollbar { display:none; }
        .pillbtn.active { color:#a78bfa; }
        .pillgroup {
          flex:none; display:inline-flex; align-items:stretch;
          background:#272727; border-radius:20px; overflow:hidden;
        }
        .pillgroup .pillbtn { background:none; border-radius:0; padding:9px 14px; border:0; }
        .pilldiv { width:1px; background:#454552; margin:8px 0; flex:none; }

        .short-scrim {
          position:absolute; left:0; right:0; bottom:0; height:26%;
          background:linear-gradient(
            to top,
            rgba(0,0,0,0.48) 0%,
            rgba(0,0,0,0.18) 50%,
            transparent 100%
          );
          pointer-events:none; z-index:2;
        }
        .shorttop-right { display:flex; align-items:center; gap:8px; }
        .short-pulse {
          position:absolute; top:50%; left:50%;
          transform:translate(-50%,-50%);
          width:68px; height:68px; border-radius:50%;
          background:rgba(0,0,0,0.55); color:#fff;
          display:flex; align-items:center; justify-content:center;
          pointer-events:none; z-index:4;
        }
        .short-pulse.anim { animation:shortPulse 0.8s ease-out forwards; }
        @keyframes shortPulse {
          0% { transform:translate(-50%,-50%) scale(0.82); opacity:0; }
          30% { transform:translate(-50%,-50%) scale(1.05); opacity:1; }
          100% { transform:translate(-50%,-50%) scale(1.22); opacity:0; }
        }
        .rail {
          position:absolute; right:10px; bottom:44px;
          display:flex; flex-direction:column;
          align-items:center; gap:14px; z-index:4;
          pointer-events:none;
        }
        .rail-ico {
          width:36px; height:36px;
          background:transparent;
          display:flex; align-items:center; justify-content:center;
          color:#fff;
          filter:drop-shadow(0 1px 4px rgba(0,0,0,0.9));
        }
        .rail-ico.active { background:transparent; color:#a78bfa; }
        .shortinfo {
          position:absolute; left:12px; right:0; bottom:44px;
          padding-right:64px;
          z-index:4; pointer-events:none;
          text-shadow:0 1px 4px rgba(0,0,0,.95);
        }
        @media(orientation:landscape) and (max-height:540px) {
          .rail {
            flex-direction:row;
            right:12px;
            bottom:42px;
            gap:10px;
          }
          .rail button { min-width:38px; font-size:9.5px; }
          .rail-ico { width:30px; height:30px; }
          .shortinfo { padding-right:250px; bottom:42px; }
        }
        .short-ch-row {
          display:flex; align-items:center; gap:8px;
          flex-wrap:nowrap; min-width:0;
        }
        .short-ch-btn {
          display:inline-flex; align-items:center; gap:8px;
          background:none; border:0; color:#fff; padding:0;
          min-width:0; cursor:pointer; pointer-events:auto;
        }
        .short-ch-name {
          font-size:13.5px; font-weight:600;
          white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
          max-width:130px;
        }
        .mivo-header.shorts-active {
          position:fixed; top:0; left:0; right:0; z-index:30;
          height:auto;
          padding:calc(12px + env(safe-area-inset-top, 0px)) 16px 14px;
          display:flex; align-items:center; justify-content:space-between;
          background:linear-gradient(to bottom, rgba(0,0,0,0.58) 0%, rgba(0,0,0,0.18) 65%, transparent 100%) !important;
          border-bottom:0 !important;
          pointer-events:none;
          color:#fff;
        }
        .mivo-header.shorts-active button,
        .mivo-header.shorts-active .mivo-logo,
        .mivo-header.shorts-active .shorts-header-title {
          pointer-events:auto;
          opacity:1;
          visibility:visible;
          color:#fff;
          filter:drop-shadow(0 2px 4px rgba(0,0,0,0.85));
        }
        .subbtn.is-sub {
          background:rgba(255,255,255,0.18); color:#fff;
          border:1px solid rgba(255,255,255,0.25);
        }
        .shortsview {
          height:calc(100dvh - var(--nav, 0px));
        }
        @media(max-width:768px) {
          .shortsview { --nav:calc(60px + env(safe-area-inset-bottom, 0px)); }
        }

        /* Custom YouTube-style Video Player (strict 16:9, zero cropping) */
        .yt-player {
          position:relative; width:100%; aspect-ratio:16/9;
          background:#000; overflow:hidden; user-select:none;
          -webkit-tap-highlight-color:transparent;
        }
        .yt-player.is-fs {
          aspect-ratio:auto; width:100vw; height:100vh; height:100dvh;
          display:flex; align-items:center; justify-content:center;
        }
        .yt-player video,
        .yt-player iframe {
          position:absolute; inset:0;
          width:100%; height:100%; max-width:100%; max-height:100%;
          display:block; border:0; background:#000; object-fit:contain;
        }
        .yt-controls {
          position:absolute; inset:0;
          display:flex; flex-direction:column; justify-content:space-between;
          background:linear-gradient(
            rgba(0,0,0,0.6) 0%,
            rgba(0,0,0,0.12) 28%,
            rgba(0,0,0,0.12) 65%,
            rgba(0,0,0,0.78) 100%
          );
          opacity:0; pointer-events:none;
          transition:opacity 0.22s ease; z-index:3;
        }
        .yt-controls.show { opacity:1; pointer-events:auto; }
        .yt-top-bar {
          display:flex; align-items:center; justify-content:space-between;
          padding:6px 8px 0; gap:8px;
        }
        .yt-top-left {
          display:flex; align-items:center; gap:4px; min-width:0; flex:1;
        }
        .yt-top-title {
          font-size:14px; font-weight:600; color:#fff;
          white-space:nowrap; overflow:hidden; text-overflow:ellipsis; padding-left:4px;
        }
        .yt-top-actions { display:flex; align-items:center; gap:2px; flex:none; }
        .yt-cc-btn.is-on .yt-cc-box {
          border-color:#a78bfa; color:#fff;
          box-shadow:0 2px 0 #a78bfa;
        }
        .yt-cc-box {
          border:1.5px solid rgba(255,255,255,0.85);
          border-radius:4px; padding:1px 4px;
          font-size:10px; font-weight:800; line-height:1.2;
          letter-spacing:0.3px;
        }
        .yt-icon-btn {
          width:34px; height:34px; border-radius:50%;
          background:rgba(0,0,0,0.34); border:0; color:#fff;
          display:flex; align-items:center; justify-content:center;
        }
        .yt-icon-btn.sm {
          width:32px; height:32px;
          background:rgba(0,0,0,0.32);
        }
        .yt-icon-btn:hover { background:rgba(139,92,246,0.35); }
        .yt-center-controls {
          display:flex; align-items:center; justify-content:center;
          flex:1; pointer-events:none;
        }
        .yt-center-play {
          pointer-events:auto; width:36px; height:36px; border-radius:50%;
          background:rgba(0,0,0,0.48); border:1px solid rgba(255,255,255,0.22);
          color:#fff; display:flex; align-items:center; justify-content:center;
          backdrop-filter:blur(4px);
        }
        .yt-bottom-bar { padding:0 12px 8px; }
        .yt-bottom-bar.yt-bottom-flush { padding:0; }
        .yt-bottom-bar.yt-bottom-flush .yt-time-row { padding:0 10px 2px; margin-bottom:0; }
        .yt-time-row { display:flex; align-items:center; justify-content:space-between; margin-bottom:4px; }
        .yt-time { font-size:12px; font-weight:600; color:#fff; font-variant-numeric:tabular-nums; }
        .yt-time-dim { color:#d4d4d8; font-weight:400; }
        .yt-bottom-right { display:flex; align-items:center; gap:2px; }
        .yt-mini-badge {
          background:rgba(139,92,246,0.85); color:#fff;
          border-radius:10px; padding:2px 7px; font-size:10.5px; font-weight:700;
          margin-right:2px;
        }
        .yt-seek-wrap { position:relative; height:22px; display:flex; align-items:center; }
        .yt-seek-wrap.yt-seek-flush { height:14px; align-items:flex-end; }
        .yt-seek-wrap.yt-seek-flush .yt-seek-track { border-radius:0; height:3.5px; }
        .yt-seek-track {
          position:relative; width:100%; height:4px;
          background:rgba(255,255,255,0.28); border-radius:4px; overflow:hidden;
        }
        .watch-meta-line {
          display:flex; align-items:center; flex-wrap:nowrap;
          gap:4px; font-size:12.5px; color:#aaa;
          margin:0 0 10px; min-width:0;
        }
        .watch-meta-text {
          overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
          min-width:0; flex:0 1 auto;
        }
        .watch-meta-ch {
          color:#e4e4e7; font-weight:600; cursor:pointer;
        }
        .watch-meta-ch:hover { color:#a78bfa; }
        .watch-more-btn {
          background:none; border:0; color:#fff;
          font-size:12.5px; font-weight:700;
          padding:0 2px; flex:none; white-space:nowrap;
        }
        .watch-desc-box {
          background:#1c1c24; border:1px solid #2d2d3b;
          border-radius:12px; padding:12px 14px;
          margin:0 0 12px; font-size:13px; color:#e4e4e7;
          line-height:1.5;
        }
        .watch-desc-stats {
          font-size:12px; font-weight:600; color:#c4b5fd;
          margin-bottom:6px; display:flex; flex-wrap:wrap; gap:8px;
        }
        .watch-sub-pill {
          flex:none; background:#8b5cf6; color:#fff; border:0;
          border-radius:20px; padding:9px 15px;
          font-size:13px; font-weight:700; white-space:nowrap;
        }
        .watch-sub-pill.is-sub {
          background:#272732; color:#e4e4e7; border:1px solid #3d3d4e;
        }
        @media(max-width:768px) {
          .is-watching .mivo-header,
          .is-watching .mivo-searchbar { display:none; }
          .is-watching .layout { min-height:100dvh; }
        }
        .yt-seek-buf { position:absolute; left:0; top:0; bottom:0; background:rgba(255,255,255,0.45); }
        .yt-seek-fill { position:absolute; left:0; top:0; bottom:0; background:#a78bfa; }
        .yt-seek-input { position:absolute; inset:0; width:100%; height:100%; margin:0; opacity:0; cursor:pointer; }
        .yt-slim-progress {
          position:absolute; left:0; right:0; bottom:0; height:2.5px;
          background:rgba(255,255,255,0.2); z-index:2; pointer-events:none;
        }
        .yt-slim-progress > div { height:100%; background:#a78bfa; }
        .yt-ripple {
          position:absolute; top:0; bottom:0; width:44%;
          display:flex; align-items:center; justify-content:center;
          pointer-events:none; z-index:4;
          background:rgba(167,139,250,0.22);
          animation:ytRipple 0.65s ease-out forwards;
        }
        .yt-ripple.left { left:0; border-radius:0 50% 50% 0; }
        .yt-ripple.right { right:0; border-radius:50% 0 0 50%; }
        .yt-ripple-inner {
          display:flex; flex-direction:column; align-items:center; gap:2px;
          color:#fff; font-size:12px; font-weight:700; text-shadow:0 1px 4px rgba(0,0,0,0.8);
        }
        .yt-ripple-arrows { font-size:26px; line-height:1; }
        @keyframes ytRipple {
          0% { opacity:0; transform:scale(0.85); }
          30% { opacity:1; transform:scale(1); }
          100% { opacity:0; transform:scale(1.06); }
        }
        .yt-zoom-toast {
          position:absolute; top:14px; left:50%; transform:translateX(-50%);
          background:rgba(0,0,0,0.72); color:#fff; padding:5px 14px;
          border-radius:16px; font-size:12px; font-weight:600; z-index:5; pointer-events:none;
        }

        /* Bottom sheets */
        .sheet-backdrop {
          position:fixed; inset:0; z-index:55;
          background:rgba(0,0,0,0.62);
          display:flex; align-items:flex-end; justify-content:center;
        }
        .yt-sheet {
          width:100%; max-width:520px; background:#1c1c24;
          border-radius:18px 18px 0 0;
          padding:8px 0 calc(16px + env(safe-area-inset-bottom, 0px));
          border-top:1px solid #303042; max-height:75vh; overflow-y:auto;
        }
        .sheet-handle { width:40px; height:4px; border-radius:4px; background:#4b4b5c; margin:4px auto 10px; }
        .yt-sheet-header {
          display:flex; align-items:center; justify-content:space-between;
          padding:6px 16px 10px; border-bottom:1px solid #2b2b38;
        }
        .yt-sheet-back { background:none; border:0; color:#fff; font-size:16px; font-weight:700; padding:0; }
        .yt-sheet-hint { font-size:12px; color:#9ca3af; }
        .yt-sheet-row {
          width:100%; display:flex; align-items:center; gap:14px;
          background:none; border:0; color:#fff; padding:13px 18px; font-size:15px; text-align:left;
        }
        .yt-sheet-row:hover { background:#272734; }
        .yt-sheet-row.danger { color:#f87171; }
        .yt-sheet-ico { width:24px; display:flex; align-items:center; justify-content:center; color:#d4d4d8; font-size:18px; }
        .yt-sheet-label { flex:1; }
        .yt-sheet-val { color:#a78bfa; font-size:13.5px; font-weight:600; }
        .yt-sheet-check { width:22px; color:#a78bfa; font-weight:700; }

        /* Comments preview & Up Next */
        .comments-preview {
          width:100%; text-align:left; background:#1c1c24;
          border:1px solid #2d2d3b; border-radius:14px;
          padding:12px 14px; color:#fff; cursor:pointer; margin-top:4px;
        }
        .comments-preview:hover { background:#232330; }
        .comments-preview-head {
          display:flex; align-items:center; justify-content:space-between;
          font-size:14px; font-weight:700; margin-bottom:8px;
        }
        .comments-preview-count { color:#a78bfa; font-weight:600; margin-left:6px; font-size:13px; }
        .comments-preview-body { display:flex; align-items:center; gap:10px; font-size:13px; color:#d4d4d8; }
        .comments-preview-text { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; flex:1; }
        .upnext-wrap { margin-top:18px; }
        .upnext-header { font-size:15px; font-weight:700; color:#fff; padding:0 12px 10px; }
        .upnext-list { display:flex; flex-direction:column; gap:18px; }
        @media(min-width:701px) { .upnext-header { padding:0 0 10px; } }

        /* Channel Profile Page */
        .ch-page { max-width:960px; margin:0 auto; padding-bottom:24px; }
        .ch-topbar { display:flex; align-items:center; gap:8px; padding:8px 10px; }
        .ch-topbar-name { font-size:16px; font-weight:700; }
        .ch-banner { position:relative; height:120px; width:100%; overflow:hidden; }
        @media(min-width:701px) { .ch-banner { height:170px; border-radius:14px; } }
        .ch-banner-glow { position:absolute; inset:0; background:radial-gradient(circle at 80% 20%, rgba(167,139,250,0.35), transparent 55%); }
        .ch-header { display:flex; align-items:center; gap:14px; padding:0 16px; margin-top:-24px; position:relative; z-index:2; }
        .ch-avatar-wrap { padding:3px; border-radius:50%; background:#0f0f0f; flex:none; }
        .ch-avatar {
          width:72px; height:72px; border-radius:50%;
          display:flex; align-items:center; justify-content:center;
          font-size:30px; font-weight:800; color:#fff;
        }
        .ch-info { min-width:0; padding-top:24px; }
        .ch-name { margin:0; font-size:21px; font-weight:800; line-height:1.2; }
        .ch-meta { display:flex; flex-wrap:wrap; gap:6px; font-size:12.5px; color:#a1a1aa; margin-top:4px; }
        .ch-email { font-size:12px; color:#9ca3af; margin-top:2px; }
        .ch-actions { padding:14px 16px 8px; }
        .ch-sub-btn {
          width:100%; max-width:260px; background:#8b5cf6; color:#fff;
          border:0; border-radius:22px; padding:10px 18px; font-size:14px; font-weight:700;
        }
        .ch-sub-btn.is-sub { background:#272732; color:#e4e4e7; border:1px solid #3c3c4d; }
        .ch-tabs { display:flex; gap:0; border-bottom:1px solid #272732; padding:0 6px; margin-top:6px; }
        .ch-tabs button {
          background:none; border:0; color:#a1a1aa; padding:11px 9px;
          font-size:12.5px; font-weight:700; border-bottom:2px solid transparent;
        }
        .ch-tabs button.on { color:#fff; border-bottom-color:#a78bfa; }
        .ch-videos-list { display:grid; grid-template-columns:1fr; gap:16px; padding:14px 0; }
        @media(min-width:701px) {
          .ch-videos-list { grid-template-columns:repeat(auto-fill, minmax(290px, 1fr)); padding:16px 12px; }
        }
        .ch-vcard { min-width:0; }
        .ch-vthumb { position:relative; aspect-ratio:16/9; background:#1c1c24; overflow:hidden; cursor:pointer; }
        @media(min-width:701px) { .ch-vthumb { border-radius:12px; } }
        .ch-vthumb img, .ch-vthumb video { width:100%; height:100%; object-fit:cover; display:block; }
        .ch-vmeta { display:flex; align-items:flex-start; gap:8px; padding:10px 12px 2px; }
        .ch-vtext { flex:1; min-width:0; cursor:pointer; }
        .ch-vtitle {
          font-size:14.5px; font-weight:600; line-height:1.3;
          display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;
        }
        .ch-vsub { font-size:12px; color:#a1a1aa; margin-top:3px; }
        .ch-shorts-grid { display:grid; grid-template-columns:repeat(2, 1fr); gap:10px; padding:12px; align-items:stretch; }
        .ch-shorts-grid .shelfcard { width:100%; flex:none; }
        @media(min-width:701px) {
          .ch-shorts-grid { grid-template-columns:repeat(auto-fill, minmax(175px, 1fr)); gap:12px; }
        }
        .ch-empty { color:#9ca3af; font-size:14px; padding:24px 16px; }
        .shelf-name { font-size:13px; font-weight:600; line-height:1.3; color:#ffffff !important; text-shadow:0 1px 2px rgba(0,0,0,0.55); max-height:2.6em; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; text-overflow:ellipsis; word-break:break-word; }
        .shelf-views { font-size:11px; color:#e4e4e7 !important; margin-top:3px; text-shadow:0 1px 2px rgba(0,0,0,0.45); }
        .sheet {
          position:fixed; left:0; right:0; bottom:0;
          height:68vh; max-height:600px;
          background:#1c1c24; color:#ffffff; z-index:50;
          border-radius:18px 18px 0 0;
          padding:8px 14px calc(14px + env(safe-area-inset-bottom, 0px));
          display:flex; flex-direction:column;
          border-top:1px solid #303042;
        }
        .sheet .ch-link { color:#e4e4e7; }
        .sheet .ch-link:hover { color:#c4b5fd; }
        /* Settings sheet never clipped on small screens */
        .yt-sheet {
          max-height:82dvh;
          overflow-y:auto;
          -webkit-overflow-scrolling:touch;
          padding:8px 0 calc(20px + env(safe-area-inset-bottom, 0px));
        }
        .sheet-backdrop { z-index:80; }
        .yt-top-left {
          display:flex; align-items:center; gap:6px; min-width:0; flex:1;
        }
        .yt-cc-btn.on { background:rgba(139,92,246,0.5); }
        .yt-cc-text {
          font-size:11px; font-weight:800; letter-spacing:0.3px;
          border:1.6px solid currentColor; border-radius:4px;
          padding:1px 4px; line-height:1.15;
        }
        .yt-cc-bar {
          position:absolute; left:10px; right:10px; bottom:10px;
          display:flex; justify-content:center; pointer-events:none;
          z-index:4; transition:bottom 0.2s ease;
        }
        .yt-cc-bar.raised { bottom:58px; }
        .yt-cc-bar span {
          background:rgba(0,0,0,0.78); color:#fff;
          padding:5px 10px; border-radius:6px;
          font-size:12.5px; line-height:1.35; text-align:center;
          max-width:92%;
        }
        .yt-unlock-pill {
          position:absolute; top:50%; left:50%;
          transform:translate(-50%,-50%);
          background:rgba(15,15,20,0.88); color:#fff;
          border:1px solid #8b5cf6; border-radius:24px;
          padding:10px 18px; font-size:13.5px; font-weight:700;
          z-index:6; backdrop-filter:blur(6px);
          white-space:nowrap;
        }
        .yt-audio-overlay {
          position:absolute; inset:0; z-index:2;
          background:radial-gradient(circle at 50% 35%, #2e1d58 0%, #12101c 68%, #0a090f 100%);
          display:flex; flex-direction:column; align-items:center;
          justify-content:center; gap:8px; padding:16px; text-align:center;
        }
        .yt-audio-disc {
          width:64px; height:64px; border-radius:50%;
          background:linear-gradient(135deg, #8b5cf6, #4c1d95);
          display:flex; align-items:center; justify-content:center;
          font-size:28px; color:#fff;
          box-shadow:0 0 28px rgba(139,92,246,0.45);
        }
        .yt-audio-disc.spin { animation:ytAudioPulse 1.8s ease-in-out infinite; }
        @keyframes ytAudioPulse {
          0%, 100% { transform:scale(1); opacity:0.95; }
          50% { transform:scale(1.08); opacity:1; }
        }
        .yt-audio-title {
          font-size:14.5px; font-weight:700; color:#fff;
          max-width:85%; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
        }
        .yt-audio-sub { font-size:12px; color:#c4b5fd; }
        .yt-audio-exit {
          margin-top:4px; background:rgba(255,255,255,0.14);
          border:1px solid rgba(255,255,255,0.22); color:#fff;
          border-radius:18px; padding:6px 14px; font-size:12px; font-weight:600;
        }

        /* Floating Mini-Player bar */
        .yt-mini-bar {
          position:fixed; left:8px; right:8px;
          bottom:calc(66px + env(safe-area-inset-bottom, 0px));
          height:60px; background:#191924;
          border:1px solid #35304a; border-radius:12px;
          display:flex; align-items:center; gap:10px;
          overflow:hidden; z-index:45; cursor:pointer;
          box-shadow:0 10px 28px rgba(0,0,0,0.65);
        }
        @media(min-width:701px) {
          .yt-mini-bar {
            left:auto; right:18px; bottom:18px; width:360px;
          }
        }
        .yt-mini-video {
          width:96px; height:60px; object-fit:cover; background:#000; flex:none; display:block;
        }
        .yt-mini-info { flex:1; min-width:0; }
        .yt-mini-title {
          font-size:13px; font-weight:700; color:#fff;
          white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
        }
        .yt-mini-ch {
          font-size:11.5px; color:#a1a1aa; margin-top:2px;
          white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
        }
        .yt-mini-actions { display:flex; align-items:center; padding-right:4px; flex:none; }
        .yt-mini-btn {
          width:38px; height:38px; border-radius:50%;
          background:none; border:0; color:#fff; font-size:18px;
          display:flex; align-items:center; justify-content:center;
        }
        .yt-mini-btn:hover { background:rgba(139,92,246,0.28); }
        .yt-mini-progress {
          position:absolute; left:0; right:0; bottom:0; height:2.5px; background:rgba(255,255,255,0.18);
        }
        .yt-mini-progress > div { height:100%; background:#a78bfa; }

        /* Big full-width AI Key Moments button */
        .ai-full-btn {
          width:100%; display:flex; align-items:center; justify-content:center; gap:8px;
          background:linear-gradient(90deg, #6d28d9 0%, #8b5cf6 50%, #7c3aed 100%);
          color:#fff; border:1px solid #a78bfa;
          border-radius:14px; padding:13px 16px;
          font-size:15px; font-weight:700; margin:0 0 12px;
          box-shadow:0 4px 16px rgba(139,92,246,0.3);
        }
        .ai-full-btn:hover { filter:brightness(1.08); }

        /* Watch player sticky wrapper (header is hidden while watching on all viewports) */
        .watch-player-wrap {
          position:sticky;
          top:env(safe-area-inset-top, 0px);
          z-index:50;
          background-color:#000;
          width:100%;
          padding-top:0;
        }
        .upnext-header-row {
          display:flex; align-items:center; justify-content:space-between;
          padding:0 12px 10px;
        }
        @media(min-width:701px) { .upnext-header-row { padding:0 0 10px; } }
        .autoplay-toggle {
          display:inline-flex; align-items:center; gap:8px;
          background:none; border:0; color:#d4d4d8; font-size:12.5px; font-weight:600;
          padding:0; cursor:pointer;
        }
        .autoplay-track {
          width:36px; height:20px; border-radius:20px;
          background:#363646; position:relative; transition:background 0.2s;
        }
        .autoplay-track.on { background:#8b5cf6; }
        .autoplay-thumb {
          position:absolute; top:2px; left:2px;
          width:16px; height:16px; border-radius:50%;
          background:#fff; transition:transform 0.2s;
        }
        .autoplay-track.on .autoplay-thumb { transform:translateX(16px); }

        /* Home Feed "Tap for sound" pill */
        .sound-pill {
          position:absolute; left:10px; bottom:10px;
          background:rgba(15,15,22,0.82); color:#fff;
          border:1px solid rgba(167,139,250,0.6);
          border-radius:18px; padding:5px 11px;
          font-size:11.5px; font-weight:700; z-index:3;
          backdrop-filter:blur(4px);
        }
        /* Shorts Clear screen & Captions */
        .short-clear-pill {
          position:absolute; bottom:24px; left:50%; transform:translateX(-50%);
          background:rgba(15,15,22,0.72); color:#fff;
          border:1px solid rgba(167,139,250,0.45);
          border-radius:20px; padding:7px 14px; font-size:12px; font-weight:600;
          z-index:5; backdrop-filter:blur(4px);
        }
        .short-cc-bar {
          position:absolute; left:14px; right:76px; bottom:110px;
          z-index:4; pointer-events:none;
        }
        .short-cc-bar span {
          display:inline-block; background:rgba(0,0,0,0.78); color:#fff;
          padding:5px 10px; border-radius:6px; font-size:12.5px; line-height:1.35;
        }

        /* AI Studio tabs */
        .ai-tabs {
          display:flex; gap:6px; overflow-x:auto; scrollbar-width:none; padding-bottom:4px;
        }
        .ai-tabs::-webkit-scrollbar { display:none; }
        .ai-tab {
          flex:none; background:#27243a; color:#ddd;
          border:1px solid #44386e; border-radius:16px;
          padding:6px 12px; font-size:12.5px; font-weight:600; white-space:nowrap;
        }
        .ai-tab.on { background:#8b5cf6; border-color:#a78bfa; color:#fff; }

        /* Creator Dashboard grid */
        .dash-grid {
          display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px;
        }
        @media(min-width:701px) {
          .dash-grid { grid-template-columns:repeat(4, minmax(0, 1fr)); }
        }
        .dash-card {
          background:#1c1630; border:1px solid #3c3163;
          border-radius:14px; padding:14px 12px; text-align:center;
        }
        .dash-num { font-size:22px; font-weight:800; color:#a78bfa; }
        .dash-label { font-size:12px; color:#d4d4d8; margin-top:4px; }

        /* Auth Google button & password eye toggle */
        .auth-google-btn {
          width:100%; display:flex; align-items:center; justify-content:center; gap:10px;
          background:#ffffff; color:#1f2937; border:1.5px solid #d1d5db; border-radius:12px;
          padding:12px 14px; font-size:14.5px; font-weight:700; margin-bottom:12px;
          cursor:pointer; position:relative; z-index:2;
          box-shadow:0 1px 3px rgba(15,23,42,0.08);
          transition:background 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
        }
        .auth-google-btn:hover:not(:disabled) {
          background:#f9fafb; border-color:#a78bfa;
        }
        .auth-google-btn:active:not(:disabled) {
          background:#f3e8ff; border-color:#7c3aed;
        }
        .auth-google-btn:disabled {
          opacity:0.75; cursor:wait;
        }
        .auth-google-spin {
          width:16px; height:16px; border-radius:50%;
          border:2.5px solid #ddd6fe; border-top-color:#6d28d9;
          animation:mivoAuthSpin 0.75s linear infinite; flex:none;
        }
        @keyframes mivoAuthSpin {
          to { transform:rotate(360deg); }
        }
        .auth-msg-box {
          margin:10px 0 6px; padding:10px 12px; border-radius:10px;
          font-size:13px; line-height:1.5; font-weight:500;
          word-break:break-word;
        }
        .auth-msg-box.is-error {
          background:#fef2f2; color:#b91c1c; border:1px solid #fecaca;
        }
        .auth-msg-box.is-success {
          background:#f0fdf4; color:#15803d; border:1px solid #bbf7d0;
        }
        .auth-msg-box.is-info {
          background:#f5f3ff; color:#5b21b6; border:1px solid #ddd6fe;
        }
        .auth-pwd-wrap { position:relative; margin-top:10px; }
        .auth-pwd-wrap input { margin-top:0 !important; padding-right:48px !important; }
        .auth-eye-btn {
          position:absolute; right:8px; top:50%; transform:translateY(-50%);
          background:none; border:0; color:#6d28d9; font-size:13px; font-weight:600;
          padding:4px 6px; cursor:pointer;
        }
        /* Creator-only Analytics button & report modal */
        .card-analytics-btn {
          background:#231b3a; color:#d8b4fe;
          border:1px solid #6d28d9; border-radius:16px;
          padding:5px 12px; font-size:12px; font-weight:700;
          white-space:nowrap; flex:none;
        }
        .card-analytics-btn:hover { background:#35275c; color:#fff; }
        .analytics-modal {
          width:100%; max-width:620px; max-height:88dvh;
          overflow-y:auto; -webkit-overflow-scrolling:touch;
          background:#14141d; border-top:1px solid #3c3163;
          border-radius:18px 18px 0 0;
          padding:8px 16px calc(24px + env(safe-area-inset-bottom, 0px));
          color:#fff;
        }
        .an-header {
          display:flex; align-items:flex-start; justify-content:space-between;
          gap:10px; padding:4px 0 10px;
          border-bottom:1px solid #282838;
        }
        .an-title { font-size:17px; font-weight:800; color:#fff; }
        .an-subtitle {
          font-size:12.5px; color:#a1a1aa; margin-top:2px;
          white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
        }
        .an-privacy {
          margin:10px 0 12px; padding:8px 12px;
          background:#1d1730; border:1px solid #4c3a80;
          border-radius:10px; font-size:12px; color:#d8b4fe;
        }
        .an-grid {
          display:grid; grid-template-columns:repeat(2, minmax(0, 1fr));
          gap:8px; margin-bottom:14px;
        }
        @media(min-width:560px) {
          .an-grid { grid-template-columns:repeat(4, minmax(0, 1fr)); }
        }
        .an-kpi {
          background:#1b1b26; border:1px solid #2d2d3d;
          border-radius:12px; padding:10px 10px; text-align:center;
        }
        .an-kpi-val { font-size:18px; font-weight:800; color:#a78bfa; }
        .an-kpi-lbl { font-size:11.5px; color:#a1a1aa; margin-top:2px; }
        .an-section {
          background:#191924; border:1px solid #2b2b3b;
          border-radius:14px; padding:12px 14px; margin-bottom:12px;
        }
        .an-section h3 { margin:0 0 10px; font-size:14px; color:#fff; }
        .an-svg { width:100%; height:110px; display:block; overflow:visible; }
        .an-axis {
          display:flex; justify-content:space-between;
          font-size:10.5px; color:#9ca3af; margin-top:4px;
        }
        .an-mini-stats {
          display:flex; flex-wrap:wrap; gap:10px;
          margin-top:10px; font-size:12px; color:#d4d4d8;
        }
        .an-mini-stats strong { color:#c4b5fd; }
        .an-bars {
          display:grid; grid-template-columns:repeat(7, 1fr);
          gap:6px; align-items:end; height:96px;
        }
        .an-bar-col {
          display:flex; flex-direction:column; align-items:center; gap:4px;
        }
        .an-bar-pair {
          display:flex; align-items:flex-end; gap:3px; height:78px;
        }
        .an-bar { width:9px; border-radius:4px 4px 0 0; }
        .an-bar.imp { background:#4c3a80; }
        .an-bar.view { background:#a78bfa; }
        .an-bar-lbl { font-size:10px; color:#9ca3af; }
        .an-legend {
          display:flex; gap:14px; margin-top:8px; font-size:11.5px; color:#a1a1aa;
        }
        .an-legend .dot {
          display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:5px;
        }
        .an-legend .dot.imp { background:#4c3a80; }
        .an-legend .dot.view { background:#a78bfa; }
        .an-row { margin-bottom:8px; }
        .an-row-top {
          display:flex; justify-content:space-between;
          font-size:12.5px; color:#e4e4e7; margin-bottom:4px;
        }
        .an-track {
          height:6px; background:#2b2b3b; border-radius:6px; overflow:hidden;
        }
        .an-fill { height:100%; background:#8b5cf6; border-radius:6px; }
        .an-empty { margin:0; font-size:12.5px; color:#9ca3af; line-height:1.45; }
        .an-note {
          font-size:11.5px; color:#9ca3af; line-height:1.5;
          padding:6px 2px 0;
        }
        .an-note code { color:#6d28d9; }

        /* ===== MIVO Signature Royal Purple + Soft Lavender Light Theme ===== */
        body, #root, .layout, .main, .feed, .pad {
          background:#ffffff !important;
          color:#0f0f0f !important;
        }
        .main {
          min-height:100dvh !important;
          padding:0 0 110px !important;
        }
        @media(max-width:768px) {
          .main {
            min-height:100dvh !important;
            padding:0 0 calc(110px + env(safe-area-inset-bottom, 0px)) !important;
          }
        }
        .mivo-header {
          background:#FAF8FF !important;
          color:#0f0f0f !important;
          border-bottom:1px solid #E9D5FF !important;
        }
        .mivo-logo {
          color:#6D28D9 !important;
          display:inline-flex !important;
          align-items:center !important;
          gap:7px !important;
          font-weight:800 !important;
          letter-spacing:-0.4px !important;
        }
        .mivo-logo-badge {
          width:28px;
          height:28px;
          border-radius:9px;
          background:linear-gradient(135deg, #7C3AED, #4F46E5);
          display:inline-grid;
          place-items:center;
          box-shadow:0 2px 8px rgba(109, 40, 217, 0.3);
          flex:none;
        }
        .topicon { color:#5B21B6 !important; }
        .topicon:hover { background:#F3E8FF !important; }
        .mivo-searchbar {
          background:#FAF8FF !important;
          border-bottom:1px solid #E9D5FF !important;
        }
        .side {
          background:#ffffff !important;
          border-right:1px solid #EDE9FE !important;
        }
        .side button { color:#1f2937 !important; }
        .side button:hover { background:#F5F3FF !important; color:#4C1D95 !important; }
        .side button.selected { background:#EDE9FE !important; color:#6D28D9 !important; font-weight:600 !important; }
        .side-backdrop { background:rgba(15,10,30,0.4) !important; }
        .tabs {
          background:#ffffff !important;
          border-bottom:1px solid #EDE9FE !important;
        }
        .tabs button {
          background:#F3E8FF !important;
          color:#4C1D95 !important;
          border:1px solid #E9D5FF !important;
          font-weight:500 !important;
        }
        .tabs button.on {
          background:#6D28D9 !important;
          color:#ffffff !important;
          border-color:#6D28D9 !important;
          box-shadow:0 2px 8px rgba(109, 40, 217, 0.28) !important;
        }
        .tabs button.pluspill {
          background:linear-gradient(135deg, #7C3AED, #4F46E5) !important;
          color:#ffffff !important;
          border-color:transparent !important;
        }
        .feedthumb, .skel-box, .ch-vthumb {
          background:#F5F3FF !important;
        }
        .feedtitle, .ch-name, .ch-topbar-name, .upnext-header {
          color:#0f0f0f !important;
        }
        .feedmeta, .ch-meta, .ch-email, .ch-vsub, .watch-meta-line, .mivo-filter-bar {
          color:#6b7280 !important;
        }
        .ch-link:hover, .watch-meta-ch:hover { color:#6D28D9 !important; }
        .shelfhead-title { color:#0f0f0f !important; }
        .shelfhead-btn, .mivo-clear-btn {
          background:#F3E8FF !important;
          color:#4C1D95 !important;
          border:1px solid #E9D5FF !important;
        }
        .shelfhead-btn:hover { background:#EDE9FE !important; }
        .card-more { color:#6b7280 !important; }
        .card-more:hover { background:#F3E8FF !important; color:#6D28D9 !important; }
        .card-analytics-btn {
          background:#F5F3FF !important;
          color:#6D28D9 !important;
          border:1px solid #DDD6FE !important;
        }
        .dur {
          background:rgba(15,10,30,0.82) !important;
          color:#ffffff !important;
          z-index:2;
          pointer-events:none;
          line-height:1.2;
        }
        .watch-meta-ch { color:#0f0f0f !important; }
        .watch-more-btn { color:#6D28D9 !important; }
        .watch-desc-box {
          background:#F5F3FF !important;
          border:1px solid #EDE9FE !important;
          color:#0f0f0f !important;
        }
        .watch-desc-stats { color:#5B21B6 !important; }
        .watch-sub-pill {
          background:#6D28D9 !important;
          color:#ffffff !important;
        }
        .watch-sub-pill.is-sub {
          background:#F3E8FF !important;
          color:#4C1D95 !important;
          border:1px solid #DDD6FE !important;
        }
        .pillbtn, .pillgroup {
          background:#F5F3FF !important;
          color:#4C1D95 !important;
          border:1px solid #EDE9FE !important;
        }
        .pillgroup .pillbtn { background:transparent !important; color:#4C1D95 !important; border:0 !important; }
        .pillbtn.active { background:#EDE9FE !important; color:#6D28D9 !important; border-color:#C4B5FD !important; }
        .pillbtn.danger { background:#FEE2E2 !important; color:#B91C1C !important; border-color:#FECACA !important; }
        .pilldiv { background:#DDD6FE !important; }
        .comments-preview {
          background:#F5F3FF !important;
          border:1px solid #EDE9FE !important;
          color:#0f0f0f !important;
        }
        .comments-preview:hover { background:#EDE9FE !important; }
        .comments-preview-body { color:#0f0f0f !important; }
        .comments-preview-count { color:#6D28D9 !important; }
        .ch-page { background:#ffffff !important; color:#0f0f0f !important; }
        .ch-avatar-wrap { background:#ffffff !important; }
        .ch-tabs { border-bottom:1px solid #EDE9FE !important; }
        .ch-tabs button { color:#6b7280 !important; }
        .ch-tabs button.on { color:#6D28D9 !important; border-bottom-color:#6D28D9 !important; }
        .ch-vtitle { color:#0f0f0f !important; }
        .ch-sub-btn { background:#6D28D9 !important; color:#ffffff !important; }
        .ch-sub-btn.is-sub { background:#F3E8FF !important; color:#4C1D95 !important; border:1px solid #DDD6FE !important; }
        .bottomnav {
          background:#ffffff !important;
          border-top:1px solid #EDE9FE !important;
          z-index:50 !important;
          box-shadow:0 -2px 12px rgba(109, 40, 217, 0.06) !important;
        }
        .bottomnav button { color:#6b7280 !important; }
        .bottomnav button.on { color:#6D28D9 !important; font-weight:600 !important; }
        .bottomnav button.on .bn-label { color:#6D28D9 !important; }
        .plusbtn {
          background:linear-gradient(135deg, #7C3AED, #4F46E5) !important;
          border:0 !important;
          color:#ffffff !important;
          width:44px !important;
          height:44px !important;
          border-radius:50% !important;
          box-shadow:0 4px 12px rgba(109, 40, 217, 0.36) !important;
        }
        .mivo-toast {
          background:#4C1D95 !important;
          border:1px solid #6D28D9 !important;
          color:#ffffff !important;
        }
        /* ===== Smooth Home Scrolling & Watch/Shorts Pull-to-Refresh Guard ===== */
        html {
          width:100%;
          max-width:100%;
          overflow-x:hidden;
          overflow-y:auto;
          position:relative;
          overscroll-behavior-x:none;
          -webkit-overflow-scrolling:touch;
          -webkit-text-size-adjust:100%;
          text-size-adjust:100%;
          overscroll-behavior-y:auto !important;
          touch-action:manipulation;
        }
        body {
          width:100%;
          max-width:100%;
          overflow-x:hidden;
          overflow-y:visible;
          position:relative;
          overscroll-behavior-x:none;
          -webkit-overflow-scrolling:touch;
          -webkit-text-size-adjust:100%;
          text-size-adjust:100%;
          overscroll-behavior-y:auto !important;
          touch-action:manipulation;
        }
        #root {
          width:100%;
          max-width:100%;
          overflow-x:hidden;
          overflow-y:visible;
          position:relative;
          overscroll-behavior-x:none;
          overscroll-behavior-y:auto !important;
        }
        .layout, .main, .feed {
          overflow-x:clip;
          overflow-y:visible;
          -webkit-overflow-scrolling:touch;
        }
        .is-watching, .watch-player-wrap, .yt-player, .shortsview, .yt-sheet {
          overscroll-behavior-y:contain !important;
        }
        button, nav, .tabs, .tabs button, .bottomnav, .bottomnav button,
        .side button, .topicon, .pillbtn, .watch-sub-pill, .ch-sub-btn,
        .yt-player, .yt-player button, .yt-sheet-row, .shelfcard, .feedthumb {
          -webkit-tap-highlight-color:transparent !important;
          user-select:none !important;
          -webkit-user-select:none !important;
        }
        .watch-player-wrap {
          position:-webkit-sticky !important;
          position:sticky !important;
          top:env(safe-area-inset-top, 0px) !important;
          z-index:50 !important;
          width:100% !important;
          background:#000000 !important;
        }
        body.mivo-auto-fs .watch-player-wrap {
          position:fixed !important;
          inset:0 !important;
          top:0 !important;
          width:100vw !important;
          height:100dvh !important;
          max-width:none !important;
          padding:0 !important;
          margin:0 !important;
          z-index:9999 !important;
          background:#000000 !important;
        }
        body.mivo-auto-fs .bottomnav,
        body.mivo-auto-fs .mivo-header {
          display:none !important;
        }
        .yt-player, .yt-player video, .yt-player iframe, .shortsview, .shortitem, .shortbox {
          background:#000000 !important;
        }
        .yt-sheet {
          background:#ffffff !important;
          color:#0f0f0f !important;
          border-top:1px solid #EDE9FE !important;
        }
        .sheet-handle { background:#DDD6FE !important; }
        .yt-sheet-header { border-bottom:1px solid #EDE9FE !important; }
        .yt-sheet-back, .yt-sheet-row { color:#0f0f0f !important; }
        .yt-sheet-row:hover { background:#F5F3FF !important; }
        .yt-sheet-ico { color:#6D28D9 !important; }
      `}</style>

      {!(playing && !miniPlayer) && !showYouTab && !showSettings && !shortsOpen && !ownerDashOpen && (
      <header className="mivo-header">
        <div className="mivo-header-left">
          <button
            type="button"
            className="topicon mivo-menu-btn"
            aria-label="Toggle sidebar"
            onClick={() => {
              if (window.innerWidth <= 768) {
                setMobileDrawerOpen(o => !o);
              } else {
                setSideCollapsed(c => !c);
              }
            }}
          >
            <Ic d={P.menu} size={22} />
          </button>
          <strong className="mivo-logo" onClick={() => go("Home")}>
            <span className="mivo-logo-badge" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="#ffffff">
                <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z" />
              </svg>
            </span>
            <span>MIVO</span>
          </strong>
        </div>

        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          <button
            type="button"
            className="topicon"
            aria-label="Search"
            onClick={() => { setShowSearch(s => !s); setShowNotifs(false); }}
          >
            <Ic d={P.search} size={22} />
          </button>
          <button
            type="button"
            className="topicon"
            aria-label="Voice search"
            title="Voice search"
            onClick={openVoiceSearch}
          >
            <MicIcon size={20} />
          </button>
          <button
            type="button"
            className="topicon"
            aria-label={unreadNotifsCount > 0 ? `Notifications (${unreadNotifsCount} unread)` : "Notifications"}
            style={{ position: "relative" }}
            onClick={() => {
              const next = !showNotifs;
              setShowNotifs(next);
              setShowSearch(false);
              if (next && userId) void loadNotifications(userId, false);
            }}
          >
            <Ic d={P.bell} size={22} />
            {unreadNotifsCount > 0 && (
              <span
                style={{
                  position: "absolute",
                  top: 3,
                  right: 2,
                  minWidth: 16,
                  height: 16,
                  padding: "0 4px",
                  borderRadius: 999,
                  background: "#DC2626",
                  color: "#FFFFFF",
                  fontSize: 10,
                  fontWeight: 800,
                  lineHeight: "16px",
                  textAlign: "center",
                  border: "1.5px solid #FAF8FF"
                }}
              >
                {unreadNotifsCount > 99 ? "99+" : unreadNotifsCount}
              </span>
            )}
          </button>
        </div>
      </header>
      )}

      {showSearch && !(playing && !miniPlayer) && (
        <div className="mivo-searchbar">
          <input
            autoFocus
            value={search}
            onChange={e => {
              const val = e.target.value;
              setSearch(val);
              if (val.trim() && ((playing && !miniPlayer) || shortsOpen || showUpload || showAuth || active === "Live" || active === "Series")) {
                if (playing && !miniPlayer) setMiniPlayer(true);
                setShortsOpen(false);
                setShowUpload(false);
                setShowAuth(false);
                setActive("Home");
              }
            }}
            placeholder="Search videos, categories, channels..."
            style={{
              ...input, margin: 0, flex: 1, borderRadius: 20,
              padding: "9px 14px", background: "#F5F3FF", color: "#0f0f0f", border: "1px solid #DDD6FE"
            }}
          />
          <button
            type="button"
            aria-label="Voice search"
            title="Voice search (Hindi / English)"
            onClick={openVoiceSearch}
            style={{
              width: 36,
              height: 36,
              borderRadius: "50%",
              background: "#F3E8FF",
              border: "1px solid #DDD6FE",
              color: "#6D28D9",
              display: "grid",
              placeItems: "center",
              flex: "none",
              cursor: "pointer"
            }}
          >
            <MicIcon size={18} />
          </button>
          <button
            type="button"
            className="topicon"
            aria-label="Close search"
            onClick={() => {
              if (search) setSearch("");
              else setShowSearch(false);
            }}
          >
            <Ic d={P.close} size={20} />
          </button>
        </div>
      )}

      {((isOffline && (Boolean(playing && !miniPlayer) || shortsOpen || Boolean(selectedChannel) || showYouTab)) || backOnlineToast) && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: "fixed",
            left: "50%",
            transform: "translateX(-50%)",
            bottom: 66,
            zIndex: 90,
            maxWidth: "calc(100vw - 24px)",
            padding: "8px 14px",
            borderRadius: 999,
            background: isOffline ? "#1F2937" : "#065F46",
            color: "#FFFFFF",
            fontSize: 12.5,
            fontWeight: 600,
            boxShadow: "0 8px 20px rgba(0,0,0,0.22)",
            display: "flex",
            alignItems: "center",
            gap: 8
          }}
        >
          <span>{isOffline ? "You are offline — showing saved content" : "Back online — syncing..."}</span>
          {isOffline && (
            <button
              type="button"
              onClick={() => {
                if (typeof navigator !== "undefined" && navigator.onLine !== false) {
                  setIsOffline(false);
                  void loadVideos(videosCountRef.current > 0);
                  if (userId) void loadNotifications(userId, true);
                }
              }}
              style={{
                background: "rgba(255,255,255,0.18)",
                color: "#FFFFFF",
                border: 0,
                borderRadius: 999,
                padding: "3px 9px",
                fontSize: 11.5,
                fontWeight: 700,
                cursor: "pointer"
              }}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {showNotifs && (
        <div style={{
          position: "fixed", top: 60, right: 10, zIndex: 95,
          width: 330, maxWidth: "calc(100vw - 20px)",
          maxHeight: "70vh", overflowY: "auto",
          background: "#ffffff", border: "1px solid #E9D5FF",
          borderRadius: 14, padding: 14, color: "#0f0f0f",
          boxShadow: "0 12px 32px rgba(109, 40, 217, 0.18)"
        }}>
          <div style={{
            display: "flex", justifyContent: "space-between",
            alignItems: "center", gap: 8, marginBottom: 8
          }}>
            <strong style={{ color: "#4C1D95", fontSize: 15 }}>
              Notifications{unreadNotifsCount > 0 ? ` (${unreadNotifsCount})` : ""}
            </strong>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {userId && unreadNotifsCount > 0 && (
                <button
                  type="button"
                  disabled={notifsBusy}
                  onClick={async () => {
                    if (!supabase || !userId || notifsBusy) return;
                    setNotifsBusy(true);
                    const res = await markAllNotificationsRead(
                      supabase as unknown as Parameters<typeof markAllNotificationsRead>[0],
                      userId
                    );
                    setNotifsBusy(false);
                    if (res.ok) {
                      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
                      setUnreadNotifsCount(0);
                    }
                  }}
                  style={{
                    background: "#F3E8FF",
                    border: "1px solid #DDD6FE",
                    color: "#6D28D9",
                    borderRadius: 999,
                    padding: "3px 9px",
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: "pointer"
                  }}
                >
                  Mark all read
                </button>
              )}
              <button
                type="button"
                aria-label="Close notifications"
                style={{ background: "none", border: 0, color: "#5B21B6", fontSize: 18, cursor: "pointer" }}
                onClick={() => setShowNotifs(false)}
              >✕</button>
            </div>
          </div>

          {!userId ? (
            <p style={{ color: "#6b7280", fontSize: 13, margin: 0 }}>
              Sign in to see subscription and new video alerts.
            </p>
          ) : notifsLoading && notifications.length === 0 ? (
            <p style={{ color: "#6b7280", fontSize: 13, margin: 0 }}>Loading notifications...</p>
          ) : notifsError ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <p style={{ color: "#B91C1C", fontSize: 12.5, margin: 0, lineHeight: 1.4 }}>
                {notifsNeedsSql
                  ? "Notifications table is not set up in Supabase yet. Run supabase/notifications_offline_counts.sql in Supabase SQL Editor."
                  : notifsError}
              </p>
              <button
                type="button"
                onClick={() => void loadNotifications(userId, false)}
                style={{
                  alignSelf: "flex-start",
                  background: "#6D28D9",
                  color: "#FFFFFF",
                  border: 0,
                  borderRadius: 999,
                  padding: "5px 12px",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer"
                }}
              >
                Retry
              </button>
            </div>
          ) : notifications.length === 0 ? (
            <p style={{ color: "#6b7280", fontSize: 13, margin: 0 }}>
              अभी कोई नई सूचना नहीं है।
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {notifications.map(n => (
                <div
                  key={n.id}
                  onClick={async () => {
                    if (!n.is_read && supabase && userId) {
                      const res = await markNotificationRead(
                        supabase as unknown as Parameters<typeof markNotificationRead>[0],
                        userId,
                        n.id
                      );
                      if (res.ok) {
                        setNotifications(prev => prev.map(item => (item.id === n.id ? { ...item, is_read: true } : item)));
                        setUnreadNotifsCount(c => Math.max(0, c - 1));
                      }
                    }
                    setShowNotifs(false);
                    if (n.video_id) {
                      const found = videos.find(v => v.id === n.video_id);
                      if (found) {
                        if (found.is_short) openShorts(found);
                        else void playVideo(found);
                        return;
                      }
                    }
                    const chId = n.channel_id || n.actor_id;
                    if (chId) {
                      openChannel({ user_id: chId, channel_name: null });
                    }
                  }}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 8,
                    padding: "9px 10px",
                    borderRadius: 10,
                    background: n.is_read ? "#FFFFFF" : "#F5F3FF",
                    border: n.is_read ? "1px solid #F3F4F6" : "1px solid #DDD6FE",
                    cursor: "pointer"
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      marginTop: 5,
                      flex: "none",
                      background: n.is_read ? "transparent" : "#6D28D9"
                    }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: n.is_read ? 600 : 700, color: "#0F0F0F", lineHeight: 1.3 }}>
                      {n.title}
                    </div>
                    {n.body && (
                      <div style={{ fontSize: 12, color: "#4B5563", marginTop: 2, lineHeight: 1.35 }}>
                        {n.body}
                      </div>
                    )}
                    <div style={{ fontSize: 11, color: "#6B7280", marginTop: 3 }}>
                      {timeAgo(n.created_at)}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Delete notification"
                    onClick={async e => {
                      e.stopPropagation();
                      if (!supabase || !userId) return;
                      const res = await deleteNotification(
                        supabase as unknown as Parameters<typeof deleteNotification>[0],
                        userId,
                        n.id
                      );
                      if (res.ok) {
                        setNotifications(prev => prev.filter(item => item.id !== n.id));
                        if (!n.is_read) setUnreadNotifsCount(c => Math.max(0, c - 1));
                      }
                    }}
                    style={{
                      background: "none",
                      border: 0,
                      color: "#9CA3AF",
                      fontSize: 14,
                      padding: "0 2px",
                      cursor: "pointer"
                    }}
                  >✕</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="layout">
        {mobileDrawerOpen && (
          <div
            className="side-backdrop"
            aria-hidden="true"
            onClick={() => setMobileDrawerOpen(false)}
          />
        )}
        <aside
          className={
            "side" +
            (sideCollapsed && !mobileDrawerOpen ? " collapsed" : "") +
            (mobileDrawerOpen ? " mobile-open" : "")
          }
          aria-label="Sidebar navigation"
        >
          <div className="side-drawer-head">
            <strong
              className="mivo-logo"
              style={{ fontSize: 20 }}
              onClick={() => go("Home")}
            >
              MIVO
            </strong>
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setMobileDrawerOpen(false)}
              style={{
                background: "#F3E8FF",
                color: "#fff",
                border: 0,
                borderRadius: "50%",
                width: 32,
                height: 32,
                fontSize: 16,
                cursor: "pointer"
              }}
            >
              ✕
            </button>
          </div>
          {navigation.map(item => (
            <button
              key={item}
              type="button"
              title={item}
              className={active === item ? "selected" : ""}
              onClick={() => go(item)}
            >
              <span style={{ display: "flex", flex: "none" }}>
                {item === "Shorts" ? (
                  <ShortsIcon size={20} />
                ) : (
                  <Ic
                    size={20}
                    d={
                      item === "Home" ? P.home :
                      item === "Subscriptions" ? P.subs :
                      item === "History" ? P.history :
                      item === "Playlists" ? P.playlist :
                      item === "Your Channel" ? P.user :
                      item === "Explore" ? P.explore :
                      item === "Series" ? P.series :
                      P.live
                    }
                  />
                )}
              </span>
              <span className="side-label">
                {sideCollapsed && !mobileDrawerOpen && item === "Subscriptions" ? "Subs" :
                 sideCollapsed && !mobileDrawerOpen && item === "Your Channel" ? "You" : item}
              </span>
            </button>
          ))}
          <button
            type="button"
            title="Monetization"
            className={showMonetization ? "selected" : ""}
            onClick={() => openMonetization()}
          >
            <span style={{ display: "flex", flex: "none" }}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="M9 8h6M9 11h6M13 8a3 3 0 0 1 0 6H9l5 4" />
              </svg>
            </span>
            <span className="side-label">Monetization</span>
          </button>
          {pwa.canInstall && (
            <button
              type="button"
              title="Install App"
              onClick={() => {
                setMobileDrawerOpen(false);
                pwa.promptInstall();
              }}
            >
              <span style={{ display: "flex", flex: "none" }}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#c4b5fd" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
              </span>
              <span className="side-label" style={{ color: "#e9d5ff" }}>Install App</span>
            </button>
          )}
          {userId && (
            <button
              type="button"
              title="Logout"
              onClick={() => {
                setMobileDrawerOpen(false);
                logOut();
              }}
            >
              <span style={{ display: "flex", flex: "none" }}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#DC2626" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <polyline points="16 17 21 12 16 7" />
                  <line x1="21" y1="12" x2="9" y2="12" />
                </svg>
              </span>
              <span className="side-label" style={{ color: "#DC2626", fontWeight: 700 }}>Logout</span>
            </button>
          )}
          {(!sideCollapsed || mobileDrawerOpen) && (
            <SiteFooter compact onOpenPage={openInfoPage} />
          )}
        </aside>

        <main className="main">

          {showFeed && (
            <div className={`tabs${showSearch ? " tabs-below-search" : ""}`}>
              <button onClick={openUpload} aria-label="Upload"
                style={{ color: "#fff", fontSize: 18 }} className="pluspill">＋</button>
              {topTabs.map(t => (
                <button key={t}
                  className={tabSelected(t) ? "on" : ""}
                  onClick={() => pickTab(t)}>
                  {t}
                </button>
              ))}
            </div>
          )}

          {showAuth && (
            <section className="pad" style={{ position: "relative", zIndex: 5 }}>
              <div style={{ maxWidth: 440, margin: "12px auto", background: "#FFFFFF", padding: 22, borderRadius: 16, border: "1px solid #E9D5FF", boxShadow: "0 6px 24px rgba(109,40,217,0.08)", position: "relative", zIndex: 6 }}>
                {/* Mode: RESET NEW PASSWORD */}
                {authMode === "reset" && (
                  <form
                    onSubmit={e => {
                      e.preventDefault();
                      if (!busy) saveNewPassword();
                    }}
                  >
                    <h2 style={{ margin: "0 0 6px", fontSize: 21, color: "#0f0f0f" }}>नया password बनाओ</h2>
                    <p style={{ margin: "0 0 14px", fontSize: 13, color: "#6b7280", lineHeight: 1.45 }}>
                      अपना नया password लिखें। Save करते ही आप सीधे लॉग-इन हो जाएँगे।
                    </p>

                    <div className="auth-pwd-wrap">
                      <input
                        style={input}
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        placeholder="नया Password (कम से कम 6 अक्षर)"
                        value={newPassword}
                        onChange={e => setNewPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        className="auth-eye-btn"
                        onClick={() => setShowPassword(s => !s)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? "Hide" : "Show"}
                      </button>
                    </div>

                    <input
                      style={input}
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="Password दोबारा लिखें"
                      value={confirmPassword}
                      onChange={e => setConfirmPassword(e.target.value)}
                    />

                    {authMsg && (
                      <p role="alert" className={`auth-msg-box is-${getAuthMsgTone(authMsg)}`}>
                        {authMsg}
                      </p>
                    )}

                    <button
                      type="submit"
                      style={{ ...button, width: "100%", margin: "16px 0 0", padding: "12px 16px", fontWeight: 700, borderRadius: 22 }}
                      disabled={busy || googleBusy}
                    >
                      {busy ? "Save हो रहा है..." : "Password save करें और Login करें"}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode("login");
                        setAuthMsg("");
                      }}
                      style={{ width: "100%", background: "none", border: 0, color: "#6d28d9", fontSize: 13, fontWeight: 600, marginTop: 12, cursor: "pointer" }}
                    >
                      Login screen पर जाएँ
                    </button>
                  </form>
                )}

                {/* Mode: FORGOT PASSWORD */}
                {authMode === "forgot" && (
                  <form
                    onSubmit={e => {
                      e.preventDefault();
                      if (!busy) forgotPassword();
                    }}
                  >
                    <h2 style={{ margin: "0 0 6px", fontSize: 21, color: "#0f0f0f" }}>Password reset करें</h2>
                    <p style={{ margin: "0 0 12px", fontSize: 13, color: "#6b7280", lineHeight: 1.45 }}>
                      अपना registered Email डालें — हम नया password बनाने का link भेजेंगे।
                    </p>

                    <input
                      style={input}
                      type="email"
                      name="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder="Gmail / Email"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                    />

                    {authMsg && (
                      <p role="alert" className={`auth-msg-box is-${getAuthMsgTone(authMsg)}`}>
                        {authMsg}
                      </p>
                    )}

                    <button
                      type="submit"
                      style={{ ...button, width: "100%", margin: "16px 0 0", padding: "12px 16px", fontWeight: 700, borderRadius: 22 }}
                      disabled={busy || googleBusy}
                    >
                      {busy ? "भेजा जा रहा है..." : "Reset link भेजें"}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode("login");
                        setAuthMsg("");
                      }}
                      style={{ width: "100%", background: "none", border: 0, color: "#6d28d9", fontSize: 13, fontWeight: 600, marginTop: 12, cursor: "pointer" }}
                    >
                      ‹ वापस Login पर जाएँ
                    </button>
                  </form>
                )}

                {/* Mode: LOGIN (ONLY Email & Password + Google) */}
                {authMode === "login" && (
                  <form
                    onSubmit={e => {
                      e.preventDefault();
                      if (!busy && !googleBusy) logIn();
                    }}
                  >
                    <h2 style={{ margin: "0 0 14px", fontSize: 22, color: "#0f0f0f" }}>Login</h2>

                    <button
                      type="button"
                      className="auth-google-btn"
                      disabled={busy || googleBusy}
                      aria-busy={googleBusy}
                      onClick={loginWithGoogle}
                    >
                      {googleBusy ? (
                        <span className="auth-google-spin" aria-hidden="true" />
                      ) : (
                        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                          <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.64v3h3.88c2.27-2.09 3.54-5.17 3.54-8.88z" />
                          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.1A12 12 0 0 0 12 24z" />
                          <path fill="#FBBC05" d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.38-2.29v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l3.99-3.1z" />
                          <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l3.99 3.1C6.23 6.86 8.88 4.75 12 4.75z" />
                        </svg>
                      )}
                      <span>{googleBusy ? "Google पेज खुल रहा है..." : "Continue with Google"}</span>
                    </button>

                    {authMsg && (
                      <p role="alert" className={`auth-msg-box is-${getAuthMsgTone(authMsg)}`}>
                        {authMsg}
                      </p>
                    )}

                    <div style={{ textAlign: "center", color: "#6b7280", fontSize: 12, margin: "10px 0 4px" }}>
                      — या Email और Password से —
                    </div>

                    <input
                      style={input}
                      type="email"
                      name="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder="Email"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                    />

                    <div className="auth-pwd-wrap">
                      <input
                        style={input}
                        type={showPassword ? "text" : "password"}
                        name="password"
                        autoComplete="current-password"
                        placeholder="Password"
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        className="auth-eye-btn"
                        onClick={() => setShowPassword(s => !s)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? "Hide" : "Show"}
                      </button>
                    </div>

                    <div style={{ textAlign: "right", marginTop: 8 }}>
                      <button
                        type="button"
                        disabled={busy || googleBusy}
                        onClick={() => {
                          setAuthMode("forgot");
                          setAuthMsg("");
                        }}
                        style={{ background: "none", border: 0, color: "#6d28d9", fontSize: 12.5, fontWeight: 600, padding: 0, cursor: "pointer" }}
                      >
                        Forgot password?
                      </button>
                    </div>

                    <button
                      type="submit"
                      style={{ ...button, width: "100%", margin: "14px 0 0", padding: "12px 16px", fontWeight: 700, borderRadius: 22 }}
                      disabled={busy || googleBusy}
                    >
                      {busy ? "Login हो रहा है..." : "Login"}
                    </button>

                    <div style={{ textAlign: "center", fontSize: 13, color: "#6b7280", marginTop: 14 }}>
                      नया account बनाना है?{" "}
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode("signup");
                          setAuthMsg("");
                        }}
                        style={{ background: "none", border: 0, color: "#6d28d9", fontWeight: 700, padding: 0, cursor: "pointer" }}
                      >
                        Sign Up करें
                      </button>
                    </div>

                    <button
                      type="button"
                      style={{ width: "100%", background: "none", border: 0, color: "#6b7280", fontSize: 12.5, marginTop: 10, cursor: "pointer" }}
                      onClick={() => {
                        setShowAuth(false);
                        setAuthMsg("");
                      }}
                    >
                      Cancel
                    </button>
                  </form>
                )}

                {/* Mode: SIGN UP */}
                {authMode === "signup" && (
                  <form
                    onSubmit={e => {
                      e.preventDefault();
                      if (!busy && !googleBusy) signUp();
                    }}
                  >
                    <h2 style={{ margin: "0 0 14px", fontSize: 22, color: "#0f0f0f" }}>नया account बनाएँ</h2>

                    <button
                      type="button"
                      className="auth-google-btn"
                      disabled={busy || googleBusy}
                      aria-busy={googleBusy}
                      onClick={loginWithGoogle}
                    >
                      {googleBusy ? (
                        <span className="auth-google-spin" aria-hidden="true" />
                      ) : (
                        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                          <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.64v3h3.88c2.27-2.09 3.54-5.17 3.54-8.88z" />
                          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.1A12 12 0 0 0 12 24z" />
                          <path fill="#FBBC05" d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.38-2.29v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l3.99-3.1z" />
                          <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l3.99 3.1C6.23 6.86 8.88 4.75 12 4.75z" />
                        </svg>
                      )}
                      <span>{googleBusy ? "Google पेज खुल रहा है..." : "Continue with Google"}</span>
                    </button>

                    {authMsg && (
                      <p role="alert" className={`auth-msg-box is-${getAuthMsgTone(authMsg)}`}>
                        {authMsg}
                      </p>
                    )}

                    <div style={{ textAlign: "center", color: "#6b7280", fontSize: 12, margin: "10px 0 4px" }}>
                      — या Email से नया account बनाएँ —
                    </div>

                    <input
                      style={input}
                      type="text"
                      name="fullName"
                      autoComplete="name"
                      placeholder="आपका नाम"
                      value={fullName}
                      onChange={e => setFullName(e.target.value)}
                    />

                    <input
                      style={input}
                      type="email"
                      name="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder="Gmail / Email"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                    />

                    <div className="auth-pwd-wrap">
                      <input
                        style={input}
                        type={showPassword ? "text" : "password"}
                        name="password"
                        autoComplete="new-password"
                        placeholder="Password (कम से कम 6 अक्षर)"
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        className="auth-eye-btn"
                        onClick={() => setShowPassword(s => !s)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? "Hide" : "Show"}
                      </button>
                    </div>

                    <input
                      style={input}
                      type="url"
                      name="photoUrl"
                      placeholder="Profile Photo URL (optional)"
                      value={photoUrl}
                      onChange={e => setPhotoUrl(e.target.value)}
                    />

                    <button
                      type="submit"
                      style={{ ...button, width: "100%", margin: "14px 0 0", padding: "12px 16px", fontWeight: 700, borderRadius: 22 }}
                      disabled={busy || googleBusy}
                    >
                      {busy ? "Account बन रहा है..." : "Sign Up"}
                    </button>

                    <div style={{ textAlign: "center", fontSize: 13, color: "#6b7280", marginTop: 14 }}>
                      पहले से account है?{" "}
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode("login");
                          setAuthMsg("");
                        }}
                        style={{ background: "none", border: 0, color: "#6d28d9", fontWeight: 700, padding: 0, cursor: "pointer" }}
                      >
                        Login करें
                      </button>
                    </div>

                    <button
                      type="button"
                      style={{ width: "100%", background: "none", border: 0, color: "#6b7280", fontSize: 12.5, marginTop: 10, cursor: "pointer" }}
                      onClick={() => {
                        setShowAuth(false);
                        setAuthMsg("");
                      }}
                    >
                      Cancel
                    </button>
                  </form>
                )}
              </div>
            </section>
          )}

          {showUpload && (
            <section className="pad" style={{ paddingBottom: 92 }}>
              {uploadKind === "short" && uploadSource === "file" && uploadStep === "trim" && file && videoPreview ? (
                <React.Suspense fallback={null}>
                <ShortTrimStep
                  file={file}
                  videoUrl={videoPreview}
                  maxDurationSec={60}
                  onBack={() => {
                    galleryShortRef.current?.click();
                  }}
                  onClose={() => {
                    resetUploadForm();
                    setShowUpload(false);
                  }}
                  onDone={handleShortTrimDone}
                />
                </React.Suspense>
              ) : (
              <form
                onSubmit={e => {
                  e.preventDefault();
                  if (!busy && !uploadInFlightRef.current) uploadVideo();
                }}
                style={{
                  maxWidth: 560,
                  margin: "0 auto",
                  background: "#FFFFFF",
                  border: "1px solid #DDD6FE",
                  padding: 16,
                  borderRadius: 18,
                  boxShadow: "0 8px 28px rgba(76, 29, 149, 0.08)"
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                    {uploadKind === "short" && uploadSource === "file" && file && videoPreview && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setUploadStep("trim")}
                        aria-label="Back to trim"
                        style={{
                          background: "#F3E8FF",
                          color: "#4C1D95",
                          border: "1px solid #DDD6FE",
                          borderRadius: "50%",
                          width: 34,
                          height: 34,
                          cursor: "pointer",
                          fontSize: 16,
                          fontWeight: 700,
                          display: "grid",
                          placeItems: "center",
                          flex: "none"
                        }}
                      >
                        ←
                      </button>
                    )}
                    <div style={{ minWidth: 0 }}>
                      <h2 style={{ margin: 0, fontSize: 18, color: "#0F0F0F", fontWeight: 800 }}>
                        {uploadSource === "youtube"
                          ? "YouTube Link जोड़ें"
                          : uploadKind === "short"
                            ? "Short की जानकारी"
                            : uploadKind === "audio"
                              ? "Audio की जानकारी"
                              : "Video की जानकारी"}
                      </h2>
                      <p style={{ color: "#4B5563", fontSize: 12.5, margin: "2px 0 0", fontWeight: 500 }}>
                        {uploadSource === "youtube"
                          ? "YouTube Video / Shorts लिंक"
                          : uploadKind === "short"
                            ? "9:16 Short"
                            : uploadKind === "audio"
                              ? "ऑडियो (MP3 / M4A / WAV)"
                              : "16:9 Video"}{" "}
                        · {userId ? profileInfoOf(userId).handle : "@creator"}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Close upload"
                    disabled={busy}
                    onClick={() => {
                      resetUploadForm();
                      setShowUpload(false);
                    }}
                    style={{
                      background: "#F3E8FF",
                      color: "#4C1D95",
                      border: "1px solid #DDD6FE",
                      borderRadius: "50%",
                      width: 36,
                      height: 36,
                      cursor: "pointer",
                      fontSize: 17,
                      fontWeight: 800,
                      display: "grid",
                      placeItems: "center",
                      flex: "none"
                    }}
                  >
                    ✕
                  </button>
                </div>

                {trimNote && (
                  <p
                    style={{
                      margin: "0 0 12px",
                      padding: "8px 12px",
                      borderRadius: 10,
                      background: "#F5F3FF",
                      border: "1px solid #DDD6FE",
                      color: "#4C1D95",
                      fontSize: 12.5,
                      fontWeight: 600
                    }}
                  >
                    {trimNote}
                  </p>
                )}

                {/* Always-mounted file input so users can swap files cleanly from the compact pill */}
                <input
                  ref={fileRef}
                  type="file"
                  accept="video/*,audio/*,.mp4,.webm,.mov,.mp3,.m4a,.wav,.ogg,.mkv"
                  disabled={busy}
                  style={{ display: "none" }}
                  onChange={e => onPickVideo(e.target.files?.[0] || null)}
                />

                {/* Show Format/Source switchers and large picker ONLY when no file has been chosen yet */}
                {uploadSource === "file" && !file && (
                  <>
                {/* Video / Audio Format Switcher: Long Video (16:9) vs Shorts (9:16) vs Audio (MP3) */}
                <div
                  role="tablist"
                  aria-label="Upload format"
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr 1fr",
                    gap: 6,
                    marginBottom: 10,
                    background: "#F5F3FF",
                    padding: 4,
                    borderRadius: 12,
                    border: "1px solid rgba(124, 58, 237, 0.35)"
                  }}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={uploadKind === "long"}
                    disabled={busy}
                    onClick={() => setUploadKind("long")}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 4,
                      padding: "9px 6px",
                      borderRadius: 9,
                      fontSize: 11.5,
                      fontWeight: 700,
                      border: 0,
                      cursor: "pointer",
                      background: uploadKind === "long" ? "linear-gradient(90deg, #7C3AED 0%, #6366F1 100%)" : "transparent",
                      color: uploadKind === "long" ? "#fff" : "#5B21B6",
                      transition: "all 0.2s ease"
                    }}
                  >
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="2" y="5" width="20" height="14" rx="2.5" />
                    </svg>
                    Video
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={uploadKind === "short"}
                    disabled={busy}
                    onClick={() => setUploadKind("short")}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 4,
                      padding: "9px 6px",
                      borderRadius: 9,
                      fontSize: 11.5,
                      fontWeight: 700,
                      border: 0,
                      cursor: "pointer",
                      background: uploadKind === "short" ? "linear-gradient(90deg, #7C3AED 0%, #6366F1 100%)" : "transparent",
                      color: uploadKind === "short" ? "#fff" : "#5B21B6",
                      transition: "all 0.2s ease"
                    }}
                  >
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="6" y="2" width="12" height="20" rx="2.5" />
                    </svg>
                    Shorts
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={uploadKind === "audio"}
                    disabled={busy}
                    onClick={() => {
                      setUploadKind("audio");
                      setUploadSource("file");
                      setUploadCategory(prev => (prev === "Comedy" ? "Music" : prev));
                      setUploadMsg("");
                    }}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 4,
                      padding: "9px 6px",
                      borderRadius: 9,
                      fontSize: 11.5,
                      fontWeight: 700,
                      border: 0,
                      cursor: "pointer",
                      background: uploadKind === "audio" ? "linear-gradient(90deg, #7C3AED 0%, #6366F1 100%)" : "transparent",
                      color: uploadKind === "audio" ? "#fff" : "#5B21B6",
                      transition: "all 0.2s ease"
                    }}
                  >
                    <span aria-hidden="true">🎧</span>
                    Audio (MP3)
                  </button>
                </div>

                {/* Source mode switcher */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 8,
                    marginBottom: 14,
                    background: "#F5F3FF",
                    padding: 4,
                    borderRadius: 12,
                    border: "1px solid #DDD6FE"
                  }}
                >
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setUploadSource("youtube");
                      setUploadMsg("");
                    }}
                    style={{
                      padding: "8px 10px",
                      borderRadius: 9,
                      fontSize: 12.5,
                      fontWeight: 700,
                      border: 0,
                      cursor: "pointer",
                      background: "transparent",
                      color: "#5B21B6"
                    }}
                  >
                    Import Video Link
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setUploadSource("file");
                      setUploadMsg("");
                    }}
                    style={{
                      padding: "8px 10px",
                      borderRadius: 9,
                      fontSize: 12.5,
                      fontWeight: 700,
                      border: 0,
                      cursor: "pointer",
                      background: "#6D28D9",
                      color: "#ffffff"
                    }}
                  >
                    Upload File
                  </button>
                </div>
                </>
                )}

                {/* Large, Prominent File Upload Card (shown only when picking a file directly) */}
                {uploadSource === "file" && !file && (
                  <div style={{ marginBottom: 14 }}>
                    <div
                      role="button"
                      tabIndex={busy ? -1 : 0}
                      aria-label="Tap to Select Video or Audio File from Gallery"
                      aria-disabled={busy}
                      onClick={() => {
                        if (!busy) fileRef.current?.click();
                      }}
                      onKeyDown={e => {
                        if (!busy && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          fileRef.current?.click();
                        }
                      }}
                      style={{
                        width: "100%",
                        minHeight: 120,
                        padding: "18px 16px",
                        borderRadius: 16,
                        border: "2px dashed #7C3AED",
                        background: file ? "#F5F3FF" : "#FAF5FF",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        textAlign: "center",
                        gap: 8,
                        cursor: busy ? "not-allowed" : "pointer",
                        opacity: busy ? 0.72 : 1,
                        boxSizing: "border-box",
                        transition: "background 0.18s ease, border-color 0.18s ease"
                      }}
                    >
                      <div
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: "50%",
                          background: "linear-gradient(135deg, #7C3AED 0%, #4F46E5 100%)",
                          display: "grid",
                          placeItems: "center",
                          color: "#ffffff",
                          boxShadow: "0 4px 12px rgba(109, 40, 217, 0.28)",
                          flex: "none"
                        }}
                      >
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                          <polyline points="17 8 12 3 7 8" />
                          <line x1="12" y1="3" x2="12" y2="15" />
                        </svg>
                      </div>
                      <div style={{ fontSize: 14.5, fontWeight: 700, color: "#4C1D95", lineHeight: 1.3 }}>
                        Tap to Select Video or Audio File from Gallery
                      </div>
                      <div style={{ fontSize: 12, color: "#6D28D9", fontWeight: 500 }}>
                        Supported: MP4, WebM, MOV, MP3 · Any file size
                      </div>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        marginTop: 6
                      }}
                    >
                      <p style={{ color: "#6B7280", fontSize: 11.5, margin: 0 }}>
                        {uploadKind === "audio"
                          ? "Supports background & lock-screen audio playback. Tap \"Change Thumbnail\" below to add cover art."
                          : "Thumbnail is auto-captured at 1.0s for videos. Tap \"Change Thumbnail\" below for a custom cover."}
                      </p>
                      {file && !busy && (
                        <button
                          type="button"
                          onClick={clearVideo}
                          style={{
                            background: "none",
                            border: 0,
                            color: "#B91C1C",
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: "pointer",
                            flex: "none",
                            padding: "2px 4px"
                          }}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Hidden gallery picker for Change Thumbnail button */}
                <input
                  ref={thumbRef}
                  type="file"
                  accept="image/*"
                  disabled={busy}
                  style={{ display: "none" }}
                  onChange={e => onPickThumb(e.target.files?.[0] || null)}
                />

                {/* Dynamic Live Video & Thumbnail Preview Card (16:9 Long Video vs 9:16 Shorts) */}
                {(() => {
                  const isShortPreview = uploadKind === "short";
                  const previewImg =
                    thumbPreview ||
                    (uploadSource === "file" ? autoThumbPreview : "") ||
                    (uploadSource === "youtube" && youtubeVideoId ? youtubeAutoThumb : "");
                  const showFileFrame =
                    !previewImg && uploadSource === "file" && Boolean(videoPreview);
                  const creatorInfo = userId ? profileInfoOf(userId) : null;
                  const creatorHandle = creatorInfo ? creatorInfo.handle : "@creator";
                  const creatorDisplayName = creatorInfo ? creatorInfo.name : "Your Channel";

                  return (
                    <div
                      style={{
                        marginBottom: 14,
                        display: "flex",
                        justifyContent: "center"
                      }}
                    >
                      <div
                        style={{
                          width: "100%",
                          maxWidth: isShortPreview ? 236 : "100%",
                          background: "#F5F3FF",
                          border: "1px solid rgba(124, 58, 237, 0.42)",
                          borderRadius: isShortPreview ? 16 : 14,
                          overflow: "hidden",
                          transition: "max-width 0.28s ease, border-radius 0.28s ease",
                          boxShadow: isShortPreview ? "0 12px 30px rgba(0,0,0,0.45)" : "none"
                        }}
                      >
                        <div
                          style={{
                            position: "relative",
                            width: "100%",
                            aspectRatio: isShortPreview ? "9 / 16" : "16 / 9",
                            background: "#EDE9FE",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            overflow: "hidden",
                            transition: "aspect-ratio 0.28s ease"
                          }}
                        >
                          {previewImg ? (
                            <img
                              src={previewImg}
                              alt="Thumbnail preview"
                              onLoad={e => {
                                if (
                                  !thumbPreview &&
                                  uploadSource === "youtube" &&
                                  youtubeVideoId
                                ) {
                                  const fb = getYouTubeFallbackThumbnailUrl(youtubeVideoId);
                                  if (
                                    (e.currentTarget.naturalWidth === 0 || e.currentTarget.naturalWidth === 120) &&
                                    e.currentTarget.src !== fb
                                  ) {
                                    e.currentTarget.src = fb;
                                  }
                                }
                              }}
                              onError={e => {
                                if (
                                  !thumbPreview &&
                                  uploadSource === "youtube" &&
                                  youtubeVideoId
                                ) {
                                  const fb = getYouTubeFallbackThumbnailUrl(youtubeVideoId);
                                  if (e.currentTarget.src !== fb) {
                                    e.currentTarget.src = fb;
                                  }
                                }
                              }}
                              style={{
                                width: "100%",
                                height: "100%",
                                objectFit: "cover",
                                display: "block"
                              }}
                            />
                          ) : showFileFrame ? (
                            <video
                              src={`${videoPreview}#t=0.1`}
                              preload="metadata"
                              muted
                              playsInline
                              style={{
                                width: "100%",
                                height: "100%",
                                objectFit: "contain",
                                background: "#000",
                                display: "block"
                              }}
                            />
                          ) : (
                            <div
                              style={{
                                textAlign: "center",
                                padding: "16px",
                                color: "#71717a",
                                fontSize: 12.5
                              }}
                            >
                              <svg
                                viewBox="0 0 24 24"
                                width="32"
                                height="32"
                                fill="none"
                                stroke="#a78bfa"
                                strokeWidth="1.7"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                style={{ marginBottom: 6, opacity: 0.75 }}
                              >
                                {isShortPreview ? (
                                  <rect x="6" y="2" width="12" height="20" rx="2.5" />
                                ) : (
                                  <rect x="2" y="5" width="20" height="14" rx="3" />
                                )}
                                <polygon points="10 9 15 12 10 15 10 9" fill="#a78bfa" stroke="none" />
                              </svg>
                              <div>
                                {isShortPreview ? "9:16 Shorts preview" : "16:9 Live preview"}
                              </div>
                            </div>
                          )}

                          {/* Format pill on top-left */}
                          <span
                            style={{
                              position: "absolute",
                              top: 8,
                              left: 8,
                              padding: "3px 8px",
                              borderRadius: 999,
                              background: "rgba(0,0,0,0.68)",
                              color: "#e9d5ff",
                              fontSize: 10.5,
                              fontWeight: 700,
                              border: "1px solid rgba(167, 139, 250, 0.35)",
                              pointerEvents: "none"
                            }}
                          >
                            {isShortPreview ? "Shorts 9:16" : "Video 16:9"}
                          </span>

                          {thumbPreview && !busy && (
                            <button
                              type="button"
                              onClick={clearThumb}
                              aria-label="Reset custom thumbnail"
                              style={{
                                position: "absolute",
                                top: 8,
                                right: 8,
                                width: 28,
                                height: 28,
                                borderRadius: "50%",
                                background: "rgba(0,0,0,0.75)",
                                color: "#fff",
                                border: "1px solid rgba(255,255,255,0.22)",
                                fontSize: 13,
                                cursor: "pointer",
                                display: "grid",
                                placeItems: "center",
                                zIndex: 4
                              }}
                            >
                              ✕
                            </button>
                          )}

                          {/* Change Thumbnail button (visible & functional in BOTH 16:9 and 9:16 modes) */}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => thumbRef.current?.click()}
                            style={{
                              position: "absolute",
                              right: isShortPreview ? 8 : 10,
                              bottom: isShortPreview ? "auto" : 10,
                              top: isShortPreview ? (thumbPreview && !busy ? 42 : 8) : "auto",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                              padding: isShortPreview ? "5px 10px" : "7px 12px",
                              borderRadius: 999,
                              background: "rgba(15, 13, 24, 0.88)",
                              backdropFilter: "blur(6px)",
                              border: "1px solid rgba(167, 139, 250, 0.65)",
                              color: "#fff",
                              fontSize: isShortPreview ? 11 : 12,
                              fontWeight: 700,
                              cursor: "pointer",
                              boxShadow: "0 4px 14px rgba(0,0,0,0.55)",
                              zIndex: 4
                            }}
                          >
                            <svg viewBox="0 0 24 24" width={isShortPreview ? 12 : 14} height={isShortPreview ? 12 : 14} fill="none" stroke="#c4b5fd" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                              <circle cx="12" cy="13" r="4" />
                            </svg>
                            थंबनेल बदलें
                          </button>

                          {/* Shorts mode bottom overlay preview (matches real Shorts feed) */}
                          {isShortPreview && (
                            <div
                              style={{
                                position: "absolute",
                                left: 0,
                                right: 0,
                                bottom: 0,
                                padding: "36px 12px 12px",
                                background: "linear-gradient(to top, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.45) 55%, transparent 100%)",
                                pointerEvents: "none",
                                zIndex: 2
                              }}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 5 }}>
                                <Avatar
                                  id={userId || "preview"}
                                  name={creatorDisplayName}
                                  avatarUrl={creatorInfo?.avatarUrl || undefined}
                                  size={24}
                                />
                                <span
                                  style={{
                                    fontSize: 11.5,
                                    fontWeight: 600,
                                    color: "#f4f4f5",
                                    whiteSpace: "nowrap",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis"
                                  }}
                                >
                                  {creatorHandle}
                                </span>
                              </div>
                              <div
                                style={{
                                  fontSize: 12.5,
                                  fontWeight: 700,
                                  lineHeight: 1.3,
                                  color: title.trim() ? "#fff" : "#e5e7eb",
                                  display: "-webkit-box",
                                  WebkitLineClamp: 2,
                                  WebkitBoxOrient: "vertical",
                                  overflow: "hidden",
                                  textShadow: "0 1px 3px rgba(0,0,0,0.9)"
                                }}
                              >
                                {title.trim() || "आपके Short का प्रीव्यू"}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Long Video mode footer below 16:9 thumbnail */}
                        {!isShortPreview && (
                          <div
                            style={{
                              padding: "10px 12px",
                              display: "flex",
                              alignItems: "center",
                              gap: 10,
                              borderTop: "1px solid #E9D5FF",
                              background: "#FAF5FF"
                            }}
                          >
                            <Avatar
                              id={userId || "preview"}
                              name={creatorDisplayName}
                              avatarUrl={creatorInfo?.avatarUrl || undefined}
                              size={34}
                            />
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div
                                style={{
                                  fontSize: 13.5,
                                  fontWeight: 700,
                                  color: title.trim() ? "#0F0F0F" : "#4B5563",
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis"
                                }}
                              >
                                {title.trim() || "आपके वीडियो का प्रीव्यू"}
                              </div>
                              <div
                                style={{
                                  fontSize: 12,
                                  color: "#5B21B6",
                                  fontWeight: 600,
                                  marginTop: 1,
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis"
                                }}
                              >
                                {creatorHandle}
                                {uploadSource === "youtube" && youtubeVideoId ? " · YouTube" : ""}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Compact selected file bar right below Preview */}
                {uploadSource === "file" && file && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "8px 12px",
                      marginBottom: 12,
                      borderRadius: 12,
                      background: "#FAF5FF",
                      border: "1px solid #DDD6FE"
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: "#4C1D95", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {file.name}
                      </div>
                      <div style={{ fontSize: 11, color: "#4B5563" }}>
                        {formatFileSize(file.size)}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 6, flex: "none" }}>
                      {uploadKind === "short" && videoPreview && !busy && (
                        <button
                          type="button"
                          onClick={() => setUploadStep("trim")}
                          style={{
                            background: "#EDE9FE",
                            color: "#4C1D95",
                            border: "1px solid #DDD6FE",
                            borderRadius: 999,
                            padding: "5px 10px",
                            fontSize: 11.5,
                            fontWeight: 700,
                            cursor: "pointer"
                          }}
                        >
                          ट्रिम
                        </button>
                      )}
                      {!busy && (
                        <button
                          type="button"
                          onClick={() => fileRef.current?.click()}
                          style={{
                            background: "#F3E8FF",
                            color: "#4C1D95",
                            border: "1px solid #DDD6FE",
                            borderRadius: 999,
                            padding: "5px 10px",
                            fontSize: 11.5,
                            fontWeight: 700,
                            cursor: "pointer"
                          }}
                        >
                          फ़ाइल बदलें
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {uploadSource === "youtube" && (
                  <div style={{ marginBottom: 14 }}>
                    <label style={{ display: "block", fontSize: 13, color: "#4C1D95", fontWeight: 600, marginBottom: 6 }}>
                      YouTube Video / Shorts Link
                    </label>
                    <input
                      type="url"
                      disabled={busy}
                      style={{ ...input, marginTop: 0 }}
                      placeholder="https://youtube.com/watch?v=... or https://youtube.com/shorts/..."
                      value={youtubeUrl}
                      onChange={e => onChangeYoutubeUrl(e.target.value)}
                    />
                    <p style={{ color: "#6B7280", fontSize: 11.5, margin: "6px 0 0" }}>
                      YouTube या YouTube Shorts लिंक paste करके तुरंत preview और publish करें।
                    </p>
                    {youtubeUrl.trim() && !youtubeVideoId && (
                      <p style={{ color: "#B91C1C", fontSize: 12, margin: "6px 0 0" }}>
                        Could not detect a valid video ID from this link.
                      </p>
                    )}
                  </div>
                )}

                <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                  <input
                    style={{ ...input, marginTop: 0 }}
                    placeholder={uploadKind === "short" ? "Short Title or keywords" : "Video Title or keywords"}
                    value={title}
                    disabled={busy}
                    onChange={e => setTitle(cleanVideoTitle(e.target.value))}
                  />
                  <button
                    type="button"
                    style={{
                      ...button,
                      margin: 0,
                      width: "100%",
                      background: "linear-gradient(90deg, #27203f 0%, #312554 100%)",
                      border: "1px solid #7C3AED",
                      color: "#f4f4f5",
                      fontSize: 13,
                      fontWeight: 700,
                      opacity: aiBusy ? 0.6 : 1
                    }}
                    disabled={aiBusy || busy}
                    onClick={runUploadAI}>
                    {aiBusy ? "✨ Generating..." : "✨ AI Generate Viral Title, Description & Tags"}
                  </button>
                </div>

                {aiPack && (
                  <div style={{
                    marginTop: 10, padding: 12, borderRadius: 10,
                    background: "#F5F3FF", border: "1px solid #DDD6FE",
                    fontSize: 13
                  }}>
                    {aiPack.chapters.length > 0 && (
                      <div style={{ marginBottom: 8 }}>
                        <strong>Chapters</strong>
                        <div style={{
                          display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6
                        }}>
                          {aiPack.chapters.map(c => (
                            <span key={c.time} style={{
                              background: "#EDE9FE", borderRadius: 14,
                              padding: "4px 10px", color: "#4C1D95", fontWeight: 600
                            }}>
                              {fmtStamp(c.time)} · {c.label}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div>
                      <strong>Hashtags</strong>
                      <div style={{
                        display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6
                      }}>
                        {aiPack.hashtags.map(tag => (
                          <span key={tag} style={{
                            background: "#EDE9FE", borderRadius: 14,
                            padding: "4px 10px", color: "#5B21B6", fontWeight: 600
                          }}>
                            {tag}
                          </span>
                        ))}
                      </div>
                      <button
                        type="button"
                        style={{ ...button, marginTop: 10, padding: "8px 14px" }}
                        onClick={applyAIHashtags}>
                        Title में जोड़ें
                      </button>
                    </div>
                  </div>
                )}

                {aiNote && (
                  <p style={{ color: "#5B21B6", fontSize: 13, fontWeight: 500, marginTop: 8 }}>{aiNote}</p>
                )}

                <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#374151", marginTop: 12 }}>
                  Description
                  <textarea
                    style={{
                      ...input,
                      marginTop: 6,
                      minHeight: 82,
                      resize: "vertical",
                      fontFamily: "inherit",
                      color: "#0F0F0F",
                      border: "1px solid #DDD6FE"
                    }}
                    placeholder="वीडियो के बारे में लिखें..."
                    value={uploadDescription}
                    disabled={busy}
                    maxLength={2000}
                    onChange={e => setUploadDescription(cleanVideoTitle(e.target.value))}
                  />
                </label>

                {/* Separate clean rows: Visibility, Category, Allow Download */}
                <div
                  style={{
                    marginTop: 14,
                    border: "1px solid #E9D5FF",
                    borderRadius: 14,
                    overflow: "hidden",
                    background: "#FFFFFF"
                  }}
                >
                  {/* Row 1: Visibility */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      padding: "12px 14px",
                      borderBottom: "1px solid #F3E8FF"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                      <span
                        aria-hidden="true"
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: "50%",
                          background: "#F3E8FF",
                          color: "#5B21B6",
                          display: "grid",
                          placeItems: "center",
                          flex: "none"
                        }}
                      >
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="9" />
                          <path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" />
                        </svg>
                      </span>
                      <span style={{ fontSize: 13.5, fontWeight: 700, color: "#0F0F0F" }}>Visibility</span>
                    </div>
                    <select
                      aria-label="Visibility"
                      style={{
                        border: "1px solid #DDD6FE",
                        borderRadius: 10,
                        background: "#FAF5FF",
                        color: "#4C1D95",
                        fontWeight: 700,
                        fontSize: 13,
                        padding: "7px 10px",
                        maxWidth: 160
                      }}
                      value={uploadVisibility}
                      disabled={busy}
                      onChange={e => setUploadVisibility(e.target.value as "public" | "unlisted" | "private" | "schedule")}
                    >
                      <option value="public">Public</option>
                      <option value="unlisted">Unlisted</option>
                      <option value="private">Private</option>
                      <option value="schedule">📅 Schedule</option>
                    </select>
                  </div>

                  {uploadVisibility === "schedule" && (
                    <div
                      style={{
                        padding: "10px 14px 12px",
                        background: "#FAF5FF",
                        borderBottom: "1px solid #F3E8FF"
                      }}
                    >
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: "#4C1D95",
                          marginBottom: 6
                        }}
                      >
                        Publish Date &amp; Time
                      </label>
                      <input
                        type="datetime-local"
                        style={{ ...input, marginTop: 0, background: "#FFFFFF", border: "1px solid #C4B5FD", color: "#0F0F0F" }}
                        value={scheduledAt}
                        disabled={busy}
                        min={new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16)}
                        onChange={e => setScheduledAt(e.target.value)}
                      />
                      <p style={{ margin: "6px 0 0", fontSize: 11.5, color: "#4B5563", lineHeight: 1.4 }}>
                        {scheduledAt
                          ? `Will publish automatically on ${new Date(scheduledAt).toLocaleString()}.`
                          : "Pick a future date and time. This video stays hidden from Home & Shorts feeds until then."}
                      </p>
                    </div>
                  )}

                  {/* Row 2: Category */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      padding: "12px 14px",
                      borderBottom: "1px solid #F3E8FF"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                      <span
                        aria-hidden="true"
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: "50%",
                          background: "#F3E8FF",
                          color: "#5B21B6",
                          display: "grid",
                          placeItems: "center",
                          flex: "none"
                        }}
                      >
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 6h16M4 12h16M4 18h10" />
                        </svg>
                      </span>
                      <span style={{ fontSize: 13.5, fontWeight: 700, color: "#0F0F0F" }}>Category</span>
                    </div>
                    <select
                      aria-label="Category"
                      style={{
                        border: "1px solid #DDD6FE",
                        borderRadius: 10,
                        background: "#FAF5FF",
                        color: "#4C1D95",
                        fontWeight: 700,
                        fontSize: 13,
                        padding: "7px 10px",
                        maxWidth: 160
                      }}
                      value={uploadCategory}
                      disabled={busy}
                      onChange={e => setUploadCategory(e.target.value)}
                    >
                      {categories.filter(c => c !== "All").map(c =>
                        <option key={c}>{c}</option>
                      )}
                    </select>
                  </div>

                  {/* Row 3: Allow Download */}
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      padding: "12px 14px",
                      cursor: busy ? "not-allowed" : "pointer",
                      background: "#FFFFFF"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                      <span
                        aria-hidden="true"
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: "50%",
                          background: "#F3E8FF",
                          color: "#5B21B6",
                          display: "grid",
                          placeItems: "center",
                          flex: "none"
                        }}
                      >
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M12 3v12m0 0l-4-4m4 4l4-4" />
                          <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                        </svg>
                      </span>
                      <div>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: "#0F0F0F" }}>Allow Download</div>
                        <div style={{ fontSize: 11.5, color: "#4B5563" }}>
                          {uploadSource === "youtube" ? "YouTube लिंक के लिए बंद" : "दर्शक इसे सेव कर सकें"}
                        </div>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={uploadSource === "youtube" ? false : allowDownload}
                      disabled={busy || uploadSource === "youtube"}
                      onChange={e => setAllowDownload(e.target.checked)}
                      style={{ width: 20, height: 20, accentColor: "#7C3AED", flex: "none" }}
                    />
                  </label>
                </div>

                {/* Real Upload Progress Bar */}
                {(busy || uploadProgress > 0) && (
                  <div style={{ marginTop: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, color: "#4C1D95", fontWeight: 700, marginBottom: 6 }}>
                      <span>{uploadMsg || "Uploading..."}</span>
                      <strong>{uploadProgress}%</strong>
                    </div>
                    <div style={{
                      width: "100%",
                      height: 8,
                      borderRadius: 999,
                      background: "#EDE9FE",
                      overflow: "hidden"
                    }}>
                      <div style={{
                        width: `${Math.max(0, Math.min(100, uploadProgress))}%`,
                        height: "100%",
                        borderRadius: 999,
                        background: "linear-gradient(90deg, #7c3aed, #4f46e5)",
                        transition: "width 180ms ease"
                      }} />
                    </div>
                  </div>
                )}

                {!busy && uploadMsg && (
                  <p
                    role="alert"
                    style={{
                      fontSize: 13,
                      fontWeight: 600,
                      marginTop: 10,
                      padding: "8px 12px",
                      borderRadius: 10,
                      color: /error|fail|timed out|expired|invalid|missing|पहले|कृपया/i.test(uploadMsg)
                        ? "#B91C1C"
                        : /success|published|पूरा/i.test(uploadMsg)
                          ? "#15803D"
                          : "#4C1D95",
                      background: /error|fail|timed out|expired|invalid|missing|पहले|कृपया/i.test(uploadMsg)
                        ? "#FEF2F2"
                        : /success|published|पूरा/i.test(uploadMsg)
                          ? "#F0FDF4"
                          : "#F5F3FF",
                      border: /error|fail|timed out|expired|invalid|missing|पहले|कृपया/i.test(uploadMsg)
                        ? "1px solid #FECACA"
                        : /success|published|पूरा/i.test(uploadMsg)
                          ? "1px solid #BBF7D0"
                          : "1px solid #DDD6FE"
                    }}
                  >
                    {uploadMsg}
                  </p>
                )}

                {/* Always-visible Sticky Upload Action Bar */}
                <div
                  style={{
                    position: "sticky",
                    bottom: 56,
                    marginTop: 16,
                    marginLeft: -16,
                    marginRight: -16,
                    marginBottom: -16,
                    padding: "10px 16px 14px",
                    background: "rgba(255,255,255,0.97)",
                    backdropFilter: "blur(8px)",
                    borderTop: "1px solid #E9D5FF",
                    borderBottomLeftRadius: 18,
                    borderBottomRightRadius: 18,
                    zIndex: 10
                  }}
                >
                  <div
                    style={{
                      fontSize: 11.5,
                      color: "#4B5563",
                      fontWeight: 600,
                      textAlign: "center",
                      marginBottom: 8
                    }}
                  >
                    ⚠️ अपलोड शुरू होने पर ऐप या टैब बंद होने पर अपलोड रुक सकता है।
                  </div>
                  <div style={{ display: "flex", gap: 10 }}>
                    <button
                      type="submit"
                      style={{
                        ...button,
                        flex: 1,
                        margin: 0,
                        borderRadius: 999,
                        padding: "12px 18px",
                        fontSize: 14.5,
                        fontWeight: 800,
                        background: "linear-gradient(90deg, #7C3AED 0%, #4F46E5 100%)",
                        color: "#FFFFFF",
                        opacity: busy ? 0.72 : 1
                      }}
                      disabled={busy}
                    >
                      {busy
                        ? `Uploading ${uploadProgress}%...`
                        : uploadKind === "short"
                          ? "Upload Short"
                          : uploadKind === "audio"
                            ? "Upload Audio"
                            : "Upload Video"}
                    </button>

                    <button
                      type="button"
                      style={{
                        ...button,
                        background: "#F3E8FF",
                        color: "#4C1D95",
                        border: "1px solid #DDD6FE",
                        margin: 0,
                        borderRadius: 999,
                        padding: "12px 16px",
                        fontWeight: 700
                      }}
                      disabled={busy}
                      onClick={() => {
                        resetUploadForm();
                        setShowUpload(false);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </form>
              )}
            </section>
          )}

          {playing && (
            <section style={miniPlayer ? undefined : { maxWidth: 900, margin: "auto" }}>
              <div className={miniPlayer ? undefined : "watch-player-wrap"}>
              <YTVideoPlayer
                key={playing.id}
                ref={playerRef}
                videoId={playing.id}
                src={playing.video_url}
                poster={playing.thumbnail_url || undefined}
                title={playing.title}
                description={playing.description}
                channelName={channelNameOf(playing)}
                autoPlay
                autoplayNext={autoplayNext}
                onToggleAutoplay={() => setAutoplayNext(a => !a)}
                audioOnly={audioMode || isAudioUrl(playing.video_url)}
                onToggleAudioOnly={() => setAudioMode(prev => !prev)}
                repeatMode={repeatMode}
                onCycleRepeat={() => setRepeatMode(prev => nextRepeatMode(prev))}
                shuffle={shuffle}
                onToggleShuffle={() => setShuffle(prev => !prev)}
                hasNext={hasNextTrack}
                hasPrev={hasPrevTrack}
                onNext={() => playNextTrack(false)}
                onPrev={playPrevTrack}
                minimized={miniPlayer}
                onMinimize={() => setMiniPlayer(true)}
                onExpand={() => {
                  setMiniPlayer(false);
                  setSelectedChannel(null);
                  setShowUpload(false);
                  setShowAuth(false);
                  setShowPlaylists(false);
                  setShowYouTab(false);
                  setShowSearch(false);
                  setShowSettings(false);
                  setShortsOpen(false);
                  setInfoPage(null);
                  scrollAppToTopInstant();
                }}
                onClose={() => {
                  const wasMini = miniPlayer;
                  setPlaying(null);
                  setMiniPlayer(false);
                  setPlaybackQueue([]);
                  playHistoryIdsRef.current = [];
                  if (!wasMini) restoreNavSnapshot();
                }}
                onSave={loadPlaylists}
                onReport={openReport}
                onEnded={() => playNextTrack(true)}
              />
              {nextPreloadCandidate && nextPreloadVideoUrl && !isAudioUrl(nextPreloadCandidate.video_url) && (
                <video
                  key={`preload:${nextPreloadCandidate.id}`}
                  src={nextPreloadVideoUrl}
                  preload="metadata"
                  muted
                  playsInline
                  aria-hidden="true"
                  style={{ display: "none" }}
                />
              )}
              </div>

              {!miniPlayer && (
              <div style={{ position: "relative", zIndex: 1, background: "#ffffff", color: "#0f0f0f", paddingBottom: "calc(112px + env(safe-area-inset-bottom, 0px))" }}>
              <div className="pad">
                <h2 style={{ margin: "0 0 6px", fontSize: 18, lineHeight: 1.3 }}>
                  {playing.title}
                </h2>

                {(() => {
                  const creator = profileInfoOf(playing.user_id, playing.channel_name);
                  return (
                    <>
                      <div className="watch-meta-line">
                        <span className="watch-meta-text">
                          {fmtCount(playing.views, "view", "views")}
                          {" · "}{fmtCount(likeCount, "like", "likes")}
                          {" · "}{timeAgo(playing.created_at)}
                        </span>
                        <button
                          type="button"
                          className="watch-more-btn"
                          onClick={() => setWatchMoreOpen(o => !o)}
                        >
                          {watchMoreOpen ? "less" : "...more"}
                        </button>
                      </div>

                      {/* YouTube-style clickable creator row */}
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                          margin: "10px 0 12px"
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => openChannel(playing)}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                            background: "none",
                            border: 0,
                            padding: 0,
                            color: "#0f0f0f",
                            cursor: "pointer",
                            minWidth: 0,
                            flex: 1,
                            textAlign: "left"
                          }}
                          aria-label={`Open ${creator.name}'s channel`}
                        >
                          <Avatar
                            id={playing.user_id}
                            name={creator.name}
                            avatarUrl={creator.avatarUrl || undefined}
                            size={38}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                fontSize: 15,
                                fontWeight: 700,
                                color: "#0f0f0f",
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis"
                              }}
                            >
                              {creator.name}
                            </div>
                            <div
                              style={{
                                fontSize: 12,
                                color: "#6B7280",
                                display: "flex",
                                alignItems: "center",
                                gap: 4,
                                minWidth: 0
                              }}
                            >
                              <span
                                style={{
                                  minWidth: 0,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap"
                                }}
                              >
                                {creator.handle}
                              </span>
                              <span style={{ flex: "none" }}>·</span>
                              <span style={{ flex: "none", whiteSpace: "nowrap" }}>
                                {fmtCount(channelSubCount, "subscriber", "subscribers")}
                              </span>
                            </div>
                          </div>
                        </button>

                        {playing.user_id !== userId && (
                          <SubscriptionBellButton
                            subscribed={subscribed}
                            channelId={playing.user_id}
                            channelName={creator.name}
                            userId={userId}
                            className="watch-sub-pill"
                            onToggleSubscribe={toggleSubscribe}
                          />
                        )}
                      </div>
                    </>
                  );
                })()}

                {watchMoreOpen && (
                  <div className="watch-desc-box">
                    <div className="watch-desc-stats">
                      <span>{fmtCount(playing.views, "view", "views")}</span>
                      <span>{fmtCount(likeCount, "like", "likes")}</span>
                      <span>{fmtCount(channelSubCount, "subscriber", "subscribers")}</span>
                      {playing.category && <span>#{playing.category}</span>}
                    </div>
                    {playing.description ? (
                      <p style={{ margin: "0 0 10px", whiteSpace: "pre-wrap" }}>
                        {cleanVideoTitle(playing.description)}
                      </p>
                    ) : (
                      <p style={{ margin: "0 0 10px", color: "#606060" }}>
                        No description added.
                      </p>
                    )}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        onClick={() => openChannel(playing)}
                        style={{
                          display: "inline-flex", alignItems: "center", gap: 8,
                          background: "none", border: 0, color: "#0F0F0F", padding: 0, fontWeight: 600, fontSize: 13
                        }}
                      >
                        <Avatar
                          id={playing.user_id}
                          name={profileInfoOf(playing.user_id, playing.channel_name).name}
                          avatarUrl={profileInfoOf(playing.user_id, playing.channel_name).avatarUrl}
                          size={26}
                        />
                        <span>{profileInfoOf(playing.user_id, playing.channel_name).name}</span>
                      </button>
                      <button
                        type="button"
                        className="watch-more-btn"
                        onClick={() => setWatchMoreOpen(false)}
                      >
                        Show less
                      </button>
                    </div>
                  </div>
                )}

                <div className="actionrow">

                  <div className="pillgroup">
                    <button
                      type="button"
                      className={`pillbtn${liked ? " active" : ""}`}
                      onClick={toggleLike}
                      aria-label="Like"
                    >
                      <Ic d={P.like} size={18} fill={liked ? "#a78bfa" : "none"} />
                      <span>{fmt(likeCount)}</span>
                    </button>
                    <span className="pilldiv" />
                    <button
                      type="button"
                      className={`pillbtn${disliked ? " active" : ""}`}
                      onClick={toggleDislike}
                      aria-label="Dislike"
                    >
                      <Ic d={P.dislike} size={18} fill={disliked ? "#a78bfa" : "none"} />
                      {dislikeCount > 0 && <span>{fmt(dislikeCount)}</span>}
                    </button>
                  </div>

                  <button type="button" className="pillbtn" onClick={shareVideo}>
                    <Ic d={P.share} size={18} /> Share
                  </button>

                  <button
                    type="button"
                    className={`pillbtn${watchLater.includes(playing.id) ? " active" : ""}`}
                    onClick={() => toggleWatchLater(playing.id)}
                  >
                    <Ic d={P.save} size={18} fill={watchLater.includes(playing.id) ? "#a78bfa" : "none"} />
                    {watchLater.includes(playing.id) ? "Saved" : "Watch later"}
                  </button>

                  <button className="pillbtn" onClick={openReport}>
                    <Ic d={P.flag} size={18} /> Report
                  </button>

                  {playing.user_id === userId && (
                    <>
                      <button
                        type="button"
                        className="pillbtn"
                        style={{ background: "#f2f2f2", border: "1px solid #e5e5e5", color: "#0f0f0f" }}
                        onClick={() => setAnalyticsVideo(playing)}
                      >
                        📊 Analytics
                      </button>
                      <button className="pillbtn danger" onClick={() => deleteVideo(playing)}>
                        <Ic d={P.trash} size={18} /> Delete
                      </button>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  className="ai-full-btn"
                  onClick={openWatchAI}
                >
                  ✨ AI Key Moments
                </button>

                {aiOpen && (
                  <React.Suspense fallback={null}>
                  <AIStudioPanel
                    key={playing.id}
                    title={playing.title}
                    description={playing.description}
                    category={playing.category}
                    videoUrl={playing.video_url}
                    durationSec={playerRef.current?.duration || playing.duration || 0}
                    comments={comments.map(c => c.content)}
                    aiPack={aiPack}
                    onJumpTo={jumpTo}
                    onSavePack={saveWatchAI}
                    onClose={() => setAiOpen(false)}
                  />
                  </React.Suspense>
                )}

                {/* Compact YouTube-style Comments preview card */}
                <button
                  type="button"
                  className="comments-preview"
                  onClick={openComments}
                >
                  <div className="comments-preview-head">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <span>Comments</span>
                      <span className="comments-preview-count">{Math.max(commentCount, comments.length)}</span>
                    </span>
                    <span style={{ color: "#606060", fontSize: 13 }}>Tap to open ›</span>
                  </div>
                  <div className="comments-preview-body">
                    {commentsError ? (
                      <span className="comments-preview-text" style={{ color: "#B91C1C" }}>
                        {commentsError}
                      </span>
                    ) : comments.length > 0 ? (() => {
                      const firstCommenter = profileInfoOf(comments[0].user_id);
                      return (
                        <>
                          <Avatar
                            id={comments[0].user_id}
                            name={firstCommenter.name}
                            avatarUrl={firstCommenter.avatarUrl || undefined}
                            size={24}
                          />
                          <span className="comments-preview-text">{comments[0].content}</span>
                        </>
                      );
                    })() : (() => {
                      const me = userId ? profileInfoOf(userId) : null;
                      return (
                        <>
                          <Avatar
                            id={userId || "guest"}
                            name={me ? me.name : "Guest"}
                            avatarUrl={me?.avatarUrl || undefined}
                            size={24}
                          />
                          <span className="comments-preview-text" style={{ color: "#606060" }}>
                            {commentsLoading ? "Comments लोड हो रहे हैं..." : "Add a comment..."}
                          </span>
                        </>
                      );
                    })()}
                  </div>
                </button>
              </div>

              {/* Related / Up Next vertical feed */}
              {relatedVideos.length > 0 && (
                <div className="upnext-wrap">
                  <div className="upnext-header-row">
                    <span className="upnext-header" style={{ padding: 0 }}>Up next</span>
                  </div>
                  <div className="upnext-list">
                    {relatedVideos.map(rv => (
                      <FeedCard
                        key={rv.id}
                        video={rv}
                        alwaysReadDuration
                        displayName={profileInfoOf(rv.user_id, rv.channel_name).name}
                        avatarUrl={profileInfoOf(rv.user_id, rv.channel_name).avatarUrl}
                        onOpen={x => openVideo(x)}
                        onChannel={x => openChannel(x)}
                        onMore={x => setMoreVideo(x)}
                      />
                    ))}
                  </div>
                  <div style={{ height: "110px", width: "100%", flexShrink: 0 }} aria-hidden="true" />
                </div>
              )}
              </div>
              )}
            </section>
          )}

          {selectedChannel && (() => {
            const pInfo = profileInfoOf(selectedChannel.id, selectedChannel.name);
            return (
              <ChannelProfile
                channelId={selectedChannel.id}
                channelName={pInfo.name}
                handle={pInfo.handle}
                color={colorOf(selectedChannel.id)}
                avatarLetter={initialOf(pInfo.name, selectedChannel.id)}
                avatarUrl={pInfo.avatarUrl || undefined}
                bannerUrl={pInfo.bannerUrl || undefined}
                websiteUrl={pInfo.websiteUrl || undefined}
                socialLinks={pInfo.socialLinks || undefined}
                about={pInfo.about || undefined}
                videos={videos}
                isOwner={selectedChannel.id === userId}
                currentUserId={userId}
                subscriberCount={selectedChannel.id === userId ? mySubCount : undefined}
                onSubCountChange={selectedChannel.id === userId ? setMySubCount : undefined}
                userEmail={userEmail}
                historyIds={history}
                watchLaterIds={watchLater}
                initialTab={channelInitialTab}
                postsRefreshKey={postsRefreshKey}
                onCreatePost={openPostComposer}
                onRemoveWatchLater={toggleWatchLater}
                onOpenPlaylists={loadPlaylists}
                onEditProfile={() => {
                  pushNavState("editProfile");
                  setEditProfileOpen(true);
                }}
                onAnalytics={v => openAnalyticsModal(v as Video)}
                fmt={fmt}
                timeAgo={timeAgo}
                fmtTime={fmtTime}
                onBack={() => {
                  const wasOwnChannel = Boolean(userId && selectedChannel.id === userId);
                  if (!restoreNavSnapshot()) {
                    setSelectedChannel(null);
                    if (wasOwnChannel) {
                      setActive("Your Channel");
                      setShowYouTab(true);
                      loadMySubCount(userId);
                    }
                  }
                }}
                onOpenVideo={v => playVideo(v)}
                onOpenShort={(v, list) => openShorts(v, list)}
                onMoreVideo={v => openMoreVideo(v)}
                onDeleteVideo={v => deleteVideo(v as Video)}
                isAppOwner={Boolean(userId && isOwnerEmail(userEmail))}
                onOpenOwnerDashboard={openOwnerDashboard}
                onRequireLogin={requireLogin}
                onLogout={logOut}
              />
            );
          })()}

          {showPlaylists && (
            <section
              className="pad"
              style={shortsOpen ? {
                position: "fixed", inset: 0, zIndex: 45,
                background: "rgba(0,0,0,0.8)", overflowY: "auto",
                display: "grid", placeItems: "center"
              } : miniPlayer ? {
                paddingBottom: "calc(142px + env(safe-area-inset-bottom, 0px))"
              } : undefined}
            >
              <div style={{ maxWidth: 550, width: "100%", background: "#FFFFFF", border: "1px solid #E9D5FF", padding: 20, borderRadius: 14, boxShadow: "0 10px 28px rgba(109,40,217,0.12)" }}>
                {(() => {
                  const selectedPl = playlists.find(p => p.id === activePlaylistId) || null;
                  if (selectedPl) {
                    const plVideos = playlistVideoIds
                      .map(id => videos.find(v => v.id === id))
                      .filter((v): v is Video => Boolean(v));
                    return (
                      <>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
                          <h2 style={{ margin: 0 }}>{selectedPl.name}</h2>
                          <button
                            style={{ ...button, background: "#EDE9FE", color: "#4C1D95", margin: 0, padding: "7px 14px" }}
                            onClick={() => { setActivePlaylistId(null); setPlaylistVideoIds([]); }}
                          >
                            ‹ All Playlists
                          </button>
                        </div>

                        {playlistBusy ? (
                          <div style={{ height: 64, borderRadius: 10, background: "#F5F3FF" }} aria-hidden="true" />
                        ) : plVideos.length === 0 ? (
                          <p style={{ color: "#aaa", fontSize: 13 }}>इस playlist में अभी कोई वीडियो नहीं है।</p>
                        ) : (
                          <>
                            <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                              <button
                                type="button"
                                style={{
                                  ...button,
                                  margin: 0,
                                  padding: "8px 16px",
                                  background: "linear-gradient(135deg, #7C3AED, #4F46E5)",
                                  borderRadius: 20,
                                  fontWeight: 700,
                                  fontSize: 13
                                }}
                                onClick={() => {
                                  const playable = plVideos.filter(x => !x.is_short);
                                  if (playable.length === 0) return;
                                  setShuffle(false);
                                  setShowPlaylists(false);
                                  void playVideo(playable[0], undefined, { queue: playable });
                                }}
                              >
                                ▶ Play All
                              </button>
                              <button
                                type="button"
                                style={{
                                  ...button,
                                  margin: 0,
                                  padding: "8px 16px",
                                  background: "#EDE9FE",
                                  color: "#4C1D95",
                                  borderRadius: 20,
                                  fontWeight: 700,
                                  fontSize: 13
                                }}
                                onClick={() => {
                                  const playable = plVideos.filter(x => !x.is_short);
                                  if (playable.length === 0) return;
                                  const startIdx = Math.floor(Math.random() * playable.length);
                                  setShuffle(true);
                                  setShowPlaylists(false);
                                  void playVideo(playable[startIdx], undefined, { queue: playable });
                                }}
                              >
                                🔀 Shuffle
                              </button>
                              <button
                                type="button"
                                style={{
                                  ...button,
                                  margin: 0,
                                  padding: "8px 14px",
                                  background: repeatMode !== "off" ? "#DDD6FE" : "#F5F3FF",
                                  color: "#4C1D95",
                                  borderRadius: 20,
                                  fontWeight: 600,
                                  fontSize: 12.5
                                }}
                                onClick={() => setRepeatMode(prev => nextRepeatMode(prev))}
                              >
                                {repeatMode === "one" ? "🔂 Repeat: One" : repeatMode === "all" ? "🔁 Repeat: All" : "🔁 Repeat: Off"}
                              </button>
                            </div>
                            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                            {plVideos.map(v => (
                              <div
                                key={v.id}
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  gap: 10,
                                  padding: 10,
                                  background: "#F3E8FF",
                                  borderRadius: 10
                                }}
                              >
                                <div
                                  style={{ minWidth: 0, flex: 1, cursor: "pointer" }}
                                  onClick={() => {
                                    setShowPlaylists(false);
                                    if (v.is_short) openShorts(v, plVideos.filter(x => x.is_short));
                                    else openVideo(v, plVideos);
                                  }}
                                >
                                  <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                    {isAudioUrl(v.video_url) ? "🎧 " : ""}
                                    {v.title}
                                  </div>
                                  <div style={{ fontSize: 12, color: "#6B7280", marginTop: 2 }}>
                                    {isAudioUrl(v.video_url) ? "Audio" : v.is_short ? "Short" : "Video"} · {fmtCount(v.views, "view", "views")}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  style={{ ...button, background: "#FEE2E2", color: "#B91C1C", margin: 0, padding: "6px 10px", fontSize: 12 }}
                                  onClick={() => removeFromPlaylist(selectedPl.id, v.id)}
                                >
                                  Remove
                                </button>
                              </div>
                            ))}
                          </div>
                          </>
                        )}

                        <button
                          style={{ ...button, background: "#EDE9FE", color: "#4C1D95", marginTop: 14 }}
                          onClick={() => setShowPlaylists(false)}
                        >
                          Back
                        </button>
                      </>
                    );
                  }

                  return (
                    <>
                      <h2 style={{ marginTop: 0 }}>My Playlists</h2>

                      <input style={input}
                        placeholder="New Playlist Name"
                        value={playlistName}
                        onChange={e => setPlaylistName(e.target.value)}
                      />

                      <button style={button} onClick={createPlaylist}>
                        + Create Playlist
                      </button>

                      {playlists.length === 0 ? (
                        <p style={{ color: "#6B7280", fontSize: 13, marginTop: 12 }}>
                          अभी कोई playlist नहीं है। ऊपर नया नाम लिखकर बनाएँ।
                        </p>
                      ) : (
                        playlists.map(p => (
                          <div
                            key={p.id}
                            style={{
                              padding: 12,
                              background: "#F3E8FF",
                              marginTop: 10,
                              borderRadius: 10,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              flexWrap: "wrap"
                            }}
                          >
                            <span
                              style={{ fontWeight: 600, cursor: "pointer", flex: 1, minWidth: 120 }}
                              onClick={() => openPlaylist(p.id)}
                            >
                              {p.name}
                            </span>

                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              <button
                                type="button"
                                style={{ ...button, background: "#EDE9FE", color: "#4C1D95", margin: 0, padding: "6px 12px", fontSize: 12 }}
                                onClick={() => openPlaylist(p.id)}
                              >
                                Open
                              </button>

                              {(playing || curShort) && (
                                <button
                                  type="button"
                                  style={{ ...button, margin: 0, padding: "6px 12px", fontSize: 12 }}
                                  onClick={() => saveToPlaylist(p.id)}
                                >
                                  + Add Current
                                </button>
                              )}

                              <button
                                type="button"
                                style={{ ...button, background: "#FEE2E2", color: "#B91C1C", margin: 0, padding: "6px 10px", fontSize: 12 }}
                                onClick={() => deletePlaylist(p.id)}
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        ))
                      )}

                      <button style={{ ...button, background: "#EDE9FE", color: "#4C1D95", marginTop: 14 }}
                        onClick={() => setShowPlaylists(false)}>
                        Back
                      </button>
                    </>
                  );
                })()}
              </div>
            </section>
          )}

          {showFeed && (
            <>
              {!isHome && (
                <h2 style={{ padding: "16px 16px 0", margin: 0 }}>{active}</h2>
              )}

              {active === "Your Channel" && (
                <div className="pad">
                  <div style={{
                    display: "flex", flexDirection: "column", gap: 14,
                    background: "#FFFFFF", border: "1px solid #E9D5FF",
                    padding: 18, borderRadius: 14
                  }}>
                    {userId ? (
                      <>
                        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                          <Avatar
                            id={userId}
                            name={profileInfoOf(userId).name}
                            avatarUrl={profileInfoOf(userId).avatarUrl || undefined}
                            size={56}
                          />
                          <div style={{ flex: "1 1 180px", minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: 17, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {profileInfoOf(userId).name}
                            </div>
                            <div style={{ fontSize: 13, color: "#6b7280", marginTop: 2 }}>
                              {profileInfoOf(userId).handle}
                            </div>
                          </div>
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              style={{ ...button, margin: 0, padding: "8px 14px" }}
                              onClick={openUpload}
                            >
                              + Upload
                            </button>
                            <button
                              type="button"
                              style={{ ...button, margin: 0, background: "#EDE9FE", color: "#4C1D95", padding: "8px 14px" }}
                              onClick={logOut}
                            >
                              Logout
                            </button>
                          </div>
                        </div>

                        <div style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                          gap: 10,
                          borderTop: "1px solid #EDE9FE",
                          paddingTop: 12
                        }}>
                          <div style={{ background: "#F5F3FF", border: "1px solid #EDE9FE", borderRadius: 10, padding: 10, textAlign: "center" }}>
                            <div style={{ fontSize: 18, fontWeight: 700, color: "#6D28D9" }}>{fmt(mySubCount)}</div>
                            <div style={{ fontSize: 11, color: "#6B7280", marginTop: 2 }}>Subscribers</div>
                          </div>
                          <div style={{ background: "#F5F3FF", border: "1px solid #EDE9FE", borderRadius: 10, padding: 10, textAlign: "center" }}>
                            <div style={{ fontSize: 18, fontWeight: 700, color: "#0F0F0F" }}>{myVideos.length}</div>
                            <div style={{ fontSize: 11, color: "#6B7280", marginTop: 2 }}>Videos</div>
                          </div>
                          <div style={{ background: "#F5F3FF", border: "1px solid #EDE9FE", borderRadius: 10, padding: 10, textAlign: "center" }}>
                            <div style={{ fontSize: 18, fontWeight: 700, color: "#0F0F0F" }}>{fmt(myTotalViews)}</div>
                            <div style={{ fontSize: 11, color: "#6B7280", marginTop: 2 }}>Total Views</div>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        <div style={{ flex: 1, color: "#aaa", fontSize: 14 }}>
                          प्रोफ़ाइल देखने के लिए Login करें।
                        </div>
                        <button
                          type="button"
                          style={{ ...button, margin: 0, padding: "8px 14px" }}
                          onClick={() => setShowAuth(true)}>
                          Login
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {(searchQuery || category !== "All") && isHome && !loading && !loadError && !isOffline && (
                <div className="mivo-filter-bar">
                  <span>
                    {filteredVideos.length} result{filteredVideos.length === 1 ? "" : "s"}
                    {category !== "All" ? ` in ${category}` : ""}
                    {searchQuery ? ` for "${search.trim()}"` : ""}
                  </span>
                  <button
                    type="button"
                    className="mivo-clear-btn"
                    onClick={() => {
                      setSearch("");
                      setCategory("All");
                    }}
                  >
                    Clear
                  </button>
                </div>
              )}

              {active === "Series" && (
                <p className="pad" style={{ color: "#aaa" }}>
                  Series के लिए अलग Series और Episodes database की जरूरत है।
                </p>
              )}

              {active === "Live" && (
                <p className="pad" style={{ color: "#aaa" }}>
                  Live streaming के लिए streaming server और live playback setup जरूरी है।
                </p>
              )}

              {active === "Subscriptions" && userId && (
                subIds.length === 0 ? (
                  <p className="pad" style={{ color: "#6B7280" }}>
                    अभी किसी चैनल को Subscribe नहीं किया है।
                  </p>
                ) : (() => {
                  const totalSubscribedChannelSubs = subIds.reduce(
                    (sum, cid) => sum + Number(subChannelCounts[cid] || 0),
                    0
                  );
                  return (
                    <div
                      style={{
                        borderBottom: "1px solid #EDE9FE",
                        background: "#FFFFFF",
                        marginBottom: 8
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: 12,
                          overflowX: "auto",
                          padding: "12px 12px 10px",
                          scrollbarWidth: "none"
                        }}
                      >
                        {/* "All" button showing subscribed count & total subscribers */}
                        <button
                          type="button"
                          onClick={() => setSubFilterChannelId(null)}
                          style={{
                            flex: "none",
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            gap: 4,
                            background: "none",
                            border: 0,
                            padding: 0,
                            cursor: "pointer",
                            width: 66
                          }}
                        >
                          <span
                            style={{
                              width: 54,
                              height: 54,
                              borderRadius: "50%",
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "center",
                              justifyContent: "center",
                              background: subFilterChannelId === null
                                ? "linear-gradient(135deg, #7C3AED 0%, #4F46E5 100%)"
                                : "#F3E8FF",
                              color: subFilterChannelId === null ? "#FFFFFF" : "#5B21B6",
                              border: subFilterChannelId === null ? "2.5px solid #4C1D95" : "2px solid #DDD6FE",
                              fontWeight: 800,
                              fontSize: 13.5,
                              lineHeight: 1.05
                            }}
                          >
                            All
                            <span style={{ fontSize: 10, fontWeight: 700, opacity: 0.9, marginTop: 1 }}>
                              {subIds.length}
                            </span>
                          </span>
                          <span
                            style={{
                              fontSize: 11.5,
                              fontWeight: subFilterChannelId === null ? 700 : 600,
                              color: subFilterChannelId === null ? "#6D28D9" : "#0F0F0F",
                              whiteSpace: "nowrap"
                            }}
                          >
                            All
                          </span>
                          <span
                            style={{
                              fontSize: 10,
                              color: "#6B7280",
                              whiteSpace: "nowrap",
                              marginTop: -2
                            }}
                          >
                            {fmt(totalSubscribedChannelSubs)} subs
                          </span>
                        </button>

                        {subIds.map(cid => {
                          const info = profileInfoOf(cid);
                          const isSelected = subFilterChannelId === cid;
                          const cSubs = subChannelCounts[cid];
                          return (
                            <button
                              key={cid}
                              type="button"
                              onClick={() => setSubFilterChannelId(prev => (prev === cid ? null : cid))}
                              style={{
                                flex: "none",
                                display: "flex",
                                flexDirection: "column",
                                alignItems: "center",
                                gap: 4,
                                background: "none",
                                border: 0,
                                padding: 0,
                                cursor: "pointer",
                                width: 68
                              }}
                            >
                              <span
                                style={{
                                  padding: 2,
                                  borderRadius: "50%",
                                  border: isSelected ? "2.5px solid #6D28D9" : "2px solid #EDE9FE",
                                  background: "#FFFFFF",
                                  display: "grid",
                                  placeItems: "center"
                                }}
                              >
                                <Avatar
                                  id={cid}
                                  name={info.name}
                                  avatarUrl={info.avatarUrl || undefined}
                                  size={48}
                                />
                              </span>
                              <span
                                style={{
                                  fontSize: 11.5,
                                  fontWeight: isSelected ? 700 : 600,
                                  color: isSelected ? "#6D28D9" : "#0F0F0F",
                                  maxWidth: 68,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap"
                                }}
                              >
                                {info.name}
                              </span>
                              <span
                                style={{
                                  fontSize: 10,
                                  color: "#6B7280",
                                  whiteSpace: "nowrap",
                                  marginTop: -2
                                }}
                              >
                                {typeof cSubs === "number" ? `${fmt(cSubs)} subs` : " "}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {subFilterChannelId && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                            padding: "0 12px 10px"
                          }}
                        >
                          <span style={{ fontSize: 12.5, fontWeight: 600, color: "#4C1D95", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            Showing: {profileInfoOf(subFilterChannelId).name}
                          </span>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flex: "none" }}>
                            <button
                              type="button"
                              onClick={() => openChannel({ user_id: subFilterChannelId, channel_name: profileInfoOf(subFilterChannelId).name })}
                              style={{
                                background: "#F3E8FF",
                                color: "#5B21B6",
                                border: "1px solid #DDD6FE",
                                borderRadius: 999,
                                padding: "4px 10px",
                                fontSize: 11.5,
                                fontWeight: 700,
                                cursor: "pointer"
                              }}
                            >
                              Open channel
                            </button>
                            <button
                              type="button"
                              onClick={() => setSubFilterChannelId(null)}
                              style={{
                                background: "#FFFFFF",
                                color: "#374151",
                                border: "1px solid #E5E7EB",
                                borderRadius: 999,
                                padding: "4px 10px",
                                fontSize: 11.5,
                                fontWeight: 600,
                                cursor: "pointer"
                              }}
                            >
                              All
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()
              )}

              {active === "Subscriptions" && subIds.length > 0 && !loading && filteredVideos.length === 0 && (
                <div
                  style={{
                    margin: "8px 12px 16px",
                    padding: "22px 16px",
                    borderRadius: 14,
                    background: "#FAF8FF",
                    border: "1px solid #EDE9FE",
                    textAlign: "center"
                  }}
                >
                  <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "#0F0F0F" }}>
                    {subFilterChannelId
                      ? `No uploads yet from ${profileInfoOf(subFilterChannelId).name}`
                      : "No videos or Shorts from your subscriptions yet"}
                  </p>
                  {subFilterChannelId && (
                    <button
                      type="button"
                      onClick={() => setSubFilterChannelId(null)}
                      style={{
                        marginTop: 10,
                        background: "#6D28D9",
                        color: "#FFFFFF",
                        border: 0,
                        borderRadius: 999,
                        padding: "7px 16px",
                        fontSize: 12.5,
                        fontWeight: 700,
                        cursor: "pointer"
                      }}
                    >
                      Show all subscriptions
                    </button>
                  )}
                </div>
              )}

              {isOffline || (!loading && Boolean(loadError) && !hasOnlineFeed) ? (
                <OfflinePage
                  offline={isOffline}
                  retrying={loading}
                  onRetry={handleRetryConnection}
                />
              ) : (
                <div className="feed">
                  {videos.length === 0 && loading
                    ? [0, 1, 2, 3].map(n => (
                        <div key={"skel-" + n} className="skel-card" aria-hidden="true">
                          <div className="skel-box skel-thumb" />
                          <div className="skel-row">
                            <div className="skel-box skel-avatar" />
                            <div className="skel-lines">
                              <div className="skel-box skel-line" style={{ width: "78%" }} />
                              <div className="skel-box skel-line" style={{ width: "48%" }} />
                            </div>
                          </div>
                        </div>
                      ))
                    : rows}
                </div>
              )}

              {!isOffline && !loading && !loadError && videos.length > 0 && filteredVideos.length === 0 &&
                active !== "Live" && active !== "Series" && (searchQuery || category !== "All") && (() => {
                const trendingFallback = [...videos]
                  .filter(v =>
                    isPublishedPublic(v) &&
                    !(v.is_short ? hiddenShorts.includes(v.id) : hiddenVideos.includes(v.id)) &&
                    !blockedChannels.includes(v.user_id)
                  )
                  .sort((a, b) => (b.views || 0) - (a.views || 0))
                  .slice(0, 12);

                return (
                  <div>
                    <div
                      style={{
                        margin: "8px 12px 18px",
                        padding: "20px 16px",
                        borderRadius: 16,
                        background: "#F5F3FF",
                        border: "1px solid #E9D5FF",
                        textAlign: "center"
                      }}
                    >
                      <div style={{ fontSize: 15, fontWeight: 700, color: "#1F2937", marginBottom: 4 }}>
                        0 results
                        {category !== "All" ? ` in ${category}` : ""}
                        {searchQuery ? ` for "${search.trim()}"` : ""}
                      </div>
                      <p style={{ margin: "0 0 12px", fontSize: 12.5, color: "#6B7280" }}>
                        Try another keyword or explore trending videos below.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSearch("");
                          setCategory("All");
                        }}
                        style={{
                          background: "#6D28D9",
                          color: "#ffffff",
                          border: 0,
                          borderRadius: 999,
                          padding: "9px 18px",
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: "pointer",
                          boxShadow: "0 2px 10px rgba(109, 40, 217, 0.28)"
                        }}
                      >
                        Show all videos
                      </button>
                    </div>

                    {trendingFallback.length > 0 && (
                      <>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            padding: "4px 12px 10px"
                          }}
                        >
                          <span
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: 8,
                              background: "linear-gradient(135deg, #7C3AED, #4F46E5)",
                              color: "#ffffff",
                              display: "inline-grid",
                              placeItems: "center",
                              fontSize: 13,
                              flex: "none"
                            }}
                          >
                            🔥
                          </span>
                          <span style={{ fontSize: 16.5, fontWeight: 800, color: "#0f0f0f" }}>
                            Trending on MIVO
                          </span>
                        </div>
                        <div className="feed">
                          {trendingFallback.map((tv, i) => (
                            <FeedCard
                              key={"trend-fb-" + tv.id}
                              video={tv}
                              eager={i < 3}
                              onOpen={x => openVideo(x)}
                              onChannel={x => openChannel(x)}
                              displayName={profileInfoOf(tv.user_id, tv.channel_name).name}
                              avatarUrl={profileInfoOf(tv.user_id, tv.channel_name).avatarUrl}
                              onMore={x => setMoreVideo(x)}
                              onAnalytics={userId && tv.user_id === userId ? x => setAnalyticsVideo(x) : undefined}
                            />
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                );
              })()}

              <div style={{ height: miniPlayer ? "142px" : "110px", width: "100%", flexShrink: 0 }} aria-hidden="true" />

              {/* Offline/connection errors now render the full purple/white OfflinePage cleanly above */}
            </>
          )}

          {message && (
            <div className="mivo-toast" role="status" style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ color: "#ffffff", fontWeight: 500, flex: 1 }}>{message}</span>
              {undoAction && (
                <button
                  type="button"
                  onClick={undoAction.run}
                  style={{
                    background: "#7C3AED",
                    color: "#ffffff",
                    border: 0,
                    borderRadius: 999,
                    padding: "4px 11px",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                    flex: "none"
                  }}
                >
                  {undoAction.label}
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss message"
                style={{ background: "none", border: 0, color: "#DDD6FE", fontSize: 16, flex: "none" }}
                onClick={() => {
                  setUndoAction(null);
                  setMessage("");
                }}
              >
                ✕
              </button>
            </div>
          )}
          {infoPage && (
            <InfoPage
              page={infoPage}
              onNavigate={p => openInfoPage(p)}
              onBack={() => openInfoPage(null)}
            />
          )}

          {ownerDashOpen && userId && isOwnerEmail(userEmail) && (
            <React.Suspense fallback={null}>
            <OwnerDashboard
              userEmail={userEmail}
              onBack={closeOwnerDashboard}
              onOpenCreator={c => {
                setOwnerDashOpen(false);
                if (isOwnerDashboardPath(window.location.pathname)) {
                  window.history.pushState({}, "", "/");
                }
                openChannel({ user_id: c.user_id, channel_name: c.name });
              }}
            />
            </React.Suspense>
          )}

        </main>
      </div>

      {shortsOpen && (
        <ShortsViewer
          key={shortsStart + "-" + shortsList.length}
          list={shortsList}
          start={shortsStart}
          onClose={closeShorts}
          onActive={onShortActive}
          muted={shortsMuted}
          onToggleMuted={() => {
            setShortsMuted(m => {
              const next = !m;
              writeUserMutedPref(next);
              return next;
            });
          }}
          onUnmuteAll={() => {
            writeUserMutedPref(false);
            setShortsMuted(false);
          }}
          ui={shortUI}
          actions={shortActions}
        />
      )}

      {showComments && (playing || shortsOpen) && (
        <div className="sheet-backdrop" onClick={() => setShowComments(false)}>
          <div className="sheet" style={{ background: "#1c1c24", color: "#FFFFFF" }} onClick={e => e.stopPropagation()}>
            <div className="sheet-handle" style={{ background: "#52526B" }} />
            <div style={{
              display: "flex", justifyContent: "space-between",
              alignItems: "center", paddingBottom: 10,
              borderBottom: "1px solid #303042"
            }}>
              <strong style={{ fontSize: 16, color: "#FFFFFF" }}>
                Comments <span style={{ color: "#C4B5FD", fontSize: 14 }}>{Math.max(commentCount, comments.length)}</span>
              </strong>
              <button
                style={{ background: "none", border: 0, color: "#FFFFFF", fontSize: 22 }}
                onClick={() => setShowComments(false)}>
                ✕
              </button>
            </div>

            <div style={{ flex: 1, overflowY: "auto", paddingTop: 6 }}>
              {commentsError && (
                <div style={{ textAlign: "center", paddingTop: 20 }}>
                  <p style={{ color: "#FCA5A5", fontSize: 13.5, margin: "0 0 10px" }}>
                    {commentsError}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const target = shortsOpen ? curShort : playing;
                      if (target) void loadVideoActions(target);
                    }}
                    style={{
                      background: "#6D28D9",
                      color: "#FFFFFF",
                      border: 0,
                      borderRadius: 18,
                      padding: "7px 16px",
                      fontSize: 13,
                      fontWeight: 600
                    }}
                  >
                    दोबारा कोशिश करें
                  </button>
                </div>
              )}
              {!commentsError && commentsLoading && comments.length === 0 && (
                <p style={{ color: "#D1D5DB", fontSize: 14, textAlign: "center", paddingTop: 24 }}>
                  Comments लोड हो रहे हैं...
                </p>
              )}
              {!commentsError && !commentsLoading && comments.length === 0 && (
                <p style={{ color: "#D1D5DB", fontSize: 14, textAlign: "center", paddingTop: 24 }}>
                  अभी कोई Comment नहीं है। पहला Comment लिखें!
                </p>
              )}
              {comments.map(comment => {
                const cProfile = profileInfoOf(comment.user_id);
                return (
                  <div key={comment.id} style={{
                    display: "flex", gap: 10, padding: "10px 0",
                    borderBottom: "1px solid #2E2E3E"
                  }}>
                    <button
                      type="button"
                      className="avatar-btn"
                      style={{ alignSelf: "flex-start", marginTop: 2 }}
                      onClick={() => openChannel({ user_id: comment.user_id, channel_name: null })}
                    >
                      <Avatar
                        id={comment.user_id}
                        name={cProfile.name}
                        avatarUrl={cProfile.avatarUrl || undefined}
                        size={32}
                      />
                    </button>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12, color: "#A1A1AA" }}>
                        <span
                          className="ch-link"
                          style={{ color: "#E4E4E7", fontWeight: 600 }}
                          onClick={() => openChannel({ user_id: comment.user_id, channel_name: null })}
                        >
                          {cProfile.name}
                        </span>
                        {" · "}{timeAgo(comment.created_at)}
                      </div>
                      <div style={{ margin: "4px 0", fontSize: 14, lineHeight: 1.45, color: "#FFFFFF", wordBreak: "break-word" }}>
                        {comment.content}
                      </div>
                      {comment.user_id === userId && (
                        <button
                          style={{ background: "none", border: 0, color: "#FCA5A5", padding: 0, fontSize: 12.5 }}
                          onClick={() => deleteComment(comment.id)}>
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{
              display: "flex", gap: 8, paddingTop: 10,
              borderTop: "1px solid #303042"
            }}>
              <input
                style={{ ...input, marginTop: 0, background: "#2A2A36", border: "1px solid #4B4B62", color: "#FFFFFF", borderRadius: 22, padding: "10px 14px" }}
                placeholder="Add a comment..."
                value={commentText}
                onChange={e => setCommentText(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") addComment(); }}
              />
              <button
                type="button"
                disabled={commentSubmitting || !commentText.trim() || isOffline}
                style={{
                  ...button,
                  margin: 0,
                  borderRadius: 22,
                  padding: "0 18px",
                  opacity: commentSubmitting || !commentText.trim() || isOffline ? 0.55 : 1,
                  cursor: commentSubmitting || !commentText.trim() || isOffline ? "not-allowed" : "pointer"
                }}
                onClick={addComment}
              >
                {commentSubmitting ? "..." : "Post"}
              </button>
            </div>
          </div>
        </div>
      )}

      {moreVideo && (
        <div className="sheet-backdrop" onClick={() => setMoreVideo(null)}>
          <div
            className="yt-sheet"
            onClick={e => e.stopPropagation()}
            style={{ background: "#ffffff", color: "#0f0f0f", borderTop: "1px solid #EDE9FE" }}
          >
            <div className="sheet-handle" style={{ background: "#DDD6FE" }} />
            <div style={{ padding: "4px 18px 12px", borderBottom: "1px solid #EDE9FE" }}>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: "#0f0f0f", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {moreVideo.title}
              </div>
              <div style={{ fontSize: 12, color: "#6B7280", marginTop: 2 }}>
                {channelNameOf(moreVideo)}
              </div>
            </div>
            <button
              type="button"
              className="yt-sheet-row"
              onClick={() => {
                const v = moreVideo;
                setMoreVideo(null);
                setUndoAction(null);
                toggleWatchLater(v.id);
              }}
            >
              <span className="yt-sheet-ico" style={{ color: "#6D28D9" }}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </svg>
              </span>
              <span className="yt-sheet-label" style={{ color: "#0f0f0f" }}>
                {watchLater.includes(moreVideo.id) ? "Remove from Watch Later" : "Save to Watch Later"}
              </span>
            </button>
            <button
              type="button"
              className="yt-sheet-row"
              onClick={() => { const v = moreVideo; setMoreVideo(null); shareAnyVideo(v); }}
            >
              <span className="yt-sheet-ico" style={{ color: "#6D28D9" }}><Ic d={P.share} size={20} /></span>
              <span className="yt-sheet-label" style={{ color: "#0f0f0f" }}>Share</span>
            </button>
            <button
              type="button"
              className="yt-sheet-row"
              onClick={() => { const v = moreVideo; setMoreVideo(null); markNotInterested(v); }}
            >
              <span className="yt-sheet-ico" style={{ color: "#6D28D9" }}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M5.7 5.7l12.6 12.6" />
                </svg>
              </span>
              <span className="yt-sheet-label" style={{ color: "#0f0f0f" }}>Not Interested</span>
            </button>
            <button
              type="button"
              className="yt-sheet-row"
              onClick={() => { const v = moreVideo; setMoreVideo(null); dontRecommendChannel(v); }}
            >
              <span className="yt-sheet-ico" style={{ color: "#6D28D9" }}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="10" cy="8" r="4" />
                  <path d="M3 20c0-3.3 3.1-6 7-6" />
                  <path d="M16 15l5 5M21 15l-5 5" />
                </svg>
              </span>
              <span className="yt-sheet-label" style={{ color: "#0f0f0f" }}>Don&apos;t recommend channel</span>
            </button>
            <button
              type="button"
              className="yt-sheet-row"
              onClick={() => { const v = moreVideo; setMoreVideo(null); openReportFor(v); }}
            >
              <span className="yt-sheet-ico" style={{ color: "#6D28D9" }}><Ic d={P.flag} size={20} /></span>
              <span className="yt-sheet-label" style={{ color: "#0f0f0f" }}>Report</span>
            </button>
            {userId && moreVideo.user_id === userId && (
              <button
                type="button"
                className="yt-sheet-row danger"
                onClick={() => { const v = moreVideo; setMoreVideo(null); deleteVideo(v); }}
                style={{ color: "#DC2626" }}
              >
                <span className="yt-sheet-ico" style={{ color: "#DC2626" }}><Ic d={P.trash} size={20} /></span>
                <span className="yt-sheet-label" style={{ color: "#DC2626", fontWeight: 600 }}>Delete Video</span>
              </button>
            )}
          </div>
        </div>
      )}

      {showReport && target() && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 85,
          background: "rgba(0,0,0,0.8)",
          display: "grid", placeItems: "center", padding: 16
        }}>
          <form
            onSubmit={submitReport}
            style={{
              width: "100%", maxWidth: 440,
              background: "#FFFFFF", border: "1px solid #E9D5FF",
              borderRadius: 14, padding: 20, color: "#0F0F0F", boxShadow: "0 12px 32px rgba(109,40,217,0.16)"
            }}
          >
            <h3 style={{ margin: "0 0 8px" }}>⚑ Report Video</h3>
            <p style={{ margin: "0 0 10px", fontSize: 13, color: "#6B7280" }}>
              {target()?.title}
            </p>

            <label style={{ fontSize: 13, color: "#374151" }}>कारण चुनें:</label>
            <select
              style={input}
              value={reportReason}
              onChange={e => setReportReason(e.target.value)}
            >
              <option value="spam">Spam या भ्रामक</option>
              <option value="inappropriate">अनुचित सामग्री</option>
              <option value="harassment">परेशान करना / Hate</option>
              <option value="copyright">Copyright समस्या</option>
              <option value="other">अन्य</option>
            </select>

            <textarea
              style={{ ...input, minHeight: 80, resize: "vertical" }}
              placeholder="अतिरिक्त जानकारी (वैकल्पिक)"
              value={reportNote}
              onChange={e => setReportNote(e.target.value)}
            />

            {reportMsg && (
              <p
                role={reportOk ? "status" : "alert"}
                style={{
                  color: reportOk ? "#15803D" : "#B91C1C",
                  background: reportOk ? "#F0FDF4" : "#FEF2F2",
                  border: `1px solid ${reportOk ? "#BBF7D0" : "#FECACA"}`,
                  borderRadius: 10,
                  padding: "9px 11px",
                  fontSize: 13,
                  fontWeight: 600,
                  lineHeight: 1.5,
                  marginTop: 10
                }}
              >
                {reportMsg}
              </p>
            )}

            <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
              <button
                type="submit"
                style={{ ...button, opacity: reportBusy ? 0.65 : 1, cursor: reportBusy ? "wait" : "pointer" }}
                disabled={reportBusy}
              >
                {reportBusy ? "भेजा जा रहा है..." : "Report भेजें"}
              </button>
              <button
                type="button"
                style={{ ...button, background: "#F3E8FF", color: "#4C1D95", border: "1px solid #DDD6FE" }}
                onClick={() => {
                  setShowReport(false);
                  setReportTarget(null);
                }}
              >
                बंद करें
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Hidden native camera input for Record with Camera (works on Android WebView & iOS Safari) */}
      <input
        ref={cameraRef}
        type="file"
        accept="video/*"
        capture="environment"
        style={{ display: "none" }}
        onChange={e => {
          const picked = e.target.files?.[0] || null;
          e.currentTarget.value = "";
          onRecordWithCamera(picked);
        }}
      />

      {/* Dedicated gallery/audio pickers triggered directly by + menu items */}
      <input
        ref={galleryVideoRef}
        type="file"
        accept="video/*,.mp4,.webm,.mov,.mkv"
        style={{ display: "none" }}
        onChange={e => {
          const picked = e.target.files?.[0] || null;
          e.target.value = "";
          onPickFromCreate("long", picked);
        }}
      />
      <input
        ref={galleryShortRef}
        type="file"
        accept="video/*,.mp4,.webm,.mov,.mkv"
        style={{ display: "none" }}
        onChange={e => {
          const picked = e.target.files?.[0] || null;
          e.target.value = "";
          onPickFromCreate("short", picked);
        }}
      />
      <input
        ref={galleryAudioRef}
        type="file"
        accept="audio/*,.mp3,.m4a,.wav,.ogg,.aac,.flac"
        style={{ display: "none" }}
        onChange={e => {
          const picked = e.target.files?.[0] || null;
          e.target.value = "";
          onPickFromCreate("audio", picked);
        }}
      />

      {/* Floating Background Upload Banner (stays visible while user browses MIVO) */}
      {bgUpload && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: "fixed",
            left: 12,
            right: 12,
            bottom: 66,
            maxWidth: 520,
            margin: "0 auto",
            zIndex: 70,
            background: "#FFFFFF",
            border: bgUpload.error
              ? "1.5px solid #FCA5A5"
              : bgUpload.done
                ? "1.5px solid #86EFAC"
                : "1.5px solid #C4B5FD",
            borderRadius: 16,
            padding: "10px 12px",
            boxShadow: "0 10px 28px rgba(76, 29, 149, 0.22)"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#0F0F0F", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {bgUpload.done ? "✓ " : bgUpload.error ? "⚠️ " : ""}{bgUpload.title}
              </div>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  marginTop: 2,
                  color: bgUpload.error ? "#B91C1C" : bgUpload.done ? "#15803D" : "#5B21B6"
                }}
              >
                {bgUpload.error || bgUpload.status}
              </div>
            </div>
            {bgUpload.active ? (
              <strong style={{ fontSize: 13.5, color: "#4C1D95", flex: "none" }}>
                {bgUpload.progress}%
              </strong>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: 6, flex: "none" }}>
                {bgUpload.error && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowUpload(true);
                      setUploadStep("details");
                    }}
                    style={{
                      background: "#6D28D9",
                      color: "#FFFFFF",
                      border: 0,
                      borderRadius: 999,
                      padding: "6px 10px",
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: "pointer"
                    }}
                  >
                    फिर से खोलें
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Dismiss upload status"
                  onClick={() => setBgUpload(null)}
                  style={{
                    background: "#F3E8FF",
                    color: "#4C1D95",
                    border: "1px solid #DDD6FE",
                    borderRadius: "50%",
                    width: 28,
                    height: 28,
                    fontSize: 14,
                    fontWeight: 800,
                    cursor: "pointer",
                    display: "grid",
                    placeItems: "center"
                  }}
                >
                  ✕
                </button>
              </div>
            )}
          </div>
          {(bgUpload.active || bgUpload.done) && (
            <div style={{ marginTop: 8, width: "100%", height: 6, borderRadius: 999, background: "#EDE9FE", overflow: "hidden" }}>
              <div
                style={{
                  width: `${Math.max(0, Math.min(100, bgUpload.progress))}%`,
                  height: "100%",
                  borderRadius: 999,
                  background: bgUpload.done ? "#16A34A" : "linear-gradient(90deg, #7C3AED, #4F46E5)",
                  transition: "width 180ms ease"
                }}
              />
            </div>
          )}
          {bgUpload.active && (
            <div style={{ marginTop: 6, fontSize: 11, color: "#4B5563", fontWeight: 600 }}>
              ⚠️ ऐप या टैब बंद होने पर अपलोड रुक सकता है।
            </div>
          )}
        </div>
      )}

      {showCreateSheet && (
        <div
          className="sheet-backdrop"
          onClick={() => setShowCreateSheet(false)}
          style={{ zIndex: 80 }}
        >
          <div className="yt-sheet" onClick={e => e.stopPropagation()} style={{ background: "#FFFFFF", color: "#0F0F0F" }}>
            <div className="sheet-handle" style={{ background: "#DDD6FE" }} />
            <div className="yt-sheet-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 18px 12px", borderBottom: "1px solid #F3E8FF" }}>
              <span style={{ fontSize: 17, fontWeight: 800, color: "#4C1D95" }}>Create</span>
              <button
                type="button"
                aria-label="Close create menu"
                onClick={() => setShowCreateSheet(false)}
                style={{
                  background: "#F3E8FF",
                  border: "1px solid #DDD6FE",
                  color: "#4C1D95",
                  borderRadius: "50%",
                  width: 34,
                  height: 34,
                  fontSize: 16,
                  fontWeight: 800,
                  cursor: "pointer",
                  display: "grid",
                  placeItems: "center"
                }}
              >
                ✕
              </button>
            </div>

            {/* Primary 4 upload actions requested: Video, Short, Audio, YouTube Link */}
            <button
              type="button"
              className="yt-sheet-row"
              onClick={() => {
                if (!requireLogin()) return;
                setShowCreateSheet(false);
                galleryVideoRef.current?.click();
              }}
            >
              <span className="yt-sheet-ico" style={{ background: "#F3E8FF", borderRadius: "50%", width: 42, height: 42, display: "grid", placeItems: "center", color: "#6D28D9" }}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="5" width="20" height="14" rx="2.5" />
                  <polygon points="10 9 15 12 10 15 10 9" fill="currentColor" stroke="none" />
                </svg>
              </span>
              <span className="yt-sheet-label" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                <span style={{ fontWeight: 700, color: "#0F0F0F" }}>Video</span>
                <span style={{ fontSize: 12, color: "#4B5563" }}>गैलरी से लंबा वीडियो चुनें</span>
              </span>
            </button>

            <button
              type="button"
              className="yt-sheet-row"
              onClick={() => {
                if (!requireLogin()) return;
                setShowCreateSheet(false);
                galleryShortRef.current?.click();
              }}
            >
              <span className="yt-sheet-ico" style={{ background: "linear-gradient(135deg, #7C3AED, #6366F1)", borderRadius: "50%", width: 42, height: 42, display: "grid", placeItems: "center", color: "#FFFFFF" }}>
                <ShortsIcon size={20} />
              </span>
              <span className="yt-sheet-label" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                <span style={{ fontWeight: 700, color: "#0F0F0F" }}>Short</span>
                <span style={{ fontSize: 12, color: "#4B5563" }}>गैलरी से चुनें और ट्रिम करें (9:16)</span>
              </span>
            </button>

            <button
              type="button"
              className="yt-sheet-row"
              onClick={() => {
                if (!requireLogin()) return;
                setShowCreateSheet(false);
                galleryAudioRef.current?.click();
              }}
            >
              <span className="yt-sheet-ico" style={{ background: "#EDE9FE", borderRadius: "50%", width: 42, height: 42, display: "grid", placeItems: "center", color: "#5B21B6" }}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 18V5l12-2v13" />
                  <circle cx="6" cy="18" r="3" />
                  <circle cx="18" cy="16" r="3" />
                </svg>
              </span>
              <span className="yt-sheet-label" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                <span style={{ fontWeight: 700, color: "#0F0F0F" }}>Audio</span>
                <span style={{ fontSize: 12, color: "#4B5563" }}>MP3 / M4A / WAV ऑडियो फ़ाइल चुनें</span>
              </span>
            </button>

            <button
              type="button"
              className="yt-sheet-row"
              onClick={() => openUploadWithKind("long", "youtube")}
            >
              <span className="yt-sheet-ico" style={{ background: "#F3E8FF", borderRadius: "50%", width: 42, height: 42, display: "grid", placeItems: "center", color: "#6D28D9" }}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                  <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                </svg>
              </span>
              <span className="yt-sheet-label" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                <span style={{ fontWeight: 700, color: "#0F0F0F" }}>YouTube Link</span>
                <span style={{ fontSize: 12, color: "#4B5563" }}>YouTube वीडियो या Shorts लिंक जोड़ें</span>
              </span>
            </button>

            {/* Keep existing tools safely below */}
            <div style={{ height: 1, background: "#F3E8FF", margin: "6px 18px" }} />

            <button
              type="button"
              className="yt-sheet-row"
              onClick={openShortsStudio}
            >
              <span className="yt-sheet-ico" style={{ background: "linear-gradient(135deg, #7C3AED, #EC4899)", borderRadius: "50%", width: 38, height: 38, display: "grid", placeItems: "center", color: "#FFFFFF" }}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M23 7l-7 5 7 5V7z" />
                  <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                </svg>
              </span>
              <span className="yt-sheet-label" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                <span style={{ fontWeight: 600, color: "#1F2937" }}>Shorts Camera Studio</span>
                <span style={{ fontSize: 12, color: "#4B5563" }}>16 filters, multi-clip, speed, text &amp; sound</span>
              </span>
            </button>

            <button
              type="button"
              className="yt-sheet-row"
              onClick={openPostComposer}
            >
              <span className="yt-sheet-ico" style={{ background: "#F3E8FF", borderRadius: "50%", width: 38, height: 38, display: "grid", placeItems: "center", color: "#6D28D9" }}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                </svg>
              </span>
              <span className="yt-sheet-label" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                <span style={{ fontWeight: 600, color: "#1F2937" }}>Create a post</span>
                <span style={{ fontSize: 12, color: "#4B5563" }}>Share a photo or text update</span>
              </span>
            </button>
          </div>
        </div>
      )}

      {showShortsStudio && (
        <React.Suspense fallback={null}>
        <VideoRecorderModal
          categories={categories}
          onPublishShort={publishShortFromStudio}
          onClose={() => setShowShortsStudio(false)}
        />
        </React.Suspense>
      )}

      {showPostComposer && userId && (
        <CommunityPostModal
          userId={userId}
          displayName={profileInfoOf(userId).name}
          avatarUrl={profileInfoOf(userId).avatarUrl || undefined}
          color={colorOf(userId)}
          onCreated={() => {
            setShowPostComposer(false);
            setPostsRefreshKey(k => k + 1);
            setChannelInitialTab("posts");
            if (playing) setMiniPlayer(true);
            setShortsOpen(false);
            setShowUpload(false);
            setShowAuth(false);
            setSelectedChannel({
              id: userId,
              name: profileInfoOf(userId).name
            });
            setMessage("Post publish हो गया!");
          }}
          onClose={() => setShowPostComposer(false)}
        />
      )}

      {showMonetization && (
        <React.Suspense fallback={null}>
        <MonetizationDashboard
          userId={userId}
          subscribers={mySubCount}
          publicViews={myTotalViews}
          fmt={fmt}
          closeInfoRef={closeEarnInfoRef}
          missingThumbCount={myMissingThumbCount}
          onBackfillThumbnails={userId ? handleBackfillThumbnails : undefined}
          onClose={() => setShowMonetization(false)}
        />
        </React.Suspense>
      )}

      {showYouTab && userId && !selectedChannel && !(playing && !miniPlayer) && !shortsOpen && !showUpload && !showAuth && !showPlaylists && !ownerDashOpen && (
        <div style={{ position: "fixed", inset: 0, bottom: 56, zIndex: 25, overflowY: "auto", background: "#FFFFFF" }}>
          <YouProfileTab
            userId={userId}
            userEmail={userEmail}
            displayName={profileInfoOf(userId).name}
            handle={profileInfoOf(userId).handle}
            avatarUrl={profileInfoOf(userId).avatarUrl || undefined}
            color={colorOf(userId)}
            videos={videos}
            historyIds={history}
            watchLaterIds={watchLater}
            incognitoMode={settings.incognitoMode}
            privacyLikedPrivate={settings.privacyLikedPrivate}
            channelNameOf={v => channelNameOf(v as Video)}
            fmt={fmt}
            subscriberCount={mySubCount}
            onSubCountChange={setMySubCount}
            unreadNotifs={unreadNotifsCount}
            onOpenMonetization={openMonetization}
            onOpenOwnerDashboard={isOwnerEmail(userEmail) ? openOwnerDashboard : undefined}
            missingThumbCount={myMissingThumbCount}
            onBackfillThumbnails={handleBackfillThumbnails}
            canInstallApp={pwa.canInstall}
            onInstallApp={pwa.promptInstall}
            iosInstallHint={pwa.iosHintOpen}
            onOpenVoiceSearch={openVoiceSearch}
            onOpenAccounts={openAccountSwitcherModal}
            onOpenNotifications={() => {
              const next = !showNotifs;
              setShowNotifs(next);
              setShowSearch(false);
              if (next && userId) void loadNotifications(userId, false);
            }}
            onOpenSearch={() => {
              setShowYouTab(false);
              setShowSearch(true);
              setShowNotifs(false);
            }}
            onOpenSettings={() => openSettingsModal("main")}
            onViewChannel={() => {
              captureNavSnapshot();
              pushNavState("channel");
              setShowYouTab(false);
              setChannelInitialTab("videos");
              setSelectedChannel({
                id: userId,
                name: profileInfoOf(userId).name
              });
            }}
            onOpenAccountRecovery={() => openSettingsModal("account")}
            onOpenHistory={() => {
              captureNavSnapshot();
              pushNavState("channel");
              setShowYouTab(false);
              setChannelInitialTab("history" as "videos");
              setSelectedChannel({
                id: userId,
                name: profileInfoOf(userId).name
              });
            }}
            onOpenWatchLater={() => {
              captureNavSnapshot();
              pushNavState("channel");
              setShowYouTab(false);
              setChannelInitialTab("watchlater" as "videos");
              setSelectedChannel({
                id: userId,
                name: profileInfoOf(userId).name
              });
            }}
            onOpenPlaylists={() => {
              pushNavState("playlists");
              setShowYouTab(false);
              loadPlaylists();
            }}
            onOpenVideo={v => {
              playVideo(v as Video);
            }}
            onOpenShort={(v, list) => {
              openShorts(v as Video, list as Video[]);
            }}
            onDeleteVideo={v => deleteVideo(v as Video)}
            onTurnOffIncognito={() => updateSettings({ incognitoMode: false })}
          />
        </div>
      )}

      {showAccountSwitcher && (
        <AccountSwitcherSheet
          activeUser={
            userId
              ? {
                  id: userId,
                  email: userEmail,
                  name: profileInfoOf(userId).name,
                  avatarUrl: profileInfoOf(userId).avatarUrl || undefined,
                  color: colorOf(userId)
                }
              : null
          }
          savedAccounts={savedAccounts}
          switchingId={switchingAccountId}
          incognitoMode={settings.incognitoMode}
          restrictedMode={settings.restrictedMode}
          onAddAccount={() => {
            setShowAccountSwitcher(false);
            setShowYouTab(false);
            setAuthMode("login");
            pushNavState("auth");
            setShowAuth(true);
          }}
          onToggleChildMode={() => {
            updateSettings({ restrictedMode: !settings.restrictedMode });
          }}
          onManageAccounts={() => {
            setShowAccountSwitcher(false);
            openSettingsModal("account");
          }}
          onToggleIncognito={() => {
            updateSettings({ incognitoMode: !settings.incognitoMode });
            setShowAccountSwitcher(false);
          }}
          onSelectSavedAccount={acc => {
            void switchToSavedAccount(acc);
          }}
          onClose={() => setShowAccountSwitcher(false)}
        />
      )}

      {showSettings && (
        <React.Suspense fallback={null}>
        <SettingsPage
          userId={userId}
          userEmail={userEmail}
          userName={userId ? profileInfoOf(userId).name : ""}
          settings={settings}
          historyCount={history.length}
          initialView={settingsInitialView}
          onUpdateSettings={updateSettings}
          onEditProfile={() => {
            setShowSettings(false);
            pushNavState("editProfile");
            setEditProfileOpen(true);
          }}
          onOpenEarn={() => {
            setShowSettings(false);
            openMonetization();
          }}
          onOpenTerms={() => {
            setShowSettings(false);
            openMonetization();
          }}
          onOpenPrivacy={() => openInfoPage("privacy")}
          onOpenAccountSwitcher={openAccountSwitcherModal}
          onSendPasswordReset={async () => {
            if (!supabase || !userEmail) return "Please login with an email account first.";
            const { error } = await supabase.auth.resetPasswordForEmail(userEmail, {
              redirectTo: window.location.origin
            });
            return error
              ? "Reset email error: " + error.message
              : `Password reset link sent to ${userEmail}. Check inbox & spam folder.`;
          }}
          onClearWatchHistory={() => {
            setHistory([]);
            try { localStorage.removeItem("mivo_history"); } catch {}
          }}
          onLogout={() => {
            setShowSettings(false);
            setShowYouTab(false);
            logOut();
          }}
          onDeleteAccount={handleDeleteAccount}
          onClose={() => setShowSettings(false)}
        />
        </React.Suspense>
      )}

      {showFeed && pwa.canInstall && !installBannerDismissed && (
        <div
          role="region"
          aria-label="Install MIVO App"
          style={{
            position: "fixed",
            left: 12,
            right: 12,
            bottom: "calc(72px + env(safe-area-inset-bottom, 0px))",
            maxWidth: 480,
            margin: "0 auto",
            zIndex: 28,
            background: "rgba(250, 248, 255, 0.97)",
            backdropFilter: "blur(10px)",
            border: "1px solid #DDD6FE",
            borderRadius: 14,
            padding: "10px 12px",
            boxShadow: "0 10px 28px rgba(109,40,217,0.16)"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <img
              src="/icons/mivo-icon.svg"
              alt="MIVO"
              style={{ width: 36, height: 36, borderRadius: 9, flex: "none" }}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: "#4C1D95" }}>
                Install MIVO App
              </div>
              <div style={{ fontSize: 11.5, color: "#6B7280", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {pwa.isIos ? "Add to Home Screen for full-screen mode" : "Fast launch, no browser bar"}
              </div>
            </div>
            <button
              type="button"
              onClick={pwa.promptInstall}
              style={{
                background: "#7C3AED",
                color: "#fff",
                border: 0,
                borderRadius: 999,
                padding: "7px 13px",
                fontSize: 12.5,
                fontWeight: 700,
                cursor: "pointer",
                whiteSpace: "nowrap",
                flex: "none"
              }}
            >
              Install
            </button>
            <button
              type="button"
              aria-label="Dismiss install banner"
              onClick={() => {
                setInstallBannerDismissed(true);
                try { sessionStorage.setItem("mivo_install_dismissed", "1"); } catch {}
              }}
              style={{
                background: "none",
                border: 0,
                color: "#a1a1aa",
                fontSize: 16,
                padding: "2px 4px",
                cursor: "pointer",
                flex: "none"
              }}
            >
              ✕
            </button>
          </div>
          {pwa.iosHintOpen && (
            <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid #EDE9FE", fontSize: 12, color: "#4C1D95", lineHeight: 1.4 }}>
              On iPhone / iPad: tap <strong>Share</strong> in Safari, then select <strong>Add to Home Screen</strong>.
            </div>
          )}
        </div>
      )}

      <nav className="bottomnav" aria-label="Bottom navigation">
        <button
          type="button"
          className={active === "Home" && !shortsOpen && !showUpload ? "on" : ""}
          aria-label="Home"
          onClick={() => go("Home")}
        >
          <Ic d={P.home} size={22} />
          <span className="bn-label">Home</span>
        </button>
        <button
          type="button"
          className={shortsOpen ? "on" : ""}
          aria-label="Shorts"
          onClick={() => go("Shorts")}
        >
          <ShortsIcon size={22} />
          <span className="bn-label">Shorts</span>
        </button>
        <button
          type="button"
          className={showUpload ? "on" : ""}
          aria-label="Upload"
          onClick={openUpload}
        >
          <span className="plusbtn"><Ic d={P.plus} size={22} /></span>
        </button>
        <button
          type="button"
          className={active === "Subscriptions" && !shortsOpen && !showUpload ? "on" : ""}
          aria-label="Subscriptions"
          onClick={() => go("Subscriptions")}
        >
          <Ic d={P.subs} size={22} />
          <span className="bn-label">Subs</span>
        </button>
        <button
          type="button"
          className={active === "Your Channel" && !shortsOpen && !showUpload ? "on" : ""}
          aria-label="Profile"
          onClick={() => go("Your Channel")}
        >
          {userId ? (
            <Avatar
              id={userId}
              name={profileInfoOf(userId).name}
              avatarUrl={profileInfoOf(userId).avatarUrl || undefined}
              size={22}
            />
          ) : (
            <Ic d={P.user} size={22} />
          )}
          <span className="bn-label">Profile</span>
        </button>
      </nav>

      <React.Suspense fallback={null}>
      {analyticsVideo && (
        <VideoAnalyticsModal
          video={analyticsVideo}
          currentUserId={userId}
          fmt={fmt}
          onClose={() => setAnalyticsVideo(null)}
        />
      )}

      {editProfileOpen && userId && (
        <EditProfileModal
          userId={userId}
          color={colorOf(userId)}
          initial={{
            fullName: profileInfoOf(userId).name,
            username: (profilesMap[userId]?.username || userUsername || "").replace(/^@+/, ""),
            about: profileInfoOf(userId).about || "",
            avatarUrl: profileInfoOf(userId).avatarUrl || "",
            bannerUrl: profileInfoOf(userId).bannerUrl || "",
            websiteUrl: profileInfoOf(userId).websiteUrl || "",
            socialLinks: profileInfoOf(userId).socialLinks || {}
          }}
          onSaved={(updated: EditableProfile) => {
            setUserDisplayName(updated.fullName);
            setUserUsername(updated.username);
            setUserAbout(updated.about);
            setUserAvatarUrl(updated.avatarUrl);
            setUserBannerUrl(updated.bannerUrl || "");
            setUserWebsiteUrl(updated.websiteUrl || "");
            setUserSocialLinks(updated.socialLinks || {});
            setProfilesMap(prev => {
              const next = {
                ...prev,
                [userId]: {
                  full_name: updated.fullName,
                  username: updated.username,
                  about: updated.about,
                  avatar_url: updated.avatarUrl,
                  banner_url: updated.bannerUrl || "",
                  website_url: updated.websiteUrl || "",
                  social_links: updated.socialLinks || {}
                }
              };
              try {
                localStorage.setItem("mivo_profiles_cache_v1", JSON.stringify(next));
              } catch {}
              return next;
            });
            setSelectedChannel(prev =>
              prev && prev.id === userId ? { ...prev, name: updated.fullName } : prev
            );
            setMessage("Profile saved!");
          }}
          onClose={() => setEditProfileOpen(false)}
        />
      )}
      </React.Suspense>

      {showVoiceSearch && (
        <VoiceSearchModal
          onResult={handleVoiceSearchResult}
          onUnsupported={msg => setMessage(msg)}
          onClose={() => setShowVoiceSearch(false)}
        />
      )}

      {deleteTarget && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="mivo-del-title"
          onClick={() => {
            if (!deleteBusy) {
              setDeleteTarget(null);
              setDeleteError("");
            }
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 130,
            background: "rgba(10,10,15,0.72)",
            display: "grid",
            placeItems: "center",
            padding: 16
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 400,
              background: "#FFFFFF",
              border: "1px solid #FECACA",
              borderRadius: 16,
              padding: "18px 18px 16px",
              color: "#0F0F0F",
              boxShadow: "0 20px 50px rgba(0,0,0,0.45)"
            }}
          >
            <h3 id="mivo-del-title" style={{ margin: "0 0 8px", fontSize: 17, fontWeight: 800, color: "#B91C1C" }}>
              Delete Video?
            </h3>
            <p style={{ margin: "0 0 10px", fontSize: 13.5, color: "#374151", lineHeight: 1.45 }}>
              क्या आप वाकई यह {deleteTarget.is_short ? "Short" : "वीडियो"} स्थायी रूप से हटाना चाहते हैं?
              Database और Storage से इसकी फ़ाइलें भी हट जाएँगी।
            </p>
            <div
              style={{
                background: "#FAF5FF",
                border: "1px solid #EDE9FE",
                borderRadius: 10,
                padding: "9px 11px",
                fontSize: 13,
                fontWeight: 700,
                color: "#1F2937",
                marginBottom: 12,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {deleteTarget.title}
            </div>

            {deleteError && (
              <div
                role="alert"
                style={{
                  background: "#FEF2F2",
                  border: "1px solid #FECACA",
                  color: "#B91C1C",
                  borderRadius: 10,
                  padding: "9px 11px",
                  fontSize: 12.5,
                  lineHeight: 1.45,
                  marginBottom: 12
                }}
              >
                {deleteError}
              </div>
            )}

            <div style={{ display: "flex", gap: 10 }}>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={confirmDeleteVideo}
                style={{
                  flex: 1,
                  background: deleteBusy ? "#9CA3AF" : "#DC2626",
                  color: "#FFFFFF",
                  border: 0,
                  borderRadius: 22,
                  padding: "11px 16px",
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: deleteBusy ? "default" : "pointer"
                }}
              >
                {deleteBusy ? "Deleting..." : "Delete"}
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteError("");
                }}
                style={{
                  background: "#F3E8FF",
                  color: "#4C1D95",
                  border: "1px solid #DDD6FE",
                  borderRadius: 22,
                  padding: "11px 18px",
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: deleteBusy ? "default" : "pointer"
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteNotice && (
        <div
          role="status"
          style={{
            position: "fixed",
            left: 12,
            right: 12,
            bottom: "calc(72px + env(safe-area-inset-bottom, 0px))",
            zIndex: 135,
            maxWidth: 460,
            margin: "0 auto",
            background: deleteNotice.kind === "warn" ? "#92400E" : "#4C1D95",
            color: "#FFFFFF",
            border: `1px solid ${deleteNotice.kind === "warn" ? "#FBBF24" : "#A78BFA"}`,
            borderRadius: 12,
            padding: "11px 14px",
            fontSize: 13,
            lineHeight: 1.4,
            display: "flex",
            alignItems: "center",
            gap: 10,
            boxShadow: "0 12px 30px rgba(0,0,0,0.35)"
          }}
        >
          <span style={{ flex: 1 }}>{deleteNotice.text}</span>
          <button
            type="button"
            aria-label="Close notification"
            onClick={() => setDeleteNotice(null)}
            style={{
              background: "rgba(255,255,255,0.18)",
              color: "#FFFFFF",
              border: 0,
              borderRadius: "50%",
              width: 24,
              height: 24,
              fontSize: 13,
              cursor: "pointer",
              flex: "none"
            }}
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
