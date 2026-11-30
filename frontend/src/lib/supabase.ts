import { createClient } from "@supabase/supabase-js";

function isConfiguredEnvValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return !(
    lower.includes("your-") ||
    lower.includes("your_") ||
    lower.includes("your-project-ref") ||
    lower.includes("placeholder") ||
    lower.includes("changeme")
  );
}

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
const supabaseAnonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();

export const isSupabaseConfigured =
  isConfiguredEnvValue(supabaseUrl) && isConfiguredEnvValue(supabaseAnonKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
