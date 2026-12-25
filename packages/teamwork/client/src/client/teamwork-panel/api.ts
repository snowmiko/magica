import { teamworkRequest } from './model.ts'
import type {
  TeamworkComment,
  TeamworkDevice,
  TeamworkIssueRow,
  TeamworkMemberRole,
  TeamworkProject,
  TeamworkProjectMember,
  TeamworkProjectSort,
} from './types.ts'

export interface TeamworkListPage<T> {
  total: number
  pageNum: number
  pageSize: number
  items: T[]
}

export interface TeamworkListQuery {
  pageNum?: number
  pageSize?: number
  keyword?: string
}

export interface TeamworkProjectListQuery extends TeamworkListQuery {
  sort?: TeamworkProjectSort
}

export interface TeamworkIssueListQuery extends TeamworkListQuery {
  status?: string
}

export interface TeamworkDeviceListQuery {
  pageNum?: number
  pageSize?: number
}

function listQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.set(key, String(value))
  }
  const text = search.toString()
  return text === '' ? '' : `?${text}`
}

export interface TeamworkProjectCreatePayload {
  name: string
  description?: string
  visibility?: 'private'
}

export interface TeamworkProjectUpdatePayload {
  name: string
  description: string | null
}

export interface TeamworkDeviceCreatePayload {
  host: string
  port: number
  os?: string
}

export function fetchMyTeamworkProjects(
  apiBase: string,
  query: TeamworkProjectListQuery = {},
): Promise<TeamworkListPage<TeamworkProject>> {
  return teamworkRequest<TeamworkListPage<TeamworkProject>>(
    apiBase,
    `/projects/mine${listQuery({
      pageNum: query.pageNum,
      pageSize: query.pageSize,
      keyword: query.keyword,
      sort: query.sort,
    })}`,
  )
}

export function fetchTeamworkProjectPage(
  apiBase: string,
  query: TeamworkProjectListQuery = {},
): Promise<TeamworkListPage<TeamworkProject>> {
  return teamworkRequest<TeamworkListPage<TeamworkProject>>(
    apiBase,
    `/projects${listQuery({
      pageNum: query.pageNum,
      pageSize: query.pageSize,
      keyword: query.keyword,
      sort: query.sort,
    })}`,
  )
}

export function fetchMyTeamworkIssues(
  apiBase: string,
  query: TeamworkIssueListQuery = {},
): Promise<TeamworkListPage<TeamworkIssueRow>> {
  return teamworkRequest<TeamworkListPage<TeamworkIssueRow>>(
    apiBase,
    `/issues/mine${listQuery({
      pageNum: query.pageNum,
      pageSize: query.pageSize,
      keyword: query.keyword,
      status: query.status,
    })}`,
  )
}

export function fetchMyTeamworkDevices(
  apiBase: string,
  query: TeamworkDeviceListQuery = {},
): Promise<TeamworkListPage<TeamworkDevice>> {
  return teamworkRequest<TeamworkListPage<TeamworkDevice>>(
    apiBase,
    `/devices/mine${listQuery({
      pageNum: query.pageNum,
      pageSize: query.pageSize,
    })}`,
  )
}

export function fetchTeamworkAuth(apiBase: string): Promise<{ globalRole?: string; accountId?: string } | undefined> {
  return teamworkRequest<{ globalRole?: string; accountId?: string }>(apiBase, '/auth')
}

export function fetchTeamworkProject(apiBase: string, projectId: number): Promise<TeamworkProject> {
  return teamworkRequest<TeamworkProject>(apiBase, `/projects/${String(projectId)}`)
}

export function fetchTeamworkProjectMembers(apiBase: string, projectId: number): Promise<TeamworkProjectMember[]> {
  return teamworkRequest<TeamworkProjectMember[]>(apiBase, `/projects/${String(projectId)}/members`)
}

export function searchTeamworkProjectAccounts(
  apiBase: string,
  projectId: number,
  keyword: string,
): Promise<readonly { accountId: string; displayName: string | null; globalRole: string }[]> {
  return teamworkRequest<readonly { accountId: string; displayName: string | null; globalRole: string }[]>(
    apiBase,
    `/projects/${String(projectId)}/accounts?q=${encodeURIComponent(keyword)}`,
  )
}

export function createTeamworkProject(apiBase: string, payload: TeamworkProjectCreatePayload): Promise<TeamworkProject> {
  return teamworkRequest<TeamworkProject>(apiBase, '/projects', {
    method: 'POST',
    body: JSON.stringify({
      name: payload.name,
      ...(payload.description === undefined ? {} : { description: payload.description }),
      ...(payload.visibility === undefined ? {} : { visibility: payload.visibility }),
    }),
  })
}

export function updateTeamworkProject(
  apiBase: string,
  projectId: number,
  payload: TeamworkProjectUpdatePayload,
): Promise<TeamworkProject> {
  return teamworkRequest<TeamworkProject>(apiBase, `/projects/${String(projectId)}`, {
    method: 'PUT',
    body: JSON.stringify({
      name: payload.name,
      description: payload.description,
    }),
  })
}

export function deleteTeamworkProject(apiBase: string, projectId: number): Promise<unknown> {
  return teamworkRequest<unknown>(apiBase, `/projects/${String(projectId)}`, { method: 'DELETE' })
}

export function addTeamworkProjectMember(
  apiBase: string,
  projectId: number,
  accountId: string,
  role: TeamworkMemberRole,
): Promise<unknown> {
  return teamworkRequest<unknown>(apiBase, `/projects/${String(projectId)}/members`, {
    method: 'POST',
    body: JSON.stringify({ accountId, role }),
  })
}

export function removeTeamworkProjectMember(
  apiBase: string,
  projectId: number,
  accountId: string,
): Promise<unknown> {
  return teamworkRequest<unknown>(
    apiBase,
    `/projects/${String(projectId)}/members/${encodeURIComponent(accountId)}`,
    { method: 'DELETE' },
  )
}

export function transferTeamworkProjectOwner(
  apiBase: string,
  projectId: number,
  accountId: string,
): Promise<unknown> {
  return teamworkRequest<unknown>(apiBase, `/projects/${String(projectId)}/owner`, {
    method: 'PUT',
    body: JSON.stringify({ accountId }),
  })
}

export function createTeamworkDevice(
  apiBase: string,
  payload: TeamworkDeviceCreatePayload,
): Promise<unknown> {
  return teamworkRequest<unknown>(apiBase, '/devices', {
    method: 'POST',
    body: JSON.stringify({
      host: payload.host,
      port: payload.port,
      ...(payload.os === undefined ? {} : { os: payload.os }),
    }),
  })
}

export function deleteTeamworkDevice(apiBase: string, deviceId: number): Promise<unknown> {
  return teamworkRequest<unknown>(apiBase, `/devices/${String(deviceId)}`, { method: 'DELETE' })
}

export function fetchTeamworkIssueState(
  apiBase: string,
  issueId: string,
): Promise<{ issue?: Record<string, unknown>; comments?: TeamworkComment[] }> {
  return teamworkRequest<{ issue?: Record<string, unknown>; comments?: TeamworkComment[] }>(
    apiBase,
    `/issues/${encodeURIComponent(issueId)}/state`,
  )
}

export function fetchTeamworkIssueCloudComments(
  apiBase: string,
  issueId: string,
): Promise<{ comments?: TeamworkComment[] }> {
  return teamworkRequest<{ comments?: TeamworkComment[] }>(
    apiBase,
    `/issues/${encodeURIComponent(issueId)}/cloud-comments`,
  )
}

export function postTeamworkIssueComment(
  apiBase: string,
  issueId: string,
  body: string,
): Promise<TeamworkComment> {
  return teamworkRequest<TeamworkComment>(
    apiBase,
    `/issues/${encodeURIComponent(issueId)}/comment`,
    { method: 'POST', body: JSON.stringify({ body }) },
  )
}
