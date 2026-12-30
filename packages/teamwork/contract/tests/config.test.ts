import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  readServerConfig,
  resetEnvCache,
  resolveTeamworkTls,
  teamworkBaseUrl,
  teamworkConfigPath,
} from '../src/index.ts'

const previousData = process.env.DSH_TEAMWORK_DATA
const previousUrl = process.env.DSH_TEAMWORK_URL

test('shared config: TLS defaults to true and is configurable in config.json', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'dsh-teamwork-config-'))
  try {
    process.env.DSH_TEAMWORK_DATA = dataDir
    delete process.env.DSH_TEAMWORK_URL
    resetEnvCache()

    assert.equal(teamworkConfigPath(), join(dataDir, 'config.json'))
    assert.deepEqual(resolveTeamworkTls(), { rejectUnauthorized: true })
    assert.equal(readServerConfig().tls, null)
    assert.equal(readServerConfig().deviceReport, true)

    writeFileSync(join(dataDir, 'config.json'), JSON.stringify({
      domain: '127.0.0.1:4010',
      tls: { rejectUnauthorized: false },
    }), 'utf8')
    resetEnvCache()

    assert.deepEqual(readServerConfig().tls, { rejectUnauthorized: false })
    assert.deepEqual(resolveTeamworkTls(), { rejectUnauthorized: false })
    assert.deepEqual(teamworkBaseUrl(), { ok: true, value: 'http://127.0.0.1:4010/dsh-teamwork/v1' })
    assert.equal(JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf8')).tls.rejectUnauthorized, false)
  } finally {
    if (previousData === undefined) delete process.env.DSH_TEAMWORK_DATA
    else process.env.DSH_TEAMWORK_DATA = previousData
    if (previousUrl === undefined) delete process.env.DSH_TEAMWORK_URL
    else process.env.DSH_TEAMWORK_URL = previousUrl
    resetEnvCache()
    rmSync(dataDir, { recursive: true, force: true })
  }
})

test('shared config: prefix configures the protocol context path', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'dsh-teamwork-config-'))
  try {
    process.env.DSH_TEAMWORK_DATA = dataDir
    delete process.env.DSH_TEAMWORK_URL
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify({
      domain: '127.0.0.1:4010',
      prefix: '/custom/teamwork/',
    }), 'utf8')
    resetEnvCache()

    assert.equal(readServerConfig().prefix, '/custom/teamwork')
    assert.deepEqual(teamworkBaseUrl(), { ok: true, value: 'http://127.0.0.1:4010/custom/teamwork' })
    assert.deepEqual(teamworkBaseUrl({ prefix: '/override/v1' }), {
      ok: true,
      value: 'http://127.0.0.1:4010/override/v1',
    })
  } finally {
    if (previousData === undefined) delete process.env.DSH_TEAMWORK_DATA
    else process.env.DSH_TEAMWORK_DATA = previousData
    if (previousUrl === undefined) delete process.env.DSH_TEAMWORK_URL
    else process.env.DSH_TEAMWORK_URL = previousUrl
    resetEnvCache()
    rmSync(dataDir, { recursive: true, force: true })
  }
})

test('shared config: tolerates a UTF-8 BOM and reads the remote field', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'dsh-teamwork-config-'))
  try {
    process.env.DSH_TEAMWORK_DATA = dataDir
    delete process.env.DSH_TEAMWORK_URL
    writeFileSync(join(dataDir, 'config.json'), '\uFEFF' + JSON.stringify({
      remote: 'http://127.0.0.1:4020/dsh-teamwork/v1',
      domain: '127.0.0.1:4010',
      deviceReport: false,
    }), 'utf8')
    resetEnvCache()
    const config = readServerConfig()
    assert.equal(config.remote, 'http://127.0.0.1:4020/dsh-teamwork/v1')
    assert.equal(config.domain, '127.0.0.1:4010')
    assert.equal(config.deviceReport, false)
    assert.deepEqual(teamworkBaseUrl(), { ok: true, value: 'http://127.0.0.1:4020/dsh-teamwork/v1' })
  } finally {
    if (previousData === undefined) delete process.env.DSH_TEAMWORK_DATA
    else process.env.DSH_TEAMWORK_DATA = previousData
    if (previousUrl === undefined) delete process.env.DSH_TEAMWORK_URL
    else process.env.DSH_TEAMWORK_URL = previousUrl
    resetEnvCache()
    rmSync(dataDir, { recursive: true, force: true })
  }
})

test('shared config: SDK defaults < auth config < local config.json', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'dsh-teamwork-config-'))
  const authConfig = {
    remote: 'http://127.0.0.1:4020/auth',
    prefix: '/auth',
    tls: { rejectUnauthorized: false },
    deviceReport: false,
  }
  try {
    process.env.DSH_TEAMWORK_DATA = dataDir
    delete process.env.DSH_TEAMWORK_URL
    resetEnvCache()

    let config = readServerConfig(authConfig)
    assert.equal(config.remote, 'http://127.0.0.1:4020/auth')
    assert.equal(config.prefix, '/auth')
    assert.deepEqual(config.tls, { rejectUnauthorized: false })
    assert.equal(config.deviceReport, false)
    assert.deepEqual(teamworkBaseUrl({ config: authConfig }), {
      ok: true,
      value: 'http://127.0.0.1:4020/auth',
    })

    writeFileSync(join(dataDir, 'config.json'), JSON.stringify({
      remote: 'http://127.0.0.1:4021/file',
      prefix: '/file',
      deviceReport: true,
    }), 'utf8')
    resetEnvCache()
    config = readServerConfig(authConfig)
    assert.equal(config.remote, 'http://127.0.0.1:4021/file')
    assert.equal(config.prefix, '/file')
    assert.equal(config.deviceReport, true)
    assert.deepEqual(config.tls, { rejectUnauthorized: false })
    assert.deepEqual(teamworkBaseUrl({ config: authConfig }), {
      ok: true,
      value: 'http://127.0.0.1:4021/file',
    })
  } finally {
    if (previousData === undefined) delete process.env.DSH_TEAMWORK_DATA
    else process.env.DSH_TEAMWORK_DATA = previousData
    if (previousUrl === undefined) delete process.env.DSH_TEAMWORK_URL
    else process.env.DSH_TEAMWORK_URL = previousUrl
    resetEnvCache()
    rmSync(dataDir, { recursive: true, force: true })
  }
})

test('shared config: env URL still overrides config domain', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'dsh-teamwork-config-'))
  try {
    process.env.DSH_TEAMWORK_DATA = dataDir
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify({ domain: '127.0.0.1:4010' }), 'utf8')
    process.env.DSH_TEAMWORK_URL = 'http://127.0.0.1:4999/dsh-teamwork/v1'
    resetEnvCache()
    assert.deepEqual(teamworkBaseUrl(), { ok: true, value: 'http://127.0.0.1:4999/dsh-teamwork/v1' })
  } finally {
    if (previousData === undefined) delete process.env.DSH_TEAMWORK_DATA
    else process.env.DSH_TEAMWORK_DATA = previousData
    if (previousUrl === undefined) delete process.env.DSH_TEAMWORK_URL
    else process.env.DSH_TEAMWORK_URL = previousUrl
    resetEnvCache()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
