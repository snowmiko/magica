import test from 'node:test'
import assert from 'node:assert/strict'
import { formatReport, runSaturation } from './saturation.ts'

test('real server: new ctx.magicaTeamwork service passes full protocol saturation', { timeout: 180_000 }, async () => {
  const report = await runSaturation({ verbose: false, skipUltra: true })
  if (!report.ok) console.error(formatReport(report, true))
  assert.equal(report.failed.length, 0)
  assert.deepEqual(report.uncoveredEndpoints, [])
  assert.ok(report.coveredEndpoints.length > 0)
})
