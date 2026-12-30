/**
 * Optional default host account provider. It drives the protocol account
 * endpoints, persists the returned credential through teamworkAuthHeaders,
 * and is the only package that owns default host login/register/password flows.
 * The client UI for this provider is added separately to the client half.
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@meiyukichan/dsh-magica-spellbook-contract'
import {
  TeamworkLoginService,
  resolveTeamworkTls,
  type CastboardGlobalRole,
  type TeamworkLoginResult,
  type TeamworkLoginSession,
  type TeamworkLoginStatus,
} from '@meiyukichan/dsh-magica-teamwork-contract'
import type { CastboardSession } from '@meiyukichan/dsh-magica-teamwork-contract'

export const name = 'dsh-magica-teamwork-login'

interface FetchHandle {
  fetch(url: string, init?: {
    method?: string
    headers?: Record<string, string>
    body?: string | Uint8Array
    timeoutMs?: number
  }): Promise<Response>
  dispose(): Promise<void>
}

interface WebResponse {
  headersSent: boolean
  writeHead(status: number, headers: Record<string, string>): void
  end(body?: string): void
}

interface WebRequest extends AsyncIterable<Uint8Array> {
  method?: string
  url?: string
}

interface WebServerFace {
  register(options: {
    kind: 'exact' | 'prefix'
    path: string
    handler: (req: WebRequest, res: WebResponse) => Promise<void> | void
  }): () => void
}

export default class TeamworkLoginProvider extends TeamworkLoginService {
  static inject = ['magicaTeamwork', 'magicaTeamworkAuthHeaders', 'magicaToolkit']

  private readonly context: Context
  private readonly handle: FetchHandle

  constructor(ctx: Context) {
    super(ctx)
    this.context = ctx
    this.handle = ctx.magicaToolkit.createProxyFetch({
      defaultTimeoutMs: 15_000,
      insecure: !resolveTeamworkTls(ctx.magicaTeamworkAuthHeaders.config).rejectUnauthorized,
    })
    ctx.effect(() => async () => {
      try {
        await this.handle.dispose()
      } catch {
        /* best effort */
      }
    }, 'dsh-magica-teamwork-login')
    ctx.inject(['webServer'], (webCtx) => {
      const web = (webCtx as unknown as { webServer: WebServerFace }).webServer
      const disposers = this.registerBffRoutes(web)
      webCtx.effect(() => () => {
        for (const dispose of disposers) dispose()
      }, 'dsh-magica-teamwork-login-bff')
    })
  }

  override status(): TeamworkLoginStatus {
    const auth = this.context.magicaTeamworkAuthHeaders
    return {
      state: auth.state ?? 'anonymous',
      accountId: auth.accountId ?? null,
      displayName: auth.accountDisplayName ?? null,
      globalRole: auth.globalRole?.() as CastboardGlobalRole | undefined,
    }
  }

  override async login(input: { accountId: string; password: string }): Promise<TeamworkLoginResult<TeamworkLoginSession>> {
    return this.sessionRequest('/auth/login', {
      accountId: input.accountId,
      password: encodePassword(input.password),
    })
  }

  override async register(input: { accountId: string; password: string; displayName?: string }): Promise<TeamworkLoginResult<TeamworkLoginSession>> {
    return this.sessionRequest('/auth/register', {
      accountId: input.accountId,
      password: encodePassword(input.password),
      ...(input.displayName === undefined ? {} : { displayName: input.displayName }),
    })
  }

  override async changePassword(input: { oldPassword: string; newPassword: string }): Promise<TeamworkLoginResult<{ accountToken: string; ttlSeconds: number }>> {
    const headers = await this.context.magicaTeamworkAuthHeaders.headers()
    if (headers === null) return fail(401, 'login_required', '需要先登录')
    const result = await this.request<{ accountToken: string; ttlSeconds: number }>('/auth/password', {
      method: 'PUT',
      headers,
      body: {
        oldPassword: encodePassword(input.oldPassword),
        newPassword: encodePassword(input.newPassword),
      },
    })
    if (result.ok && typeof result.data?.accountToken === 'string') {
      this.context.magicaTeamworkAuthHeaders.rotateAccountToken?.(result.data.accountToken, result.data.ttlSeconds)
    }
    return result
  }

  override async logout(): Promise<TeamworkLoginResult<void>> {
    const headers = await this.context.magicaTeamworkAuthHeaders.headers()
    const result = headers === null
      ? { ok: true as const, status: 204, data: undefined as void }
      : await this.request<void>('/auth/logout', { method: 'POST', headers, body: {} })
    // Logout means this machine no longer carries credentials, even if the
    // remote request failed (same semantics as the legacy host BFF).
    this.context.magicaTeamworkAuthHeaders.clearStored?.(false)
    this.context.magicaTeamworkAuthHeaders.clearMemory?.()
    return result
  }

  private registerBffRoutes(web: WebServerFace): (() => void)[] {
    const route = (path: string, handler: (req: WebRequest, res: WebResponse) => Promise<void> | void): (() => void) =>
      web.register({ kind: 'exact', path, handler })
    const statusRoute = route('/api/teamwork/auth', (_req, res) => {
      sendJson(res, 200, this.status())
    })
    const loginRoute = route('/api/teamwork/auth/login', async (req, res) => {
      try {
        const body = await readJson(req)
        const result = await this.login({
          accountId: requireString(body, 'accountId'),
          password: requireString(body, 'password'),
        })
        if (!result.ok) return sendFailure(res, result)
        sendJson(res, 200, this.status())
      } catch (error) {
        sendJson(res, 400, { message: error instanceof Error ? error.message : String(error) })
      }
    })
    const registerRoute = route('/api/teamwork/auth/register', async (req, res) => {
      try {
        const body = await readJson(req)
        const displayName = typeof body['displayName'] === 'string' && body['displayName'].trim() !== ''
          ? body['displayName'].trim()
          : undefined
        const result = await this.register({
          accountId: requireString(body, 'accountId'),
          password: requireString(body, 'password'),
          ...(displayName === undefined ? {} : { displayName }),
        })
        if (!result.ok) return sendFailure(res, result)
        sendJson(res, 200, this.status())
      } catch (error) {
        sendJson(res, 400, { message: error instanceof Error ? error.message : String(error) })
      }
    })
    const logoutRoute = route('/api/teamwork/auth/logout', async (_req, res) => {
      await this.logout()
      sendJson(res, 200, this.status())
    })
    const passwordRoute = route('/api/teamwork/auth/password', async (req, res) => {
      try {
        const body = await readJson(req)
        const result = await this.changePassword({
          oldPassword: requireString(body, 'oldPassword'),
          newPassword: requireString(body, 'newPassword'),
        })
        if (!result.ok) return sendFailure(res, result)
        sendJson(res, 200, this.status())
      } catch (error) {
        sendJson(res, 400, { message: error instanceof Error ? error.message : String(error) })
      }
    })
    return [statusRoute, loginRoute, registerRoute, logoutRoute, passwordRoute]
  }

  private async sessionRequest(
    path: '/auth/login' | '/auth/register',
    body: Record<string, unknown>,
  ): Promise<TeamworkLoginResult<TeamworkLoginSession>> {
    const result = await this.request<TeamworkLoginSession>(path, {
      method: 'POST',
      ...(path === '/auth/register' ? {} : {}),
      body,
    })
    if (!result.ok) return result
    const session = result.data
    if (session === null || typeof session !== 'object' || typeof session.accountToken !== 'string' || session.account === undefined) {
      return fail(result.status, 'internal_error', '登录响应缺少 account / accountToken')
    }
    const next: CastboardSession = {
      accountId: session.account.accountId,
      accountToken: session.accountToken,
      ttlSeconds: session.ttlSeconds,
      displayName: session.account.displayName,
      globalRole: session.account.globalRole,
    }
    this.context.magicaTeamworkAuthHeaders.acceptSession?.(next)
    return result
  }

  private async request<T>(
    path: string,
    options: { method: string; headers?: Record<string, string>; body?: unknown },
  ): Promise<TeamworkLoginResult<T>> {
    const headers: Record<string, string> = {
      accept: 'application/json',
      ...(options.headers ?? {}),
    }
    const init: {
      method: string
      headers: Record<string, string>
      body?: string
      timeoutMs?: number
    } = { method: options.method, headers, timeoutMs: 15_000 }
    if (options.body !== undefined) {
      headers['content-type'] = 'application/json'
      init.body = JSON.stringify(options.body)
    }
    try {
      const response = await this.handle.fetch(`${this.context.magicaTeamwork.baseUrl}${path}`, init)
      const text = await response.text()
      let parsed: unknown = null
      try {
        parsed = text === '' ? null : JSON.parse(text)
      } catch {
        /* invalid JSON is reported below */
      }
      if (!response.ok) {
        const record = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
          ? parsed as Record<string, unknown>
          : {}
        return fail(
          response.status,
          typeof record['code'] === 'string' ? record['code'] : 'http_error',
          typeof record['message'] === 'string' ? record['message'] : `请求失败（HTTP ${response.status}）`,
        )
      }
      return { ok: true, status: response.status, data: parsed as T }
    } catch (error) {
      return fail(0, 'network_error', error instanceof Error ? error.message : String(error))
    }
  }
}

function encodePassword(plain: string): string {
  return Buffer.from(plain, 'utf8').toString('base64')
}

function fail(status: number, code: string, reason: string): TeamworkLoginResult<never> {
  return { ok: false, status, code, reason }
}

function sendJson(res: WebResponse, status: number, value: unknown): void {
  if (res.headersSent) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(value))
}

function sendFailure(res: WebResponse, result: { status: number; code: string; reason: string }): void {
  sendJson(res, result.status >= 400 ? result.status : 502, { code: result.code, message: result.reason })
}

function requireString(body: Record<string, unknown>, key: string): string {
  const value = body[key]
  if (typeof value !== 'string' || value === '') throw new Error(`缺少 ${key}`)
  return value
}

async function readJson(req: WebRequest): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.byteLength
    if (size > 64 * 1024) throw new Error('请求体过大')
    chunks.push(Buffer.from(chunk))
  }
  const text = Buffer.concat(chunks).toString('utf8')
  const parsed: unknown = text === '' ? {} : JSON.parse(text)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('请求体必须是 JSON 对象')
  }
  return parsed as Record<string, unknown>
}
