import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import EventLogProvider from '@meiyukichan/dsh-magica-event-log'
import ToolkitProvider from '@meiyukichan/dsh-magica-toolkit'
import TeamworkAuthProvider from '@meiyukichan/dsh-magica-teamwork-auth'
import TeamworkSdkProvider from '@meiyukichan/dsh-magica-teamwork-sdk'
import TeamworkLoginProvider from '../src/index.ts'

const previousData = process.env.DSH_TEAMWORK_DATA
const previousHome = process.env.DSH_TEAMWORK_HOME
const previousUrl = process.env.DSH_TEAMWORK_URL
const previousDshHome = process.env.DSH_HOME

async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return port
}

test('default host login provider registers, changes password and logs out on a real local server', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-teamwork-login-'))
  const port = await freePort()
  process.env.DSH_TEAMWORK_DATA = dir
  process.env.DSH_TEAMWORK_HOME = join(dir, 'home')
  process.env.DSH_HOME = dir
  delete process.env.DSH_TEAMWORK_URL
  writeFileSync(join(dir, 'config.json'), JSON.stringify({
    remote: null,
    domain: `127.0.0.1:${port}`,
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
    await ctx.plugin(TeamworkLoginProvider)

    assert.equal(ctx.magicaTeamworkLogin.status().state, 'anonymous')
    const registered = await ctx.magicaTeamworkLogin.register({
      accountId: 'login-test',
      password: 'correct horse battery',
      displayName: 'Login Test',
    })
    assert.equal(registered.ok, true)
    assert.equal(ctx.magicaTeamworkLogin.status().state, 'authenticated')
    assert.equal(ctx.magicaTeamworkLogin.status().accountId, 'login-test')
    assert.equal(ctx.magicaTeamworkLogin.status().globalRole, 'administrator')

    const changed = await ctx.magicaTeamworkLogin.changePassword({
      oldPassword: 'correct horse battery',
      newPassword: 'another good passphrase',
    })
    assert.equal(changed.ok, true)

    const loggedOut = await ctx.magicaTeamworkLogin.logout()
    assert.equal(loggedOut.ok, true)
    assert.equal(ctx.magicaTeamworkLogin.status().state, 'anonymous')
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
