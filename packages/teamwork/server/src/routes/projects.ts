/** B1–B10 project and member routes */
import type { FastifyInstance } from 'fastify'
import type { AppContext } from '../context.ts'
import { authHook, userOf } from '../http/auth-hook.ts'
import { assertNoUnknownFields, int } from '../http/strict.ts'
import { errors } from '@meiyukichan/dsh-magica-teamwork-store'

export function registerProjectRoutes(app: FastifyInstance, ctx: AppContext): void {
  const base = `${ctx.config.prefix}/projects`
  const signed = { preHandler: authHook(ctx, 'signed') }

  app.get(base, signed, async (req) => ctx.projects.list(userOf(req), (req.query ?? {}) as Record<string, unknown>))

  app.get(`${base}/mine`, signed, async (req) => ctx.projects.mine(userOf(req), (req.query ?? {}) as Record<string, unknown>))

  app.get<{ Params: { id: string } }>(`${base}/:id/accounts`, signed, async (req) => {
    const q = (req.query ?? {}) as Record<string, unknown>
    return ctx.projects.searchAccounts(userOf(req), parseId(req.params.id), typeof q.q === 'string' ? q.q : '')
  })

  app.get<{ Params: { id: string } }>(`${base}/:id`, signed, async (req) =>
    ctx.projects.detail(userOf(req), parseId(req.params.id)),
  )

  app.post(base, signed, async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    assertNoUnknownFields(body, ['name', 'visibility', 'description'])
    const created = ctx.projects.create(userOf(req), body)
    return reply.code(201).send(created)
  })

  app.put<{ Params: { id: string } }>(`${base}/:id`, signed, async (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    assertNoUnknownFields(body, ['name', 'description', 'visibility', 'status'])
    return ctx.projects.update(userOf(req), parseId(req.params.id), body)
  })

  app.delete<{ Params: { id: string } }>(`${base}/:id`, signed, async (req, reply) => {
    ctx.projects.remove(userOf(req), parseId(req.params.id))
    return reply.code(204).send()
  })

  app.get<{ Params: { id: string } }>(`${base}/:id/members`, signed, async (req) =>
    ctx.projects.members(userOf(req), parseId(req.params.id), (req.query ?? {}) as Record<string, unknown>),
  )

  app.post<{ Params: { id: string } }>(`${base}/:id/members`, signed, async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    assertNoUnknownFields(body, ['memberKind', 'accountId', 'role', 'summary', 'capabilities'])
    const projectId = parseId(req.params.id)
    const existed = typeof body.accountId === 'string' && ctx.projects.hasMember(projectId, body.accountId)
    const member = ctx.projects.addMember(userOf(req), projectId, body)
    return reply.code(existed ? 200 : 201).send(member)
  })

  app.patch<{ Params: { id: string; accountId: string } }>(
    `${base}/:id/members/:accountId`,
    signed,
    async (req) => {
      const body = (req.body ?? {}) as Record<string, unknown>
      assertNoUnknownFields(body, ['summary', 'capabilities'])
      return ctx.projects.memberUpdate(userOf(req), parseId(req.params.id), req.params.accountId, body)
    },
  )

  app.delete<{ Params: { id: string; accountId: string } }>(`${base}/:id/members/:accountId`, signed, async (req, reply) => {
    ctx.projects.removeMember(userOf(req), parseId(req.params.id), req.params.accountId)
    return reply.code(204).send()
  })

  app.get<{ Params: { id: string } }>(`${base}/:id/assistants`, signed, async (req) =>
    ctx.projects.projectAssistants(userOf(req), parseId(req.params.id), (req.query ?? {}) as Record<string, unknown>),
  )

  app.post<{ Params: { id: string } }>(`${base}/:id/assistants`, signed, async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    assertNoUnknownFields(body, ['assistantId', 'summary', 'capabilities'])
    const projectId = parseId(req.params.id)
    const existed = typeof body.assistantId === 'string' && ctx.projects.hasMember(projectId, body.assistantId)
    const created = ctx.projects.addAssistant(userOf(req), projectId, body)
    return reply.code(existed ? 200 : 201).send(created)
  })

  app.patch<{ Params: { id: string; assistantId: string } }>(
    `${base}/:id/assistants/:assistantId`,
    signed,
    async (req) => {
      const body = (req.body ?? {}) as Record<string, unknown>
      assertNoUnknownFields(body, ['summary', 'capabilities'])
      return ctx.projects.updateAssistant(userOf(req), parseId(req.params.id), req.params.assistantId, body)
    },
  )

  app.delete<{ Params: { id: string; assistantId: string } }>(
    `${base}/:id/assistants/:assistantId`,
    signed,
    async (req, reply) => {
      ctx.projects.removeAssistant(userOf(req), parseId(req.params.id), req.params.assistantId)
      return reply.code(204).send()
    },
  )

  app.put<{ Params: { id: string } }>(`${base}/:id/owner`, signed, async (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    assertNoUnknownFields(body, ['accountId'])
    return ctx.projects.transferOwner(userOf(req), parseId(req.params.id), body)
  })
}

function parseId(raw: string): number {
  const id = int(raw, 'id', { required: true, min: 1 })
  if (id === undefined) throw errors.invalidRequest('id 必须是正整数')
  return id
}
