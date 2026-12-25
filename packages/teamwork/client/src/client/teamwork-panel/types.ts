import type { ReactNode } from 'react'

export type TeamworkPanelPage = 'my-projects' | 'my-issues' | 'my-devices' | 'projects'

export type TeamworkPanelTranslator = (key: string, params?: Record<string, string | number>) => string

export type TeamworkProjectSort = 'updated' | 'name'
export type TeamworkMemberRole = 'member' | 'manager'

export interface TeamworkProject {
  id: number
  name: string
  owner: string | null
  description: string | null
  memberCount: number
  visibility: string
  status: string
  updatedAt: string
}

export interface TeamworkProjectMember {
  id: number
  accountId: string
  displayName: string | null
  role: string
  joinedAt?: string
}

export interface TeamworkDevice {
  id: number
  host: string
  port: number
  os?: string
  status: string
  lastActiveAt?: string
}

export interface TeamworkIssueRow {
  id: string
  title: string
  status: string
  urgency?: string
  assignee?: string
  updatedAt?: number
}

export interface TeamworkIssueDetail extends TeamworkIssueRow {
  detail?: string
  createdAt?: string
  assignerMeta?: unknown
}

export interface TeamworkComment {
  id: string
  body: string
  createdAt: number
  role?: string | null
  authorType?: string
  author?: string
}

export interface TeamworkMemberCandidate {
  accountId: string
  displayName: string | null
  globalRole: string
}

export interface TeamworkMemberChoice {
  accountId: string
  displayName: string | null
}

export interface TeamworkPageData {
  projects: TeamworkProject[]
  myProjects: TeamworkProject[]
  issues: TeamworkIssueRow[]
  devices: TeamworkDevice[]
}

export interface TeamworkPanelProps {
  /** Host locale translator. */
  t: TeamworkPanelTranslator
  lang?: 'zh' | 'en'
  /** API prefix; defaults to teamwork-client's same-origin panel BFF. */
  apiBase?: string
  /** Controlled page when the client shell owns the top-level tab bar. */
  activePage?: TeamworkPanelPage
  /** Hide the legacy in-panel tab strip when the client shell renders the tab bar. */
  hideTabs?: boolean
  /** Hide the in-panel title/role header when the client shell renders it above the tab bar. */
  hideHeader?: boolean
  /** Notify the shell when a legacy in-panel tab is clicked. */
  onPageChange?: (page: TeamworkPanelPage) => void
  /** Host renderer and stable dedupe key for interactive comments; when undefined, comments render normally. */
  describeComment?: (comment: TeamworkComment) => { key: string; node: ReactNode } | undefined
}
