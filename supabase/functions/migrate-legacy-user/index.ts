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
  const missingConfig = [!issuer && 'CLERK_ISSUER', !clerkSecret && 'CLERK_SECRET_KEY', !url && 'SUPABASE_URL', !service && 'SUPABASE_SERVICE_ROLE_KEY'].filter(Boolean)
  if (missingConfig.length) {
    console.error('Legacy migration missing environment variables:', missingConfig.join(', '))
    return reply({ error: 'Legacy migration configuration is incomplete.', missing: missingConfig }, 503)
  }

  let userId = ''
  try {
    const jwksUrl = Deno.env.get('CLERK_JWKS_URL') || issuer + '/.well-known/jwks.json'
    const jwks = createRemoteJWKSet(new URL(jwksUrl))
    const verified = await jwtVerify(token, jwks, { issuer })
    userId = typeof verified.payload.sub === 'string' ? verified.payload.sub : ''
    if (!userId.startsWith('user_') || verified.payload.role !== 'authenticated') return reply({ error: 'Unauthorized' }, 401)
  } catch {
    return reply({ error: 'Unauthorized' }, 401)
  }

  // Obtain the verified primary email from Clerk itself; never trust a client-supplied email.
  const clerkResponse = await fetch('https://api.clerk.com/v1/users/' + encodeURIComponent(userId), {
    headers: { Authorization: 'Bearer ' + clerkSecret },
  })
  if (!clerkResponse.ok) {
    console.error('Could not retrieve Clerk user for legacy migration', userId, clerkResponse.status)
    return reply({ error: 'Could not verify your account details. Please try again.' }, 502)
  }
  const clerkUser = await clerkResponse.json()
  const primary = Array.isArray(clerkUser.email_addresses)
    ? clerkUser.email_addresses.find((item: { id?: string }) => item.id === clerkUser.primary_email_address_id)
    : null
  const email = typeof primary?.email_address === 'string' ? primary.email_address : ''
  if (!email || primary?.verification?.status !== 'verified') {
    return reply({ success: true, migrated: false, reason: 'No verified primary email to match legacy data.' })
  }

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: legacyId, error: lookupError } = await admin.rpc('stash_legacy_user_id', { p_email: email })
  if (lookupError) {
    console.error('Legacy user lookup failed', userId, lookupError)
    return reply({ error: 'Could not check for existing Stash data. Please try again.' }, 500)
  }
  if (!legacyId || legacyId === userId) return reply({ success: true, migrated: false })

  const { error: profileError } = await admin.from('profiles').update({ id: userId }).eq('id', String(legacyId))
  if (profileError) {
    console.error('Legacy profile migration failed', userId, profileError)
    return reply({ error: 'Your existing profile could not be transferred. Please contact support before continuing.' }, 500)
  }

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
    const { error } = await admin.from(table).update({ user_id: userId }).eq('user_id', String(legacyId))
    if (error) {
      console.error('Legacy Stash data migration failed', table, userId, error)
      return reply({ error: 'Some existing Stash records could not be transferred. Please contact support before continuing.' }, 500)
    }
  }

  const { error: actorError } = await admin.from('stash_activity_log')
    .update({ actor_id: userId })
    .eq('actor_id', String(legacyId))
  if (actorError) {
    console.error('Legacy activity actor migration failed', userId, actorError)
    return reply({ error: 'Some existing account history could not be transferred. Please contact support.' }, 500)
  }

  console.log('Migrated legacy Stash records to Clerk identity', userId)
  return reply({ success: true, migrated: true })
})
