/**
 * Presentational sections of the task detail drawer. State and store calls stay in the
 * drawer; these components only lay out a slice of the task.
 *
 * @module dsh-magica-castboard/client/features/task/inspector-parts
 */
import {
  IconAgentPresetOutlineRegular,
  IconAlarmClockOutlineRegular,
  IconChecklistOutlineRegular,
  IconFolderOpenOutlineRegular,
  IconSparkleRegular,
  IconTrashOutlineRegular,
  IconWarningOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'

import type { TaskStatus } from '../../../shared/wire.ts'
import type { TaskDetailResponse } from '../../data/index.ts'
import type { BoardStore } from '../../data/state/index.ts'
import { ActionButton } from '../../kit/index.ts'
import type { Translate } from '../../labels/index.ts'
import {
  MOVE_LABEL,
  URGENCY_LABEL,
  shortSession,
  stampTime,
} from '../../data/derive/index.ts'
import {
  Chip,
  CommentBubble,
  ExecutionLine,
  type TimelineRow,
} from './panels.tsx'

/** `@scope/dsh-magica-agent-dsh` -> `dsh`, for the fallback chip. */
function shortAgent(id: string | undefined): string {
  if (id === undefined) return ''
  const last = id.split('/').pop() ?? id
  return last.replace(/^dsh-magica-agent-/, '')
}

/** Identity/status chips under the drawer header. */
export function InspectorChips({ task, workspaces, t, unchecked, acceptanceFailed, targetSession, holder, jump }: {
  task: TaskDetailResponse['task']
  workspaces: readonly { id: string; title?: string; path?: string }[]
  t: Translate
  unchecked: number
  acceptanceFailed: boolean
  targetSession: string | undefined
  holder: string | undefined
  jump: (sessionId: string) => void
}) {
  return (
    <div className="lt-chips">
      <Chip icon={<span className="lt-dot" data-urgency={task.urgency} />} tone={task.urgency}>{t(URGENCY_LABEL[task.urgency])}</Chip>
      {task.workspaceId !== undefined && (
        <Chip icon={<IconFolderOpenOutlineRegular size={12} />}>{workspaces.find(workspace => workspace.id === task.workspaceId)?.title ?? task.workspaceId}</Chip>
      )}
      {task.model !== undefined && <Chip icon={<IconSparkleRegular size={12} />} title={t('card.model', { model: task.model })}>{task.model}</Chip>}
      {task.agent !== undefined && (
        <Chip
          icon={<IconAgentPresetOutlineRegular size={12} />}
          title={task.agentFallback === true
            ? t('detail.chipAgentFallback', { requested: task.agent, actual: shortAgent(task.executedAgent) })
            : t('detail.chipAgent', { agent: task.agent })}
        >
          {task.agentFallback === true && task.executedAgent !== undefined
            ? `${task.agent} → ${shortAgent(task.executedAgent)}`
            : task.agent}
        </Chip>
      )}
      {task.presetId !== undefined && <Chip icon={<IconAgentPresetOutlineRegular size={12} />}>{task.presetId}</Chip>}
      {task.execution?.mode === 'scheduled' && <Chip icon={<IconAlarmClockOutlineRegular size={12} />}>{t('detail.chipNextRun', { cron: task.execution.cron ?? '', time: stampTime(task.nextRunAt === undefined ? undefined : Date.parse(task.nextRunAt)) })}</Chip>}
      {task.blocked === true && <Chip icon={<IconWarningOutlineRegular size={12} />} tone="urgent">{t('common.blocked')}</Chip>}
      {acceptanceFailed && (
        <Chip icon={<IconWarningOutlineRegular size={12} />} tone="urgent" title={t('card.acceptanceFailedTitle')}>{t('card.acceptanceFailed')}</Chip>
      )}
      {task.checklist !== undefined && task.checklist.length > 0 && (
        <Chip icon={<IconChecklistOutlineRegular size={12} />} tone={unchecked > 0 && task.status === 'in_review' ? 'urgent' : undefined}>
          {t('detail.chipChecklist', { done: String(task.checklist.length - unchecked), total: String(task.checklist.length) })}
        </Chip>
      )}
      {task.permission === 'read-only' && <Chip icon={<IconWarningOutlineRegular size={12} />} tone="urgent">{t('detail.chipReadOnly')}</Chip>}
      {task.permission === 'danger-full-access' && <Chip icon={<IconWarningOutlineRegular size={12} />} tone="urgent">{t('detail.chipFull')}</Chip>}
      {(task.permission === 'workspace-write' || task.permission === undefined) && <Chip icon={<IconFolderOpenOutlineRegular size={12} />}>{t('detail.chipWrite')}</Chip>}
      {targetSession !== undefined && (
        <button type="button" className="lt-chip lt-chip-link" title={t('card.jump', { id: targetSession })} onClick={() => { jump(targetSession) }}>
          <span className="lt-chip-icon"><IconAgentPresetOutlineRegular size={12} /></span>
          {holder !== undefined ? `${t('detail.chipHolder')}${shortSession(holder)}${t('detail.chipHolderSuffix')}` : shortSession(targetSession)}
        </button>
      )}
      {task.trashedAt !== undefined && <Chip icon={<IconTrashOutlineRegular size={12} />} tone="urgent">{t('detail.chipTrashed')}</Chip>}
    </div>
  )
}

/** Status-transition buttons with inline confirmation for Done/Archive. */
export function InspectorActions({
  task,
  store,
  t,
  frozen,
  autoAccept,
  moveTargets,
  associatedSessions,
  archiveSessionsSupported,
  busy,
  unchecked,
  holder,
  confirmDone,
  setConfirmDone,
  confirmArchive,
  setConfirmArchive,
  runAction,
}: {
  task: TaskDetailResponse['task']
  store: BoardStore
  t: Translate
  frozen: boolean
  autoAccept: boolean
  moveTargets: readonly TaskStatus[]
  associatedSessions: readonly string[]
  archiveSessionsSupported: boolean
  busy: boolean
  unchecked: number
  holder: string | undefined
  confirmDone: boolean
  setConfirmDone: (next: boolean) => void
  confirmArchive: boolean
  setConfirmArchive: (next: boolean) => void
  runAction: (action: () => Promise<unknown>) => void
}) {
  return (
    <div className="lt-detail-actions">
      {!frozen && (
        <div className="lt-move-buttons">
          {moveTargets
            .filter(to => !autoAccept || (to !== 'done' && to !== 'todo'))
            .map(to => {
              if (to === 'done') {
                return confirmDone
                  ? (
                      <span key={to} className="lt-inline-confirm">
                        <span data-tone={unchecked > 0 ? 'bad' : undefined}>{unchecked > 0 ? t('detail.confirmDoneUnchecked', { n: String(unchecked) }) : t('detail.confirmDone')}</span>
                        <ActionButton tone="primary" onClick={() => { void store.move(task.id, 'done'); setConfirmDone(false) }}>{t('common.confirm')}</ActionButton>
                        <ActionButton onClick={() => { setConfirmDone(false) }}>{t('common.cancel')}</ActionButton>
                      </span>
                    )
                  : <button key={to} type="button" className="lt-move" data-to={to} onClick={() => { setConfirmDone(true); setConfirmArchive(false) }}>{t('detail.moveTo', { status: t(MOVE_LABEL[to]) })}</button>
              }
              if (to === 'archived') {
                if (!confirmArchive) {
                  return <button key={to} type="button" className="lt-move" data-to={to} onClick={() => { setConfirmArchive(true); setConfirmDone(false) }}>{t('detail.moveTo', { status: t(MOVE_LABEL[to]) })}</button>
                }
                const count = associatedSessions.length
                return (
                  <span key={to} className="lt-inline-confirm lt-archive-confirm">
                    <span>
                      {count === 1
                        ? t('detail.confirmArchiveSession', { id: shortSession(associatedSessions[0]) })
                        : count > 1
                          ? t('detail.confirmArchiveSessions', { n: String(count) })
                          : t('detail.confirmArchive')}
                    </span>
                    {count > 0 && <span className="lt-archive-session-list">{associatedSessions.map(shortSession).join(', ')}</span>}
                    {count > 0
                      ? (
                          <>
                            <ActionButton
                              disabled={!archiveSessionsSupported || busy}
                              title={archiveSessionsSupported ? undefined : t('detail.archiveUnsupported')}
                              onClick={() => {
                                runAction(() => store.move(task.id, 'archived', { archiveSessions: true }))
                                setConfirmArchive(false)
                              }}
                            >
                              {t('detail.archiveWithSession')}
                            </ActionButton>
                            <ActionButton onClick={() => {
                              runAction(() => store.move(task.id, 'archived', { archiveSessions: false }))
                              setConfirmArchive(false)
                            }}>{t('detail.archiveCardOnly')}</ActionButton>
                          </>
                        )
                      : (
                          <ActionButton tone="primary" onClick={() => {
                            void store.move(task.id, 'archived')
                            setConfirmArchive(false)
                          }}>{t('common.confirm')}</ActionButton>
                        )}
                    <ActionButton onClick={() => { setConfirmArchive(false) }}>{t('common.cancel')}</ActionButton>
                  </span>
                )
              }
              return <button key={to} type="button" className="lt-move" data-to={to} onClick={() => { void store.move(task.id, to) }}>{t('detail.moveTo', { status: t(MOVE_LABEL[to]) })}</button>
            })}
          <button type="button" className="lt-move" data-to="blocked" onClick={() => { void store.toggleBlocked(task) }}>{task.blocked === true ? t('detail.unblock') : t('detail.block')}</button>
          {holder !== undefined && (
            <button type="button" className="lt-move" data-to="release" title={t('detail.releaseTitle', { id: holder })} onClick={() => { void store.move(task.id, 'todo') }}>{t('detail.release')}</button>
          )}
        </div>
      )}
    </div>
  )
}

/** Timeline plus the comment composer. */
export function InspectorTimeline({
  timeline,
  taskId,
  store,
  t,
  jump,
  comment,
  setComment,
}: {
  timeline: readonly TimelineRow[]
  taskId: string
  store: BoardStore
  t: Translate
  jump: (sessionId: string) => void
  comment: string
  setComment: (next: string) => void
}) {
  const submit = (): void => {
    void store.comment(taskId, comment).then(ok => { if (ok) setComment('') })
  }
  return (
    <div className="lt-section">
      <h4>{t('detail.timeline')}{timeline.length > 0 && <span className="lt-counter">{timeline.length}</span>}</h4>
      {timeline.length === 0
        ? <div className="lt-empty-small">{t('detail.timelineEmpty')}</div>
        : (
            <div className="lt-timeline">
              {timeline.map(row => (
                <div key={row.kind === 'comment' ? `c-${row.comment.id}` : `e-${row.execution.id}`} className="lt-timeline-row" data-kind={row.kind}>
                  {row.kind === 'comment' ? <CommentBubble comment={row.comment} t={t} /> : <ExecutionLine execution={row.execution} onJump={jump} t={t} />}
                </div>
              ))}
            </div>
          )}
      <div className="lt-comment-box">
        <textarea
          className="lt-comment-input"
          value={comment}
          placeholder={t('detail.commentPlaceholder')}
          aria-label={t('detail.commentPlaceholder')}
          onChange={event => { setComment(event.target.value) }}
          onKeyDown={event => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && comment.trim() !== '') submit()
          }}
        />
        <button type="button" className="lt-send" disabled={comment.trim() === ''} onClick={submit}>{t('detail.commentSend')}</button>
      </div>
    </div>
  )
}

/** Destructive actions at the bottom of the drawer. */
export function InspectorDangerZone({ task, store, t, confirmPurge, setConfirmPurge }: {
  task: TaskDetailResponse['task']
  store: BoardStore
  t: Translate
  confirmPurge: boolean
  setConfirmPurge: (next: boolean) => void
}) {
  return (
    <div className="lt-danger-zone">
      {task.trashedAt === undefined
        ? <ActionButton tone="danger" onClick={() => { void store.remove(task.id, false) }}>{t('detail.delete')}</ActionButton>
        : confirmPurge
          ? (
              <span className="lt-inline-confirm">
                <span>{t('detail.purgeConfirm')}</span>
                <ActionButton tone="danger" onClick={() => { void store.remove(task.id, true); setConfirmPurge(false) }}>{t('detail.purgeGo')}</ActionButton>
                <ActionButton onClick={() => { setConfirmPurge(false) }}>{t('common.cancel')}</ActionButton>
              </span>
            )
          : <ActionButton tone="danger" onClick={() => { setConfirmPurge(true) }}>{t('detail.purge')}</ActionButton>}
    </div>
  )
}
