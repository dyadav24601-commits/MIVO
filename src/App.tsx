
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

type Comment = {
  id: string;
  user_id: string;
  content: string;
  created_at: string;
};

const categories = [
  "All", "Comedy", "Music", "Gaming", "Sports",
  "Travel", "Nature", "Family"
];

const navigation = [
  "Home", "Long Videos", "Shorts", "Series",
  "Live", "Explore", "Subscriptions",
  "History", "Playlists", "Your Channel"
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

export default function App() {
  const [active, setActive] = useState("Home");
  const [videos, setVideos] = useState<Video[]>([]);
  const [playing, setPlaying] = useState<Video | null>(null);
  const [loading, setLoading] = useState(true);

  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState("");

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");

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
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentText, setCommentText] = useState("");

  const [subscribed, setSubscribed] = useState(false);
  const [playlistName, setPlaylistName] = useState("");
  const [playlists, setPlaylists] = useState<any[]>([]);
  const [message, setMessage] = useState("");

  const [history, setHistory] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("mivo_history") || "[]");
    } catch {
      return [];
    }
  });

  const [showPlaylists, setShowPlaylists] = useState(false);

  const loadVideos = async () => {
    const { data, error } = await supabase
      .from("videos")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      setMessage("Videos load error: " + error.message);
    } else if (data) {
      setVideos(data as Video[]);
    }
    setLoading(false);
  };

  useEffect(() => {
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
    return false;
  };

  const signUp = async () => {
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
    await supabase.auth.signOut();
    setPlaying(null);
    setActive("Home");
  };

  const openUpload = () => {
    if (!requireLogin()) return;
    setPlaying(null);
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
      kind: uploadKind,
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

  const playVideo = async (video: Video) => {
    setPlaying(video);
    setShowUpload(false);
    setShowAuth(false);
    setComments([]);
    setLiked(false);
    setLikeCount(0);
    setSubscribed(false);
    setMessage("");
    window.scrollTo(0, 0);

    const updated = [
      video.id,
      ...history.filter(id => id !== video.id)
    ].slice(0, 100);

    setHistory(updated);
    localStorage.setItem("mivo_history", JSON.stringify(updated));

    const { data } = await supabase.rpc("increment_views", {
      vid: video.id
    });

    setVideos(prev => prev.map(v =>
      v.id === video.id ? { ...v, views: v.views + 1 } : v
    ));

    await loadVideoActions(video);
  };

  const loadVideoActions = async (video: Video) => {
    if (!userId) {
      const { count } = await supabase
        .from("likes")
        .select("*", { count: "exact", head: true })
        .eq("video_id", video.id);

      setLikeCount(count || 0);
      return;
    }

    const [likesResult, myLike, commentsResult, subscriptionResult] =
      await Promise.all([
        supabase.from("likes")
          .select("*", { count: "exact", head: true })
          .eq("video_id", video.id),

        supabase.from("likes")
          .select("id")
          .eq("video_id", video.id)
          .eq("user_id", userId)
          .maybeSingle(),

        supabase.from("comments")
          .select("*")
          .eq("video_id", video.id)
          .order("created_at", { ascending: false }),

        supabase.from("subscriptions")
          .select("id")
          .eq("subscriber_id", userId)
          .eq("channel_id", video.user_id)
          .maybeSingle()
      ]);

    setLikeCount(likesResult.count || 0);
    setLiked(!!myLike.data);
    setComments((commentsResult.data || []) as Comment[]);
    setSubscribed(!!subscriptionResult.data);
  };

  useEffect(() => {
    if (playing) loadVideoActions(playing);
  }, [userId]);

  const toggleLike = async () => {
    if (!playing || !requireLogin()) return;

    if (liked) {
      const { error } = await supabase.from("likes")
        .delete()
        .eq("video_id", playing.id)
        .eq("user_id", userId);

      if (error) return alert(error.message);

      setLiked(false);
      setLikeCount(n => Math.max(0, n - 1));
    } else {
      const { error } = await supabase.from("likes").insert({
        video_id: playing.id,
        user_id: userId
      });

      if (error) return alert(error.message);

      setLiked(true);
      setLikeCount(n => n + 1);
    }
  };

  const addComment = async () => {
    if (!playing || !requireLogin()) return;
    if (!commentText.trim()) return;

    const { error } = await supabase.from("comments").insert({
      video_id: playing.id,
      user_id: userId,
      content: commentText.trim()
    });

    if (error) {
      alert(error.message);
      return;
    }

    setCommentText("");
    await loadVideoActions(playing);
  };

  const deleteComment = async (commentId: string) => {
    if (!requireLogin()) return;

    const { error } = await supabase.from("comments")
      .delete()
      .eq("id", commentId)
      .eq("user_id", userId);

    if (error) return alert(error.message);

    if (playing) await loadVideoActions(playing);
  };

  const shareVideo = async () => {
    if (!playing) return;

    const url = window.location.origin + "/?video=" + playing.id;

    try {
      if (navigator.share) {
        await navigator.share({
          title: playing.title,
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
    if (!playing || !requireLogin()) return;

    if (playing.user_id === userId) {
      alert("आप अपने चैनल को Subscribe नहीं कर सकते।");
      return;
    }

    if (subscribed) {
      const { error } = await supabase.from("subscriptions")
        .delete()
        .eq("subscriber_id", userId)
        .eq("channel_id", playing.user_id);

      if (error) return alert(error.message);
      setSubscribed(false);
    } else {
      const { error } = await supabase.from("subscriptions").insert({
        subscriber_id: userId,
        channel_id: playing.user_id
      });

      if (error) return alert(error.message);
      setSubscribed(true);
    }
  };

  const loadPlaylists = async () => {
    if (!requireLogin()) return;

    const { data, error } = await supabase.from("playlists")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (error) {
      alert(error.message);
      return;
    }

    setPlaylists(data || []);
    setShowPlaylists(true);
  };

  const createPlaylist = async () => {
    if (!requireLogin()) return;
    if (!playlistName.trim()) return;

    const { error } = await supabase.from("playlists").insert({
      user_id: userId,
      name: playlistName.trim()
    });

    if (error) return alert(error.message);

    setPlaylistName("");
    await loadPlaylists();
  };

  const saveToPlaylist = async (playlistId: string) => {
    if (!playing) return;

    const { error } = await supabase.from("playlist_videos").insert({
      playlist_id: playlistId,
      video_id: playing.id
    });

    if (error) {
      alert(error.message);
      return;
    }

    setShowPlaylists(false);
    alert("Video playlist में सेव हो गया।");
  };

  const deleteVideo = async (video: Video) => {
    if (!requireLogin()) return;
    if (video.user_id !== userId) return;

    if (!window.confirm("क्या आप यह वीडियो हटाना चाहते हैं?")) return;

    const { error } = await supabase.from("videos")
      .delete()
      .eq("id", video.id)
      .eq("user_id", userId);

    if (error) return alert(error.message);

    if (playing?.id === video.id) setPlaying(null);

    setVideos(prev => prev.filter(v => v.id !== video.id));
  };

  const go = (tab: string) => {
    setActive(tab);
    setPlaying(null);
    setShowUpload(false);
    setShowAuth(false);
    setShowPlaylists(false);

    if (tab === "Your Channel" || tab === "Playlists" ||
        tab === "Subscriptions") {
      if (!requireLogin()) return;
    }

    if (tab === "Playlists") loadPlaylists();
  };

  const filteredVideos = videos.filter(video => {
    const matchesTab =
      active === "Shorts" ? video.kind === "short" :
      active === "Long Videos" ? video.kind !== "short" :
      active === "Your Channel" ? video.user_id === userId :
      active === "History" ? history.includes(video.id) :
      active === "Subscriptions" ? true :
      true;

    const matchesSearch =
      video.title.toLowerCase().includes(search.toLowerCase());

    const matchesCategory =
      category === "All" || video.category === category;

    return matchesTab && matchesSearch && matchesCategory;
  });

  const showFeed = !playing && !showAuth && !showUpload &&
    !showPlaylists;

  return (
    <div style={{
      minHeight: "100vh",
      background: "#09090f",
      color: "white",
      fontFamily: "Arial,sans-serif"
    }}>
      <style>{`
        * { box-sizing: border-box; }
        button { cursor: pointer; }
        .layout { display:flex; }
        .side {
          width:160px; flex:none; padding:10px;
          border-right:1px solid #252535;
        }
        .main { flex:1; min-width:0; padding:16px; }
        .grid {
          display:grid;
          grid-template-columns:repeat(auto-fill,minmax(min(280px,100%),1fr));
          gap:20px;
        }
        .card { cursor:pointer; min-width:0; }
        .thumb {
          aspect-ratio:16/9;
          background:#202030;
          border-radius:12px;
          overflow:hidden;
        }
        .thumb video { width:100%; height:100%; object-fit:cover; }
        .shortgrid {
          display:grid;
          grid-template-columns:repeat(auto-fill,minmax(150px,1fr));
          gap:12px;
        }
        .shortthumb {
          aspect-ratio:9/16;
          overflow:hidden;
          background:#202030;
          border-radius:12px;
        }
        .shortthumb video {
          width:100%; height:100%; object-fit:cover;
        }
        .bottomnav { display:none; }
        .side button {
          display:block; width:100%; text-align:left;
          padding:12px; margin:3px 0;
          border:0; border-radius:8px;
          background:transparent; color:#ddd;
        }
        .side button.selected { background:#29213e;color:#c4b5fd; }
        @media(max-width:700px) {
          .side { display:none; }
          .main { padding:12px 12px 80px; }
          .grid { grid-template-columns:1fr; }
          .bottomnav {
            display:flex; justify-content:space-around;
            position:fixed; bottom:0; left:0; right:0;
            background:#09090f; border-top:1px solid #333;
            padding:9px 0; z-index:10;
          }
          .bottomnav button {
            background:none; border:0; color:white;
            font-size:12px;
          }
        }
      `}</style>

      <header style={{
        position:"sticky", top:0, zIndex:5,
        background:"#09090f", padding:"12px 14px",
        borderBottom:"1px solid #292939",
        display:"flex", alignItems:"center",
        justifyContent:"space-between", gap:10
      }}>
        <strong onClick={() => go("Home")}
          style={{fontSize:25,color:"#a78bfa",cursor:"pointer"}}>
          MIVO
        </strong>

        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search videos..."
          style={{...input,width:"40%",margin:0}}
        />

        <div style={{display:"flex",gap:5}}>
          {userId ?
            <button style={button} onClick={logOut}>Logout</button> :
            <button style={button} onClick={() => setShowAuth(true)}>Login</button>
          }
          <button style={button} onClick={openUpload}>+ Upload</button>
        </div>
      </header>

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

          {showAuth && (
            <section style={{maxWidth:500,background:"#171722",padding:20,borderRadius:14}}>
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

              <button style={{...button,background:"#30303d"}}
                onClick={() => setShowAuth(false)}>
                Back
              </button>
            </section>
          )}

          {showUpload && (
            <section style={{maxWidth:550,background:"#171722",padding:20,borderRadius:14}}>
              <h2>Upload Video</h2>
              <p>{userEmail}</p>

              <input ref={fileRef} type="file"
                accept="video/*"
                onChange={e => setFile(e.target.files?.[0] || null)}
              />

              {file && <p>{file.name}</p>}

              <input style={input}
                placeholder="Video Title"
                value={title}
                onChange={e => setTitle(e.target.value)}
              />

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

              {uploadMsg && <p>{uploadMsg}</p>}

              <button style={button} disabled={busy} onClick={uploadVideo}>
                {busy ? "Uploading..." : "Publish Video"}
              </button>

              <button style={{...button,background:"#30303d"}}
                onClick={() => setShowUpload(false)}>
                Cancel
              </button>
            </section>
          )}

          {playing && (
            <section style={{maxWidth:850,margin:"auto"}}>
              <video
                key={playing.id}
                src={playing.video_url}
                controls autoPlay playsInline
                style={{
                  width:"100%",maxHeight:"75vh",
                  background:"#000",borderRadius:12,
                  display:"block",
                  margin:"auto",
                  maxWidth:playing.kind === "short" ? 380 : undefined
                }}
              />

              <h2>{playing.title}</h2>

              <p style={{color:"#aaa"}}>
                {fmt(playing.views)} views ·
                {timeAgo(playing.created_at)} ·
                {playing.category}
              </p>

              <div style={{display:"flex",flexWrap:"wrap",gap:5}}>
                <button style={button} onClick={toggleLike}>
                  {liked ? "❤️ Liked" : "🤍 Like"} {fmt(likeCount)}
                </button>

                <button style={button} onClick={shareVideo}>
                  ↗ Share
                </button>

                <button style={button} onClick={loadPlaylists}>
                  ▣ Save
                </button>

                <button style={button} onClick={toggleSubscribe}>
                  {subscribed ? "✓ Subscribed" : "+ Subscribe"}
                </button>

                {playing.user_id === userId && (
                  <button
                    style={{...button,background:"#991b1b"}}
                    onClick={() => deleteVideo(playing)}>
                    Delete
                  </button>
                )}
              </div>

              <h3>Comments ({comments.length})</h3>

              <div style={{display:"flex",gap:8}}>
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
                    padding:12,marginTop:10,
                    background:"#171722",borderRadius:9
                  }}>
                  <p style={{margin:"0 0 5px"}}>{comment.content}</p>
                  <small style={{color:"#aaa"}}>
                    {timeAgo(comment.created_at)}
                  </small>

                  {comment.user_id === userId && (
                    <button
                      style={{...button,background:"#991b1b",padding:6}}
                      onClick={() => deleteComment(comment.id)}>
                      Delete
                    </button>
                  )}
                </div>
              ))}

              <button style={{...button,background:"#30303d"}}
                onClick={() => setPlaying(null)}>
                ← Back
              </button>
            </section>
          )}

          {showPlaylists && (
            <section style={{maxWidth:550,background:"#171722",padding:20,borderRadius:14}}>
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
                  style={{padding:12,background:"#252535",marginTop:10,borderRadius:8}}>
                  <span>{p.name}</span>

                  {playing && (
                    <button style={button}
                      onClick={() => saveToPlaylist(p.id)}>
                      Add Current Video
                    </button>
                  )}
                </div>
              ))}

              <button style={{...button,background:"#30303d"}}
                onClick={() => setShowPlaylists(false)}>
                Back
              </button>
            </section>
          )}

          {showFeed && (
            <>
              <h2>{active}</h2>

              {active === "Home" && (
                <section style={{
                  padding:22,borderRadius:14,
                  background:"linear-gradient(120deg,#312e81,#581c87)",
                  marginBottom:20
                }}>
                  <h1>Welcome to MIVO</h1>
                  <p>Watch More. Share More.</p>
                  <button style={{...button,background:"white",color:"#312e81"}}
                    onClick={openUpload}>
                    Start Uploading
                  </button>
                </section>
              )}

              {active === "Series" && (
                <p style={{color:"#aaa"}}>
                  Series के लिए अलग Series और Episodes database की जरूरत है।
                </p>
              )}

              {active === "Live" && (
                <p style={{color:"#aaa"}}>
                  Live streaming के लिए streaming server और live playback setup जरूरी है।
                </p>
              )}

              {active === "Subscriptions" && (
                <p style={{color:"#aaa"}}>
                  Subscribed channels की videos दिखाने के लिए नीचे का subscription filter लागू है।
                </p>
              )}

              {active === "Explore" && (
                <p style={{color:"#aaa"}}>
                  Explore videos और categories देखें।
                </p>
              )}

              <div style={{
                display:"flex",gap:8,overflowX:"auto",
                paddingBottom:14
              }}>
                {categories.map(c => (
                  <button key={c}
                    style={{
                      ...button,whiteSpace:"nowrap",
                      background:category === c ? "#8b5cf6" : "#252535"
                    }}
                    onClick={() => setCategory(c)}>
                    {c}
                  </button>
                ))}
              </div>

              <div className={active === "Shorts" ? "shortgrid" : "grid"}>
                {filteredVideos.map(video => (
                  <article className="card" key={video.id}
                    onClick={() => playVideo(video)}>
                    <div className={active === "Shorts" || video.kind === "short" ?
                      "shortthumb" : "thumb"}>
                      <video
                        src={`${video.video_url}#t=0.5`}
                        preload="metadata"
                        muted playsInline
                      />
                    </div>

                    <h3 style={{fontSize:15,margin:"9px 0 4px"}}>
                      {video.title}
                    </h3>

                    <p style={{fontSize:12,color:"#aaa",margin:0}}>
                      MIVO · {fmt(video.views)} views ·
                      {timeAgo(video.created_at)}
                    </p>
                  </article>
                ))}
              </div>

              {loading && <p>Loading videos...</p>}

              {!loading && filteredVideos.length === 0 && (
                <p style={{color:"#aaa"}}>
                  अभी कोई वीडियो नहीं है।
                </p>
              )}
            </>
          )}

          {message && <p style={{color:"#fbbf24"}}>{message}</p>}
        </main>
      </div>

      <nav className="bottomnav">
        <button onClick={() => go("Home")}>🏠<br/>Home</button>
        <button onClick={() => go("Shorts")}>🎬<br/>Shorts</button>
        <button onClick={openUpload}>➕<br/>Upload</button>
        <button onClick={() => go("Subscriptions")}>📺<br/>Subs</button>
        <button onClick={() => go("Your Channel")}>👤<br/>Profile</button>
      </nav>
    </div>
  );
}
