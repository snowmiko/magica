import type { Context } from '@deepseek-ai/cordis'
import type {} from '@meiyukichan/dsh-magica-teamwork-contract'

import { handleTeamworkPanelRequest } from './panel-bff.ts'

export const name = '@meiyukichan/dsh-magica-teamwork-client'
export const inject = ['magicaTeamwork'] as const

export type { TeamworkClientService, TeamworkTabDefinition, TeamworkTabLabel } from './types.ts'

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

const TEAMWORK_PANEL_PREFIX = '/api/teamwork/panel'
const JSON_RESPONSE_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }

export function apply(ctx: Context): void {
  ctx.inject(['webServer'], (webCtx) => {
    const web = (webCtx as unknown as { webServer: WebServerFace }).webServer
    const dispose = web.register({
      kind: 'prefix',
      path: TEAMWORK_PANEL_PREFIX,
      handler: async (req, res) => {
        try {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1')
          const relative = url.pathname.startsWith(TEAMWORK_PANEL_PREFIX)
            ? url.pathname.slice(TEAMWORK_PANEL_PREFIX.length)
            : url.pathname
          const body = req.method === undefined || req.method === 'GET' || req.method === 'HEAD'
            ? {}
            : await readTeamworkPanelBody(req)
          const response = await handleTeamworkPanelRequest(
            ctx.magicaTeamwork,
            req.method ?? 'GET',
            relative,
            url.searchParams,
            body,
          )
          sendTeamworkPanelResponse(res, response.status, response.value)
        } catch (error) {
          sendTeamworkPanelResponse(res, 500, { message: error instanceof Error ? error.message : String(error) })
        }
      },
    })
    webCtx.effect(() => dispose, 'dsh-magica-teamwork-client:panel-bff')
  })
}

function sendTeamworkPanelResponse(res: WebResponse, status: number, value: unknown): void {
  if (res.headersSent) return
  res.writeHead(status, JSON_RESPONSE_HEADERS)
  res.end(JSON.stringify(value))
}

async function readTeamworkPanelBody(req: WebRequest): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.byteLength
    if (size > 128 * 1024) throw new Error('request body too large')
    chunks.push(Buffer.from(chunk))
  }
  const text = Buffer.concat(chunks).toString('utf8')
  const parsed: unknown = text === '' ? {} : JSON.parse(text)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('body must be a JSON object')
  return parsed as Record<string, unknown>
}
