/**
 * Project management (shared-library side) business rules.
 *
 * Location convention (per user request): **project management code lives in `dsh-magica-teamwork/src/sdk`**.
 * Only **pure functions** live here (role determination, private project limit, visibility permissions,
 * pagination normalization); types all reuse the wire types from `./types.js`; do not build another set.
 *
 * Rule sources: the raw "s/v/t" three docs (2 components / 13 endpoints / permission matrix and two product rules).
 *
 * @module dsh-teamwork/sdk/project-management
 */
import type { CastboardDevice, CastboardIssue, CastboardMemberRole, CastboardProject, CastboardProjectMember, CastboardTeamworkPage } from './types.js';
/** Global role (`unknown` = not found, **not the same as** a regular user). */
export type RoleLookup = 'administrator' | 'leader' | 'user' | 'unknown';
/** Effective role from the UI's perspective. */
export type EffectiveRole = 'admin' | 'owner' | 'manager' | 'member' | 'none';
/** Private project member limit (**including the owner**). */
export declare const PRIVATE_PROJECT_MEMBER_LIMIT = 5;
/** Pagination defaults and maximum (consistent with the `dsh-teamwork/1` protocol). */
export declare const PAGE_SIZE_DEFAULT = 20;
export declare const PAGE_SIZE_MAX = 200;
/** Session/identity surface (replaces raw's `GET /session`). */
export interface SessionInfo {
    userId: string;
    baseUrl: string;
    role: RoleLookup;
    roleKnown: boolean;
    canCreateProject: boolean;
}
/** Directory person row. */
export interface PersonRow {
    userId: string;
    displayName?: string;
    dept?: string;
}
/** Directory query result (degrades to an empty list + `degraded` on failure). */
export interface PeopleResult {
    items: PersonRow[];
    degraded: boolean;
    reason?: string;
}
/**
 * Compute the effective role.
 *
 * Priority: global administrator > project owner (`owner` or `createdBy` match) > member-table role > none.
 */
export declare function effectiveRoleOf(input: {
    globalRole: RoleLookup;
    userId: string | null | undefined;
    project?: Pick<CastboardProject, 'owner' | 'createdBy'>;
    memberRole?: CastboardMemberRole;
}): EffectiveRole;
/** Whether a project can be created (`roleKnown === false` **does not block**: not found is not the same as no permission). */
export declare function canCreateProject(role: RoleLookup, roleKnown: boolean): boolean;
/** Whether a private project can be created (ignores role; the member limit is the backstop). */
export declare function canCreatePrivateProject(userId: string | null | undefined): boolean;
/** Whether basic project info (name/description/owner) can be edited. */
export declare function canEditProject(role: EffectiveRole): boolean;
/** Whether the project can be deleted. */
export declare function canDeleteProject(role: EffectiveRole): boolean;
/** Whether members can be added/removed or roles changed (a manager can only assign `member`). */
export declare function canManageMembers(role: EffectiveRole): boolean;
/** Whether this role can be granted (`owner` cannot be granted directly). */
export declare function canAssignRole(actor: EffectiveRole, next: CastboardMemberRole): boolean;
/** Whether the private project is at its limit (**including the owner**). */
export declare function privateMemberCapReached(memberCount: number, limit?: number): boolean;
/**
 * Whether a member can be added.
 *
 * Reject when a private project is at its limit (role changes are rejected too, otherwise the limit can
 * be bypassed). **Removing members is always allowed** (otherwise deadlock).
 */
export declare function canAddMember(input: {
    visibility: string;
    memberCount: number;
    alreadyMember?: boolean;
    limit?: number;
}): boolean;
/**
 * Whether visibility can be switched: **global administrator only**; read-only windows cannot;
 * switching to `private` also requires the member count to be within the limit.
 */
export declare function canSwitchVisibility(input: {
    globalRole: RoleLookup;
    readOnly?: boolean;
    next: string;
    memberCount: number;
    limit?: number;
}): boolean;
/** Pagination normalization: page ≥ 1, page size 1..200 (default 20). */
export declare function normalizePageQuery(pageNum?: number, pageSize?: number): {
    pageNum: number;
    pageSize: number;
};
/** Slice a page in memory (server-side pagination is the protocol's job; this is for tests and small data). */
export declare function pageOf<T>(items: readonly T[], pageNum?: number, pageSize?: number): CastboardTeamworkPage<T>;
/** Session info + `canCreateProject` (the equivalent of `GET /session`). */
export declare function sessionOf(input: {
    userId: string;
    baseUrl: string;
    globalRole: RoleLookup;
}): SessionInfo;
/** Read model for the project management tab (consumed directly by the component layer). */
export interface ProjectManagementModel {
    session: SessionInfo;
    role: EffectiveRole;
    projects: CastboardTeamworkPage<CastboardProject>;
    devices: CastboardTeamworkPage<CastboardDevice>;
    issues: CastboardTeamworkPage<CastboardIssue>;
}
/** Capability set for the project detail page (saves scattering calculations across components). */
export declare function detailCapabilities(input: {
    session: SessionInfo;
    detail: {
        owner: string | null;
        createdBy: string | null;
        visibility: string;
        memberCount: number;
    };
    members: readonly CastboardProjectMember[];
    readOnly?: boolean;
}): {
    role: EffectiveRole;
    canEdit: boolean;
    canDelete: boolean;
    canManageMembers: boolean;
    canAddMember: boolean;
    canSwitchVisibility: boolean;
    canBecomePrivate: boolean;
};
