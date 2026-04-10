import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const DEFAULT_SUPABASE_URL = "";
const DEFAULT_SUPABASE_ANON_KEY = "";

function readRuntimeConfig() {
  const runtime = window.__APP_CONFIG__ || {};
  return {
    supabaseUrl: runtime.supabaseUrl || localStorage.getItem("supabase_url") || DEFAULT_SUPABASE_URL,
    supabaseAnonKey: runtime.supabaseAnonKey || localStorage.getItem("supabase_anon_key") || DEFAULT_SUPABASE_ANON_KEY,
  };
}

export function getSupabaseConfig() {
  const config = readRuntimeConfig();
  if (!config.supabaseUrl || !config.supabaseAnonKey) {
    throw new Error("supabase_not_configured");
  }
  return config;
}

let _supabase = null;

export function getSupabase() {
  if (_supabase) return _supabase;
  const { supabaseUrl, supabaseAnonKey } = getSupabaseConfig();
  _supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return _supabase;
}

export async function healthcheckSupabase() {
  const supabase = getSupabase();
  const { error } = await supabase.from("app_settings").select("key").limit(1);
  if (error && error.code !== "PGRST116") {
    throw error;
  }
  return true;
}
