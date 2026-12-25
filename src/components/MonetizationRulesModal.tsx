import React, { useEffect } from "react";

type Props = {
  onCheckProgress: () => void;
  onClose: () => void;
};

export default function MonetizationRulesModal({
  onCheckProgress,
  onClose
}: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const cardStyle: React.CSSProperties = {
    background: "#FFFFFF",
    border: "1px solid #E9D5FF",
    borderRadius: 12,
    padding: 14,
    marginBottom: 12
  };

  const h3Style: React.CSSProperties = {
    margin: "0 0 8px",
    fontSize: 14.5,
    fontWeight: 700,
    color: "#4C1D95",
    display: "flex",
    alignItems: "center",
    gap: 8
  };

  const pStyle: React.CSSProperties = {
    margin: 0,
    fontSize: 13,
    lineHeight: 1.55,
    color: "#374151"
  };

  return (
    <div
      className="sheet-backdrop"
      onClick={onClose}
      style={{ zIndex: 96 }}
    >
      <div
        className="analytics-modal"
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-label="Monetization & Rules"
      >
        <div className="sheet-handle" />
        <div className="an-header">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="an-title">💰 Monetization &amp; Rules</div>
            <div className="an-subtitle">MIVO Creator Milestones &amp; Community Guidelines</div>
          </div>
          <button
            type="button"
            className="topicon"
            onClick={onClose}
            aria-label="Close monetization and rules"
          >
            ✕
          </button>
        </div>

        {/* 1) Content Policy */}
        <section style={cardStyle}>
          <h3 style={h3Style}>
            <span>🎬</span>
            <span>Content Policy (Original &amp; AI Videos)</span>
          </h3>
          <p style={pStyle}>
            Both <strong>100% Original videos</strong> and{" "}
            <strong>High-Quality AI-generated videos</strong> (engaging stories,
            animations, voiceovers) are completely allowed and eligible for
            monetization on MIVO.
          </p>
        </section>

        {/* 2) Two-Track Monetization Milestones */}
        <section style={cardStyle}>
          <h3 style={h3Style}>
            <span>📊</span>
            <span>Two-Track Monetization Milestones</span>
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div
              style={{
                background: "#F5F3FF",
                border: "1px solid #C4B5FD",
                borderRadius: 10,
                padding: "10px 12px"
              }}
            >
              <div style={{ fontSize: 13.5, fontWeight: 700, color: "#0F0F0F" }}>
                ⚡ Shorts Track
              </div>
              <div style={{ fontSize: 12.5, color: "#6D28D9", marginTop: 2 }}>
                Unlock Shorts Monetization at <strong>500 Subscribers</strong> +{" "}
                <strong>5,000 Shorts Views</strong>.
              </div>
            </div>

            <div
              style={{
                background: "#F5F3FF",
                border: "1px solid #C4B5FD",
                borderRadius: 10,
                padding: "10px 12px"
              }}
            >
              <div style={{ fontSize: 13.5, fontWeight: 700, color: "#0F0F0F" }}>
                🎥 Long Video Track
              </div>
              <div style={{ fontSize: 12.5, color: "#6D28D9", marginTop: 2 }}>
                Unlock Long-Video Monetization at <strong>1,000 Subscribers</strong> +{" "}
                <strong>3,000 Watch Hours</strong>.
              </div>
            </div>
          </div>
        </section>

        {/* 3) Creator Milestones & Benefits */}
        <section style={cardStyle}>
          <h3 style={h3Style}>
            <span>🏆</span>
            <span>Creator Milestones &amp; Benefits</span>
          </h3>
          <ul
            style={{
              margin: 0,
              paddingLeft: 18,
              fontSize: 13,
              lineHeight: 1.65,
              color: "#374151",
              display: "flex",
              flexDirection: "column",
              gap: 6
            }}
          >
            <li>
              <strong style={{ color: "#0F0F0F" }}>All Creators:</strong>{" "}
              Creator Analytics &amp; Community Posts unlocked right away.
            </li>
            <li>
              <strong style={{ color: "#0F0F0F" }}>500 Subscribers + 5,000 Views:</strong>{" "}
              Shorts Monetization + Verified Founding Creator Badge eligible.
            </li>
            <li>
              <strong style={{ color: "#0F0F0F" }}>1,000 Subscribers + 3,000 Watch Hours:</strong>{" "}
              Full Long-Video Ad Revenue Share &amp; Priority Home Feed Boost.
            </li>
          </ul>
        </section>

        {/* 4) Strictly Prohibited Content */}
        <section
          style={{
            ...cardStyle,
            background: "#FEF2F2",
            borderColor: "#FECACA"
          }}
        >
          <h3 style={{ ...h3Style, color: "#B91C1C" }}>
            <span>🚫</span>
            <span>Strictly Prohibited Content</span>
          </h3>
          <p style={{ ...pStyle, color: "#fde2e2" }}>
            Any content against the <strong>government, law, or national security</strong>;{" "}
            <strong>hate speech, violence, adult/nudity content, misleading spam</strong>,
            or <strong>re-uploading another creator&apos;s video without permission</strong>{" "}
            is strictly prohibited.
          </p>
        </section>

        <button
          type="button"
          onClick={onCheckProgress}
          style={{
            width: "100%",
            background: "linear-gradient(90deg, #7c3aed, #8b5cf6)",
            color: "#fff",
            border: 0,
            borderRadius: 24,
            padding: "12px 18px",
            fontSize: 14.5,
            fontWeight: 700,
            cursor: "pointer",
            marginTop: 4
          }}
        >
          Check My Progress →
        </button>

        {/* About MIVO / Founder */}
        <footer
          style={{
            marginTop: 14,
            paddingTop: 12,
            borderTop: "1px solid #E9D5FF",
            textAlign: "center",
            fontSize: 12.5,
            color: "#6B7280",
            lineHeight: 1.5
          }}
        >
          🇮🇳 About MIVO — Founded &amp; Created by{" "}
          <strong style={{ color: "#4C1D95" }}>Dipchend</strong>
        </footer>
      </div>
    </div>
  );
}
