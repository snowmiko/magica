/**
 * issue core (C1–C6): submit / query / overwrite / abandon / batch status / list.
 *
 * This layer is **1:1 with the protocol** and only does three things:
 *  1. input validation (`issueId` shape, enums); invalid input → **zero requests**;
 *  2. wire translation (`*Meta` → JSON text, `dependsOn` → JSON text, `permission: ''` → `null`);
 *  3. read normalization (`dependsOn` is always `string[]`).
 *
 * Does not do: write-then-read-back (D12), cross-endpoint composition (that is the composite layer `sdk.ts`).
 */
import type { CastboardTransport } from '../transport.js';
import { type CastboardResult } from '../result.js';
import { type CastboardIssue, type CastboardIssueInput, type CastboardIssuePage, type CastboardIssueQuery, type CastboardIssueStatus, type CastboardStatusBatchResult, type CastboardStatusUpdate } from '../types.js';
import { CastboardAttachmentApi } from './attachment.js';
import { CastboardCommentApi } from './comment.js';
import { CastboardSourceApi } from './source.js';
import { CastboardWorkspaceApi } from './workspaces.js';
export declare class CastboardIssueApi {
    private readonly transport;
    readonly attachment: CastboardAttachmentApi;
    readonly comment: CastboardCommentApi;
    readonly source: CastboardSourceApi;
    readonly workspace: CastboardWorkspaceApi;
    constructor(transport: CastboardTransport);
    /**
     * C1 `POST /issues/batch`: batch submit (**atomic per batch**, returns `issueId[]`, in the same order as input).
     *
     * An empty `dependsOn` list drops the whole field (never writes `"[]"`).
     */
    submit(issues: readonly CastboardIssueInput[]): Promise<CastboardResult<string[]>>;
    /** C3 `GET /issues/{issueId}`: single (normalizes `dependsOn` back to `string[]`) */
    get(issueId: string): Promise<CastboardResult<CastboardIssue>>;
    /** C4 `PUT /issues/{issueId}`: full-field overwrite (**omitted fields keep their old value**; only an explicit `null` clears them) */
    replace(issueId: string, patch: CastboardIssueInput): Promise<CastboardResult<CastboardIssue>>;
    /** C5 `DELETE /issues/{issueId}`: abandon (soft delete, sets `abandoned`) */
    abandon(issueId: string): Promise<CastboardResult<void>>;
    /**
     * C6 `POST /issues/status/batch`: batch status update (**partial success**, HTTP always 200).
     *
     * Per-item failures go into `failed[]`; `status_conflict` means a concurrent race was lost, **do not retry**.
     */
    updateStatuses(updates: readonly CastboardStatusUpdate[]): Promise<CastboardResult<CastboardStatusBatchResult>>;
    /**
     * C2 `GET /issues`: paginated query.
     *
     * Input accepts both `page` (raw style) and `pageNum`; output **returns both** and they are always equal (D11).
     */
    list(query?: CastboardIssueQuery): Promise<CastboardResult<CastboardIssuePage>>;
    /** For the composite layer's status check: guard for `CastboardIssueStatus` (avoids importing types again in the composite layer) */
    static isStatus(value: unknown): value is CastboardIssueStatus;
}
