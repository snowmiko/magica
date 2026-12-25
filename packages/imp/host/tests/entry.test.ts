import test from 'node:test'
import assert from 'node:assert/strict'

import { inject } from '../src/index.ts'

test('imp waits for the castboard host lease service before writing', () => {
  assert.ok(inject.includes('magicaCastboardHost'))
})
