import type { ComponentType } from 'react'

/** A tab label can be a DSH LocalizedText, a translator-backed function, or a key in the teamwork-client namespace. */
export type TeamworkTabLabel =
  | string
  | Readonly<Record<string, string>>
  | { readonly key: string; readonly params?: Readonly<Record<string, string | number>> }
  | (() => string)

/** A tab contributed to the Teamwork client by this package or another client plugin. */
export interface TeamworkTabDefinition {
  /** Stable tab id. Registering the same id twice is an error. */
  id: string
  /** Sort order; lower numbers appear first. Ties are ordered by id. */
  order?: number
  /** i18n label; resolved through DSH locale (LocalizedText / function / namespace key). */
  label: TeamworkTabLabel
  /** React component rendered when the tab is active. */
  component: ComponentType<Record<string, unknown>>
  /** Optional extra props evaluated when the tab is rendered. */
  inject?: () => Record<string, unknown>
}

/** Client-side tab registry exposed as `ctx.magicaTeamworkClient`. */
export interface TeamworkClientService {
  /** Register a tab and return its disposer. */
  registerTab(tab: TeamworkTabDefinition): () => void
  /** Current tabs, sorted by order then id. The array is stable until the next registration change. */
  listTabs(): readonly TeamworkTabDefinition[]
  /** Subscribe to tab-list changes. */
  subscribe(listener: () => void): () => void
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    magicaTeamworkClient: TeamworkClientService
  }
}
