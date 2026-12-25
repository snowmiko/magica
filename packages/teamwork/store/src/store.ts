/**
 * Local teamwork store: SQLite database, migrations, and the local domain
 * repositories used by teamwork-server. It does not read or write config.json.
 */

import { join } from 'node:path'
import { openDatabase, type DatabaseHandle } from './db/database.ts'
import { AuthCache } from './auth-cache.ts'
import { AccountService } from './modules/account/service.ts'
import { ProjectService } from './modules/project/service.ts'
import { DeviceService } from './modules/device/service.ts'
import { IssueService } from './modules/issue/service.ts'
import { FileService } from './modules/file/service.ts'
import { AssistantService } from './modules/assistant/service.ts'
import { DiscussionService } from './modules/discussion/service.ts'

export interface TeamworkStoreOptions {
  dataDir: string
  dbPath?: string
  log?: (message: string) => void
  tokenTtlSeconds: number
  registration: 'open' | 'closed'
  authCacheTtlMs: number
  privateMemberLimit: number
  maxUploadBytes: number
  failureDelayMs?: number
}

export interface TeamworkStore {
  readonly dataDir: string
  readonly dbHandle: DatabaseHandle
  readonly db: DatabaseHandle['db']
  readonly authCache: AuthCache
  readonly accounts: AccountService
  readonly projects: ProjectService
  readonly devices: DeviceService
  readonly issues: IssueService
  readonly files: FileService
  readonly assistants: AssistantService
  readonly discussions: DiscussionService
  close(): void
}

/** Open/migrate the local SQLite database and construct the local repositories. */
export function openTeamworkStore(options: TeamworkStoreOptions): TeamworkStore {
  const dbPath = options.dbPath ?? join(options.dataDir, 'teamwork.db')
  const dbHandle = openDatabase({ path: dbPath, log: options.log })
  const authCache = new AuthCache(options.authCacheTtlMs)
  const db = dbHandle.db
  const accounts = new AccountService({
    db,
    ttlSeconds: options.tokenTtlSeconds,
    registration: options.registration,
    authCache,
    ...(options.failureDelayMs === undefined ? {} : { failureDelayMs: options.failureDelayMs }),
  })
  const assistants = new AssistantService({ db })
  const projects = new ProjectService({
    db,
    privateMemberLimit: options.privateMemberLimit,
    accounts,
    assistants,
  })
  const devices = new DeviceService({ db })
  const issues = new IssueService({ db, privateMemberLimit: options.privateMemberLimit })
  const files = new FileService({ db, dataDir: options.dataDir, maxUploadBytes: options.maxUploadBytes })
  const discussions = new DiscussionService({ db, projects, assistants, files })
  let closed = false
  return {
    dataDir: options.dataDir,
    dbHandle,
    db,
    authCache,
    accounts,
    projects,
    devices,
    issues,
    files,
    assistants,
    discussions,
    close() {
      if (closed) return
      closed = true
      dbHandle.close()
    },
  }
}

export type { DatabaseHandle } from './db/database.ts'
export { openDatabase } from './db/database.ts'
export { migrate, loadMigrations, currentVersion } from './db/migrate.ts'
export { AuthCache } from './auth-cache.ts'
export { AccountService, normalizePage, normalizePageSize } from './modules/account/service.ts'
export { ProjectService } from './modules/project/service.ts'
export { DeviceService } from './modules/device/service.ts'
export { IssueService } from './modules/issue/service.ts'
export { FileService } from './modules/file/service.ts'
export { AssistantService } from './modules/assistant/service.ts'
export { DiscussionService } from './modules/discussion/service.ts'
export { errors, BusinessError } from './errors.ts'
export { AccountMapper, toAccountVo } from './modules/account/mapper.ts'
export type { AccountRow, AccountVo, GlobalRole } from './modules/account/mapper.ts'
export type { CurrentUser } from './current-user.ts'
