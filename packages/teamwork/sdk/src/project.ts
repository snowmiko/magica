/**
 * Read-only project view (B2 / B7): `client.project.list()` / `client.project.members()`.
 *
 * Why it coexists with `teamwork.project`:
 *  - The legacy castboard `project` group is the read-only view on "/api/internal/projects*" (my projects + members);
 *  - Write operations (create / update / delete / add member / transfer) live in `teamwork.project`.
 * The paths differ (`/projects/mine` + `/projects/{id}/members`), so they do not overlap.
 */

import type { CastboardTransport } from './transport.ts'
import { castboardOk, type CastboardResult } from './result.ts'
import type {
  CastboardProject,
  CastboardProjectMember,
  CastboardProjectMemberPageQuery,
  CastboardTeamworkPage,
} from './types.ts'
import { pageParams, toProjectId } from './wire.ts'
import { normalizeProjectMemberPage } from './teamwork/shared.ts'
import { mapFailure } from './teamwork/shared.ts'

export class CastboardProjectApi {
  private readonly transport: CastboardTransport

  constructor(transport: CastboardTransport) {
    this.transport = transport
  }

  /** B2 `GET /projects/mine`: projects I participate in (**bare array**, not paginated) */
  async list(query: { includeArchived?: boolean } = {}): Promise<CastboardResult<CastboardProject[]>> {
    const result = await this.transport.call<CastboardProject[] | null>('projectList', {}, {
      query: { includeArchived: query.includeArchived },
    })
    if (!result.ok) return result
    return castboardOk(result.status, Array.isArray(result.data) ? result.data : [])
  }

  /** B7 `GET /projects/{id}/members`: paginated project members (human and assistant) */
  async members(
    projectId: number | string,
    query: CastboardProjectMemberPageQuery = {},
  ): Promise<CastboardResult<CastboardTeamworkPage<CastboardProjectMember>>> {
    const id = toProjectId(projectId)
    if (!id.ok) return id.fail
    const { pageNum, pageSize } = pageParams(query)
    const result = await this.transport.call<unknown>('projectMembers', { id: id.value }, {
      query: { pageNum, pageSize, memberKind: query.memberKind },
    })
    if (!result.ok) return mapFailure(result, { 403: 'forbidden', 404: 'project_not_found' })
    return castboardOk(result.status, normalizeProjectMemberPage(result.data, { pageNum, pageSize }))
  }
}
