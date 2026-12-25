import test from 'node:test'
import assert from 'node:assert/strict'

import { sessionOpenable } from '../src/assembly.ts'

test('live sessions reuse without consulting the durable store', async () => {
  let reads = 0
  const ctx = {
    get: (name: string) => {
      if (name === 'agents') return { get: (id: string) => (id === 'session-live' ? { id } : undefined) }
      if (name === 'sessionQuery') return { readSession: async () => { reads += 1; return { id: 'session-live' } } }
      return undefined
    },
  }
  assert.equal(await sessionOpenable(ctx, 'session-live'), true)
  assert.equal(reads, 0)
})

test('cold sessions are checked against the durable sessionQuery view', async () => {
  let liveLookups = 0
  const ctx = {
    get: (name: string) => {
      if (name === 'sessionQuery') {
        return {
          readSession: async (id: string) => (id === 'session-cold' ? { id } : undefined),
        }
      }
      if (name === 'agents') {
        return { get: () => { liveLookups += 1; return undefined } }
      }
      return undefined
    },
  }
  assert.equal(await sessionOpenable(ctx, 'session-cold'), true)
  assert.equal(await sessionOpenable(ctx, 'session-missing'), false)
  assert.equal(liveLookups, 2)
})

test('session probe treats a thrown durable read as unopenable', async () => {
  const ctx = {
    get: (name: string) => name === 'sessionQuery'
      ? { readSession: async () => { throw new Error('corrupt') } }
      : undefined,
  }
  assert.equal(await sessionOpenable(ctx, 'session-corrupt'), false)
})

test('session probe falls back to the live registry when sessionQuery is absent', async () => {
  const live = { get: (id: string) => (id === 'session-live' ? { id } : undefined) }
  const ctx = { get: (name: string) => (name === 'agents' ? live : undefined) }
  assert.equal(await sessionOpenable(ctx, 'session-live'), true)
  assert.equal(await sessionOpenable(ctx, 'session-live-elsewhere'), false)
})

test('session probe keeps the old reuse behavior when both services are absent', async () => {
  assert.equal(await sessionOpenable({ get: () => undefined }, 'session-any'), true)
})
