import React, { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import ImageCropEditor from "./ImageCropEditor";
import type { CropMode } from "../lib/imageCrop";
import { saveProfileSafely } from "../lib/profilePersistence";

export type SocialLinks = {
  instagram?: string;
  youtube?: string;
  twitter?: string;
};

export type EditableProfile = {
  fullName: string;
  username: string;
  about: string;
  avatarUrl: string;
  bannerUrl?: string;
  websiteUrl?: string;
  socialLinks?: SocialLinks;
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

function extractAvatarBucketPath(url: string | null | undefined, userId: string): string | null {
  if (!url) return null;
  const marker = "/storage/v1/object/public/avatars/";
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  const raw = decodeURIComponent(url.slice(idx + marker.length).split("?")[0]);
  return raw.startsWith(`${userId}/`) ? raw : null;
}

export default function EditProfileModal({
  userId,
  initial,
  color,
  onSaved,
  onClose
}: Props) {
  const avatarFileRef = useRef<HTMLInputElement>(null);
  const bannerFileRef = useRef<HTMLInputElement>(null);
  const avatarBlobRef = useRef<string | null>(null);
  const bannerBlobRef = useRef<string | null>(null);
  const avatarSourceBlobRef = useRef<string | null>(null);
  const bannerSourceBlobRef = useRef<string | null>(null);
  const pendingCropBlobRef = useRef<string | null>(null);

  const [fullName, setFullName] = useState(initial.fullName);
  const [username, setUsername] = useState(initial.username.replace(/^@+/, ""));
  const [about, setAbout] = useState(initial.about);
  const [websiteUrl, setWebsiteUrl] = useState(initial.websiteUrl || "");
  const [instagram, setInstagram] = useState(initial.socialLinks?.instagram || "");
  const [youtube, setYoutube] = useState(initial.socialLinks?.youtube || "");
  const [twitter, setTwitter] = useState(initial.socialLinks?.twitter || "");

  const [avatarUrl, setAvatarUrl] = useState(initial.avatarUrl);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState(initial.avatarUrl);
  const [avatarMime, setAvatarMime] = useState<string>("image/jpeg");
  const [removedAvatar, setRemovedAvatar] = useState(false);

  const [bannerUrl, setBannerUrl] = useState(initial.bannerUrl || "");
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [bannerPreview, setBannerPreview] = useState(initial.bannerUrl || "");
  const [bannerMime, setBannerMime] = useState<string>("image/jpeg");
  const [removedBanner, setRemovedBanner] = useState(false);

  const [cropSession, setCropSession] = useState<{
    mode: CropMode;
    src: string;
    preferredMime: string;
    isNewBlob: boolean;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    return () => {
      if (avatarBlobRef.current) URL.revokeObjectURL(avatarBlobRef.current);
      if (bannerBlobRef.current) URL.revokeObjectURL(bannerBlobRef.current);
      if (avatarSourceBlobRef.current) URL.revokeObjectURL(avatarSourceBlobRef.current);
      if (bannerSourceBlobRef.current) URL.revokeObjectURL(bannerSourceBlobRef.current);
      if (pendingCropBlobRef.current) URL.revokeObjectURL(pendingCropBlobRef.current);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy && !cropSession) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, cropSession, onClose]);

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!f.type.startsWith("image/")) {
      setMsg("Please select a valid image file (JPG, PNG, WebP).");
      return;
    }
    if (f.size > 12 * 1024 * 1024) {
      setMsg("Profile photo must be smaller than 12 MB.");
      return;
    }
    setMsg("");
    if (pendingCropBlobRef.current) {
      URL.revokeObjectURL(pendingCropBlobRef.current);
      pendingCropBlobRef.current = null;
    }
    const nextUrl = URL.createObjectURL(f);
    pendingCropBlobRef.current = nextUrl;
    setCropSession({
      mode: "avatar",
      src: nextUrl,
      preferredMime: f.type || "image/jpeg",
      isNewBlob: true
    });
  };

  const handleAdjustAvatar = () => {
    const source = avatarSourceBlobRef.current || avatarPreview;
    if (!source) return;
    setMsg("");
    setCropSession({
      mode: "avatar",
      src: source,
      preferredMime: avatarMime,
      isNewBlob: false
    });
  };

  const handleRemoveAvatar = () => {
    if (avatarBlobRef.current) {
      URL.revokeObjectURL(avatarBlobRef.current);
      avatarBlobRef.current = null;
    }
    if (avatarSourceBlobRef.current) {
      URL.revokeObjectURL(avatarSourceBlobRef.current);
      avatarSourceBlobRef.current = null;
    }
    setAvatarFile(null);
    setAvatarUrl("");
    setAvatarPreview("");
    setRemovedAvatar(true);
    if (avatarFileRef.current) avatarFileRef.current.value = "";
  };

  const handleBannerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!f.type.startsWith("image/")) {
      setMsg("Please select a valid banner image (JPG, PNG, WebP).");
      return;
    }
    if (f.size > 15 * 1024 * 1024) {
      setMsg("Banner image must be smaller than 15 MB.");
      return;
    }
    setMsg("");
    if (pendingCropBlobRef.current) {
      URL.revokeObjectURL(pendingCropBlobRef.current);
      pendingCropBlobRef.current = null;
    }
    const nextUrl = URL.createObjectURL(f);
    pendingCropBlobRef.current = nextUrl;
    setCropSession({
      mode: "banner",
      src: nextUrl,
      preferredMime: f.type || "image/jpeg",
      isNewBlob: true
    });
  };

  const handleAdjustBanner = () => {
    const source = bannerSourceBlobRef.current || bannerPreview;
    if (!source) return;
    setMsg("");
    setCropSession({
      mode: "banner",
      src: source,
      preferredMime: bannerMime,
      isNewBlob: false
    });
  };

  const handleRemoveBanner = () => {
    if (bannerBlobRef.current) {
      URL.revokeObjectURL(bannerBlobRef.current);
      bannerBlobRef.current = null;
    }
    if (bannerSourceBlobRef.current) {
      URL.revokeObjectURL(bannerSourceBlobRef.current);
      bannerSourceBlobRef.current = null;
    }
    setBannerFile(null);
    setBannerUrl("");
    setBannerPreview("");
    setRemovedBanner(true);
    if (bannerFileRef.current) bannerFileRef.current.value = "";
  };

  const handleCropCancel = () => {
    if (pendingCropBlobRef.current) {
      URL.revokeObjectURL(pendingCropBlobRef.current);
      pendingCropBlobRef.current = null;
    }
    setCropSession(null);
  };

  const handleCropSave = (croppedFile: File, previewUrl: string) => {
    if (!cropSession) return;
    if (cropSession.mode === "avatar") {
      if (avatarBlobRef.current) URL.revokeObjectURL(avatarBlobRef.current);
      avatarBlobRef.current = previewUrl;
      if (cropSession.isNewBlob && pendingCropBlobRef.current) {
        if (avatarSourceBlobRef.current) URL.revokeObjectURL(avatarSourceBlobRef.current);
        avatarSourceBlobRef.current = pendingCropBlobRef.current;
        pendingCropBlobRef.current = null;
      }
      setAvatarMime(cropSession.preferredMime);
      setAvatarFile(croppedFile);
      setAvatarPreview(previewUrl);
      setRemovedAvatar(false);
    } else {
      if (bannerBlobRef.current) URL.revokeObjectURL(bannerBlobRef.current);
      bannerBlobRef.current = previewUrl;
      if (cropSession.isNewBlob && pendingCropBlobRef.current) {
        if (bannerSourceBlobRef.current) URL.revokeObjectURL(bannerSourceBlobRef.current);
        bannerSourceBlobRef.current = pendingCropBlobRef.current;
        pendingCropBlobRef.current = null;
      }
      setBannerMime(cropSession.preferredMime);
      setBannerFile(croppedFile);
      setBannerPreview(previewUrl);
      setRemovedBanner(false);
    }
    setCropSession(null);
    setMsg("");
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;

    const cleanName = fullName.trim();
    const cleanUser = normalizeUsername(username);
    const cleanAbout = about.trim().slice(0, 400);
    const cleanWebsite = websiteUrl.trim().slice(0, 240);
    const cleanLinks: SocialLinks = {
      ...(instagram.trim() ? { instagram: instagram.trim().slice(0, 200) } : {}),
      ...(youtube.trim() ? { youtube: youtube.trim().slice(0, 200) } : {}),
      ...(twitter.trim() ? { twitter: twitter.trim().slice(0, 200) } : {})
    };

    if (!cleanName) {
      setMsg("कृपया अपना Display Name भरें।");
      return;
    }

    setBusy(true);
    setMsg("");
    const newlyUploaded: string[] = [];

    try {
      let finalAvatarUrl = avatarUrl.trim();
      let finalBannerUrl = bannerUrl.trim();
      const hasNewAvatarUpload = Boolean(avatarFile);
      const hasNewBannerUpload = Boolean(bannerFile);

      // Upload new avatar if chosen
      if (avatarFile) {
        const ext = (avatarFile.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
        const path = `${userId}/avatar-${Date.now()}.${ext}`;
        const { error: uploadErr } = await supabase.storage
          .from("avatars")
          .upload(path, avatarFile, { upsert: true, contentType: avatarFile.type, cacheControl: "31536000" });

        if (uploadErr) {
          setMsg(`Profile photo upload error: ${uploadErr.message}। आपका पुराना डेटा सुरक्षित है।`);
          return;
        }
        newlyUploaded.push(path);
        const { data: pub } = supabase.storage.from("avatars").getPublicUrl(path);
        finalAvatarUrl = pub.publicUrl;
      }

      // Upload new banner if chosen
      if (bannerFile) {
        const ext = (bannerFile.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
        const path = `${userId}/banner-${Date.now()}.${ext}`;
        const { error: uploadErr } = await supabase.storage
          .from("avatars")
          .upload(path, bannerFile, { upsert: true, contentType: bannerFile.type, cacheControl: "31536000" });

        if (uploadErr) {
          if (newlyUploaded.length > 0) {
            await supabase.storage.from("avatars").remove(newlyUploaded).catch(() => {});
          }
          setMsg(`Banner upload error: ${uploadErr.message}। आपका पुराना डेटा सुरक्षित है।`);
          return;
        }
        newlyUploaded.push(path);
        const { data: pub } = supabase.storage.from("avatars").getPublicUrl(path);
        finalBannerUrl = pub.publicUrl;
      }

      const result = await saveProfileSafely(
        {
          readProfile: async uid => {
            const { data, error } = await supabase!
              .from("profiles")
              .select("*")
              .eq("id", uid)
              .maybeSingle();
            return {
              data: (data || null) as Record<string, unknown> | null,
              error: error
                ? {
                    message: error.message,
                    code: error.code,
                    details: error.details
                  }
                : null
            };
          },
          upsertProfile: async row => {
            const { error } = await supabase!.from("profiles").upsert(row);
            return {
              error: error
                ? {
                    message: error.message,
                    code: error.code,
                    details: error.details
                  }
                : null
            };
          },
          updateAuthMetadata: async data => {
            const { error } = await supabase!.auth.updateUser({ data });
            return {
              error: error
                ? {
                    message: error.message,
                    code: (error as { code?: string }).code
                  }
                : null
            };
          },
          removeStorageFiles: async paths => {
            if (paths.length === 0) return;
            await supabase!.storage.from("avatars").remove(paths);
          }
        },
        {
          userId,
          initial,
          next: {
            fullName: cleanName,
            username: cleanUser,
            about: cleanAbout,
            avatarUrl: finalAvatarUrl,
            bannerUrl: finalBannerUrl,
            websiteUrl: cleanWebsite,
            socialLinks: cleanLinks
          },
          removedAvatar,
          removedBanner,
          newlyUploadedPaths: newlyUploaded,
          hasNewAvatarUpload,
          hasNewBannerUpload,
          extractBucketPath: extractAvatarBucketPath
        }
      );

      if (!result.ok) {
        // NEVER call onSaved when DB save or read-back verification failed!
        setMsg(result.errorMessage);
        return;
      }

      onSaved(result.confirmed);
      if (result.authWarning) {
        setMsg(result.authWarning);
        return;
      }
      onClose();
    } catch (err) {
      if (newlyUploaded.length > 0) {
        await supabase.storage.from("avatars").remove(newlyUploaded).catch(() => {});
      }
      setMsg(
        err instanceof Error
          ? `${err.message}। आपका पुराना डेटा सुरक्षित है।`
          : "प्रोफ़ाइल सेव नहीं हुई। आपका पुराना डेटा सुरक्षित है।"
      );
    } finally {
      setBusy(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    marginTop: 6,
    padding: 11,
    borderRadius: 10,
    border: "1px solid #DDD6FE",
    background: "#FFFFFF",
    color: "#0F0F0F",
    fontSize: 14,
    fontFamily: "inherit"
  };

  const chipBtn: React.CSSProperties = {
    background: "#F3E8FF",
    color: "#6D28D9",
    border: "1px solid #6d28d9",
    borderRadius: 18,
    padding: "6px 12px",
    fontSize: 12,
    fontWeight: 700,
    cursor: "pointer"
  };

  return (
    <div className="sheet-backdrop" onClick={() => !busy && !cropSession && onClose()} style={{ zIndex: 95 }}>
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
            disabled={busy}
            onClick={onClose}
            aria-label="Close edit profile"
          >
            ✕
          </button>
        </div>

        {/* Cover Banner preview & controls */}
        <div style={{ marginTop: 10 }}>
          <div
            onClick={() => bannerFileRef.current?.click()}
            style={{
              position: "relative",
              width: "100%",
              aspectRatio: "16 / 5",
              borderRadius: 12,
              overflow: "hidden",
              border: "1px solid #DDD6FE",
              background: `linear-gradient(135deg, ${color}aa 0%, #F5F3FF 60%, #FFFFFF 100%)`,
              cursor: "pointer",
              display: "grid",
              placeItems: "center"
            }}
          >
            {bannerPreview ? (
              <img
                src={bannerPreview}
                alt="Banner preview"
                style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
              />
            ) : (
              <span style={{ fontSize: 12.5, color: "#4C1D95", fontWeight: 600 }}>
                + Add Cover Banner
              </span>
            )}
          </div>
          <input
            ref={bannerFileRef}
            type="file"
            accept="image/*"
            disabled={busy}
            onChange={handleBannerChange}
            style={{ display: "none" }}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <button type="button" style={chipBtn} disabled={busy} onClick={() => bannerFileRef.current?.click()}>
              {bannerPreview ? "Change banner" : "Upload banner"}
            </button>
            {bannerPreview && (
              <button
                type="button"
                disabled={busy}
                onClick={handleAdjustBanner}
                style={{ ...chipBtn, background: "#EDE9FE", color: "#5B21B6", borderColor: "#C4B5FD" }}
              >
                Adjust
              </button>
            )}
            {bannerPreview && (
              <button
                type="button"
                disabled={busy}
                onClick={handleRemoveBanner}
                style={{ ...chipBtn, background: "#FEE2E2", color: "#B91C1C", borderColor: "#FECACA" }}
              >
                Remove banner
              </button>
            )}
          </div>
        </div>

        {/* Profile Photo preview & controls */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "16px 0 8px" }}>
          <div
            onClick={() => avatarFileRef.current?.click()}
            style={{
              width: 84,
              height: 84,
              borderRadius: "50%",
              background: color,
              overflow: "hidden",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 32,
              fontWeight: 800,
              color: "#fff",
              border: "2px solid #8b5cf6",
              cursor: "pointer"
            }}
          >
            {avatarPreview ? (
              <img
                src={avatarPreview}
                alt="Profile preview"
                referrerPolicy="no-referrer"
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              cleanInitial(fullName)
            )}
          </div>
          <input
            ref={avatarFileRef}
            type="file"
            accept="image/*"
            disabled={busy}
            onChange={handleAvatarChange}
            style={{ display: "none" }}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap", justifyContent: "center" }}>
            <button type="button" style={chipBtn} disabled={busy} onClick={() => avatarFileRef.current?.click()}>
              {avatarPreview ? "Change photo" : "Upload photo"}
            </button>
            {avatarPreview && (
              <button
                type="button"
                disabled={busy}
                onClick={handleAdjustAvatar}
                style={{ ...chipBtn, background: "#EDE9FE", color: "#5B21B6", borderColor: "#C4B5FD" }}
              >
                Adjust
              </button>
            )}
            {avatarPreview && (
              <button
                type="button"
                disabled={busy}
                onClick={handleRemoveAvatar}
                style={{ ...chipBtn, background: "#FEE2E2", color: "#B91C1C", borderColor: "#FECACA" }}
              >
                Remove photo
              </button>
            )}
          </div>
        </div>

        <label style={{ display: "block", fontSize: 12.5, color: "#6B7280", marginTop: 8 }}>
          Display Name
          <input
            type="text"
            value={fullName}
            disabled={busy}
            onChange={e => setFullName(e.target.value)}
            placeholder="Your full name"
            style={inputStyle}
          />
        </label>

        <label style={{ display: "block", fontSize: 12.5, color: "#6B7280", marginTop: 12 }}>
          Username
          <input
            type="text"
            value={username}
            disabled={busy}
            onChange={e => setUsername(e.target.value)}
            placeholder="e.g. dipchend.mivo"
            style={inputStyle}
          />
        </label>

        <label style={{ display: "block", fontSize: 12.5, color: "#6B7280", marginTop: 12 }}>
          Bio / About
          <textarea
            value={about}
            disabled={busy}
            onChange={e => setAbout(e.target.value)}
            placeholder="Tell viewers about yourself or your channel..."
            maxLength={400}
            style={{ ...inputStyle, minHeight: 82, resize: "vertical" }}
          />
        </label>

        <label style={{ display: "block", fontSize: 12.5, color: "#6B7280", marginTop: 12 }}>
          Website Link (optional)
          <input
            type="url"
            value={websiteUrl}
            disabled={busy}
            onChange={e => setWebsiteUrl(e.target.value)}
            placeholder="https://yourwebsite.com"
            style={inputStyle}
          />
        </label>

        <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #E9D5FF" }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: "#6D28D9", marginBottom: 6 }}>
            Social Media Links (optional)
          </div>
          <label style={{ display: "block", fontSize: 12, color: "#6B7280", marginTop: 8 }}>
            Instagram
            <input
              type="url"
              value={instagram}
              disabled={busy}
              onChange={e => setInstagram(e.target.value)}
              placeholder="https://instagram.com/username"
              style={inputStyle}
            />
          </label>
          <label style={{ display: "block", fontSize: 12, color: "#6B7280", marginTop: 8 }}>
            YouTube
            <input
              type="url"
              value={youtube}
              disabled={busy}
              onChange={e => setYoutube(e.target.value)}
              placeholder="https://youtube.com/@channel"
              style={inputStyle}
            />
          </label>
          <label style={{ display: "block", fontSize: 12, color: "#6B7280", marginTop: 8 }}>
            X / Twitter
            <input
              type="url"
              value={twitter}
              disabled={busy}
              onChange={e => setTwitter(e.target.value)}
              placeholder="https://x.com/username"
              style={inputStyle}
            />
          </label>
        </div>

        {msg && (
          <p
            role="alert"
            style={{
              color: "#991B1B",
              background: "#FEF2F2",
              border: "1px solid #FECACA",
              borderRadius: 10,
              padding: "9px 12px",
              fontSize: 12.5,
              fontWeight: 600,
              lineHeight: 1.5,
              marginTop: 12
            }}
          >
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
              cursor: busy ? "default" : "pointer",
              opacity: busy ? 0.65 : 1
            }}
          >
            {busy ? "Saving..." : "Save Changes"}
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

      {cropSession && (
        <ImageCropEditor
          mode={cropSession.mode}
          src={cropSession.src}
          preferredMime={cropSession.preferredMime}
          displayName={fullName.trim() || "MIVO Creator"}
          onSave={handleCropSave}
          onCancel={handleCropCancel}
        />
      )}
    </div>
  );
}
