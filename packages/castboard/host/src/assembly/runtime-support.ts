/**
 * Shared assembly helpers: event log bridges, env switches and model normalization.
 *
 * @module dsh-magica-castboard/host/assembly/runtime-support
 */
import { eventLog } from '../shared/event-log.ts'
import type { ResolvedModel } from '../shared/default-model.ts'

export function note(level: 'info' | 'warn', event: string, detail?: string): void {
  eventLog(level, event, detail ?? '')
}

export function noteAny(level: 'info' | 'warn', event: string, detail?: unknown): void {
  if (detail === undefined) {
    note(level, event)
    return
  }
  note(level, event, typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600))
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function modelOf(value: ResolvedModel | undefined): ResolvedModel | undefined {
  return value === undefined || value.provider === '' || value.model === '' ? undefined : value
}

/** Off switches accept the same spellings as raw (`off`/`0`/`false`/`no`). */
export function envOff(...names: readonly string[]): boolean {
  for (const name of names) {
    const value = (process.env[name] ?? '').trim().toLowerCase()
    if (value !== '' && (value === 'off' || value === '0' || value === 'false' || value === 'no')) return true
  }
  return false
}

/** Positive integer override. */
export function envInt(names: readonly string[]): number | undefined {
  for (const name of names) {
    const value = Number.parseInt(process.env[name] ?? '', 10)
    if (Number.isFinite(value) && value > 0) return value
  }
  return undefined
}
