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

  const issuer = Deno.env.get('CLERK_ISSUER')?.replace(/\/$/, '')
  const clerkSecret = Deno.env.get('CLERK_SECRET_KEY')
  const url = Deno.env.get('SUPABASE_URL')
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!issuer || !clerkSecret || !url || !service) return reply({ error: 'Account deletion is not configured.' }, 503)

  let userId = ''
  try {
    const jwksUrl = Deno.env.get('CLERK_JWKS_URL') || issuer + '/.well-known/jwks.json'
    const jwks = createRemoteJWKSet(new URL(jwksUrl))
    const verified = await jwtVerify(token, jwks, { issuer })
    userId = typeof verified.payload.sub === 'string' ? verified.payload.sub : ''
    if (!userId.startsWith('user_') || verified.payload.role !== 'authenticated') {
      return reply({ error: 'Unauthorized' }, 401)
    }
  } catch {
    return reply({ error: 'Unauthorized' }, 401)
  }

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } })

  // Remove the user's avatar from private storage before removing the identity.
  const { data: files, error: listError } = await admin.storage.from('profile-pictures').list(userId, { limit: 100 })
  if (listError) {
    console.error('Could not list profile images for account deletion', userId, listError)
    return reply({ error: 'Account data could not be fully removed. Please try again.' }, 500)
  }
  if (files?.length) {
    const paths = files.filter(file => file.name && file.id).map(file => userId + '/' + file.name)
    if (paths.length) {
      const { error } = await admin.storage.from('profile-pictures').remove(paths)
      if (error) {
        console.error('Could not remove profile images for account deletion', userId, error)
        return reply({ error: 'Account data could not be fully removed. Please try again.' }, 500)
      }
    }
  }

  // Delete dependent and user-owned rows first. Activity log is last because
  // database triggers can append an entry while other records are being removed.
  const tables = [
    'payment_history',
    'stash_verified_savings',
    'stash_bank_transactions',
    'subscriptions',
    'stash_bank_connections',
    'stash_budgets',
    'stash_notification_preferences',
    'stash_push_subscriptions',
    'stash_notification_log',
    'stash_activity_log',
  ]
  for (const table of tables) {
    const { error } = await admin.from(table).delete().eq('user_id', userId)
    if (error) {
      console.error('Account data cleanup failed', table, userId, error)
      return reply({ error: 'Account data could not be fully removed. Please try again.' }, 500)
    }
  }

  const { error: profileError } = await admin.from('profiles').delete().eq('id', userId)
  if (profileError) {
    console.error('Account profile cleanup failed', userId, profileError)
    return reply({ error: 'Account data could not be fully removed. Please try again.' }, 500)
  }

  // Delete the Clerk identity last so a transient database/storage error never
  // leaves an active identity with inaccessible orphaned account data.
  const clerkResponse = await fetch('https://api.clerk.com/v1/users/' + encodeURIComponent(userId), {
    method: 'DELETE',
    headers: { Authorization: 'Bearer ' + clerkSecret },
  })
  if (!clerkResponse.ok && clerkResponse.status !== 404) {
    console.error('Clerk account deletion failed', userId, clerkResponse.status)
    return reply({ error: 'Your data was removed, but the sign-in account could not be closed. Please contact support.' }, 502)
  }

  console.log('Clerk account and Stash user data deleted', userId)
  return reply({ success: true })
})
