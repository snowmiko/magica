import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  name: string
  dependencies: Record<string, string>
  dsh?: { client?: unknown }
  exports: Record<string, unknown>
}
const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')

test('suite installer is a host-only bundle with no castboardUi side', () => {
  assert.equal(pkg.name, '@meiyukichan/dsh-magica-castboard')
  assert.equal(pkg.dsh?.client, undefined)
  assert.equal(pkg.exports['./client'], undefined)
  assert.equal(existsSync(join(root, 'src/client/index.ts')), false)
})

test('suite installer depends on and mounts the whole default plugin set', () => {
  const required = [
    '@meiyukichan/dsh-magica-toolkit',
    '@meiyukichan/dsh-magica-event-log',
    '@meiyukichan/dsh-magica-agent-executor',
    '@meiyukichan/dsh-magica-agent-dsh',
    '@meiyukichan/dsh-magica-teamwork-auth',
    '@meiyukichan/dsh-magica-teamwork-sdk',
    '@meiyukichan/dsh-magica-teamwork-login',
    '@meiyukichan/dsh-magica-teamwork-client',
    '@meiyukichan/dsh-magica-imp',
    '@meiyukichan/dsh-magica-castboard-host',
    '@meiyukichan/dsh-magica-castboard-client',
  ]
  for (const name of required) {
    assert.ok(pkg.dependencies[name], `missing suite dependency ${name}`)
    assert.ok(patch.includes(`name: '${name}'`), `missing suite row ${name}`)
  }
  assert.ok(patch.includes("name: '@meiyukichan/dsh-magica-castboard'"))
  assert.ok(patch.includes('- id: dsh-magica-castboard'))
  assert.equal(patch.includes("- id: '@meiyukichan/"), false)
  assert.equal(patch.includes('dsh-magica-castboard-imp'), false)
})
