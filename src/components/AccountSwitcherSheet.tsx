import { useEffect } from "react";
import type { SavedAccount } from "../lib/settingsStore";

type Props = {
  activeUser: {
    id: string;
    email: string;
    name: string;
    avatarUrl?: string;
    color: string;
  } | null;
  savedAccounts: SavedAccount[];
  switchingId?: string | null;
  incognitoMode: boolean;
  restrictedMode: boolean;
  onAddAccount: () => void;
  onToggleChildMode: () => void;
  onManageAccounts: () => void;
  onToggleIncognito: () => void;
  onSelectSavedAccount: (acc: SavedAccount) => void;
  onClose: () => void;
};

function cleanInitial(name: string): string {
  const s = (name || "").trim().replace(/^@+/, "");
  return s ? s.charAt(0).toUpperCase() : "U";
}

export default function AccountSwitcherSheet({
  activeUser,
  savedAccounts,
  switchingId = null,
  incognitoMode,
  restrictedMode,
  onAddAccount,
  onToggleChildMode,
  onManageAccounts,
  onToggleIncognito,
  onSelectSavedAccount,
  onClose
}: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const secondary = savedAccounts.filter(
    a => !activeUser || (a.id !== activeUser.id && a.email !== activeUser.email)
  );

  return (
    <div className="sheet-backdrop" onClick={onClose} style={{ zIndex: 96 }}>
      <div className="yt-sheet" onClick={e => e.stopPropagation()} role="dialog" aria-label="Switch accounts">
        <div className="sheet-handle" />
        <div
          className="yt-sheet-header"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 18px 12px" }}
        >
          <span style={{ fontSize: 17, fontWeight: 700, color: "#0F0F0F" }}>Switch accounts</span>
          <button
            type="button"
            aria-label="Close switch accounts"
            onClick={onClose}
            style={{ background: "none", border: 0, color: "#0F0F0F", fontSize: 18, cursor: "pointer" }}
          >
            ✕
          </button>
        </div>

        {/* Active account */}
        {activeUser && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              padding: "10px 18px",
              background: "rgba(139, 92, 246, 0.12)",
              borderTop: "1px solid #EDE9FE",
              borderBottom: "1px solid #EDE9FE"
            }}
          >
            {activeUser.avatarUrl ? (
              <img
                src={activeUser.avatarUrl}
                alt={activeUser.name}
                referrerPolicy="no-referrer"
                style={{ width: 42, height: 42, borderRadius: "50%", objectFit: "cover", flex: "none" }}
              />
            ) : (
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: "50%",
                  background: activeUser.color,
                  color: "#fff",
                  display: "grid",
                  placeItems: "center",
                  fontWeight: 700,
                  fontSize: 17,
                  flex: "none"
                }}
              >
                {cleanInitial(activeUser.name)}
              </div>
            )}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: "#0F0F0F", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {activeUser.name}
              </div>
              <div style={{ fontSize: 12, color: "#6B7280", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {activeUser.email}
              </div>
            </div>
            <span style={{ color: "#6D28D9", fontSize: 18, fontWeight: 800 }}>✓</span>
          </div>
        )}

        {/* Secondary saved accounts */}
        {secondary.map(acc => {
          const isSwitching = switchingId === acc.id;
          return (
            <button
              key={acc.id}
              type="button"
              className="yt-sheet-row"
              disabled={Boolean(switchingId)}
              onClick={() => onSelectSavedAccount(acc)}
              style={{ opacity: switchingId && !isSwitching ? 0.55 : 1 }}
            >
              <span className="yt-sheet-ico">
                {acc.avatarUrl ? (
                  <img
                    src={acc.avatarUrl}
                    alt={acc.name}
                    referrerPolicy="no-referrer"
                    style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover" }}
                  />
                ) : (
                  <span
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: "50%",
                      background: "#DDD6FE",
                      color: "#4C1D95",
                      display: "inline-grid",
                      placeItems: "center",
                      fontSize: 14,
                      fontWeight: 700
                    }}
                  >
                    {cleanInitial(acc.name)}
                  </span>
                )}
              </span>
              <span className="yt-sheet-label" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                <span style={{ fontWeight: 600 }}>{acc.name}</span>
                <span style={{ fontSize: 12, color: "#6B7280" }}>{acc.email}</span>
              </span>
              {isSwitching && (
                <span className="yt-sheet-val" style={{ color: "#6D28D9", fontWeight: 600 }}>
                  Switching...
                </span>
              )}
            </button>
          );
        })}

        <div style={{ height: 1, background: "#EDE9FE", margin: "6px 0" }} />

        <button type="button" className="yt-sheet-row" onClick={onAddAccount}>
          <span className="yt-sheet-ico">
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </span>
          <span className="yt-sheet-label">Add account</span>
        </button>

        <button type="button" className="yt-sheet-row" onClick={onToggleChildMode}>
          <span className="yt-sheet-ico">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
          </span>
          <span className="yt-sheet-label">Add a child account (Restricted mode)</span>
          <span className="yt-sheet-val">{restrictedMode ? "On" : "Off"}</span>
        </button>

        <button type="button" className="yt-sheet-row" onClick={onManageAccounts}>
          <span className="yt-sheet-ico">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
            </svg>
          </span>
          <span className="yt-sheet-label">Manage accounts</span>
        </button>

        <button type="button" className="yt-sheet-row" onClick={onToggleIncognito}>
          <span className="yt-sheet-ico">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 11h18M5 11l2-6h10l2 6" />
              <circle cx="8" cy="16" r="2.5" />
              <circle cx="16" cy="16" r="2.5" />
              <path d="M10.5 16h3" />
            </svg>
          </span>
          <span className="yt-sheet-label">
            {incognitoMode ? "Turn off Incognito" : "Turn on Incognito"}
          </span>
          <span className="yt-sheet-val">{incognitoMode ? "On" : ""}</span>
        </button>
      </div>
    </div>
  );
}
