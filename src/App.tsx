import React, { useEffect, useRef, useState } from "react";
import { supabase } from "./lib/supabase";
import {
  generateChapters,
  generateHashtags,
  generateTakeaways,
  readDuration,
  fmtStamp,
  saveAIPack,
  loadAIPack,
  type AIPack
} from "./lib/aiAssist";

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
  "Comedy", "Music", "Gaming", "Sports", "Travel",
  "Nature", "Family", "News", "Entertainment", "Tech"
];

const topTabs = [
  "All", "Trending", "News", "Entertainment", "Music",
  "Live", "Comedy", "Sports", "Tech", "Gaming"
];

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
  borderRadius: 8,
  border: "1px solid #39394b",
  background: "#171722",
  color: "white"
};

const timeAgo = (date: string) => {
  const seconds = Math.floor(
    (Date.now() - new Date(date).getTime()) / 1000
  );
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return Math.floor(seconds / 60) + " min ago";
  if (seconds < 86400) return Math.floor(seconds / 3600) + " hours ago";
  return Math.floor(seconds / 86400) + " days ago";
};

const fmt = (n: number) =>
  n >= 1000000 ? (n / 1000000).toFixed(1) + "M" :
  n >= 1000 ? (n / 1000).toFixed(1) + "K" : String(n);

const fmtTime = (s: number) => {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return m + ":" + (sec < 10 ? "0" : "") + sec;
};

const hash = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};

const handleOf = (id: string) =>
  "@user" + String(10000 + (hash(id) % 90000));

const channelNameOf = (v: Pick<Video, "channel_name" | "user_id">) =>
  v.channel_name?.trim() || handleOf(v.user_id);

const downloadUrlOf = (url: string) => {
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("download", "");
    return parsed.toString();
  } catch {
    return url;
  }
};

const colorOf = (id: string) =>
  ["#8b5cf6", "#ef4444", "#10b981", "#f59e0b", "#3b82f6", "#ec4899"][
    hash(id) % 6
  ];

const rotate = <T,>(arr: T[], k: number) => {
  if (!arr.length) return arr;
  const n = (k * 6) % arr.length;
  return arr.slice(n).concat(arr.slice(0, n));
};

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
  trash: "M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"
};

const ShortsIcon = ({ size = 24 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round">
    <rect x="6" y="2" width="12" height="20" rx="4" />
    <path d="M10 9l5 3-5 3z" />
  </svg>
);

const Avatar = ({ id, name, size = 36 }:
  { id: string; name?: string | null; size?: number }) => {
  const label = (name?.trim() || handleOf(id).slice(1)).charAt(0).toUpperCase();
  return (
    <div style={{
      width: size, height: size, borderRadius: "50%",
      background: colorOf(id), flex: "none",
      display: "flex", alignItems: "center", justifyContent: "center",
      fontWeight: 700, fontSize: size * 0.42
    }}>
      {label}
    </div>
  );
};

/* ---------- Home feed: long video card (autoplay muted preview) ---------- */
function FeedCard({ video, onOpen }:
  { video: Video; onOpen: (v: Video) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const [dur, setDur] = useState(0);
  const [pct, setPct] = useState(0);
  const [on, setOn] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el || window.innerWidth > 700) return;
    const io = new IntersectionObserver(
      ([e]) => setOn(e.intersectionRatio > 0.6),
      { threshold: [0, 0.6, 1] }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const v = vid.current;
    if (!v) return;
    if (on) v.play().catch(() => {});
    else v.pause();
  }, [on]);

  return (
    <article className="feedcard">
      <div ref={box} className="feedthumb" onClick={() => onOpen(video)}>
        <video
          ref={vid}
          src={`${video.video_url}#t=0.5`}
          poster={video.thumbnail_url || undefined}
          preload="metadata"
          muted loop playsInline
          onLoadedMetadata={e => setDur(e.currentTarget.duration || 0)}
          onTimeUpdate={e => {
            const v = e.currentTarget;
            if (v.duration) setPct((v.currentTime / v.duration) * 100);
          }}
        />
        {dur > 0 && <span className="dur">{fmtTime(dur)}</span>}
        {on && <div className="feedbar" style={{ width: pct + "%" }} />}
      </div>

      <div className="feedrow">
        <Avatar id={video.user_id} name={video.channel_name} size={36} />
        <div className="feedtext" onClick={() => onOpen(video)}>
          <div className="feedtitle">{video.title}</div>
          <div className="feedmeta">
            {channelNameOf(video)} · {fmt(video.views || 0)} views · {timeAgo(video.created_at)}
          </div>
        </div>
      </div>
    </article>
  );
}

/* ---------- Shorts shelf inside Home ---------- */
function Shelf({ shorts, onOpen }:
  { shorts: Video[]; onOpen: (v: Video) => void }) {
  return (
    <section className="shelf">
      <div style={{
        display: "flex", alignItems: "center", gap: 8,
        padding: "6px 12px", fontSize: 18, fontWeight: 700
      }}>
        <span style={{ color: "#f43f5e" }}><ShortsIcon /></span> Shorts
      </div>
      <div className="shelfrow">
        {shorts.map(v => (
          <div key={v.id} className="shelfcard" onClick={() => onOpen(v)}>
            <video
              src={`${v.video_url}#t=0.5`}
              poster={v.thumbnail_url || undefined}
              preload="metadata" muted playsInline
            />
            <div className="shelftitle">
              <div style={{ fontSize: 13, fontWeight: 600 }}>{v.title}</div>
              <div style={{ fontSize: 11, color: "#ddd" }}>
                {fmt(v.views || 0)} views
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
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
};

function ShortItem({ video, active, muted, ui, actions }: {
  video: Video;
  active: boolean;
  muted: boolean;
  ui: ShortUI;
  actions: ShortActions;
}) {
  const vid = useRef<HTMLVideoElement>(null);
  const [pct, setPct] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const v = vid.current;
    if (!v) return;
    if (active) {
      v.currentTime = 0;
      v.muted = muted;
      setPaused(false);
      v.play().catch(() => {
        v.muted = true;
        v.play().catch(() => {});
      });
    } else {
      v.pause();
    }
  }, [active]);

  useEffect(() => {
    if (vid.current) vid.current.muted = muted;
  }, [muted]);

  const tap = () => {
    const v = vid.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      setPaused(false);
    } else {
      v.pause();
      setPaused(true);
    }
  };

  return (
    <div className="shortitem">
      <div className="shortbox">
        <video
          ref={vid}
          src={video.video_url}
          poster={video.thumbnail_url || undefined}
          loop playsInline preload="metadata"
          onClick={tap}
          onTimeUpdate={e => {
            const v = e.currentTarget;
            if (v.duration) setPct((v.currentTime / v.duration) * 100);
          }}
        />
        {paused && <div className="pauseicon">▶</div>}

        <div className="rail">
          <button onClick={actions.onLike} aria-label="Like">
            <Ic d={P.like} size={26} fill={ui.liked ? "#fff" : "none"} />
            <span>{fmt(ui.likeCount)}</span>
          </button>
          <button onClick={actions.onDislike} aria-label="Dislike">
            <Ic d={P.dislike} size={26} fill={ui.disliked ? "#fff" : "none"} />
            <span>{ui.dislikeCount > 0 ? fmt(ui.dislikeCount) : "Dislike"}</span>
          </button>
          <button onClick={actions.onComment} aria-label="Comments">
            <Ic d={P.comment} size={26} />
            <span>{ui.commentCount > 0 ? fmt(ui.commentCount) : "Comment"}</span>
          </button>
          <button onClick={actions.onSave} aria-label="Save to playlist">
            <Ic d={P.save} size={26} />
            <span>Save</span>
          </button>
          <button onClick={actions.onShare} aria-label="Share">
            <Ic d={P.share} size={26} />
            <span>Share</span>
          </button>
          {video.allow_download === true && (
            <a
              href={downloadUrlOf(video.video_url)}
              download
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Download"
              style={{
                color: "#fff", textDecoration: "none",
                display: "flex", flexDirection: "column",
                alignItems: "center", gap: 4, fontSize: 12,
                textShadow: "0 1px 3px rgba(0,0,0,.8)"
              }}
            >
              <Ic d={P.download} size={26} />
              <span>Download</span>
            </a>
          )}
          <button onClick={actions.onReport} aria-label="Report">
            <Ic d={P.flag} size={24} />
            <span>Report</span>
          </button>
          {ui.isMine && (
            <button onClick={actions.onDelete} aria-label="Delete">
              <span style={{ fontSize: 22 }}>🗑</span>
              <span>Delete</span>
            </button>
          )}
        </div>

        <div className="shortinfo">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Avatar id={video.user_id} name={video.channel_name} size={36} />
            <span style={{ fontSize: 15, fontWeight: 600 }}>
              {channelNameOf(video)}
            </span>
            {!ui.isMine && (
              <button className="subbtn" onClick={actions.onSub}>
                {ui.subscribed ? "Subscribed" : "Subscribe"}
              </button>
            )}
          </div>
          <div className="shorttitle">
            {video.title}{" "}
            <span style={{ color: "#ddd" }}>
              {video.category ? `#${video.category.toLowerCase()} ` : ""}#shorts
            </span>
          </div>
        </div>

        <div className="shortbar" style={{ width: pct + "%" }} />
      </div>
    </div>
  );
}

function ShortsViewer({ list, start, onClose, onActive, ui, actions }: {
  list: Video[];
  start: number;
  onClose: () => void;
  onActive: (v: Video) => void;
  ui: ShortUI;
  actions: ShortActions;
}) {
  const sc = useRef<HTMLDivElement>(null);
  const [idx, setIdx] = useState(start);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const el = sc.current;
    if (el) el.scrollTop = start * el.clientHeight;
  }, []);

  useEffect(() => {
    if (list[idx]) onActive(list[idx]);
  }, [idx]);

  const onScroll = () => {
    const el = sc.current;
    if (!el || !el.clientHeight) return;
    const i = Math.round(el.scrollTop / el.clientHeight);
    if (i !== idx) setIdx(i);
  };

  return (
    <div className="shortsview">
      <div className="shorttop">
        <button onClick={onClose} aria-label="Close shorts"><Ic d={P.back} size={26} /></button>
        <button onClick={() => setMuted(m => !m)} aria-label={muted ? "Unmute" : "Mute"}>
          {muted ? "🔇" : "🔊"}
        </button>
      </div>

      <div className="shortscroll" ref={sc} onScroll={onScroll}>
        {list.map((v, i) => (
          <ShortItem
            key={v.id}
            video={v}
            active={i === idx}
            muted={muted}
            ui={i === idx ? ui : {
              liked: false, likeCount: 0,
              disliked: false, dislikeCount: 0,
              commentCount: 0, subscribed: false, isMine: false
            }}
            actions={actions}
          />
        ))}
      </div>
    </div>
  );
}

/* ---------- App ---------- */
export default function App() {
  const [active, setActive] = useState("Home");
  const [videos, setVideos] = useState<Video[]>([]);
  const [playing, setPlaying] = useState<Video | null>(null);
  const [loading, setLoading] = useState(true);

  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState("");

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [showSearch, setShowSearch] = useState(false);
  const [showNotifs, setShowNotifs] = useState(false);

  const [showAuth, setShowAuth] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMsg, setAuthMsg] = useState("");

  const [showUpload, setShowUpload] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [uploadCategory, setUploadCategory] = useState("Comedy");
  const [uploadKind, setUploadKind] = useState("long");
  const [uploadMsg, setUploadMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [disliked, setDisliked] = useState(false);
  const [dislikeCount, setDislikeCount] = useState(0);
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentText, setCommentText] = useState("");

  const [subscribed, setSubscribed] = useState(false);
  const [subIds, setSubIds] = useState<string[]>([]);
  const [playlistName, setPlaylistName] = useState("");
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [message, setMessage] = useState("");

  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState("spam");
  const [reportNote, setReportNote] = useState("");
  const [reportMsg, setReportMsg] = useState("");

  const [shortsOpen, setShortsOpen] = useState(false);
  const [shortsList, setShortsList] = useState<Video[]>([]);
  const [shortsStart, setShortsStart] = useState(0);
  const [curShort, setCurShort] = useState<Video | null>(null);
  const [showComments, setShowComments] = useState(false);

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

  const [aiBusy, setAiBusy] = useState(false);
  const [aiPack, setAiPack] = useState<AIPack | null>(null);
  const [aiNote, setAiNote] = useState("");
  const [aiOpen, setAiOpen] = useState(false);
  const playerRef = useRef<HTMLVideoElement>(null);

  const loadVideos = async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    const { data, error } = await supabase
      .from("videos")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      setMessage("Videos load error: " + error.message);
    } else if (data) {
      const list = (data as Video[]).map(v => ({
        ...v,
        is_short: Boolean(v.is_short),
        views: Number(v.views || 0)
      }));
      setVideos(list);

      if (!deepLinked.current) {
        deepLinked.current = true;
        const id = new URLSearchParams(window.location.search).get("video");
        const found = list.find(v => v.id === id);
        if (found) openVideo(found, list);
      }
    }
    setLoading(false);
  };

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setUserId(data.session?.user.id ?? null);
      setUserEmail(data.session?.user.email ?? "");
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setUserId(session?.user.id ?? null);
        setUserEmail(session?.user.email ?? "");
      }
    );

    loadVideos();

    return () => listener.subscription.unsubscribe();
  }, []);

  const requireLogin = () => {
    if (userId) return true;
    setShowAuth(true);
    setPlaying(null);
    setShortsOpen(false);
    setShowComments(false);
    return false;
  };

  const signUp = async () => {
    if (!supabase) return;
    if (!email || password.length < 6) {
      setAuthMsg("Email और कम से कम 6 अक्षर का Password डालें।");
      return;
    }

    setBusy(true);
    const { error } = await supabase.auth.signUp({
      email,
      password
    });
    setBusy(false);
    setAuthMsg(error ? error.message : "Account बन गया। अब Login करें।");
  };

  const logIn = async () => {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password
    });
    setBusy(false);

    if (error) {
      setAuthMsg(error.message);
    } else {
      setShowAuth(false);
      setAuthMsg("");
      setEmail("");
      setPassword("");
    }
  };

  const logOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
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

  const openUpload = () => {
    if (!requireLogin()) return;
    setPlaying(null);
    setShortsOpen(false);
    setShowComments(false);
    setShowUpload(true);
    setShowAuth(false);
  };

  const uploadVideo = async () => {
    if (!requireLogin()) return;

    if (!file || !title.trim()) {
      setUploadMsg("पहले वीडियो चुनें और नाम लिखें।");
      return;
    }

    if (!file.type.startsWith("video/")) {
      setUploadMsg("सही वीडियो फाइल चुनें।");
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      setUploadMsg("वीडियो 50 MB से छोटा होना चाहिए।");
      return;
    }

    setBusy(true);
    setUploadMsg("Uploading...");

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${userId}/${Date.now()}-${safeName}`;

    if (!supabase) return;

    const { error: uploadError } = await supabase.storage
      .from("videos")
      .upload(path, file);

    if (uploadError) {
      setBusy(false);
      setUploadMsg(uploadError.message);
      return;
    }

    const { data: publicData } = supabase.storage
      .from("videos")
      .getPublicUrl(path);

    const { error } = await supabase.from("videos").insert({
      user_id: userId,
      title: title.trim(),
      category: uploadCategory,
      is_short: uploadKind === "short",
      video_url: publicData.publicUrl
    });

    setBusy(false);

    if (error) {
      setUploadMsg(error.message);
      return;
    }

    setFile(null);
    setTitle("");
    setShowUpload(false);
    setUploadMsg("");
    setActive("Home");

    if (fileRef.current) fileRef.current.value = "";

    await loadVideos();
  };

  const registerView = async (video: Video) => {
    setHistory(h => {
      const updated = [video.id, ...h.filter(id => id !== video.id)]
        .slice(0, 100);
      try {
        localStorage.setItem("mivo_history", JSON.stringify(updated));
      } catch {}
      return updated;
    });

    if (!supabase) return;

    const { error } = await supabase.rpc("increment_views", { vid: video.id });
    if (error) {
      console.warn("increment_views RPC error:", error.message);
      return;
    }

    setVideos(prev => prev.map(v =>
      v.id === video.id ? { ...v, views: (v.views || 0) + 1 } : v
    ));
    setPlaying(prev =>
      prev && prev.id === video.id
        ? { ...prev, views: (prev.views || 0) + 1 }
        : prev
    );
  };

  const resetActions = () => {
    setComments([]);
    setLiked(false);
    setLikeCount(0);
    setDisliked(false);
    setDislikeCount(0);
    setSubscribed(false);
  };

  const runUploadAI = async () => {
    if (!file || !title.trim()) {
      setAiNote("पहले वीडियो चुनें और नाम लिखें, फिर AI चलाएँ।");
      return;
    }

    setAiBusy(true);
    setAiNote("");
    try {
      const duration = await readDuration(file);
      const pack: AIPack = {
        chapters: generateChapters(duration),
        hashtags: generateHashtags(title, uploadCategory),
        takeaways: []
      };
      if (!pack.chapters.length) {
        setAiNote("वीडियो की अवधि पढ़ नहीं पाए। फिर भी hashtags नीचे हैं।");
      }
      setAiPack(pack);
    } catch {
      setAiPack({
        chapters: [],
        hashtags: generateHashtags(title, uploadCategory),
        takeaways: []
      });
      setAiNote("वीडियो की अवधि पढ़ नहीं पाए — केवल hashtags बनाए।");
    }
    setAiBusy(false);
  };

  const applyAIHashtags = () => {
    if (!aiPack) return;
    setTitle(t => {
      const base = t.replace(/#[\p{L}\p{N}_]+/gu, "").trimEnd();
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
    if (existing) {
      setAiPack(existing);
      setAiOpen(true);
      return;
    }
    const pack: AIPack = {
      chapters: generateChapters(
        playerRef.current?.duration || 0
      ),
      hashtags: generateHashtags(playing.title, playing.category || ""),
      takeaways: generateTakeaways(
        playing.title,
        playing.category || "",
        playerRef.current?.duration || 0
      )
    };
    setAiPack(pack);
    setAiOpen(true);
  };

  const saveWatchAI = () => {
    if (aiPack && playing) {
      saveAIPack(playing.title, aiPack);
      setAiNote("AI Key Moments सेव हो गए — अगली बार यहीं दिखेंगे।");
    }
  };

  const jumpTo = (time: number) => {
    const v = playerRef.current;
    if (!v) return;
    v.currentTime = time;
    v.play().catch(() => {});
  };

  const loadVideoActions = async (video: Video) => {
    if (!supabase) return;

    const [likesResult, dislikesResult, commentsResult] = await Promise.all([
      supabase.from("likes")
        .select("user_id", { count: "exact", head: true })
        .eq("video_id", video.id)
        .eq("value", 1),

      supabase.from("likes")
        .select("user_id", { count: "exact", head: true })
        .eq("video_id", video.id)
        .eq("value", -1),

      supabase.from("comments")
        .select("*")
        .eq("video_id", video.id)
        .order("created_at", { ascending: false })
    ]);

    setLikeCount(likesResult.count || 0);
    setDislikeCount(dislikesResult.count || 0);
    setComments((commentsResult.data || []) as Comment[]);

    if (!userId) {
      setLiked(false);
      setDisliked(false);
      setSubscribed(false);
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

    setLiked(myLike.data?.value === 1);
    setDisliked(myLike.data?.value === -1);
    setSubscribed(!!subscriptionResult.data);
  };

  const playVideo = async (video: Video) => {
    setPlaying(video);
    setShortsOpen(false);
    setShowComments(false);
    setShowUpload(false);
    setShowAuth(false);
    setShowPlaylists(false);
    setShowReport(false);
    resetActions();
    setMessage("");
    window.scrollTo(0, 0);

    setAiOpen(false);
    setAiNote("");
    setAiPack(loadAIPack(video.title));

    registerView(video);
    await loadVideoActions(video);
  };

  const openShorts = (start?: Video, source?: Video[]) => {
    const list = (source || videos).filter(v => v.is_short);

    if (list.length === 0) {
      setMessage("अभी कोई Short वीडियो नहीं है। Upload में Short Video चुनकर डालें।");
      setActive("Home");
      return;
    }

    const i = start ? Math.max(0, list.findIndex(v => v.id === start.id)) : 0;

    setMessage("");
    setShortsList(list);
    setShortsStart(i);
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
    else playVideo(video);
  };

  const closeShorts = () => {
    setShortsOpen(false);
    setShowComments(false);
    setShowReport(false);
    setCurShort(null);
    setActive("Home");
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
    const t = shortsOpen ? curShort : playing;
    if (t) loadVideoActions(t);
  }, [userId]);

  const target = () => (shortsOpen ? curShort : playing);

  const setReaction = async (val: 1 | -1) => {
    if (!supabase) return;
    const t = target();
    if (!t || !requireLogin()) return;

    const current = liked ? 1 : disliked ? -1 : 0;

    if (current === val) {
      const { error } = await supabase.from("likes")
        .delete()
        .eq("video_id", t.id)
        .eq("user_id", userId);

      if (error) return alert(error.message);

      if (val === 1) {
        setLiked(false);
        setLikeCount(n => Math.max(0, n - 1));
      } else {
        setDisliked(false);
        setDislikeCount(n => Math.max(0, n - 1));
      }
    } else {
      const { error } = await supabase.from("likes").upsert({
        video_id: t.id,
        user_id: userId,
        value: val
      });

      if (error) return alert(error.message);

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
  };

  const toggleLike = () => setReaction(1);
  const toggleDislike = () => setReaction(-1);

  const openReport = () => {
    const t = target();
    if (!t) return;
    setReportReason("spam");
    setReportNote("");
    setReportMsg("");
    setShowReport(true);
  };

  const submitReport = (e: React.FormEvent) => {
    e.preventDefault();
    setReportMsg(
      "अभी डेटाबेस में reports table नहीं बना है, इसलिए रिपोर्ट सेव नहीं की गई। SQL मंज़ूरी के बाद यहाँ से सीधे रिपोर्ट सेव होगी।"
    );
  };

  const addComment = async () => {
    if (!supabase) return;
    const t = target();
    if (!t || !requireLogin()) return;
    if (!commentText.trim()) return;

    const { error } = await supabase.from("comments").insert({
      video_id: t.id,
      user_id: userId,
      content: commentText.trim()
    });

    if (error) {
      alert(error.message);
      return;
    }

    setCommentText("");
    await loadVideoActions(t);
  };

  const deleteComment = async (commentId: string) => {
    if (!supabase || !requireLogin()) return;

    const { error } = await supabase.from("comments")
      .delete()
      .eq("id", commentId)
      .eq("user_id", userId);

    if (error) return alert(error.message);

    const t = target();
    if (t) await loadVideoActions(t);
  };

  const shareVideo = async () => {
    const t = target();
    if (!t) return;

    const url = window.location.origin + "/?video=" + t.id;

    try {
      if (navigator.share) {
        await navigator.share({
          title: t.title,
          url
        });
      } else {
        await navigator.clipboard.writeText(url);
        alert("Video link copied!");
      }
    } catch (error) {
      console.log(error);
    }
  };

  const toggleSubscribe = async () => {
    if (!supabase) return;
    const t = target();
    if (!t || !requireLogin()) return;

    if (t.user_id === userId) {
      alert("आप अपने चैनल को Subscribe नहीं कर सकते।");
      return;
    }

    if (subscribed) {
      const { error } = await supabase.from("subscriptions")
        .delete()
        .eq("user_id", userId)
        .eq("channel_id", t.user_id);

      if (error) return alert(error.message);
      setSubscribed(false);
    } else {
      const { error } = await supabase.from("subscriptions").insert({
        user_id: userId,
        channel_id: t.user_id
      });

      if (error) return alert(error.message);
      setSubscribed(true);
    }
  };

  const loadPlaylists = async () => {
    if (!supabase || !requireLogin()) return;

    const { data, error } = await supabase.from("video_playlists")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (error) {
      alert(error.message);
      return;
    }

    setPlaylists((data || []) as Playlist[]);
    setShowPlaylists(true);
  };

  const createPlaylist = async () => {
    if (!supabase || !requireLogin()) return;
    if (!playlistName.trim()) return;

    const { error } = await supabase.from("video_playlists").insert({
      user_id: userId,
      name: playlistName.trim()
    });

    if (error) return alert(error.message);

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
      alert(error.message);
      return;
    }

    setShowPlaylists(false);
    alert("Video playlist में सेव हो गया।");
  };

  const deleteVideo = async (video: Video) => {
    if (!supabase || !requireLogin()) return;
    if (video.user_id !== userId) return;

    if (!window.confirm("क्या आप यह वीडियो हटाना चाहते हैं?")) return;

    const { error } = await supabase.from("videos")
      .delete()
      .eq("id", video.id)
      .eq("user_id", userId);

    if (error) return alert(error.message);

    if (playing?.id === video.id) setPlaying(null);
    if (shortsOpen) closeShorts();

    setVideos(prev => prev.filter(v => v.id !== video.id));
  };

  const loadSubs = async () => {
    if (!supabase || !userId) return;
    const { data } = await supabase.from("subscriptions")
      .select("channel_id")
      .eq("user_id", userId);
    setSubIds((data || []).map((r: { channel_id: string }) => r.channel_id));
  };

  const go = (tab: string) => {
    setActive(tab);
    setPlaying(null);
    setShortsOpen(false);
    setShowComments(false);
    setShowUpload(false);
    setShowAuth(false);
    setShowPlaylists(false);
    setShowNotifs(false);
    setMessage("");

    if (tab === "Shorts") {
      openShorts();
      return;
    }

    if (tab === "Your Channel" || tab === "Playlists" ||
        tab === "Subscriptions") {
      if (!requireLogin()) return;
    }

    if (tab === "Playlists") loadPlaylists();
    if (tab === "Subscriptions") loadSubs();
  };

  const pickTab = (t: string) => {
    go("Home");
    setCategory(t);
  };

  const tabSelected = (t: string) =>
    active === "Home" && category === t;

  const filteredVideos = videos.filter(video => {
    const matchesTab =
      active === "Your Channel" ? video.user_id === userId :
      active === "History" ? history.includes(video.id) :
      active === "Subscriptions" ? subIds.includes(video.user_id) :
      active === "Live" || active === "Series" ? false :
      true;

    const matchesSearch =
      video.title.toLowerCase().includes(search.toLowerCase());

    const matchesCategory =
      category === "All" || category === "Trending" ||
      video.category === category;

    return matchesTab && matchesSearch && matchesCategory;
  });

  const feedVideos = category === "Trending"
    ? [...filteredVideos].sort((a, b) => (b.views || 0) - (a.views || 0))
    : filteredVideos;

  const showFeed = !playing && !showAuth && !showUpload &&
    !showPlaylists && !shortsOpen;

  const isHome = active === "Home" || active === "Explore";
  const longs = feedVideos.filter(v => !v.is_short);
  const shortsF = feedVideos.filter(v => v.is_short);

  const rows: React.ReactNode[] = [];
  if (isHome) {
    longs.forEach((v, i) => {
      rows.push(<FeedCard key={v.id} video={v} onOpen={x => openVideo(x)} />);
      if ((i + 1) % 4 === 0 && shortsF.length) {
        rows.push(
          <Shelf key={"shelf" + i}
            shorts={rotate(shortsF, (i + 1) / 4 - 1)}
            onOpen={x => openShorts(x)} />
        );
      }
    });
    if (longs.length < 4 && shortsF.length) {
      rows.push(
        <Shelf key="shelf-end" shorts={shortsF}
          onOpen={x => openShorts(x)} />
      );
    }
  } else {
    filteredVideos.forEach(v => {
      rows.push(<FeedCard key={v.id} video={v} onOpen={x => openVideo(x)} />);
    });
  }

  const shortUI: ShortUI = {
    liked,
    likeCount,
    disliked,
    dislikeCount,
    commentCount: comments.length,
    subscribed,
    isMine: !!curShort && curShort.user_id === userId
  };

  const shortActions: ShortActions = {
    onLike: toggleLike,
    onDislike: toggleDislike,
    onComment: () => setShowComments(true),
    onSave: loadPlaylists,
    onShare: shareVideo,
    onReport: openReport,
    onSub: toggleSubscribe,
    onDelete: () => { if (curShort) deleteVideo(curShort); }
  };

  if (!supabase) {
    return (
      <div style={{
        minHeight: "100vh", background: "#0f0f0f", color: "#fff",
        display: "grid", placeItems: "center", padding: 24,
        fontFamily: "Roboto,Arial,sans-serif"
      }}>
        <div style={{
          maxWidth: 520, background: "#171722", padding: 24,
          borderRadius: 14, border: "1px solid #39394b"
        }}>
          <h2 style={{ color: "#a78bfa", marginTop: 0 }}>MIVO Setup अधूरा है</h2>
          <p style={{ color: "#ddd", lineHeight: 1.6 }}>
            <code>VITE_SUPABASE_URL</code> और <code>VITE_SUPABASE_ANON_KEY</code>{" "}
            environment variables सेट नहीं हैं। कृपया Vercel या लोकल <code>.env.local</code>{" "}
            में इन्हें जोड़कर ऐप को दोबारा चालू करें।
          </p>
        </div>
      </div>
    );
  }

  return (
    <div style={{
      minHeight: "100vh",
      background: "#0f0f0f",
      color: "white",
      fontFamily: "Roboto,Arial,sans-serif"
    }}>
      <style>{`
        * { box-sizing: border-box; }
        button { cursor: pointer; font-family: inherit; }
        .layout { display:flex; }
        .side {
          width:170px; flex:none; padding:10px;
          border-right:1px solid #252525;
        }
        .main { flex:1; min-width:0; padding:0 0 16px; }
        .pad { padding:16px; }
        .topicon {
          background:none; border:0; color:#fff;
          width:40px; height:40px; border-radius:50%;
          display:flex; align-items:center; justify-content:center;
        }
        .topicon:hover { background:#272727; }
        .tabs {
          position:sticky; top:56px; z-index:4;
          background:#0f0f0f; display:flex; gap:8px;
          overflow-x:auto; padding:8px 12px;
          scrollbar-width:none; border-bottom:1px solid #222;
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
          grid-template-columns:repeat(auto-fill,minmax(320px,1fr));
          gap:22px 16px; padding:16px;
        }
        .shelf { grid-column:1/-1; }
        .feedcard { min-width:0; }
        .feedrow {
          display:flex; align-items:flex-start;
          gap:10px; padding:10px 12px 4px;
        }
        .feedtext { min-width:0; flex:1; cursor:pointer; }
        .feedtitle {
          font-size:15px; font-weight:600; line-height:1.3;
          display:-webkit-box; -webkit-line-clamp:2;
          -webkit-box-orient:vertical; overflow:hidden;
        }
        .feedmeta {
          font-size:12px; color:#aaa; margin-top:3px;
          white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
        }
        .feedthumb {
          position:relative; aspect-ratio:16/9;
          background:#202020; border-radius:12px;
          overflow:hidden; cursor:pointer;
        }
        .feedthumb video {
          width:100%; height:100%; object-fit:cover; display:block;
        }
        .dur {
          position:absolute; right:8px; bottom:10px;
          background:rgba(0,0,0,.75); border-radius:6px;
          padding:2px 6px; font-size:12px; font-weight:600;
        }
        .actionrow {
          display:flex; gap:8px; overflow-x:auto;
          padding:2px 16px 12px; scrollbar-width:none;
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
          margin:0 16px 14px; padding:14px;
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
          position:absolute; left:0; bottom:0; height:3px;
          background:#f00;
        }
        .shelfrow {
          display:flex; gap:10px; overflow-x:auto;
          padding:6px 12px 10px; scrollbar-width:none;
        }
        .shelfrow::-webkit-scrollbar { display:none; }
        .shelfcard {
          position:relative; flex:none; width:160px;
          aspect-ratio:9/16; border-radius:12px;
          overflow:hidden; background:#202020; cursor:pointer;
        }
        .shelfcard video {
          width:100%; height:100%; object-fit:cover; display:block;
        }
        .shelftitle {
          position:absolute; left:0; right:0; bottom:0;
          padding:30px 8px 8px;
          background:linear-gradient(transparent,rgba(0,0,0,.8));
        }
        .side button {
          display:block; width:100%; text-align:left;
          padding:12px; margin:3px 0;
          border:0; border-radius:8px;
          background:transparent; color:#ddd;
        }
        .side button.selected { background:#272727; color:#fff; }
        .bottomnav {
          display:flex; justify-content:space-around;
          align-items:center; height:56px;
          position:fixed; bottom:0; left:0; right:0;
          background:#0f0f0f; border-top:1px solid #272727;
          z-index:30;
        }
        .bottomnav button {
          background:none; border:0; color:#fff;
          display:flex; align-items:center;
          justify-content:center; flex:1; height:100%;
        }
        .bottomnav button.on { color:#a78bfa; }
        .plusbtn {
          width:40px; height:40px; border-radius:50%;
          border:2px solid #fff; display:flex;
          align-items:center; justify-content:center; color:#fff;
        }
        .shortsview {
          position:fixed; left:0; right:0; top:0;
          height:calc(100dvh - var(--nav,0px));
          background:#000; z-index:20; overflow:hidden;
        }
        .shortscroll {
          height:100%; overflow-y:scroll;
          scroll-snap-type:y mandatory; scrollbar-width:none;
          overscroll-behavior:contain;
        }
        .shortscroll::-webkit-scrollbar { display:none; }
        .shortitem {
          height:100%; scroll-snap-align:start;
          scroll-snap-stop:always; display:flex;
          justify-content:center; background:#000;
        }
        .shortbox {
          position:relative; height:100%; width:100%;
          max-width:440px; background:#000;
        }
        .shortbox video {
          width:100%; height:100%; object-fit:contain;
          display:block;
        }
        .shorttop {
          position:absolute; top:0; left:0; right:0; z-index:5;
          display:flex; justify-content:space-between;
          padding:12px; pointer-events:none;
        }
        .shorttop button {
          pointer-events:auto; background:rgba(0,0,0,.35);
          border:0; color:#fff; border-radius:50%;
          width:40px; height:40px; font-size:18px;
          display:flex; align-items:center; justify-content:center;
        }
        .pauseicon {
          position:absolute; top:50%; left:50%;
          transform:translate(-50%,-50%); font-size:56px;
          color:rgba(255,255,255,.85); pointer-events:none;
        }
        .rail {
          position:absolute; right:8px; bottom:96px;
          display:flex; flex-direction:column;
          align-items:center; gap:18px; z-index:3;
        }
        .rail button {
          background:none; border:0; color:#fff;
          display:flex; flex-direction:column;
          align-items:center; gap:4px; font-size:12px;
          text-shadow:0 1px 3px rgba(0,0,0,.8);
        }
        .shortinfo {
          position:absolute; left:12px; right:84px; bottom:22px;
          z-index:3; text-shadow:0 1px 3px rgba(0,0,0,.8);
        }
        .shortinfo .shorttitle {
          margin-top:10px; font-size:14px; line-height:1.35;
          display:-webkit-box; -webkit-line-clamp:2;
          -webkit-box-orient:vertical; overflow:hidden;
        }
        .subbtn {
          background:#fff; color:#000; border:0;
          border-radius:18px; padding:8px 14px;
          font-weight:600; font-size:13px;
        }
        .shortbar {
          position:absolute; left:0; bottom:0; height:3px;
          background:#fff; z-index:4;
        }
        .sheet {
          position:fixed; left:0; right:0; bottom:0;
          height:65vh; background:#1c1c1c; z-index:40;
          border-radius:16px 16px 0 0; padding:14px;
          display:flex; flex-direction:column;
        }
        .hidem { display:inline; }
        @media(min-width:701px) {
          .bottomnav { display:none; }
        }
        @media(max-width:700px) {
          .side { display:none; }
          .hidem { display:none; }
          .shortsview { --nav:56px; }
          .main { padding:0 0 70px; }
          .pad { padding:12px; }
          .feed { grid-template-columns:1fr; padding:0; gap:18px; }
          .feedthumb { border-radius:0; }
        }
      `}</style>

      <header style={{
        position: "sticky", top: 0, zIndex: 5,
        height: 56, background: "#0f0f0f", padding: "0 12px",
        borderBottom: "1px solid #272727",
        display: "flex", alignItems: "center",
        justifyContent: "space-between", gap: 10
      }}>
        <strong onClick={() => go("Home")}
          style={{ fontSize: 24, color: "#a78bfa", cursor: "pointer" }}>
          MIVO
        </strong>

        <div style={{ display: "flex", gap: 2, alignItems: "center" }}>
          <button className="topicon" aria-label="Search"
            onClick={() => { setShowSearch(s => !s); setShowNotifs(false); }}>
            <Ic d={P.search} />
          </button>
          <button className="topicon" aria-label="Notifications"
            onClick={() => { setShowNotifs(n => !n); setShowSearch(false); }}>
            <Ic d={P.bell} />
          </button>
        </div>
      </header>

      {showSearch && (
        <div style={{
          position: "sticky", top: 56, zIndex: 4,
          background: "#0f0f0f", padding: "8px 12px",
          borderBottom: "1px solid #272727"
        }}>
          <input
            autoFocus
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search videos..."
            style={{
              ...input, margin: 0, borderRadius: 20,
              padding: "9px 14px", background: "#1c1c1c"
            }}
          />
        </div>
      )}

      {showNotifs && (
        <div style={{
          position: "fixed", top: 60, right: 10, zIndex: 50,
          width: 280, maxWidth: "calc(100vw - 20px)",
          background: "#171722", border: "1px solid #39394b",
          borderRadius: 12, padding: 14
        }}>
          <div style={{
            display: "flex", justifyContent: "space-between",
            alignItems: "center", marginBottom: 6
          }}>
            <strong>Notifications</strong>
            <button style={{
              background: "none", border: 0, color: "#fff", fontSize: 18
            }} onClick={() => setShowNotifs(false)}>✕</button>
          </div>
          <p style={{ color: "#aaa", fontSize: 13, margin: 0 }}>
            अभी कोई नई सूचना नहीं है।
          </p>
        </div>
      )}

      <div className="layout">
        <aside className="side">
          {navigation.map(item => (
            <button
              key={item}
              className={active === item ? "selected" : ""}
              onClick={() => go(item)}
            >
              {item}
            </button>
          ))}
        </aside>

        <main className="main">

          {showFeed && (
            <div className="tabs">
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
            <section className="pad">
              <div style={{ maxWidth: 500, background: "#171722", padding: 20, borderRadius: 14 }}>
                <h2>Login / Sign Up</h2>

                <input style={input} type="email"
                  placeholder="Email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                />

                <input style={input} type="password"
                  placeholder="Password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                />

                {authMsg && <p>{authMsg}</p>}

                <button style={button} disabled={busy} onClick={logIn}>
                  Login
                </button>

                <button style={button} disabled={busy} onClick={signUp}>
                  Sign Up
                </button>

                <button style={{ ...button, background: "#30303d" }}
                  onClick={() => setShowAuth(false)}>
                  Back
                </button>
              </div>
            </section>
          )}

          {showUpload && (
            <section className="pad">
              <div style={{ maxWidth: 550, background: "#171722", padding: 20, borderRadius: 14 }}>
                <h2>Upload Video</h2>
                <p>{userEmail}</p>

                <input ref={fileRef} type="file"
                  accept="video/*"
                  onChange={e => setFile(e.target.files?.[0] || null)}
                />

                {file && <p>{file.name}</p>}

                <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                  <input style={{ ...input, marginTop: 0, flex: 1 }}
                    placeholder="Video Title"
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                  />
                  <button
                    style={{
                      ...button, margin: 0, whiteSpace: "nowrap",
                      background: "#30303d", border: "1px solid #8b5cf6",
                      opacity: aiBusy ? 0.6 : 1
                    }}
                    disabled={aiBusy}
                    onClick={runUploadAI}>
                    {aiBusy ? "✨ ..." : "✨ AI Auto-Chapters & Tags"}
                  </button>
                </div>

                {aiPack && (
                  <div style={{
                    marginTop: 10, padding: 12, borderRadius: 10,
                    background: "#1c1630", border: "1px solid #4c3a80",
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
                              background: "#272727", borderRadius: 14,
                              padding: "4px 10px", color: "#ddd"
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
                            background: "#272727", borderRadius: 14,
                            padding: "4px 10px", color: "#c4b5fd"
                          }}>
                            {tag}
                          </span>
                        ))}
                      </div>
                      <button
                        style={{ ...button, marginTop: 10, padding: "8px 14px" }}
                        onClick={applyAIHashtags}>
                        Title में जोड़ें
                      </button>
                    </div>
                  </div>
                )}

                {aiNote && (
                  <p style={{ color: "#fbbf24", fontSize: 13, marginTop: 8 }}>{aiNote}</p>
                )}

                <select style={input} value={uploadCategory}
                  onChange={e => setUploadCategory(e.target.value)}>
                  {categories.filter(c => c !== "All").map(c =>
                    <option key={c}>{c}</option>
                  )}
                </select>

                <select style={input} value={uploadKind}
                  onChange={e => setUploadKind(e.target.value)}>
                  <option value="long">Long Video</option>
                  <option value="short">Short Video</option>
                </select>

                <label style={{
                  display: "flex", alignItems: "center", gap: 8,
                  marginTop: 12, color: "#a1a1aa", fontSize: 13
                }}>
                  <input type="checkbox" disabled checked={false} />
                  <span>
                    Allow Download (डेटाबेस में <code>allow_download</code> कॉलम जोड़ने की मंज़ूरी के बाद चालू होगा)
                  </span>
                </label>

                {uploadMsg && <p>{uploadMsg}</p>}

                <button style={button} disabled={busy} onClick={uploadVideo}>
                  {busy ? "Uploading..." : "Publish Video"}
                </button>

                <button style={{ ...button, background: "#30303d" }}
                  onClick={() => setShowUpload(false)}>
                  Cancel
                </button>
              </div>
            </section>
          )}

          {playing && (
            <section style={{ maxWidth: 850, margin: "auto" }}>
              <video
                key={playing.id}
                ref={playerRef}
                src={playing.video_url}
                poster={playing.thumbnail_url || undefined}
                controls playsInline
                style={{
                  width: "100%", maxHeight: "70vh",
                  background: "#000", display: "block"
                }}
              />

              <div className="pad">
                <h2 style={{ margin: "0 0 6px", fontSize: 19 }}>
                  {playing.title}
                </h2>

                <p style={{ color: "#aaa", margin: "0 0 12px", fontSize: 13 }}>
                  {fmt(playing.views || 0)} views · {timeAgo(playing.created_at)}
                  {playing.category ? ` · ${playing.category}` : ""}
                </p>

                <div style={{
                  display: "flex", alignItems: "center", gap: 10,
                  marginBottom: 12
                }}>
                  <Avatar id={playing.user_id} name={playing.channel_name} size={40} />
                  <span style={{ flex: 1 }}>{channelNameOf(playing)}</span>
                  {playing.user_id !== userId && (
                    <button className="subbtn" onClick={toggleSubscribe}>
                      {subscribed ? "Subscribed" : "Subscribe"}
                    </button>
                  )}
                </div>

                {playing.description && (
                  <p style={{ color: "#d4d4d8", fontSize: 14, lineHeight: 1.5, margin: "0 0 12px" }}>
                    {playing.description}
                  </p>
                )}

                <div className="actionrow">
                  <div className="pillgroup">
                    <button className="pillbtn" onClick={toggleLike}>
                      <Ic d={P.like} size={18} fill={liked ? "#fff" : "none"} />
                      {fmt(likeCount)}
                    </button>
                    <span className="pilldiv" />
                    <button className="pillbtn" onClick={toggleDislike}>
                      <Ic d={P.dislike} size={18} fill={disliked ? "#fff" : "none"} />
                      {dislikeCount > 0 ? fmt(dislikeCount) : ""}
                    </button>
                  </div>

                  <button className="pillbtn" onClick={shareVideo}>
                    <Ic d={P.share} size={18} /> Share
                  </button>

                  {playing.allow_download === true && (
                    <a
                      className="pillbtn"
                      href={downloadUrlOf(playing.video_url)}
                      download
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Ic d={P.download} size={18} /> Download
                    </a>
                  )}

                  <button className="pillbtn" onClick={loadPlaylists}>
                    <Ic d={P.save} size={18} /> Save
                  </button>

                  <button className="pillbtn ai" onClick={openWatchAI}>
                    ✨ AI Key Moments
                  </button>

                  <button className="pillbtn" onClick={openReport}>
                    <Ic d={P.flag} size={18} /> Report
                  </button>

                  {playing.user_id === userId && (
                    <button className="pillbtn danger" onClick={() => deleteVideo(playing)}>
                      <Ic d={P.trash} size={18} /> Delete
                    </button>
                  )}
                </div>

                {aiOpen && aiPack && (
                  <div className="aikeys">
                    <div style={{
                      display: "flex", justifyContent: "space-between",
                      alignItems: "center"
                    }}>
                      <strong>✨ AI Key Moments</strong>
                      <button
                        style={{
                          background: "none", border: 0,
                          color: "#fff", fontSize: 18
                        }}
                        onClick={() => setAiOpen(false)}>
                        ✕
                      </button>
                    </div>

                    {aiPack.chapters.length > 0 && (
                      <div style={{ marginTop: 10 }}>
                        <div style={{
                          fontSize: 12, color: "#aaa", marginBottom: 6
                        }}>Chapters — टैप करके उसी पल पर जाएँ</div>
                        <div style={{
                          display: "flex", flexWrap: "wrap", gap: 6
                        }}>
                          {aiPack.chapters.map(c => (
                            <button
                              key={c.time}
                              className="keychip"
                              onClick={() => jumpTo(c.time)}>
                              <span className="stamp">{fmtStamp(c.time)}</span>
                              {c.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {aiPack.takeaways.length > 0 && (
                      <div style={{ marginTop: 12 }}>
                        <div style={{
                          fontSize: 12, color: "#aaa", marginBottom: 6
                        }}>Key Takeaways</div>
                        <ul style={{
                          margin: 0, paddingLeft: 18,
                          color: "#ddd", fontSize: 13.5,
                          lineHeight: 1.6
                        }}>
                          {aiPack.takeaways.map((t, i) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div style={{
                      display: "flex", gap: 8, marginTop: 14
                    }}>
                      <button
                        style={{ ...button, margin: 0, padding: "8px 14px" }}
                        onClick={saveWatchAI}>
                        सेव करें
                      </button>
                      <button
                        style={{
                          ...button, margin: 0, padding: "8px 14px",
                          background: "#30303d"
                        }}
                        onClick={openWatchAI}>
                        फिर से बनाएँ
                      </button>
                    </div>
                  </div>
                )}

                <h3>Comments ({comments.length})</h3>

                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    style={input}
                    placeholder="Write a comment..."
                    value={commentText}
                    onChange={e => setCommentText(e.target.value)}
                  />

                  <button style={button} onClick={addComment}>
                    Post
                  </button>
                </div>

                {comments.map(comment => (
                  <div key={comment.id}
                    style={{
                      padding: 12, marginTop: 10,
                      background: "#1c1c1c", borderRadius: 9
                    }}>
                    <p style={{ margin: "0 0 5px" }}>{comment.content}</p>
                    <small style={{ color: "#aaa" }}>
                      {timeAgo(comment.created_at)}
                    </small>

                    {comment.user_id === userId && (
                      <button
                        style={{ ...button, background: "#991b1b", padding: 6 }}
                        onClick={() => deleteComment(comment.id)}>
                        Delete
                      </button>
                    )}
                  </div>
                ))}

                <button style={{ ...button, background: "#30303d" }}
                  onClick={() => setPlaying(null)}>
                  ← Back
                </button>
              </div>
            </section>
          )}

          {showPlaylists && (
            <section
              className="pad"
              style={shortsOpen ? {
                position: "fixed", inset: 0, zIndex: 45,
                background: "rgba(0,0,0,0.8)", overflowY: "auto",
                display: "grid", placeItems: "center"
              } : undefined}
            >
              <div style={{ maxWidth: 550, background: "#171722", padding: 20, borderRadius: 14 }}>
                <h2>My Playlists</h2>

                <input style={input}
                  placeholder="New Playlist Name"
                  value={playlistName}
                  onChange={e => setPlaylistName(e.target.value)}
                />

                <button style={button} onClick={createPlaylist}>
                  + Create Playlist
                </button>

                {playlists.map(p => (
                  <div key={p.id}
                    style={{ padding: 12, background: "#252535", marginTop: 10, borderRadius: 8 }}>
                    <span>{p.name}</span>

                    {(playing || curShort) && (
                      <button style={button}
                        onClick={() => saveToPlaylist(p.id)}>
                        Add Current Video
                      </button>
                    )}
                  </div>
                ))}

                <button style={{ ...button, background: "#30303d" }}
                  onClick={() => setShowPlaylists(false)}>
                  Back
                </button>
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
                    display: "flex", alignItems: "center", gap: 12,
                    background: "#1c1c1c", padding: 14, borderRadius: 12
                  }}>
                    {userId ? (
                      <>
                        <Avatar id={userId} size={48} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600 }}>{userEmail}</div>
                          <div style={{ fontSize: 12, color: "#aaa" }}>
                            {handleOf(userId)}
                          </div>
                        </div>
                        <button
                          style={{ ...button, background: "#30303d", padding: "8px 14px" }}
                          onClick={logOut}>
                          Logout
                        </button>
                      </>
                    ) : (
                      <>
                        <div style={{ flex: 1, color: "#aaa", fontSize: 14 }}>
                          प्रोफ़ाइल देखने के लिए Login करें।
                        </div>
                        <button
                          style={{ ...button, padding: "8px 14px" }}
                          onClick={() => setShowAuth(true)}>
                          Login
                        </button>
                      </>
                    )}
                  </div>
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

              {active === "Subscriptions" && subIds.length === 0 && userId && (
                <p className="pad" style={{ color: "#aaa" }}>
                  अभी किसी चैनल को Subscribe नहीं किया है।
                </p>
              )}

              <div className="feed">
                {rows}
              </div>

              {loading && <p className="pad">Loading videos...</p>}

              {!loading && filteredVideos.length === 0 &&
                active !== "Live" && active !== "Series" && (
                <p className="pad" style={{ color: "#aaa" }}>
                  अभी कोई वीडियो नहीं है।
                </p>
              )}
            </>
          )}

          {message && (
            <p className="pad" style={{ color: "#fbbf24" }}>{message}</p>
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
          ui={shortUI}
          actions={shortActions}
        />
      )}

      {shortsOpen && showComments && (
        <div className="sheet">
          <div style={{
            display: "flex", justifyContent: "space-between",
            alignItems: "center", marginBottom: 8
          }}>
            <strong>Comments ({comments.length})</strong>
            <button
              style={{ background: "none", border: 0, color: "#fff", fontSize: 22 }}
              onClick={() => setShowComments(false)}>
              ✕
            </button>
          </div>

          <div style={{ flex: 1, overflowY: "auto" }}>
            {comments.length === 0 && (
              <p style={{ color: "#aaa" }}>अभी कोई Comment नहीं है।</p>
            )}
            {comments.map(comment => (
              <div key={comment.id} style={{
                padding: "10px 0", borderBottom: "1px solid #2a2a2a"
              }}>
                <div style={{ fontSize: 12, color: "#aaa" }}>
                  {handleOf(comment.user_id)} · {timeAgo(comment.created_at)}
                </div>
                <div style={{ margin: "4px 0" }}>{comment.content}</div>
                {comment.user_id === userId && (
                  <button
                    style={{ background: "none", border: 0, color: "#f87171", padding: 0 }}
                    onClick={() => deleteComment(comment.id)}>
                    Delete
                  </button>
                )}
              </div>
            ))}
          </div>

          <div style={{ display: "flex", gap: 8, paddingTop: 8 }}>
            <input
              style={{ ...input, marginTop: 0, background: "#272727" }}
              placeholder="Write a comment..."
              value={commentText}
              onChange={e => setCommentText(e.target.value)}
            />
            <button style={button} onClick={addComment}>Post</button>
          </div>
        </div>
      )}

      {showReport && target() && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 50,
          background: "rgba(0,0,0,0.8)",
          display: "grid", placeItems: "center", padding: 16
        }}>
          <form
            onSubmit={submitReport}
            style={{
              width: "100%", maxWidth: 440,
              background: "#171722", border: "1px solid #39394b",
              borderRadius: 14, padding: 20, color: "#fff"
            }}
          >
            <h3 style={{ margin: "0 0 8px" }}>⚑ Report Video</h3>
            <p style={{ margin: "0 0 10px", fontSize: 13, color: "#a1a1aa" }}>
              {target()?.title}
            </p>

            <label style={{ fontSize: 13, color: "#d4d4d8" }}>कारण चुनें:</label>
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
              <p style={{ color: "#fbbf24", fontSize: 13, lineHeight: 1.5, marginTop: 10 }}>
                {reportMsg}
              </p>
            )}

            <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
              <button type="submit" style={button}>Report भेजें</button>
              <button
                type="button"
                style={{ ...button, background: "#30303d" }}
                onClick={() => setShowReport(false)}
              >
                बंद करें
              </button>
            </div>
          </form>
        </div>
      )}

      <nav className="bottomnav">
        <button className={active === "Home" && !shortsOpen ? "on" : ""}
          aria-label="Home" onClick={() => go("Home")}>
          <Ic d={P.home} />
        </button>
        <button className={shortsOpen ? "on" : ""}
          aria-label="Shorts" onClick={() => go("Shorts")}>
          <ShortsIcon />
        </button>
        <button aria-label="Create" onClick={openUpload}>
          <span className="plusbtn"><Ic d={P.plus} /></span>
        </button>
        <button className={active === "Your Channel" ? "on" : ""}
          aria-label="Profile" onClick={() => go("Your Channel")}>
          {userId ? <Avatar id={userId} size={26} /> : <Ic d={P.user} />}
        </button>
      </nav>
    </div>
  );
}
