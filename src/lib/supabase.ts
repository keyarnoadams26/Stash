import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

let clerkTokenGetter: (() => Promise<string | null>) | null = null
export function setClerkTokenGetter(getter: (() => Promise<string | null>) | null) {
  clerkTokenGetter = getter
}

export const isSupabaseConfigured = Boolean(url && key && !url.includes('YOUR_PROJECT_ID'))
export const supabase = isSupabaseConfigured
  ? createClient(url, key, {
      accessToken: async () => clerkTokenGetter ? await clerkTokenGetter() : null,
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    })
  : null
