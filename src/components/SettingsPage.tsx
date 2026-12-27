import React, { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import {
  getTodayWatchMinutes,
  type AppLanguage,
  type CaptionSize,
  type MivoSettings,
  type QualityPref
} from "../lib/settingsStore";
import { enableWebPushOnDevice, getPushSupportStatus } from "../lib/notifications";

type SettingsSubView =
  | "main"
  | "general"
  | "account"
  | "family"
  | "languages"
  | "time"
  | "notifications"
  | "billing"
  | "history"
  | "data"
  | "likeness"
  | "privacy"
  | "connected"
  | "experimental"
  | "quality"
  | "playback"
  | "captions"
  | "datasaving"
  | "downloads"
  | "livechat"
  | "accessibility"
  | "tv"
  | "help"
  | "feedback"
  | "about";

type Props = {
  userId: string | null;
  userEmail: string;
  userName: string;
  settings: MivoSettings;
  historyCount: number;
  initialView?: SettingsSubView;
  onUpdateSettings: (patch: Partial<MivoSettings>) => void;
  onEditProfile: () => void;
  onOpenEarn: () => void;
  onOpenTerms: () => void;
  onOpenPrivacy?: () => void;
  onOpenAccountSwitcher: () => void;
  onSendPasswordReset: () => Promise<string>;
  onClearWatchHistory: () => void;
  onLogout: () => void;
  onDeleteAccount?: () => Promise<string | null>;
  onClose: () => void;
};

function Ico({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="21"
      height="21"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flex: "none", color: "#374151" }}
    >
      <path d={d} />
    </svg>
  );
}

function Toggle({
  checked,
  onChange,
  label
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      style={{
        width: 44,
        height: 24,
        borderRadius: 999,
        border: 0,
        background: checked ? "#8b5cf6" : "#D1D5DB",
        position: "relative",
        cursor: "pointer",
        flex: "none",
        transition: "background 150ms ease"
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 3,
          left: checked ? 23 : 3,
          width: 18,
          height: 18,
          borderRadius: "50%",
          background: "#fff",
          transition: "left 150ms ease"
        }}
      />
    </button>
  );
}

function maskEmail(email: string): string {
  const clean = (email || "").trim();
  const atIdx = clean.indexOf("@");
  if (atIdx <= 0) return clean;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx);
  const visible = local.slice(0, Math.min(4, Math.max(1, local.length - 1)));
  return `${visible}****${domain}`;
}

export default function SettingsPage({
  userId,
  userEmail,
  userName,
  settings,
  historyCount,
  initialView = "main",
  onUpdateSettings,
  onEditProfile,
  onOpenEarn,
  onOpenTerms,
  onOpenPrivacy,
  onOpenAccountSwitcher,
  onSendPasswordReset,
  onClearWatchHistory,
  onLogout,
  onDeleteAccount,
  onClose
}: Props) {
  const [view, setView] = useState<SettingsSubView>(initialView);
  const [statusMsg, setStatusMsg] = useState("");
  const [resetBusy, setResetBusy] = useState(false);

  // Two-step Delete Account confirmation state
  const [deleteStep, setDeleteStep] = useState<0 | 1>(0);
  const [deleteAck, setDeleteAck] = useState(false);
  const [deleteTyped, setDeleteTyped] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  // Feedback form
  const [fbText, setFbText] = useState("");
  const [fbFile, setFbFile] = useState<File | null>(null);
  const [fbBusy, setFbBusy] = useState(false);
  const [fbMsg, setFbMsg] = useState("");
  const fbFileRef = useRef<HTMLInputElement>(null);

  // Likeness report form
  const [likenessUrl, setLikenessUrl] = useState("");
  const [likenessNote, setLikenessNote] = useState("");
  const [likenessMsg, setLikenessMsg] = useState("");
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMsg, setPushMsg] = useState("");

  useEffect(() => {
    setView(initialView);
    setStatusMsg("");
    setDeleteStep(0);
    setDeleteAck(false);
    setDeleteTyped("");
    setDeleteError("");
  }, [initialView]);

  const watchMinToday = getTodayWatchMinutes();

  const rowStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 14,
    width: "100%",
    background: "none",
    border: 0,
    color: "#0F0F0F",
    padding: "13px 16px",
    fontSize: 15,
    textAlign: "left",
    cursor: "pointer"
  };

  const sectionHeader: React.CSSProperties = {
    fontSize: 12.5,
    fontWeight: 700,
    color: "#a78bfa",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    padding: "16px 16px 6px"
  };

  const cardStyle: React.CSSProperties = {
    background: "#FFFFFF",
    border: "1px solid #E9D5FF",
    borderRadius: 12,
    padding: 14,
    margin: "12px 16px"
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "11px 12px",
    borderRadius: 10,
    border: "1px solid #DDD6FE",
    background: "#FAF8FF",
    color: "#0F0F0F",
    fontSize: 14,
    marginTop: 6,
    fontFamily: "inherit"
  };

  const primaryBtn: React.CSSProperties = {
    background: "#8b5cf6",
    color: "#fff",
    border: 0,
    borderRadius: 22,
    padding: "10px 18px",
    fontSize: 14,
    fontWeight: 700,
    cursor: "pointer"
  };

  const handleBack = () => {
    setStatusMsg("");
    if (view === "main") onClose();
    else setView("main");
  };

  const triggerReset = async () => {
    setResetBusy(true);
    setStatusMsg("");
    const msg = await onSendPasswordReset();
    setStatusMsg(msg);
    setResetBusy(false);
  };

  const submitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbText.trim()) {
      setFbMsg("Please enter your feedback first.");
      return;
    }
    if (!supabase) {
      setFbMsg("Supabase is not configured.");
      return;
    }
    setFbBusy(true);
    setFbMsg("");
    let screenshotUrl: string | null = null;
    let uploadedPath: string | null = null;

    try {
      if (fbFile && userId) {
        const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
        if (!allowedTypes.includes(fbFile.type)) {
          setFbMsg("Error: Please upload a JPG, PNG, WebP, or GIF image.");
          return;
        }
        if (fbFile.size > 5 * 1024 * 1024) {
          setFbMsg("Error: Screenshot must be smaller than 5 MB.");
          return;
        }
        const safeName = fbFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${userId}/feedback/${Date.now()}-${safeName}`;
        const { error: upErr } = await supabase.storage
          .from("videos")
          .upload(path, fbFile, { contentType: fbFile.type, cacheControl: "31536000", upsert: false });
        if (upErr) {
          setFbMsg("Error: Screenshot upload failed — " + upErr.message);
          return;
        }
        uploadedPath = path;
        const { data: pub } = supabase.storage.from("videos").getPublicUrl(path);
        screenshotUrl = pub.publicUrl;
      }

      const { error } = await supabase.from("feedback").insert({
        user_id: userId,
        email: userEmail || null,
        message: fbText.trim(),
        screenshot_url: screenshotUrl
      });

      if (error) {
        if (uploadedPath) {
          await supabase.storage.from("videos").remove([uploadedPath]).catch(() => {});
        }
        setFbMsg("Feedback save error: " + error.message);
        return;
      }

      setFbText("");
      setFbFile(null);
      if (fbFileRef.current) fbFileRef.current.value = "";
      setFbMsg("Thank you! Your feedback has been saved.");
    } catch (err) {
      setFbMsg(err instanceof Error ? err.message : "Could not send feedback.");
    } finally {
      setFbBusy(false);
    }
  };

  const downloadMyData = () => {
    try {
      const payload = {
        exportedAt: new Date().toISOString(),
        account: { id: userId, email: userEmail, name: userName },
        settings,
        watchHistoryCount: historyCount
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "mivo-my-data.json";
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg("Downloaded mivo-my-data.json");
    } catch {
      setStatusMsg("Could not export data.");
    }
  };

  const clearOfflineCache = async () => {
    try {
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
      setStatusMsg("Offline cached data cleared.");
    } catch {
      setStatusMsg("Could not clear cache.");
    }
  };

  const titleOf = (): string => {
    const map: Record<SettingsSubView, string> = {
      main: "Settings",
      general: "General",
      account: "Switch or manage account",
      family: "Family Centre",
      languages: "Languages",
      time: "Time management",
      notifications: "Notifications",
      billing: "Billing and payments",
      history: "Manage all history",
      data: "Your data in MIVO",
      likeness: "Likeness detection",
      privacy: "Privacy",
      connected: "Connected apps",
      experimental: "Experimental features",
      quality: "Video quality",
      playback: "Playback",
      captions: "Captions",
      datasaving: "Data saving",
      downloads: "Downloads",
      livechat: "Live chat",
      accessibility: "Accessibility",
      tv: "Watch on TV",
      help: "Help",
      feedback: "Send feedback",
      about: "About MIVO"
    };
    return map[view];
  };

  return (
    <section
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 85,
        background: "#FFFFFF",
        color: "#0F0F0F",
        overflowY: "auto",
        paddingBottom: 40
      }}
    >
      {/* Top sticky header */}
      <header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 10,
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "12px 14px",
          background: "rgba(250, 248, 255, 0.96)",
          backdropFilter: "blur(8px)",
          borderBottom: "1px solid #EDE9FE"
        }}
      >
        <button
          type="button"
          onClick={handleBack}
          aria-label="Back"
          style={{ background: "none", border: 0, color: "#0F0F0F", fontSize: 22, cursor: "pointer", padding: "2px 6px" }}
        >
          ←
        </button>
        <h1 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{titleOf()}</h1>
      </header>

      {view === "main" && (
        <div>
          {/* Section 1: Account */}
          <div style={sectionHeader}>Account</div>

          <button type="button" style={rowStyle} onClick={() => setView("general")}>
            <Ico d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            <span>General</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("account")}>
            <Ico d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M8.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M20 8v6 M23 11h-6" />
            <span>Switch or manage account</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("family")}>
            <Ico d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            <span>Family Centre</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("languages")}>
            <Ico d="M5 8l6 6 M4 14l6-6 2-3 M2 5h12 M7 2h1 M22 22l-5-10-5 10 M14 18h6" />
            <span style={{ flex: 1 }}>Languages</span>
            <span style={{ fontSize: 12.5, color: "#6B7280" }}>{settings.language === "hi" ? "हिन्दी" : "English"}</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("time")}>
            <Ico d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 6v6l4 2" />
            <span style={{ flex: 1 }}>Time management</span>
            <span style={{ fontSize: 12.5, color: "#6B7280" }}>{watchMinToday}m today</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("notifications")}>
            <Ico d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9 M13.73 21a2 2 0 0 1-3.46 0" />
            <span>Notifications</span>
          </button>

          <button type="button" style={rowStyle} onClick={onOpenEarn}>
            <Ico d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M9 8h6M9 11h6M13 8a3 3 0 0 1 0 6H9l5 4" />
            <span>MIVO Creator Membership / Earn</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("billing")}>
            <Ico d="M21 4H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z M1 10h22" />
            <span>Billing and payments</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("history")}>
            <Ico d="M3 3v5h5 M3.05 13A9 9 0 1 0 6 5.3L3 8 M12 7v5l3 2" />
            <span>Manage all history</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("data")}>
            <Ico d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M12 16v-4 M12 8h.01" />
            <span>Your data in MIVO</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("likeness")}>
            <Ico d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
            <span>Likeness detection</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("privacy")}>
            <Ico d="M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z M8 11V7a4 4 0 0 1 8 0v4" />
            <span>Privacy</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("connected")}>
            <Ico d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71 M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            <span>Connected apps</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("experimental")}>
            <Ico d="M9 3h6 M10 3v6.5L5.5 18A2 2 0 0 0 7.3 21h9.4a2 2 0 0 0 1.8-3L14 9.5V3" />
            <span>Try experimental new features</span>
          </button>

          <div style={{ height: 1, background: "#EDE9FE", margin: "8px 0" }} />

          {/* Section 2: Video and audio preferences */}
          <div style={sectionHeader}>Video and audio preferences</div>

          <button type="button" style={rowStyle} onClick={() => setView("quality")}>
            <Ico d="M4 21v-7 M4 10V3 M12 21v-9 M12 8V3 M20 21v-5 M20 12V3 M1 14h6 M9 8h6 M17 16h6" />
            <span>Quality</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("playback")}>
            <Ico d="M5 3l14 9-14 9V3z" />
            <span>Playback</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("captions")}>
            <Ico d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z M7 12h4 M13 12h4 M7 15h6" />
            <span>Captions</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("datasaving")}>
            <Ico d="M12 20V10 M18 20V4 M6 20v-4" />
            <span>Data saving</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("downloads")}>
            <Ico d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10l5 5 5-5 M12 15V3" />
            <span>Downloads</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("livechat")}>
            <Ico d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            <span>Live chat</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("accessibility")}>
            <Ico d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M8 10h8 M12 10v6 M9.5 18l2.5-2 2.5 2" />
            <span>Accessibility</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("tv")}>
            <Ico d="M2 7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7z M8 21h8" />
            <span>Watch on TV</span>
          </button>

          <div style={{ height: 1, background: "#EDE9FE", margin: "8px 0" }} />

          {/* Section 3: Help and policy */}
          <div style={sectionHeader}>Help and policy</div>

          <button type="button" style={rowStyle} onClick={() => setView("help")}>
            <Ico d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3 M12 17h.01" />
            <span>Help</span>
          </button>

          <button type="button" style={rowStyle} onClick={onOpenTerms}>
            <Ico d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M16 13H8 M16 17H8" />
            <span>MIVO Terms of Service</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("feedback")}>
            <Ico d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
            <span>Send feedback</span>
          </button>

          <button type="button" style={rowStyle} onClick={() => setView("about")}>
            <Ico d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 16v-4 M12 8h.01" />
            <span>About</span>
          </button>
        </div>
      )}

      {/* Sub-views */}
      {view === "general" && (
        <div style={cardStyle}>
          <p style={{ margin: "0 0 12px", fontSize: 13.5, color: "#374151" }}>
            Manage your profile name, photo, and MIVO app appearance.
          </p>
          <button type="button" style={primaryBtn} onClick={onEditProfile}>
            Edit profile (Name &amp; Photo)
          </button>
          <div style={{ marginTop: 16, fontSize: 13, color: "#6B7280" }}>
            Theme: <strong style={{ color: "#4C1D95" }}>MIVO Dark Purple (default)</strong>
          </div>
        </div>
      )}

      {view === "account" && (
        <div style={cardStyle}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>{userName || "Guest"}</div>
          <div style={{ fontSize: 12.5, color: "#6B7280", marginBottom: 14 }}>{userEmail ? maskEmail(userEmail) : "Not logged in"}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <button type="button" style={primaryBtn} onClick={onOpenAccountSwitcher}>
              Switch accounts
            </button>
            <button
              type="button"
              style={{ ...primaryBtn, background: "#F3E8FF", color: "#4C1D95", border: "1px solid #DDD6FE" }}
              disabled={resetBusy}
              onClick={triggerReset}
            >
              {resetBusy ? "Sending reset email..." : "Send Password Reset / Recovery Email"}
            </button>
            <button
              type="button"
              style={{ ...primaryBtn, background: "#FEE2E2", color: "#B91C1C" }}
              onClick={onLogout}
            >
              Logout
            </button>
            {userId && onDeleteAccount ? (
              <div
                style={{
                  marginTop: 10,
                  padding: 14,
                  borderRadius: 12,
                  background: "#FEF2F2",
                  border: "1px solid #FECACA"
                }}
              >
                <div style={{ fontSize: 13.5, fontWeight: 700, color: "#991B1B", marginBottom: 4 }}>
                  Delete Account (अकाउंट हमेशा के लिए हटाएँ)
                </div>
                <p style={{ margin: "0 0 10px", fontSize: 12.5, color: "#7F1D1D", lineHeight: 1.5 }}>
                  इससे आपका अकाउंट, सभी अपलोड वीडियो, फ़ाइलें, कमेंट, पोस्ट और प्रोफ़ाइल डेटा स्थायी रूप से हट जाएगा। इसे वापस नहीं लाया जा सकता।
                </p>

                {deleteStep === 0 ? (
                  <button
                    type="button"
                    style={{
                      ...primaryBtn,
                      background: "#FFFFFF",
                      color: "#B91C1C",
                      border: "1.5px solid #DC2626"
                    }}
                    onClick={() => {
                      setDeleteStep(1);
                      setDeleteAck(false);
                      setDeleteTyped("");
                      setDeleteError("");
                    }}
                  >
                    Delete Account
                  </button>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 8,
                        fontSize: 12.5,
                        color: "#7F1D1D",
                        cursor: "pointer"
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={deleteAck}
                        disabled={deleteBusy}
                        onChange={e => setDeleteAck(e.target.checked)}
                        style={{ marginTop: 2 }}
                      />
                      <span>
                        मैं समझता/समझती हूँ कि मेरा अकाउंट, मेरी सभी वीडियो, फ़ाइलें और डेटा हमेशा के लिए डिलीट हो जाएगा।
                      </span>
                    </label>

                    <div>
                      <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#7F1D1D", marginBottom: 4 }}>
                        दूसरी पुष्टि: नीचे ठीक <code>DELETE</code> लिखें
                      </label>
                      <input
                        type="text"
                        value={deleteTyped}
                        disabled={deleteBusy}
                        autoCapitalize="characters"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="DELETE"
                        onChange={e => setDeleteTyped(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "10px 12px",
                          borderRadius: 10,
                          border: "1.5px solid #FCA5A5",
                          background: "#FFFFFF",
                          color: "#0F0F0F",
                          fontSize: 14,
                          fontWeight: 700,
                          boxSizing: "border-box"
                        }}
                      />
                    </div>

                    {deleteError && (
                      <p role="alert" style={{ margin: 0, fontSize: 12.5, color: "#B91C1C", fontWeight: 600 }}>
                        {deleteError}
                      </p>
                    )}

                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        disabled={!deleteAck || deleteTyped.trim() !== "DELETE" || deleteBusy}
                        style={{
                          ...primaryBtn,
                          flex: "1 1 180px",
                          background: !deleteAck || deleteTyped.trim() !== "DELETE" || deleteBusy ? "#E5E7EB" : "#DC2626",
                          color: !deleteAck || deleteTyped.trim() !== "DELETE" || deleteBusy ? "#6B7280" : "#FFFFFF",
                          cursor: !deleteAck || deleteTyped.trim() !== "DELETE" || deleteBusy ? "not-allowed" : "pointer"
                        }}
                        onClick={async () => {
                          setDeleteBusy(true);
                          setDeleteError("");
                          try {
                            const errMsg = await onDeleteAccount();
                            if (errMsg) setDeleteError(errMsg);
                          } catch (err) {
                            setDeleteError(err instanceof Error ? err.message : "Account delete failed.");
                          } finally {
                            setDeleteBusy(false);
                          }
                        }}
                      >
                        {deleteBusy ? "अकाउंट डिलीट हो रहा है..." : "हाँ, अकाउंट हमेशा के लिए डिलीट करें"}
                      </button>
                      <button
                        type="button"
                        disabled={deleteBusy}
                        style={{
                          ...primaryBtn,
                          width: "auto",
                          padding: "10px 16px",
                          background: "#FFFFFF",
                          color: "#374151",
                          border: "1px solid #D1D5DB"
                        }}
                        onClick={() => {
                          setDeleteStep(0);
                          setDeleteAck(false);
                          setDeleteTyped("");
                          setDeleteError("");
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p style={{ margin: "6px 0 0", fontSize: 12, color: "#6B7280" }}>
                Sign in to manage or delete your account.
              </p>
            )}
          </div>
          {statusMsg && <p style={{ marginTop: 10, fontSize: 13, color: "#5B21B6" }}>{statusMsg}</p>}
        </div>
      )}

      {view === "family" && (
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>Restricted / Child Mode</div>
              <div style={{ fontSize: 12.5, color: "#6B7280", marginTop: 2 }}>
                Helps hide mature or sensitive content on this device.
              </div>
            </div>
            <Toggle
              checked={settings.restrictedMode}
              label="Toggle Restricted Mode"
              onChange={v => onUpdateSettings({ restrictedMode: v })}
            />
          </div>
        </div>
      )}

      {view === "languages" && (
        <div style={cardStyle}>
          {(["en", "hi"] as AppLanguage[]).map(lang => (
            <button
              key={lang}
              type="button"
              onClick={() => onUpdateSettings({ language: lang })}
              style={{
                display: "flex",
                justifyContent: "space-between",
                width: "100%",
                padding: "12px 10px",
                background: settings.language === lang ? "#EDE9FE" : "none",
                border: "1px solid #E9D5FF",
                borderRadius: 10,
                color: "#0F0F0F",
                marginBottom: 8,
                cursor: "pointer",
                fontSize: 14
              }}
            >
              <span>{lang === "en" ? "English" : "हिन्दी (Hindi)"}</span>
              <span>{settings.language === lang ? "✓" : ""}</span>
            </button>
          ))}
        </div>
      )}

      {view === "time" && (
        <div style={cardStyle}>
          <div style={{ fontSize: 14, marginBottom: 12 }}>
            Daily watch time today: <strong style={{ color: "#4C1D95" }}>{watchMinToday} minutes</strong>
          </div>
          <label style={{ fontSize: 13, color: "#6B7280", display: "block" }}>
            Remind me to take a break
            <select
              style={inputStyle}
              value={settings.remindBreakMin}
              onChange={e => onUpdateSettings({ remindBreakMin: Number(e.target.value) })}
            >
              <option value={0}>Off</option>
              <option value={15}>Every 15 minutes</option>
              <option value={30}>Every 30 minutes</option>
              <option value={60}>Every 60 minutes</option>
              <option value={90}>Every 90 minutes</option>
            </select>
          </label>
        </div>
      )}

      {view === "notifications" && (() => {
        const pushStatus = getPushSupportStatus();
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={cardStyle}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
                <span>Subscriptions alerts</span>
                <Toggle checked={settings.notifySubs} label="Subscriptions alerts" onChange={v => onUpdateSettings({ notifySubs: v })} />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>Comments &amp; replies alerts</span>
                <Toggle checked={settings.notifyComments} label="Comments alerts" onChange={v => onUpdateSettings({ notifyComments: v })} />
              </div>
            </div>

            <div style={cardStyle}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: "#4C1D95", marginBottom: 6 }}>
                Background Push Notifications
              </div>
              <p style={{ margin: "0 0 10px", fontSize: 12.5, color: "#4B5563", lineHeight: 1.45 }}>
                {pushStatus.message}
              </p>
              {pushMsg && (
                <p style={{ margin: "0 0 10px", fontSize: 12.5, color: pushMsg.toLowerCase().includes("registered") ? "#065F46" : "#B91C1C", lineHeight: 1.4 }}>
                  {pushMsg}
                </p>
              )}
              <button
                type="button"
                disabled={pushBusy || !pushStatus.canEnableBackgroundPush}
                onClick={async () => {
                  setPushBusy(true);
                  setPushMsg("");
                  const res = await enableWebPushOnDevice(
                    supabase as unknown as Parameters<typeof enableWebPushOnDevice>[0],
                    userId
                  );
                  setPushBusy(false);
                  setPushMsg(res.message);
                }}
                style={{
                  ...primaryBtn,
                  opacity: pushBusy || !pushStatus.canEnableBackgroundPush ? 0.55 : 1,
                  cursor: pushBusy || !pushStatus.canEnableBackgroundPush ? "not-allowed" : "pointer"
                }}
              >
                {pushBusy
                  ? "Enabling..."
                  : !pushStatus.hasVapidKey
                    ? "Push Not Configured (VAPID Needed)"
                    : pushStatus.permission === "granted"
                      ? "Re-sync Push on This Device"
                      : "Enable Push Notifications"}
              </button>
            </div>
          </div>
        );
      })()}

      {view === "billing" && (
        <div style={cardStyle}>
          <div style={{ fontSize: 13, color: "#6B7280", marginBottom: 10 }}>
            Save your preferred payout method for when your channel reaches Monetization milestones.
          </div>
          <label style={{ fontSize: 13, color: "#374151", display: "block" }}>
            Payout method
            <select
              style={inputStyle}
              value={settings.payoutMethod}
              onChange={e => onUpdateSettings({ payoutMethod: e.target.value as "upi" | "bank" })}
            >
              <option value="upi">UPI</option>
              <option value="bank">Bank Account</option>
            </select>
          </label>
          {settings.payoutMethod === "upi" ? (
            <label style={{ fontSize: 13, color: "#374151", display: "block", marginTop: 10 }}>
              UPI ID
              <input
                style={inputStyle}
                value={settings.upiId}
                onChange={e => onUpdateSettings({ upiId: e.target.value })}
                placeholder="name@upi"
              />
            </label>
          ) : (
            <label style={{ fontSize: 13, color: "#374151", display: "block", marginTop: 10 }}>
              Bank Name / Account Label
              <input
                style={inputStyle}
                value={settings.bankHint}
                onChange={e => onUpdateSettings({ bankHint: e.target.value })}
                placeholder="Do not enter PIN/password"
              />
            </label>
          )}
          <p style={{ fontSize: 11.5, color: "#6B7280", marginTop: 10 }}>
            Stored locally as draft preference until live payout verification opens.
          </p>
        </div>
      )}

      {view === "history" && (
        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <span>Pause watch history</span>
            <Toggle checked={settings.watchHistoryPaused} label="Pause watch history" onChange={v => onUpdateSettings({ watchHistoryPaused: v })} />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <span>Pause search history</span>
            <Toggle checked={settings.searchHistoryPaused} label="Pause search history" onChange={v => onUpdateSettings({ searchHistoryPaused: v })} />
          </div>
          <button
            type="button"
            style={{ ...primaryBtn, background: "#FEE2E2", color: "#B91C1C" }}
            onClick={() => {
              onClearWatchHistory();
              setStatusMsg("Watch history cleared.");
            }}
          >
            Clear watch history ({historyCount})
          </button>
          {statusMsg && <p style={{ marginTop: 10, fontSize: 13, color: "#5B21B6" }}>{statusMsg}</p>}
        </div>
      )}

      {view === "data" && (
        <div style={cardStyle}>
          <div style={{ fontSize: 13.5, color: "#374151", lineHeight: 1.6 }}>
            <div><strong>Account:</strong> {userEmail ? maskEmail(userEmail) : "Not logged in"}</div>
            <div><strong>Watch history entries:</strong> {historyCount}</div>
            <div><strong>Recovery status:</strong> {userEmail ? "Email verified/linked" : "Sign in to enable"}</div>
          </div>
          <button type="button" style={{ ...primaryBtn, marginTop: 14 }} onClick={downloadMyData}>
            Download my data (.json)
          </button>
          {statusMsg && <p style={{ marginTop: 10, fontSize: 13, color: "#5B21B6" }}>{statusMsg}</p>}
        </div>
      )}

      {view === "likeness" && (
        <div style={cardStyle}>
          <p style={{ margin: "0 0 10px", fontSize: 13, color: "#374151" }}>
            Report unauthorized AI face-swap clones or re-uploads of your videos.
          </p>
          <input
            style={inputStyle}
            placeholder="Video link or title"
            value={likenessUrl}
            onChange={e => setLikenessUrl(e.target.value)}
          />
          <textarea
            style={{ ...inputStyle, minHeight: 80 }}
            placeholder="Describe the issue..."
            value={likenessNote}
            onChange={e => setLikenessNote(e.target.value)}
          />
          <button
            type="button"
            style={{ ...primaryBtn, marginTop: 12 }}
            onClick={() => {
              setLikenessMsg("For review, please also submit via Send feedback so our team receives it directly.");
            }}
          >
            Continue to report
          </button>
          {likenessMsg && <p style={{ marginTop: 8, fontSize: 12.5, color: "#fbbf24" }}>{likenessMsg}</p>}
        </div>
      )}

      {view === "privacy" && (
        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <span>Keep all my liked videos private</span>
            <Toggle checked={settings.privacyLikedPrivate} label="Liked videos private" onChange={v => onUpdateSettings({ privacyLikedPrivate: v })} />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Keep all my subscriptions private</span>
            <Toggle checked={settings.privacySubsPrivate} label="Subscriptions private" onChange={v => onUpdateSettings({ privacySubsPrivate: v })} />
          </div>
        </div>
      )}

      {view === "connected" && (
        <div style={cardStyle}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>Google Account</div>
          <div style={{ fontSize: 13, color: "#6B7280" }}>
            Signed in as: {userEmail ? maskEmail(userEmail) : "Not connected"}
          </div>
        </div>
      )}

      {view === "experimental" && (
        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>Try beta MIVO features</div>
              <div style={{ fontSize: 12.5, color: "#6B7280" }}>Early access to upcoming creator &amp; player tools.</div>
            </div>
            <Toggle checked={settings.experimentalFeatures} label="Beta features" onChange={v => onUpdateSettings({ experimentalFeatures: v })} />
          </div>
        </div>
      )}

      {view === "quality" && (
        <div style={cardStyle}>
          {([
            { id: "auto", label: "Auto (recommended)" },
            { id: "higher", label: "Higher picture quality" },
            { id: "data_saver", label: "Data saver" }
          ] as { id: QualityPref; label: string }[]).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onUpdateSettings({ qualityPref: opt.id })}
              style={{
                display: "flex",
                justifyContent: "space-between",
                width: "100%",
                padding: "12px 10px",
                background: settings.qualityPref === opt.id ? "#EDE9FE" : "none",
                border: "1px solid #E9D5FF",
                borderRadius: 10,
                color: "#0F0F0F",
                marginBottom: 8,
                cursor: "pointer"
              }}
            >
              <span>{opt.label}</span>
              <span>{settings.qualityPref === opt.id ? "✓" : ""}</span>
            </button>
          ))}
        </div>
      )}

      {view === "playback" && (
        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <span>Autoplay next video</span>
            <Toggle checked={settings.autoplayNext} label="Autoplay next" onChange={v => onUpdateSettings({ autoplayNext: v })} />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Mute inline feed previews</span>
            <Toggle checked={settings.inlineMute} label="Mute inline feed previews" onChange={v => onUpdateSettings({ inlineMute: v })} />
          </div>
        </div>
      )}

      {view === "captions" && (
        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <span>Enable captions by default</span>
            <Toggle checked={settings.captionsEnabled} label="Captions" onChange={v => onUpdateSettings({ captionsEnabled: v })} />
          </div>
          <label style={{ fontSize: 13, color: "#6B7280", display: "block" }}>
            Caption text size
            <select
              style={inputStyle}
              value={settings.captionsSize}
              onChange={e => onUpdateSettings({ captionsSize: e.target.value as CaptionSize })}
            >
              <option value="small">Small</option>
              <option value="medium">Medium</option>
              <option value="large">Large</option>
            </select>
          </label>
        </div>
      )}

      {view === "datasaving" && (
        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontWeight: 700 }}>Data saving mode</div>
              <div style={{ fontSize: 12.5, color: "#6B7280" }}>Reduce quality &amp; limit downloads on mobile data.</div>
            </div>
            <Toggle checked={settings.dataSaving} label="Data saving mode" onChange={v => onUpdateSettings({ dataSaving: v })} />
          </div>
        </div>
      )}

      {view === "downloads" && (
        <div style={cardStyle}>
          <p style={{ margin: "0 0 12px", fontSize: 13.5, color: "#374151" }}>
            Manage cached offline assets stored on this device.
          </p>
          <button type="button" style={{ ...primaryBtn, background: "#FEE2E2", color: "#B91C1C" }} onClick={clearOfflineCache}>
            Clear offline cache
          </button>
          {statusMsg && <p style={{ marginTop: 10, fontSize: 13, color: "#5B21B6" }}>{statusMsg}</p>}
        </div>
      )}

      {view === "livechat" && (
        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Show live chat on streams &amp; premieres</span>
            <Toggle checked={settings.liveChatEnabled} label="Live chat" onChange={v => onUpdateSettings({ liveChatEnabled: v })} />
          </div>
        </div>
      )}

      {view === "accessibility" && (
        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Accessibility player controls</span>
            <Toggle checked={settings.accessibilityControls} label="Accessibility controls" onChange={v => onUpdateSettings({ accessibilityControls: v })} />
          </div>
        </div>
      )}

      {view === "tv" && (
        <div style={cardStyle}>
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6, color: "#374151" }}>
            To watch MIVO on your TV, open your browser&apos;s Cast / Screen Mirroring menu and select your smart TV or Chromecast device on the same Wi-Fi network.
          </p>
        </div>
      )}

      {view === "help" && (
        <div style={cardStyle}>
          <h3 style={{ margin: "0 0 8px", fontSize: 15, color: "#4C1D95" }}>Account Recovery &amp; Login</h3>
          <p style={{ margin: "0 0 12px", fontSize: 13, color: "#374151", lineHeight: 1.55 }}>
            Use &ldquo;Account &amp; Recovery&rdquo; or &ldquo;Forgot password&rdquo; on the Login screen to receive a reset link via email.
          </p>
          <h3 style={{ margin: "0 0 8px", fontSize: 15, color: "#4C1D95" }}>Monetization Rules</h3>
          <p style={{ margin: "0 0 12px", fontSize: 13, color: "#374151", lineHeight: 1.55 }}>
            Shorts unlock at 500 Subs + 5,000 Shorts Views; Long Videos unlock at 1,000 Subs + 3,000 Watch Hours.
          </p>
          <button type="button" style={primaryBtn} onClick={onOpenTerms}>
            Open full Monetization &amp; Rules
          </button>
        </div>
      )}

      {view === "feedback" && (
        <form style={cardStyle} onSubmit={submitFeedback}>
          <label style={{ fontSize: 13, color: "#374151", display: "block" }}>
            Describe your feedback or issue
            <textarea
              style={{ ...inputStyle, minHeight: 110, resize: "vertical" }}
              value={fbText}
              onChange={e => setFbText(e.target.value)}
              placeholder="Write your message here..."
              maxLength={2000}
            />
          </label>
          <div style={{ marginTop: 10 }}>
            <input
              ref={fbFileRef}
              type="file"
              accept="image/*"
              onChange={e => setFbFile(e.target.files?.[0] || null)}
              style={{ fontSize: 12.5, color: "#6B7280" }}
            />
          </div>
          <button type="submit" disabled={fbBusy} style={{ ...primaryBtn, marginTop: 14, opacity: fbBusy ? 0.65 : 1 }}>
            {fbBusy ? "Sending..." : "Send feedback"}
          </button>
          {fbMsg && (
            <p style={{ marginTop: 10, fontSize: 13, color: fbMsg.toLowerCase().includes("error") ? "#B91C1C" : "#5B21B6" }}>
              {fbMsg}
            </p>
          )}
        </form>
      )}

      {view === "about" && (
        <div style={cardStyle}>
          <div style={{ fontSize: 20, fontWeight: 800, color: "#a78bfa" }}>MIVO</div>
          <div style={{ fontSize: 13, color: "#6B7280", marginTop: 4 }}>App Version: 1.0.0</div>
          <p style={{ fontSize: 13, color: "#374151", lineHeight: 1.6, marginTop: 12 }}>
            Watch, create, and discover videos and Shorts on MIVO.
          </p>
          <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #E9D5FF", fontSize: 13.5, color: "#4C1D95" }}>
            🇮🇳 Founded &amp; Created by <strong>Dipchend</strong>
          </div>
          <button
            type="button"
            style={{ ...primaryBtn, background: "#F3E8FF", color: "#4C1D95", border: "1px solid #DDD6FE", marginTop: 14 }}
            onClick={() => (onOpenPrivacy ? onOpenPrivacy() : onOpenTerms())}
          >
            Privacy &amp; Terms of Service
          </button>
        </div>
      )}
    </section>
  );
}
