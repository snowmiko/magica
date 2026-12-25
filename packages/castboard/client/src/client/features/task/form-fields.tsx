/**
 * Shared task-form building blocks: field wrapper and choice builders.
 *
 * @module dsh-magica-castboard/client/features/task/form-fields
 */
import type { ReactNode } from 'react'

import type { Urgency } from '../../../shared/wire.ts'
import type { Choice } from '../../kit/index.ts'
import type { Translate } from '../../labels/index.ts'

/** A form field. */
export function Field({ label, required = false, full = false, children }: { label: string; required?: boolean; full?: boolean; children: ReactNode }) {
  return (
    <div className="lt-field" data-full={full ? 'true' : undefined}>
      <span className="lt-field-label">
        {label}
        {required && <i className="lt-req">*</i>}
      </span>
      {children}
    </div>
  )
}

const URGENCIES: readonly Urgency[] = ['runtime', 'direct', 'urgent', 'normal', 'relaxed']

export function urgencyChoices(t: Translate): Choice[] {
  return URGENCIES.map(value => ({
    value,
    label: t(`urgency.${value}`),
    icon: <span className="lt-dot" data-urgency={value} />,
  }))
}

export function permissionChoices(t: Translate): Choice[] {
  return [
    { value: 'read-only', label: t('form.permReadOnly') },
    { value: 'workspace-write', label: t('form.permWrite') },
    { value: 'danger-full-access', label: t('form.permFull') },
  ]
}
