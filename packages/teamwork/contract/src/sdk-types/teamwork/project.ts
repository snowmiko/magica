/**
 * teamwork.project (B1 / B3–B6 / B8–B10): project management surface (writable).
 *
 * Division with `project.ts` (read-only `projectList` / `projectMembers`):
 *  - This file is the full CRUD for `/projects*` (legacy castboard's `teamwork` group);
 *  - The read-only view is a separate group to keep the `project.list/members` call shape in raw unchanged.
 */
import type { CastboardTransport } from '../transport.js';
import { type CastboardResult } from '../result.js';
import { type CastboardProjectCreateInput, type CastboardProjectDetail, type CastboardProjectMember, type CastboardProjectMemberInput, type CastboardProjectMemberPageQuery, type CastboardProjectMemberUpdateInput, type CastboardProjectPageQuery, type CastboardProjectUpdateInput, type CastboardAccountOption, type CastboardTeamworkPage, type CastboardTeamworkProject } from '../types.js';
export declare class CastboardTeamworkProjectApi {
    private readonly transport;
    constructor(transport: CastboardTransport);
    /** B1 `GET /projects`: projects visible to me (paginated; administrator sees all) */
    list(query?: CastboardProjectPageQuery): Promise<CastboardResult<CastboardTeamworkPage<CastboardTeamworkProject>>>;
    /**
     * B2 `GET /projects/mine`: projects I participate in.
     * The server returns a **bare array** (not paginated); wrap it into `CastboardTeamworkPage` to keep raw's return shape.
     */
    mine(query?: {
        includeArchived?: boolean;
    }): Promise<CastboardResult<CastboardTeamworkPage<CastboardTeamworkProject>>>;
    /** B3 `GET /projects/{id}`: project detail (includes members; non-members get 404, not 403) */
    detail(projectId: number | string): Promise<CastboardResult<CastboardProjectDetail>>;
    /**
     * B4 `POST /projects`: create project.
     *
     * **`owner` cannot be specified**: in this protocol owner = creator (`created_by` is also filled by the server).
     * Passing a different `owner` → local `invalid_body` (zero requests), avoiding "assuming we can create on someone's behalf".
     */
    create(input: CastboardProjectCreateInput & {
        owner?: string;
    }): Promise<CastboardResult<CastboardProjectDetail>>;
    /** B5 `PUT /projects/{id}`: partial update (omitted fields untouched; after archiving only status may change) */
    update(projectId: number | string, input: CastboardProjectUpdateInput): Promise<CastboardResult<CastboardProjectDetail>>;
    /** B6 `DELETE /projects/{id}`: hard delete (has issues → 409 project_has_issues) */
    remove(projectId: number | string): Promise<CastboardResult<void>>;
    /** B7a `GET /projects/{id}/accounts?q=`: member search (owner/manager/admin/leader) */
    searchAccounts(projectId: number | string, keyword: string): Promise<CastboardResult<CastboardAccountOption[]>>;
    /** B7 `GET /projects/{id}/members` (paginated human + assistant members) */
    members(projectId: number | string, query?: CastboardProjectMemberPageQuery): Promise<CastboardResult<CastboardTeamworkPage<CastboardProjectMember>>>;
    /** B8 `POST /projects/{id}/members`: add member / change role (upsert; `owner` cannot be granted) */
    memberAdd(projectId: number | string, input: CastboardProjectMemberInput): Promise<CastboardResult<CastboardProjectMember>>;
    /** Update an assistant project member's summary / capabilities via the unified member route. */
    memberUpdate(projectId: number | string, accountId: string, input: CastboardProjectMemberUpdateInput): Promise<CastboardResult<CastboardProjectMember>>;
    /** B9 `DELETE /projects/{id}/members/{accountId}`: the memberId in the path is the **account**, not members[].id */
    memberRemove(projectId: number | string, accountId: string): Promise<CastboardResult<void>>;
    /** B10 `PUT /projects/{id}/owner`: transfer owner (the old owner becomes manager) */
    transferOwner(projectId: number | string, accountId: string): Promise<CastboardResult<CastboardProjectDetail>>;
    /** Role management does not need this project; kept as a type outlet for the global role guard (avoids an unused import) */
    static isGlobalRole(value: unknown): boolean;
}
