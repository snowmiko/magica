import type { TeamworkTabLabel } from '../types.ts'

export type TeamworkTabLabelTranslate = (key: string, params?: Record<string, string | number>) => string

/** Resolve a teamwork tab label using the same three i18n paths as the tab bar. */
export function resolveTeamworkTabLabel(
  label: TeamworkTabLabel,
  t: TeamworkTabLabelTranslate,
  resolveText: (text: string | Readonly<Record<string, string>>) => string,
): string {
  if (typeof label === 'function') return label()
  if (typeof label === 'object' && label !== null && 'key' in label && typeof label['key'] === 'string') {
    const keyLabel = label as { key: string; params?: Record<string, string | number> }
    return t(keyLabel.key, keyLabel.params)
  }
  return resolveText(label as string | Readonly<Record<string, string>>)
}
