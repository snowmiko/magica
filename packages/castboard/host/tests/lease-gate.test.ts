import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Context } from '@deepseek-ai/cordis'

import { createRuntime } from '../src/index.ts'

test('only the storage-lease owner exposes the host service that gates imp/lark', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'castboard-lease-gate-'))
  const ownerRoot = new Context()
  const secondaryRoot = new Context()
  try {
    const owner = await createRuntime({ root: dir, ctx: ownerRoot, startOwner: true, instanceId: 'owner' })
    const secondary = await createRuntime({ root: dir, ctx: secondaryRoot, startOwner: false, instanceId: 'secondary' })

    assert.notEqual(ownerRoot.get('magicaCastboardHost'), undefined)
    assert.equal(secondaryRoot.get('magicaCastboardHost'), undefined)
    secondary.startOwnerServices()
    assert.equal(secondaryRoot.get('magicaCastboardHost'), undefined)

    await secondary.dispose()
    await owner.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
