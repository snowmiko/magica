/**
 * Wire helpers: **all translations where "getting it wrong is a class of production failure" are done once, here** (INV-6/INV-9).
 *
 * Two places that must translate (violating them gets a server 400/500 or silently writes the wrong thing):
 *  1. `*Meta` accepts only a **JSON string** (passing an object → server `unknown_field` / type error);
 *  2. `dependsOn` is `TEXT` on the wire (JSON text, the server **does not parse**); on read it must normalize to `string[]`.
 *
 * There is also input validation: anything invalid returns `CastboardFail` (**zero requests**) and never throws.
 */
import { type CastboardErrorCode, type CastboardFail } from './result.js';
import { type CastboardIssue, type CastboardMetaInput } from './types.js';
/** Truncation length for `body` in a failure envelope */
export declare const CASTBOARD_BODY_LIMIT = 2048;
/** Path-segment encoding */
export declare function seg(value: string | number): string;
/** Stringify without throwing (`JSON.stringify` throws on circular references / BigInt) */
export declare function safeJson(value: unknown): string;
/** Read the response body: returns an empty string on failure, without masking the original error (the caller uses it for `body`) */
export declare function safeText(response: Response): Promise<string>;
/** Compress a server error response into one line (prefer `message` / `errorMessage`) */
export declare function describeHttpFailure(status: number, text: string): string;
/** `*Meta` normalization: `null` preserved (clear semantics), strings as-is, objects/arrays serialized */
export declare function asMetaString(meta: CastboardMetaInput | null | undefined): string | null;
/** `dependsOn` on the wire: empty list → `null` (either **omit the field** or explicitly clear, caller's choice) */
export declare function asDependsOnString(dependsOn: readonly string[] | null | undefined): string | null;
/** `dependsOn` read-back: invalid JSON / non-array top level / empty → `[]` (INV-12) */
export declare function parseDependsOn(raw: unknown): string[];
/** Read-back normalization: only touch `dependsOn`, other fields as-is */
export declare function normalizeIssue(issue: CastboardIssue): CastboardIssue;
/** `permission`: `''` → `null` (the DB CHECK accepts only 3 values or NULL; D10) */
export declare function normalizePermission(value: unknown): string | null;
/** `issueId` validation: returns `null` when valid, otherwise `400 invalid_issue_id` (zero requests, INV-5) */
export declare function checkIssueId(issueId: unknown, where: string): CastboardFail | null;
/** Primary key normalization: positive integer (number or numeric string) */
export declare function toPositiveIntId(value: number | string, field: string, code: CastboardErrorCode, label: string, hint: string): {
    ok: true;
    value: number;
} | {
    ok: false;
    fail: CastboardFail;
};
export declare function toProjectId(value: number | string): {
    ok: true;
    value: number;
} | {
    ok: false;
    fail: CastboardFail;
};
export declare function toDeviceId(value: number | string): {
    ok: true;
    value: number;
} | {
    ok: false;
    fail: CastboardFail;
};
/** Account normalization: non-empty string (≤64, aligned with the DB) */
export declare function toAccount(value: unknown, field: string, hint: string): {
    ok: true;
    value: string;
} | {
    ok: false;
    fail: CastboardFail;
};
/** Source code normalization: `^[a-z]+(-[a-z]+)*$`, 1..64 (DB `ck_tw_source_code`) */
export declare function toSourceCode(value: unknown): {
    ok: true;
    value: string;
} | {
    ok: false;
    fail: CastboardFail;
};
/**
 * ISO-8601 local time validation for `assignedAt` / `commentAt`.
 * Accepts `YYYY-MM-DDTHH:mm:ss[.fff]` with a `Z` or without a timezone.
 */
export declare function toIsoLocal(value: unknown, field: string): {
    ok: true;
    value: string;
} | {
    ok: false;
    fail: CastboardFail;
};
/**
 * Request body whitelist projection: keep only keys the protocol allows; `undefined` is dropped
 * (the server uses a strict schema; one extra key means 400 `unknown_field`, D26).
 */
export declare function pick<T extends Record<string, unknown>>(source: T | Record<string, unknown>, allowed: readonly string[]): Record<string, unknown>;
/** Output filename sanitization: take only the basename, replace Windows-invalid chars with `_`, block `.` / `..` */
export declare function safeFileName(raw: string, fallback: string): string;
/** Pagination parameter normalization (consistent with `api-design` §0.5; invalid values fall back instead of erroring) */
export declare function pageParams(query?: {
    pageNum?: number;
    pageSize?: number;
}): {
    pageNum: number;
    pageSize: number;
};
export type { CastboardMetaInput };
