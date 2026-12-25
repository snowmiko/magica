/**
 * issue subsystem entry: 5 atomic clients (core + attachment / comment / source / workspace).
 */

export { CastboardIssueApi } from './issue.ts'
export { CastboardAttachmentApi, type CastboardAttachmentListInput } from './attachment.ts'
export {
  CastboardCommentApi,
  CASTBOARD_COMMENT_INCREMENT_DEFAULT_LIMIT,
  CASTBOARD_COMMENT_INCREMENT_MAX_LIMIT,
} from './comment.ts'
export { CastboardSourceApi } from './source.ts'
export { CastboardWorkspaceApi } from './workspaces.ts'
