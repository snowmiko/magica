import { Button, IconChevronDownOutlineRegular, Input, Menu } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'

import { Empty } from '../ui/primitives.tsx'
import { formatTeamworkTime, teamworkStatusLabel } from './model.ts'
import type { TeamworkDevice, TeamworkPanelTranslator } from './types.ts'

const TEAMWORK_DEVICE_STATUSES = ['active', 'inactive'] as const

export interface TeamworkDeviceBrowserProps {
  t: TeamworkPanelTranslator
  lang: 'zh' | 'en'
  devices: readonly TeamworkDevice[]
  keyword: string
  onKeywordChange: (value: string) => void
  status: string
  statusOpen: boolean
  onStatusOpenChange: (open: boolean) => void
  onStatusChange: (status: string) => void
  onCreate: () => void
  onRemove: (device: TeamworkDevice) => void
  busy: boolean
}

export function TeamworkDeviceBrowser(props: TeamworkDeviceBrowserProps): ReactNode {
  const t = props.t
  return (
    <>
      <div className="dsh-atw-filterrow">
        <Menu
          open={props.statusOpen}
          onClose={() => { props.onStatusOpenChange(false) }}
          selectedId={props.status === '' ? 'all' : props.status}
          onSelect={id => { props.onStatusChange(id === 'all' ? '' : id) }}
          items={[
            { id: 'all', label: t('teamwork.panel.filter.all') },
            ...TEAMWORK_DEVICE_STATUSES.map(status => ({ id: status, label: teamworkStatusLabel(t, status) })),
          ]}
          anchor={(
            <Button variant="outline" size="sm" onClick={() => { props.onStatusOpenChange(!props.statusOpen) }} aria-haspopup="menu">
              {props.status === '' ? t('teamwork.panel.filter.all') : teamworkStatusLabel(t, props.status)}
              <IconChevronDownOutlineRegular size={14} />
            </Button>
          )}
        />
        <Input
          value={props.keyword}
          placeholder={t('teamwork.panel.search.devices')}
          onChange={event => { props.onKeywordChange(event.target.value) }}
          className="dsh-atw-compact-input"
          style={{ width: 200, flex: 'none' }}
        />
        <Button variant="primary" size="sm" onClick={props.onCreate}>{t('teamwork.panel.device.create')}</Button>
      </div>
      {props.devices.length === 0 ? <Empty text={t('teamwork.panel.devices.empty')} /> : (
        <div className="dsh-atw-device-table-wrap">
          <table className="dsh-atw-device-table">
            <thead>
              <tr>
                <th>{t('teamwork.panel.device.name')}</th>
                <th>{t('teamwork.panel.device.os')}</th>
                <th>{t('teamwork.panel.device.status')}</th>
                <th>{t('teamwork.panel.device.lastActive')}</th>
                <th>{t('teamwork.panel.device.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {props.devices.map(device => (
                <tr key={device.id}>
                  <td className="dsh-atw-device-host">{device.host}:{device.port}</td>
                  <td>{device.os ?? '—'}</td>
                  <td>{teamworkStatusLabel(t, device.status)}</td>
                  <td>{formatTeamworkTime(device.lastActiveAt, props.lang)}</td>
                  <td className="dsh-atw-device-actions">
                    <Button variant="outline" size="sm" className="dsh-atw-danger" style={{ height: 24 }} disabled={props.busy} onClick={() => { props.onRemove(device) }}>
                      {t('teamwork.panel.device.remove')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
