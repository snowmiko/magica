/**
 * Acceptance-strategy picker inside the task form.
 *
 * @module dsh-magica-castboard/client/features/task/acceptance-picker
 */
import { IconCloseOutlineRegular, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { useState } from 'react'

import type { AcceptanceEntry } from '../../data/index.ts'
import { Dropdown } from '../../kit/index.ts'
import type { Translate } from '../../labels/index.ts'

export type AcceptanceDraft = {
  id?: string
  title: string
  type: 'issue' | 'close'
  description: string
}

const MAX_ACCEPTANCE_PER_TASK = 10

export function AcceptancePicker({ list, onChange, strategies, t }: {
  list: readonly AcceptanceDraft[]
  onChange: (next: AcceptanceDraft[]) => void
  strategies: readonly AcceptanceEntry[] | undefined
  t: Translate
}) {
  const [composing, setComposing] = useState(false)
  const [draftTitle, setDraftTitle] = useState('')
  const [draftType, setDraftType] = useState<'issue' | 'close'>('close')
  const [draftDesc, setDraftDesc] = useState('')
  const known = strategies ?? []
  const typeLabel = (type: 'issue' | 'close'): string => t(type === 'issue' ? 'form.acceptTypeIssue' : 'form.acceptTypeClose')
  const canAdd = draftTitle.trim() !== '' && draftDesc.trim() !== ''

  const addFromLibrary = (): void => {
    const next = known.find(entry => !list.some(current => current.id === entry.id)) ?? known[0]
    if (next === undefined) return
    onChange([...list, next])
  }

  return (
    <div className="lt-accept">
      {list.map((entry, index) => {
        const fromLibrary = entry.id !== undefined && known.some(item => item.id === entry.id)
        return (
          <div className="lt-accept-row" key={entry.id ?? `${entry.title}-${String(index)}`}>
            {fromLibrary
              ? (
                <Dropdown
                  label={t('form.accept')}
                  dataId={`accept-${String(index)}`}
                  value={entry.id ?? ''}
                  choices={known.map(item => ({ value: item.id, label: `${item.title} · ${typeLabel(item.type)}` }))}
                  onChange={value => {
                    const picked = known.find(item => item.id === value)
                    if (picked !== undefined) onChange(list.map((row, at) => (at === index ? picked : row)))
                  }}
                />
              )
              : (
                <span className="lt-accept-inline">
                  <span>{entry.title}</span>
                  <span className="lt-note">{typeLabel(entry.type)}</span>
                </span>
              )}
            <button type="button" className="lt-icon-remove" title={t('form.acceptRemove')} onClick={() => { onChange(list.filter((_, at) => at !== index)) }}>
              <IconCloseOutlineRegular size={14} />
            </button>
          </div>
        )
      })}
      {composing && (
        <div className="lt-accept-new">
          <Input className="lt-input" value={draftTitle} placeholder={t('form.acceptNewTitle')} onChange={event => { setDraftTitle(event.target.value) }} />
          <Dropdown
            label={t('form.acceptNewTitle')}
            dataId="accept-new-type"
            value={draftType}
            choices={[{ value: 'close', label: typeLabel('close') }, { value: 'issue', label: typeLabel('issue') }]}
            onChange={value => { setDraftType(value === 'issue' ? 'issue' : 'close') }}
          />
          <textarea className="lt-textarea" rows={3} value={draftDesc} placeholder={t('form.acceptNewDesc')} onChange={event => { setDraftDesc(event.target.value) }} />
          <div className="lt-accept-actions">
            <button type="button" className="lt-dashed" disabled={!canAdd} onClick={() => {
              if (!canAdd) return
              onChange([...list, { title: draftTitle.trim(), type: draftType, description: draftDesc.trim() }])
              setDraftTitle('')
              setDraftDesc('')
              setComposing(false)
            }}>{t('form.acceptNewAdd')}</button>
            <button type="button" className="lt-dashed" onClick={() => { setComposing(false); setDraftTitle(''); setDraftDesc('') }}>{t('common.cancel')}</button>
          </div>
        </div>
      )}
      {strategies === undefined && <span className="lt-note">{t('form.acceptLoading')}</span>}
      {strategies !== undefined && known.length === 0 && list.length === 0 && <span className="lt-note">{t('form.acceptEmpty')}</span>}
      {list.length < MAX_ACCEPTANCE_PER_TASK && (
        <div className="lt-accept-actions">
          {known.length > 0 && <button type="button" className="lt-dashed" onClick={addFromLibrary}>{t('form.acceptAdd')}</button>}
          {!composing && <button type="button" className="lt-dashed" onClick={() => { setComposing(true) }}>{t('form.acceptNew')}</button>}
        </div>
      )}
      {list.length > 0 && <span className="lt-note">{t('form.acceptHint', { n: String(list.length) })}</span>}
    </div>
  )
}
