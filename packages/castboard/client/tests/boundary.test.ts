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
    else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) out.push(path)
  }
  return out
}

test('castboard-client no longer owns teamwork/login UI and registers its own sidebar/main slots', () => {
  const forbidden = [
    /@meiyukichan\/dsh-magica-teamwork(?:['"/]|$)/,
    /features\/auth|features\/teamwork|AuthGate|TeamworkPage|TeamworkIcon|TEAMWORK_PANEL_ID/,
    /apiLogin|apiAuthStatus|apiRegister|apiDataPlane/,
    /['"]\/auth\/login['"]/,
    /imp\.assistants|assistantRegistry|AssistantsSection/,
  ]
  const violations: string[] = []
  const entry = readFileSync(join(root, 'src/client/index.ts'), 'utf8')
  if (entry.includes('castboardUi') || entry.includes('registerPanel')) violations.push('client entry still depends on the suite castboardUi registry')
  if (!entry.includes('sidebar.panellist')) violations.push('client entry does not register its sidebar panel')
  if (!entry.includes("'main'")) violations.push('client entry does not register its main panel')
  for (const file of filesUnder(join(root, 'src'))) {
    const text = readFileSync(file, 'utf8')
    for (const pattern of forbidden) {
      if (pattern.test(text)) violations.push(`${file}: ${String(pattern)}`)
    }
  }
  assert.deepEqual(violations, [])
})
