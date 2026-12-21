import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function isConfiguredValue(value: string | undefined, placeholder: string): value is string {
  return Boolean(value && value.trim() && !value.includes(placeholder));
}

const rawUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const rawPublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const rawAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const supabaseUrl = isConfiguredValue(rawUrl, 'YOUR_PROJECT') ? rawUrl.trim().replace(/\/+$/, '') : '';
const supabaseKey = isConfiguredValue(rawPublishableKey, 'YOUR_SUPABASE_PUBLISHABLE_KEY')
  ? rawPublishableKey.trim()
  : isConfiguredValue(rawAnonKey, 'YOUR_SUPABASE_ANON_KEY')
  ? rawAnonKey.trim()
  : '';

/** Single app-wide Supabase client; every shop's rows are isolated via `shop_id` + RLS. */
export const supabase: SupabaseClient | null =
  supabaseUrl && supabaseKey
    ? createClient(supabaseUrl, supabaseKey, {
        auth: {
          storage: AsyncStorage,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
        },
      })
    : null;

export function isSupabaseConfigured(): boolean {
  return Boolean(supabase);
}
