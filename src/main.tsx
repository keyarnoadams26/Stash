import React from 'react'
import ReactDOM from 'react-dom/client'
import { ClerkProvider } from '@clerk/react'
import App from './App'
import './styles.css'

const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY

if ('serviceWorker' in navigator) window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => undefined) })

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {clerkPublishableKey
      ? <ClerkProvider publishableKey={clerkPublishableKey}><App /></ClerkProvider>
      : <main className="center"><section className="setup"><h1>STASH authentication setup</h1><p>Set VITE_CLERK_PUBLISHABLE_KEY in your deployment environment to enable sign-in.</p></section></main>}
  </React.StrictMode>
)
