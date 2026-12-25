import { Button, IconCloseOutlineRegular, Input, Pill } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'
import { formatTeamworkTime } from './model.ts'
import { TeamworkProjectMemberSection, type TeamworkProjectMemberSectionProps } from './project-member-section.tsx'
import type { TeamworkProject } from './types.ts'

export interface TeamworkProjectDrawerProps extends TeamworkProjectMemberSectionProps {
  detail: TeamworkProject
  editName: string
  editDescription: string
  editError: string | undefined
  canEditProject: boolean
  onEditNameChange: (value: string) => void
  onEditDescriptionChange: (value: string) => void
  onSave: () => void
  onRemove: () => void
  onClose: () => void
}

export function TeamworkProjectDrawer(props: TeamworkProjectDrawerProps): ReactNode {
  const t = props.t
  return (
    <aside
      className="dsh-atw-drawer"
      role="dialog"
      aria-modal="true"
      aria-label={props.detail.name}
    >
      <header className="dsh-atw-drawer-head">
        <div className="dsh-atw-drawer-title">
          <h2>{props.detail.name}</h2>
          <Pill className="dsh-atw-role-pill">
            {props.detail.visibility === 'private' ? t('teamwork.panel.project.private') : t('teamwork.panel.project.public')}
          </Pill>
        </div>
        {props.canEditProject ? (
          <Button variant="primary" size="sm" style={{ height: 28 }} disabled={props.busy} onClick={props.onSave}>{t('teamwork.panel.project.save')}</Button>
        ) : null}
        {props.canEditProject ? (
          <Button variant="outline" size="sm" className="dsh-atw-danger" style={{ height: 28 }} disabled={props.busy} onClick={props.onRemove}>{t('teamwork.panel.project.delete')}</Button>
        ) : null}
        <Button variant="ghost" size="sm" aria-label={t('teamwork.panel.common.close')} onClick={props.onClose}>
          <IconCloseOutlineRegular size={16} />
        </Button>
      </header>

      <div className="dsh-atw-drawer-body">
        <section className="dsh-atw-drawer-section">
          <h3>{t('teamwork.panel.project.overview')}</h3>
          <div className="dsh-atw-kv"><span>{t('teamwork.panel.project.owner')}</span><b>{props.detail.owner ?? '—'}</b></div>
          <div className="dsh-atw-kv"><span>{t('teamwork.panel.project.visibility')}</span><b>{props.detail.visibility === 'private' ? t('teamwork.panel.project.private') : t('teamwork.panel.project.public')}</b></div>
          <div className="dsh-atw-kv"><span>{t('teamwork.panel.project.membersTitle')}</span><b>{t('teamwork.panel.project.members', { count: props.detail.memberCount })}</b></div>
          <div className="dsh-atw-kv"><span>{t('teamwork.panel.issue.updated')}</span><b>{formatTeamworkTime(props.detail.updatedAt, props.lang)}</b></div>
        </section>

        <section className="dsh-atw-drawer-section">
          <h3>{props.canEditProject ? t('teamwork.panel.project.editInfo') : t('teamwork.panel.project.description')}</h3>
          {props.canEditProject ? (
            <div className="dsh-atw-edit-form">
              <label>
                <span>{t('teamwork.panel.project.name')} <span aria-hidden="true" className="dsh-atw-required">*</span></span>
                <Input value={props.editName} aria-required="true" onChange={event => { props.onEditNameChange(event.target.value) }} />
              </label>
              <label>
                {t('teamwork.panel.project.description')}
                <Input value={props.editDescription} onChange={event => { props.onEditDescriptionChange(event.target.value) }} />
              </label>
              {props.editError === undefined ? null : <div role="alert" className="dsh-atw-form-error">{props.editError}</div>}
            </div>
          ) : (
            <p className="dsh-atw-drawer-text">{props.detail.description ?? t('teamwork.panel.project.noDescription')}</p>
          )}
        </section>

        <TeamworkProjectMemberSection {...props} />
      </div>
    </aside>
  )
}
