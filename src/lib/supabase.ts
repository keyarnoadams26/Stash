import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const isSupabaseConfigured = Boolean(url && key && !url.includes('YOUR_PROJECT_ID'))
export const supabase = isSupabaseConfigured ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }) : null
// Used only for Google/Apple sign-in inside the Android app. PKCE means a stray link opened by another app cannot sign someone in.
export const supabaseNative = isSupabaseConfigured ? createClient(url, key, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'stash-native-oauth' } }) : null
