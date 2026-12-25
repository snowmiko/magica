import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { RememberedStore } from '../src/context/assistant-memory.ts'
import { rememberNowFile } from '../src/storage/paths.ts'

test('keeps at most 20 remembered replies per compaction interval', () => {
  const dir = mkdtempSync(join(tmpdir(), 'imp-remember-'))
  try {
    const store = new RememberedStore()
    for (let index = 1; index <= 21; index += 1) store.remember(dir, 'track', `m${index}`, index)
    const now = JSON.parse(readFileSync(rememberNowFile(dir, 'track'), 'utf8')) as { messages: { text: string }[] }
    assert.equal(now.messages.length, 20)
    assert.equal(now.messages[0]?.text, 'm2', 'the oldest entry is dropped')
    assert.equal(now.messages.at(-1)?.text, 'm21')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
