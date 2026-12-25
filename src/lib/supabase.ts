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

const isRetryableError = (err: unknown): boolean => {
  if (err instanceof DOMException && err.name === "AbortError") return false;
  if (err instanceof TypeError) return true;
  const msg = err instanceof Error ? err.message : String(err || "");
  return /failed to fetch|networkerror|load failed|network request failed|timed out/i.test(msg);
};

/**
 * Resilient fetch wrapper for mobile browsers and Android WebView/APK builds:
 * - Enforces CORS mode and client headers
 * - Adds a 15s request timeout without overriding caller AbortSignals
 * - Retries transient network errors and 502/503/504 responses on idempotent GET/HEAD requests
 */
const fetchWithRetry: typeof fetch = async (input, init) => {
  const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
  const canRetry = method === "GET" || method === "HEAD";
  const maxAttempts = canRetry ? 3 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const callerSignal = init?.signal;
    const onCallerAbort = () => controller.abort();
    if (callerSignal) {
      if (callerSignal.aborted) {
        controller.abort();
      } else {
        callerSignal.addEventListener("abort", onCallerAbort, { once: true });
      }
    }
    const timeoutId = globalThis.setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(input, {
        ...init,
        mode: init?.mode || "cors",
        cache: canRetry ? "no-cache" : init?.cache,
        signal: controller.signal
      });
      globalThis.clearTimeout(timeoutId);
      if (callerSignal) callerSignal.removeEventListener("abort", onCallerAbort);

      if (canRetry && attempt < maxAttempts && (response.status === 502 || response.status === 503 || response.status === 504)) {
        await sleep(500 * attempt);
        continue;
      }
      return response;
    } catch (err) {
      globalThis.clearTimeout(timeoutId);
      if (callerSignal) callerSignal.removeEventListener("abort", onCallerAbort);

      if (canRetry && attempt < maxAttempts && !callerSignal?.aborted && isRetryableError(err)) {
        await sleep(500 * attempt);
        continue;
      }
      throw err;
    }
  }

  throw new TypeError("Failed to fetch");
};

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
  if (/abort|timed out/i.test(msg)) {
    return "No connection";
  }
  return msg || "No connection";
}

let client: SupabaseClient | null = null;
let initError: string | null = null;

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
          storage: typeof window !== "undefined" ? window.localStorage : undefined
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
 * Privacy-safe subscriber count lookup.
 * Strictly uses the aggregate SECURITY DEFINER RPC `get_channel_sub_count`
 * so `public.subscriptions` rows stay private to each user.
 */
export async function getChannelSubCount(channelId: string): Promise<number> {
  if (!client || !channelId) return 0;
  try {
    const { data, error } = await client.rpc("get_channel_sub_count", {
      target_channel_id: channelId
    });
    if (error) {
      console.warn("get_channel_sub_count RPC error:", error.message);
      return 0;
    }
    if (typeof data === "number" && Number.isFinite(data)) return data;
    if (typeof data === "string" && data !== "") {
      const parsed = Number(data);
      if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
  } catch (err) {
    console.warn("get_channel_sub_count RPC failed:", err);
    return 0;
  }
}
