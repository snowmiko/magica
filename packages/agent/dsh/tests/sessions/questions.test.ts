import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import {
  disposeInteractionLogger,
  installFailFastQuestionAnswerer,
  resetQuestions,
  setInteractionLogger,
} from '../../src/sessions/questions.ts'
import { fakeCtx } from '../helpers/fake.ts'

afterEach(() => {
  setInteractionLogger(null)
  disposeInteractionLogger()
  resetQuestions()
})

function askOnce(ctx: ReturnType<typeof fakeCtx>, sessionId: string): Promise<unknown> {
  return ctx.invoke(
    'user-questions/request',
    { agent: { session: { id: sessionId } }, questions: [{ id: 'q1', question: 'x' }] },
    async () => ({ answers: [] }),
  ) as Promise<unknown>
}

describe('question diagnostic logging', () => {
  it('uses ctx.magicaEventLog and records question.fail-fast through the service logger', async () => {
    const events: Array<{ level: string; event: string; detail: string }> = []
    const service = {
      createEventLogger: () => ({
        logEvent(level: string, event: string, detail: string) {
          events.push({ level, event, detail })
        },
        exportLogs: () => '',
        readPersistentLog: () => [],
        flush: async () => undefined,
        dispose: () => undefined,
      }),
    }
    const ctx = fakeCtx({ magicaEventLog: service })
    installFailFastQuestionAnswerer(ctx, 'log-probe')
    await assert.rejects(askOnce(ctx, 'log-probe'), /does not accept human input/)
    assert.ok(events.some(entry => entry.event === 'question.fail-fast'))
    disposeInteractionLogger()
  })
})
