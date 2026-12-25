/**
 * Real DSH AgentLoop/Session test harness. The model is scripted, but the
 * AgentLoop, Session, tools, projection, persistence, and Cordis service graph
 * are real production implementations.
 */
import { Context } from '@deepseek-ai/cordis'
import { LlmAdapter, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import AgentExecutorProvider from '@meiyukichan/dsh-magica-agent-executor'
import EventLogProvider from '@meiyukichan/dsh-magica-event-log'
import ToolkitProvider from '@meiyukichan/dsh-magica-toolkit'
import * as AgentDshPlugin from '../../src/index.ts'

export function textResponse(text: string): StreamChunk[] {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    ...Array.from(text, (char): StreamChunk => ({ type: 'text-delta', index: 0, text: char })),
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: 10, outputTokens: text.length } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

/** A response that yields a prefix, waits for the test to act, then finishes. */
export interface GatedResponse {
  prefix: StreamChunk[]
  gate: Promise<void>
  suffix: StreamChunk[]
}

type ScriptEntry = StreamChunk[] | ((options: GenerateOptions) => StreamChunk[]) | GatedResponse

/** Scripted adapter that records every real LLM request. */
export class MockAdapter extends LlmAdapter {
  requests: GenerateOptions[] = []

  private readonly script: ScriptEntry[]

  constructor(script: ScriptEntry[] = []) {
    super()
    this.script = script
  }

  override async resolveModel(provider: string, model: string) {
    return { provider, id: model, name: model }
  }

  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    const entry = this.script.shift()
    if (entry === undefined) throw new Error('MockAdapter: script exhausted')
    if (typeof entry !== 'function' && !Array.isArray(entry) && 'gate' in entry) {
      for (const chunk of entry.prefix) {
        if (options.signal?.aborted) throw new Error('aborted')
        yield chunk
      }
      await entry.gate
      for (const chunk of entry.suffix) {
        if (options.signal?.aborted) throw new Error('aborted')
        yield chunk
      }
      return
    }
    const chunks = typeof entry === 'function' ? entry(options) : entry
    for (const chunk of chunks) {
      if (options.signal?.aborted) throw new Error('aborted')
      yield chunk
    }
  }
}

export interface RealHarness {
  ctx: Context
  adapter: MockAdapter
  dispose(): Promise<void>
}

export async function createRealHarness(root: string, script: Array<StreamChunk[]> = []): Promise<RealHarness> {
  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(JsonlSessionPersistence, { root })
  const adapter = new MockAdapter(script)
  ctx.llm.registerAdapter(['mock'], adapter)
  await ctx.plugin(ToolkitProvider)
  await ctx.plugin(EventLogProvider)
  await ctx.plugin(AgentExecutorProvider)
  await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(AgentDshPlugin)
  return {
    ctx,
    adapter,
    dispose: () => ctx.fiber.dispose(),
  }
}
