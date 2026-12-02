import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from './lib/supabase'
import { friendlyError } from './lib/errors'

// Two-step login with an authenticator app (TOTP), using Supabase Auth.

async function verifiedFactorId() {
  const { data, error } = await supabase!.auth.mfa.listFactors()
  if (error) throw error
  return data.totp.find(f => f.status === 'verified')?.id
}

async function verifyCode(factorId: string, code: string) {
  const { error } = await supabase!.auth.mfa.challengeAndVerify({ factorId, code })
  if (error) throw error
}

function CodeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <input className="two-step-code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="6-digit code" aria-label="6-digit code" value={value} onChange={e => onChange(e.target.value.replace(/\D/g, ''))} />
}

// Shown after the password is accepted, before any account data.
export function TwoStepChallenge({ onVerified }: { onVerified: () => void }) {
  const [code, setCode] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      const id = await verifiedFactorId()
      if (id) await verifyCode(id, code)
      onVerified()
    } catch (err) { setError(friendlyError(err)); setBusy(false) }
  }
  return <main className="auth-shell"><section className="auth-card"><header className="auth-brand"><div className="wordmark">Stash</div><p>Your money. Organised.</p></header><div className="auth-content"><h1>Enter your code</h1><p className="auth-subtitle">Open your authenticator app and type the code for STASH.</p>{error && <div className="error" role="alert">{error}</div>}<form className="auth-form" onSubmit={submit}><CodeInput value={code} onChange={setCode} /><button className="primary" disabled={busy}>{busy ? 'Checking…' : 'Verify'}</button></form><button type="button" className="two-step-link" onClick={() => void supabase?.auth.signOut()}>Sign out</button></div></section></main>
}

// The Settings card that turns two-step login on and off.
export function TwoStepSettings({ disabled = false }: { disabled?: boolean }) {
  const [factorId, setFactorId] = useState<string>()
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string } | null>(null)
  const [turningOff, setTurningOff] = useState(false)
  const [code, setCode] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('')

  useEffect(() => {
    if (disabled || !supabase) return
    verifiedFactorId().then(setFactorId).catch(e => setError(friendlyError(e)))
  }, [disabled])

  async function run(task: () => Promise<void>) {
    setBusy(true); setError(''); setMessage('')
    try { await task() } catch (e) { setError(friendlyError(e, 'Two-step login could not be changed. Please try again.')) }
    setBusy(false)
  }
  const start = () => run(async () => {
    const list = await supabase!.auth.mfa.listFactors()
    if (list.error) throw list.error
    // Clear half-finished attempts, otherwise Supabase refuses a second one.
    for (const f of list.data.all.filter(f => f.status !== 'verified')) await supabase!.auth.mfa.unenroll({ factorId: f.id })
    const { data, error } = await supabase!.auth.mfa.enroll({ factorType: 'totp' })
    if (error) throw error
    const qr = data.totp.qr_code
    setSetup({ id: data.id, qr: qr.startsWith('data:') ? qr : 'data:image/svg+xml;utf8,' + encodeURIComponent(qr), secret: data.totp.secret })
    setCode('')
  })
  const confirmOn = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    await verifyCode(setup!.id, code)
    setFactorId(setup!.id); setSetup(null); setCode(''); setMessage('Two-step login is on.')
  }) }
  const confirmOff = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    await verifyCode(factorId!, code)
    const { error } = await supabase!.auth.mfa.unenroll({ factorId: factorId! })
    if (error) throw error
    await supabase!.auth.refreshSession()
    setFactorId(undefined); setTurningOff(false); setCode(''); setMessage('Two-step login is off.')
  }) }

  return <div className="settings-card two-step">
    <div><b>Two-step login{factorId ? ' · On' : ''}</b><p className="muted">Ask for a code from an authenticator app (such as Google Authenticator) as well as your password.</p></div>
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p className="notice">{message}</p>}
    {setup ? <form onSubmit={confirmOn}>
      <p>1. Scan this with your authenticator app, or type in the key below.</p>
      <img className="two-step-qr" src={setup.qr} alt="QR code for your authenticator app" />
      <code>{setup.secret}</code>
      <p>2. Enter the 6-digit code it shows. If you lose the app, only the STASH administrator can reset this.</p>
      <CodeInput value={code} onChange={setCode} />
      <button className="primary settings-action" disabled={busy}>Turn on</button>
      <button type="button" className="two-step-link" onClick={() => setSetup(null)}>Cancel</button>
    </form> : turningOff ? <form onSubmit={confirmOff}>
      <p>Enter a current code to turn two-step login off.</p>
      <CodeInput value={code} onChange={setCode} />
      <button className="danger-button" disabled={busy}>Turn off</button>
      <button type="button" className="two-step-link" onClick={() => setTurningOff(false)}>Cancel</button>
    </form> : <button type="button" className="primary settings-action" disabled={disabled || busy} onClick={() => factorId ? (setCode(''), setMessage(''), setTurningOff(true)) : void start()}>{factorId ? 'Turn off two-step login' : 'Set up two-step login'}</button>}
  </div>
}
