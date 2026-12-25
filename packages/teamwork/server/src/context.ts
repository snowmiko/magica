/** Application context for the local teamwork HTTP service. */
import type { DatabaseSync } from 'node:sqlite'
import type { TeamworkStore } from '@meiyukichan/dsh-magica-teamwork-store'
import type { Config } from './config.ts'
import { LocalJwtAuthProvider } from './auth/local-jwt.ts'
import type { AuthProvider } from './auth/provider.ts'
import { RateLimiter } from './security/rate-limit.ts'

export const PROTOCOL = 'dsh-teamwork/1' as const
export const SERVICE_VERSION = '0.2.1-alpha.10' as const

/** The legacy `/version.endpoints[]` strings exactly (72 HTTP paths; 73 logical SDK endpoints). */
export const ENDPOINTS: readonly string[] = [
  'POST /auth/token', 'POST /auth/register', 'POST /auth/login', 'GET /auth/me', 'POST /auth/logout',
  'PUT /auth/password', 'GET /auth/accounts',
  'GET /projects', 'GET /projects/mine', 'GET /projects/:id', 'GET /projects/:id/accounts', 'POST /projects',
  'PUT /projects/:id', 'DELETE /projects/:id', 'GET /projects/:id/members',
  'POST /projects/:id/members', 'PATCH /projects/:id/members/:accountId', 'DELETE /projects/:id/members/:accountId',
  'GET /projects/:id/assistants', 'POST /projects/:id/assistants',
  'PATCH /projects/:id/assistants/:assistantId', 'DELETE /projects/:id/assistants/:assistantId',
  'PUT /projects/:id/owner',
  'POST /devices/batch', 'POST /devices/report', 'GET /devices', 'GET /devices/mine', 'DELETE /devices/:id',
  'POST /device-workspaces', 'GET /device-workspaces',
  'POST /issues/batch', 'GET /issues', 'GET /issues/:issueId', 'PUT /issues/:issueId',
  'DELETE /issues/:issueId', 'POST /issues/status/batch', 'GET /issues/comments',
  'GET /issues/comments/cursor', 'POST /issues/:issueId/comments', 'GET /issues/:issueId/comments',
  'POST /issues/attachments/batch', 'GET /issues/:issueId/attachments', 'GET /attachments',
  'GET /issue-sources', 'POST /issue-sources/batch', 'PUT /issue-sources/:id', 'DELETE /issue-sources/:id',
  'POST /files', 'GET /files/:fileId', 'DELETE /files/:fileId',
  'GET /health', 'GET /version', 'POST /admin/shutdown',
  'PUT /admin/accounts/:accountId/role', 'POST /admin/accounts/:accountId/password',
  'GET /admin/accounts',
  // Ultra assistant / discussion / message / event surface
  'POST /ultra/assistants/report', 'GET /ultra/assistants',
  'POST /ultra/discussions', 'GET /ultra/discussions',
  'GET /ultra/discussions/:discussionId', 'POST /ultra/discussions/:discussionId/close',
  'GET /ultra/discussions/:discussionId/members', 'POST /ultra/discussions/:discussionId/members',
  'PATCH /ultra/discussions/:discussionId/members/:accountId',
  'DELETE /ultra/discussions/:discussionId/members/:accountId',
  'POST /ultra/discussions/:discussionId/members/:accountId/ready',
  'POST /ultra/discussions/:discussionId/members/:accountId/failed',
  'POST /ultra/discussions/:discussionId/messages', 'GET /ultra/discussions/:discussionId/messages',
  'GET /ultra/events', 'GET /ultra/events/cursor',
]

export interface AppContext {
  config: Config
  store: TeamworkStore
  db: DatabaseSync
  authCache: TeamworkStore['authCache']
  auth: AuthProvider
  rateLimiter: RateLimiter
  accounts: TeamworkStore['accounts']
  projects: TeamworkStore['projects']
  devices: TeamworkStore['devices']
  issues: TeamworkStore['issues']
  files: TeamworkStore['files']
  assistants: TeamworkStore['assistants']
  discussions: TeamworkStore['discussions']
  shutdown: (reason: string) => void
  startedAt: number
  shutdownToken: string | null
  stopping: boolean
  ensureRuntimeFiles?: () => void
}

export interface CreateContextArgs {
  config: Config
  store: TeamworkStore
  shutdown?: (reason: string) => void
  failureDelayMs?: number
  rateLimit?: boolean
  auth?: AuthProvider
}

export function createContext(args: CreateContextArgs): AppContext {
  const { config, store } = args
  const authCache = store.authCache
  const rateLimiter =
    args.rateLimit === false || config.rateLimit === false
      ? new RateLimiter({})
      : new RateLimiter({
          ip: [{ limit: 10, windowMs: 60_000 }],
          account: [
            { limit: 5, windowMs: 60_000 },
            { limit: 30, windowMs: 3_600_000 },
          ],
        })
  const auth = args.auth ?? new LocalJwtAuthProvider({
    db: store.db,
    ttlSeconds: config.tokenTtlSeconds,
    authCache,
  })
  return {
    config,
    store,
    db: store.db,
    authCache,
    auth,
    rateLimiter,
    accounts: store.accounts,
    projects: store.projects,
    devices: store.devices,
    issues: store.issues,
    files: store.files,
    assistants: store.assistants,
    discussions: store.discussions,
    shutdown: args.shutdown ?? (() => {}),
    startedAt: Date.now(),
    shutdownToken: null,
    stopping: false,
  }
}
