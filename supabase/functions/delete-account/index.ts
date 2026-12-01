import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4'

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_ORIGIN') || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  // Browsers send OPTIONS first; without this answer the app cannot call the function.
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405)
  const auth = req.headers.get('Authorization')
  if (!auth) return reply({ error: 'Unauthorized' }, 401)
  const url = Deno.env.get('SUPABASE_URL')!
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } } })
  const { data: { user }, error: userError } = await userClient.auth.getUser()
  if (userError || !user) return reply({ error: 'Unauthorized' }, 401)
  if (needsSecondStep(auth, user)) return reply({ error: 'Two-step login required.' }, 403)
  const admin = createClient(url, service)
  const { error } = await admin.auth.admin.deleteUser(user.id)
  if (error) {
    console.error('Account deletion failed', user.id, error)
    return reply({ error: 'Account deletion failed.' }, 500)
  }
  console.log('Account deleted', user.id)
  return reply({ success: true })
})

// True when the account has two-step login on but this session only used the password.
// Call only after auth.getUser() has accepted the token.
function needsSecondStep(auth: string, user: any) {
  if (!user.factors?.some((f: any) => f.status === 'verified')) return false
  try {
    const part = auth.split(' ')[1].split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(part + '='.repeat((4 - part.length % 4) % 4))).aal !== 'aal2'
  } catch { return true }
}
