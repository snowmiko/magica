import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { createEventLogger, sanitize } from '../src/logger.ts'

const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'event-log-storage-'))
  dirs.push(dir)
  return dir
}
function weekKey(date: Date): string {
  const tmp = new Date(date.getTime())
  tmp.setHours(0, 0, 0, 0)
  tmp.setDate(tmp.getDate() - ((tmp.getDay() + 6) % 7))
  const y = tmp.getFullYear().toString().padStart(4, '0')
  const m = (tmp.getMonth() + 1).toString().padStart(2, '0')
  const d = tmp.getDate().toString().padStart(2, '0')
  return `${y}-${m}-${d}`
}

describe('event-log persistence edge cases', () => {
  it('uses DSH_HOME when rootDir is omitted', async () => {
    const dir = tempDir()
    const old = process.env['DSH_HOME']
    process.env['DSH_HOME'] = dir
    const log = createEventLogger('standalone')
    try {
      log.logEvent('info', 'default-root', 'ok')
      await log.flush()
      assert.equal(existsSync(join(dir, 'logs', 'standalone')), true)
      assert.equal(readdirSync(join(dir, 'logs', 'standalone')).filter(name => name.startsWith('log-')).length, 1)
    } finally {
      log.dispose()
      if (old === undefined) delete process.env['DSH_HOME']
      else process.env['DSH_HOME'] = old
    }
  })

  it('removes old weekly files but keeps unrelated files', () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'log-2020-01-01.ndjson'), 'old\n')
    writeFileSync(join(dir, 'keep.txt'), 'keep')
    const log = createEventLogger('demo', dir)
    log.dispose()
    assert.equal(existsSync(join(dir, 'log-2020-01-01.ndjson')), false)
    assert.equal(existsSync(join(dir, 'keep.txt')), true)
  })

  it('trims a weekly file above 256 KiB by whole lines', async () => {
    const dir = tempDir()
    const file = join(dir, `log-${weekKey(new Date())}.ndjson`)
    const lines = Array.from({ length: 900 }, (_, index) =>
      JSON.stringify({ at: new Date().toISOString(), level: 'info', event: 'bulk', detail: `line-${index}-${'x'.repeat(500)}` }))
    writeFileSync(file, `${lines.join('\n')}\n`)
    assert.ok(statSync(file).size > 256 * 1024)

    const log = createEventLogger('demo', dir)
    log.logEvent('warn', 'after-trim', 'kept')
    await log.flush()
    assert.ok(statSync(file).size < 256 * 1024)
    const text = readFileSync(file, 'utf8')
    assert.match(text, /"event":"after-trim"/)
    assert.equal(text.trimEnd().split('\n').every(line => {
      try { JSON.parse(line); return true } catch { return false }
    }), true)
    log.dispose()
  })

  it('exportLogs includes snapshot and previous-session sections', () => {
    const dir = tempDir()
    const log = createEventLogger('demo', dir)
    log.logEvent('warn', 'one', 'detail')
    const report = log.exportLogs({ plugin: 'demo', version: '1' }, ['profile-a'], ['prior-a'])
    assert.match(report, /plugin: demo/)
    assert.match(report, /## profile state\nprofile-a/)
    assert.match(report, /## previous sessions \(persisted log\)\nprior-a/)
    assert.match(report, /## events this session\n.*\[warn\] one: detail/)
    log.dispose()
  })

  it('sanitize replaces the user home and keeps reading after dispose', () => {
    const dir = tempDir()
    assert.match(sanitize(`path ${homedir()}\\project`), /path ~\\project/)
    const log = createEventLogger('demo', dir)
    log.dispose()
    log.logEvent('info', 'after', 'buffered')
    assert.match(log.exportLogs({}), /after: buffered/)
  })
})
