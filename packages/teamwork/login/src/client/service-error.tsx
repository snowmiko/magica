/**
 * Data-plane error dialog: explains why DSH Teamwork is unreachable and offers an
 * in-place retry (the host re-probes on every request).
 *
 * @module dsh-magica-teamwork-login/client/service-error
 */
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'

import type { LoginLabelKey } from './labels.ts'

type Translate = (key: LoginLabelKey | string, params?: Record<string, string | number>) => string

const codeStyle = {
  fontFamily: 'var(--ds-font-family-code, var(--dsh-font-family-code-default, monospace))',
  fontSize: 12,
  lineHeight: 1.55,
  color: 'var(--dsw-alias-label-primary)',
} as const

const exampleStyle = {
  margin: 0,
  padding: '8px 10px',
  borderRadius: 'var(--dsw-radius-md, 8px)',
  border: '0.5px solid var(--dsw-alias-border-l2)',
  background: 'var(--dsw-alias-bg-layer-1)',
  ...codeStyle,
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-all',
} as const

export interface ServiceErrorModalProps {
  open: boolean
  reason: string
  configPath?: string
  busy: boolean
  t: Translate
  onRetry: () => void
  onClose: () => void
}

export function ServiceErrorModal(props: ServiceErrorModalProps): ReactNode {
  return (
    <Modal
      open={props.open}
      onClose={props.onClose}
      title={props.t('serviceErrorTitle')}
      closeLabel={props.t('serviceErrorClose')}
      className="tw-service-error"
      footer={(
        <>
          <Button variant="outline" onClick={props.onClose} disabled={props.busy}>
            {props.t('serviceErrorClose')}
          </Button>
          <Button variant="primary" autoFocus onClick={props.onRetry} disabled={props.busy}>
            {props.busy ? props.t('serviceErrorRetrying') : props.t('serviceErrorRetry')}
          </Button>
        </>
      )}
    >
      <div style={{ display: 'grid', gap: 12, width: '100%', lineHeight: 1.6 }}>
        <div style={{
          display: 'grid',
          gap: 4,
          padding: '10px 12px',
          border: '0.5px solid var(--dsw-alias-border-l2)',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: 'var(--dsw-alias-bg-layer-1)',
        }}>
          <span style={{ color: 'var(--dsw-alias-label-tertiary)', fontSize: 12 }}>{props.t('serviceErrorReason')}</span>
          <span style={{ color: 'var(--dsw-alias-state-error)', fontSize: 13 }}>{props.reason}</span>
        </div>
        {props.configPath === undefined ? null : (
          <div style={{ display: 'grid', gap: 4 }}>
            <span style={{ color: 'var(--dsw-alias-label-tertiary)', fontSize: 12 }}>{props.t('serviceErrorConfig')}</span>
            <code style={{ ...codeStyle, wordBreak: 'break-all' }}>{props.configPath}</code>
          </div>
        )}
        <div style={{ display: 'grid', gap: 6 }}>
          <span style={{ color: 'var(--dsw-alias-label-tertiary)', fontSize: 12 }}>{props.t('serviceErrorFix')}</span>
          <pre style={exampleStyle}>{'"domain": "127.0.0.1:3939"'}</pre>
          <pre style={exampleStyle}>{'"domain": "team.example.com"'}</pre>
        </div>
        <p style={{ margin: 0, color: 'var(--dsw-alias-label-tertiary)', fontSize: 12 }}>
          {props.t('serviceErrorRestart')}
        </p>
      </div>
    </Modal>
  )
}
