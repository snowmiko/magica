/** Shared actor type for local storage/domain modules. */
import type { AccountRow } from './modules/account/mapper.ts'

export interface CurrentUser {
  accountId: string
  displayName: string | null
  globalRole: AccountRow['globalRole']
  status: AccountRow['status']
}
