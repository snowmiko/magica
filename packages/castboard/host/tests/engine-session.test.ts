import test from 'node:test'
import assert from 'node:assert/strict'

import { wakeSessionIdOf } from '../src/exec/engine-helpers.ts'

test('wakeSessionIdOf keeps the latest execution session when no override is given', () => {
  assert.equal(wakeSessionIdOf({ executions: [{ sessionId: 'old' }, { sessionId: 'latest' }] }), 'latest')
  assert.equal(wakeSessionIdOf({ executions: [] }), undefined)
})

test('wakeSessionIdOf resumes the bound imp session when no execution exists yet', () => {
  assert.equal(wakeSessionIdOf({ executions: [] }, 'bound-imp-session'), 'bound-imp-session')
  assert.equal(wakeSessionIdOf({ executions: [{ sessionId: 'old' }] }, 'bound-imp-session'), 'bound-imp-session')
})
