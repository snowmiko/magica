/** B11–B16 device and workspace routes */
import type { FastifyInstance } from 'fastify'
import type { AppContext } from '../context.ts'
import { authHook, userOf } from '../http/auth-hook.ts'
import { assertNoUnknownFields, int } from '../http/strict.ts'
import { normalizePage, normalizePageSize } from '@meiyukichan/dsh-magica-teamwork-store'
import { errors } from '@meiyukichan/dsh-magica-teamwork-store'

export function registerDeviceRoutes(app: FastifyInstance, ctx: AppContext): void {
  const v1 = '/dsh-teamwork/v1'
  const signed = { preHandler: authHook(ctx, 'signed') }

  /** B11 full sync */
  app.post(`${v1}/devices/batch`, signed, async (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    assertNoUnknownFields(body, ['devices'])
    return ctx.devices.sync(userOf(req), body.devices)
  })

  /** Single-device report: only this device is touched; other devices of the account stay as they are. */
  app.post(`${v1}/devices/report`, signed, async (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    assertNoUnknownFields(body, ['host', 'port', 'os'])
    return ctx.devices.report(userOf(req), body)
  })

  /** B12 online devices (returns active only) */
  app.get(`${v1}/devices`, signed, async (req) => {
    const q = (req.query ?? {}) as Record<string, unknown>
    return ctx.devices.listActive(userOf(req), q.accountId)
  })

  /** B13 my devices (paginated, includes inactive) */
  app.get(`${v1}/devices/mine`, signed, async (req) => {
    const q = (req.query ?? {}) as Record<string, unknown>
    return ctx.devices.mine(userOf(req), normalizePage(q.pageNum), normalizePageSize(q.pageSize))
  })

  /** B14 delete device */
  app.delete<{ Params: { id: string } }>(`${v1}/devices/:id`, signed, async (req, reply) => {
    const id = int(req.params.id, 'id', { required: true, min: 1 })
    if (id === undefined) throw errors.invalidRequest('id 必须是正整数')
    ctx.devices.remove(userOf(req), id)
    return reply.code(204).send()
  })

  /** B15 workspace upsert */
  app.post(`${v1}/device-workspaces`, signed, async (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    assertNoUnknownFields(body, ['instance', 'workspaceId', 'cwd', 'type', 'detail'])
    return ctx.devices.upsertWorkspace(userOf(req), body)
  })

  /** B16 conditional query */
  app.get(`${v1}/device-workspaces`, signed, async (req) => {
    const q = (req.query ?? {}) as Record<string, unknown>
    return ctx.devices.listWorkspaces(userOf(req), q)
  })
}
