/**
 * Acceptance-checklist rows inside the task form.
 *
 * @module dsh-magica-castboard/client/features/task/checklist-editor
 */
import { IconCloseOutlineRegular, Input } from '@deepseek-ai/dsh-client-ui-primitives'

import type { Translate } from '../../labels/index.ts'

export interface ChecklistRow {
  id?: string
  text: string
  done: boolean
  checkedBy?: string
  checkedAt?: number
  /** Check evidence (the note submitted by the agent); preserved verbatim when editing, never dropped. */
  note?: string
}

/** Checklist editor. */
export function ChecklistEditor({ rows, onChange, t, editing }: { rows: readonly ChecklistRow[]; onChange: (rows: ChecklistRow[]) => void; t: Translate; editing: boolean }) {
  const done = rows.filter(row => row.done).length
  const update = (index: number, patch: Partial<ChecklistRow>): void => {
    onChange(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)))
  }
  return (
    <div className="lt-checklist-editor">
      {rows.map((row, index) => (
        <div className="lt-checklist-row" key={`row-${String(index)}`}>
          {editing && (
            <input
              type="checkbox"
              className="lt-check"
              checked={row.done}
              onChange={event => { update(index, { done: event.target.checked }) }}
            />
          )}
          <Input
            className="lt-input"
            value={row.text}
            maxLength={200}
            placeholder={t('form.checkItem', { n: String(index + 1) })}
            spellCheck={false}
            onChange={event => { update(index, { text: event.target.value }) }}
          />
          <button type="button" className="lt-icon-remove" title={t('form.checkRemove')} onClick={() => { onChange(rows.filter((_, at) => at !== index)) }}>
            <IconCloseOutlineRegular size={14} />
          </button>
        </div>
      ))}
      {rows.length < 30 && (
        <button type="button" className="lt-dashed" onClick={() => { onChange([...rows, { text: '', done: false }]) }}>{t('form.checkAdd')}</button>
      )}
      {rows.length > 0 && (
        <span className="lt-note">
          {editing
            ? t('form.checkHintEdit', { checked: String(done), total: String(rows.length) })
            : t('form.checkHintCreate', { n: String(rows.length) })}
        </span>
      )}
    </div>
  )
}
