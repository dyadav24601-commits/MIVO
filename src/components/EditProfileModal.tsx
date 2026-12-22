import React, { useRef, useState } from "react";
import { supabase } from "../lib/supabase";

export type EditableProfile = {
  fullName: string;
  username: string;
  about: string;
  avatarUrl: string;
};

type Props = {
  userId: string;
  initial: EditableProfile;
  color: string;
  onSaved: (updated: EditableProfile) => void;
  onClose: () => void;
};

function cleanInitial(name: string): string {
  const s = name.trim().replace(/^@+/, "");
  return s ? s.charAt(0).toUpperCase() : "U";
}

function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9._]/g, "");
}

export default function EditProfileModal({
  userId,
  initial,
  color,
  onSaved,
  onClose
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const blobUrlRef = useRef<string | null>(null);
  const [fullName, setFullName] = useState(initial.fullName);
  const [username, setUsername] = useState(initial.username.replace(/^@+/, ""));
  const [about, setAbout] = useState(initial.about);
  const [avatarUrl, setAvatarUrl] = useState(initial.avatarUrl);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>(initial.avatarUrl);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  React.useEffect(() => {
    return () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!f.type.startsWith("image/")) {
      setMsg("कृपया सही image file चुनें (JPG, PNG, WebP)।");
      return;
    }
    if (f.size > 5 * 1024 * 1024) {
      setMsg("Photo 5 MB से छोटी होनी चाहिए।");
      return;
    }
    setMsg("");
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
    }
    const nextUrl = URL.createObjectURL(f);
    blobUrlRef.current = nextUrl;
    setPhotoFile(f);
    setPreviewUrl(nextUrl);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;

    const cleanName = fullName.trim();
    const cleanUser = normalizeUsername(username);
    const cleanAbout = about.trim().slice(0, 400);

    if (!cleanName) {
      setMsg("कृपया अपना नाम लिखें।");
      return;
    }

    setBusy(true);
    setMsg("");

    try {
      let finalAvatarUrl = avatarUrl.trim();
      let uploadedAvatarPath: string | null = null;

      // Upload new photo to Supabase Storage bucket "avatars"
      if (photoFile) {
        const ext = (photoFile.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
        const path = `${userId}/avatar-${Date.now()}.${ext}`;
        const { error: uploadErr } = await supabase.storage
          .from("avatars")
          .upload(path, photoFile, { upsert: true, contentType: photoFile.type });

        if (uploadErr) {
          setBusy(false);
          setMsg(
            `Photo upload error: ${uploadErr.message} (कृपया सुनिश्चित करें कि Supabase में avatars bucket और SQL setup पूरा हो चुका है।)`
          );
          return;
        }

        uploadedAvatarPath = path;
        const { data: pub } = supabase.storage.from("avatars").getPublicUrl(path);
        finalAvatarUrl = pub.publicUrl;
      }

      // 1) Update Supabase Auth user_metadata so session remembers name/photo/username/about everywhere
      const { error: authErr } = await supabase.auth.updateUser({
        data: {
          full_name: cleanName,
          username: cleanUser || undefined,
          about: cleanAbout || undefined,
          avatar_url: finalAvatarUrl || undefined
        }
      });

      if (authErr) {
        if (uploadedAvatarPath) {
          await supabase.storage.from("avatars").remove([uploadedAvatarPath]).catch(() => {});
        }
        setBusy(false);
        setMsg("Auth update error: " + authErr.message);
        return;
      }

      // 2) Upsert public.profiles so other users can see photo/name/username/about
      const { error: profErr } = await supabase.from("profiles").upsert({
        id: userId,
        full_name: cleanName,
        username: cleanUser || null,
        about: cleanAbout || null,
        avatar_url: finalAvatarUrl || null,
        updated_at: new Date().toISOString()
      });

      if (profErr) {
        // Don't fail hard if user hasn't run profiles SQL yet — warn honestly
        setMsg(
          `नाम/फ़ोटो आपके account में save हो गए, लेकिन public.profiles table error: ${profErr.message}`
        );
        onSaved({
          fullName: cleanName,
          username: cleanUser,
          about: cleanAbout,
          avatarUrl: finalAvatarUrl
        });
        setBusy(false);
        return;
      }

      onSaved({
        fullName: cleanName,
        username: cleanUser,
        about: cleanAbout,
        avatarUrl: finalAvatarUrl
      });
      onClose();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Profile save failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose} style={{ zIndex: 95 }}>
      <form
        className="analytics-modal"
        onClick={e => e.stopPropagation()}
        onSubmit={handleSave}
      >
        <div className="sheet-handle" />
        <div className="an-header">
          <div className="an-title">Edit Profile</div>
          <button
            type="button"
            className="topicon"
            onClick={onClose}
            aria-label="Close edit profile"
          >
            ✕
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "14px 0 8px" }}>
          <div
            onClick={() => fileRef.current?.click()}
            style={{
              width: 86,
              height: 86,
              borderRadius: "50%",
              background: color,
              overflow: "hidden",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 34,
              fontWeight: 800,
              color: "#fff",
              border: "2px solid #8b5cf6",
              cursor: "pointer"
            }}
          >
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Profile preview"
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              cleanInitial(fullName)
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            style={{ display: "none" }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            style={{
              marginTop: 10,
              background: "#272736",
              color: "#d8b4fe",
              border: "1px solid #6d28d9",
              borderRadius: 18,
              padding: "6px 14px",
              fontSize: 12.5,
              fontWeight: 700
            }}
          >
            Change photo
          </button>
        </div>

        <label style={{ display: "block", fontSize: 12.5, color: "#a1a1aa", marginTop: 10 }}>
          Name
          <input
            type="text"
            value={fullName}
            onChange={e => setFullName(e.target.value)}
            placeholder="Your full name"
            style={{
              width: "100%",
              marginTop: 6,
              padding: 11,
              borderRadius: 10,
              border: "1px solid #39394b",
              background: "#171722",
              color: "#fff",
              fontSize: 14
            }}
          />
        </label>

        <label style={{ display: "block", fontSize: 12.5, color: "#a1a1aa", marginTop: 12 }}>
          Username
          <input
            type="text"
            value={username}
            onChange={e => setUsername(e.target.value)}
            placeholder="e.g. dinesh.mivo"
            style={{
              width: "100%",
              marginTop: 6,
              padding: 11,
              borderRadius: 10,
              border: "1px solid #39394b",
              background: "#171722",
              color: "#fff",
              fontSize: 14
            }}
          />
        </label>

        <label style={{ display: "block", fontSize: 12.5, color: "#a1a1aa", marginTop: 12 }}>
          About
          <textarea
            value={about}
            onChange={e => setAbout(e.target.value)}
            placeholder="अपने चैनल या खुद के बारे में लिखें..."
            maxLength={400}
            style={{
              width: "100%",
              minHeight: 82,
              marginTop: 6,
              padding: 11,
              borderRadius: 10,
              border: "1px solid #39394b",
              background: "#171722",
              color: "#fff",
              fontSize: 14,
              resize: "vertical"
            }}
          />
        </label>

        <label style={{ display: "block", fontSize: 12.5, color: "#a1a1aa", marginTop: 12 }}>
          Or Photo URL (optional)
          <input
            type="url"
            value={avatarUrl}
            onChange={e => {
              setAvatarUrl(e.target.value);
              if (!photoFile) setPreviewUrl(e.target.value);
            }}
            placeholder="https://..."
            style={{
              width: "100%",
              marginTop: 6,
              padding: 11,
              borderRadius: 10,
              border: "1px solid #39394b",
              background: "#171722",
              color: "#fff",
              fontSize: 14
            }}
          />
        </label>

        {msg && (
          <p style={{ color: "#fbbf24", fontSize: 12.5, lineHeight: 1.5, marginTop: 10 }}>
            {msg}
          </p>
        )}

        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          <button
            type="submit"
            disabled={busy}
            style={{
              flex: 1,
              background: "#8b5cf6",
              color: "#fff",
              border: 0,
              borderRadius: 22,
              padding: "11px 16px",
              fontSize: 14,
              fontWeight: 700,
              opacity: busy ? 0.65 : 1
            }}
          >
            {busy ? "Saving..." : "Save Profile"}
          </button>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "#2d2d3a",
              color: "#fff",
              border: 0,
              borderRadius: 22,
              padding: "11px 18px",
              fontSize: 14,
              fontWeight: 600
            }}
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
