import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import type { EventLogService } from '@meiyukichan/dsh-magica-spellbook-contract'
import { describe, it } from 'node:test'
import { after } from 'node:test'
import ToolkitProvider from '@meiyukichan/dsh-magica-toolkit'
import EventLogProvider from '../src/index.ts'

const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

describe('event-log Service Provider', () => {
  it('stays PENDING when loaded first and activates after toolkit arrives', async () => {
    const root = new Context()
    const eventLogFiber = root.plugin(EventLogProvider)
    assert.equal(eventLogFiber.state, 0)
    assert.equal(root.get('magicaEventLog'), undefined)
    const toolkitFiber = await root.plugin(ToolkitProvider)
    assert.equal(eventLogFiber.state, 2)
    assert.ok(root.get('magicaEventLog'))
    await eventLogFiber
    await eventLogFiber.dispose()
    await toolkitFiber.dispose()
  })

  it('waits for toolkit and provides both createEventLogger and sanitize', async () => {
    const root = new Context()
    const toolkitFiber = await root.plugin(ToolkitProvider)
    const eventLogFiber = await root.plugin(EventLogProvider)
    const service = root.get('magicaEventLog') as EventLogService | undefined
    assert.ok(service)
    assert.equal(typeof service.createEventLogger, 'function')
    assert.equal(typeof service.create, 'function')
    assert.equal(typeof service.sanitize, 'function')

    const dir = mkdtempSync(join(tmpdir(), 'event-log-service-'))
    dirs.push(dir)
    const log = service.createEventLogger('demo', dir)
    log.logEvent('warn', 'demo-event', 'password=secret')
    await log.flush()
    assert.match(log.readPersistentLog(1)[0] ?? '', /demo-event/)
    assert.match(log.exportLogs({ plugin: 'demo' }), /password=\*\*\*/)
    assert.equal(service.sanitize('token=secret'), 'token=***')

    log.dispose()
    await eventLogFiber.dispose()
    await toolkitFiber.dispose()
  })
})
