/**
 * Teamwork project panel (four pages): My projects / My issues / My devices / Projects.
 *
 * All data goes through the host's same-origin teamwork panel BFF; the browser never touches any token.
 * All copy is injected by the host through `t()`.
 *
 * @module dsh-magica-teamwork/client/pages/teamwork
 */
import { Toast } from '@deepseek-ai/dsh-client-ui-primitives'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'

import { TeamworkDeviceBrowser } from './teamwork-panel/device-browser.tsx'
import {
  TeamworkCreateDeviceDialog,
  TeamworkCreateProjectDialog,
  TeamworkDuplicateMemberDialog,
  TeamworkRemoveDeviceDialog,
  TeamworkRemoveMemberDialog,
} from './teamwork-panel/dialogs.tsx'
import {
  addTeamworkProjectMember,
  createTeamworkDevice,
  createTeamworkProject,
  deleteTeamworkDevice,
  deleteTeamworkProject,
  fetchTeamworkProject,
  fetchTeamworkProjectMembers,
  removeTeamworkProjectMember,
  transferTeamworkProjectOwner,
  updateTeamworkProject,
} from './teamwork-panel/api.ts'
import { TeamworkIssueBrowser } from './teamwork-panel/issue-browser.tsx'
import { TeamworkIssueDrawer } from './teamwork-panel/issue-drawer.tsx'
import { TeamworkPagination } from './teamwork-panel/pagination.tsx'
import { TeamworkPanelHeader } from './teamwork-panel/panel-header.tsx'
import { TeamworkProjectBrowser } from './teamwork-panel/project-browser.tsx'
import { TeamworkProjectDrawer } from './teamwork-panel/project-drawer.tsx'
import { useTeamworkIssueDetail } from './teamwork-panel/use-teamwork-issue-detail.ts'
import { useTeamworkMemberSearch } from './teamwork-panel/use-teamwork-member-search.ts'
import { useTeamworkPanelData } from './teamwork-panel/use-teamwork-panel-data.ts'
import type {
  TeamworkDevice,
  TeamworkMemberCandidate,
  TeamworkMemberRole,
  TeamworkPanelPage,
  TeamworkPanelProps,
  TeamworkProject,
  TeamworkProjectMember,
  TeamworkProjectSort,
} from './teamwork-panel/types.ts'

export type {
  TeamworkComment,
  TeamworkDevice,
  TeamworkIssueDetail,
  TeamworkIssueRow,
  TeamworkMemberCandidate,
  TeamworkMemberChoice,
  TeamworkMemberRole,
  TeamworkPageData,
  TeamworkPanelPage,
  TeamworkPanelProps,
  TeamworkPanelTranslator,
  TeamworkProject,
  TeamworkProjectMember,
  TeamworkProjectSort,
} from './teamwork-panel/types.ts'

const PROJECT_PAGE_SIZE = 12
const ISSUE_PAGE_SIZE = 20

export function TeamworkPanel(props: TeamworkPanelProps): ReactNode {
  const t = props.t
  const lang = props.lang ?? 'zh'
  const base = props.apiBase ?? '/api/teamwork/panel'
  const [internalPage, setInternalPage] = useState<TeamworkPanelPage>('my-projects')
  const page = props.activePage ?? internalPage
  const setPage = (next: TeamworkPanelPage): void => {
    setInternalPage(next)
    props.onPageChange?.(next)
  }

  const [toastText, setToastText] = useState<{ id: number; text: string } | undefined>(undefined)
  const notify = useCallback((text: string): void => {
    setToastText({ id: Date.now(), text })
  }, [])

  const [keyword, setKeyword] = useState('')
  const [projectSort, setProjectSort] = useState<TeamworkProjectSort>('updated')
  const [issueStatus, setIssueStatus] = useState('')
  const [pageNum, setPageNum] = useState(1)
  const pageSize = page === 'my-issues' ? ISSUE_PAGE_SIZE : PROJECT_PAGE_SIZE
  const { data, pageInfo, role, accountId, reload: load } = useTeamworkPanelData(base, {
    page,
    pageNum,
    pageSize,
    keyword,
    projectSort,
    issueStatus,
  }, notify)

  const [duplicateTarget, setDuplicateTarget] = useState<TeamworkProjectMember | undefined>(undefined)
  const [removeTarget, setRemoveTarget] = useState<TeamworkProjectMember | undefined>(undefined)
  const [removeDeviceTarget, setRemoveDeviceTarget] = useState<TeamworkDevice | undefined>(undefined)
  const [sortOpen, setSortOpen] = useState(false)
  const [issueStatusOpen, setIssueStatusOpen] = useState(false)
  const [deviceStatus, setDeviceStatus] = useState('')
  const [deviceStatusOpen, setDeviceStatusOpen] = useState(false)
  const [detail, setDetail] = useState<TeamworkProject | undefined>(undefined)
  const [members, setMembers] = useState<TeamworkProjectMember[]>([])
  const [memberQuery, setMemberQuery] = useState('')
  const [memberPicked, setMemberPicked] = useState<{ accountId: string; displayName: string | null } | undefined>(undefined)
  const [memberRole, setMemberRole] = useState<TeamworkMemberRole>('member')
  const [memberRoleOpen, setMemberRoleOpen] = useState(false)
  const [memberRoleMenuFor, setMemberRoleMenuFor] = useState<string | undefined>(undefined)
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editError, setEditError] = useState<string | undefined>(undefined)
  const [createOpen, setCreateOpen] = useState(false)
  const [createName, setCreateName] = useState('')
  const [createDescription, setCreateDescription] = useState('')
  const [createError, setCreateError] = useState<string | undefined>(undefined)
  const [createPrivate, setCreatePrivate] = useState(false)
  const [createPrivateLocked, setCreatePrivateLocked] = useState(false)
  const [deviceOpen, setDeviceOpen] = useState(false)
  const [deviceHost, setDeviceHost] = useState('')
  const [devicePort, setDevicePort] = useState('')
  const [deviceOs, setDeviceOs] = useState('')
  const [deviceError, setDeviceError] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)

  const memberSearch = useTeamworkMemberSearch({
    apiBase: base,
    page,
    project: detail,
    query: memberQuery,
    picked: memberPicked,
  })

  const {
    issueDetail,
    issueComments,
    issueCommentDraft,
    issueCommentBusy,
    setIssueCommentDraft,
    closeIssueDetail,
    openIssue,
    sendIssueComment,
  } = useTeamworkIssueDetail(base, props.describeComment, notify)

  const openDetail = async (project: TeamworkProject): Promise<void> => {
    setDetail(project)
    setMembers([])
    setMemberQuery('')
    memberSearch.reset()
    setMemberPicked(undefined)
    setMemberRole('member')
    setEditName(project.name)
    setEditDescription(project.description ?? '')
    setEditError(undefined)
    try {
      setMembers(await fetchTeamworkProjectMembers(base, project.id))
    } catch { /* detail still usable */ }
  }

  const canChoosePrivate = role === 'administrator' || role === 'leader'

  const openCreate = (): void => {
    const forcedPrivate = !canChoosePrivate
    setCreateError(undefined)
    setCreatePrivate(forcedPrivate)
    setCreatePrivateLocked(forcedPrivate)
    setCreateOpen(true)
  }

  const createProject = async (): Promise<void> => {
    if (createName.trim() === '') {
      setCreateError(t('teamwork.panel.project.nameRequired'))
      return
    }
    setCreateError(undefined)
    setBusy(true)
    try {
      await createTeamworkProject(base, {
        name: createName.trim(),
        ...(createDescription.trim() === '' ? {} : { description: createDescription.trim() }),
        ...(createPrivate ? { visibility: 'private' as const } : {}),
      })
      setCreateOpen(false)
      setCreateName('')
      setCreateDescription('')
      setCreatePrivate(false)
      setCreateError(undefined)
      await load()
    } catch (cause) {
      setCreateError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const removeProject = async (project: TeamworkProject): Promise<void> => {
    if (!window.confirm(t('teamwork.panel.project.deleteConfirm', { name: project.name }))) return
    setBusy(true)
    try {
      await deleteTeamworkProject(base, project.id)
      setDetail(undefined)
      await load()
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const upsertMember = async (target: string, nextRole: TeamworkMemberRole): Promise<void> => {
    if (detail === undefined) return
    setBusy(true)
    try {
      await addTeamworkProjectMember(base, detail.id, target, nextRole)
      setMembers(await fetchTeamworkProjectMembers(base, detail.id))
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const addMember = async (): Promise<void> => {
    if (memberPicked === undefined) return
    const existing = members.find(member => member.accountId === memberPicked.accountId)
    if (existing !== undefined) {
      if (existing.role === 'owner') {
        notify(t('teamwork.panel.member.ownerImmutable'))
        return
      }
      setDuplicateTarget(existing)
      return
    }
    await upsertMember(memberPicked.accountId, memberRole)
    setMemberQuery('')
    setMemberPicked(undefined)
    setMemberRole('member')
  }

  const transferOwner = async (target: TeamworkProjectMember): Promise<void> => {
    if (detail === undefined) return
    if (!window.confirm(t('teamwork.panel.member.transferConfirm', { name: target.displayName ?? target.accountId }))) return
    setBusy(true)
    try {
      await transferTeamworkProjectOwner(base, detail.id, target.accountId)
      const [updated, nextMembers] = await Promise.all([
        fetchTeamworkProject(base, detail.id),
        fetchTeamworkProjectMembers(base, detail.id),
      ])
      setDetail(updated)
      setMembers(nextMembers)
      await load()
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const saveProject = async (): Promise<void> => {
    if (detail === undefined) return
    if (editName.trim() === '') {
      setEditError(t('teamwork.panel.project.nameRequired'))
      return
    }
    setBusy(true)
    setEditError(undefined)
    try {
      const updated = await updateTeamworkProject(base, detail.id, {
        name: editName.trim(),
        description: editDescription.trim() === '' ? null : editDescription.trim(),
      })
      setDetail(updated)
      await load()
    } catch (cause) {
      setEditError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const removeMember = async (member: TeamworkProjectMember): Promise<void> => {
    if (detail === undefined) return
    setBusy(true)
    try {
      await removeTeamworkProjectMember(base, detail.id, member.accountId)
      setMembers(await fetchTeamworkProjectMembers(base, detail.id))
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const createDevice = async (): Promise<void> => {
    const host = deviceHost.trim()
    const port = Number(devicePort.trim())
    if (host === '') {
      setDeviceError(t('teamwork.panel.device.hostRequired'))
      return
    }
    if (devicePort.trim() === '' || !Number.isInteger(port) || port < 1 || port > 65535) {
      setDeviceError(t('teamwork.panel.device.portInvalid'))
      return
    }
    setDeviceError(undefined)
    setBusy(true)
    try {
      await createTeamworkDevice(base, {
        host,
        port,
        ...(deviceOs.trim() === '' ? {} : { os: deviceOs.trim() }),
      })
      setDeviceOpen(false)
      setDeviceHost('')
      setDevicePort('')
      setDeviceOs('')
      await load()
    } catch (cause) {
      setDeviceError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const removeDevice = async (device: TeamworkDevice): Promise<void> => {
    setBusy(true)
    try {
      await deleteTeamworkDevice(base, device.id)
      await load()
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(pageInfo.total / Math.max(1, pageInfo.pageSize)))
  useEffect(() => {
    if (pageNum > totalPages) setPageNum(totalPages)
  }, [pageNum, totalPages])

  const projectItems = page === 'my-projects' ? data.myProjects : data.projects
  const issueItems = data.issues

  const deviceItems = useMemo(() => data.devices.filter(item => {
    const search = keyword.trim().toLowerCase()
    const matchesSearch = search === '' || `${item.host}:${String(item.port)}`.toLowerCase().includes(search)
    return matchesSearch && (deviceStatus === '' || item.status === deviceStatus)
  }), [data.devices, keyword, deviceStatus])

  const privateMemberCapReached = detail !== undefined
    && detail.visibility === 'private'
    && Math.max(members.length, detail.memberCount) >= 5
  const selfMember = detail === undefined || accountId === undefined
    ? undefined
    : members.find(member => member.accountId === accountId)
  const canManageMembers = page === 'projects' && detail !== undefined && (
    role === 'administrator'
    || role === 'leader'
    || detail.owner === accountId
    || selfMember?.role === 'owner'
    || selfMember?.role === 'manager'
  )
  const canEditProject = page === 'projects' && detail !== undefined && (
    role === 'administrator'
    || detail.owner === accountId
  )
  const canGrantManager = page === 'projects' && (
    role === 'administrator'
    || role === 'leader'
    || detail?.owner === accountId
    || selfMember?.role === 'owner'
  )
  const canTransferOwner = page === 'projects' && detail !== undefined && (
    role === 'administrator' || detail.owner === accountId
  )

  const handleMemberQueryChange = (value: string): void => {
    setMemberQuery(value)
    setMemberPicked(undefined)
  }

  const handleMemberPick = (candidate: TeamworkMemberCandidate): void => {
    setMemberPicked({ accountId: candidate.accountId, displayName: candidate.displayName })
    setMemberQuery('')
    memberSearch.reset()
  }

  return (
    <div className="dsh-atw-root dsh-atw-page" style={{ minHeight: 0 }}>
      {props.hideHeader === true ? null : (
        <TeamworkPanelHeader
          t={t}
          role={role}
          page={page}
          hideTabs={props.hideTabs === true}
          onSelectPage={key => { setPage(key); setKeyword(''); setPageNum(1) }}
        />
      )}

      <div className="dsh-atw-content">
        {page === 'my-projects' || page === 'projects' ? (
          <>
            <TeamworkProjectBrowser
              t={t}
              page={page}
              projects={projectItems}
              keyword={keyword}
              onKeywordChange={value => { setKeyword(value); setPageNum(1) }}
              sort={projectSort}
              sortOpen={sortOpen}
              onSortOpenChange={setSortOpen}
              onSortChange={sort => { setProjectSort(sort); setSortOpen(false); setPageNum(1) }}
              onCreate={openCreate}
              onOpen={project => { void openDetail(project) }}
            />
            <TeamworkPagination t={t} pageInfo={pageInfo} onPageChange={setPageNum} />
          </>
        ) : null}

        {page === 'my-issues' ? (
          <>
            <TeamworkIssueBrowser
              t={t}
              issues={issueItems}
              keyword={keyword}
              onKeywordChange={value => { setKeyword(value); setPageNum(1) }}
              status={issueStatus}
              statusOpen={issueStatusOpen}
              onStatusOpenChange={setIssueStatusOpen}
              onStatusChange={status => { setIssueStatus(status); setIssueStatusOpen(false); setPageNum(1) }}
              onOpen={issue => { void openIssue(issue) }}
            />
            <TeamworkPagination t={t} pageInfo={pageInfo} onPageChange={setPageNum} />
          </>
        ) : null}

        {page === 'my-devices' ? (
          <TeamworkDeviceBrowser
            t={t}
            lang={lang}
            devices={deviceItems}
            keyword={keyword}
            onKeywordChange={setKeyword}
            status={deviceStatus}
            statusOpen={deviceStatusOpen}
            onStatusOpenChange={setDeviceStatusOpen}
            onStatusChange={status => { setDeviceStatus(status); setDeviceStatusOpen(false) }}
            onCreate={() => { setDeviceError(undefined); setDeviceOpen(true) }}
            onRemove={setRemoveDeviceTarget}
            busy={busy}
          />
        ) : null}

      </div>

      {detail !== undefined ? (
        <div className="dsh-atw-drawer-backdrop" onClick={() => { setDetail(undefined) }} />
      ) : null}
      {detail !== undefined ? (
        <TeamworkProjectDrawer
          t={t}
          lang={lang}
          detail={detail}
          members={members}
          canManageMembers={canManageMembers}
          canGrantManager={canGrantManager}
          canTransferOwner={canTransferOwner}
          busy={busy}
          privateMemberCapReached={privateMemberCapReached}
          memberQuery={memberQuery}
          onMemberQueryChange={handleMemberQueryChange}
          memberResults={memberSearch.results}
          memberSearching={memberSearch.searching}
          memberSearchError={memberSearch.error}
          memberPicked={memberPicked}
          onMemberPick={handleMemberPick}
          onMemberPickClear={() => { setMemberPicked(undefined) }}
          memberRole={memberRole}
          onMemberRoleChange={setMemberRole}
          memberRoleOpen={memberRoleOpen}
          onMemberRoleOpenChange={setMemberRoleOpen}
          memberRoleMenuFor={memberRoleMenuFor}
          onMemberRoleMenuForChange={setMemberRoleMenuFor}
          onTransferOwner={member => { void transferOwner(member) }}
          onUpsertMember={(accountId, role) => { void upsertMember(accountId, role) }}
          onRemoveMember={member => { setRemoveTarget(member) }}
          onAddMember={() => { void addMember() }}
          editName={editName}
          editDescription={editDescription}
          editError={editError}
          canEditProject={canEditProject}
          onEditNameChange={setEditName}
          onEditDescriptionChange={setEditDescription}
          onSave={() => { void saveProject() }}
          onRemove={() => { void removeProject(detail) }}
          onClose={() => { setDetail(undefined) }}
        />
      ) : null}

      <TeamworkRemoveDeviceDialog
        open={removeDeviceTarget !== undefined}
        t={t}
        busy={busy}
        onCancel={() => { setRemoveDeviceTarget(undefined) }}
        onConfirm={() => {
          const target = removeDeviceTarget
          setRemoveDeviceTarget(undefined)
          if (target !== undefined) void removeDevice(target)
        }}
      />

      <TeamworkRemoveMemberDialog
        open={removeTarget !== undefined}
        t={t}
        name={removeTarget?.displayName ?? removeTarget?.accountId ?? ''}
        busy={busy}
        onCancel={() => { setRemoveTarget(undefined) }}
        onConfirm={() => {
          const target = removeTarget
          setRemoveTarget(undefined)
          if (target !== undefined) void removeMember(target)
        }}
      />

      <TeamworkDuplicateMemberDialog
        open={duplicateTarget !== undefined}
        t={t}
        name={duplicateTarget?.displayName ?? duplicateTarget?.accountId ?? ''}
        roleLabel={memberRole === 'manager' ? t('teamwork.panel.member.roleManager') : t('teamwork.panel.member.roleMember')}
        busy={busy}
        onCancel={() => { setDuplicateTarget(undefined) }}
        onConfirm={() => {
          const target = duplicateTarget
          setDuplicateTarget(undefined)
          if (target !== undefined) {
            void upsertMember(target.accountId, memberRole).then(() => {
              setMemberPicked(undefined)
              setMemberQuery('')
              setMemberRole('member')
            })
          }
        }}
      />

      {issueDetail !== undefined ? (
        <div className="dsh-atw-drawer-backdrop" onClick={closeIssueDetail} />
      ) : null}
      {issueDetail !== undefined ? (
        <TeamworkIssueDrawer
          t={t}
          lang={lang}
          issueDetail={issueDetail}
          issueComments={issueComments}
          issueCommentDraft={issueCommentDraft}
          issueCommentBusy={issueCommentBusy}
          describeComment={props.describeComment}
          onDraftChange={setIssueCommentDraft}
          onClose={closeIssueDetail}
          onSendComment={() => { void sendIssueComment() }}
        />
      ) : null}

      <TeamworkCreateDeviceDialog
        open={deviceOpen}
        t={t}
        busy={busy}
        host={deviceHost}
        port={devicePort}
        os={deviceOs}
        error={deviceError}
        onHostChange={setDeviceHost}
        onPortChange={setDevicePort}
        onOsChange={setDeviceOs}
        onClose={() => { setDeviceOpen(false) }}
        onConfirm={() => { void createDevice() }}
      />

      <TeamworkCreateProjectDialog
        open={createOpen}
        t={t}
        busy={busy}
        name={createName}
        description={createDescription}
        isPrivate={createPrivate}
        isPrivateLocked={createPrivateLocked}
        error={createError}
        onNameChange={setCreateName}
        onDescriptionChange={setCreateDescription}
        onPrivateChange={setCreatePrivate}
        onClose={() => { setCreateOpen(false) }}
        onConfirm={() => { void createProject() }}
      />

      {toastText === undefined ? null : (
        <Toast
          key={toastText.id}
          text={toastText.text}
          holdMs={Math.min(6000, 2600 + toastText.text.length * 60)}
          onDone={() => { setToastText(undefined) }}
        />
      )}
    </div>
  )
}
