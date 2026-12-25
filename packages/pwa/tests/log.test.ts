/**
 * Optional event-log service: use it when present, stay silent when absent, and retry late providers.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import type { Context } from '@deepseek-ai/cordis'
import type { EventLogService, EventLogger } from '@meiyukichan/dsh-magica-spellbook-contract'

import { createPwaLogger } from '../src/log.ts'

test('createPwaLogger stays silent without the optional event-log service', () => {
  const ctx = { get: () => undefined } as unknown as Context
  const log = createPwaLogger(ctx)
  assert.doesNotThrow(() => log('warn', 'no-service'))
})

test('createPwaLogger uses an event-log service that mounts later', () => {
  const calls: Array<[string, string, string]> = []
  const eventLogger = {
    logEvent(level: string, event: string, detail: string) {
      calls.push([level, event, detail])
    },
  } as unknown as EventLogger
  const service = {
    createEventLogger() {
      return eventLogger
    },
  } as unknown as EventLogService

  let mounted: EventLogService | undefined
  const ctx = { get: () => mounted } as unknown as Context
  const log = createPwaLogger(ctx)
  log('info', 'before-service')
  mounted = service
  log('warn', 'after-service', 'detail')

  assert.deepEqual(calls, [['warn', 'after-service', 'detail']])
})
