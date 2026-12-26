import React, { useEffect, useRef, useState } from "react";

type Props = {
  userId: string | null;
  subscribers: number;
  publicViews: number;
  fmt: (n: number) => string;
  onClose: () => void;
  closeInfoRef?: React.MutableRefObject<(() => boolean) | null>;
  missingThumbCount?: number;
  onBackfillThumbnails?: (
    onProgress: (done: number, total: number, healed: number) => void
  ) => Promise<{ total: number; healed: number; failed: number }>;
};

const SUB_GOAL = 100;
const VIEW_GOAL = 1000;

type EarnCard = {
  id: string;
  title: string;
  subtitle: string;
  detail: string;
  howItWorks: string[];
  note: string;
  icon: React.ReactNode;
};

const EARN_CARDS: EarnCard[] = [
  {
    id: "watch_ads",
    title: "Watch Page Ads",
    subtitle: "Earn from ads displayed on your long-form videos.",
    detail:
      "Once approved into the MIVO Creator Partner Program, eligible ads can run on your public long-form videos so you earn a share of ad revenue.",
    howItWorks: [
      "Publish original, policy-compliant public long-form videos (16:9).",
      "Eligible ads appear before, during, or beside your Watch Page videos.",
      "Revenue share accrues inside your MIVO Studio earnings summary once payouts launch."
    ],
    note: "Ad monetization is currently in preview and unlocks once your channel hits eligibility.",
    icon: (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="4" width="20" height="16" rx="3" />
        <polygon points="10 9 15 12 10 15 10 9" fill="currentColor" stroke="none" />
      </svg>
    )
  },
  {
    id: "shorts_ads",
    title: "Shorts Feed Ads",
    subtitle: "Earn from views and ads between videos in the Shorts feed.",
    detail:
      "Share in revenue generated from ads viewed between Shorts in the vertical feed based on your eligible Shorts views.",
    howItWorks: [
      "Share engaging vertical Shorts (9:16) that keep viewers watching.",
      "Revenue from ads shown between Shorts is pooled across eligible creators.",
      "Your monthly share scales with your portion of engaged public Shorts views."
    ],
    note: "Shorts revenue sharing rolls out automatically once your Partner application is approved.",
    icon: (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
      </svg>
    )
  },
  {
    id: "fan_support",
    title: "Fan Support & Super Thanks",
    subtitle: "Let your fans support you directly with tips on your videos.",
    detail:
      "Give loyal viewers a way to send appreciation tips and highlighted Super Thanks comments on your best videos and Shorts.",
    howItWorks: [
      "Viewers tap the Support / Thanks option below your video or Short.",
      "Supporters post a highlighted comment that stands out in your comment section.",
      "Direct creator tips help fund better equipment and more frequent uploads."
    ],
    note: "Super Thanks & direct tipping will be enabled when Partner payouts go live.",
    icon: (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z" />
      </svg>
    )
  }
];

export default function MonetizationDashboard({
  userId,
  subscribers,
  publicViews,
  fmt,
  onClose,
  closeInfoRef,
  missingThumbCount = 0,
  onBackfillThumbnails
}: Props) {
  const storageKey = userId ? `mivo_partner_app_${userId}` : "";
  const [selectedCard, setSelectedCard] = useState<EarnCard | null>(null);
  const [backfillBusy, setBackfillBusy] = useState(false);
  const [backfillStatus, setBackfillStatus] = useState("");
  const selectedCardRef = useRef<EarnCard | null>(null);
  selectedCardRef.current = selectedCard;

  const runThumbBackfill = async () => {
    if (!onBackfillThumbnails || backfillBusy) return;
    setBackfillBusy(true);
    setBackfillStatus("Scanning videos...");
    try {
      const res = await onBackfillThumbnails((done, total, healed) => {
        setBackfillStatus(
          total === 0
            ? "All thumbnails are up to date."
            : `Generating ${done}/${total}... (${healed} saved)`
        );
      });
      if (res.total === 0) {
        setBackfillStatus("All your videos already have thumbnails.");
      } else if (res.failed === 0) {
        setBackfillStatus(`✓ Saved ${res.healed} permanent thumbnail${res.healed === 1 ? "" : "s"} (<40 KB JPEG).`);
      } else {
        setBackfillStatus(`Saved ${res.healed}/${res.total} thumbnails (${res.failed} could not be saved).`);
      }
    } catch {
      setBackfillStatus("Could not generate thumbnails right now.");
    } finally {
      setBackfillBusy(false);
    }
  };

  const openInfoModal = (card: EarnCard) => {
    setSelectedCard(card);
    try {
      window.history.pushState({ ...(window.history.state || {}), mivoNav: "earnInfo" }, "");
    } catch {}
  };

  const closeInfoModal = () => {
    if (typeof window !== "undefined" && window.history.state?.mivoNav === "earnInfo") {
      window.history.back();
    } else {
      setSelectedCard(null);
    }
  };

  useEffect(() => {
    if (!closeInfoRef) return;
    closeInfoRef.current = () => {
      if (selectedCardRef.current) {
        setSelectedCard(null);
        return true;
      }
      return false;
    };
    return () => {
      closeInfoRef.current = null;
    };
  }, [closeInfoRef]);

  const [submitted, setSubmitted] = useState<boolean>(() => {
    if (!storageKey) return false;
    try {
      return localStorage.getItem(storageKey) === "submitted";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!storageKey) {
      setSubmitted(false);
      return;
    }
    try {
      setSubmitted(localStorage.getItem(storageKey) === "submitted");
    } catch {
      setSubmitted(false);
    }
  }, [storageKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selectedCardRef.current) {
          closeInfoModal();
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose, selectedCard]);

  const safeSubs = Math.max(0, Math.floor(subscribers || 0));
  const safeViews = Math.max(0, Math.floor(publicViews || 0));
  const subPct = Math.min(100, Math.round((safeSubs / SUB_GOAL) * 100));
  const viewPct = Math.min(100, Math.round((safeViews / VIEW_GOAL) * 100));
  const subsDone = safeSubs >= SUB_GOAL;
  const viewsDone = safeViews >= VIEW_GOAL;
  const isEligible = subsDone && viewsDone;

  const handleApply = () => {
    if (!isEligible || submitted) return;
    setSubmitted(true);
    if (storageKey) {
      try {
        localStorage.setItem(storageKey, "submitted");
      } catch {}
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Earn on MIVO"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 96,
        background: "#FFFFFF",
        color: "#0F0F0F",
        overflowY: "auto",
        WebkitOverflowScrolling: "touch"
      }}
    >
      {/* Sticky Top Header */}
      <header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 10,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "calc(10px + env(safe-area-inset-top, 0px)) 14px 10px",
          background: "rgba(250, 248, 255, 0.96)",
          backdropFilter: "blur(10px)",
          borderBottom: "1px solid #EDE9FE"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            style={{
              width: 36,
              height: 36,
              borderRadius: "50%",
              background: "#F3E8FF",
              border: "1px solid #E9D5FF",
              color: "#0F0F0F",
              display: "grid",
              placeItems: "center",
              cursor: "pointer"
            }}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 16, fontWeight: 800, color: "#0F0F0F" }}>MIVO Studio</span>
            <span
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                color: "#5B21B6",
                background: "#EDE9FE",
                border: "1px solid rgba(124, 58, 237, 0.45)",
                padding: "2px 8px",
                borderRadius: 999
              }}
            >
              Earn
            </span>
          </div>
        </div>
      </header>

      <div
        style={{
          maxWidth: 640,
          margin: "0 auto",
          padding: "20px 16px calc(36px + env(safe-area-inset-bottom, 0px))"
        }}
      >
        {/* Header Section */}
        <section
          style={{
            background: "linear-gradient(135deg, #EDE9FE 0%, #F5F3FF 60%, #FFFFFF 100%)",
            border: "1px solid rgba(124,58,237,0.38)",
            borderRadius: 18,
            padding: "22px 18px",
            marginBottom: 20
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: "#7C3AED",
              color: "#fff",
              display: "grid",
              placeItems: "center",
              marginBottom: 12,
              boxShadow: "0 8px 20px rgba(124, 58, 237, 0.18)"
            }}
          >
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M9 8h6M9 11h6M13 8a3 3 0 0 1 0 6H9l5 4" />
            </svg>
          </div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: "#0F0F0F", letterSpacing: "-0.02em" }}>
            Earn on MIVO
          </h1>
          <p style={{ margin: "6px 0 0", fontSize: 13.5, lineHeight: 1.5, color: "#374151" }}>
            Turn your passion into income with the MIVO Creator Partner Program
          </p>
        </section>

        {/* Generate Missing Thumbnails (One-Click Backfill) */}
        {onBackfillThumbnails && (
          <section
            style={{
              background: "#FAF8FF",
              border: "1px solid #DDD6FE",
              borderRadius: 14,
              padding: "14px",
              marginBottom: 20,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap"
            }}
          >
            <div style={{ minWidth: 0, flex: "1 1 200px" }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#0F0F0F" }}>
                Thumbnails Optimizer
              </div>
              <div style={{ fontSize: 12, color: "#6B7280", marginTop: 2, lineHeight: 1.4 }}>
                {backfillStatus
                  ? backfillStatus
                  : missingThumbCount > 0
                  ? `${missingThumbCount} uploaded video${missingThumbCount === 1 ? "" : "s"} missing a saved JPEG thumbnail.`
                  : "All your uploaded videos have permanent JPEG thumbnails."}
              </div>
            </div>
            <button
              type="button"
              disabled={backfillBusy}
              onClick={() => void runThumbBackfill()}
              style={{
                flex: "none",
                background: backfillBusy ? "#DDD6FE" : "#6D28D9",
                color: backfillBusy ? "#4C1D95" : "#FFFFFF",
                border: 0,
                borderRadius: 999,
                padding: "8px 14px",
                fontSize: 12.5,
                fontWeight: 700,
                cursor: backfillBusy ? "wait" : "pointer",
                whiteSpace: "nowrap"
              }}
            >
              {backfillBusy ? "Generating..." : "Generate Missing Thumbnails"}
            </button>
          </section>
        )}

        {/* Ways to Earn (Locked Feature Cards) */}
        <section style={{ marginBottom: 22 }}>
          <h2 style={{ margin: "0 0 12px", fontSize: 16, fontWeight: 700, color: "#0F0F0F" }}>
            Ways to Earn
          </h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {EARN_CARDS.map(card => (
              <article
                key={card.id}
                style={{
                  background: "#FFFFFF",
                  border: "1px solid #EDE9FE",
                  borderRadius: 14,
                  padding: "14px"
                }}
              >
                <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                  <div
                    style={{
                      width: 42,
                      height: 42,
                      borderRadius: 12,
                      background: "#F3E8FF",
                      border: "1px solid rgba(124, 58, 237, 0.32)",
                      color: "#5B21B6",
                      display: "grid",
                      placeItems: "center",
                      flex: "none"
                    }}
                  >
                    {card.icon}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                      <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 700, color: "#0F0F0F" }}>
                        {card.title}
                      </h3>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          fontSize: 11,
                          color: "#5B21B6",
                          background: "#F3E8FF",
                          border: "1px solid #DDD6FE",
                          borderRadius: 999,
                          padding: "2px 8px",
                          fontWeight: 600
                        }}
                      >
                        <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="3" y="11" width="18" height="11" rx="2" />
                          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                        </svg>
                        Locked
                      </span>
                    </div>
                    <p style={{ margin: "4px 0 10px", fontSize: 12.8, lineHeight: 1.45, color: "#4B5563" }}>
                      {card.subtitle}
                    </p>
                    <button
                      type="button"
                      onClick={() => openInfoModal(card)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        background: "#F3E8FF",
                        border: "1px solid #C4B5FD",
                        color: "#5B21B6",
                        borderRadius: 999,
                        padding: "5px 12px",
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: "pointer"
                      }}
                    >
                      <span>Learn more</span>
                      <span aria-hidden="true">→</span>
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Eligibility Progress Section */}
        <section
          style={{
            background: "#FFFFFF",
            border: "1px solid #EDE9FE",
            borderRadius: 16,
            padding: "16px",
            marginBottom: 20
          }}
        >
          <h2 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 700, color: "#0F0F0F" }}>
            How do I join?
          </h2>
          <p style={{ margin: "0 0 16px", fontSize: 12.5, color: "#6B7280" }}>
            Reach both milestones below to unlock your Partner Program application.
          </p>

          {/* Subscribers */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 13.5, marginBottom: 6 }}>
              <span style={{ fontWeight: 600, color: "#0F0F0F" }}>Subscribers</span>
              <span style={{ fontWeight: 700, color: subsDone ? "#16A34A" : "#6D28D9" }}>
                {fmt(safeSubs)} / {SUB_GOAL}
              </span>
            </div>
            <div style={{ height: 8, borderRadius: 999, background: "#EDE9FE", overflow: "hidden" }}>
              <div
                style={{
                  width: `${subPct}%`,
                  height: "100%",
                  borderRadius: 999,
                  background: "linear-gradient(90deg, #7C3AED 0%, #3B82F6 100%)",
                  transition: "width 0.35s ease"
                }}
              />
            </div>
          </div>

          {/* Public Views */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 13.5, marginBottom: 6 }}>
              <span style={{ fontWeight: 600, color: "#0F0F0F" }}>Public Views</span>
              <span style={{ fontWeight: 700, color: viewsDone ? "#16A34A" : "#6D28D9" }}>
                {fmt(safeViews)} / 1,000
              </span>
            </div>
            <div style={{ height: 8, borderRadius: 999, background: "#EDE9FE", overflow: "hidden" }}>
              <div
                style={{
                  width: `${viewPct}%`,
                  height: "100%",
                  borderRadius: 999,
                  background: "linear-gradient(90deg, #7C3AED 0%, #3B82F6 100%)",
                  transition: "width 0.35s ease"
                }}
              />
            </div>
          </div>

          {/* Channel Guidelines */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              paddingTop: 12,
              borderTop: "1px solid #EDE9FE",
              fontSize: 13
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span
                aria-hidden="true"
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: "50%",
                  background: "#DCFCE7",
                  border: "1px solid rgba(34, 197, 94, 0.45)",
                  color: "#16A34A",
                  display: "grid",
                  placeItems: "center",
                  flex: "none"
                }}
              >
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 6L9 17l-5-5" />
                </svg>
              </span>
              <span style={{ fontWeight: 600, color: "#0F0F0F" }}>Channel Guidelines</span>
            </div>
            <span style={{ fontSize: 12, fontWeight: 600, color: "#16A34A", textAlign: "right" }}>
              Active • No community strikes
            </span>
          </div>
        </section>

        {/* Action Button & Application Flow */}
        {submitted ? (
          <div
            role="status"
            style={{
              width: "100%",
              padding: "14px 16px",
              borderRadius: 14,
              background: "#DCFCE7",
              border: "1px solid rgba(34, 197, 94, 0.45)",
              color: "#15803D",
              fontSize: 14.5,
              fontWeight: 700,
              textAlign: "center",
              boxSizing: "border-box"
            }}
          >
            ✓ Application Submitted • Under Review
          </div>
        ) : (
          <button
            type="button"
            disabled={!isEligible}
            onClick={handleApply}
            style={{
              width: "100%",
              padding: "14px 18px",
              borderRadius: 14,
              border: 0,
              fontSize: 15,
              fontWeight: 700,
              color: isEligible ? "#fff" : "#6B7280",
              background: isEligible
                ? "linear-gradient(90deg, #7C3AED 0%, #6D28D9 100%)"
                : "#EDE9FE",
              cursor: isEligible ? "pointer" : "not-allowed",
              boxShadow: isEligible ? "0 8px 24px rgba(124, 58, 237, 0.18)" : "none"
            }}
          >
            Apply Now
          </button>
        )}

        {!isEligible && !submitted && (
          <p style={{ margin: "10px 0 0", textAlign: "center", fontSize: 12, color: "#6B7280" }}>
            Reach 100 subscribers and 1,000 public views to unlock &ldquo;Apply Now&rdquo;.
          </p>
        )}
      </div>

      {/* Learn More Info Modal */}
      {selectedCard && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={selectedCard.title}
          onClick={closeInfoModal}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 120,
            background: "rgba(15, 10, 30, 0.56)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 420,
              maxHeight: "88vh",
              overflowY: "auto",
              background: "#FFFFFF",
              color: "#0F0F0F",
              borderRadius: 18,
              border: "1px solid #DDD6FE",
              boxShadow: "0 20px 50px rgba(15, 10, 30, 0.28)",
              padding: "20px 18px"
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    background: "linear-gradient(135deg, #EDE9FE 0%, #F5F3FF 100%)",
                    border: "1px solid rgba(124, 58, 237, 0.35)",
                    color: "#5B21B6",
                    display: "grid",
                    placeItems: "center",
                    flex: "none"
                  }}
                >
                  {selectedCard.icon}
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: "#0F0F0F" }}>
                    {selectedCard.title}
                  </h3>
                  <span style={{ display: "inline-block", marginTop: 3, fontSize: 11, fontWeight: 700, color: "#5B21B6", background: "#F3E8FF", border: "1px solid #DDD6FE", padding: "2px 8px", borderRadius: 999 }}>
                    Partner Program Feature
                  </span>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={closeInfoModal}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: "50%",
                  background: "#F3E8FF",
                  border: 0,
                  color: "#5B21B6",
                  fontSize: 17,
                  cursor: "pointer",
                  display: "grid",
                  placeItems: "center",
                  flex: "none"
                }}
              >
                ✕
              </button>
            </div>

            <p style={{ margin: "14px 0 14px", fontSize: 13.5, lineHeight: 1.55, color: "#374151" }}>
              {selectedCard.detail}
            </p>

            <div
              style={{
                background: "#FAF8FF",
                border: "1px solid #EDE9FE",
                borderRadius: 12,
                padding: "12px 14px",
                marginBottom: 14
              }}
            >
              <div style={{ fontSize: 12.5, fontWeight: 700, color: "#4C1D95", marginBottom: 8 }}>
                How it works
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6, fontSize: 12.8, lineHeight: 1.45, color: "#374151" }}>
                {selectedCard.howItWorks.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div
              style={{
                background: "#FFFFFF",
                border: "1px solid #EDE9FE",
                borderRadius: 12,
                padding: "12px 14px",
                marginBottom: 14
              }}
            >
              <div style={{ fontSize: 12.5, fontWeight: 700, color: "#0F0F0F", marginBottom: 8 }}>
                Your eligibility
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12.8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ color: "#374151" }}>Subscribers ({SUB_GOAL})</span>
                  <strong style={{ color: subsDone ? "#16A34A" : "#6D28D9" }}>
                    {subsDone ? "✓ Done" : `${fmt(safeSubs)} / ${SUB_GOAL}`}
                  </strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ color: "#374151" }}>Public Views (1,000)</span>
                  <strong style={{ color: viewsDone ? "#16A34A" : "#6D28D9" }}>
                    {viewsDone ? "✓ Done" : `${fmt(safeViews)} / 1,000`}
                  </strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ color: "#374151" }}>Community Guidelines</span>
                  <strong style={{ color: "#16A34A" }}>✓ Active</strong>
                </div>
              </div>
            </div>

            <p style={{ margin: "0 0 16px", fontSize: 12, color: "#6B7280", lineHeight: 1.45 }}>
              {selectedCard.note}
            </p>

            <button
              type="button"
              onClick={closeInfoModal}
              style={{
                width: "100%",
                padding: "11px 16px",
                borderRadius: 999,
                border: 0,
                background: "linear-gradient(90deg, #7C3AED 0%, #6D28D9 100%)",
                color: "#FFFFFF",
                fontSize: 14,
                fontWeight: 700,
                cursor: "pointer"
              }}
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
