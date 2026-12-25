import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { inject, name } from '../src/index.ts'

describe('lark host entry', () => {
  it('declares the services it consumes', () => {
    assert.equal(name, '@meiyukichan/dsh-magica-imp-lark')
    assert.ok(inject.includes('magicaEventLog'))
    assert.ok(inject.includes('magicaImp'))
  })
})
