/**
 * Shared teamwork config ownership for the SDK proxy.
 *
 * The SDK creates the default file when absent and keeps existing user files
 * untouched (unless auth supplies a config overlay, in which case no default
 * file is materialized). Config priority: SDK defaults < auth config < local config.json.
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  DEFAULT_PREFIX,
  readServerConfig,
  teamworkConfigPath,
  teamworkDataDir,
  type TeamworkConfigOverrides,
} from '@meiyukichan/dsh-magica-teamwork-contract'

export interface TeamworkSdkConfigTemplate {
  remote: string | null
  domain: string
  prefix: string
  tokenTtlDays: number
  maxUploadMb: number
  shutdownGraceMs: number
  startTimeoutMs: number
  registration: 'open' | 'closed'
  privateMemberLimit: number
  authCacheTtlMs: number
  rateLimit: boolean
  localServiceRestart: boolean
  deviceReport: boolean
  logLevel: 'debug' | 'info' | 'warn' | 'error'
  logFile: string | null
}

export function defaultTeamworkConfig(): TeamworkSdkConfigTemplate {
  return {
    remote: null,
    domain: '127.0.0.1:3939',
    prefix: DEFAULT_PREFIX,
    tokenTtlDays: 3,
    maxUploadMb: 64,
    shutdownGraceMs: 5_000,
    startTimeoutMs: 10_000,
    registration: 'open',
    privateMemberLimit: 5,
    authCacheTtlMs: 60_000,
    rateLimit: true,
    localServiceRestart: true,
    deviceReport: true,
    logLevel: 'info',
    logFile: null,
  }
}

/** Create config.json with defaults only when it does not exist. */
export function ensureTeamworkConfigFile(): void {
  const path = teamworkConfigPath()
  if (existsSync(path)) return
  mkdirSync(dirname(path), { recursive: true })
  try {
    writeFileSync(path, `${JSON.stringify(defaultTeamworkConfig(), null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
    })
  } catch (error) {
    if ((error as { code?: string }).code !== 'EEXIST') throw error
  }
}

/** True when the user configured a remote URL; otherwise local mode is used. */
export function isTeamworkRemote(authConfig?: TeamworkConfigOverrides): boolean {
  return readServerConfig(authConfig).remote !== null
}

export function teamworkSdkDataDir(): string {
  return teamworkDataDir()
}
