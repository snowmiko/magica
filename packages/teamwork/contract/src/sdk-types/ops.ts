/**
 * Ops group (M1 / M2 + capability probing).
 *
 * `probe()` is the source of this SDK's "capability gate": it loads `/version.endpoints[]` into the transport;
 * afterwards, calling an undeclared endpoint returns `unsupported` (zero requests). When a third-party
 * self-hosted service lacks an endpoint, it is identified clearly here instead of blowing up on a business path.
 */
import type { CastboardTransport } from './transport.js';
import { type CastboardResult } from './result.js';
import type { CastboardHealth, CastboardVersion } from './types.js';
/** Protocol name (server `/version.protocol`) */
export declare const CASTBOARD_PROTOCOL = "dsh-teamwork/1";
export interface CastboardProbeResult {
    protocol: string;
    endpoints: string[];
}
export declare class CastboardOpsApi {
    private readonly transport;
    private readonly options;
    constructor(transport: CastboardTransport, options?: {
        strictProtocol?: boolean;
    });
    /** M1 `GET /health`: health + version + clock (the server returns 503 while stopping) */
    health(): Promise<CastboardResult<CastboardHealth>>;
    /** M2 `GET /version`: protocol and capability list */
    version(): Promise<CastboardResult<CastboardVersion>>;
    /**
     * Capability probe: validate `protocol` and load `endpoints[]` into the transport.
     *
     * With `strictProtocol: true`, a protocol mismatch fails immediately (by default it only reports without blocking, to ease gradual rollouts).
     */
    probe(): Promise<CastboardResult<CastboardProbeResult>>;
}
