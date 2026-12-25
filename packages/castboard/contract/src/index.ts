/**
 * Castboard service definitions.
 *
 * castboard consumes teamwork only through the `ctx.magicaTeamwork` service. This
 * package owns the host-facing castboard control plane; it must never import the
 * old monolith SDK, spellbook runtime, or the separate imp contract.
 */
import { Service, type Context } from '@deepseek-ai/cordis'

export const CASTBOARD_SERVICE = 'magicaCastboard'
export const CASTBOARD_HOST_SERVICE = 'magicaCastboardHost'

/** One pending interaction, flattened for consumers that do not know the host record. */
export interface CastboardInteractionOption {
  readonly label: string
  readonly description?: string
}

export interface CastboardInteraction {
  readonly id: string
  readonly kind: 'approval' | 'question'
  readonly sessionId: string
  readonly title: string
  readonly body: string
  readonly options?: readonly CastboardInteractionOption[]
  readonly multiSelect?: boolean
  readonly createdAt: number
}

export interface CastboardInteractionsFace {
  list(): Promise<readonly CastboardInteraction[]>
  answerApproval(id: string, approved: boolean, note?: string): Promise<boolean>
  answerQuestion(id: string, answer?: string, selected?: readonly string[]): Promise<boolean>
  cancelQuestion(id: string): Promise<boolean>
}

/** Pending interaction claimed by another host plugin (for example the IM assistant). */
export interface CastboardPendingInteraction {
  readonly id: string
  readonly kind: 'approval' | 'question'
  readonly sessionId: string
  readonly taskId?: string
  readonly title: string
  readonly body: string
  readonly options?: readonly string[]
  readonly optionDetails?: readonly { readonly label: string; readonly description?: string }[]
  readonly multiSelect?: boolean
  readonly createdAt: number
  readonly raw?: unknown
}

export interface CastboardExternalInteractionSource {
  list(): Promise<readonly CastboardPendingInteraction[]>
  answer(id: string, answer: string, selected?: readonly string[]): Promise<boolean>
  cancel(id: string): Promise<boolean>
}

export interface CastboardTaskContextEntry {
  readonly name: string
  readonly text: string
  readonly form?: 'snapshot' | 'instructions' | 'notice'
  readonly summary?: string
}

export interface CastboardTaskContextInput {
  readonly task: { readonly id: string; readonly title?: string; readonly workspaceId?: string }
  readonly issueId?: string
}

export type CastboardTaskContextProvider = (input: CastboardTaskContextInput) => readonly CastboardTaskContextEntry[]

export interface CastboardTaskContextFace {
  register(provider: CastboardTaskContextProvider): () => void
}

export interface CastboardTaskPromptSection {
  readonly name: string
  readonly text: string
  readonly order?: number
}

export type CastboardTaskSectionProvider = (input: CastboardTaskContextInput) => readonly CastboardTaskPromptSection[]

export interface CastboardTaskSectionFace {
  register(provider: CastboardTaskSectionProvider): () => void
}

export interface CastboardCommentAnnotation {
  readonly tag: string
  readonly text: string
}

export interface CastboardCommentsFace {
  annotate(commentId: string, annotation: CastboardCommentAnnotation): () => void
}

/** Stable relation record from the old castboard link table. */
export interface CastboardIssueLink {
  assignerSessionId?: string
  assigneeTaskId?: string
  assigneeSessionId?: string
  lastSeenAt?: number
  lastCommentAt?: number
  assignerPendingSince?: number
  assigneePendingSince?: number
}

export interface CastboardLinkChange {
  readonly kind: 'link-updated' | 'link-removed'
  readonly revision: number
  readonly issueId: string
  readonly link?: CastboardIssueLink
}

export interface CastboardLinkTable {
  readonly revision: number
  readonly links: Readonly<Record<string, CastboardIssueLink>>
}

export interface CastboardLinksFace {
  table(): CastboardLinkTable
  snapshot(): Readonly<Record<string, CastboardIssueLink>>
  linkOf(issueId: string): CastboardIssueLink | undefined
  subscribe(listener: (change: CastboardLinkChange) => void): () => void
}

/** Public cross-plugin face exposed as `ctx.magicaCastboard`. */
export interface CastboardServiceFace {
  readonly interactions: CastboardInteractionsFace
  readonly contexts: CastboardTaskContextFace
  readonly sections: CastboardTaskSectionFace
  readonly comments: CastboardCommentsFace
  readonly links: CastboardLinksFace
  /** Publish a host-plugin-owned interaction source (used by castboard-imp). */
  registerExternalInteractions(source: CastboardExternalInteractionSource): () => void
}

/** Trusted board-internal face exposed as `ctx.magicaCastboardHost`; the storage-lease owner provides it. */
export interface CastboardHostServiceFace {
  readonly instanceId: string
  isWritable(): boolean
  readonly links: CastboardLinksFace
}

export abstract class CastboardService extends Service {
  constructor(ctx: Context) {
    super(ctx, CASTBOARD_SERVICE)
  }
}
export interface CastboardService extends CastboardServiceFace {}

export abstract class CastboardHostService extends Service {
  constructor(ctx: Context) {
    super(ctx, CASTBOARD_HOST_SERVICE)
  }
}
export interface CastboardHostService extends CastboardHostServiceFace {}

declare module '@deepseek-ai/cordis' {
  interface Context {
    magicaCastboard: CastboardService
    magicaCastboardHost: CastboardHostService
  }
}
