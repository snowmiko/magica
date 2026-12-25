import { Button, Checkbox, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'

import type { TeamworkPanelTranslator } from './types.ts'

const DIALOG_MESSAGE_STYLE = {
  fontSize: 13,
  lineHeight: 1.6,
  color: 'var(--dsw-alias-label-secondary)',
} as const

const DIALOG_FORM_STYLE = {
  display: 'grid',
  gap: 12,
} as const

const DIALOG_LABEL_STYLE = {
  display: 'grid',
  gap: 5,
  fontSize: 12,
  color: 'var(--dsw-alias-label-secondary)',
} as const

const REQUIRED_MARK_STYLE = { color: 'var(--dsw-alias-state-error-primary)' } as const

interface TeamworkConfirmDialogProps {
  open: boolean
  t: TeamworkPanelTranslator
  title: string
  message: ReactNode
  confirmLabel: string
  busy: boolean
  danger?: boolean
  onCancel: () => void
  onConfirm: () => void
}

function TeamworkConfirmDialog(props: TeamworkConfirmDialogProps): ReactNode {
  return (
    <Modal
      open={props.open}
      onClose={props.onCancel}
      title={props.title}
      closeLabel={props.t('teamwork.panel.common.close')}
      footer={(
        <>
          <Button variant="outline" onClick={props.onCancel}>{props.t('teamwork.panel.common.cancel')}</Button>
          <Button
            variant={props.danger === true ? 'outline' : 'primary'}
            className={props.danger === true ? 'dsh-atw-danger' : undefined}
            disabled={props.busy}
            onClick={props.onConfirm}
          >{props.confirmLabel}</Button>
        </>
      )}
    >
      <div style={DIALOG_MESSAGE_STYLE}>{props.message}</div>
    </Modal>
  )
}

export interface TeamworkRemoveDeviceDialogProps {
  open: boolean
  t: TeamworkPanelTranslator
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}

export function TeamworkRemoveDeviceDialog(props: TeamworkRemoveDeviceDialogProps): ReactNode {
  return (
    <TeamworkConfirmDialog
      open={props.open}
      t={props.t}
      title={props.t('teamwork.panel.device.deleteTitle')}
      message={props.t('teamwork.panel.device.deleteConfirm')}
      confirmLabel={props.t('teamwork.panel.device.remove')}
      busy={props.busy}
      danger
      onCancel={props.onCancel}
      onConfirm={props.onConfirm}
    />
  )
}

export interface TeamworkRemoveMemberDialogProps {
  open: boolean
  t: TeamworkPanelTranslator
  name: string
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}

export function TeamworkRemoveMemberDialog(props: TeamworkRemoveMemberDialogProps): ReactNode {
  return (
    <TeamworkConfirmDialog
      open={props.open}
      t={props.t}
      title={props.t('teamwork.panel.member.deleteTitle')}
      message={props.t('teamwork.panel.member.deleteConfirm', { name: props.name })}
      confirmLabel={props.t('teamwork.panel.member.delete')}
      busy={props.busy}
      danger
      onCancel={props.onCancel}
      onConfirm={props.onConfirm}
    />
  )
}

export interface TeamworkDuplicateMemberDialogProps {
  open: boolean
  t: TeamworkPanelTranslator
  name: string
  roleLabel: string
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}

export function TeamworkDuplicateMemberDialog(props: TeamworkDuplicateMemberDialogProps): ReactNode {
  return (
    <TeamworkConfirmDialog
      open={props.open}
      t={props.t}
      title={props.t('teamwork.panel.member.alreadyExistsTitle')}
      message={props.t('teamwork.panel.member.alreadyExists', { name: props.name, role: props.roleLabel })}
      confirmLabel={props.t('teamwork.panel.member.updateRole')}
      busy={props.busy}
      onCancel={props.onCancel}
      onConfirm={props.onConfirm}
    />
  )
}

export interface TeamworkCreateProjectDialogProps {
  open: boolean
  t: TeamworkPanelTranslator
  busy: boolean
  name: string
  description: string
  isPrivate: boolean
  isPrivateLocked: boolean
  error: string | undefined
  onNameChange: (value: string) => void
  onDescriptionChange: (value: string) => void
  onPrivateChange: (value: boolean) => void
  onClose: () => void
  onConfirm: () => void
}

export function TeamworkCreateProjectDialog(props: TeamworkCreateProjectDialogProps): ReactNode {
  return (
    <Modal
      open={props.open}
      onClose={props.onClose}
      title={props.t('teamwork.panel.project.create')}
      closeLabel={props.t('teamwork.panel.common.close')}
      footer={(
        <>
          <Button variant="outline" onClick={props.onClose}>{props.t('teamwork.panel.common.cancel')}</Button>
          <Button variant="primary" onClick={props.onConfirm} disabled={props.busy}>{props.t('teamwork.panel.project.createSubmit')}</Button>
        </>
      )}
    >
      <div style={DIALOG_FORM_STYLE}>
        <label style={DIALOG_LABEL_STYLE}>
          <span>{props.t('teamwork.panel.project.name')} <span aria-hidden="true" style={REQUIRED_MARK_STYLE}>*</span></span>
          <Input value={props.name} aria-required="true" onChange={event => { props.onNameChange(event.target.value) }} />
        </label>
        <label style={DIALOG_LABEL_STYLE}>
          {props.t('teamwork.panel.project.description')}
          <Input value={props.description} onChange={event => { props.onDescriptionChange(event.target.value) }} />
        </label>
        <Checkbox
          checked={props.isPrivate}
          onChange={props.onPrivateChange}
          label={props.t('teamwork.panel.project.private')}
          disabled={props.isPrivateLocked}
        />
        {props.isPrivateLocked ? (
          <div style={{ color: 'var(--dsw-alias-label-tertiary)', fontSize: 12 }}>{props.t('teamwork.panel.project.privateLocked')}</div>
        ) : null}
        {props.error === undefined ? null : (
          <div role="alert" style={{ color: 'var(--dsw-alias-state-error-primary)', fontSize: 12 }}>{props.error}</div>
        )}
      </div>
    </Modal>
  )
}

export interface TeamworkCreateDeviceDialogProps {
  open: boolean
  t: TeamworkPanelTranslator
  busy: boolean
  host: string
  port: string
  os: string
  error: string | undefined
  onHostChange: (value: string) => void
  onPortChange: (value: string) => void
  onOsChange: (value: string) => void
  onClose: () => void
  onConfirm: () => void
}

export function TeamworkCreateDeviceDialog(props: TeamworkCreateDeviceDialogProps): ReactNode {
  return (
    <Modal
      open={props.open}
      onClose={props.onClose}
      title={props.t('teamwork.panel.device.create')}
      closeLabel={props.t('teamwork.panel.common.close')}
      footer={(
        <>
          <Button variant="outline" onClick={props.onClose}>{props.t('teamwork.panel.common.cancel')}</Button>
          <Button variant="primary" onClick={props.onConfirm} disabled={props.busy}>{props.t('teamwork.panel.device.createSubmit')}</Button>
        </>
      )}
    >
      <div style={DIALOG_FORM_STYLE}>
        <label style={DIALOG_LABEL_STYLE}>
          <span>{props.t('teamwork.panel.device.host')} <span aria-hidden="true" style={REQUIRED_MARK_STYLE}>*</span></span>
          <Input value={props.host} placeholder="127.0.0.1" aria-required="true" onChange={event => { props.onHostChange(event.target.value) }} />
        </label>
        <label style={DIALOG_LABEL_STYLE}>
          <span>{props.t('teamwork.panel.device.port')} <span aria-hidden="true" style={REQUIRED_MARK_STYLE}>*</span></span>
          <Input value={props.port} placeholder="3080" aria-required="true" onChange={event => { props.onPortChange(event.target.value) }} />
        </label>
        <label style={DIALOG_LABEL_STYLE}>
          {props.t('teamwork.panel.device.os')}
          <Input value={props.os} placeholder="windows / darwin / linux" onChange={event => { props.onOsChange(event.target.value) }} />
        </label>
        {props.error === undefined ? null : (
          <div role="alert" style={{ color: 'var(--dsw-alias-state-error-primary)', fontSize: 12 }}>{props.error}</div>
        )}
      </div>
    </Modal>
  )
}
