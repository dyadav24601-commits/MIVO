import React, { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import {
  emptyAnalytics,
  fetchVideoAnalytics,
  fmtWatchTime,
  lastNDaysKeys,
  type TrafficSource,
  type VideoAnalyticsData
} from "../lib/analytics";

type VideoLite = {
  id: string;
  user_id: string;
  title: string;
  is_short: boolean;
  views: number;
  created_at: string;
};

type Props = {
  video: VideoLite;
  currentUserId: string | null;
  fmt: (n: number) => string;
  onClose: () => void;
};

const TRAFFIC_LABELS: { key: TrafficSource; label: string }[] = [
  { key: "home", label: "Home feed" },
  { key: "search", label: "Search" },
  { key: "shorts", label: "Shorts feed" },
  { key: "related", label: "Related / Up next" },
  { key: "share", label: "Share link" },
  { key: "external", label: "External site (बाहर की site)" }
];

export default function VideoAnalyticsModal({
  video,
  currentUserId,
  fmt,
  onClose
}: Props) {
  const isCreator = Boolean(currentUserId && video.user_id === currentUserId);
  const [data, setData] = useState<VideoAnalyticsData>(emptyAnalytics);
  const [liveLikes, setLiveLikes] = useState<number>(0);
  const [liveComments, setLiveComments] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>("");

  useEffect(() => {
    if (!isCreator) return;
    let cancelled = false;
    setLoading(true);
    setErrorMsg("");

    const loadAll = async () => {
      const analyticsRes = await fetchVideoAnalytics(video.id);
      if (cancelled) return;
      setData(analyticsRes.data);
      if (analyticsRes.error) {
        setErrorMsg(analyticsRes.error);
      }

      const sb = supabase;
      if (sb) {
        const [likesRes, commentsRes] = await Promise.all([
          sb
            .from("likes")
            .select("user_id", { count: "exact", head: true })
            .eq("video_id", video.id)
            .eq("value", 1),
          sb
            .from("comments")
            .select("id", { count: "exact", head: true })
            .eq("video_id", video.id)
        ]);
        if (!cancelled) {
          setLiveLikes(likesRes.count || 0);
          setLiveComments(commentsRes.count || 0);
        }
      }

      if (!cancelled) setLoading(false);
    };

    loadAll();
    return () => {
      cancelled = true;
    };
  }, [video.id, isCreator]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!isCreator) return null;

  const totalViewsDisplay = Math.max(Number(video.views || 0), data.views);
  const uniqueViewers = data.uniqueViewers;
  const ctr =
    data.impressions > 0
      ? ((data.views / data.impressions) * 100).toFixed(1) + "%"
      : "—";

  const maxRetention = Math.max(1, ...data.retentionBuckets);
  const hasRetentionData = data.retentionBuckets.some(n => n > 0);
  const totalDropOffs = data.dropOffBuckets.reduce((a, b) => a + b, 0);
  const peakDropIdx =
    totalDropOffs > 0
      ? data.dropOffBuckets.indexOf(Math.max(...data.dropOffBuckets))
      : -1;

  const totalTraffic = Object.values(data.traffic).reduce((a, b) => a + b, 0);
  const totalDevices = (data.devices.mobile || 0) + (data.devices.desktop || 0);
  const mobilePct =
    totalDevices > 0 ? Math.round((data.devices.mobile / totalDevices) * 100) : 0;
  const desktopPct = totalDevices > 0 ? 100 - mobilePct : 0;

  const regionEntries = Object.entries(data.regions).sort((a, b) => b[1] - a[1]);
  const totalRegions = regionEntries.reduce((sum, [, c]) => sum + c, 0);

  const days = lastNDaysKeys(7);
  const maxDayVal = Math.max(
    1,
    ...days.map(k =>
      Math.max(data.daily[k]?.views || 0, data.daily[k]?.impressions || 0)
    )
  );

  const chartW = 300;
  const chartH = 110;
  const retPoints = data.retentionBuckets
    .map((val, i) => {
      const x = (i / 9) * chartW;
      const y = chartH - (val / maxRetention) * (chartH - 16) - 8;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const displayTitle = (() => {
    const raw = (video.title || "").trim();
    if (!raw || raw === video.id || (/^[A-Za-z0-9_-]{14,}$/.test(raw) && !raw.includes(" "))) {
      return video.is_short ? "Short video" : "Video performance";
    }
    return raw;
  })();

  return (
    <div className="sheet-backdrop" onClick={onClose} style={{ zIndex: 90 }}>
      <div
        className="analytics-modal"
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-label="Video Analytics"
      >
        <div className="sheet-handle" />
        <div className="an-header">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="an-title">📊 Video Analytics</div>
            <div className="an-subtitle">{displayTitle}</div>
          </div>
          <button
            type="button"
            className="topicon"
            onClick={onClose}
            aria-label="Close analytics"
          >
            ✕
          </button>
        </div>

        <div className="an-privacy">
          🔒 Private to creator · Viewer identities and IP addresses are never stored.
        </div>

        {loading && (
          <p className="an-empty" style={{ padding: "8px 0 12px", color: "#c4b5fd" }}>
            Loading analytics...
          </p>
        )}

        {errorMsg && (
          <div
            style={{
              marginBottom: 12,
              padding: "10px 12px",
              background: "#3a1d1d",
              border: "1px solid #ef4444",
              borderRadius: 10,
              color: "#fecaca",
              fontSize: 12.5
            }}
          >
            {errorMsg}
          </div>
        )}

        {/* Key metrics grid */}
        <div className="an-grid">
          <div className="an-kpi">
            <div className="an-kpi-val">{fmt(totalViewsDisplay)}</div>
            <div className="an-kpi-lbl">Views</div>
          </div>
          <div className="an-kpi">
            <div className="an-kpi-val">{fmt(uniqueViewers)}</div>
            <div className="an-kpi-lbl">Unique viewers</div>
          </div>
          <div className="an-kpi">
            <div className="an-kpi-val">{fmtWatchTime(data.watchTimeSec)}</div>
            <div className="an-kpi-lbl">Watch time</div>
          </div>
          <div className="an-kpi">
            <div className="an-kpi-val">{fmt(liveLikes)}</div>
            <div className="an-kpi-lbl">Likes</div>
          </div>
          <div className="an-kpi">
            <div className="an-kpi-val">{fmt(liveComments)}</div>
            <div className="an-kpi-lbl">Comments</div>
          </div>
          <div className="an-kpi">
            <div className="an-kpi-val">{fmt(data.shares)}</div>
            <div className="an-kpi-lbl">Shares</div>
          </div>
          <div className="an-kpi">
            <div className="an-kpi-val">{fmt(data.newSubscribers)}</div>
            <div className="an-kpi-lbl">New subscribers</div>
          </div>
          <div className="an-kpi">
            <div className="an-kpi-val">{ctr}</div>
            <div className="an-kpi-lbl">CTR ({fmt(data.impressions)} imp.)</div>
          </div>
        </div>

        {/* Retention Graph */}
        <section className="an-section">
          <h3>Audience retention</h3>
          {hasRetentionData ? (
            <>
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="an-svg"
                aria-label="Retention graph"
              >
                <defs>
                  <linearGradient id="retGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#a78bfa" stopOpacity="0.45" />
                    <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <polygon
                  points={`0,${chartH} ${retPoints} ${chartW},${chartH}`}
                  fill="url(#retGrad)"
                />
                <polyline
                  points={retPoints}
                  fill="none"
                  stroke="#a78bfa"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>
              <div className="an-axis">
                <span>0%</span>
                <span>25%</span>
                <span>50%</span>
                <span>75%</span>
                <span>100%</span>
              </div>
              <div className="an-mini-stats">
                <span>
                  छोड़ा (Drop-off):{" "}
                  <strong>
                    {peakDropIdx >= 0
                      ? `${peakDropIdx * 10}–${(peakDropIdx + 1) * 10}%`
                      : "—"}
                  </strong>
                </span>
                <span>
                  आगे बढ़ाया: <strong>{data.seekForwardCount}</strong>
                </span>
                <span>
                  दोबारा देखा: <strong>{data.seekBackCount}</strong>
                </span>
              </div>
            </>
          ) : (
            <p className="an-empty">
              अभी retention डेटा दर्ज नहीं हुआ है। वीडियो देखे जाने पर असली graph यहाँ बनेगा।
            </p>
          )}
        </section>

        {/* Daily Impressions & Views */}
        <section className="an-section">
          <h3>Daily Views &amp; Impressions (पिछले 7 दिन)</h3>
          <div className="an-bars">
            {days.map(day => {
              const v = data.daily[day]?.views || 0;
              const imp = data.daily[day]?.impressions || 0;
              const vh = Math.round((v / maxDayVal) * 76);
              const ih = Math.round((imp / maxDayVal) * 76);
              return (
                <div key={day} className="an-bar-col">
                  <div className="an-bar-pair">
                    <div
                      className="an-bar imp"
                      style={{ height: Math.max(imp > 0 ? 4 : 0, ih) }}
                      title={`Impressions: ${imp}`}
                    />
                    <div
                      className="an-bar view"
                      style={{ height: Math.max(v > 0 ? 4 : 0, vh) }}
                      title={`Views: ${v}`}
                    />
                  </div>
                  <span className="an-bar-lbl">{day.slice(5)}</span>
                </div>
              );
            })}
          </div>
          <div className="an-legend">
            <span>
              <i className="dot imp" /> Impressions
            </span>
            <span>
              <i className="dot view" /> Views
            </span>
          </div>
        </section>

        {/* Traffic Sources */}
        <section className="an-section">
          <h3>Traffic sources</h3>
          {totalTraffic === 0 ? (
            <p className="an-empty">अभी traffic डेटा उपलब्ध नहीं है।</p>
          ) : (
            TRAFFIC_LABELS.map(({ key, label }) => {
              const count = data.traffic[key] || 0;
              const pct = Math.round((count / totalTraffic) * 100);
              return (
                <div key={key} className="an-row">
                  <div className="an-row-top">
                    <span>{label}</span>
                    <span>
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="an-track">
                    <div className="an-fill" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })
          )}
        </section>

        {/* Geography & Device */}
        <section className="an-section">
          <h3>कहाँ देखी गई (अंदाज़न) &amp; Device</h3>
          <div className="an-row">
            <div className="an-row-top">
              <span>📱 Mobile / 🖥 Desktop</span>
              <span>
                {totalDevices > 0
                  ? `${mobilePct}% / ${desktopPct}%`
                  : "अभी डेटा नहीं"}
              </span>
            </div>
            <div className="an-track">
              <div className="an-fill" style={{ width: `${mobilePct}%` }} />
            </div>
          </div>

          {regionEntries.length === 0 ? (
            <p className="an-empty" style={{ marginTop: 8 }}>
              अभी क्षेत्र (country/state) डेटा दर्ज नहीं हुआ है।
            </p>
          ) : (
            <div style={{ marginTop: 10 }}>
              {regionEntries.map(([region, count]) => {
                const pct =
                  totalRegions > 0 ? Math.round((count / totalRegions) * 100) : 0;
                return (
                  <div key={region} className="an-row">
                    <div className="an-row-top">
                      <span>{region}</span>
                      <span>
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="an-track">
                      <div className="an-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <div className="an-note">
          Analytics are private to you as the creator. No personal viewer data or IP
          addresses are stored.
        </div>
      </div>
    </div>
  );
}
