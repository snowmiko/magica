/**
 * Route dependency contract for the `/issues` group.
 *
 * @module dsh-magica-castboard/host/http/routes/issue-contract
 */
import type { CreateIssueBody } from '../../model.ts'
import type { SdkIssueComment, SdkIssueSummary } from '../../pipeline/sdk-face.ts'
import type { RemoteCommentsFace } from '../../pipeline/remote.ts'
import type { RouteDeps } from './shared.ts'

export interface IssueRouteCapabilities {
  workspaces?: { get: (workspaceId: string) => unknown }
  issueState?: (issueId: string) => Promise<unknown>
  issueBrief?: (issueId: string) => Promise<{ title?: string; status?: string; urgency?: string; assignee?: string } | undefined>
  createRemote?: (draft: CreateIssueBody) => Promise<{ issueId: string; assignee: string }>
  abandonRemote?: (issueIds: readonly string[]) => Promise<void>
  issueList?: (query: {
    pageNum?: number
    pageSize?: number
    status?: string
    projectId?: number
    keyword?: string
  }) => Promise<readonly SdkIssueSummary[]>
  issueComments?: (issueId: string) => Promise<readonly SdkIssueComment[]>
  commentPublish?: RemoteCommentsFace['publish']
  taskExists?: (taskId: string) => boolean
}

export type IssueRouteDeps = RouteDeps & IssueRouteCapabilities
