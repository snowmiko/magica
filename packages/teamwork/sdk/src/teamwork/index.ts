/**
 * teamwork group entry: `client.teamwork.project` / `client.teamwork.device`.
 */

import type { CastboardTransport } from '../transport.ts'
import { CastboardTeamworkDeviceApi } from './device.ts'
import { CastboardTeamworkProjectApi } from './project.ts'

export { CastboardTeamworkDeviceApi } from './device.ts'
export { CastboardTeamworkProjectApi } from './project.ts'
export {
  affectedOf,
  emptyBodyFail,
  invalidBodyCode,
  mapFailure,
  normalizePage,
  pageOfArray,
  pageParams,
} from './shared.ts'

export class CastboardTeamworkApi {
  readonly project: CastboardTeamworkProjectApi
  readonly device: CastboardTeamworkDeviceApi

  constructor(transport: CastboardTransport) {
    this.project = new CastboardTeamworkProjectApi(transport)
    this.device = new CastboardTeamworkDeviceApi(transport)
  }
}
