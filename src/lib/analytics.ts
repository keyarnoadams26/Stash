import posthog from 'posthog-js'

/** Product analytics only: never pass names, emails, amounts, payment details, or free-text fields. */
export function trackStash(event: string, properties: Record<string, string | number | boolean> = {}) {
  if (!import.meta.env.VITE_POSTHOG_KEY) return
  posthog.capture(event, properties)
}
