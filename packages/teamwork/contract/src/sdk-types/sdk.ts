/**
 * Composite layer: **24 semantic methods + 1 extension (E1)**. This is the layer the collaboration plugin actually calls.
 *
 * Three-layer discipline (boundary with the atomic layer):
 *  1. Each method only "assembles endpoints once in a fixed order"; **no internal sleep / no retry-until-success / no waiting for remote changes** (D20);
 *  2. Validation first: anything decidable locally returns an envelope with **zero requests**;
 *  3. Failure semantics must be judgeable: `status_conflict` (do not retry) / `update_rejected` (check failed[]) /
 *     `read_back_failed` (already written, carries `created`).
 *
 * One-to-one with raw's 24 methods; differences are recorded item by item in `docs/design/castboard-sdk-design.zh.md` §14.
 */
import type { CastboardClient } from './client.js';
import { type CastboardErrorCode, type CastboardResult } from './result.js';
import { type CastboardAttachment, type CastboardAttachmentInput, type CastboardAttachmentRole, type CastboardComment, type CastboardCommentAuthorType, type CastboardCommentIncrement, type CastboardCommentIncrementQuery, type CastboardCommentRole, type CastboardDevice, type CastboardDeviceWorkspace, type CastboardIssue, type CastboardIssueStatus, type CastboardOs, type CastboardPermission, type CastboardProject, type CastboardProjectMember, type CastboardSource, type CastboardSourceInput, type CastboardStatusFailure, type CastboardUrgency } from './types.js';
export interface CastboardProjectMemberQuery {
    /** `true` = keep only roles that can dispatch work (owner / manager) */
    manager?: boolean;
}
export interface CastboardMyInstanceIssuesOptions {
    status?: CastboardIssueStatus;
    pageSize?: number;
    maxPages?: number;
    os?: CastboardOs;
    instance?: string;
    userId?: string;
}
export interface CastboardMyInstanceIssues {
    instance: string;
    userId: string;
    os: CastboardOs;
    scanned: number;
    pages: number;
    truncated: boolean;
    items: CastboardIssue[];
    unclaimed: CastboardIssue[];
    otherInstance: CastboardIssue[];
}
/** Attachment spec: a path string, or an object with role/description (default role `assigner` at creation) */
export type CastboardIssueAttachmentSpec = string | {
    path: string;
    role?: CastboardAttachmentRole;
    description?: string;
};
export interface CastboardIssueCreateInput {
    issueId?: string;
    /** Top level takes precedence; falls back to `assignerMeta.title` (D9) */
    title?: string;
    detail?: string;
    /** Legacy API compatibility: **must equal the current logged-in account** (D18) */
    assigner?: string;
    assignee: string;
    /** Target instance `ip:port` (which machine to dispatch to; raw's create input includes it) */
    assigneeInstance?: string;
    assignerTask?: string;
    assignerMeta?: string | Record<string, unknown> | unknown[];
    cwd?: string;
    urgency?: CastboardUrgency;
    permission?: CastboardPermission | '' | null;
    projectId?: number;
    source?: string;
    sourceInstance?: string;
    dependsOn?: readonly string[] | null;
    attachments?: readonly CastboardIssueAttachmentSpec[];
    /** When hitting an existing `issueId`: default `skip` (read once, skip if consistent, D13) */
    onExist?: 'skip' | 'overwrite';
}
export interface CastboardIssueCreateResult {
    issue: CastboardIssue;
    attachments: CastboardAttachmentInput[];
    /** `true` = an existing record was hit and skipped (`onExist:'skip'`) */
    skipped: boolean;
}
export interface CastboardIssueCreateManyResult {
    issues: CastboardIssue[];
    attachments: CastboardAttachmentInput[];
    skipped: string[];
}
export interface CastboardIssueUpdateStatusInput {
    issueId: string;
    status: CastboardIssueStatus;
    expectedStatus?: CastboardIssueStatus;
    assigneeTask?: string;
    assigneeInstance?: string;
    assigneeMeta?: string | Record<string, unknown> | unknown[];
    assignedAt?: string;
}
export interface CastboardIssueClaimResult {
    claimed: string[];
    failed: CastboardStatusFailure[];
    issues: CastboardIssue[];
}
export interface CastboardIssueAbandonResult {
    abandoned: string[];
    failed: CastboardStatusFailure[];
}
export interface CastboardIssueRoutingResult {
    routed: string[];
    failed: CastboardStatusFailure[];
}
export interface CastboardIssueFinalizeInput {
    status: 'success' | 'failed';
    assigneeMeta: string | Record<string, unknown> | unknown[];
    assigneeTask?: string;
    attachments?: readonly CastboardIssueAttachmentSpec[];
}
export interface CastboardIssueFinalizeResult {
    issue: CastboardIssue;
    attachments: CastboardAttachmentInput[];
}
export interface CastboardIssueRoutedInput {
    assigneeTask: string;
    cwd: string;
    assignerMeta: string | Record<string, unknown> | unknown[];
    urgency?: CastboardUrgency;
    permission?: CastboardPermission;
    assignedAt?: string;
}
export interface CastboardIssueAttachmentDownloadItem {
    attachment: CastboardAttachment;
    path: string;
    size: number;
}
export interface CastboardIssueAttachmentDownloadFailure {
    fileId: string;
    fileName: string;
    code: CastboardErrorCode;
    reason: string;
}
export interface CastboardIssueAttachmentDownloadResult {
    outputDir: string;
    downloaded: CastboardIssueAttachmentDownloadItem[];
    failed: CastboardIssueAttachmentDownloadFailure[];
}
export interface CastboardIssueAttachmentDownloadOptions {
    role?: CastboardAttachmentRole;
}
export interface CastboardIssueCommentInput {
    commentId: string;
    content: string;
    commentAt?: string;
    commentRole?: CastboardCommentRole | (string & {});
    commentAuthorType?: CastboardCommentAuthorType | (string & {});
}
export interface CastboardIssueCommentFailure {
    index: number;
    content: string;
    code: CastboardErrorCode;
    reason: string;
}
export interface CastboardIssueAddCommentsResult {
    issueId: string;
    written: number;
    failed: CastboardIssueCommentFailure[];
}
export interface CastboardWorkspaceIndexInput {
    detail: string;
    userId?: string;
    instance?: string;
}
export interface CastboardWorkspacePortalInput {
    workspaceId: string;
    cwd: string;
    detail: string;
    userId?: string;
    instance?: string;
}
export interface CastboardWorkspacePortalQuery {
    workspaceId: string;
    instance: string;
    userId?: string;
}
/** E1 (protocol extension): batch status query for dependency gating */
export interface CastboardIssueStatusesQuery {
    issueIds: readonly string[];
    /** Concurrency cap, default 4 (the base gate is also 4) */
    concurrency?: number;
}
export type CastboardIssueStatuses = Record<string, CastboardIssueStatus | null>;
/** Unexpected exception fallback: fold into `status:0 / internal_error`; never let a reject escape */
export declare function guard<T>(name: string, fn: () => Promise<CastboardResult<T>>): Promise<CastboardResult<T>>;
export declare function queryMyProjects(client: CastboardClient): Promise<CastboardResult<CastboardProject[]>>;
export declare function queryProjectMembers(client: CastboardClient, projectId: number | string, options?: CastboardProjectMemberQuery): Promise<CastboardResult<CastboardProjectMember[]>>;
export declare function queryUserDevices(client: CastboardClient, userId: string): Promise<CastboardResult<CastboardDevice[]>>;
export declare function queryMyInstanceIssues(client: CastboardClient, options?: CastboardMyInstanceIssuesOptions): Promise<CastboardResult<CastboardMyInstanceIssues>>;
export declare function issueCreateMany(client: CastboardClient, inputs: readonly CastboardIssueCreateInput[]): Promise<CastboardResult<CastboardIssueCreateManyResult>>;
export declare function issueCreate(client: CastboardClient, input: CastboardIssueCreateInput): Promise<CastboardResult<CastboardIssueCreateResult>>;
export declare function issueUpdateStatus(client: CastboardClient, input: CastboardIssueUpdateStatusInput): Promise<CastboardResult<CastboardIssue>>;
export declare function issueClaim(client: CastboardClient, issueIds: readonly string[]): Promise<CastboardResult<CastboardIssueClaimResult>>;
export declare function issueAbandon(client: CastboardClient, issueIds: readonly string[]): Promise<CastboardResult<CastboardIssueAbandonResult>>;
export declare function issueRouting(client: CastboardClient, issueIds: readonly string[]): Promise<CastboardResult<CastboardIssueRoutingResult>>;
export declare function issueRunning(client: CastboardClient, issueId: string): Promise<CastboardResult<CastboardIssue>>;
export declare function issueFinalize(client: CastboardClient, issueId: string, input: CastboardIssueFinalizeInput): Promise<CastboardResult<CastboardIssueFinalizeResult>>;
export declare function issueRouted(client: CastboardClient, issueId: string, input: CastboardIssueRoutedInput): Promise<CastboardResult<CastboardIssue>>;
export declare function castboardIssueSources(client: CastboardClient, code?: string): Promise<CastboardResult<CastboardSource[]>>;
export declare function castboardAddIssueSource(client: CastboardClient, input: CastboardSourceInput): Promise<CastboardResult<CastboardSource>>;
export declare function castboardDownloadIssueAttachments(client: CastboardClient, issueId: string, outputDir: string, options?: CastboardIssueAttachmentDownloadOptions): Promise<CastboardResult<CastboardIssueAttachmentDownloadResult>>;
export declare function castboardIssueComments(client: CastboardClient, issueId: string): Promise<CastboardResult<CastboardComment[]>>;
export declare function castboardAddIssueComments(client: CastboardClient, issueId: string, comments: readonly CastboardIssueCommentInput[]): Promise<CastboardResult<CastboardIssueAddCommentsResult>>;
export declare function castboardCommentsSince(client: CastboardClient, query?: CastboardCommentIncrementQuery): Promise<CastboardResult<CastboardCommentIncrement>>;
export declare function castboardCommentCursor(client: CastboardClient): Promise<CastboardResult<number>>;
export declare function castboardWorkspaceIndexes(client: CastboardClient, userId?: string): Promise<CastboardResult<CastboardDeviceWorkspace[]>>;
export declare function castboardWorkspacePortal(client: CastboardClient, query: CastboardWorkspacePortalQuery): Promise<CastboardResult<CastboardDeviceWorkspace | null>>;
export declare function castboardUpsertWorkspaceIndex(client: CastboardClient, input: CastboardWorkspaceIndexInput): Promise<CastboardResult<CastboardDeviceWorkspace>>;
export declare function castboardUpsertWorkspacePortal(client: CastboardClient, input: CastboardWorkspacePortalInput): Promise<CastboardResult<CastboardDeviceWorkspace>>;
export declare function castboardIssueStatuses(client: CastboardClient, query: CastboardIssueStatusesQuery): Promise<CastboardResult<CastboardIssueStatuses>>;
/** List of composite method names (for test reconciliation; E1 is listed separately with the `E:` prefix) */
export declare const CASTBOARD_COMPOSITES: readonly ["castboardMyProjects", "castboardProjectMembers", "castboardUserDevices", "castboardMyInstanceIssues", "issueCreate", "issueCreateMany", "issueUpdateStatus", "issueClaim", "issueAbandon", "issueRouting", "issueRunning", "issueFinalize", "issueRouted", "castboardIssueSources", "castboardAddIssueSource", "castboardDownloadIssueAttachments", "castboardIssueComments", "castboardAddIssueComments", "castboardCommentsSince", "castboardCommentCursor", "castboardWorkspaceIndexes", "castboardWorkspacePortal", "castboardUpsertWorkspaceIndex", "castboardUpsertWorkspacePortal"];
/** Extension composite methods (not counted in raw's 24) */
export declare const CASTBOARD_EXTENSION_COMPOSITES: readonly ["castboardIssueStatuses"];
/** Default device info for diagnostics/logging */
export declare function defaultDeviceInfo(): {
    host: string;
    os: string;
    port?: number;
};
/** One-off utility: saves a UUID generation when building an external `CastboardIssueCommentInput` */
export declare function newCommentId(): string;
