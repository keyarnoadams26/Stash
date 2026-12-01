const pad = (n: number) => String(n).padStart(2, '0')
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** Today's date in the user's own time zone, as YYYY-MM-DD. */
export const localToday = () => iso(new Date())

/** The payment date one billing period later. Month-end dates stay in the right month (31 Jan -> 28 Feb). */
export function nextPaymentDate(date: string, frequency = 'monthly') {
  const d = new Date(date + 'T12:00:00')
  if (frequency === 'weekly') {
    d.setDate(d.getDate() + 7)
    return iso(d)
  }
  const months = frequency === 'yearly' ? 12 : frequency === 'quarterly' ? 3 : 1
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + months)
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
  return iso(d)
}
