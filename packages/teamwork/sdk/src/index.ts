/**
 * Teamwork SDK provider: the single `ctx.magicaTeamwork` provider. It proxies either
 * a configured remote service or the local teamwork server. In local mode it
 * ensures the local server/store are started; remote mode never starts them.
 * The SDK owns config.json (remote selection and local defaults).
 *
 * @module @meiyukichan/dsh-magica-teamwork-sdk
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import type {} from '@meiyukichan/dsh-magica-spellbook-contract'
import {
  TeamworkService,
  readServerConfig,
  resolveTeamworkTls,
  teamworkDefaultDevice,
  type CastboardGlobalRole,
  type TeamworkServiceFace,
} from '@meiyukichan/dsh-magica-teamwork-contract'
import { CastboardClient } from './client.ts'
import { setCastboardLogger } from './log.ts'
import type { CastboardNetwork } from './net.ts'
import { ensureTeamworkConfigFile, isTeamworkRemote, teamworkSdkDataDir } from './config.ts'

export const name = 'dsh-magica-teamwork-sdk'

export default class TeamworkSdkProvider extends TeamworkService {
  static inject = ['magicaToolkit', 'magicaTeamworkAuthHeaders', 'magicaEventLog']

  private readonly context: Context
  private client!: CastboardClient
  private readonly logger: ReturnType<Context['magicaEventLog']['createEventLogger']>
  private localServer: { close: () => Promise<void> } | undefined

  constructor(ctx: Context) {
    super(ctx)
    this.context = ctx
    this.logger = ctx.magicaEventLog.createEventLogger('dsh-magica-teamwork-sdk')
    setCastboardLogger(this.logger)
    ctx.effect(() => async () => {
      setCastboardLogger(null)
      try {
        await this.client?.dispose()
      } catch {
        /* best effort */
      }
      if (this.localServer !== undefined) {
        try {
          await this.localServer.close()
        } catch {
          /* best effort */
        }
      }
      this.logger.dispose()
    }, 'dsh-magica-teamwork-sdk')
  }

  /**
   * Resolve mode and publish the full protocol face after any local server
   * has started. Consumers awaiting this fiber see the ready service.
   */
  async [Service.init](): Promise<void> {
    const authConfig = this.context.magicaTeamworkAuthHeaders.config
    // Auth-provided config participates as a source; do not materialize SDK defaults
    // into the highest-priority local file when auth already supplies config.
    if (authConfig === undefined) ensureTeamworkConfigFile()
    const localBase = isTeamworkRemote(authConfig) ? undefined : await this.ensureLocalServer()
    const network: CastboardNetwork = {
      createProxyFetch: options => this.context.magicaToolkit.createProxyFetch(options),
      createLimitedFetch: (fetcher, concurrency) => this.context.magicaToolkit.createLimitedFetch(fetcher as never, concurrency) as never,
    }
    const client = new CastboardClient({
      auth: this.context.magicaTeamworkAuthHeaders,
      network,
      tls: resolveTeamworkTls(authConfig),
      ...(authConfig === undefined ? {} : { config: authConfig }),
      logger: this.logger,
      ...(localBase === undefined ? {} : { baseUrl: localBase }),
    })
    this.client = client

    const admin = {
      accounts: client.admin.accounts.bind(client.admin),
      setRole: client.admin.setRole.bind(client.admin),
      shutdown: client.admin.shutdown.bind(client.admin),
    }
    const auth = {
      me: client.auth.me.bind(client.auth),
      lookupAccount: client.auth.lookupAccount.bind(client.auth),
    }
    const face: Omit<TeamworkServiceFace, 'state' | 'accountId' | 'accountToken' | 'globalRole' | 'mineInstance'> = {
      baseUrl: client.baseUrl,
      timeoutMs: client.timeoutMs,
      maxConcurrency: client.maxConcurrency,
      maxRetries: client.maxRetries,
      userId: client.userId,
      instance: client.instance,
      os: client.os,
      project: client.project,
      issue: client.issue,
      teamwork: client.teamwork,
      ultra: client.ultra,
      device: client.device,
      file: client.file,
      ops: client.ops,
      admin,
      auth,
      request: client.request.bind(client),
      raw: client.raw.bind(client),
      probe: client.probe.bind(client),
      setCapabilities: client.setCapabilities.bind(client),
      castboardMyProjects: client.castboardMyProjects.bind(client),
      castboardProjectMembers: client.castboardProjectMembers.bind(client),
      castboardUserDevices: client.castboardUserDevices.bind(client),
      castboardMyInstanceIssues: client.castboardMyInstanceIssues.bind(client),
      issueCreate: client.issueCreate.bind(client),
      issueCreateMany: client.issueCreateMany.bind(client),
      issueUpdateStatus: client.issueUpdateStatus.bind(client),
      issueClaim: client.issueClaim.bind(client),
      issueAbandon: client.issueAbandon.bind(client),
      issueRouting: client.issueRouting.bind(client),
      issueRunning: client.issueRunning.bind(client),
      issueFinalize: client.issueFinalize.bind(client),
      issueRouted: client.issueRouted.bind(client),
      castboardIssueSources: client.castboardIssueSources.bind(client),
      castboardAddIssueSource: client.castboardAddIssueSource.bind(client),
      castboardDownloadIssueAttachments: client.castboardDownloadIssueAttachments.bind(client),
      castboardIssueComments: client.castboardIssueComments.bind(client),
      castboardAddIssueComments: client.castboardAddIssueComments.bind(client),
      castboardCommentsSince: client.castboardCommentsSince.bind(client),
      castboardCommentCursor: client.castboardCommentCursor.bind(client),
      castboardWorkspaceIndexes: client.castboardWorkspaceIndexes.bind(client),
      castboardWorkspacePortal: client.castboardWorkspacePortal.bind(client),
      castboardUpsertWorkspaceIndex: client.castboardUpsertWorkspaceIndex.bind(client),
      castboardUpsertWorkspacePortal: client.castboardUpsertWorkspacePortal.bind(client),
      castboardIssueStatuses: client.castboardIssueStatuses.bind(client),
      dispose: client.dispose.bind(client),
    }
    Object.assign(this, face)
    Object.defineProperties(this, {
      state: { enumerable: true, get: () => this.context.magicaTeamworkAuthHeaders.state ?? 'anonymous' },
      accountId: { enumerable: true, get: () => this.context.magicaTeamworkAuthHeaders.accountId ?? null },
      accountToken: { enumerable: true, get: () => this.context.magicaTeamworkAuthHeaders.accountToken ?? null },
      globalRole: {
        enumerable: true,
        get: () => this.context.magicaTeamworkAuthHeaders.globalRole?.() as CastboardGlobalRole | undefined,
      },
      mineInstance: { enumerable: true, get: () => this.client.mineInstance },
    })
    this.startDeviceReporter()
  }

  /**
   * Best-effort auto-report of this DSH instance. The shared config's
   * `deviceReport: false` disables the whole loop. The report is a single-device
   * upsert and never deactivates other machines of the same account.
   */
  private startDeviceReporter(): void {
    this.context.effect(() => {
      let disposed = false
      let attempted = false
      const report = async (): Promise<void> => {
        if (disposed || attempted) return
        if (!readServerConfig(this.context.magicaTeamworkAuthHeaders.config).deviceReport) return
        if ((this.context.magicaTeamworkAuthHeaders.state ?? 'anonymous') !== 'authenticated') return
        attempted = true
        try {
          const me = await this.client.auth.me()
          if (!me.ok) throw new Error(me.reason)
          const identity = teamworkDefaultDevice()
          const customInstance = instanceEndpoint(this.context.magicaTeamworkAuthHeaders.mineInstance)
          const host = customInstance?.host ?? identity.host
          const port = customInstance?.port ?? identity.port ?? 3080
          const os = process.platform === 'win32' ? 'windows' : process.platform
          const reported = await this.client.device.report({ host, port, os })
          if (!reported.ok) throw new Error(reported.reason)
          this.logger.logEvent('info', 'device-auto-report-ok', JSON.stringify({
            accountId: me.data.accountId, host, port, os,
          }))
        } catch (error) {
          this.logger.logEvent('warn', 'device-auto-report-failed', error instanceof Error ? error.message : String(error))
        }
      }
      const timer = setInterval(() => { void report() }, 5_000)
      void report()
      return () => {
        disposed = true
        clearInterval(timer)
      }
    }, 'dsh-magica-teamwork-sdk:device-report')
  }

  /** Ensure local mode has a reachable server; otherwise start server/store in-process. */
  private async ensureLocalServer(): Promise<string> {
    const config = readServerConfig(this.context.magicaTeamworkAuthHeaders.config)
    const host = config.host ?? '127.0.0.1'
    const port = config.port ?? 3939
    const configuredBase = `http://${host}:${port}${config.prefix}`
    if (await healthy(configuredBase)) return configuredBase

    const server = await import('@meiyukichan/dsh-magica-teamwork-server')
    try {
      const running = await server.startServer({
        dataDir: teamworkSdkDataDir(),
        port,
        log: () => {},
      })
      this.localServer = { close: running.close }
      const actualHost = running.host === '0.0.0.0' ? '127.0.0.1' : running.host
      return `http://${actualHost}:${running.port}${config.prefix}`
    } catch (error) {
      // Another process may have won the start race; use it if it is healthy.
      if (await healthy(configuredBase)) return configuredBase
      throw error
    }
  }
}

function instanceEndpoint(value: string | null | undefined): { host: string; port: number } | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (text === '') return undefined
  const colon = text.lastIndexOf(':')
  if (colon > 0) {
    const host = text.slice(0, colon)
    const port = Number(text.slice(colon + 1))
    if (host !== '' && Number.isInteger(port) && port >= 0 && port <= 65535) return { host, port }
  }
  return { host: text, port: 3080 }
}

async function healthy(baseUrl: string): Promise<boolean> {
  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/health`, {
      signal: AbortSignal.timeout(1500),
      headers: { accept: 'application/json' },
    })
    return response.ok
  } catch {
    return false
  }
}
