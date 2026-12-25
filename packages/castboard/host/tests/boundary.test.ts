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

test('castboard-host never imports the old teamwork/spellbook runtime or owns project/device/login business', () => {
  const forbidden = [
    /@meiyukichan\/dsh-magica-teamwork(?:['"/]|$)/,
    /@meiyukichan\/dsh-magica-spellbook(?!-contract)(?:['"/]|$)/,
    /ensureDeviceReported/,
    /new CastboardClient/,
    /createCastboardClient/,
    /teamworkRoutes/,
    /['"]\/projects(?:\/|['"])/,
    /['"]\/devices(?:\/|['"])/,
    /['"]\/auth\/login['"]/,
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
