import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const url = Deno.env.get('SUPABASE_URL')!
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const resendKey = Deno.env.get('RESEND_API_KEY')
  const from = Deno.env.get('STASH_FROM_EMAIL')
  if (!resendKey || !from) return json({ error: 'Email provider is not configured.' }, 503)
  const admin = createClient(url, service)

  // Scheduled run: sends to everyone who switched email reminders on.
  const cronSecret = Deno.env.get('STASH_CRON_SECRET')
  const givenSecret = req.headers.get('x-cron-secret')
  if (givenSecret !== null) {
    if (!cronSecret || givenSecret !== cronSecret) return new Response('Unauthorized', { status: 401 })
    let sent = 0, failed = 0
    for (let page = 0; ; page += 500) {
      const { data: prefs, error } = await admin.from('stash_notification_preferences').select('user_id,reminder_days').eq('email_enabled', true).order('user_id').range(page, page + 499)
      if (error) return json({ error: error.message }, 500)
      for (const pref of prefs || []) {
        try {
          const { data } = await admin.auth.admin.getUserById(pref.user_id)
          const user = data?.user
          if (!user?.email || !user.email_confirmed_at) continue
          const result = await remind(admin, admin, user.id, user.email, pref.reminder_days, resendKey, from)
          sent += result.sent
          failed += result.failed
        } catch (e) {
          console.error('Reminder failed for a user', e)
          failed++
        }
      }
      if (!prefs || prefs.length < 500) break
    }
    return json({ sent, failed }, failed ? 502 : 200)
  }

  // Signed-in user: sends only their own reminders.
  const auth = req.headers.get('Authorization')
  if (!auth) return new Response('Unauthorized', { status: 401 })
  const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } } })
  const { data: { user }, error: authError } = await userClient.auth.getUser()
  if (authError || !user?.email || !user.email_confirmed_at) return new Response('Verified email required', { status: 401 })
  const { data: prefs } = await userClient.from('stash_notification_preferences').select('*').eq('user_id', user.id).maybeSingle()
  if (!prefs?.email_enabled) return json({ sent: 0, reason: 'Email reminders are disabled.' })
  try {
    return json(await remind(userClient, admin, user.id, user.email, prefs.reminder_days, resendKey, from))
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Reminders failed.' }, 400)
  }
})

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

// `db` reads the subscriptions. It is always filtered by user, because the admin client skips row security.
async function remind(db: any, admin: any, userId: string, email: string, reminderDays: number, resendKey: string, from: string) {
  const { data: subscriptions, error } = await db.from('subscriptions').select('id,name,price,currency,payment_date,trial_end,status').eq('user_id', userId).eq('status','active')
  if (error) throw new Error(error.message)
  const today = new Date()
  const dateOnly = today.toISOString().slice(0,10)
  const due = (subscriptions || []).flatMap((s: any) => {
    const events: any[] = []
    const days = Math.ceil((new Date(s.payment_date+'T12:00:00Z').getTime()-new Date(dateOnly+'T12:00:00Z').getTime())/86400000)
    if (days >= 0 && days <= reminderDays) events.push({ key: 'payment:'+s.id+':'+s.payment_date, title: s.name+' payment due '+s.payment_date, amount: s.price+' '+s.currency })
    if (s.trial_end) {
      const trialDays = Math.ceil((new Date(s.trial_end+'T12:00:00Z').getTime()-new Date(dateOnly+'T12:00:00Z').getTime())/86400000)
      if (trialDays >= 0 && trialDays <= reminderDays) events.push({ key: 'trial:'+s.id+':'+s.trial_end, title: s.name+' free trial ends '+s.trial_end, amount: '' })
    }
    return events
  })
  let sent = 0, failed = 0
  for (const item of due) {
    const { data: existing } = await admin.from('stash_notification_log').select('id').eq('user_id',userId).eq('event_key',item.key).eq('channel','email').maybeSingle()
    if (existing) continue
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer '+resendKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [email], subject: 'STASH reminder: '+item.title, text: item.title+(item.amount?' — '+item.amount:'')+'\n\nOpen STASH to review your subscription.' }),
    })
    if (!response.ok) { failed++; continue }
    await admin.from('stash_notification_log').insert({ user_id:userId, event_key:item.key, channel:'email' })
    sent++
  }
  return { sent, failed }
}
