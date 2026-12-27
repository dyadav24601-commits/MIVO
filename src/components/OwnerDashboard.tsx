import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import {
  OWNER_EMAIL,
  fetchOwnerDashboardStats,
  isOwnerEmail,
  type OwnerCreatorStat,
  type OwnerDashboardStats
} from "../lib/ownerAnalytics";

type Props = {
  userEmail: string;
  onBack: () => void;
  onOpenCreator?: (creator: OwnerCreatorStat) => void;
};

function fmtNum(n: number | null | undefined): string {
  const val = Number(n || 0);
  if (!Number.isFinite(val)) return "0";
  return val.toLocaleString("en-IN");
}

function fmtShortDate(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

export default function OwnerDashboard({ userEmail, onBack, onOpenCreator }: Props) {
  const authorized = isOwnerEmail(userEmail);

  const [stats, setStats] = useState<OwnerDashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [needsSql, setNeedsSql] = useState(false);

  const load = useCallback(async () => {
    if (!authorized) return;
    setLoading(true);
    setError("");
    setNeedsSql(false);
    const res = await fetchOwnerDashboardStats(supabase);
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      setNeedsSql(res.needsSql);
      setStats(null);
      return;
    }
    setStats(res.stats);
  }, [authorized]);

  useEffect(() => {
    if (!authorized) {
      onBack();
      return;
    }
    void load();
  }, [authorized, load, onBack]);

  if (!authorized) return null;

  const maxDaily = Math.max(
    1,
    ...(stats?.visits?.daily_series || []).map(d => Number(d.count || 0))
  );

  const cardStyle: React.CSSProperties = {
    background: "#FFFFFF",
    border: "1px solid #E9D5FF",
    borderRadius: 14,
    padding: "14px 14px",
    boxShadow: "0 4px 14px rgba(109, 40, 217, 0.06)"
  };

  return (
    <section
      style={{
        minHeight: "100dvh",
        background: "#FAF8FF",
        color: "#0F0F0F",
        paddingBottom: "calc(112px + env(safe-area-inset-bottom, 0px))"
      }}
    >
      {/* Top Bar */}
      <header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 30,
          background: "#FAF8FF",
          borderBottom: "1px solid #E9D5FF",
          padding: "calc(10px + env(safe-area-inset-top, 0px)) 14px 10px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            style={{
              width: 36,
              height: 36,
              borderRadius: "50%",
              background: "#F3E8FF",
              border: "1px solid #DDD6FE",
              color: "#4C1D95",
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
              flex: "none"
            }}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5" />
              <path d="M12 19l-7-7 7-7" />
            </svg>
          </button>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
              <h1 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: "#0F0F0F" }}>
                Owner Dashboard
              </h1>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: "#FFFFFF",
                  background: "linear-gradient(135deg, #7C3AED 0%, #4F46E5 100%)",
                  padding: "2px 8px",
                  borderRadius: 999
                }}
              >
                🔒 Private
              </span>
            </div>
            <div style={{ fontSize: 11.5, color: "#6B7280", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {OWNER_EMAIL}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          aria-label="Refresh analytics"
          style={{
            background: "#6D28D9",
            color: "#FFFFFF",
            border: 0,
            borderRadius: 999,
            padding: "7px 13px",
            fontSize: 12.5,
            fontWeight: 700,
            cursor: loading ? "default" : "pointer",
            opacity: loading ? 0.65 : 1,
            flex: "none"
          }}
        >
          {loading ? "..." : "↻ Refresh"}
        </button>
      </header>

      <div style={{ maxWidth: 920, margin: "0 auto", padding: "14px 12px 0" }}>
        {loading && !stats ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
            {[1, 2, 3, 4, 5, 6].map(i => (
              <div
                key={i}
                style={{
                  height: 92,
                  borderRadius: 14,
                  background: "#EDE9FE",
                  opacity: 0.7
                }}
              />
            ))}
          </div>
        ) : error ? (
          <div
            style={{
              background: "#FFFFFF",
              border: `1px solid ${needsSql ? "#DDD6FE" : "#FECACA"}`,
              borderRadius: 14,
              padding: 18,
              color: "#0F0F0F"
            }}
          >
            <h2 style={{ margin: "0 0 8px", fontSize: 16, color: needsSql ? "#4C1D95" : "#B91C1C" }}>
              {needsSql ? "Supabase SQL Setup Required" : "Analytics Load Error"}
            </h2>
            <p style={{ margin: "0 0 12px", fontSize: 13, color: "#374151", lineHeight: 1.5 }}>
              {needsSql
                ? "Supabase Dashboard → SQL Editor mein ek baar supabase/owner_analytics_dashboard.sql run karein. Uske baad app_visits tracking aur Owner Dashboard live stats turant chalne lagenge."
                : error}
            </p>
            <button
              type="button"
              onClick={load}
              style={{
                background: "#6D28D9",
                color: "#FFFFFF",
                border: 0,
                borderRadius: 20,
                padding: "9px 18px",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer"
              }}
            >
              Retry
            </button>
          </div>
        ) : stats ? (
          <>
            {/* 5 Core Exact Metrics */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(156px, 1fr))",
                gap: 10
              }}
            >
              {/* 1. Total App Clicks / Visitors */}
              <div style={{ ...cardStyle, borderColor: "#C4B5FD", background: "linear-gradient(135deg, #F5F3FF 0%, #FFFFFF 100%)" }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: "#6D28D9" }}>
                  Total App Visitors
                </div>
                <div style={{ fontSize: 26, fontWeight: 800, color: "#0F0F0F", marginTop: 4 }}>
                  {fmtNum(stats.visits.total_visitors)}
                </div>
                <div style={{ fontSize: 12, color: "#4C1D95", marginTop: 4, fontWeight: 600 }}>
                  Aaj: <strong>{fmtNum(stats.visits.today_visitors)}</strong> · 7 din: {fmtNum(stats.visits.last_7_days)}
                </div>
              </div>

              {/* 2. Total Registered Users */}
              <div style={cardStyle}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: "#6D28D9" }}>
                  Registered Users
                </div>
                <div style={{ fontSize: 26, fontWeight: 800, color: "#0F0F0F", marginTop: 4 }}>
                  {fmtNum(stats.users.total_registered)}
                </div>
                <div style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>
                  Total sign-ups on MIVO
                </div>
              </div>

              {/* 3. Total Creators */}
              <div style={cardStyle}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: "#6D28D9" }}>
                  Total Creators
                </div>
                <div style={{ fontSize: 26, fontWeight: 800, color: "#0F0F0F", marginTop: 4 }}>
                  {fmtNum(stats.creators.total_creators)}
                </div>
                <div style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>
                  ≥ 1 video or Short uploaded
                </div>
              </div>

              {/* 4. Total Content */}
              <div style={cardStyle}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: "#6D28D9" }}>
                  Total Content
                </div>
                <div style={{ fontSize: 26, fontWeight: 800, color: "#0F0F0F", marginTop: 4 }}>
                  {fmtNum(stats.content.total_videos)}
                </div>
                <div style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>
                  Long: <strong>{fmtNum(stats.content.long_videos)}</strong> · Shorts: <strong>{fmtNum(stats.content.shorts_count)}</strong>
                </div>
              </div>

              {/* 5. Total Views & Engagement */}
              <div style={{ ...cardStyle, gridColumn: "span 1" }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: "#6D28D9" }}>
                  Views &amp; Engagement
                </div>
                <div style={{ fontSize: 26, fontWeight: 800, color: "#0F0F0F", marginTop: 4 }}>
                  {fmtNum(stats.engagement.total_views)}
                </div>
                <div style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>
                  👍 {fmtNum(stats.engagement.total_likes)} · 💬 {fmtNum(stats.engagement.total_comments)}
                </div>
              </div>
            </div>

            {/* 7-Day Daily Unique Visitors Chart */}
            <div style={{ ...cardStyle, marginTop: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <strong style={{ fontSize: 13.5, color: "#0F0F0F" }}>Last 7 Days Unique Visitors</strong>
                <span style={{ fontSize: 11, color: "#6B7280" }}>1 unique / day (IST)</span>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: `repeat(${Math.max(1, stats.visits.daily_series.length)}, minmax(0, 1fr))`,
                  gap: 6,
                  alignItems: "end",
                  height: 86
                }}
              >
                {stats.visits.daily_series.map(d => {
                  const pct = Math.max(8, Math.round((Number(d.count || 0) / maxDaily) * 100));
                  return (
                    <div
                      key={d.date}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "flex-end",
                        height: "100%",
                        gap: 4
                      }}
                    >
                      <span style={{ fontSize: 10.5, fontWeight: 700, color: "#4C1D95" }}>
                        {fmtNum(d.count)}
                      </span>
                      <div
                        style={{
                          width: "100%",
                          maxWidth: 32,
                          height: `${d.count > 0 ? pct : 6}%`,
                          borderRadius: "6px 6px 2px 2px",
                          background: d.date === stats.today_date
                            ? "linear-gradient(180deg, #7C3AED 0%, #4F46E5 100%)"
                            : "#C4B5FD"
                        }}
                      />
                      <span style={{ fontSize: 10, color: "#6B7280" }}>
                        {fmtShortDate(d.date)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Creators List */}
            <div style={{ ...cardStyle, marginTop: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <strong style={{ fontSize: 14, color: "#0F0F0F" }}>
                  Creators List ({fmtNum(stats.creators.total_creators)})
                </strong>
                <span style={{ fontSize: 11, color: "#6B7280" }}>Sorted by views</span>
              </div>

              {stats.creators.list.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: "#6B7280" }}>
                  Abhi tak kisi creator ne video upload nahi ki hai.
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {stats.creators.list.map((c, idx) => (
                    <div
                      key={c.user_id}
                      onClick={() => onOpenCreator?.(c)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        padding: "9px 10px",
                        borderRadius: 12,
                        background: "#FAF8FF",
                        border: "1px solid #EDE9FE",
                        cursor: onOpenCreator ? "pointer" : "default"
                      }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 700, color: "#6D28D9", width: 20, textAlign: "center", flex: "none" }}>
                        {idx + 1}
                      </span>
                      {c.avatar_url ? (
                        <img
                          src={c.avatar_url}
                          alt={c.name}
                          referrerPolicy="no-referrer"
                          style={{ width: 38, height: 38, borderRadius: "50%", objectFit: "cover", flex: "none" }}
                        />
                      ) : (
                        <div
                          style={{
                            width: 38,
                            height: 38,
                            borderRadius: "50%",
                            background: "#7C3AED",
                            color: "#FFFFFF",
                            display: "grid",
                            placeItems: "center",
                            fontSize: 15,
                            fontWeight: 800,
                            flex: "none"
                          }}
                        >
                          {(c.name || "C").charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: "#0F0F0F", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {c.name}
                        </div>
                        <div style={{ fontSize: 11.5, color: "#6B7280", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {c.handle} · {c.long_count} Video · {c.shorts_count} Short
                        </div>
                      </div>
                      <div style={{ textAlign: "right", flex: "none" }}>
                        <div style={{ fontSize: 13, fontWeight: 800, color: "#4C1D95" }}>
                          {fmtNum(c.total_views)}
                        </div>
                        <div style={{ fontSize: 10.5, color: "#6B7280" }}>views</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ fontSize: 11, color: "#6B7280", textAlign: "center", marginTop: 12 }}>
              Updated: {new Date(stats.generated_at).toLocaleString("en-IN")} · Strictly restricted to {OWNER_EMAIL}
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
