import React, { useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL as string,
  import.meta.env.VITE_SUPABASE_ANON_KEY as string
);

type Video = {
  id: string;
  user_id: string;
  title: string;
  category: string;
  kind: string;
  video_url: string;
  views: number;
  created_at: string;
};

const navigation = [
  "Home",
  "Long Videos",
  "Shorts",
  "Series",
  "Live",
  "Explore",
  "Subscriptions",
  "History",
  "Playlists",
  "Your Channel",
];

const categories = ["All", "Comedy", "Music", "Gaming", "Sports", "Travel", "Nature", "Family"];
const MAX_MB = 50;

const timeAgo = (iso: string) => {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hours ago`;
  return `${Math.floor(s / 86400)} days ago`;
};

const fmt = (n: number) =>
  n >= 1000000 ? (n / 1000000).toFixed(1) + "M" : n >= 1000 ? (n / 1000).toFixed(1) + "K" : String(n);

const box: React.CSSProperties = {
  maxWidth: 550,
  background: "#171722",
  border: "1px solid #39394b",
  borderRadius: 14,
  padding: 18,
};
const field: React.CSSProperties = {
  boxSizing: "border-box",
  width: "100%",
  marginTop: 12,
  padding: 12,
  background: "#09090f",
  color: "white",
  border: "1px solid #39394b",
  borderRadius: 8,
};
const primaryBtn: React.CSSProperties = {
  marginTop: 15,
  padding: 12,
  background: "#8b5cf6",
  color: "white",
  border: 0,
  borderRadius: 8,
  width: "100%",
  fontWeight: "bold",
};
const grayBtn: React.CSSProperties = {
  marginTop: 10,
  padding: 12,
  background: "#30303d",
  color: "white",
  border: 0,
  borderRadius: 8,
  width: "100%",
};

export default function App() {
  const [active, setActive] = useState("Home");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [videos, setVideos] = useState<Video[]>([]);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState("");

  const [showAuth, setShowAuth] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMsg, setAuthMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const [showUpload, setShowUpload] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadCategory, setUploadCategory] = useState("Comedy");
  const [uploadMsg, setUploadMsg] = useState("");
  const [uploadKind, setUploadKind] = useState("long");
  const fileInput = useRef<HTMLInputElement>(null);

  const [playing, setPlaying] = useState<Video | null>(null);

  const loadVideos = async () => {
    const { data, error } = await supabase
      .from("videos")
      .select("*")
      .order("created_at", { ascending: false });
    if (!error && data) setVideos(data as Video[]);
    setLoading(false);
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUserId(data.session?.user.id ?? null);
      setUserEmail(data.session?.user.email ?? "");
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      setUserId(session?.user.id ?? null);
      setUserEmail(session?.user.email ?? "");
    });
    loadVideos();
    return () => sub.subscription.unsubscribe();
  }, []);

  const signUp = async () => {
    setBusy(true);
    setAuthMsg("");
    const { error } = await supabase.auth.signUp({ email, password });
    setBusy(false);
    if (error) return setAuthMsg(error.message);
    setAuthMsg("Account बन गया। अब Login दबाइए।");
  };

  const logIn = async () => {
    setBusy(true);
    setAuthMsg("");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) return setAuthMsg(error.message);
    setShowAuth(false);
    setEmail("");
    setPassword("");
  };

  const logOut = async () => {
    await supabase.auth.signOut();
    setActive("Home");
  };

  const openUpload = () => {
    setPlaying(null);
    if (!userId) {
      setShowUpload(false);
      setShowAuth(true);
      return;
    }
    setShowAuth(false);
    setShowUpload(true);
  };

  const chooseFile = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("video/")) {
      setUploadMsg("कृपया वीडियो फाइल चुनें।");
      return;
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      setUploadMsg(`फाइल ${MAX_MB} MB से छोटी होनी चाहिए।`);
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setUploadMsg("");
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setUploadTitle(file.name.replace(/\.[^/.]+$/, ""));
  };

  const uploadVideo = async () => {
    if (!userId || !selectedFile || !uploadTitle.trim()) {
      setUploadMsg("पहले वीडियो चुनें और उसका नाम लिखें।");
      return;
    }
    setBusy(true);
    setUploadMsg("अपलोड हो रहा है... कृपया रुकिए।");

    const safeName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${userId}/${Date.now()}-${safeName}`;

    const { error: upErr } = await supabase.storage.from("videos").upload(path, selectedFile);
    if (upErr) {
      setBusy(false);
      setUploadMsg("अपलोड नहीं हुआ: " + upErr.message);
      return;
    }

    const { data: pub } = supabase.storage.from("videos").getPublicUrl(path);

    const { error: dbErr } = await supabase.from("videos").insert({
      user_id: userId,
      title: uploadTitle.trim(),
      category: uploadCategory,
      kind: uploadKind,
      video_url: pub.publicUrl,
    });
    setBusy(false);
    if (dbErr) {
      setUploadMsg("सेव नहीं हुआ: " + dbErr.message);
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl("");
    setUploadTitle("");
    setUploadMsg("");
    setShowUpload(false);
    if (fileInput.current) fileInput.current.value = "";
    setActive("Home");
    loadVideos();
  };

  const playVideo = async (video: Video) => {
    setPlaying(video);
    setShowUpload(false);
    setShowAuth(false);
    window.scrollTo(0, 0);
    await supabase.rpc("increment_views", { vid: video.id });
    setVideos((prev) =>
      prev.map((v) => (v.id === video.id ? { ...v, views: v.views + 1 } : v))
    );
  };

  const deleteVideo = async (video: Video) => {
    if (!window.confirm("यह वीडियो हटाएँ?")) return;
    const { error } = await supabase.from("videos").delete().eq("id", video.id);
    if (error) {
      alert("हटाया नहीं जा सका: " + error.message);
      return;
    }
    if (playing?.id === video.id) setPlaying(null);
    setVideos((prev) => prev.filter((v) => v.id !== video.id));
  };

  const go = (tab: string) => {
    setActive(tab);
    setPlaying(null);
    setShowUpload(false);
    setShowAuth(tab === "Your Channel" && !userId);
  };

  const comingSoon = ["Series", "Live", "Subscriptions", "History", "Playlists"];

  const shorts = videos.filter((v) => v.kind === "short");

  const shortCard = (video: Video) => (
    <div key={video.id} className="short" onClick={() => playVideo(video)}>
      <div className="sthumb">
        <video src={`${video.video_url}#t=0.5`} preload="metadata" muted playsInline style={{ width: "100%", height: "100%", objectFit: "cover", pointerEvents: "none" }} />
        <p>{video.title}<small>{fmt(video.views)} views</small></p>
      </div>
    </div>
  );

  const filteredVideos = videos.filter((video) => {
    const matchesTab =
      active === "Your Channel"
        ? video.user_id === userId
        : active === "Shorts"
        ? video.kind === "short"
        : active === "Home" || active === "Long Videos"
        ? video.kind !== "short"
        : true;
    const matchesSearch = video.title.toLowerCase().includes(search.toLowerCase());
    const matchesCategory = category === "All" || video.category === category;
    return matchesTab && matchesSearch && matchesCategory;
  });

  const showFeed = !showUpload && !showAuth && !playing;

  return (
    <div style={{ minHeight: "100vh", background: "#09090f", color: "white", fontFamily: "Arial, sans-serif" }}>
      <style>{`
        .layout { display: flex; }
        .side { width: 150px; min-width: 100px; padding: 10px; border-right: 1px solid #252535; min-height: 90vh; }
        .main { flex: 1; padding: 16px; min-width: 0; }
        @media (max-width: 700px) {
          .layout { flex-direction: column; }
          .side { width: auto; min-width: 0; min-height: 0; display: flex; gap: 6px; overflow-x: auto; border-right: 0; border-bottom: 1px solid #252535; padding: 8px; }
          .side button { width: auto !important; white-space: nowrap; margin-bottom: 0 !important; padding: 9px 14px !important; }
          .main { padding: 12px; }
        }
        .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(300px, 100%), 1fr)); gap: 24px 16px; }
        .thumb { aspect-ratio: 16 / 9; border-radius: 12px; overflow: hidden; background: #1f1f2e; }
        .meta { display: flex; gap: 10px; margin-top: 10px; }
        .avatar { width: 36px; height: 36px; border-radius: 50%; background: #8b5cf6; flex: none; display: flex; align-items: center; justify-content: center; font-weight: bold; }
        .bottomnav { display: none; }
        .shelf { display: flex; gap: 12px; overflow-x: auto; padding-bottom: 6px; }
        .shelf .short { width: 150px; flex: none; }
        .shelfrow { grid-column: 1 / -1; min-width: 0; background: #12121c; border-radius: 16px; padding: 14px; }
        .shelf { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; overflow: visible; }
        .shelf .short { width: auto; }
        .thumb { position: relative; }
        .badge { position: absolute; top: 8px; left: 8px; z-index: 1; background: linear-gradient(90deg, #8b5cf6, #ec4899); color: white; font-size: 11px; font-weight: bold; padding: 3px 8px; border-radius: 10px; }
        .skel { aspect-ratio: 16 / 9; border-radius: 12px; background: linear-gradient(90deg, #1a1a28, #262638, #1a1a28); background-size: 200% 100%; animation: shimmer 1.2s infinite; }
        @keyframes shimmer { to { background-position: -200% 0; } }
        .grid article { transition: transform 0.15s; }
        @media (hover: hover) { .grid article:hover { transform: translateY(-3px); } }
        @media (min-width: 701px) { .shelf { grid-template-columns: repeat(4, 1fr); } }
        .sthumb { position: relative; }
        .sthumb p { position: absolute; left: 0; right: 0; bottom: 0; margin: 0; padding: 30px 10px 10px; font-size: 14px; font-weight: 600; line-height: 1.3; background: linear-gradient(transparent, rgba(0,0,0,.85)); }
        .sthumb small { display: block; font-weight: 400; font-size: 12px; color: #ccc; margin-top: 2px; }
        @media (max-width: 700px) {
          .thumb { margin: 0 -12px; border-radius: 0; }
          .bottomnav { padding: 8px 0 12px; }
          .bottomnav button b { font-size: 26px; }
          .bottomnav .avatar { width: 28px; height: 28px; font-size: 14px; }
        }
        .grid { grid-auto-flow: dense; }
        .sgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(180px, 46%), 1fr)); gap: 16px 12px; }
        .short { cursor: pointer; min-width: 0; }
        .sthumb { aspect-ratio: 9 / 16; border-radius: 12px; overflow: hidden; background: #1f1f2e; }
        .short p { margin: 6px 0 2px; font-size: 14px; }
        .short span { color: #aaa; font-size: 12px; }
        @media (max-width: 700px) {
          .side { display: none; }
          .grid { grid-template-columns: 1fr; gap: 20px; }
          .main { padding: 12px 12px 76px; }
          .bottomnav { display: flex; justify-content: space-around; position: fixed; left: 0; right: 0; bottom: 0; background: #09090f; border-top: 1px solid #252535; padding: 6px 0 10px; z-index: 6; }
          .bottomnav button { background: none; border: 0; color: #ddd; display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: 11px; }
          .bottomnav button b { font-size: 20px; font-weight: normal; }
        }
      `}</style>
      <header style={{ height: 65, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 16px", borderBottom: "1px solid #252535", gap: 12, position: "sticky", top: 0, background: "#09090f", zIndex: 5 }}>
        <div onClick={() => { setPlaying(null); setShowUpload(false); setShowAuth(false); setActive("Home"); }} style={{ fontSize: 25, fontWeight: 900, color: "#a78bfa", cursor: "pointer" }}>MIVO</div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search videos..."
          style={{ width: "40%", maxWidth: 400, padding: 11, borderRadius: 25, border: "1px solid #39394b", background: "#171722", color: "white" }}
        />
        <div style={{ display: "flex", gap: 8 }}>
          {userId ? (
            <button onClick={logOut} style={{ background: "#30303d", color: "white", border: 0, borderRadius: 22, padding: "10px 12px" }}>Logout</button>
          ) : (
            <button onClick={() => { setPlaying(null); setShowUpload(false); setShowAuth(true); }} style={{ background: "#30303d", color: "white", border: 0, borderRadius: 22, padding: "10px 12px" }}>Login</button>
          )}
          <button onClick={openUpload} style={{ background: "#8b5cf6", color: "white", border: 0, borderRadius: 22, padding: "10px 16px", fontWeight: "bold", whiteSpace: "nowrap" }}>
            + Upload
          </button>
        </div>
      </header>

      <div className="layout">
        <aside className="side">
          {navigation.map((item) => (
            <button
              key={item}
              onClick={() => {
                setActive(item);
                setPlaying(null);
                setShowUpload(false);
                setShowAuth(false);
                if (item === "Your Channel" && !userId) setShowAuth(true);
              }}
              style={{ display: "block", width: "100%", textAlign: "left", padding: "12px 8px", marginBottom: 5, border: 0, borderRadius: 9, background: active === item ? "#29213e" : "transparent", color: active === item ? "#c4b5fd" : "#ccc", cursor: "pointer" }}
            >
              {item}
            </button>
          ))}
        </aside>

        <main className="main">
          {showAuth && (
            <section style={box}>
              <h2 style={{ marginTop: 0 }}>Login / Sign up</h2>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" style={field} />
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (कम से कम 6 अक्षर)" style={field} />
              {authMsg && <p style={{ color: "#fbbf24", fontSize: 14 }}>{authMsg}</p>}
              <button disabled={busy} onClick={logIn} style={primaryBtn}>Login</button>
              <button disabled={busy} onClick={signUp} style={grayBtn}>नया Account बनाएँ</button>
              <button onClick={() => setShowAuth(false)} style={grayBtn}>Cancel</button>
            </section>
          )}

          {showUpload && (
            <section style={box}>
              <h2 style={{ marginTop: 0 }}>Upload to MIVO</h2>
              <p style={{ color: "#aaa", fontSize: 13 }}>{userEmail} · अधिकतम {MAX_MB} MB</p>

              <button onClick={() => fileInput.current?.click()} style={{ padding: 13, width: "100%", background: "#29213e", color: "white", border: "1px dashed #a78bfa", borderRadius: 10 }}>
                Choose Video
              </button>
              <input ref={fileInput} type="file" accept="video/*" hidden onChange={(e) => chooseFile(e.target.files?.[0])} />

              {selectedFile && (
                <div style={{ marginTop: 15 }}>
                  <video src={previewUrl} controls style={{ width: "100%", maxHeight: 260, borderRadius: 10 }} />
                  <p style={{ color: "#aaa", fontSize: 13 }}>Size: {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB</p>
                </div>
              )}

              <input value={uploadTitle} onChange={(e) => setUploadTitle(e.target.value)} placeholder="Video title" style={field} />

              <select value={uploadCategory} onChange={(e) => setUploadCategory(e.target.value)} style={field}>
                {categories.filter((c) => c !== "All").map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>

              <select value={uploadKind} onChange={(e) => setUploadKind(e.target.value)} style={field}>
                <option value="long">Long Video</option>
                <option value="short">Short (खड़ा वीडियो)</option>
              </select>

              {uploadMsg && <p style={{ color: "#fbbf24", fontSize: 14 }}>{uploadMsg}</p>}

              <button disabled={busy} onClick={uploadVideo} style={primaryBtn}>
                {busy ? "Uploading..." : "Publish"}
              </button>
              <button disabled={busy} onClick={() => setShowUpload(false)} style={grayBtn}>Cancel</button>
            </section>
          )}

          {playing && (
            <section style={{ maxWidth: 800 }}>
              <video key={playing.id} src={playing.video_url} controls autoPlay playsInline style={{ width: "100%", maxHeight: "75vh", maxWidth: playing.kind === "short" ? 360 : undefined, display: "block", margin: playing.kind === "short" ? "0 auto" : undefined, background: "#000", borderRadius: 12 }} />
              <h2 style={{ marginBottom: 6 }}>{playing.title}</h2>
              <p style={{ color: "#aaa", fontSize: 14, margin: "4px 0" }}>
                {playing.views} views · {timeAgo(playing.created_at)} · {playing.category}
              </p>
              <button onClick={() => setPlaying(null)} style={{ marginTop: 10, padding: "10px 16px", background: "#30303d", color: "white", border: 0, borderRadius: 8 }}>
                ← Back
              </button>
              {playing.user_id === userId && (
                <button onClick={() => deleteVideo(playing)} style={{ marginTop: 10, marginLeft: 8, padding: "10px 16px", background: "#7f1d1d", color: "white", border: 0, borderRadius: 8 }}>
                  Delete
                </button>
              )}
            </section>
          )}

          {showFeed && comingSoon.includes(active) && (
            <>
              <h2 style={{ marginTop: 5 }}>{active}</h2>
              <p style={{ color: "#aaa" }}>यह फीचर जल्द आ रहा है। अभी Home पर सारे वीडियो देखिए।</p>
            </>
          )}

          {showFeed && !comingSoon.includes(active) && (
            <>
              <h2 style={{ marginTop: 5 }}>{active}</h2>

              {active === "Home" && (
                <section style={{ background: "linear-gradient(120deg, #312e81, #581c87)", borderRadius: 15, padding: 22, marginBottom: 20 }}>
                  <h1>Watch More. Share More.</h1>
                  <p>Discover videos, share your creativity and explore MIVO.</p>
                  <button onClick={openUpload} style={{ padding: "11px 18px", background: "white", color: "#312e81", border: 0, borderRadius: 20, fontWeight: "bold" }}>
                    Start Uploading
                  </button>
                </section>
              )}

              <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 14 }}>
                {categories.map((item) => (
                  <button
                    key={item}
                    onClick={() => setCategory(item)}
                    style={{ whiteSpace: "nowrap", padding: "9px 15px", borderRadius: 20, border: 0, background: category === item ? "linear-gradient(90deg, #8b5cf6, #ec4899)" : "#252535", color: "white" }}
                  >
                    {item}
                  </button>
                ))}
              </div>

              <div className={active === "Shorts" ? "sgrid" : "grid"}>
                {active === "Home" && shorts.length > 0 &&
                  Array.from({ length: Math.max(1, Math.floor(filteredVideos.length / 4)) }, (_, k) => {
                    const off = (k * 5) % shorts.length;
                    return (
                      <div key={`shelf-${k}`} className="shelfrow" style={{ order: (k + 1) * 8 - 1 }}>
                        <h3 style={{ margin: "0 0 10px" }}>Shorts</h3>
                        <div className="shelf">{[...shorts.slice(off), ...shorts.slice(0, off)].slice(0, 4).map(shortCard)}</div>
                      </div>
                    );
                  })}
                {filteredVideos.map((video, i) => video.kind === "short" ? shortCard(video) : (
                  <article key={video.id} onClick={() => playVideo(video)} style={{ minWidth: 0, cursor: "pointer", order: i * 2 }}>
                    <div className="thumb">
                      {Date.now() - new Date(video.created_at).getTime() < 86400000 && <span className="badge">NEW</span>}
                      <video src={`${video.video_url}#t=0.5`} preload="metadata" muted playsInline style={{ width: "100%", height: "100%", objectFit: "cover", pointerEvents: "none" }} />
                    </div>
                    <div className="meta"><div className="avatar">M</div><div style={{ minWidth: 0 }}><h3 style={{ fontSize: 15, margin: "0 0 4px", lineHeight: 1.3 }}>{video.title}</h3>
                    <p style={{ color: "#aaa", fontSize: 13, margin: 0 }}>MIVO · {fmt(video.views)} views · {timeAgo(video.created_at)}</p></div></div>
                  </article>
                ))}
              </div>

              {loading && <div className="grid">{[0, 1, 2, 3].map((i) => <div key={i} className="skel" />)}</div>}
              {!loading && filteredVideos.length === 0 && (
                <p style={{ color: "#aaa" }}>अभी कोई वीडियो नहीं है। + Upload दबाकर पहला वीडियो डालिए।</p>
              )}
            </>
          )}
        </main>
      </div>

      <nav className="bottomnav">
        <button aria-label="Home" onClick={() => go("Home")}><b>🏠</b></button>
        <button aria-label="Shorts" onClick={() => go("Shorts")}><b>🎬</b></button>
        <button aria-label="Upload" onClick={openUpload}><b>➕</b></button>
        <button aria-label="Profile" onClick={() => go("Your Channel")}>
          <span className="avatar">{(userEmail[0] || "?").toUpperCase()}</span>
        </button>
      </nav>
    </div>
  );
}
