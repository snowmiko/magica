/**
 * issue.workspace (B15 / B16): workspace portraits at two granularities.
 *
 * Hard DB shape constraints (`ck_tw_ws_shape`):
 *  - `type='index'`: `instance`/`detail` required, **must not have** `workspaceId`/`cwd`;
 *  - `type='portal'`: `instance`/`workspaceId`/`cwd`/`detail` all required.
 * Wrong shape → server `400 invalid_workspace_shape`; block locally first (zero requests).
 *
 * Also: no batch endpoint and no delete endpoint (that is the protocol).
 */
import type { CastboardTransport } from '../transport.js';
import { type CastboardResult } from '../result.js';
import type { CastboardDeviceWorkspace, CastboardDeviceWorkspaceInput, CastboardDeviceWorkspaceQuery } from '../types.js';
export declare class CastboardWorkspaceApi {
    private readonly transport;
    constructor(transport: CastboardTransport);
    /** B15 `POST /device-workspaces`: report one (replace style; the same key only refreshes `detail`/`cwd`) */
    upsert(input: CastboardDeviceWorkspaceInput): Promise<CastboardResult<CastboardDeviceWorkspace>>;
    /**
     * B16 `GET /device-workspaces`: query by conditions (not paginated).
     *
     * Match semantics: `accountId`/`instance`/`type`/`workspaceId` exact; `cwd` exact; `cwdPrefix` prefix.
     * **No substring matching** (`LIKE '%x%'` would dispatch to the wrong target across instances).
     */
    list(query?: CastboardDeviceWorkspaceQuery): Promise<CastboardResult<CastboardDeviceWorkspace[]>>;
}
