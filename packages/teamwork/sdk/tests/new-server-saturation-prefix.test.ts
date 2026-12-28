import test from 'node:test'
import assert from 'node:assert/strict'
import { formatReport, runSaturation } from './saturation.ts'

test('new local teamwork-server passes the full protocol saturation with a config.json prefix', { timeout: 180_000 }, async () => {
  const report = await runSaturation({ useNewServer: true, prefix: '/custom/teamwork' })
  if (!report.ok) console.error(formatReport(report, true))
  assert.equal(report.failed.length, 0)
  assert.deepEqual(report.uncoveredEndpoints, [])
  assert.equal(report.coveredEndpoints.length, 73)
})
