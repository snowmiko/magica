import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

import { LinkStore } from '../src/ledger/link-store.ts'
import { TemplateStore } from '../src/ledger/template-store.ts'

test('link service keeps the old issue link fields and publishes changes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'castboard-link-'))
  try {
    const store = new LinkStore({ dir, canWrite: () => true })
    const issueId = randomUUID()
    const changes: Array<{ kind: string; issueId: string }> = []
    const off = store.subscribe(change => { changes.push({ kind: change.kind, issueId: change.issueId }) })
    await store.patch(issueId, { assigneeSessionId: 'session-a', assigneeTaskId: 'task-a' })
    assert.equal(store.linkTable().revision, 1)
    assert.equal(store.linkTable().links[issueId]?.assigneeSessionId, 'session-a')
    assert.deepEqual(changes, [{ kind: 'link-updated', issueId }])
    await store.remove(issueId)
    assert.deepEqual(changes.at(-1), { kind: 'link-removed', issueId })
    off()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('host still loads the old builtin template resource after flattening', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'castboard-template-'))
  try {
    const store = new TemplateStore(join(dir, 'castboard-templates.json'))
    const templates = await store.list()
    assert.ok(templates.length > 0)
    assert.ok(templates.some(template => typeof template.name === 'string' && template.name !== ''))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
