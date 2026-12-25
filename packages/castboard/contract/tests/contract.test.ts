import test from 'node:test'
import assert from 'node:assert/strict'

import {
  CASTBOARD_HOST_SERVICE,
  CASTBOARD_SERVICE,
  CastboardHostService,
  CastboardService,
} from '../src/index.ts'

test('castboard contract exports stable service names', () => {
  assert.equal(CASTBOARD_SERVICE, 'magicaCastboard')
  assert.equal(CASTBOARD_HOST_SERVICE, 'magicaCastboardHost')
  assert.equal(typeof CastboardService, 'function')
  assert.equal(typeof CastboardHostService, 'function')
})
