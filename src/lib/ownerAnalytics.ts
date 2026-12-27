// Private Owner Analytics helpers & daily unique visitor tracking for MIVO.

export const OWNER_EMAIL = "dyadav24601@gmail.com";
export const OWNER_DASHBOARD_PATH = "/owner-dashboard";

const VISITOR_ID_KEY = "mivo_visitor_id_v1";
const VISIT_DATE_KEY = "mivo_visit_date_v1";

export function isOwnerEmail(email: string | null | undefined): boolean {
  return (email || "").trim().toLowerCase() === OWNER_EMAIL;
}

export function isOwnerDashboardPath(pathname: string): boolean {
  const clean = (pathname || "/").replace(/\/+$/, "") || "/";
  return clean === OWNER_DASHBOARD_PATH;
}

export type OwnerDailyVisit = {
  date: string;
  count: number;
};

export type OwnerCreatorStat = {
  user_id: string;
  name: string;
  handle: string;
  avatar_url: string | null;
  total_uploads: number;
  long_count: number;
  shorts_count: number;
  total_views: number;
  last_upload_at: string | null;
};

export type OwnerDashboardStats = {
  generated_at: string;
  today_date: string;
  visits: {
    total_visitors: number;
    today_visitors: number;
    last_7_days: number;
    daily_series: OwnerDailyVisit[];
  };
  users: {
    total_registered: number;
  };
  content: {
    total_videos: number;
    long_videos: number;
    shorts_count: number;
  };
  engagement: {
    total_views: number;
    total_likes: number;
    total_comments: number;
  };
  creators: {
    total_creators: number;
    list: OwnerCreatorStat[];
  };
};

function getTodayKeyIST(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function safeReadStorage(key: string): string {
  try {
    const v = localStorage.getItem(key);
    if (v) return v;
  } catch {}
  try {
    return sessionStorage.getItem(key) || "";
  } catch {}
  return "";
}

function safeWriteStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {}
  try {
    sessionStorage.setItem(key, value);
  } catch {}
}

export function getOrCreateVisitorKey(): string {
  const existing = safeReadStorage(VISITOR_ID_KEY);
  if (existing && existing.length >= 8 && existing.length <= 128) {
    return existing;
  }
  let created = "";
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      created = `mv_${crypto.randomUUID().replace(/-/g, "")}`;
    }
  } catch {}
  if (!created) {
    created = `mv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
  }
  safeWriteStorage(VISITOR_ID_KEY, created);
  return created;
}

export interface MinimalRpcClient {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
}

/**
 * Records at most 1 unique visit per visitor per calendar day (IST).
 * Deduped both client-side (localStorage/sessionStorage) AND server-side
 * (UNIQUE constraint on `(visitor_key, visit_date)` in `public.app_visits`).
 */
export async function trackDailyAppVisit(
  client: MinimalRpcClient | null,
  pagePath = "/"
): Promise<{ recorded: boolean; skipped?: boolean; error?: string }> {
  if (!client || typeof window === "undefined") {
    return { recorded: false, skipped: true };
  }
  const today = getTodayKeyIST();
  if (safeReadStorage(VISIT_DATE_KEY) === today) {
    return { recorded: false, skipped: true };
  }
  const visitorKey = getOrCreateVisitorKey();
  try {
    const { error } = await client.rpc("record_app_visit", {
      p_visitor_key: visitorKey,
      p_page_path: (pagePath || "/").slice(0, 200)
    });
    if (error) {
      return { recorded: false, error: error.message };
    }
    safeWriteStorage(VISIT_DATE_KEY, today);
    return { recorded: true };
  } catch (err) {
    return {
      recorded: false,
      error: err instanceof Error ? err.message : "Visit tracking failed"
    };
  }
}

export type FetchOwnerStatsResult =
  | { ok: true; stats: OwnerDashboardStats }
  | { ok: false; needsSql: boolean; forbidden: boolean; error: string };

export async function fetchOwnerDashboardStats(
  client: MinimalRpcClient | null
): Promise<FetchOwnerStatsResult> {
  if (!client) {
    return { ok: false, needsSql: false, forbidden: false, error: "Supabase client configured नहीं है।" };
  }
  try {
    const { data, error } = await client.rpc("get_owner_dashboard_stats");
    if (error) {
      const msg = error.message || "";
      const code = error.code || "";
      const needsSql =
        code === "42883" ||
        code === "PGRST202" ||
        /get_owner_dashboard_stats|app_visits|does not exist|schema cache/i.test(msg);
      const forbidden =
        code === "42501" || /forbidden|owner access only|permission denied/i.test(msg);
      return { ok: false, needsSql, forbidden, error: msg || "Stats load failed." };
    }
    if (!data || typeof data !== "object") {
      return { ok: false, needsSql: false, forbidden: false, error: "Empty stats response received." };
    }
    return { ok: true, stats: data as OwnerDashboardStats };
  } catch (err) {
    return {
      ok: false,
      needsSql: false,
      forbidden: false,
      error: err instanceof Error ? err.message : "Stats fetch failed."
    };
  }
}
