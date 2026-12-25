/**
 * Pure conversions used by the task form: model pickers, cron presets, checklist drafts
 * and attachment labels.
 *
 * @module dsh-magica-castboard/client/features/task/form-model
 */
import type { ModelCatalogView } from '../../data/index.ts'
import type { Choice } from '../../kit/index.ts'
import type { Translate } from '../../labels/index.ts'

export function serializeModel(model: string | undefined): string {
  if (model === undefined || model.trim() === '') return ''
  const cut = model.indexOf('/')
  if (cut <= 0 || cut === model.length - 1) return ''
  return JSON.stringify({ provider: model.slice(0, cut), model: model.slice(cut + 1) })
}

export function parseModel(value: string): string | undefined {
  if (value === '') return undefined
  try {
    const parsed = JSON.parse(value) as { provider?: unknown; model?: unknown }
    if (typeof parsed.provider !== 'string' || typeof parsed.model !== 'string') return undefined
    return `${parsed.provider}/${parsed.model}`
  } catch {
    return undefined
  }
}

export function modelObject(value: string): { provider: string; model: string } | undefined {
  if (value === '') return undefined
  try {
    const parsed = JSON.parse(value) as { provider?: unknown; model?: unknown }
    if (typeof parsed.provider !== 'string' || typeof parsed.model !== 'string') return undefined
    if (parsed.provider.trim() === '' || parsed.model.trim() === '') return undefined
    return { provider: parsed.provider.trim(), model: parsed.model.trim() }
  } catch {
    return undefined
  }
}

export function modelChoices(catalog: ModelCatalogView, current: string, t: Translate): Choice[] {
  const choices: Choice[] = catalog.models.map(model => ({
    value: JSON.stringify({ provider: model.provider, model: model.model }),
    label: model.name,
    group: model.groupName,
  }))
  if (current !== '' && !choices.some(choice => choice.value === current)) {
    try {
      const parsed = JSON.parse(current) as { provider?: string; model?: string }
      choices.unshift({ value: current, label: `${parsed.provider ?? ''}/${parsed.model ?? ''}`, group: t('form.modelUnavailable') })
    } catch { /* ignore malformed remembered value */ }
  }
  return choices
}

export const CRON_PRESETS = [
  { key: 'form.cronDaily', cron: '0 9 * * *' },
  { key: 'form.cronHourly', cron: '0 * * * *' },
  { key: 'form.cronEvery10', cron: '*/10 * * * *' },
  { key: 'form.cronWeekly', cron: '0 9 * * 1' },
] as const

export function itemsEmpty(rows: readonly { text: string }[]): boolean {
  return rows.every(row => row.text.trim() === '')
}

export function attachmentName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] ?? path
}

export function attachmentKind(path: string): string {
  const name = attachmentName(path)
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1) : ''
  return ext === '' ? 'FILE' : ext.toUpperCase().slice(0, 4)
}
