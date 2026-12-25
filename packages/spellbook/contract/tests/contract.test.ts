import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { EventLogService, HttpRouteError, ToolkitService } from '../src/index.ts'

describe('spellbook contract', () => {
  it('exports both Service Definition classes and the HTTP error shape', () => {
    assert.equal(typeof ToolkitService, 'function')
    assert.equal(typeof EventLogService, 'function')
    const error = new HttpRouteError(413, 'invalid_input', 'too large')
    assert.equal(error.name, 'HttpRouteError')
    assert.equal(error.status, 413)
    assert.equal(error.code, 'invalid_input')
  })
})
