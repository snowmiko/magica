import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

function filesUnder(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...filesUnder(path))
    else if (entry.name.endsWith('.ts')) out.push(path)
  }
  return out
}

test('imp host consumes teamwork/spellbook only through services and never reads castboard link storage', () => {
  const forbidden = [
    /@meiyukichan\/dsh-magica-teamwork(?!-contract)(?:['"/]|$)/,
    /@meiyukichan\/dsh-magica-spellbook(?!-contract)(?:['"/]|$)/,
    /\b(?:from\s+|import\s*\(\s*)['"]@meiyukichan\/dsh-magica-imp(?:['"/]|$)/,
    /castboardLinkFile/,
    /new CastboardClient/,
    /ensureDeviceReported/,
  ]
  const violations: string[] = []
  for (const file of filesUnder(join(root, 'src'))) {
    const text = readFileSync(file, 'utf8')
    for (const pattern of forbidden) {
      if (pattern.test(text)) violations.push(`${file}: ${String(pattern)}`)
    }
  }
  assert.deepEqual(violations, [])
})

test('imp host mounts its own assistant settings client', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    dsh?: { client?: { platform?: string } }
    exports: Record<string, unknown>
  }
  assert.equal(pkg.dsh?.client?.platform, 'web')
  assert.ok(pkg.exports['./client'])
  const entry = readFileSync(join(root, 'src/client/index.ts'), 'utf8')
  assert.match(entry, /export const name = '@meiyukichan\/dsh-magica-imp'/)
  assert.match(entry, /settings\.section/)
})
