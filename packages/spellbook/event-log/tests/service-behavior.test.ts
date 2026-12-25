import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import type { EventLogService } from '@meiyukichan/dsh-magica-spellbook-contract'
import EventLogProvider from '../src/index.ts'

const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'event-log-behavior-'))
  dirs.push(dir)
  return dir
}

const LOGGER_METHODS = ['logEvent', 'exportLogs', 'readPersistentLog', 'flush', 'dispose'] as const

describe('ctx.magicaEventLog behavior', () => {
  it('keeps every old EventLogger service method', async () => {
    const root = new Context()
    const dir = tempDir()
    root.provide('magicaToolkit', { dshHomePath: (...segments: string[]) => join(dir, ...segments) })
    const fiber = await root.plugin(EventLogProvider)
    const service = root.get('magicaEventLog') as EventLogService | undefined
    assert.ok(service)
    const log = service.createEventLogger('demo')
    for (const name of LOGGER_METHODS) {
      assert.equal(typeof log[name], 'function', `${name} must remain on EventLogger`)
    }
    log.logEvent('info', 'boot', 'started')
    await log.flush()
    const files = readdirSync(join(dir, 'logs', 'demo')).filter(name => name.startsWith('log-'))
    assert.equal(files.length, 1)
    assert.match(readFileSync(join(dir, 'logs', 'demo', files[0] ?? ''), 'utf8'), /"event":"boot"/)
    log.dispose()
    await fiber.dispose()
  })

  it('default root comes from toolkit.dshHomePath and create alias accepts options', async () => {
    const root = new Context()
    const dir = tempDir()
    root.provide('magicaToolkit', { dshHomePath: (...segments: string[]) => join(dir, ...segments) })
    const fiber = await root.plugin(EventLogProvider)
    const service = root.get('magicaEventLog') as EventLogService | undefined
    assert.ok(service)

    const fromAlias = service.create('demo', {})
    fromAlias.logEvent('info', 'alias', 'ok')
    await fromAlias.flush()
    assert.equal(readdirSync(join(dir, 'logs', 'demo')).filter(name => name.startsWith('log-')).length, 1)

    const explicit = tempDir()
    const fromExplicit = service.create('other', { rootDir: explicit })
    fromExplicit.logEvent('warn', 'explicit', 'ok')
    await fromExplicit.flush()
    assert.equal(readdirSync(explicit).filter(name => name.startsWith('log-')).length, 1)

    fromAlias.dispose()
    fromExplicit.dispose()
    await fiber.dispose()
  })

  it('provider disposal disposes child loggers', async () => {
    const root = new Context()
    const dir = tempDir()
    root.provide('magicaToolkit', { dshHomePath: (...segments: string[]) => join(dir, ...segments) })
    const fiber = await root.plugin(EventLogProvider)
    const service = root.get('magicaEventLog') as EventLogService | undefined
    assert.ok(service)
    const log = service.createEventLogger('demo')
    log.logEvent('info', 'before', 'x')
    await log.flush()
    await fiber.dispose()
    log.logEvent('info', 'after', 'y')
    await new Promise(resolve => setTimeout(resolve, 20))
    const files = readdirSync(join(dir, 'logs', 'demo')).filter(name => name.startsWith('log-'))
    const text = readFileSync(join(dir, 'logs', 'demo', files[0] ?? ''), 'utf8')
    assert.match(text, /"event":"before"/)
    assert.doesNotMatch(text, /"event":"after"/)
  })
})
