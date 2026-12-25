import test from 'node:test'
import assert from 'node:assert/strict'

import {
  installContextDelivery,
  type PluginContextMessage,
  type PreStepListener,
} from '../src/context/deliver.ts'

function createScope(): {
  scope: { on: (name: string, listener: PreStepListener) => () => void }
  listeners: PreStepListener[]
} {
  const listeners: PreStepListener[] = []
  return {
    listeners,
    scope: {
      on: (name, listener) => {
        if (name === 'agent/pre-step') listeners.push(listener)
        return () => {}
      },
    },
  }
}

test('C6 restore push + C7 compaction push collapse to one snapshot set', async () => {
  const { scope, listeners } = createScope()
  const handle = installContextDelivery(scope, [])

  // C6 cold restore: recheck(force) pushes the three snapshots once.
  handle.push([
    { name: 'imp-lark-persona', text: 'persona-c6' },
    { name: 'imp-lark-protocol', text: 'protocol-c6' },
    { name: 'imp-lark-context-dm', text: 'dm-c6' },
  ])
  // C7 compaction: before any user turn, the same snapshots are re-injected again.
  handle.push([
    { name: 'imp-lark-persona', text: 'persona-c7' },
    { name: 'imp-lark-protocol', text: 'protocol-c7' },
    { name: 'imp-lark-context-dm', text: 'dm-c7' },
  ])

  const listener = listeners[0]
  assert.ok(listener !== undefined)
  const decision = await listener({}, async () => ({ messages: [] }))
  const messages = (decision.messages ?? []) as readonly PluginContextMessage[]

  assert.deepEqual(messages.map(message => message.source.kind), [
    'imp-lark-persona',
    'imp-lark-protocol',
    'imp-lark-context-dm',
  ])
  assert.deepEqual(messages.map(message => message.content[0]?.text), [
    'persona-c7',
    'protocol-c7',
    'dm-c7',
  ])
  assert.equal(handle.pending(), false)
  handle.dispose()
})
