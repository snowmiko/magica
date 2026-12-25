/**
 * Pure functions shared by the teamwork group: pagination normalization / pagination envelope fallback / affected row count / HTTP code → business code.
 *
 * These functions do not touch the transport and can be run directly in unit tests (design doc §3 `teamwork/shared.ts`).
 */
import { type CastboardErrorCode, type CastboardFail } from '../result.js';
import { pageParams } from '../wire.js';
import type { CastboardTeamworkPage } from '../types.js';
/** Pagination input normalization (invalid values fall back instead of erroring, consistent with the server) */
export { pageParams };
/** Pagination envelope fallback: missing fields / wrong types all normalize to an empty page */
export declare function normalizePage<T>(data: unknown, fallback: {
    pageNum: number;
    pageSize: number;
}): CastboardTeamworkPage<T>;
/** Wrap a bare array into a pagination envelope (used by non-paginated endpoints like `/projects/mine` and `/devices`) */
export declare function pageOfArray<T>(items: readonly T[]): CastboardTeamworkPage<T>;
/** Affected row count normalization: bare `int`; `0` is a success result, not a failure */
export declare function affectedOf(data: unknown): number;
/** Only refine `http_error` into a specific business code; keep `status` / `reason` / `body` as-is */
export declare function mapFailure(result: CastboardFail, overrides: Partial<Record<number, CastboardErrorCode>>): CastboardFail;
/** 400 refinement: if it mentions role, classify as role error; otherwise project input error (heuristic; risk noted in the docs) */
export declare function invalidBodyCode(result: CastboardFail): CastboardErrorCode;
/** Unified "empty body not allowed" check (`PUT` must give at least one field) */
export declare function emptyBodyFail(where: string): CastboardFail;
