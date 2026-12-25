import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Context } from '@deepseek-ai/cordis'

import { PullCursorStore } from '../src/ledger/cursors.ts'
import { createRuntime } from '../src/index.ts'

async function readCursor(dir: string): Promise<number> {
  const raw = JSON.parse(await readFile(join(dir, 'comment-cursor.json'), 'utf8')) as { lastCommentId?: number }
  return raw.lastCommentId ?? -1
}

test('alignTo lowers a cursor left above the cloud maximum and persists the correction', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'castboard-pull-cursor-'))
  try {
    await writeFile(join(dir, 'comment-cursor.json'), JSON.stringify({ lastCommentId: 120 }))
    const store = new PullCursorStore(dir)
    await store.load()
    await store.alignTo(84)
    assert.equal(store.current(), 84)
    assert.equal(await readCursor(dir), 84)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('alignTo does not raise or rewrite a cursor at or below the cloud maximum', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'castboard-pull-cursor-'))
  try {
    await writeFile(join(dir, 'comment-cursor.json'), JSON.stringify({ lastCommentId: 50 }))
    const store = new PullCursorStore(dir)
    await store.load()
    await store.alignTo(84)
    assert.equal(store.current(), 50)
    assert.equal(await readCursor(dir), 50)

    await store.alignTo(50)
    assert.equal(store.current(), 50)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('alignTo can lower to zero and ignores invalid maxima', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'castboard-pull-cursor-'))
  try {
    await writeFile(join(dir, 'comment-cursor.json'), JSON.stringify({ lastCommentId: 100 }))
    const store = new PullCursorStore(dir)
    await store.load()
    await store.alignTo(Number.NaN)
    await store.alignTo(-1)
    assert.equal(store.current(), 100)

    await store.alignTo(0)
    assert.equal(store.current(), 0)
    assert.equal(await readCursor(dir), 0)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('runtime aligns the saved cursor with the SDK maximum when the plugin loads', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'castboard-cursor-align-'))
  try {
    await writeFile(join(dir, 'comment-cursor.json'), JSON.stringify({ lastCommentId: 120 }))
    const runtime = await createRuntime({
      root: dir,
      ctx: new Context(),
      startOwner: false,
      faces: {
        missing: [],
        comments: {
          listSince: async () => ({ items: [], nextSinceId: '0' }),
          publish: async () => {},
          cursor: async () => 84,
        },
      },
    })
    try {
      assert.equal(await readCursor(dir), 84)
    } finally {
      await runtime.dispose()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
