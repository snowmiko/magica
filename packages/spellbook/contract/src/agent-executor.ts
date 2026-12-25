/**
 * Interface shared by all agent execution backends.
 *
 * Deliberately independent of `@deepseek-ai/*`: DSH is only one possible
 * implementation, not the definition of the contract. Optional capabilities
 * are advertised through `AgentCapabilities` and unsupported calls return the
 * result of `unsupported()`.
 *
 * @module dsh-magica-spellbook/agent/contract
 */

/**
 * Canonical agent identifier. Each backing package chooses its own value
 * (normally its package name); this contract carries the type only and keeps
 * no registry of known agents.
 */
export type AgentId = string

/**
 * Optional short handle that callers may pass in place of the canonical id (for
 * example `dsh`). The plugin that registers a descriptor owns its aliases, and
 * no alias may be claimed by two registrations.
 */
export type AgentAlias = string

export type AgentPermission =
  | 'read-only'
  | 'workspace-write'
  | 'danger-full-access'
  | (string & {})

export type AgentTurnKind =
  | 'completed'
  | 'aborted'
  | 'blocked'
  | 'error'
  | 'max-tokens'
  | 'interrupted'
  | 'forked'

export interface AgentModelRef {
  provider: string
  model: string
  reasoningEffort?: string
}

export interface AgentContextEntry {
  name: string
  text: string
  form?: 'snapshot' | 'instructions' | 'notice'
  summary?: string
}

export interface AgentPromptSection extends AgentContextEntry {
  order?: number
}

export interface AgentWorkspaceRef {
  id: string
  path: string
  title?: string
}

export interface AgentTurnSettlement {
  completed: boolean
  kind?: AgentTurnKind
  /** Unmodified turn-end reason from the underlying host session; intended for diagnostics. */
  reason?: unknown
  texts: readonly string[]
  timedOut?: boolean
  externallyDisposed?: boolean
}

/** Window for waiting until the agent and all descendants have stopped being busy. */
export interface AgentQuiescenceOptions {
  /** Upper bound on the total wait. */
  timeoutMs?: number
  /** Interval between idle checks. */
  pollMs?: number
  /** Required uninterrupted idle period for both the agent and its descendants. */
  quietMs?: number
}

export interface AgentSessionState {
  running?: boolean
  disposed?: boolean
  errorCode?: string
  error?: string | null
  pendingApprovals?: readonly AgentInteraction[]
  pendingQuestions?: readonly AgentInteraction[]
  [key: string]: unknown
}

export type AgentPushMode = 'followup' | 'steer' | 'inject' | 'skipped'

export interface AgentSessionHandle {
  readonly id: string
  readonly resumed: boolean
  readonly firstTurn: Promise<AgentTurnSettlement>

  followup(message: string | readonly string[]): Promise<AgentTurnSettlement>
  followupNamedContext(entries: AgentContextEntry | readonly AgentContextEntry[]): Promise<AgentTurnSettlement>
  injectContext?(entries: AgentContextEntry | readonly AgentContextEntry[]): boolean
  steer?(message: string | readonly string[]): boolean
  pushNamedContext?(
    entries: AgentContextEntry | readonly AgentContextEntry[],
    options?: { wake?: 'idle' | 'always' },
  ): AgentPushMode
  getState?(): AgentSessionState
  waitForQuiescence?(options?: AgentQuiescenceOptions): Promise<boolean>
  /** Resume an idle session without adding a turn that the user can see. */
  wake?(): Promise<void>
  cancel(cause?: unknown): void
  dispose(): Promise<void>
  subscribe?(listener: (event: AgentEvent) => void): () => void
}

export interface AgentStartOptions {
  sessionId?: string
  newSessionId?: () => string
  title?: string
  prompt?: string | readonly string[]
  cwd?: string
  workspace?: AgentWorkspaceRef
  context?: AgentContextEntry | readonly AgentContextEntry[]
  sections?: readonly AgentPromptSection[]
  /**
   * Backend-specific settings the contract does not standardize (model route,
   * sandbox permission, preset, and anything added later). Each executor reads
   * the keys it supports and ignores unknown ones, keeping this level generic.
   */
  agentOptions?: Readonly<Record<string, unknown>>
  /**
   * Host-supplied hook invoked after the agent scope exists.
   *
   * Use it for caller-owned wiring that cannot be expressed by the contract,
   * such as additional system-prompt sections or session-event listeners
   * (for example `compaction/end`). It corresponds to the host session
   * facade's own `setup`.
   */
  setup?: (agentCtx: unknown) => void | Promise<void>
  /** Attribution label attached to injected contexts; defaults to the agent package id. */
  contextPlugin?: string
  humanInteraction?: boolean
  ttlMs?: number
  storeDir?: string
  metadata?: Readonly<Record<string, unknown>>
}

export interface AgentDetachedResult {
  texts: readonly string[]
  kind: string
}

export type AgentInteractionKind = 'approval' | 'question'

export interface AgentInteractionOption {
  label: string
  description?: string
}

export interface AgentInteractionQuestion {
  id?: string
  header?: string
  question: string
  options?: readonly AgentInteractionOption[]
  multiSelect?: boolean
}

export interface AgentInteraction {
  id: string
  sessionId: string
  kind: AgentInteractionKind
  title: string
  body: string
  options?: readonly string[]
  optionDetails?: readonly AgentInteractionOption[]
  multiSelect?: boolean
  createdAt: number
  raw?: unknown
}

export interface AgentQuestionAnswerItem {
  id: string
  selected: readonly string[]
  custom?: string
}

export interface AgentInteractionAnswer {
  id: string
  sessionId: string
  decision?: 'allowed-once' | 'rejected'
  answers?: readonly AgentQuestionAnswerItem[]
  note?: string
}

export type AgentInteractionResult =
  | 'answered'
  | 'cancelled'
  | 'not-found'
  | 'session-gone'
  | 'invalid'
  | 'unsupported'

export type AgentEvent =
  | { type: 'session/status'; sessionId: string; status: string }
  | { type: 'session/text'; sessionId: string; text: string }
  | { type: 'session/turn-end'; sessionId: string; settlement: AgentTurnSettlement }
  | { type: 'interaction/requested'; interaction: AgentInteraction }
  | { type: 'interaction/settled'; sessionId: string; interactionId: string; outcome: string }
  | { type: 'session/error'; sessionId: string; message: string }

export interface AgentCapabilities {
  sessions: boolean
  resume: boolean
  detached: boolean
  interactions: boolean
  approvals: boolean
  questions: boolean
  store: boolean
  workspace: boolean
  http: boolean
  runtime: boolean
  permissions: readonly AgentPermission[]
  models: boolean
}

export interface AgentDescriptor {
  /** Canonical identifier chosen by the agent package (normally its package name). */
  id: AgentId
  /** Optional short names such as `dsh`; each must be unique across registrations. */
  aliases?: readonly AgentAlias[]
  label: string
  capabilities: AgentCapabilities
}

/**
 * Complete set of capability groups exposed by an executor.
 *
 * All groups are mandatory so a backend cannot accidentally leave one out;
 * `AgentExecutorBase` fills missing operations with unsupported or empty
 * results, while `AgentCapabilities` reports which ones are actually backed.
 */
export interface AgentSessionApi {
  start(options: AgentStartOptions): Promise<AgentSessionHandle>
  resume?(options: AgentStartOptions & { sessionId: string }): Promise<AgentSessionHandle>
  startDetached?(options: AgentStartOptions): Promise<AgentDetachedResult>
}

export interface AgentInteractionApi {
  list(): Promise<readonly AgentInteraction[]>
  answer(input: AgentInteractionAnswer): Promise<AgentInteractionResult>
  cancel?(input: { id: string; sessionId: string }): Promise<AgentInteractionResult>
}

export interface AgentApprovalApi {
  list(): Promise<readonly AgentInteraction[]>
  answer?(input: { id: string; sessionId: string; approved: boolean; note?: string }): Promise<void>
  snapshot?(sessionId: string): readonly AgentInteraction[]
  reset?(): void
}

export interface AgentQuestionApi {
  list(): Promise<readonly AgentInteraction[]>
  answer?(input: AgentInteractionAnswer): Promise<void>
  cancel?(input: { id: string; sessionId: string }): Promise<void>
  snapshot?(sessionId: string): readonly AgentInteraction[]
  reset?(): void
}

export interface AgentStoreApi {
  getSession?(sessionId: string): Promise<unknown> | unknown
  listSessions?(): Promise<readonly unknown[]> | readonly unknown[]
  deleteSession?(sessionId: string): Promise<void> | void
  reset?(): void
}

export interface AgentWorkspaceApi {
  create?(path: string): Promise<AgentWorkspaceRef> | AgentWorkspaceRef
  ensure?(path: string): Promise<AgentWorkspaceRef> | AgentWorkspaceRef
  find?(path: string): Promise<AgentWorkspaceRef | undefined> | AgentWorkspaceRef | undefined
}

export interface AgentHttpApi {
  createHandler?(options?: unknown): ((request: unknown, response: unknown) => Promise<void>) | undefined
}

export interface AgentSessionRuntimeApi {
  readonly constants: Readonly<Record<string, unknown>>
  buildContext?(entries: readonly AgentContextEntry[]): unknown
  resolveModel?(input?: AgentModelRef): AgentModelRef | undefined
  resolvePermission?(input?: AgentPermission): AgentPermission
}

/** A model choice advertised by an executor (tasks store {@link AgentModelOption.id}). */
export interface AgentModelOption {
  /** Stable identifier, conventionally `provider/model`. */
  id: string
  provider: string
  model: string
  label?: string
  description?: string
}

/** A workspace entry offered by an executor. */
export interface AgentWorkspaceOption {
  id: string
  path: string
  label?: string
}

export interface AgentExecutor {
  readonly descriptor: AgentDescriptor
  readonly sessionsApi: AgentSessionApi
  readonly interactionsApi: AgentInteractionApi
  readonly approvals: AgentApprovalApi
  readonly questions: AgentQuestionApi
  readonly store: AgentStoreApi
  readonly workspaces: AgentWorkspaceApi
  readonly http: AgentHttpApi
  readonly runtime: AgentSessionRuntimeApi

  start(options: AgentStartOptions): Promise<AgentSessionHandle>
  resume?(options: AgentStartOptions & { sessionId: string }): Promise<AgentSessionHandle>
  startDetached?(options: AgentStartOptions): Promise<AgentDetachedResult>
  listPendingInteractions?(): Promise<readonly AgentInteraction[]>
  answerInteraction?(input: AgentInteractionAnswer): Promise<AgentInteractionResult>
  cancelInteraction?(input: { id: string; sessionId: string }): Promise<AgentInteractionResult>
  subscribe?(listener: (event: AgentEvent) => void): () => void
  dispose?(): Promise<void>

  /** Models offered by this executor; when absent, callers use their own catalog. */
  listModels?(): Promise<readonly AgentModelOption[]>

  /** Workspaces offered by this executor; when absent, callers use their own registry. */
  listWorkspaces?(): Promise<readonly AgentWorkspaceOption[]>
}

export interface AgentRegistration {
  readonly descriptor: AgentDescriptor
  readonly source: string
  /**
   * Executor instance owned by the registering plugin. The registry stores this
   * exact reference and never instantiates another one.
   */
  readonly executor: AgentExecutor
}

export interface AgentResolution {
  requested: AgentId
  actual: AgentId
  executor: AgentExecutor
  fellBack: boolean
}

export class AgentUnsupportedError extends Error {
  readonly code = 'agent_unsupported'
  constructor(capability: string) {
    super(`agent capability is not supported by this executor: ${capability}`)
    this.name = 'AgentUnsupportedError'
  }
}

export function unsupported(capability: string): never {
  throw new AgentUnsupportedError(capability)
}

// ── Source-compatibility surface: constants and types kept from the pre-split SDK ──

export const TURN_END_KINDS = [
  'completed',
  'aborted',
  'blocked',
  'error',
  'max-tokens',
  'interrupted',
  'forked',
] as const

export const SANDBOX_MODES = ['read-only', 'workspace-write', 'danger-full-access'] as const
export const DEFAULT_PERMISSION_PRESET = 'workspace-write'
export const SESSION_ID_SAFE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/
export const DEFAULT_CONTEXT_KIND = 'spellbook-context'
export const DEFAULT_SANDBOX = 'workspace-write'
export const DEFAULT_TTL_MS = 30 * 60_000
export const NO_INTERACTION_PREFIX = 'Do not ask the user questions; complete or answer directly.'
export const APPROVAL_OUTCOMES = Object.freeze([
  'allowed-once',
  'rejected',
  'cancelled',
  'unavailable',
] as const)
export const INTERACTION_PREFIX = '/magica'
export const INTERACTION_PATHS = {
  list: '/interactions',
  answerQuestion: '/interactions/question/answer',
  cancelQuestion: '/interactions/question/cancel',
  answerApproval: '/interactions/approval/answer',
} as const
export const INTERACTION_TAG = 'dsh-magica-spellbook/interaction'
export const WATERFALL_TAKEOVER = { prepend: true, global: true } as const
export const INTERACTION_CHANGED_EVENT = 'magica/interaction-changed' as const
export const MAX_BODY_BYTES = 64 * 1024

export type ApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'
export type SessionPermission = AgentPermission
export type PluginContextForm = 'snapshot' | 'instructions' | 'notice'
export type PluginContextEntryObject = AgentContextEntry
export type PluginContextEntry = AgentContextEntry
export type PluginContextOptions = { key?: string; name?: string }
export type AgentScopeComposition = Record<string, unknown>
export type ApprovalRecord = Record<string, unknown>
export type ContextDeliveryHandle = { dispose(): void }
export type ObserverHooks = Record<string, unknown>
export type ResolvedModel = AgentModelRef
export type ResumeFailure = string
export type ResumeTarget = Record<string, unknown>
export type SessionRunState = Record<string, unknown>
export type TurnSettlement = AgentTurnSettlement
export type EphemeralModel = AgentModelRef
export type EphemeralSessionHandle = AgentSessionHandle
export type EphemeralSessionState = AgentSessionState
export type RunEphemeralSessionOptions = AgentStartOptions
export type SessionQuiescenceOptions = Record<string, unknown>
export type HumanInteractionOptions = Record<string, unknown>
export type RunWorkspaceSessionOptions = AgentStartOptions
export type WorkspaceSessionHandle = AgentSessionHandle
export type WorkspaceSessionState = AgentSessionState
export type ApprovalAnswererOptions = Record<string, unknown>
export type ApprovalAnswerResult = 'answered' | 'invalid-outcome' | 'not-found' | 'session-gone'
export type PendingApproval = AgentInteraction
export type PendingQuestion = AgentInteraction
export type QuestionAnswerResult =
  | 'answered'
  | 'cancelled'
  | 'not-found'
  | 'session-gone'
  | 'invalid-answer'
export type QuestionAnswererOptions = Record<string, unknown>
export type QuestionErrorCode = 'ASK_ABORTED' | 'ASK_CANCELLED' | 'NO_PROVIDER'
/** Agent-side alias; the toolkit package exports the concrete EnsureWorkspaceOptions type. */
export type AgentEnsureWorkspaceOptions = Record<string, unknown>
export type CollectInteractionOptions = { sessionId?: string; storeDir?: string; maxArgsChars?: number }
export type InteractionHostFace = { get?(name: string): unknown }
export type InteractionHandlerOptions = Record<string, unknown>
export type AnswerApprovalBody = AgentInteractionAnswer
export type AnswerQuestionBody = AgentInteractionAnswer
export type CancelQuestionBody = { id: string; sessionId: string }
export type InteractionAnswer = AgentInteractionAnswer
export type InteractionAnswerItem = AgentQuestionAnswerItem
export type InteractionAnswerValue = string | readonly string[]
export type InteractionChangedEvent = AgentEvent
export type InteractionEnvelope<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string } }
export type InteractionIntent = string
export type InteractionListValue = readonly AgentInteraction[]
export type InteractionOption = AgentInteractionOption
export type InteractionQuestion = AgentInteractionQuestion
export type PendingInteractionRecord = AgentInteraction

export const TAKEOVER_OPTIONS = WATERFALL_TAKEOVER

