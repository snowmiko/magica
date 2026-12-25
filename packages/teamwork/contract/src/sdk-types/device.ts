/**
 * Device group (B11 / B12): full sync + online devices.
 *
 * Two semantic traps (the old implementation hit them; keep these comments):
 *  1. `sync()` is a **full sync**: first mark all devices of that account `inactive`, then upsert this batch.
 *     **Passing an empty array = taking every device of that user offline**.
 *  2. Duplicate `(host, port)` within a batch hits the unique key (server 500); this layer does not deduplicate
 *     (the caller must guarantee it).
 *
 * `list()` returns only `active` devices (for dispatching work); use `teamwork.device.mine()` for the full
 * set including history.
 */
import type { CastboardTransport } from './transport.js';
import { type CastboardResult } from './result.js';
import { type CastboardDevice, type CastboardDeviceInput } from './types.js';
export declare class CastboardDeviceApi {
    private readonly transport;
    constructor(transport: CastboardTransport);
    /**
     * B11 `POST /devices/batch`: full sync of my devices.
     *
     * ⚠️ Passing an empty array means "this machine of mine is offline" — all devices of that account get marked `inactive`.
     */
    sync(devices: readonly CastboardDeviceInput[]): Promise<CastboardResult<{
        synced: number;
        deactivated: number;
    }>>;
    /** Single-device report: upsert only this device; never deactivates other devices of the account. */
    report(device: CastboardDeviceInput): Promise<CastboardResult<{
        synced: number;
    }>>;
    /** B12 `GET /devices?accountId=`: online devices (only `active`; omitted = query yourself) */
    list(accountId?: string): Promise<CastboardResult<CastboardDevice[]>>;
}
