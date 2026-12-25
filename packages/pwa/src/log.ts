/**
 * Optional diagnostic logging: consume the event-log service when the profile provides it.
 * The PWA is an independent plugin (it registers no service), so it must still load without event-log.
 * @module dsh-magica-pwa/log
 */
import type { Context } from '@deepseek-ai/cordis'
import type { EventLogService, EventLogger, LogLevel } from '@meiyukichan/dsh-magica-spellbook-contract'

export type PwaLogger = (level: LogLevel, event: string, detail?: string) => void

interface ServiceHost {
  get(name: string): unknown
}

/** Create a lazy logger: retry service lookup until event-log appears, otherwise stay silent. */
export function createPwaLogger(ctx: Context): PwaLogger {
  const host = ctx as unknown as ServiceHost
  let logger: EventLogger | undefined
  return (level, event, detail = '') => {
    try {
      if (logger === undefined) {
        const service = host.get('magicaEventLog') as EventLogService | undefined
        logger = service?.createEventLogger('dsh-magica-pwa')
      }
      logger?.logEvent(level, event, detail)
    } catch {
      // Logging is strictly diagnostic; a failure must never take down the host.
    }
  }
}
