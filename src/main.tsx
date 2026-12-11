import React from 'react'
import ReactDOM from 'react-dom/client'
import { ClerkProvider } from '@clerk/react'
import posthog from 'posthog-js'
import App from './App'
import './styles.css'

const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY
const posthogKey = import.meta.env.VITE_POSTHOG_KEY

if (posthogKey) {
  posthog.init(posthogKey, {
    api_host: import.meta.env.VITE_POSTHOG_HOST || 'https://us.i.posthog.com',
    capture_pageview: true,
    capture_pageleave: true,
    autocapture: false,
    disable_session_recording: true,
    respect_dnt: true,
  })
}

if ('serviceWorker' in navigator) window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => undefined) })

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {clerkPublishableKey
      ? <ClerkProvider publishableKey={clerkPublishableKey}><App /></ClerkProvider>
      : <main className="center"><section className="setup"><h1>STASH authentication setup</h1><p>Set VITE_CLERK_PUBLISHABLE_KEY in your deployment environment to enable sign-in.</p></section></main>}
  </React.StrictMode>
)
