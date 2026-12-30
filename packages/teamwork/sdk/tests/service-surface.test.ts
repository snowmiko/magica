import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import {
  TeamworkAuthHeadersService,
  mineInstance,
  resetEnvCache,
  teamworkConfigPath,
} from '@meiyukichan/dsh-magica-teamwork-contract'
import EventLogProvider from '@meiyukichan/dsh-magica-event-log'
import ToolkitProvider from '@meiyukichan/dsh-magica-toolkit'
import TeamworkSdkProvider from '../src/index.ts'

class HeadersOnlyAuthProvider extends TeamworkAuthHeadersService {
  async headers(): Promise<Record<string, string> | null> {
    return null
  }
}

let customInstance = '10.10.0.5:4567'

class InstanceAuthProvider extends TeamworkAuthHeadersService {
  override get mineInstance(): string {
    return customInstance
  }

  async headers(): Promise<Record<string, string> | null> {
    return null
  }
}

class ConfigAuthProvider extends TeamworkAuthHeadersService {
  override get config() {
    return {
      remote: 'http://127.0.0.1:3999/custom',
      prefix: '/custom',
      deviceReport: false,
    }
  }

  async headers(): Promise<Record<string, string> | null> {
    return null
  }
}

const previousData = process.env.DSH_TEAMWORK_DATA
const previousUrl = process.env.DSH_TEAMWORK_URL
const previousHome = process.env.DSH_HOME

test('ctx.magicaTeamwork accepts a headers-only auth provider and exposes no login/password surface', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-teamwork-surface-'))
  process.env.DSH_TEAMWORK_DATA = home
  process.env.DSH_TEAMWORK_URL = 'http://127.0.0.1:3999/dsh-teamwork/v1'
  process.env.DSH_HOME = home
  resetEnvCache()
  const ctx = new Context()
  try {
    await ctx.plugin(ToolkitProvider)
    await ctx.plugin(EventLogProvider)
    await ctx.plugin(HeadersOnlyAuthProvider)
    await ctx.plugin(TeamworkSdkProvider)

    const service = ctx.magicaTeamwork
    assert.equal(typeof service.auth.me, 'function')
    assert.equal(typeof service.auth.lookupAccount, 'function')
    assert.equal(Reflect.get(service.auth, 'login'), undefined)
    assert.equal(Reflect.get(service.auth, 'register'), undefined)
    assert.equal(Reflect.get(service.auth, 'logout'), undefined)
    assert.equal(Reflect.get(service.auth, 'changePassword'), undefined)
    assert.equal(Reflect.get(service.admin, 'resetPassword'), undefined)
    assert.equal(service.state, 'anonymous')
    assert.equal(service.accountId, null)
    assert.equal(service.accountToken, null)
    assert.equal(service.mineInstance, mineInstance())
    assert.equal(typeof service.castboardMyProjects, 'function')
    assert.equal(typeof service.probe, 'function')
    assert.equal(typeof service.ultra.assistant.report, 'function')
    assert.equal(typeof service.ultra.projectAssistant.list, 'function')
    assert.equal(typeof service.ultra.discussion.close, 'function')
    assert.equal(typeof service.ultra.discussionMember.ready, 'function')
    assert.equal(typeof service.ultra.message.send, 'function')
    assert.equal(typeof service.ultra.event.cursor, 'function')

    const me = await service.auth.me()
    assert.equal(me.ok, false)
    assert.equal(me.code, 'login_required')
  } finally {
    await ctx.fiber.dispose()
    if (previousData === undefined) delete process.env.DSH_TEAMWORK_DATA
    else process.env.DSH_TEAMWORK_DATA = previousData
    if (previousUrl === undefined) delete process.env.DSH_TEAMWORK_URL
    else process.env.DSH_TEAMWORK_URL = previousUrl
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    resetEnvCache()
    rmSync(home, { recursive: true, force: true })
  }
})

test('auth config merges below local config and does not materialize defaults', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-teamwork-surface-'))
  process.env.DSH_TEAMWORK_DATA = home
  delete process.env.DSH_TEAMWORK_URL
  process.env.DSH_HOME = home
  resetEnvCache()
  const ctx = new Context()
  try {
    await ctx.plugin(ToolkitProvider)
    await ctx.plugin(EventLogProvider)
    await ctx.plugin(ConfigAuthProvider)
    await ctx.plugin(TeamworkSdkProvider)

    const service = ctx.magicaTeamwork
    assert.equal(service.baseUrl, 'http://127.0.0.1:3999/custom')
    assert.equal(existsSync(teamworkConfigPath()), false)
  } finally {
    await ctx.fiber.dispose()
    if (previousData === undefined) delete process.env.DSH_TEAMWORK_DATA
    else process.env.DSH_TEAMWORK_DATA = previousData
    if (previousUrl === undefined) delete process.env.DSH_TEAMWORK_URL
    else process.env.DSH_TEAMWORK_URL = previousUrl
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    resetEnvCache()
    rmSync(home, { recursive: true, force: true })
  }
})

test('ctx.magicaTeamwork.mineInstance comes from auth and stays live', async () => {
  const original = customInstance
  customInstance = '10.10.0.5:4567'
  const home = mkdtempSync(join(tmpdir(), 'dsh-teamwork-surface-'))
  process.env.DSH_TEAMWORK_DATA = home
  process.env.DSH_TEAMWORK_URL = 'http://127.0.0.1:3999/dsh-teamwork/v1'
  process.env.DSH_HOME = home
  resetEnvCache()
  const ctx = new Context()
  try {
    await ctx.plugin(ToolkitProvider)
    await ctx.plugin(EventLogProvider)
    await ctx.plugin(InstanceAuthProvider)
    await ctx.plugin(TeamworkSdkProvider)

    const service = ctx.magicaTeamwork
    assert.equal(service.mineInstance, '10.10.0.5:4567')
    customInstance = '10.10.0.6:7890'
    assert.equal(service.mineInstance, '10.10.0.6:7890')
  } finally {
    await ctx.fiber.dispose()
    customInstance = original
    if (previousData === undefined) delete process.env.DSH_TEAMWORK_DATA
    else process.env.DSH_TEAMWORK_DATA = previousData
    if (previousUrl === undefined) delete process.env.DSH_TEAMWORK_URL
    else process.env.DSH_TEAMWORK_URL = previousUrl
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    resetEnvCache()
    rmSync(home, { recursive: true, force: true })
  }
})
