
import React, { useRef, useState } from "react";

type Video = {
  title: string;
  creator: string;
  views: string;
  time: string;
  color: string;
  icon: string;
  duration: string;
  type: "long" | "short" | "live";
  category: string;
};

const initialVideos: Video[] = [
  { title: "Amazing Nature in 4K", creator: "MIVO Studio", views: "12K", time: "2 days ago", color: "#164e63", icon: "🌄", duration: "12:45", type: "long", category: "Nature" },
  { title: "Funny Moments Compilation", creator: "Fun World", views: "45K", time: "1 day ago", color: "#713f12", icon: "😂", duration: "08:32", type: "long", category: "Comedy" },
  { title: "Travel the World", creator: "Travel Hub", views: "8K", time: "3 days ago", color: "#1e3a8a", icon: "✈️", duration: "15:20", type: "long", category: "Travel" },
  { title: "Amazing Football Skills", creator: "Sports Zone", views: "20K", time: "5 hours ago", color: "#14532d", icon: "⚽", duration: "00:45", type: "short", category: "Sports" },
  { title: "Cute Baby Laugh", creator: "Happy Family", views: "90K", time: "1 hour ago", color: "#9d174d", icon: "👶", duration: "00:30", type: "short", category: "Family" },
  { title: "Gaming Highlights", creator: "Pro Gamer", views: "18K", time: "4 hours ago", color: "#581c87", icon: "🎮", duration: "00:58", type: "short", category: "Gaming" },
  { title: "Live Music Show", creator: "Music Live", views: "2K watching", time: "Live now", color: "#7f1d1d", icon: "🎵", duration: "LIVE", type: "live", category: "Music" },
];

const navigation = [
  "Home",
  "Long Videos",
  "Shorts",
  "Live",
  "Explore",
  "Subscriptions",
  "History",
  "Playlists",
  "Your Channel",
];

export default function App() {
  const [active, setActive] = useState("Home");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [videos, setVideos] = useState<Video[]>(initialVideos);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadType, setUploadType] = useState<"long" | "short">("long");
  const [showUpload, setShowUpload] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const categories = ["All", "Comedy", "Music", "Gaming", "Sports", "Travel", "Nature", "Family"];

  const chooseFile = (file?: File) => {
    if (!file) return;

    if (!file.type.startsWith("video/")) {
      alert("कृपया वीडियो फाइल चुनें।");
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);

    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setUploadTitle(file.name.replace(/\.[^/.]+$/, ""));
    setUploadType(file.size > 0 ? "long" : "short");
  };

  const addVideo = () => {
    if (!selectedFile || !uploadTitle.trim()) {
      alert("पहले वीडियो चुनें और उसका नाम लिखें।");
      return;
    }

    const newVideo: Video = {
      title: uploadTitle.trim(),
      creator: "Your Channel",
      views: "0 views",
      time: "Just now",
      color: "#312e81",
      icon: "🎬",
      duration: uploadType === "short" ? "Short" : "Video",
      type: uploadType,
      category: "All",
    };

    setVideos((previous) => [newVideo, ...previous]);
    setShowUpload(false);
    setActive(uploadType === "short" ? "Shorts" : "Long Videos");
    setSelectedFile(null);
    setUploadTitle("");
    setPreviewUrl("");
    if (fileInput.current) fileInput.current.value = "";
    alert("वीडियो इस डेमो में जोड़ दिया गया है। यह अभी ऑनलाइन अपलोड नहीं हुआ है।");
  };

  const filteredVideos = videos.filter((video) => {
    const matchesTab =
      active === "Home" ||
      active === "Explore" ||
      active === "Subscriptions" ||
      active === "History" ||
      active === "Playlists" ||
      active === "Your Channel" ||
      (active === "Long Videos" && video.type === "long") ||
      (active === "Shorts" && video.type === "short") ||
      (active === "Live" && video.type === "live");

    const matchesSearch =
      video.title.toLowerCase().includes(search.toLowerCase()) ||
      video.creator.toLowerCase().includes(search.toLowerCase());

    const matchesCategory =
      category === "All" || video.category === category;

    return matchesTab && matchesSearch && matchesCategory;
  });

  return (
    <div style={{ minHeight: "100vh", background: "#09090f", color: "white", fontFamily: "Arial, sans-serif" }}>
      <header style={{ height: 65, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 16px", borderBottom: "1px solid #252535", gap: 12, position: "sticky", top: 0, background: "#09090f", zIndex: 5 }}>
        <div style={{ fontSize: 25, fontWeight: 900, color: "#a78bfa" }}>MIVO</div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search videos..."
          style={{ width: "40%", maxWidth: 400, padding: 11, borderRadius: 25, border: "1px solid #39394b", background: "#171722", color: "white" }}
        />
        <button onClick={() => setShowUpload(true)} style={{ background: "#8b5cf6", color: "white", border: 0, borderRadius: 22, padding: "10px 16px", fontWeight: "bold" }}>
          + Upload
        </button>
      </header>

      <div style={{ display: "flex" }}>
        <aside style={{ width: 150, minWidth: 100, padding: 10, borderRight: "1px solid #252535", minHeight: "90vh" }}>
          {navigation.map((item) => (
            <button
              key={item}
              onClick={() => setActive(item)}
              style={{ display: "block", width: "100%", textAlign: "left", padding: "12px 8px", marginBottom: 5, border: 0, borderRadius: 9, background: active === item ? "#29213e" : "transparent", color: active === item ? "#c4b5fd" : "#ccc", cursor: "pointer" }}
            >
              {item}
            </button>
          ))}
        </aside>

        <main style={{ flex: 1, padding: 16, minWidth: 0 }}>
          <h2 style={{ marginTop: 5 }}>{active}</h2>

          {showUpload ? (
            <section style={{ maxWidth: 550, background: "#171722", border: "1px solid #39394b", borderRadius: 14, padding: 18 }}>
              <h2>Upload to MIVO</h2>

              <button onClick={() => fileInput.current?.click()} style={{ padding: 13, width: "100%", background: "#29213e", color: "white", border: "1px dashed #a78bfa", borderRadius: 10 }}>
                Choose Video
              </button>

              <input
                ref={fileInput}
                type="file"
                accept="video/*"
                hidden
                onChange={(e) => chooseFile(e.target.files?.[0])}
              />

              {selectedFile && (
                <div style={{ marginTop: 15 }}>
                  <video src={previewUrl} controls style={{ width: "100%", maxHeight: 260, borderRadius: 10 }} />
                  <p style={{ color: "#c4b5fd", overflowWrap: "anywhere" }}>{selectedFile.name}</p>
                  <p style={{ color: "#aaa", fontSize: 13 }}>Size: {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB</p>
                </div>
              )}

              <input
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Video title"
                style={{ boxSizing: "border-box", width: "100%", marginTop: 12, padding: 12, background: "#09090f", color: "white", border: "1px solid #39394b", borderRadius: 8 }}
              />

              <select
                value={uploadType}
                onChange={(e) => setUploadType(e.target.value as "long" | "short")}
                style={{ width: "100%", marginTop: 12, padding: 12, background: "#09090f", color: "white", border: "1px solid #39394b", borderRadius: 8 }}
              >
                <option value="long">Long Video</option>
                <option value="short">Short Video</option>
              </select>

              <button onClick={addVideo} style={{ marginTop: 15, padding: 12, background: "#8b5cf6", color: "white", border: 0, borderRadius: 8, width: "100%", fontWeight: "bold" }}>
                Add to Demo
              </button>

              <button onClick={() => setShowUpload(false)} style={{ marginTop: 10, padding: 12, background: "#30303d", color: "white", border: 0, borderRadius: 8, width: "100%" }}>
                Cancel
              </button>
            </section>
          ) : (
            <>
              <section style={{ background: "linear-gradient(120deg, #312e81, #581c87)", borderRadius: 15, padding: 22, marginBottom: 20 }}>
                <h1>Watch More. Share More.</h1>
                <p>Discover videos, share your creativity and explore MIVO.</p>
                <button onClick={() => setShowUpload(true)} style={{ padding: "11px 18px", background: "white", color: "#312e81", border: 0, borderRadius: 20, fontWeight: "bold" }}>
                  Start Uploading
                </button>
              </section>

              <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 14 }}>
                {categories.map((item) => (
                  <button
                    key={item}
                    onClick={() => setCategory(item)}
                    style={{ whiteSpace: "nowrap", padding: "9px 15px", borderRadius: 20, border: 0, background: category === item ? "#a78bfa" : "#252535", color: category === item ? "#09090f" : "white" }}
                  >
                    {item}
                  </button>
                ))}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: 16 }}>
                {filteredVideos.map((video, index) => (
                  <article key={`${video.title}-${index}`} style={{ minWidth: 0 }}>
                    <div style={{ height: 135, borderRadius: 12, background: video.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 45, position: "relative" }}>
                      {video.icon}
                      <span style={{ position: "absolute", bottom: 8, right: 8, background: "#000b", padding: "4px 7px", borderRadius: 5, fontSize: 12 }}>{video.duration}</span>
                    </div>
                    <h3 style={{ fontSize: 15, marginBottom: 5 }}>{video.title}</h3>
                    <p style={{ color: "#aaa", fontSize: 13, margin: "4px 0" }}>{video.creator}</p>
                    <p style={{ color: "#888", fontSize: 12, marginTop: 4 }}>{video.views} · {video.time}</p>
                  </article>
                ))}
              </div>

              {filteredVideos.length === 0 && <p style={{ color: "#aaa" }}>No videos found.</p>}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
