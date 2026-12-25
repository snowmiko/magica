import type {
  CastboardAssignableRole,
  CastboardComment,
  CastboardIssueStatus,
  CastboardProjectStatus,
  CastboardProjectVisibility,
  TeamworkServiceFace,
} from '@meiyukichan/dsh-magica-teamwork-contract'

export interface TeamworkPanelResponse {
  status: number
  value: unknown
}

interface TeamworkPanelRoute {
  service: TeamworkServiceFace
  method: string
  parts: string[]
  query: URLSearchParams
  body: Record<string, unknown>
}

export async function handleTeamworkPanelRequest(
  service: TeamworkServiceFace,
  method: string,
  path: string,
  query: URLSearchParams,
  body: Record<string, unknown>,
): Promise<TeamworkPanelResponse> {
  const parts = path.split('/').filter(part => part !== '').map(decodeURIComponent)
  const route: TeamworkPanelRoute = { service, method, parts, query, body }

  const authResponse = await routeTeamworkAuth(route)
  if (authResponse !== undefined) return authResponse
  const projectResponse = await routeTeamworkProjects(route)
  if (projectResponse !== undefined) return projectResponse
  const deviceResponse = await routeTeamworkDevices(route)
  if (deviceResponse !== undefined) return deviceResponse
  const issueResponse = await routeTeamworkIssues(route)
  if (issueResponse !== undefined) return issueResponse

  return { status: 404, value: { message: `teamwork panel route not found: ${method} ${path}` } }
}

async function routeTeamworkAuth(route: TeamworkPanelRoute): Promise<TeamworkPanelResponse | undefined> {
  const { service, method, parts } = route
  if (parts.length === 1 && parts[0] === 'auth' && method === 'GET') {
    const me = await service.auth.me().catch(() => undefined)
    if (me?.ok === true) {
      return panelOk({
        state: service.state,
        accountId: me.data.accountId,
        displayName: me.data.displayName,
        globalRole: me.data.globalRole,
      })
    }
    return panelOk({ state: service.state, accountId: service.accountId, globalRole: service.globalRole })
  }
  return undefined
}

async function routeTeamworkProjects(route: TeamworkPanelRoute): Promise<TeamworkPanelResponse | undefined> {
  const { service, method, parts, query, body } = route
  if (parts[0] !== 'projects') return undefined

  if (parts.length === 1 && method === 'GET') {
    return unwrapPanelResult(await service.teamwork.project.list({
      pageNum: readNumberQuery(query, 'pageNum') ?? 1,
      pageSize: readNumberQuery(query, 'pageSize') ?? 20,
      ...(query.get('keyword') === null ? {} : { keyword: query.get('keyword') ?? '' }),
      includeArchived: query.get('includeArchived') === '1',
      ...(query.get('sort') === 'name' ? { sort: 'name' as const } : {}),
    }))
  }
  if (parts.length === 2 && parts[1] === 'mine' && method === 'GET') {
    return unwrapPanelResult(await service.teamwork.project.list({
      pageNum: readNumberQuery(query, 'pageNum') ?? 1,
      pageSize: readNumberQuery(query, 'pageSize') ?? 20,
      ...(query.get('keyword') === null ? {} : { keyword: query.get('keyword') ?? '' }),
      includeArchived: query.get('includeArchived') === '1',
      ...(query.get('sort') === 'name' ? { sort: 'name' as const } : {}),
      mine: true,
    }))
  }
  if (parts.length === 1 && method === 'POST') {
    return unwrapPanelResult(await service.teamwork.project.create({
      name: requireString(body, 'name'),
      ...(readOptionalString(body, 'visibility') === undefined ? {} : { visibility: readOptionalString(body, 'visibility') as CastboardProjectVisibility }),
      ...(readOptionalString(body, 'description') === undefined ? {} : { description: readOptionalString(body, 'description') }),
    }))
  }
  if (parts.length === 2 && method === 'GET') {
    return unwrapPanelResult(await service.teamwork.project.detail(parseTeamworkProjectId(parts[1])))
  }
  if (parts.length === 2 && method === 'PUT') {
    return unwrapPanelResult(await service.teamwork.project.update(parseTeamworkProjectId(parts[1]), {
      ...(readOptionalString(body, 'name') === undefined ? {} : { name: readOptionalString(body, 'name') }),
      ...(body['description'] === undefined ? {} : { description: body['description'] === null ? null : String(body['description']) }),
      ...(readOptionalString(body, 'visibility') === undefined ? {} : { visibility: readOptionalString(body, 'visibility') as CastboardProjectVisibility }),
      ...(readOptionalString(body, 'status') === undefined ? {} : { status: readOptionalString(body, 'status') as CastboardProjectStatus }),
    }))
  }
  if (parts.length === 2 && method === 'DELETE') {
    const result = await service.teamwork.project.remove(parseTeamworkProjectId(parts[1]))
    return result.ok ? panelOk({ ok: true }) : panelFail(result)
  }
  if (parts.length === 3 && parts[2] === 'members' && method === 'GET') {
    const result = await service.teamwork.project.members(parseTeamworkProjectId(parts[1]), {
      pageNum: readNumberQuery(query, 'pageNum') ?? 1,
      pageSize: readNumberQuery(query, 'pageSize') ?? 200,
    })
    // The existing panel consumes an array; keep it stable until the page UI is migrated.
    return result.ok ? panelOk(result.data.items) : panelFail(result)
  }
  if (parts.length === 3 && parts[2] === 'accounts' && method === 'GET') {
    return unwrapPanelResult(await service.teamwork.project.searchAccounts(parseTeamworkProjectId(parts[1]), query.get('q') ?? ''))
  }
  if (parts.length === 3 && parts[2] === 'members' && method === 'POST') {
    const result = await service.teamwork.project.memberAdd(parseTeamworkProjectId(parts[1]), {
      accountId: requireString(body, 'accountId'),
      ...(readOptionalString(body, 'role') === undefined ? {} : { role: readOptionalString(body, 'role') as CastboardAssignableRole }),
    })
    return result.ok ? panelOk({ ok: true }) : panelFail(result)
  }
  if (parts.length === 4 && parts[2] === 'members' && method === 'DELETE') {
    const result = await service.teamwork.project.memberRemove(parseTeamworkProjectId(parts[1]), parts[3] ?? '')
    return result.ok ? panelOk({ ok: true }) : panelFail(result)
  }
  if (parts.length === 3 && parts[2] === 'owner' && method === 'PUT') {
    return unwrapPanelResult(await service.teamwork.project.transferOwner(parseTeamworkProjectId(parts[1]), requireString(body, 'accountId')))
  }
  return undefined
}

async function routeTeamworkDevices(route: TeamworkPanelRoute): Promise<TeamworkPanelResponse | undefined> {
  const { service, method, parts, query, body } = route
  if (parts[0] !== 'devices') return undefined

  if (parts.length === 2 && parts[1] === 'mine' && method === 'GET') {
    return unwrapPanelResult(await service.teamwork.device.mine({
      pageNum: readNumberQuery(query, 'pageNum') ?? 1,
      pageSize: readNumberQuery(query, 'pageSize') ?? 20,
    }))
  }
  if (parts.length === 1 && method === 'POST') {
    const port = body['port'] === undefined || body['port'] === null || body['port'] === '' ? 0 : Number(body['port'])
    if (!Number.isInteger(port) || port < 0 || port > 65535) return { status: 400, value: { message: 'port must be 0..65535' } }
    return unwrapPanelResult(await service.device.report({
      host: requireString(body, 'host'),
      port,
      ...(readOptionalString(body, 'os') === undefined ? {} : { os: readOptionalString(body, 'os') }),
    }))
  }
  if (parts.length === 2 && method === 'DELETE') {
    const result = await service.teamwork.device.remove(parts[1] ?? '')
    return result.ok ? panelOk({ ok: true }) : panelFail(result)
  }
  return undefined
}

async function routeTeamworkIssues(route: TeamworkPanelRoute): Promise<TeamworkPanelResponse | undefined> {
  const { service, method, parts, query, body } = route
  if (parts[0] !== 'issues') return undefined

  if (parts.length === 2 && parts[1] === 'mine' && method === 'GET') {
    const status = query.get('status')
    const mine = service.accountId !== null
    const result = await service.issue.list({
      pageNum: readNumberQuery(query, 'pageNum') ?? 1,
      pageSize: readNumberQuery(query, 'pageSize') ?? 20,
      ...(query.get('keyword') === null ? {} : { keyword: query.get('keyword') ?? '' }),
      ...(status === null || status === '' ? {} : { status: status as CastboardIssueStatus }),
      ...(mine ? { mine: true } : {}),
      // IM main-channel issues belong to the IM assistant, not this project-management list.
      excludeSource: 'im',
    })
    if (!result.ok) return panelFail(result)
    return panelOk({
      total: result.data.total,
      pageNum: result.data.pageNum,
      pageSize: result.data.pageSize,
      items: result.data.items.map(issue => ({
        id: issue.issueId,
        title: issue.title,
        status: issue.status,
        ...(issue.urgency === undefined ? {} : { urgency: issue.urgency }),
        ...(issue.assignee === undefined ? {} : { assignee: issue.assignee }),
        ...(issue.updatedAt === undefined ? {} : { updatedAt: issue.updatedAt }),
      })),
    })
  }
  if (parts.length === 3 && parts[2] === 'state' && method === 'GET') {
    const issueId = parts[1] ?? ''
    const [issue, comments] = await Promise.all([
      service.issue.get(issueId),
      service.issue.comment.list(issueId),
    ])
    if (!issue.ok) return panelFail(issue)
    return panelOk({
      issue: issue.data,
      comments: comments.ok ? comments.data.map(mapTeamworkCommentToPanel) : [],
    })
  }
  if (parts.length === 3 && parts[2] === 'cloud-comments' && method === 'GET') {
    const comments = await service.issue.comment.list(parts[1] ?? '')
    return comments.ok ? panelOk({ comments: comments.data.map(mapTeamworkCommentToPanel) }) : panelFail(comments)
  }
  if (parts.length === 3 && parts[2] === 'comment' && method === 'POST') {
    const added = await service.issue.comment.add(parts[1] ?? '', { content: requireString(body, 'body') })
    return added.ok ? panelOk(mapTeamworkCommentToPanel(added.data)) : panelFail(added)
  }
  return undefined
}

function mapTeamworkCommentToPanel(comment: CastboardComment): Record<string, unknown> {
  return {
    id: comment.commentId,
    body: comment.content,
    createdAt: Date.parse(comment.commentAt),
    role: comment.commentRole,
    authorType: comment.commentAuthorType,
    author: comment.author ?? undefined,
  }
}

function parseTeamworkProjectId(raw: string | undefined): number {
  const id = Number(raw)
  if (!Number.isInteger(id) || id <= 0) throw new Error(`invalid project id: ${raw ?? ''}`)
  return id
}

function readNumberQuery(query: URLSearchParams, name: string): number | undefined {
  const raw = query.get(name)
  if (raw === null || raw === '') return undefined
  const value = Number(raw)
  return Number.isFinite(value) ? value : undefined
}

function requireString(body: Record<string, unknown>, name: string): string {
  const value = body[name]
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`missing ${name}`)
  return value
}

function readOptionalString(body: Record<string, unknown>, name: string): string | undefined {
  const value = body[name]
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

function panelOk(value: unknown): TeamworkPanelResponse {
  return { status: 200, value }
}

function panelFail(result: { status: number; code: string; reason: string }): TeamworkPanelResponse {
  return { status: result.status >= 400 ? result.status : 502, value: { code: result.code, message: result.reason } }
}

function unwrapPanelResult<T>(
  result: { ok: true; data: T } | { ok: false; status: number; code: string; reason: string },
): TeamworkPanelResponse {
  return result.ok ? panelOk(result.data) : panelFail(result)
}
