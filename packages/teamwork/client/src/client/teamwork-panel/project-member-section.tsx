import { Button, IconChevronDownOutlineRegular, IconCloseOutlineRegular, Input, Menu, Pill } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'
import { formatTeamworkTime } from './model.ts'
import type {
  TeamworkMemberCandidate,
  TeamworkMemberChoice,
  TeamworkMemberRole,
  TeamworkPanelTranslator,
  TeamworkProjectMember,
} from './types.ts'

export interface TeamworkProjectMemberSectionProps {
  t: TeamworkPanelTranslator
  lang: 'zh' | 'en'
  members: readonly TeamworkProjectMember[]
  canManageMembers: boolean
  canGrantManager: boolean
  canTransferOwner: boolean
  busy: boolean
  privateMemberCapReached: boolean
  memberQuery: string
  onMemberQueryChange: (value: string) => void
  memberResults: readonly TeamworkMemberCandidate[]
  memberSearching: boolean
  memberSearchError: string | undefined
  memberPicked: TeamworkMemberChoice | undefined
  onMemberPick: (candidate: TeamworkMemberCandidate) => void
  onMemberPickClear: () => void
  memberRole: TeamworkMemberRole
  onMemberRoleChange: (role: TeamworkMemberRole) => void
  memberRoleOpen: boolean
  onMemberRoleOpenChange: (open: boolean) => void
  memberRoleMenuFor: string | undefined
  onMemberRoleMenuForChange: (accountId: string | undefined) => void
  onTransferOwner: (member: TeamworkProjectMember) => void
  onUpsertMember: (accountId: string, role: TeamworkMemberRole) => void
  onRemoveMember: (member: TeamworkProjectMember) => void
  onAddMember: () => void
}

export function TeamworkProjectMemberSection(props: TeamworkProjectMemberSectionProps): ReactNode {
  const t = props.t
  return (
    <section className="dsh-atw-drawer-section">
      <h3 className="dsh-atw-members-title">
        {t('teamwork.panel.project.membersTitle')}
        <span>{t('teamwork.panel.project.members', { count: props.members.length })}</span>
      </h3>
      <div className="dsh-atw-member-table-wrap">
        <table className="dsh-atw-member-table">
          <thead>
            <tr>
              <th>{t('teamwork.panel.member.accountId')}</th>
              <th>{t('teamwork.panel.member.displayName')}</th>
              <th>{t('teamwork.panel.member.role')}</th>
              <th>{t('teamwork.panel.member.joined')}</th>
              <th>{t('teamwork.panel.member.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {props.members.map(member => (
              <tr key={member.id}>
                <td className="dsh-atw-member-id">{member.accountId}</td>
                <td>{member.displayName ?? '—'}</td>
                <td>
                  {props.canGrantManager && member.role !== 'owner' ? (
                    <Menu
                      open={props.memberRoleMenuFor === member.accountId}
                      onClose={() => { props.onMemberRoleMenuForChange(undefined) }}
                      selectedId={member.role}
                      portal
                      onSelect={role => {
                        props.onMemberRoleMenuForChange(undefined)
                        if (role === 'owner') props.onTransferOwner(member)
                        else if (role === 'member' || role === 'manager') props.onUpsertMember(member.accountId, role)
                      }}
                      items={[
                        ...(props.canTransferOwner ? [{ id: 'owner', label: t('teamwork.panel.member.roleOwner') }] : []),
                        { id: 'manager', label: t('teamwork.panel.member.roleManager') },
                        { id: 'member', label: t('teamwork.panel.member.roleMember') },
                      ]}
                      anchor={(
                        <Pill
                          className="dsh-atw-role-pill"
                          aria-haspopup="menu"
                          onClick={() => { props.onMemberRoleMenuForChange(member.accountId) }}
                        >
                          {member.role === 'manager' ? t('teamwork.panel.member.roleManager') : t('teamwork.panel.member.roleMember')}
                          <IconChevronDownOutlineRegular size={12} />
                        </Pill>
                      )}
                    />
                  ) : <Pill className="dsh-atw-role-pill">{member.role === 'owner' ? t('teamwork.panel.member.roleOwner') : member.role}</Pill>}
                </td>
                <td>{formatTeamworkTime(member.joinedAt, props.lang)}</td>
                <td>
                  {props.canManageMembers && member.role !== 'owner' ? (
                    <Button variant="outline" size="sm" className="dsh-atw-danger" style={{ height: 24 }} disabled={props.busy} onClick={() => { props.onRemoveMember(member) }}>
                      {t('teamwork.panel.member.delete')}
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {props.canManageMembers ? (
        <div className="dsh-atw-member-add">
          {props.memberPicked === undefined ? (
            <div className="dsh-atw-combo">
              <Input
                value={props.memberQuery}
                placeholder={t('teamwork.panel.member.search')}
                disabled={props.privateMemberCapReached}
                className="dsh-atw-compact-input"
                onChange={event => {
                  props.onMemberQueryChange(event.target.value)
                }}
                style={{ width: '100%' }}
              />
              {props.memberQuery.trim() !== '' ? (
                <div className="dsh-atw-combo-list" role="listbox">
                  {props.memberSearching ? (
                    <div className="dsh-atw-combo-empty">{t('teamwork.panel.member.searching')}</div>
                  ) : null}
                  {props.memberSearchError === undefined ? null : (
                    <div className="dsh-atw-combo-empty dsh-atw-combo-error">{props.memberSearchError}</div>
                  )}
                  {!props.memberSearching && props.memberSearchError === undefined && props.memberResults.length === 0 ? (
                    <div className="dsh-atw-combo-empty">{t('teamwork.panel.member.noResults')}</div>
                  ) : null}
                  {props.memberResults.map(option => (
                    <button
                      key={option.accountId}
                      type="button"
                      className="dsh-atw-combo-option"
                      role="option"
                      onClick={() => { props.onMemberPick(option) }}
                    >
                      <span>{option.displayName ?? option.accountId}</span>
                      <span className="dsh-atw-combo-id">{option.accountId}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="dsh-atw-picked">
              <span>{props.memberPicked.displayName ?? props.memberPicked.accountId}</span>
              <Button variant="ghost" size="sm" aria-label={t('teamwork.panel.common.cancel')} onClick={props.onMemberPickClear}>
                <IconCloseOutlineRegular size={14} />
              </Button>
            </div>
          )}
          {props.canGrantManager ? (
            <Menu
              open={props.memberRoleOpen}
              onClose={() => { props.onMemberRoleOpenChange(false) }}
              selectedId={props.memberRole}
              portal
              onSelect={role => {
                props.onMemberRoleOpenChange(false)
                if (role === 'member' || role === 'manager') props.onMemberRoleChange(role)
              }}
              items={[
                { id: 'member', label: t('teamwork.panel.member.roleMember') },
                { id: 'manager', label: t('teamwork.panel.member.roleManager') },
              ]}
              anchor={(
                <Button variant="outline" size="sm" style={{ height: 28 }} onClick={() => { props.onMemberRoleOpenChange(true) }}>
                  {props.memberRole === 'manager' ? t('teamwork.panel.member.roleManager') : t('teamwork.panel.member.roleMember')}
                  <IconChevronDownOutlineRegular size={14} />
                </Button>
              )}
            />
          ) : null}
          <Button
            variant="outline"
            size="sm"
            style={{ height: 28 }}
            disabled={props.busy || props.privateMemberCapReached || props.memberPicked === undefined}
            onClick={props.onAddMember}
          >{t('teamwork.panel.member.add')}</Button>
        </div>
      ) : null}
      {props.privateMemberCapReached ? (
        <div className="dsh-atw-hint">{t('teamwork.panel.member.limit')}</div>
      ) : null}
    </section>
  )
}
