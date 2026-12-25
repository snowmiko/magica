import test from 'node:test'
import assert from 'node:assert/strict'

import { IMP_SDK_VERSION } from '../src/index.ts'

test('imp contract exports its handshake version', () => {
  assert.equal(IMP_SDK_VERSION, 3)
})
