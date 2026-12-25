/**
 * teamwork.device (B13 / B14): my devices (including `inactive`) and delete device.
 *
 * Division with `device.ts` (`deviceList` / `deviceSync`):
 *  - `device.list()` = **online** devices (B12, for dispatch addressing);
 *  - `teamwork.device.mine()` = **all my** devices (B13, for the management page, including history).
 * The difference is intentional; do not merge them.
 */
import type { CastboardTransport } from '../transport.js';
import { type CastboardResult } from '../result.js';
import type { CastboardDevice, CastboardDevicePageQuery, CastboardTeamworkPage } from '../types.js';
export declare class CastboardTeamworkDeviceApi {
    private readonly transport;
    constructor(transport: CastboardTransport);
    /** B13 `GET /devices/mine`: my devices (paginated, includes `inactive`) */
    mine(query?: CastboardDevicePageQuery): Promise<CastboardResult<CastboardTeamworkPage<CastboardDevice>>>;
    /** B14 `DELETE /devices/{id}`: delete device (the server returns 204 even when deleting someone else's device; no resource-level authorization) */
    remove(deviceId: number | string): Promise<CastboardResult<void>>;
}
