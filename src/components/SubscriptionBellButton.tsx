import React, { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

export type NotifyMode = "all" | "personalized" | "none";

const storageKeyOf = (userId: string | null) =>
  `mivo_sub_notify_${userId || "anon"}`;

function readLocalMap(userId: string | null): Record<string, NotifyMode> {
  try {
    const raw = localStorage.getItem(storageKeyOf(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function getLocalNotifyMode(
  userId: string | null,
  channelId: string
): NotifyMode {
  const m = readLocalMap(userId)[channelId];
  return m === "all" || m === "personalized" || m === "none"
    ? m
    : "personalized";
}

function setLocalNotifyMode(
  userId: string | null,
  channelId: string,
  mode: NotifyMode
) {
  try {
    const map = readLocalMap(userId);
    map[channelId] = mode;
    localStorage.setItem(storageKeyOf(userId), JSON.stringify(map));
  } catch {}
}

export async function fetchSubscriptionNotifyMode(
  userId: string | null,
  channelId: string
): Promise<NotifyMode> {
  const fallback = getLocalNotifyMode(userId, channelId);
  if (!supabase || !userId || !channelId) return fallback;
  try {
    const { data, error } = await supabase
      .from("subscriptions")
      .select("notify_mode")
      .eq("user_id", userId)
      .eq("channel_id", channelId)
      .maybeSingle();
    if (error || !data) return fallback;
    const mode = (data as { notify_mode?: string }).notify_mode;
    if (mode === "all" || mode === "personalized" || mode === "none") {
      setLocalNotifyMode(userId, channelId, mode);
      return mode;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export async function persistSubscriptionNotifyMode(
  userId: string | null,
  channelId: string,
  mode: NotifyMode
): Promise<void> {
  setLocalNotifyMode(userId, channelId, mode);
  if (!supabase || !userId || !channelId) return;
  try {
    await supabase
      .from("subscriptions")
      .update({ notify_mode: mode })
      .eq("user_id", userId)
      .eq("channel_id", channelId);
  } catch {
    // Graceful fallback: localStorage keeps preference if column does not exist yet
  }
}

export function BellIcon({
  mode,
  size = 16
}: {
  mode: NotifyMode;
  size?: number;
}) {
  if (mode === "all") {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
        <path d="M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22zm6.36-6A1.5 1.5 0 0 1 18 15V10a6 6 0 0 0-4.5-5.8V3.5a1.5 1.5 0 0 0-3 0v.7A6 6 0 0 0 6 10v5a1.5 1.5 0 0 1-.36 1L4 18v1h16v-1l-1.64-2z" />
        <path d="M5.2 5.2L3.8 3.8A9.9 9.9 0 0 0 1 10h2a7.9 7.9 0 0 1 2.2-4.8zm13.6 0A7.9 7.9 0 0 1 21 10h2a9.9 9.9 0 0 0-2.8-6.2l-1.4 1.4z" />
      </svg>
    );
  }
  if (mode === "none") {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        <path d="M18.63 13A17.89 17.89 0 0 1 18 8" />
        <path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14" />
        <path d="M18 8a6 6 0 0 0-9.33-5" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

type Props = {
  subscribed: boolean;
  channelId: string;
  channelName?: string;
  userId: string | null;
  className: string;
  onToggleSubscribe: () => void;
};

export default function SubscriptionBellButton({
  subscribed,
  channelId,
  channelName,
  userId,
  className,
  onToggleSubscribe
}: Props) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<NotifyMode>(() =>
    getLocalNotifyMode(userId, channelId)
  );

  useEffect(() => {
    if (!subscribed) {
      setOpen(false);
      return;
    }
    let cancelled = false;
    fetchSubscriptionNotifyMode(userId, channelId).then(next => {
      if (!cancelled) setMode(next);
    });
    return () => {
      cancelled = true;
    };
  }, [subscribed, userId, channelId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const handleSelectMode = async (next: NotifyMode) => {
    setMode(next);
    setOpen(false);
    await persistSubscriptionNotifyMode(userId, channelId, next);
  };

  const handleUnsubscribe = () => {
    setOpen(false);
    onToggleSubscribe();
  };

  const handleButtonClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!subscribed) {
      onToggleSubscribe();
    } else {
      setOpen(true);
    }
  };

  return (
    <>
      <button
        type="button"
        className={`${className}${subscribed ? " is-sub" : ""}`}
        onClick={handleButtonClick}
        aria-label={subscribed ? "Subscription notification settings" : "Subscribe"}
        style={
          subscribed
            ? {
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6
              }
            : undefined
        }
      >
        {subscribed ? (
          <>
            <BellIcon mode={mode} size={15} />
            <span>Subscribed</span>
            <svg
              viewBox="0 0 24 24"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </>
        ) : (
          "Subscribe"
        )}
      </button>

      {open && (
        <div
          className="sheet-backdrop"
          style={{ zIndex: 98 }}
          onClick={e => {
            e.stopPropagation();
            setOpen(false);
          }}
        >
          <div className="yt-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div
              className="yt-sheet-header"
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "6px 18px 10px"
              }}
            >
              <span style={{ fontSize: 16, fontWeight: 700, color: "#fff" }}>
                Notifications{channelName ? ` · ${channelName}` : ""}
              </span>
              <button
                type="button"
                aria-label="Close notifications menu"
                onClick={() => setOpen(false)}
                style={{
                  background: "none",
                  border: 0,
                  color: "#fff",
                  fontSize: 18,
                  cursor: "pointer"
                }}
              >
                ✕
              </button>
            </div>

            <button
              type="button"
              className="yt-sheet-row"
              onClick={() => handleSelectMode("all")}
            >
              <span className="yt-sheet-ico">
                <BellIcon mode="all" size={20} />
              </span>
              <span className="yt-sheet-label">All</span>
              <span className="yt-sheet-val">{mode === "all" ? "✓" : ""}</span>
            </button>

            <button
              type="button"
              className="yt-sheet-row"
              onClick={() => handleSelectMode("personalized")}
            >
              <span className="yt-sheet-ico">
                <BellIcon mode="personalized" size={20} />
              </span>
              <span className="yt-sheet-label">Personalized</span>
              <span className="yt-sheet-val">
                {mode === "personalized" ? "✓" : ""}
              </span>
            </button>

            <button
              type="button"
              className="yt-sheet-row"
              onClick={() => handleSelectMode("none")}
            >
              <span className="yt-sheet-ico">
                <BellIcon mode="none" size={20} />
              </span>
              <span className="yt-sheet-label">None</span>
              <span className="yt-sheet-val">{mode === "none" ? "✓" : ""}</span>
            </button>

            <button
              type="button"
              className="yt-sheet-row"
              onClick={handleUnsubscribe}
            >
              <span className="yt-sheet-ico" style={{ color: "#f87171" }}>
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="8.5" cy="7" r="4" />
                  <line x1="23" y1="11" x2="17" y2="11" />
                </svg>
              </span>
              <span className="yt-sheet-label" style={{ color: "#fca5a5" }}>
                Unsubscribe
              </span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
