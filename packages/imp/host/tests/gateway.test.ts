import test from 'node:test'
import assert from 'node:assert/strict'

import { createTeamworkGateway } from '../src/gateway/teamwork.ts'

test('imp gateway takes the device instance from the SDK service first', () => {
  const gateway = createTeamworkGateway({
    client: { mineInstance: '192.168.1.10:3080' } as never,
    instanceOf: () => '10.0.0.2:4000',
  })
  assert.equal(gateway.ownerInstance?.(), '192.168.1.10:3080')
})

test('imp gateway falls back to the host instance when the SDK service has none', () => {
  const gateway = createTeamworkGateway({
    client: { mineInstance: '' } as never,
    instanceOf: () => '10.0.0.2:4000',
  })
  assert.equal(gateway.ownerInstance?.(), '10.0.0.2:4000')
})
