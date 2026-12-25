/**
 * issue.attachment (C11 / C12): attachment relations and queries.
 *
 * Identity = `targetType(issue|comment) + targetId + role(assigner|assignee)`;
 * **no facade value translation** (online values are the external values); semantics like input/output are up to the caller.
 */
import type { CastboardTransport } from '../transport.js';
import { type CastboardResult } from '../result.js';
import { type CastboardAttachment, type CastboardAttachmentInput, type CastboardAttachmentRole, type CastboardAttachmentTargetType } from '../types.js';
/** Attachment query input: `role` omitted = both roles */
export interface CastboardAttachmentListInput {
    targetType: CastboardAttachmentTargetType;
    targetId: string;
    role?: CastboardAttachmentRole;
}
export declare class CastboardAttachmentApi {
    private readonly transport;
    constructor(transport: CastboardTransport);
    /** C11 `POST /issues/attachments/batch`: batch attach files (atomic per batch, upsert by `(targetType,targetId,fileId)`) */
    add(batch: readonly CastboardAttachmentInput[]): Promise<CastboardResult<{
        count: number;
    }>>;
    /** C12b `GET /attachments?targetType=&targetId=&role=`: query attachments by target (rows returned as-is) */
    list(input: CastboardAttachmentListInput): Promise<CastboardResult<CastboardAttachment[]>>;
}
