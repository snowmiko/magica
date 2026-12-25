/** Ultra assistants, discussion groups, members, messages, and event polling. */
import type { FastifyInstance } from 'fastify'
import type { AppContext } from '../context.ts'
import { authHook, userOf } from '../http/auth-hook.ts'
import { assertNoUnknownFields, int } from '../http/strict.ts'
import { errors } from '@meiyukichan/dsh-magica-teamwork-store'

export function registerUltraRoutes(app: FastifyInstance, ctx: AppContext): void {
  const base = '/dsh-teamwork/v1'
  const signed = { preHandler: authHook(ctx, 'signed') }

  app.post(`${base}/ultra/assistants/report`, signed, async (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    assertNoUnknownFields(body, ['instance', 'assistants'])
    return ctx.assistants.report(userOf(req), body)
  })

  app.get(`${base}/ultra/assistants`, signed, async (req) => {
    const query = (req.query ?? {}) as Record<string, unknown>
    if (query.projectId !== undefined && query.projectId !== null && query.projectId !== '') {
      const projectId = int(query.projectId, 'projectId', { min: 1 })
      if (projectId === undefined) throw errors.invalidRequest('projectId 必须是正整数', { field: 'projectId' })
      ctx.projects.assertVisible(userOf(req), projectId)
    }
    return ctx.assistants.list(userOf(req), query)
  })

  app.post(`${base}/ultra/discussions`, signed, async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    assertNoUnknownFields(body, ['projectId', 'name', 'ultraAssistantId', 'ultraResponsibility', 'members'])
    const created = ctx.discussions.create(userOf(req), body)
    return reply.code(201).send(created)
  })

  app.get(`${base}/ultra/discussions`, signed, async (req) =>
    ctx.discussions.list(userOf(req), (req.query ?? {}) as Record<string, unknown>),
  )

  app.get<{ Params: { discussionId: string } }>(`${base}/ultra/discussions/:discussionId`, signed, async (req) =>
    ctx.discussions.get(userOf(req), req.params.discussionId),
  )

  app.post<{ Params: { discussionId: string } }>(
    `${base}/ultra/discussions/:discussionId/close`,
    signed,
    async (req) => ctx.discussions.close(userOf(req), req.params.discussionId),
  )

  app.get<{ Params: { discussionId: string } }>(
    `${base}/ultra/discussions/:discussionId/members`,
    signed,
    async (req) => ctx.discussions.listMembers(userOf(req), req.params.discussionId, (req.query ?? {}) as Record<string, unknown>),
  )

  app.post<{ Params: { discussionId: string } }>(
    `${base}/ultra/discussions/:discussionId/members`,
    signed,
    async (req) => {
      const body = (req.body ?? {}) as Record<string, unknown>
      assertNoUnknownFields(body, ['members'])
      return ctx.discussions.addMembers(userOf(req), req.params.discussionId, body)
    },
  )

  app.patch<{ Params: { discussionId: string; accountId: string } }>(
    `${base}/ultra/discussions/:discussionId/members/:accountId`,
    signed,
    async (req) => {
      const body = (req.body ?? {}) as Record<string, unknown>
      assertNoUnknownFields(body, ['responsibility'])
      return ctx.discussions.updateResponsibility(userOf(req), req.params.discussionId, req.params.accountId, body)
    },
  )

  app.delete<{ Params: { discussionId: string; accountId: string } }>(
    `${base}/ultra/discussions/:discussionId/members/:accountId`,
    signed,
    async (req, reply) => {
      ctx.discussions.removeMember(userOf(req), req.params.discussionId, req.params.accountId)
      return reply.code(204).send()
    },
  )

  app.post<{ Params: { discussionId: string; accountId: string } }>(
    `${base}/ultra/discussions/:discussionId/members/:accountId/ready`,
    signed,
    async (req) => {
      const body = (req.body ?? {}) as Record<string, unknown>
      assertNoUnknownFields(body, ['trackId'])
      return ctx.discussions.ready(userOf(req), req.params.discussionId, req.params.accountId, body)
    },
  )

  app.post<{ Params: { discussionId: string; accountId: string } }>(
    `${base}/ultra/discussions/:discussionId/members/:accountId/failed`,
    signed,
    async (req) => {
      const body = (req.body ?? {}) as Record<string, unknown>
      assertNoUnknownFields(body, ['error'])
      return ctx.discussions.failed(userOf(req), req.params.discussionId, req.params.accountId, body)
    },
  )

  app.post<{ Params: { discussionId: string } }>(
    `${base}/ultra/discussions/:discussionId/messages`,
    signed,
    async (req, reply) => {
      const body = (req.body ?? {}) as Record<string, unknown>
      assertNoUnknownFields(body, [
        'eventId', 'author', 'authorType', 'receiver', 'receiverType', 'content', 'attachments',
      ], { allowIdentity: true })
      const event = ctx.discussions.sendMessage(userOf(req), req.params.discussionId, body)
      return reply.code(201).send(event)
    },
  )

  app.get<{ Params: { discussionId: string } }>(
    `${base}/ultra/discussions/:discussionId/messages`,
    signed,
    async (req) => ctx.discussions.listMessages(userOf(req), req.params.discussionId, (req.query ?? {}) as Record<string, unknown>),
  )

  app.get(`${base}/ultra/events`, signed, async (req) =>
    ctx.discussions.listEvents(userOf(req), (req.query ?? {}) as Record<string, unknown>),
  )

  app.get(`${base}/ultra/events/cursor`, signed, async (req) => ctx.discussions.eventCursor(userOf(req)))
}
