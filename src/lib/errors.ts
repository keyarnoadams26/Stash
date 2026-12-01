// Database and server errors can name tables, columns and rules. Show people a plain
// message instead. Sign-in messages ("Invalid login credentials") are written for users.
export function friendlyError(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const e = error as { name?: string; message?: string; status?: number } | null
  if (/failed to fetch|network/i.test(e?.message || '')) return 'Could not connect. Check your internet and try again.'
  if (e?.name?.startsWith('Auth') && e.message && (e.status ?? 400) < 500) return e.message
  console.error(error)
  return fallback
}
