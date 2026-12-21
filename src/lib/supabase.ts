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
