import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4'
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5.9.6'

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_ORIGIN') || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405)

  const authorization = req.headers.get('Authorization') || ''
  const token = authorization.replace(/^Bearer\s+/i, '')
  if (!token || token === authorization) return reply({ error: 'Unauthorized' }, 401)

  const issuer = Deno.env.get('CLERK_ISSUER')
  const clerkSecret = Deno.env.get('CLERK_SECRET_KEY')
  const url = Deno.env.get('SUPABASE_URL')
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!issuer || !clerkSecret || !url || !service) return reply({ error: 'Account deletion is not configured.' }, 503)

  let userId: string
  try {
    const jwksUrl = Deno.env.get('CLERK_JWKS_URL') || issuer.replace(/\/$/, '') + '/.well-known/jwks.json'
    const jwks = createRemoteJWKSet(new URL(jwksUrl))
    const verified = await jwtVerify(token, jwks, { issuer: issuer.replace(/\/$/, '') })
    userId = verified.payload.sub || ''
    if (!userId.startsWith('user_')) return reply({ error: 'Unauthorized' }, 401)
  } catch {
    return reply({ error: 'Unauthorized' }, 401)
  }

  const clerkResponse = await fetch('https://api.clerk.com/v1/users/' + encodeURIComponent(userId), {
    method: 'DELETE',
    headers: { Authorization: 'Bearer ' + clerkSecret },
  })
  if (!clerkResponse.ok && clerkResponse.status !== 404) {
    console.error('Clerk account deletion failed', userId, clerkResponse.status)
    return reply({ error: 'Account deletion failed. Please try again.' }, 502)
  }

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } })
  const tables = [
    'subscriptions',
    'payment_history',
    'stash_budgets',
    'stash_notification_preferences',
    'stash_push_subscriptions',
    'stash_bank_connections',
    'stash_bank_transactions',
    'stash_notification_log',
    'stash_verified_savings',
    'stash_activity_log',
  ]
  for (const table of tables) {
    const { error } = await admin.from(table).delete().eq('user_id', userId)
    if (error && error.code !== '42P01') {
      console.error('Account data cleanup failed', table, userId, error)
      return reply({ error: 'Account was closed, but some stored data needs administrator cleanup.' }, 500)
    }
  }

  console.log('Clerk account deleted and user data cleanup requested', userId)
  return reply({ success: true })
})
