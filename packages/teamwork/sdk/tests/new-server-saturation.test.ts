import test from 'node:test'
import assert from 'node:assert/strict'
import { formatReport, runSaturation } from './saturation.ts'

test('new local teamwork-server passes the full protocol saturation', { timeout: 180_000 }, async () => {
  const report = await runSaturation({ useNewServer: true })
  if (!report.ok) console.error(formatReport(report, true))
  assert.equal(report.failed.length, 0)
  assert.deepEqual(report.uncoveredEndpoints, [])
  assert.equal(report.coveredEndpoints.length, 73)
  assert.ok(report.checks.some((check) => check.name === 'device.report 成功' && check.ok))
  assert.ok(report.checks.some((check) => check.name === 'device.report 只处理自己的设备，不停用其他设备' && check.ok))
})
