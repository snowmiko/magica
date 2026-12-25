import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('teamwork client exposes its tab registry under the magica-prefixed service name', () => {
  const source = readFileSync(new URL('../src/client/index.tsx', import.meta.url), 'utf8')
  assert.match(source, /provide\('magicaTeamworkClient',\s*tabService\)/)
  assert.doesNotMatch(source, /provide\(['"]teamworkClient['"]/)
})
