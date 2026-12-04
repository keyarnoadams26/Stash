import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { Link2, RefreshCw, ShieldCheck, Trash2, PlusCircle } from 'lucide-react'

type BankConnectionRow = {
  id: string
  provider_account_id: string
  display_name: string | null
  institution_name: string | null
  status: string
  last_synced_at: string | null
}
type Candidate = {
  name: string
  amount: number
  currency: string
  frequency: 'weekly' | 'monthly' | 'quarterly' | 'yearly'
  occurrences: number
  lastSeen: string
  accountId: string
}

export default function BankConnection({ session, onSubscriptionsChanged }: { session: Session | null; onSubscriptionsChanged: () => Promise<void> }) {
  const [connections, setConnections] = useState<BankConnectionRow[]>([])
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [transactionCount, setTransactionCount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const plan = session?.user.app_metadata?.stash_plan
  const eligible = plan === 'plus' || plan === 'premium'

  async function loadConnections() {
    if (!supabase || !session) return
    const { data, error: loadError } = await supabase
      .from('stash_bank_connections')
      .select('id,provider_account_id,display_name,institution_name,status,last_synced_at')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: false })
    if (loadError) setError(loadError.message)
    else setConnections((data || []) as BankConnectionRow[])
  }

  useEffect(() => { void loadConnections() }, [session?.user.id])

  async function syncSandbox() {
    if (!supabase || !session) return
    setBusy(true); setError(''); setMessage(''); setCandidates([])
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('banklink-sandbox')
      if (invokeError) throw invokeError
      if (!data || data.mode !== 'sandbox') throw new Error('The bank sandbox returned an unexpected response.')
      const accountIds = new Map<string, string>()
      for (const account of (data.accounts || []) as any[]) {
        const providerId = String(account.id || '')
        if (!providerId) continue
        const { data: saved, error: saveError } = await supabase
          .from('stash_bank_connections')
          .upsert({
            user_id: session.user.id,
            provider: 'banklink',
            provider_account_id: providerId,
            display_name: String(account.displayName || 'Bank account').slice(0, 120),
            institution_name: String(account.institutionName || 'Sandbox bank').slice(0, 120),
            status: 'sandbox',
            last_synced_at: new Date().toISOString()
          }, { onConflict: 'user_id,provider,provider_account_id' })
          .select('id')
          .single()
        if (saveError) throw saveError
        accountIds.set(providerId, saved.id)
      }
      for (const tx of (data.transactions || []) as any[]) {
        const connectionId = accountIds.get(String(tx.accountId))
        if (!connectionId) continue
        const { error: txError } = await supabase.from('stash_bank_transactions').upsert({
          user_id: session.user.id,
          connection_id: connectionId,
          provider_transaction_id: String(tx.providerTransactionId),
          description: String(tx.description || 'Bank transaction').slice(0, 240),
          amount: Number(tx.amount),
          currency: String(tx.currency || 'ZAR').slice(0, 3),
          transaction_date: String(tx.date).slice(0, 10),
          recurring_candidate: Boolean(tx.recurringCandidate)
        }, { onConflict: 'user_id,connection_id,provider_transaction_id' })
        if (txError) throw txError
      }
      setCandidates((data.recurringCandidates || []) as Candidate[])
      setTransactionCount(Number(data.transactionCount || 0))
      setMessage('Sandbox sync complete. These are generated test transactions, not real bank activity.')
      await loadConnections()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not sync the bank sandbox. Check the Banklink test key and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function addCandidate(candidate: Candidate) {
    if (!supabase || !session) return
    setBusy(true); setError(''); setMessage('')
    const { data: existing, error: checkError } = await supabase.from('subscriptions')
      .select('id').eq('user_id', session.user.id).eq('status', 'active').ilike('name', candidate.name).limit(1).maybeSingle()
    if (checkError) { setError(checkError.message); setBusy(false); return }
    if (existing) { setMessage(candidate.name + ' is already in your subscriptions.'); setBusy(false); return }
    const next = new Date(candidate.lastSeen + 'T12:00:00')
    next.setDate(next.getDate() + ({ weekly: 7, monthly: 30, quarterly: 90, yearly: 365 }[candidate.frequency] || 30))
    const paymentDate = [next.getFullYear(), String(next.getMonth() + 1).padStart(2, '0'), String(next.getDate()).padStart(2, '0')].join('-')
    const { error: insertError } = await supabase.from('subscriptions').insert({
      user_id: session.user.id, name: candidate.name.slice(0, 100), price: Math.abs(Number(candidate.amount)),
      currency: candidate.currency || 'ZAR', payment_date: paymentDate, frequency: candidate.frequency,
      category: 'Other', status: 'active'
    })
    if (insertError) setError(insertError.message)
    else { setMessage(candidate.name + ' added. Review its amount and next payment date in Subscriptions.'); await onSubscriptionsChanged() }
    setBusy(false)
  }

  async function disconnect(connection: BankConnectionRow) {
    if (!supabase || !session) return
    if (!window.confirm('Remove this sandbox connection and its imported test transactions?')) return
    setBusy(true); setError(''); setMessage('')
    const { error: txError } = await supabase.from('stash_bank_transactions').delete().eq('connection_id', connection.id).eq('user_id', session.user.id)
    if (txError) { setError(txError.message); setBusy(false); return }
    const { error: deleteError } = await supabase.from('stash_bank_connections').delete().eq('id', connection.id).eq('user_id', session.user.id)
    if (deleteError) setError(deleteError.message)
    else { setConnections(old => old.filter(x => x.id !== connection.id)); setMessage('Sandbox connection removed.') }
    setBusy(false)
  }

  return <section className="hub-card bank-connection-card">
    <h3><Link2 size={17}/> Bank connection</h3>
    <p>Connect a supported bank to identify recurring payments and review them before adding them to STASH.</p>
    {!eligible ? <div className="bank-plan-lock"><ShieldCheck size={18}/><span><b>Plus or Premium required</b><small>Bank connection is included with both paid plans.</small></span></div> : <>
      <div className="bank-security-note"><ShieldCheck size={17}/><span>Banklink handles bank access. STASH does not ask for or store your online banking password.</span></div>
      <div className="bank-sandbox-banner"><b>Sandbox testing</b><span>Uses generated test accounts and transactions only. Real bank linking is not enabled yet.</span></div>
      <button className="bank-connect-button" onClick={() => void syncSandbox()} disabled={busy}>
        <RefreshCw size={16} className={busy ? 'bank-spin' : ''}/>{busy ? 'Syncing test data…' : 'Run bank connection test'}
      </button>
      {error && <p className="error">{error}</p>}
      {message && <p className="hub-message">{message}</p>}
      {connections.length > 0 && <div className="bank-account-list"><b>Connected test accounts</b>{connections.map(account => <div className="bank-account-row" key={account.id}>
        <span><strong>{account.display_name || 'Bank account'}</strong><small>{account.institution_name || 'Banklink'} · {account.status === 'sandbox' ? 'Sandbox' : account.status}{account.last_synced_at ? ' · Synced ' + new Date(account.last_synced_at).toLocaleString() : ''}</small></span>
        <button type="button" aria-label="Remove sandbox connection" onClick={() => void disconnect(account)} disabled={busy}><Trash2 size={15}/></button>
      </div>)}</div>}
      {transactionCount > 0 && <p className="bank-count">{transactionCount} generated transactions processed in the latest sync.</p>}
      {candidates.length > 0 && <div className="bank-candidates"><b>Possible recurring payments</b><p>These are suggestions, not confirmed subscriptions. Check each one before adding it.</p>{candidates.map((candidate, i) => <div className="bank-candidate" key={candidate.name + candidate.accountId + i}>
        <span><strong>{candidate.name}</strong><small>{candidate.frequency} · {candidate.occurrences} transactions · Last seen {candidate.lastSeen}</small></span>
        <span className="bank-candidate-action"><b>{candidate.currency} {Math.abs(Number(candidate.amount)).toFixed(2)}</b><button type="button" onClick={() => void addCandidate(candidate)} disabled={busy}><PlusCircle size={14}/> Add</button></span>
      </div>)}</div>}
    </>}
    <p className="hub-footnote">Live bank access requires a verified Banklink organisation, its production API setup and a customer-key saved connection. No real account data is accessed in this test mode.</p>
  </section>
}
