import React, { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";

export type CommunityPost = {
  id: string;
  user_id: string;
  content: string;
  image_url: string | null;
  likes_count: number;
  created_at: string;
};

type Props = {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  color: string;
  onCreated: (post: CommunityPost) => void;
  onClose: () => void;
};

function cleanInitial(name: string): string {
  const s = name.trim().replace(/^@+/, "");
  return s ? s.charAt(0).toUpperCase() : "U";
}

export default function CommunityPostModal({
  userId,
  displayName,
  avatarUrl,
  color,
  onCreated,
  onClose
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const blobUrlRef = useRef<string | null>(null);
  const [content, setContent] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    return () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const clearImage = () => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setImageFile(null);
    setPreviewUrl("");
    if (fileRef.current) fileRef.current.value = "";
  };

  const handlePickImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!f.type.startsWith("image/")) {
      setErrorMsg("कृपया सही image file चुनें (JPG, PNG, WebP)।");
      return;
    }
    if (f.size > 5 * 1024 * 1024) {
      setErrorMsg("Image 5 MB से छोटी होनी चाहिए।");
      return;
    }
    setErrorMsg("");
    clearImage();
    const nextUrl = URL.createObjectURL(f);
    blobUrlRef.current = nextUrl;
    setImageFile(f);
    setPreviewUrl(nextUrl);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) {
      setErrorMsg("Supabase configured नहीं है।");
      return;
    }

    const trimmed = content.trim();
    if (!trimmed && !imageFile) {
      setErrorMsg("कृपया कुछ text लिखें या कोई photo चुनें।");
      return;
    }

    setBusy(true);
    setErrorMsg("");
    let uploadedImagePath: string | null = null;

    try {
      let imageUrl: string | null = null;

      if (imageFile) {
        const safeName = imageFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${userId}/posts/${Date.now()}-${safeName}`;
        const { error: uploadErr } = await supabase.storage
          .from("videos")
          .upload(path, imageFile, {
            contentType: imageFile.type || "image/jpeg",
            cacheControl: "31536000",
            upsert: false
          });

        if (uploadErr) {
          setErrorMsg("Image upload error: " + uploadErr.message);
          return;
        }
        uploadedImagePath = path;

        const { data: pubData } = supabase.storage
          .from("videos")
          .getPublicUrl(path);
        imageUrl = pubData.publicUrl;
      }

      const { data, error } = await supabase
        .from("community_posts")
        .insert({
          user_id: userId,
          content: trimmed,
          image_url: imageUrl,
          likes_count: 0
        })
        .select("id, user_id, content, image_url, likes_count, created_at")
        .single();

      if (error) {
        if (uploadedImagePath) {
          await supabase.storage.from("videos").remove([uploadedImagePath]).catch(() => {});
        }
        setErrorMsg("Post save error: " + error.message);
        return;
      }

      clearImage();
      setContent("");
      onCreated(data as CommunityPost);
    } catch (err) {
      if (uploadedImagePath) {
        await supabase.storage.from("videos").remove([uploadedImagePath]).catch(() => {});
      }
      setErrorMsg(err instanceof Error ? err.message : "Post publish failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="sheet-backdrop"
      onClick={() => { if (!busy) onClose(); }}
      style={{ zIndex: 95 }}
    >
      <form
        className="analytics-modal"
        onClick={e => e.stopPropagation()}
        onSubmit={handleSubmit}
        role="dialog"
        aria-label="Create a post"
      >
        <div className="sheet-handle" />
        <div className="an-header">
          <div className="an-title">Create a post</div>
          <button
            type="button"
            className="topicon"
            disabled={busy}
            onClick={onClose}
            aria-label="Close post composer"
          >
            ✕
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 0 8px" }}>
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={displayName}
              referrerPolicy="no-referrer"
              style={{
                width: 38,
                height: 38,
                borderRadius: "50%",
                objectFit: "cover",
                flex: "none"
              }}
            />
          ) : (
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: "50%",
                background: color,
                color: "#fff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 700,
                fontSize: 16,
                flex: "none"
              }}
            >
              {cleanInitial(displayName)}
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14.5, fontWeight: 700, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {displayName}
            </div>
            <div style={{ fontSize: 12, color: "#6B7280" }}>Community post · Public</div>
          </div>
        </div>

        <textarea
          value={content}
          onChange={e => setContent(e.target.value)}
          disabled={busy}
          maxLength={2000}
          placeholder="अपनी audience के साथ कुछ share करें..."
          style={{
            width: "100%",
            minHeight: 120,
            marginTop: 6,
            padding: 12,
            borderRadius: 12,
            border: "1px solid #DDD6FE",
            background: "#FAF8FF",
            color: "#0F0F0F",
            fontSize: 14.5,
            lineHeight: 1.5,
            resize: "vertical",
            fontFamily: "inherit"
          }}
        />
        <div style={{ textAlign: "right", fontSize: 11.5, color: "#6B7280", marginTop: 4 }}>
          {content.length}/2000
        </div>

        {previewUrl && (
          <div style={{ position: "relative", marginTop: 10, borderRadius: 12, overflow: "hidden", border: "1px solid #DDD6FE", background: "#F5F3FF" }}>
            <img
              src={previewUrl}
              alt="Post attachment preview"
              style={{
                width: "100%",
                maxHeight: 280,
                objectFit: "cover",
                display: "block"
              }}
            />
            {!busy && (
              <button
                type="button"
                onClick={clearImage}
                aria-label="Remove attached image"
                style={{
                  position: "absolute",
                  top: 8,
                  right: 8,
                  background: "rgba(15,15,20,0.82)",
                  color: "#0F0F0F",
                  border: 0,
                  borderRadius: 16,
                  padding: "4px 10px",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer"
                }}
              >
                ✕ Remove
              </button>
            )}
          </div>
        )}

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={handlePickImage}
          style={{ display: "none" }}
        />

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 12 }}>
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            style={{
              background: "#F3E8FF",
              color: "#6D28D9",
              border: "1px solid #C4B5FD",
              borderRadius: 20,
              padding: "8px 14px",
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 6
            }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <polyline points="21 15 16 10 5 21" />
            </svg>
            {imageFile ? "Change photo" : "Add photo"}
          </button>
          <span style={{ fontSize: 11.5, color: "#6B7280" }}>Max 5 MB</span>
        </div>

        {errorMsg && (
          <p style={{ color: "#DC2626", fontSize: 12.5, lineHeight: 1.5, marginTop: 10 }}>
            {errorMsg}
          </p>
        )}

        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          <button
            type="submit"
            disabled={busy || (!content.trim() && !imageFile)}
            style={{
              flex: 1,
              background: "#8b5cf6",
              color: "#fff",
              border: 0,
              borderRadius: 22,
              padding: "11px 16px",
              fontSize: 14,
              fontWeight: 700,
              cursor: busy ? "default" : "pointer",
              opacity: busy || (!content.trim() && !imageFile) ? 0.6 : 1
            }}
          >
            {busy ? "Posting..." : "Post"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            style={{
              background: "#F3E8FF",
              color: "#0F0F0F",
              border: 0,
              borderRadius: 22,
              padding: "11px 18px",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer"
            }}
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
