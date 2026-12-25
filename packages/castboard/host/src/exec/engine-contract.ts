/**
 * Session-facing contracts consumed by the execution engine. Kept separate from the
 * engine implementation so adapters and tests can depend on the shape alone.
 *
 * @module dsh-magica-castboard/host/exec/engine-contract
 */
import type { LinkStore } from '../ledger/link-store.ts'
import type { ThreadComment } from '../ledger/comment-store.ts'
import type { TaskStore } from '../ledger/task-store.ts'
import type {
  AcceptanceStrategy,
  ExecutionRecord,
  PermissionMode,
  TaskRecord,
  TurnSettlementLike,
} from '../model.ts'
import type { TaskAttachment } from '../context/index.ts'
import type { TaskContextRegistry, TaskSectionRegistry } from './task-contexts.ts'
import type { SystemCommentDraft } from './settlement.ts'

export type ContextForm = 'snapshot' | 'instructions' | 'notice'

export interface ContextEntry {
  name: string
  text: string
  /** Content form; defaults to snapshot. */
  form?: ContextForm
  /** Required for `notice`: a one-line description for the collapsed row. */
  summary?: string
}

export interface SessionModel {
  provider: string
  model: string
  reasoningEffort?: string
}

export interface SessionStateLike {
  running?: boolean
  disposed?: boolean
  errorCode?: string
  error?: string | null
  pendingApprovals?: readonly unknown[]
  pendingQuestions?: readonly unknown[]
}

export interface SessionHandle {
  id: string
  /** Actual executor id selected by the registry, including a fallback. */
  agent?: string
  /** The registry fell back to the default executor because the requested one is missing. */
  agentFallback?: boolean
  firstTurn: Promise<TurnSettlementLike>
  followUp: (text: string) => Promise<TurnSettlementLike>
  /** Wake one turn with named plugin contexts only; resolves with that turn's settlement. */
  followupNamedContext: (entries: readonly ContextEntry[]) => Promise<TurnSettlementLike>
  /** Queued in `next-step`; only picked up when a turn is woken. */
  injectContext?: (entries: readonly ContextEntry[]) => boolean
  steer?: (text: string) => boolean
  pushNamedContext?: (entries: readonly ContextEntry[], options?: { wake?: 'idle' | 'always' }) => string
  resumed?: boolean
  /** Distinguishes the real causes behind "no turn/end observed". */
  getState?: () => SessionStateLike
  cancel: (cause?: unknown) => void
  dispose: () => Promise<void>
}

export interface StartSessionOptions {
  task: TaskRecord
  /** First user turn. Omit only for a named-context wake (resume with `context` only). */
  prompt?: string
  model?: SessionModel
  permission?: PermissionMode
  /** First-turn rules + references, or the named context that wakes a resumed session. */
  context?: readonly ContextEntry[]
  /** Agent-scoped system prompt sections, kept across compression. */
  sections?: readonly (ContextEntry & { order?: number })[]
}

export interface ResumeSessionOptions extends StartSessionOptions {
  sessionId: string
}

export interface SessionsFace {
  /** Card-less one-shot: run a turn, take the text, discard (router / profiling). */
  startDetached?: (options: {
    prompt: string
    title?: string
    cwd?: string
    sandbox?: string
    context?: readonly ContextEntry[]
    sections?: readonly (ContextEntry & { order?: number })[]
  }) => Promise<{ texts: readonly string[]; kind: string }>
  start: (options: StartSessionOptions) => Promise<SessionHandle>
  resume?: (options: ResumeSessionOptions) => Promise<SessionHandle>
}

export interface ThreadFace {
  list(anchorId: string): Promise<readonly ThreadComment[]>
  addSystem(anchorId: string, draft: SystemCommentDraft): Promise<unknown> | unknown
}

export interface WorkspaceFace {
  get(id: string): { path?: string } | undefined
}

export interface ExecutionDeps {
  ctx?: unknown
  tasks: TaskStore
  thread?: ThreadFace
  /** Delivery routing reads only the link table; a failed write must not fail the turn. */
  links?: Pick<LinkStore, 'patch'>
  /** Omitted = ledger only; no sessions can start. */
  sessions?: SessionsFace
  workspaces?: WorkspaceFace
  /** Omitted = the runtime cannot archive sessions. */
  archiveSession?: (sessionId: string) => Promise<void>
  attachmentsFor?: (issueId: string) => Promise<readonly TaskAttachment[]>
  /** Download one comment's attachments before the task context is built. */
  syncCommentAttachments?: (issueId: string, commentId: string) => Promise<unknown>
  /** `<storage>/.cache`; over-long execution errors are spilled here. */
  cacheDir?: string
  /** Live read, so a settings change applies to the next card. */
  acceptanceStrategies?: () => Promise<readonly AcceptanceStrategy[]>
  resolveDefaultModel?: () => SessionModel | undefined
  onIssueRunning?: (issueId: string) => void
  onSettled?: (input: { task: TaskRecord; record: ExecutionRecord; sessionId?: string }) => Promise<void> | void
  /** Named context added to formal sessions by other plugins (such as the IM assistant bridge); by default only castboard's own. */
  taskContexts?: TaskContextRegistry
  /** System prompt section for the same content: comes back with the system prompt after compaction. */
  taskSections?: TaskSectionRegistry
  now: () => number
  /** Tells "still running here" from zombies left by another process. A new value per build (pid + uuid). */
  hostInstanceId: string
  hostPid?: number
  maxConcurrent?: number | (() => number)
}

export interface LiveAgentFace {
  readonly running: boolean
  readonly push: (entry: ContextEntry) => { ok: true } | { ok: false; error: string }
  /** Queue named context without waking; paired with `followUp` as the fallback tier. */
  readonly inject: (entries: readonly ContextEntry[]) => boolean
  /** Plain wake-up text, used only when named-context wake is unavailable. */
  readonly followUp: (text: string) => unknown
}
