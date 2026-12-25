/**
 * Registry for external plugins to add named context to **formal task sessions**.
 *
 * It follows exactly the same path as castboard's own `castboard-task-protocol` /
 * `castboard-task-context`: the `NamedContext[]` produced by `buildContexts()` is handed to
 * the agent through `StartSessionOptions.context`, so the session has it from the first turn
 * (shown as a "context injection" row in the GUI) and the host reassembles it after compaction.
 *
 * Providers (for example `dsh-magica-imp`) register through the castboard service's
 * `contexts.register()`; a provider is called synchronously at session creation and returns
 * the entries to append to that session.
 *
 * @module dsh-magica-castboard/host/exec/task-contexts
 */

/** One named context, same shape as `NamedContext` in `task-context.ts`. */
export interface TaskContextEntry {
  readonly name: string
  readonly text: string
  readonly form?: 'snapshot' | 'instructions' | 'notice'
  readonly summary?: string
}

/** Provider input: the task for which the session is being created and its issue, if any. */
export interface TaskContextInput {
  readonly task: { readonly id: string; readonly title?: string; readonly workspaceId?: string }
  readonly issueId?: string
}

/** External provider: returns the context entries to append to this session (may be empty). */
export type TaskContextProvider = (input: TaskContextInput) => readonly TaskContextEntry[]

/** Face exposed through the `castboard` service. */
export interface TaskContextFace {
  register(provider: TaskContextProvider): () => void
}

interface NamedBlock {
  readonly name: string
  readonly text: string
}

/**
 * Run every provider in registration order, skipping empty or duplicate names. A provider
 * that throws only skips itself; session creation must never fail because of it.
 */
function collectProviderBlocks<T extends NamedBlock>(
  providers: Iterable<(input: TaskContextInput) => readonly T[]>,
  input: TaskContextInput,
  taken: readonly string[],
  onProviderError: (error: unknown) => void,
): T[] {
  const seenNames = new Set(taken)
  const collected: T[] = []
  for (const provider of providers) {
    let produced: readonly T[]
    try {
      produced = provider(input)
    } catch (error) {
      onProviderError(error)
      continue
    }
    for (const block of produced) {
      if (block.name === '' || block.text === '' || seenNames.has(block.name)) continue
      seenNames.add(block.name)
      collected.push(block)
    }
  }
  return collected
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export class TaskContextRegistry {
  private readonly providers = new Set<TaskContextProvider>()

  get size(): number {
    return this.providers.size
  }

  register(provider: TaskContextProvider): () => void {
    this.providers.add(provider)
    return () => {
      this.providers.delete(provider)
    }
  }

  /**
   * Collect the entries to append to this session in registration order, skipping duplicate
   * names (castboard's own entries take priority).
   */
  collect(
    input: TaskContextInput,
    taken: readonly string[] = [],
    log?: (level: 'warn', event: string, detail: string) => void,
  ): readonly TaskContextEntry[] {
    return collectProviderBlocks(
      this.providers,
      input,
      taken,
      error => log?.('warn', 'task-context-provider-failed', errorMessage(error)),
    )
  }

  face(): TaskContextFace {
    return { register: provider => this.register(provider) }
  }
}

/**
 * The second leg for the same content: a **system prompt section**.
 *
 * First-turn named context only lives in session history, so it disappears when the system
 * prompt is rebuilt (compaction, formatting changes); a section belongs to the system prompt
 * itself and comes back automatically. castboard's own work-session uses the same two legs
 * (named context + agent-scoped section); this adds that second leg to formal sessions.
 */
export interface TaskPromptSection {
  readonly name: string
  readonly text: string
  readonly order?: number
}

export type TaskSectionProvider = (input: TaskContextInput) => readonly TaskPromptSection[]

export interface TaskSectionFace {
  register(provider: TaskSectionProvider): () => void
}

export class TaskSectionRegistry {
  private readonly providers = new Set<TaskSectionProvider>()
  private readonly log?: (level: 'info' | 'warn', event: string, detail: string) => void

  constructor(log?: (level: 'info' | 'warn', event: string, detail: string) => void) {
    this.log = log
  }

  get size(): number {
    return this.providers.size
  }

  register(provider: TaskSectionProvider): () => void {
    this.providers.add(provider)
    this.log?.('info', 'task-section-provider-registered', `providers=${this.providers.size}`)
    return () => {
      this.providers.delete(provider)
    }
  }

  collect(
    input: TaskContextInput,
    taken: readonly string[] = [],
    log?: (level: 'warn', event: string, detail: string) => void,
  ): readonly TaskPromptSection[] {
    const sections = collectProviderBlocks(
      this.providers,
      input,
      taken,
      error => log?.('warn', 'task-section-provider-failed', errorMessage(error)),
    )
    // The agent contract requires `order` to be a **number** (a missing one fails the
    // whole dispatch). External providers that omit it fall back to the persona tier.
    return sections.map(section => ({ ...section, order: section.order ?? 120 }))
  }

  face(): TaskSectionFace {
    return { register: provider => this.register(provider) }
  }
}
