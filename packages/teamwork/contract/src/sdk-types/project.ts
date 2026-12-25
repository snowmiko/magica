/**
 * Read-only project view (B2 / B7): `client.project.list()` / `client.project.members()`.
 *
 * Why it coexists with `teamwork.project`:
 *  - The legacy castboard `project` group is the read-only view on "/api/internal/projects*" (my projects + members);
 *  - Write operations (create / update / delete / add member / transfer) live in `teamwork.project`.
 * The paths differ (`/projects/mine` + `/projects/{id}/members`), so they do not overlap.
 */
import type { CastboardTransport } from './transport.js';
import { type CastboardResult } from './result.js';
import type { CastboardProject, CastboardProjectMember, CastboardProjectMemberPageQuery, CastboardTeamworkPage } from './types.js';
export declare class CastboardProjectApi {
    private readonly transport;
    constructor(transport: CastboardTransport);
    /** B2 `GET /projects/mine`: projects I participate in (**bare array**, not paginated) */
    list(query?: {
        includeArchived?: boolean;
    }): Promise<CastboardResult<CastboardProject[]>>;
    /** B7 `GET /projects/{id}/members`: paginated project members (human and assistant) */
    members(projectId: number | string, query?: CastboardProjectMemberPageQuery): Promise<CastboardResult<CastboardTeamworkPage<CastboardProjectMember>>>;
}
