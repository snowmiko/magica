import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { createRealHarness, textResponse } from './helpers/real-session.ts'

async function waitFor(predicate: () => boolean, label: string, timeoutMs = 8_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  throw new Error(`timed out waiting for ${label}`)
}

function modelOptions() {
  return { model: { provider: 'mock', model: 'mock' } }
}

describe('real DSH AgentLoop session', () => {
  it('returns false before the first turn is ready, then accepts injectContext and pushNamedContext', async () => {
    const root = mkdtempSync(join(tmpdir(), 'madoka-real-session-'))
    const harness = await createRealHarness(root, [
      textResponse('first'),
      textResponse('second'),
      textResponse('third'),
    ])
    try {
      const executor = harness.ctx.magicaAgentExecutors.require('dsh')
      const handle = await executor.start({
        prompt: 'hello',
        agentOptions: modelOptions(),
        storeDir: root,
      })
      assert.equal(handle.resumed, false)
      assert.equal(handle.injectContext([{ name: 'early', text: 'EARLY_MARKER' }]), false)
      const first = await handle.firstTurn
      assert.equal(first.completed, true)
      assert.equal(harness.adapter.requests.length, 1)
      assert.ok(harness.ctx.agents.get(handle.id), 'the real DSH agent must be registered')

      assert.equal(handle.injectContext([{ name: 'injected', text: 'INJECTED_MARKER' }]), true)
      const second = await handle.followup('second')
      assert.equal(second.completed, true)
      assert.equal(harness.adapter.requests.length, 2)
      assert.match(JSON.stringify(harness.adapter.requests[1]?.messages), /INJECTED_MARKER/)
      assert.doesNotMatch(JSON.stringify(harness.adapter.requests[1]?.messages), /EARLY_MARKER/)

      const mode = handle.pushNamedContext([{ name: 'named', text: 'NAMED_MARKER' }])
      assert.equal(mode, 'followup')
      await waitFor(
        () => harness.adapter.requests.length >= 3 && harness.ctx.agents.get(handle.id)?.status === 'idle',
        'the pushed named context turn',
      )
      assert.match(JSON.stringify(harness.adapter.requests[2]?.messages), /NAMED_MARKER/)
      await handle.dispose()
    } finally {
      await harness.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('delivers initial context and followupNamedContext into real turns', async () => {
    const root = mkdtempSync(join(tmpdir(), 'madoka-real-initial-context-'))
    const harness = await createRealHarness(root, [textResponse('first'), textResponse('second')])
    try {
      const executor = harness.ctx.magicaAgentExecutors.require('dsh')
      const handle = await executor.start({
        prompt: 'hello',
        context: [{ name: 'initial', text: 'INITIAL_MARKER' }],
        agentOptions: modelOptions(),
        storeDir: root,
      })
      const first = await handle.firstTurn
      assert.equal(first.completed, true)
      assert.equal(harness.adapter.requests.length, 1)
      assert.match(JSON.stringify(harness.adapter.requests[0]?.messages), /INITIAL_MARKER/)

      const second = await handle.followupNamedContext([{ name: 'named', text: 'FOLLOWUP_NAMED_MARKER' }])
      assert.equal(second.completed, true)
      assert.equal(harness.adapter.requests.length, 2)
      assert.match(JSON.stringify(harness.adapter.requests[1]?.messages), /FOLLOWUP_NAMED_MARKER/)
      await handle.dispose()
    } finally {
      await harness.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('uses steer for pushNamedContext while the real agent is running', async () => {
    const root = mkdtempSync(join(tmpdir(), 'madoka-real-steer-'))
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const prefix = [
      { type: 'block-start' as const, index: 0, blockType: 'text' as const },
      { type: 'text-delta' as const, index: 0, text: 'partial' },
    ]
    const suffix = [
      { type: 'block-end' as const, index: 0, block: { type: 'text' as const, text: 'partial' } },
      { type: 'usage' as const, usage: { inputTokens: 1, outputTokens: 7 } },
      { type: 'finish' as const, reason: { kind: 'stop' as const } },
    ]
    const harness = await createRealHarness(root, [{ prefix, gate, suffix }, textResponse('after-steer')])
    try {
      const executor = harness.ctx.magicaAgentExecutors.require('dsh')
      const handle = await executor.start({
        prompt: 'hello',
        agentOptions: modelOptions(),
        storeDir: root,
      })
      await waitFor(
        () => harness.adapter.requests.length === 1 && harness.ctx.agents.get(handle.id)?.status === 'running',
        'the gated real agent turn',
      )
      assert.equal(handle.pushNamedContext([{ name: 'steer', text: 'STEER_MARKER' }]), 'steer')
      release()
      await waitFor(
        () => harness.adapter.requests.length >= 2 && harness.ctx.agents.get(handle.id)?.status === 'idle',
        'the steer delivery turn',
      )
      assert.match(JSON.stringify(harness.adapter.requests[1]?.messages), /STEER_MARKER/)
      await handle.dispose()
    } finally {
      await harness.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('hot-resumes in the same Context without duplicating durable initial context', async () => {
    const root = mkdtempSync(join(tmpdir(), 'madoka-real-hot-resume-'))
    const harness = await createRealHarness(root, [textResponse('first'), textResponse('second')])
    try {
      const executor = harness.ctx.magicaAgentExecutors.require('dsh')
      const context = [{ name: 'initial', text: 'HOT_MARKER' }]
      const handle = await executor.start({
        prompt: 'hello',
        context,
        agentOptions: modelOptions(),
        storeDir: root,
      })
      const first = await handle.firstTurn
      assert.equal(first.completed, true)
      assert.match(JSON.stringify(harness.adapter.requests[0]?.messages), /HOT_MARKER/)
      await handle.dispose()

      const resumed = await executor.start({
        sessionId: handle.id,
        prompt: 'again',
        context,
        agentOptions: modelOptions(),
        storeDir: root,
      })
      assert.equal(resumed.resumed, true)
      const second = await resumed.firstTurn
      assert.equal(second.completed, true)
      const messages = harness.ctx.agents.get(resumed.id)?.session.deriveMessages() ?? []
      assert.equal(
        messages.filter(message => JSON.stringify(message).includes('HOT_MARKER')).length,
        1,
      )
      assert.equal(
        (harness.adapter.requests[1]?.messages ?? [])
          .filter(message => JSON.stringify(message).includes('HOT_MARKER')).length,
        1,
      )
      await resumed.dispose()
    } finally {
      await harness.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('cold-resumes a persisted real session and accepts fresh context injection', async () => {
    const root = mkdtempSync(join(tmpdir(), 'madoka-real-resume-'))
    let sessionId: string | undefined
    try {
      const firstHarness = await createRealHarness(root, [textResponse('first')])
      try {
        const executor = firstHarness.ctx.magicaAgentExecutors.require('dsh')
        const handle = await executor.start({
          prompt: 'hello',
          agentOptions: modelOptions(),
          storeDir: root,
        })
        sessionId = handle.id
        const first = await handle.firstTurn
        assert.equal(first.completed, true)
        assert.equal(firstHarness.adapter.requests.length, 1)
        await handle.dispose()
      } finally {
        await firstHarness.dispose()
      }
      assert.ok(sessionId)

      const secondHarness = await createRealHarness(root, [textResponse('resumed'), textResponse('after')])
      try {
        const executor = secondHarness.ctx.magicaAgentExecutors.require('dsh')
        const handle = await executor.start({
          sessionId,
          prompt: 'continue',
          agentOptions: modelOptions(),
          storeDir: root,
        })
        assert.equal(handle.resumed, true)
        const resumed = await handle.firstTurn
        assert.equal(resumed.completed, true)
        assert.equal(secondHarness.adapter.requests.length, 1)
        assert.match(JSON.stringify(secondHarness.adapter.requests[0]?.messages), /hello/)
        assert.match(JSON.stringify(secondHarness.adapter.requests[0]?.messages), /first/)

        assert.equal(handle.injectContext([{ name: 'after-resume', text: 'AFTER_RESUME_MARKER' }]), true)
        const after = await handle.followup('again')
        assert.equal(after.completed, true)
        assert.equal(secondHarness.adapter.requests.length, 2)
        assert.match(JSON.stringify(secondHarness.adapter.requests[1]?.messages), /AFTER_RESUME_MARKER/)
        await handle.dispose()
      } finally {
        await secondHarness.dispose()
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
