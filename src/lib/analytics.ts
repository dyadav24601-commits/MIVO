// Privacy-safe, non-PII, anonymous analytics tracker for MIVO creators.
// IMPORTANT: Never stores viewer user_id, email, name, or IP address.
// Uses only anonymous random session token, device class, traffic source,
// and timezone-based approximate region (labeled "अंदाज़न").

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
  uniqueViewers: string[]; // random anonymous browser session IDs (no PII)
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
  regions: Record<string, number>; // e.g. "India · Asia/Kolkata (अंदाज़न)"
  daily: Record<string, { views: number; impressions: number }>; // YYYY-MM-DD
};

const STORAGE_KEY = "mivo_analytics_v1";
const SESSION_KEY = "mivo_anon_session";

function emptyAnalytics(): VideoAnalyticsData {
  return {
    views: 0,
    uniqueViewers: [],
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
      id = "s_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      sessionStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return "s_anon";
  }
}

function todayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function detectDevice(): DeviceType {
  if (typeof window === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || window.innerWidth <= 768) {
    return "mobile";
  }
  return "desktop";
}

export function detectApproxRegion(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (!tz) return "Unknown";
    if (tz.includes("Kolkata") || tz.includes("Calcutta")) return "India (IST · अंदाज़न)";
    if (tz.startsWith("Asia/")) return `Asia · ${tz.split("/")[1]?.replace(/_/g, " ") || tz}`;
    if (tz.startsWith("America/")) return `Americas · ${tz.split("/")[1]?.replace(/_/g, " ") || tz}`;
    if (tz.startsWith("Europe/")) return `Europe · ${tz.split("/")[1]?.replace(/_/g, " ") || tz}`;
    return tz.replace(/_/g, " ");
  } catch {
    return "Unknown";
  }
}

function loadStore(): Record<string, VideoAnalyticsData> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveStore(store: Record<string, VideoAnalyticsData>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {}
}

function ensureEntry(
  store: Record<string, VideoAnalyticsData>,
  videoId: string
): VideoAnalyticsData {
  if (!store[videoId]) {
    store[videoId] = emptyAnalytics();
  }
  const base = emptyAnalytics();
  const cur = store[videoId];
  return {
    ...base,
    ...cur,
    traffic: { ...base.traffic, ...(cur.traffic || {}) },
    devices: { ...base.devices, ...(cur.devices || {}) },
    regions: cur.regions || {},
    daily: cur.daily || {},
    retentionBuckets:
      Array.isArray(cur.retentionBuckets) && cur.retentionBuckets.length === 10
        ? cur.retentionBuckets
        : base.retentionBuckets,
    dropOffBuckets:
      Array.isArray(cur.dropOffBuckets) && cur.dropOffBuckets.length === 10
        ? cur.dropOffBuckets
        : base.dropOffBuckets,
    uniqueViewers: Array.isArray(cur.uniqueViewers) ? cur.uniqueViewers : []
  };
}

export function getVideoAnalytics(videoId: string): VideoAnalyticsData {
  const store = loadStore();
  return ensureEntry(store, videoId);
}

export function trackImpression(videoId: string) {
  if (!videoId) return;
  const store = loadStore();
  const entry = ensureEntry(store, videoId);
  entry.impressions += 1;
  const day = todayKey();
  const d = entry.daily[day] || { views: 0, impressions: 0 };
  d.impressions += 1;
  entry.daily[day] = d;
  store[videoId] = entry;
  saveStore(store);
}

export function trackViewStart(videoId: string, source: TrafficSource) {
  if (!videoId) return;
  const store = loadStore();
  const entry = ensureEntry(store, videoId);
  entry.views += 1;

  const sid = getAnonSessionId();
  if (!entry.uniqueViewers.includes(sid)) {
    entry.uniqueViewers.push(sid);
    if (entry.uniqueViewers.length > 500) {
      entry.uniqueViewers = entry.uniqueViewers.slice(-500);
    }
  }

  entry.traffic[source] = (entry.traffic[source] || 0) + 1;
  const device = detectDevice();
  entry.devices[device] = (entry.devices[device] || 0) + 1;

  const region = detectApproxRegion();
  entry.regions[region] = (entry.regions[region] || 0) + 1;

  const day = todayKey();
  const d = entry.daily[day] || { views: 0, impressions: 0 };
  d.views += 1;
  entry.daily[day] = d;

  store[videoId] = entry;
  saveStore(store);
}

export function trackWatchTime(videoId: string, seconds: number) {
  if (!videoId || !Number.isFinite(seconds) || seconds <= 0) return;
  const store = loadStore();
  const entry = ensureEntry(store, videoId);
  entry.watchTimeSec += Math.min(seconds, 60);
  store[videoId] = entry;
  saveStore(store);
}

export function trackRetentionBucket(videoId: string, bucketIdx: number) {
  if (!videoId || bucketIdx < 0 || bucketIdx > 9) return;
  const store = loadStore();
  const entry = ensureEntry(store, videoId);
  entry.retentionBuckets[bucketIdx] = (entry.retentionBuckets[bucketIdx] || 0) + 1;
  if (bucketIdx === 9) entry.completedViews += 1;
  store[videoId] = entry;
  saveStore(store);
}

export function trackDropOff(videoId: string, bucketIdx: number) {
  if (!videoId || bucketIdx < 0 || bucketIdx > 9) return;
  const store = loadStore();
  const entry = ensureEntry(store, videoId);
  entry.dropOffBuckets[bucketIdx] = (entry.dropOffBuckets[bucketIdx] || 0) + 1;
  store[videoId] = entry;
  saveStore(store);
}

export function trackSeek(videoId: string, direction: "forward" | "back") {
  if (!videoId) return;
  const store = loadStore();
  const entry = ensureEntry(store, videoId);
  if (direction === "forward") entry.seekForwardCount += 1;
  else entry.seekBackCount += 1;
  store[videoId] = entry;
  saveStore(store);
}

export function trackShare(videoId: string) {
  if (!videoId) return;
  const store = loadStore();
  const entry = ensureEntry(store, videoId);
  entry.shares += 1;
  store[videoId] = entry;
  saveStore(store);
}

export function trackNewSubscriber(videoId: string) {
  if (!videoId) return;
  const store = loadStore();
  const entry = ensureEntry(store, videoId);
  entry.newSubscribers += 1;
  store[videoId] = entry;
  saveStore(store);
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
