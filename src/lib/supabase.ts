import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const env = import.meta.env as Record<string, string | undefined>;
const rawUrl = (env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/+$/, "");
const rawKey = (env.VITE_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim();

const isValidHttpUrl = (val: string): boolean => {
  if (!val) return false;
  try {
    const parsed = new URL(val);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const safeAbort = (controller: AbortController, reason: unknown) => {
  try {
    controller.abort(reason);
  } catch {
    controller.abort();
  }
};

const getRequestUrl = (input: RequestInfo | URL): string => {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url || "";
};

const getTimeoutMs = (method: string, url: string): number => {
  if (/\/storage\/v1\/object\//i.test(url)) return 60000;
  if (method === "GET" || method === "HEAD") return 20000;
  return 30000;
};

export const isAbortLikeError = (err: unknown): boolean => {
  if (err instanceof DOMException && (err.name === "AbortError" || err.name === "TimeoutError")) {
    return true;
  }
  const msg =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === "string"
        ? err
        : err && typeof err === "object" && "message" in err
          ? String((err as { message?: unknown }).message || "")
          : "";
  return /aborterror|signal is aborted|aborted without reason|timed?\s*out|timeouterror/i.test(msg);
};

const isRetryableError = (err: unknown): boolean => {
  if (err instanceof DOMException && err.name === "AbortError") return false;
  if (err instanceof TypeError) return true;
  const msg = err instanceof Error ? err.message : String(err || "");
  return /failed to fetch|networkerror|load failed|network request failed|timed?\s*out/i.test(msg);
};

/**
 * Resilient fetch wrapper for mobile browsers and Android WebView/APK builds:
 * - Enforces CORS mode and client headers
 * - Uses operation-appropriate timeouts (20s reads, 30s DB/auth writes, 60s storage uploads)
 * - Always passes an explicit abort reason and reads caller AbortSignal from both init and Request
 * - Retries transient network errors, read timeouts, and 502/503/504 on idempotent GET/HEAD requests
 */
const fetchWithRetry: typeof fetch = async (input, init) => {
  const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
  const reqUrl = getRequestUrl(input);
  const canRetry = method === "GET" || method === "HEAD";
  const maxAttempts = canRetry ? 3 : 1;
  const timeoutMs = getTimeoutMs(method, reqUrl);
  const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (callerSignal?.aborted) {
      throw callerSignal.reason ?? new DOMException("Request was cancelled.", "AbortError");
    }

    const controller = new AbortController();
    let timedOut = false;

    const onCallerAbort = () => {
      safeAbort(
        controller,
        callerSignal?.reason ?? new DOMException("Request was cancelled.", "AbortError")
      );
    };

    if (callerSignal) {
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }

    const timeoutId = globalThis.setTimeout(() => {
      timedOut = true;
      safeAbort(controller, new Error("Request timed out. Please check your internet connection and try again."));
    }, timeoutMs);

    try {
      const response = await fetch(input, {
        ...init,
        mode: init?.mode || "cors",
        cache: canRetry ? "no-cache" : init?.cache,
        signal: controller.signal
      });

      if (canRetry && attempt < maxAttempts && (response.status === 502 || response.status === 503 || response.status === 504)) {
        await sleep(500 * attempt);
        continue;
      }
      return response;
    } catch (err) {
      if (callerSignal?.aborted) {
        throw err;
      }

      if (timedOut) {
        if (canRetry && attempt < maxAttempts) {
          await sleep(500 * attempt);
          continue;
        }
        throw new Error("Request timed out. Please check your internet connection and try again.");
      }

      if (isAbortLikeError(err)) {
        throw new Error("Request was interrupted before completing. Please check your internet connection and try again.");
      }

      if (canRetry && attempt < maxAttempts && isRetryableError(err)) {
        await sleep(500 * attempt);
        continue;
      }
      throw err;
    } finally {
      globalThis.clearTimeout(timeoutId);
      if (callerSignal) {
        callerSignal.removeEventListener("abort", onCallerAbort);
      }
    }
  }

  throw new TypeError("Failed to fetch");
};

export function formatPublishError(err: unknown): string {
  const errObj = err && typeof err === "object"
    ? (err as { message?: unknown; details?: unknown; error_description?: unknown; code?: unknown })
    : null;
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : typeof errObj?.message === "string" && errObj.message.trim()
          ? errObj.message
          : typeof errObj?.error_description === "string" && errObj.error_description.trim()
            ? errObj.error_description
            : typeof errObj?.details === "string" && errObj.details.trim()
              ? errObj.details
              : "";

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "No internet connection. Please reconnect and try again.";
  }
  if (isAbortLikeError(err) || isAbortLikeError(msg)) {
    return "Request timed out while saving. Please check your internet connection and try again.";
  }
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) {
    return "Network error while saving. Please check your internet connection and try again.";
  }
  if (/jwt|token.*expired|invalid.*jwt|row-level security|permission denied|not authorized|401|403/i.test(msg)) {
    return "Your login session expired or lacks permission. Please sign in again and retry.";
  }
  return msg || "Could not save your video. Please try again.";
}

export function formatSupabaseError(err: unknown): string {
  const errObj = err && typeof err === "object"
    ? (err as { message?: unknown; details?: unknown; error_description?: unknown })
    : null;
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : typeof errObj?.message === "string" && errObj.message.trim()
          ? errObj.message
          : typeof errObj?.error_description === "string" && errObj.error_description.trim()
            ? errObj.error_description
            : typeof errObj?.details === "string" && errObj.details.trim()
              ? errObj.details
              : "";
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "No connection";
  }
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) {
    return "No connection";
  }
  if (/abort|timed?\s*out/i.test(msg)) {
    return "No connection";
  }
  return msg || "No connection";
}

let client: SupabaseClient | null = null;
let initError: string | null = null;

let safeAuthStorage: Storage | undefined;
if (typeof window !== "undefined") {
  try {
    const ls = window.localStorage;
    const probeKey = "__mivo_storage_probe__";
    ls.setItem(probeKey, "1");
    ls.removeItem(probeKey);
    safeAuthStorage = ls;
  } catch {
    safeAuthStorage = undefined;
  }
}

if (rawUrl && rawKey) {
  if (!isValidHttpUrl(rawUrl)) {
    initError = "Invalid Supabase URL. Please set VITE_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL.";
    console.error(initError);
  } else {
    try {
      client = createClient(rawUrl, rawKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storageKey: "mivo-auth-token",
          storage: safeAuthStorage
        },
        global: {
          fetch: fetchWithRetry,
          headers: {
            "X-Client-Info": "mivo-app"
          }
        }
      });
    } catch (err) {
      initError = err instanceof Error ? err.message : "Invalid Supabase configuration.";
      console.error("Supabase init error:", err);
    }
  }
} else {
  initError = "Supabase credentials missing (set VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY or NEXT_PUBLIC_SUPABASE_URL & NEXT_PUBLIC_SUPABASE_ANON_KEY).";
}

export const isSupabaseConfigured = Boolean(client);
export const supabaseConfigError = initError;
export const supabase: SupabaseClient | null = client;

/**
 * Privacy-safe subscriber count lookup returning `{ count, ok }` so callers never
 * overwrite a known real subscriber count with `0` on transient network errors.
 */
export async function fetchChannelSubCount(
  channelId: string
): Promise<{ count: number; ok: boolean }> {
  if (!client || !channelId) return { count: 0, ok: false };
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { count: 0, ok: false };
  }
  try {
    const { data, error } = await client.rpc("get_channel_sub_count", {
      target_channel_id: channelId
    });
    if (error) {
      console.warn("get_channel_sub_count RPC error:", error.message);
      return { count: 0, ok: false };
    }
    if (typeof data === "number" && Number.isFinite(data)) {
      return { count: Math.max(0, Math.floor(data)), ok: true };
    }
    if (typeof data === "string" && data !== "") {
      const parsed = Number(data);
      if (Number.isFinite(parsed)) {
        return { count: Math.max(0, Math.floor(parsed)), ok: true };
      }
    }
    return { count: 0, ok: true };
  } catch (err) {
    console.warn("get_channel_sub_count RPC failed:", err);
    return { count: 0, ok: false };
  }
}

export async function getChannelSubCount(channelId: string): Promise<number> {
  const res = await fetchChannelSubCount(channelId);
  return res.count;
}

/**
 * Batch subscriber counts lookup via `get_channel_sub_counts` RPC, falling back
 * to individual `fetchChannelSubCount` calls if the batch RPC is not installed yet.
 */
export async function fetchChannelSubCountsBatch(
  channelIds: string[]
): Promise<{ counts: Record<string, number>; ok: boolean }> {
  const uniqueIds = Array.from(new Set(channelIds.filter(Boolean)));
  if (!client || uniqueIds.length === 0) return { counts: {}, ok: true };
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { counts: {}, ok: false };
  }
  try {
    const { data, error } = await client.rpc("get_channel_sub_counts", {
      channel_ids: uniqueIds
    });
    if (!error && Array.isArray(data)) {
      const counts: Record<string, number> = {};
      for (const row of data as Array<{ channel_id?: string; sub_count?: number | string }>) {
        if (row?.channel_id) {
          counts[row.channel_id] = Math.max(0, Math.floor(Number(row.sub_count || 0)));
        }
      }
      return { counts, ok: true };
    }
  } catch {
    // Fall back to individual RPC calls
  }

  const counts: Record<string, number> = {};
  let anyOk = false;
  await Promise.all(
    uniqueIds.map(async cid => {
      const r = await fetchChannelSubCount(cid);
      if (r.ok) {
        counts[cid] = r.count;
        anyOk = true;
      }
    })
  );
  return { counts, ok: anyOk };
}

/**
 * Atomically records a deduplicated view and returns the authoritative DB `views`
 * count so the UI never fakes `+1` when the 30-min dedup window skips incrementing.
 */
export async function recordVideoViewAtomic(
  videoId: string,
  clientViewerKey?: string | null
): Promise<{ ok: boolean; views: number | null; counted: boolean }> {
  if (!client || !videoId) return { ok: false, views: null, counted: false };
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, views: null, counted: false };
  }

  try {
    const { data, error } = await client.rpc("record_video_view", {
      vid: videoId,
      client_viewer_key: clientViewerKey || null
    });
    if (!error && data && typeof data === "object") {
      const payload = data as { views?: number | string; counted?: boolean };
      const viewsNum = Number(payload.views);
      return {
        ok: true,
        views: Number.isFinite(viewsNum) ? Math.max(0, Math.floor(viewsNum)) : null,
        counted: Boolean(payload.counted)
      };
    }

    // Safe fallback if `record_video_view` SQL migration has not been run yet:
    const { error: incErr } = await client.rpc("increment_views", { vid: videoId });
    if (incErr) {
      return { ok: false, views: null, counted: false };
    }
    const { data: vRow } = await client
      .from("videos")
      .select("views")
      .eq("id", videoId)
      .maybeSingle();
    const fallbackViews =
      vRow && typeof (vRow as { views?: unknown }).views === "number"
        ? Math.max(0, Math.floor(Number((vRow as { views: number }).views)))
        : null;
    return { ok: true, views: fallbackViews, counted: false };
  } catch {
    return { ok: false, views: null, counted: false };
  }
}
