// Privacy-safe, non-PII analytics client connected to:
// - Write: POST /api/analytics (server-side validation + rate limiting + service_role insert)
// - Read:  public.video_analytics_events (strict creator-only RLS via authenticated Supabase session)
// NEVER stores viewer user_id, email, name, or IP address. Zero fake numbers.

import { supabase } from "./supabase";

export type TrafficSource =
  | "home"
  | "search"
  | "shorts"
  | "related"
  | "share"
  | "external";

export type DeviceType = "mobile" | "desktop";

export type VideoAnalyticsData = {
  views: number;
  uniqueViewers: number;
  impressions: number;
  watchTimeSec: number;
  completedViews: number;
  shares: number;
  newSubscribers: number;
  retentionBuckets: number[]; // 10 segments (0-10%, ..., 90-100%)
  dropOffBuckets: number[]; // where viewers paused/left
  seekForwardCount: number;
  seekBackCount: number; // replays / rewind
  traffic: Record<TrafficSource, number>;
  devices: Record<DeviceType, number>;
  regions: Record<string, number>;
  daily: Record<string, { views: number; impressions: number }>; // YYYY-MM-DD
};

type AnalyticsRow = {
  event_type: string;
  anon_session: string | null;
  traffic_source: string | null;
  device_type: string | null;
  approx_country: string | null;
  approx_state: string | null;
  bucket: number | null;
  watch_seconds: number | null;
  created_at: string;
};

const SESSION_KEY = "mivo_anon_session";

export function emptyAnalytics(): VideoAnalyticsData {
  return {
    views: 0,
    uniqueViewers: 0,
    impressions: 0,
    watchTimeSec: 0,
    completedViews: 0,
    shares: 0,
    newSubscribers: 0,
    retentionBuckets: Array(10).fill(0),
    dropOffBuckets: Array(10).fill(0),
    seekForwardCount: 0,
    seekBackCount: 0,
    traffic: {
      home: 0,
      search: 0,
      shorts: 0,
      related: 0,
      share: 0,
      external: 0
    },
    devices: {
      mobile: 0,
      desktop: 0
    },
    regions: {},
    daily: {}
  };
}

function getAnonSessionId(): string {
  try {
    let id = sessionStorage.getItem(SESSION_KEY);
    if (!id) {
      id =
        "s_" +
        Math.random().toString(36).slice(2, 10) +
        Date.now().toString(36);
      sessionStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return "s_anon_" + Date.now().toString(36);
  }
}

export function detectDevice(): DeviceType {
  if (typeof window === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || window.innerWidth <= 768) {
    return "mobile";
  }
  return "desktop";
}

function detectTimezoneHint(): { country: string | null; state: string | null } {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (!tz) return { country: null, state: null };
    if (tz.includes("Kolkata") || tz.includes("Calcutta")) {
      return { country: "India", state: "IST (अंदाज़न)" };
    }
    const parts = tz.split("/");
    return {
      country: parts[0]?.replace(/_/g, " ") || tz,
      state: parts[1]?.replace(/_/g, " ") || null
    };
  } catch {
    return { country: null, state: null };
  }
}

function sendEvent(payload: Record<string, unknown>) {
  const { country, state } = detectTimezoneHint();
  const body = {
    anon_session: getAnonSessionId(),
    device_type: detectDevice(),
    approx_country: country,
    approx_state: state,
    ...payload
  };

  fetch("/api/analytics", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true
  }).catch(() => {
    // Non-blocking: never interrupt video playback
  });
}

// Batch watch-time seconds per video to stay gentle on rate limits
const watchAccum = new Map<string, number>();

export function flushWatchTime(videoId: string) {
  const pending = Math.round(watchAccum.get(videoId) || 0);
  if (pending < 1) return;
  watchAccum.set(videoId, 0);
  const clamped = Math.min(60, pending);
  sendEvent({
    video_id: videoId,
    event_type: "watch_time",
    watch_seconds: clamped
  });
}

export function trackImpression(videoId: string) {
  if (!videoId) return;
  sendEvent({ video_id: videoId, event_type: "impression" });
}

export function trackViewStart(videoId: string, source: TrafficSource) {
  if (!videoId) return;
  sendEvent({
    video_id: videoId,
    event_type: "view",
    traffic_source: source
  });
}

export function trackWatchTime(videoId: string, seconds: number) {
  if (!videoId || !Number.isFinite(seconds) || seconds <= 0) return;
  const next = (watchAccum.get(videoId) || 0) + seconds;
  watchAccum.set(videoId, next);
  if (next >= 10) {
    flushWatchTime(videoId);
  }
}

export function trackRetentionBucket(videoId: string, bucketIdx: number) {
  if (!videoId || bucketIdx < 0 || bucketIdx > 9) return;
  sendEvent({
    video_id: videoId,
    event_type: "retention",
    bucket: bucketIdx
  });
}

export function trackDropOff(videoId: string, bucketIdx: number) {
  if (!videoId || bucketIdx < 0 || bucketIdx > 9) return;
  flushWatchTime(videoId);
  sendEvent({
    video_id: videoId,
    event_type: "dropoff",
    bucket: bucketIdx
  });
}

export function trackSeek(videoId: string, direction: "forward" | "back") {
  if (!videoId) return;
  sendEvent({
    video_id: videoId,
    event_type: direction === "forward" ? "seek_forward" : "seek_back"
  });
}

export function trackShare(videoId: string) {
  if (!videoId) return;
  sendEvent({ video_id: videoId, event_type: "share" });
}

export function trackNewSubscriber(videoId: string) {
  if (!videoId) return;
  sendEvent({ video_id: videoId, event_type: "subscribe" });
}

function dayKeyFromISO(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function lastNDaysKeys(days = 7): string[] {
  const out: string[] = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    out.push(`${y}-${m}-${day}`);
  }
  return out;
}

export function fmtWatchTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

export async function fetchVideoAnalytics(
  videoId: string
): Promise<{ data: VideoAnalyticsData; error: string | null }> {
  const sb = supabase;
  if (!sb) {
    return { data: emptyAnalytics(), error: "Analytics service is unavailable." };
  }

  let rows: AnalyticsRow[] = [];
  let loadError: string | null = null;

  try {
    const { data: sessionData } = await sb.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (token) {
      const res = await fetch(`/api/analytics?video_id=${encodeURIComponent(videoId)}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as { rows?: AnalyticsRow[] } | null;
        rows = Array.isArray(json?.rows) ? json.rows : [];
      } else {
        const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
        loadError = errJson?.error || "Could not load analytics data.";
      }
    } else {
      loadError = "Please sign in to view analytics.";
    }
  } catch {
    loadError = "Network error while loading analytics.";
  }

  // Fallback to direct Supabase query only if API endpoint was unreachable
  if (loadError && rows.length === 0) {
    const { data: directRows, error: directError } = await sb
      .from("video_analytics_events")
      .select(
        "event_type, anon_session, traffic_source, device_type, approx_country, approx_state, bucket, watch_seconds, created_at"
      )
      .eq("video_id", videoId)
      .order("created_at", { ascending: false })
      .limit(5000);

    if (!directError && Array.isArray(directRows)) {
      rows = directRows as AnalyticsRow[];
      loadError = null;
    }
  }

  if (loadError && rows.length === 0) {
    return { data: emptyAnalytics(), error: loadError };
  }

  const agg = emptyAnalytics();
  const uniqueSessions = new Set<string>();

  for (const r of (rows || []) as AnalyticsRow[]) {
    const day = dayKeyFromISO(r.created_at);

    switch (r.event_type) {
      case "impression": {
        agg.impressions += 1;
        const d = agg.daily[day] || { views: 0, impressions: 0 };
        d.impressions += 1;
        agg.daily[day] = d;
        break;
      }
      case "view": {
        agg.views += 1;
        if (r.anon_session) uniqueSessions.add(r.anon_session);
        if (
          r.traffic_source &&
          r.traffic_source in agg.traffic
        ) {
          agg.traffic[r.traffic_source as TrafficSource] += 1;
        }
        if (r.device_type === "mobile" || r.device_type === "desktop") {
          agg.devices[r.device_type] += 1;
        }
        if (r.approx_country) {
          const label = r.approx_state
            ? `${r.approx_country} · ${r.approx_state}`
            : r.approx_country;
          agg.regions[label] = (agg.regions[label] || 0) + 1;
        }
        const d = agg.daily[day] || { views: 0, impressions: 0 };
        d.views += 1;
        agg.daily[day] = d;
        break;
      }
      case "watch_time": {
        agg.watchTimeSec += Number(r.watch_seconds || 0);
        break;
      }
      case "retention": {
        if (r.bucket !== null && r.bucket >= 0 && r.bucket <= 9) {
          agg.retentionBuckets[r.bucket] += 1;
          if (r.bucket === 9) agg.completedViews += 1;
        }
        break;
      }
      case "dropoff": {
        if (r.bucket !== null && r.bucket >= 0 && r.bucket <= 9) {
          agg.dropOffBuckets[r.bucket] += 1;
        }
        break;
      }
      case "seek_forward":
        agg.seekForwardCount += 1;
        break;
      case "seek_back":
        agg.seekBackCount += 1;
        break;
      case "share":
        agg.shares += 1;
        break;
      case "subscribe":
        agg.newSubscribers += 1;
        break;
      default:
        break;
    }
  }

  agg.uniqueViewers = uniqueSessions.size;
  return { data: agg, error: null };
}
