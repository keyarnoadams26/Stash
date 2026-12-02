import { useState } from 'react'
import type { FormEvent } from 'react'
import { useReverification, useUser } from '@clerk/react'
import { friendlyError } from './lib/errors'

function CodeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <input className="two-step-code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="6-digit code" aria-label="6-digit code" value={value} onChange={e => onChange(e.target.value.replace(/\D/g, ''))} />
}

export function TwoStepSettings({ disabled = false }: { disabled?: boolean }) {
  const { user, isLoaded } = useUser()
  const createTOTP = useReverification(() => user?.createTOTP())
  const disableTOTP = useReverification(() => user?.disableTOTP())
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null)
  const [backupCodes, setBackupCodes] = useState<string[]>([])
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
    const totp = await createTOTP()
    if (!totp?.secret || !totp.uri) throw new Error('Clerk did not return the authenticator setup details.')
    setSetup({ secret: totp.secret, uri: totp.uri })
    setCode('')
  })

  const confirmOn = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      if (!user) throw new Error('Your session has expired.')
      const result = await user.verifyTOTP({ code })
      setBackupCodes(result.backupCodes || [])
      await user.reload()
      setSetup(null); setCode('')
      setMessage('Two-step login is on.')
    })
  }

  const turnOff = () => run(async () => {
    if (!user) throw new Error('Your session has expired.')
    await disableTOTP()
    await user.reload()
    setCode('')
    setBackupCodes([])
    setMessage('Two-step login is off.')
  })

  return <div className="settings-card two-step">
    <div><b>Two-step login{enabled ? ' · On' : ' · Off'}</b><p className="muted">Use an authenticator app as an additional sign-in check. Backup codes are available if you lose access to the app.</p></div>
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p className="notice">{message}</p>}
    {backupCodes.length > 0 && <div className="two-step-backup"><b>Save your backup codes now</b><p className="muted">Each code can be used once if you cannot access your authenticator. Store these somewhere private.</p><div className="two-step-backup-codes">{backupCodes.map((item, i) => <code key={i}>{item}</code>)}</div><button type="button" className="two-step-link" onClick={() => setBackupCodes([])}>I've saved these codes</button></div>}
    {setup ? <form onSubmit={confirmOn}>
      <p>1. Add this key to your authenticator app manually. Keep it private.</p>
      <code className="two-step-secret">{setup.secret}</code>
      <p>Or import this authenticator setup URI into a compatible app.</p>
      <code className="two-step-secret">{setup.uri}</code>
      <p>2. Enter the current 6-digit code from your authenticator app.</p>
      <CodeInput value={code} onChange={setCode}/>
      <button className="primary settings-action" disabled={busy || code.length !== 6}>Verify and turn on</button>
      <button type="button" className="two-step-link" onClick={() => setSetup(null)}>Cancel</button>
    </form> : enabled
      ? <button type="button" className="danger-button" disabled={disabled || busy || !isLoaded} onClick={() => void turnOff()}>{busy ? 'Please wait…' : 'Turn off two-step login'}</button>
      : <button type="button" className="primary settings-action" disabled={disabled || busy || !isLoaded || !user} onClick={() => void start()}>{busy ? 'Please wait…' : 'Set up two-step login'}</button>}
  </div>
}
