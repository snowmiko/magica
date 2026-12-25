/**
 * issue.comment (C7–C10): append / list / global increment / cursor.
 *
 * Two things this layer must do:
 *  - `cursor()` folds the protocol shape `{ maxId }` into a `number` (both the composite layer and callers treat it as a number);
 *  - `listSince()` clamps `limit` to `[1, 2000]`, default 500 (consistent with the server).
 */
import type { CastboardTransport } from '../transport.js';
import { type CastboardResult } from '../result.js';
import type { CastboardComment, CastboardCommentIncrement, CastboardCommentIncrementQuery, CastboardCommentInput } from '../types.js';
/** Default increment size for incremental comments (consistent with server `api-design` §5.7) */
export declare const CASTBOARD_COMMENT_INCREMENT_DEFAULT_LIMIT = 500;
/** Maximum increment size for incremental comments */
export declare const CASTBOARD_COMMENT_INCREMENT_MAX_LIMIT = 2000;
export declare class CastboardCommentApi {
    private readonly transport;
    constructor(transport: CastboardTransport);
    /**
     * C9 `POST /issues/{issueId}/comments`: append a comment.
     *
     * **Idempotent per `commentId`** (the server returns the existing one, HTTP 200 rather than 201).
     * Retries must reuse the same `commentId`.
     */
    add(issueId: string, comment: CastboardCommentInput): Promise<CastboardResult<CastboardComment>>;
    /** C10 `GET /issues/{issueId}/comments`: all comments of one issue (not paginated, `created_at ASC`) */
    list(issueId: string): Promise<CastboardResult<CastboardComment[]>>;
    /** C7 `GET /issues/comments`: global increment (auto-increment id cursor; `limit` default 500, max 2000) */
    listSince(query?: CastboardCommentIncrementQuery): Promise<CastboardResult<CastboardCommentIncrement>>;
    /**
     * C8 `GET /issues/comments/cursor`: current maximum comment id.
     *
     * **The protocol returns `{ maxId }`; fold it into a `number`** (use it as the starting point on
     * first run / when the local cursor is lost, avoiding a full-table scan with `sinceId=0`).
     */
    cursor(): Promise<CastboardResult<number>>;
}
