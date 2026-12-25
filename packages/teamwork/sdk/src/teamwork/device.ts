/**
 * teamwork.device (B13 / B14): my devices (including `inactive`) and delete device.
 *
 * Division with `device.ts` (`deviceList` / `deviceSync`):
 *  - `device.list()` = **online** devices (B12, for dispatch addressing);
 *  - `teamwork.device.mine()` = **all my** devices (B13, for the management page, including history).
 * The difference is intentional; do not merge them.
 */

import type { CastboardTransport } from '../transport.ts'
import { castboardOk, type CastboardResult } from '../result.ts'
import type { CastboardDevice, CastboardDevicePageQuery, CastboardTeamworkPage } from '../types.ts'
import { toDeviceId } from '../wire.ts'
import { mapFailure, normalizePage, pageParams } from './shared.ts'

export class CastboardTeamworkDeviceApi {
  private readonly transport: CastboardTransport

  constructor(transport: CastboardTransport) {
    this.transport = transport
  }

  /** B13 `GET /devices/mine`: my devices (paginated, includes `inactive`) */
  async mine(query: CastboardDevicePageQuery = {}): Promise<CastboardResult<CastboardTeamworkPage<CastboardDevice>>> {
    const { pageNum, pageSize } = pageParams(query)
    const result = await this.transport.call<unknown>('teamworkDeviceMine', {}, { query: { pageNum, pageSize } })
    if (!result.ok) return result
    return castboardOk(result.status, normalizePage<CastboardDevice>(result.data, { pageNum, pageSize }))
  }

  /** B14 `DELETE /devices/{id}`: delete device (the server returns 204 even when deleting someone else's device; no resource-level authorization) */
  async remove(deviceId: number | string): Promise<CastboardResult<void>> {
    const id = toDeviceId(deviceId)
    if (!id.ok) return id.fail
    const result = await this.transport.call<void>('teamworkDeviceDelete', { id: id.value })
    if (!result.ok) return mapFailure(result, { 404: 'device_not_found' })
    return result
  }
}
