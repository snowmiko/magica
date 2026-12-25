/**
 * `CastboardClient`: **the main entry**. One instance = one session + one outbound handle + one concurrency gate.
 *
 * Three layers (do not mix):
 *  - **atomic layer** (8 groups, 1:1 with the protocol): `auth` / `project` / `issue` / `teamwork` / `device` / `file` / `ops` / `admin`
 *  - **composite layer** (24 + E1): attached directly to the client (`client.issueClaim(...)`) — this is the layer plugins actually call
 *  - **escape hatch**: `client.request()` / `client.raw()`
 *
 * Construction is **synchronous, no I/O** (protocol address resolution only reads env and config.json, at most one stat).
 *
 * Docs: `docs/design/castboard-sdk-design.zh.md` §0 / §9 / §10
 */
import { CastboardAdminApi } from './admin.js';
import { type CastboardAuthDevice } from './auth.js';
import { CastboardAuthApi } from './auth-api.js';
import { CastboardDeviceApi } from './device.js';
import { type BaseUrlOptions } from './env.js';
import { CastboardFileApi } from './file.js';
import { CastboardIssueApi } from './issue/index.js';
import { CastboardOpsApi } from './ops.js';
import { CastboardProjectApi } from './project.js';
import { type CastboardResult } from './result.js';
import { CastboardTeamworkApi } from './teamwork/index.js';
import { CastboardUltraApi } from './ultra.js';
import { type CastboardRawOptions, type CastboardRequestOptions } from './transport.js';
import type { CastboardEventLoggerLike } from './log.js';
import type { CastboardFetch, CastboardFetchOptions } from './net.js';
import type { CastboardGlobalRole, CastboardOs } from './types.js';
import type { CastboardIssueAbandonResult, CastboardIssueAddCommentsResult, CastboardIssueAttachmentDownloadOptions, CastboardIssueAttachmentDownloadResult, CastboardIssueClaimResult, CastboardIssueCommentInput, CastboardIssueCreateInput, CastboardIssueCreateManyResult, CastboardIssueCreateResult, CastboardIssueFinalizeInput, CastboardIssueFinalizeResult, CastboardIssueRoutedInput, CastboardIssueRoutingResult, CastboardIssueStatuses, CastboardIssueStatusesQuery, CastboardIssueUpdateStatusInput, CastboardMyInstanceIssues, CastboardMyInstanceIssuesOptions, CastboardProjectMemberQuery, CastboardWorkspaceIndexInput, CastboardWorkspacePortalInput, CastboardWorkspacePortalQuery } from './sdk.js';
import type { CastboardComment, CastboardCommentIncrement, CastboardCommentIncrementQuery, CastboardDevice, CastboardDeviceWorkspace, CastboardIssue, CastboardProject, CastboardProjectMember, CastboardSource, CastboardSourceInput } from './types.js';
export interface CastboardClientOptions extends BaseUrlOptions {
    /** Credential directory; defaults to `~/.dsh/storages/teamwork` (always persisted) */
    home?: string;
    /** Inject the session directly (CI / tests); takes precedence over `tokenProvider` */
    credentials?: {
        accountId: string;
        accountToken: string;
        ttlSeconds?: number;
        displayName?: string | null;
        globalRole?: CastboardGlobalRole;
    };
    /** Asynchronously resolve a session (custom credential source) */
    tokenProvider?: () => Promise<{
        accountId: string;
        accountToken: string;
        ttlSeconds?: number;
    } | null>;
    /** Optional device info for `/auth/token`; function form gets the latest value on each refresh. */
    authDevice?: CastboardAuthDevice | (() => CastboardAuthDevice | undefined);
    /** Notify the caller to clear its own cache on 401 */
    onTokenInvalid?: () => void;
    userId?: string;
    instance?: string;
    os?: CastboardOs;
    timeoutMs?: number;
    maxConcurrency?: number;
    retries?: number;
    fetchImpl?: CastboardFetch;
    /** TLS / proxy (TLS verifies strictly by default) */
    tls?: CastboardFetchOptions;
    onRequest?: (info: {
        method: string;
        path: string;
        status: number;
        ms: number;
    }) => void;
    /** Probe `/version` at startup (default false: call `ops.probe()` explicitly or probe before the first business request) */
    probe?: boolean;
    strictProtocol?: boolean;
    /** Diagnostic logging (the host creates one with the published `createEventLogger` and passes it in) */
    logger?: CastboardEventLoggerLike | null;
}
export declare class CastboardClient {
    readonly baseUrl: string;
    readonly timeoutMs: number;
    readonly maxConcurrency: number;
    readonly maxRetries: number;
    readonly userId: string | undefined;
    readonly instance: string | undefined;
    readonly os: CastboardOs | undefined;
    readonly auth: CastboardAuthApi;
    readonly project: CastboardProjectApi;
    readonly issue: CastboardIssueApi;
    readonly teamwork: CastboardTeamworkApi;
    readonly ultra: CastboardUltraApi;
    readonly device: CastboardDeviceApi;
    readonly file: CastboardFileApi;
    readonly ops: CastboardOpsApi;
    readonly admin: CastboardAdminApi;
    private readonly authSession;
    private readonly transport;
    private readonly options;
    private readonly initFailure;
    private disposed;
    constructor(options?: CastboardClientOptions);
    get state(): 'authenticated' | 'login_required' | 'anonymous';
    get accountId(): string | null;
    /** Current device instance (local IPv4:3080). */
    get mineInstance(): string;
    get accountToken(): string | null;
    get globalRole(): CastboardGlobalRole | undefined;
    /** Clear the in-memory session (keep the credential file) */
    clearSession(): void;
    /** Clear the credential file (`alsoKey` deletes the key too) */
    resetCredentials(alsoKey?: boolean): void;
    /** Send JSON to a bare path (outside the endpoint table, same host; same pipeline) */
    request<T>(path: string, options?: CastboardRequestOptions): Promise<CastboardResult<T>>;
    /** Send a raw request to a bare path */
    raw(path: string, options?: CastboardRawOptions): Promise<CastboardResult<Response>>;
    /** Capability probe (loads `/version.endpoints[]` into the gate) */
    probe(): Promise<CastboardResult<{
        protocol: string;
        endpoints: string[];
    }>>;
    /**
     * Set the capability list directly (`null` = disable the capability gate).
     *
     * Normal use is `probe()`; this explicit entry point is for **acceptance scripts / gradual degradation**:
     * to verify "how the SDK behaves when the server lacks an endpoint", set it to include only some endpoints.
     */
    setCapabilities(endpoints: readonly string[] | null): void;
    /** 1: projects I participate in (bare array) */
    castboardMyProjects(): Promise<CastboardResult<CastboardProject[]>>;
    /** 2: project members (`manager:true` keeps only roles that can dispatch work) */
    castboardProjectMembers(projectId: number | string, options?: CastboardProjectMemberQuery): Promise<CastboardResult<CastboardProjectMember[]>>;
    /** 3: online devices of the given user */
    castboardUserDevices(userId: string): Promise<CastboardResult<CastboardDevice[]>>;
    /** 4: issues under the local instance (pagination + local criteria) */
    castboardMyInstanceIssues(options?: CastboardMyInstanceIssuesOptions): Promise<CastboardResult<CastboardMyInstanceIssues>>;
    /** 5a: create one */
    issueCreate(input: CastboardIssueCreateInput): Promise<CastboardResult<CastboardIssueCreateResult>>;
    /** 5b: batch create */
    issueCreateMany(inputs: readonly CastboardIssueCreateInput[]): Promise<CastboardResult<CastboardIssueCreateManyResult>>;
    /** 6: single status update */
    issueUpdateStatus(input: CastboardIssueUpdateStatusInput): Promise<CastboardResult<CastboardIssue>>;
    /** 7: claim (`expectedStatus:'pending'` CAS; do not retry on `status_conflict`) */
    issueClaim(issueIds: readonly string[]): Promise<CastboardResult<CastboardIssueClaimResult>>;
    /** 8: batch abandon */
    issueAbandon(issueIds: readonly string[]): Promise<CastboardResult<CastboardIssueAbandonResult>>;
    /** 8b: batch route into planning */
    issueRouting(issueIds: readonly string[]): Promise<CastboardResult<CastboardIssueRoutingResult>>;
    /** 8c: start running */
    issueRunning(issueId: string): Promise<CastboardResult<CastboardIssue>>;
    /** 8d: finalize + attach artifacts (upload first, then change status) */
    issueFinalize(issueId: string, input: CastboardIssueFinalizeInput): Promise<CastboardResult<CastboardIssueFinalizeResult>>;
    /** 9: routing backfill (only accepted / routing allowed) */
    issueRouted(issueId: string, input: CastboardIssueRoutedInput): Promise<CastboardResult<CastboardIssue>>;
    /** 10a: query source dictionary */
    castboardIssueSources(code?: string): Promise<CastboardResult<CastboardSource[]>>;
    /** 10b: register / update source */
    castboardAddIssueSource(input: CastboardSourceInput): Promise<CastboardResult<CastboardSource>>;
    /** 11: download attachments to a local directory (`options.role` omitted = both assigner / assignee roles) */
    castboardDownloadIssueAttachments(issueId: string, outputDir: string, options?: CastboardIssueAttachmentDownloadOptions): Promise<CastboardResult<CastboardIssueAttachmentDownloadResult>>;
    /** 12a: comments of one issue */
    castboardIssueComments(issueId: string): Promise<CastboardResult<CastboardComment[]>>;
    /** 12b: batch append comments (idempotent per `commentId`) */
    castboardAddIssueComments(issueId: string, comments: readonly CastboardIssueCommentInput[]): Promise<CastboardResult<CastboardIssueAddCommentsResult>>;
    /** 12c: global incremental comments */
    castboardCommentsSince(query?: CastboardCommentIncrementQuery): Promise<CastboardResult<CastboardCommentIncrement>>;
    /** 12d: comment cursor */
    castboardCommentCursor(): Promise<CastboardResult<number>>;
    /** 13a: project index of each instance */
    castboardWorkspaceIndexes(userId?: string): Promise<CastboardResult<CastboardDeviceWorkspace[]>>;
    /** 13b: single workspace portal */
    castboardWorkspacePortal(query: CastboardWorkspacePortalQuery): Promise<CastboardResult<CastboardDeviceWorkspace | null>>;
    /** 13c: report local index */
    castboardUpsertWorkspaceIndex(input: CastboardWorkspaceIndexInput): Promise<CastboardResult<CastboardDeviceWorkspace>>;
    /** 13d: report workspace portal */
    castboardUpsertWorkspacePortal(input: CastboardWorkspacePortalInput): Promise<CastboardResult<CastboardDeviceWorkspace>>;
    /** **E1 (extension)**: batch status lookup, `not_found` folded to `null` (for dependency gating) */
    castboardIssueStatuses(query: CastboardIssueStatusesQuery): Promise<CastboardResult<CastboardIssueStatuses>>;
    /** Release the outbound handle (idempotent, never throws); does not delete the credential file */
    dispose(): Promise<void>;
    /** When address resolution fails, all methods return the same envelope (zero requests) */
    private withReady;
    /** Let the composite layer get the current session account (without exposing the session object) */
    get currentUserId(): string | null;
    /** Composite-layer internal: wrap 200 + data into an envelope (keeps the type uniform) */
    static ok<T>(data: T): CastboardResult<T>;
}
