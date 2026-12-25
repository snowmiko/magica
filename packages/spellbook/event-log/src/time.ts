/**
 * Calendar helpers for weekly log files and report headers.
 */

/** Format a date as a zero-padded local `YYYY-MM-DD` day. */
export function formatLocalDay(date: Date): string {
  const year = date.getFullYear().toString().padStart(4, '0')
  const month = (date.getMonth() + 1).toString().padStart(2, '0')
  const day = date.getDate().toString().padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** The Monday of the week containing `date`; this is the stable key of the active weekly file. */
export function weekStamp(date: Date): string {
  const probe = new Date(date.getTime())
  probe.setHours(0, 0, 0, 0)
  const offset = (probe.getDay() + 6) % 7
  probe.setDate(probe.getDate() - offset)
  return formatLocalDay(probe)
}

/** Build the human-readable timezone note included in bug reports. */
export function describeTimeZone(): string {
  try {
    const offsetMinutes = -new Date().getTimezoneOffset()
    const sign = offsetMinutes >= 0 ? '+' : '-'
    const abs = Math.abs(offsetMinutes)
    const hours = Math.floor(abs / 60).toString().padStart(2, '0')
    const minutes = (abs % 60).toString().padStart(2, '0')
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const base = `timestamps: UTC - this machine is UTC${sign}${hours}:${minutes}`
    return zone === undefined || zone === ''
      ? base
      : `${base} (${zone}), so add ${sign}${hours}h for local time`
  } catch {
    return 'timestamps: UTC'
  }
}
