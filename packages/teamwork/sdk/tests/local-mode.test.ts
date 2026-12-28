import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import EventLogProvider from '@meiyukichan/dsh-magica-event-log'
import ToolkitProvider from '@meiyukichan/dsh-magica-toolkit'
import TeamworkAuthProvider from '@meiyukichan/dsh-magica-teamwork-auth'
import TeamworkSdkProvider from '../src/index.ts'

const previousData = process.env.DSH_TEAMWORK_DATA
const previousHome = process.env.DSH_TEAMWORK_HOME
const previousUrl = process.env.DSH_TEAMWORK_URL
const previousDshHome = process.env.DSH_HOME

test('SDK local mode auto-starts the local server when no remote is configured', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-teamwork-local-mode-'))
  process.env.DSH_TEAMWORK_DATA = dir
  process.env.DSH_TEAMWORK_HOME = join(dir, 'home')
  process.env.DSH_HOME = dir
  delete process.env.DSH_TEAMWORK_URL
  writeFileSync(join(dir, 'config.json'), JSON.stringify({
    remote: null,
    domain: null,
    prefix: '/custom/teamwork',
    port: 0,
    tokenTtlDays: 3,
    maxUploadMb: 64,
    shutdownGraceMs: 5000,
    startTimeoutMs: 10000,
    registration: 'open',
    privateMemberLimit: 5,
    authCacheTtlMs: 60000,
    rateLimit: false,
    localServiceRestart: true,
    logLevel: 'info',
    logFile: null,
  }))
  const ctx = new Context()
  try {
    await ctx.plugin(ToolkitProvider)
    await ctx.plugin(EventLogProvider)
    await ctx.plugin(TeamworkAuthProvider)
    await ctx.plugin(TeamworkSdkProvider)
    assert.match(ctx.magicaTeamwork.baseUrl, /^http:\/\/127\.0\.0\.1:\d+\/custom\/teamwork$/)
    assert.notEqual(ctx.magicaTeamwork.baseUrl, 'http://127.0.0.1:0/custom/teamwork')
    const probe = await ctx.magicaTeamwork.probe()
    assert.equal(probe.ok, true)
    assert.equal(probe.ok ? probe.data.endpoints.length : 0, 72)
  } finally {
    await ctx.fiber.dispose()
    if (previousData === undefined) delete process.env.DSH_TEAMWORK_DATA
    else process.env.DSH_TEAMWORK_DATA = previousData
    if (previousHome === undefined) delete process.env.DSH_TEAMWORK_HOME
    else process.env.DSH_TEAMWORK_HOME = previousHome
    if (previousUrl === undefined) delete process.env.DSH_TEAMWORK_URL
    else process.env.DSH_TEAMWORK_URL = previousUrl
    if (previousDshHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousDshHome
    rmSync(dir, { recursive: true, force: true })
  }
})
