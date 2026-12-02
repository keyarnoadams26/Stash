import { useState } from 'react'
import type { FormEvent } from 'react'
import { useUser } from '@clerk/react'
import { friendlyError } from './lib/errors'

function CodeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <input className="two-step-code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="6-digit code" aria-label="6-digit code" value={value} onChange={e => onChange(e.target.value.replace(/\D/g, ''))} />
}

// Clerk owns MFA factors. The custom STASH settings UI remains in place.
export function TwoStepSettings({ disabled = false }: { disabled?: boolean }) {
  const { user, isLoaded } = useUser()
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const enabled = Boolean(user?.totpEnabled)

  async function run(task: () => Promise<void>) {
    setBusy(true); setError(''); setMessage('')
    try { await task() } catch (e) { setError(friendlyError(e, 'Two-step login could not be changed. Please try again.')) }
    finally { setBusy(false) }
  }

  const start = () => run(async () => {
    if (!user) throw new Error('Sign in again to manage two-step login.')
    const totp = await user.createTOTP()
    if (!totp.secret || !totp.uri) throw new Error('Clerk did not return the authenticator setup details.')
    setSetup({ secret: totp.secret, uri: totp.uri })
    setCode('')
  })

  const confirmOn = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      if (!user) throw new Error('Your session has expired.')
      await user.verifyTOTP({ code })
      await user.reload()
      setSetup(null); setCode('')
      setMessage('Two-step login is on.')
    })
  }

  const turnOff = () => run(async () => {
    if (!user) throw new Error('Your session has expired.')
    await user.disableTOTP()
    await user.reload()
    setCode('')
    setMessage('Two-step login is off.')
  })

  return <div className="settings-card two-step">
    <div><b>Two-step login{enabled ? ' · On' : ' · Off'}</b><p className="muted">Use an authenticator app as an additional sign-in check.</p></div>
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p className="notice">{message}</p>}
    {setup ? <form onSubmit={confirmOn}>
      <p>1. Add this key to your authenticator app manually. Keep it private.</p>
      <code className="two-step-secret">{setup.secret}</code>
      <p>Or copy the authenticator setup URI into an app that supports manual URI import.</p>
      <code className="two-step-secret">{setup.uri}</code>
      <p>2. Enter the current 6-digit code from your authenticator app.</p>
      <CodeInput value={code} onChange={setCode}/>
      <button className="primary settings-action" disabled={busy}>Verify and turn on</button>
      <button type="button" className="two-step-link" onClick={() => setSetup(null)}>Cancel</button>
    </form> : enabled
      ? <button type="button" className="danger-button" disabled={disabled || busy || !isLoaded} onClick={() => void turnOff()}>{busy ? 'Please wait…' : 'Turn off two-step login'}</button>
      : <button type="button" className="primary settings-action" disabled={disabled || busy || !isLoaded || !user} onClick={() => void start()}>{busy ? 'Please wait…' : 'Set up two-step login'}</button>}
  </div>
}
