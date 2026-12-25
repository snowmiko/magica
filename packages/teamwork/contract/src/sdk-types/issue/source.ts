/**
 * issue.source (C13–C16): event source dictionary.
 *
 * - The external parameter name follows raw's `code` (fuzzy lookup); the protocol query name is `q`;
 * - `register` upserts by `code` (duplicates within a batch are deduplicated by the server, keeping the last one).
 */
import type { CastboardTransport } from '../transport.js';
import { type CastboardResult } from '../result.js';
import type { CastboardSource, CastboardSourceInput } from '../types.js';
export declare class CastboardSourceApi {
    private readonly transport;
    constructor(transport: CastboardTransport);
    /** C13 `GET /issue-sources?q=`: query the dictionary (`code` omitted = all; the server matches code/description fuzzily) */
    list(code?: string): Promise<CastboardResult<CastboardSource[]>>;
    /** C14 `POST /issue-sources/batch`: batch register / update (returns the number written) */
    register(batch: readonly CastboardSourceInput[]): Promise<CastboardResult<{
        count: number;
    }>>;
    /** C15 `PUT /issue-sources/{id}`: update description / plugin name (administrator; `code` cannot change) */
    update(id: number | string, patch: {
        description?: string | null;
        pluginName?: string | null;
    }): Promise<CastboardResult<CastboardSource>>;
    /** C16 `DELETE /issue-sources/{id}`: delete a source (administrator; the `source` string on existing issues is unaffected) */
    remove(id: number | string): Promise<CastboardResult<void>>;
}
