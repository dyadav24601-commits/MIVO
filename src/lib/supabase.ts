import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const supabaseKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

let client: SupabaseClient | null = null;
let initError: string | null = null;

if (supabaseUrl && supabaseKey) {
  try {
    client = createClient(supabaseUrl, supabaseKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: "mivo-auth-token",
        storage: typeof window !== "undefined" ? window.localStorage : undefined
      }
    });
  } catch (err) {
    initError = err instanceof Error ? err.message : "Invalid Supabase configuration.";
    console.error("Supabase init error:", err);
  }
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
