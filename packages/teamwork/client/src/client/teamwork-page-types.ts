import type { TeamworkClientService } from '../types.ts'

export type TeamworkPageTranslate = (key: string, params?: Record<string, string | number>) => string
export type TeamworkPageResolveText = (text: string | Readonly<Record<string, string>>) => string

export interface TeamworkClientPageProps {
  t: TeamworkPageTranslate
  resolveText: TeamworkPageResolveText
  service: TeamworkClientService
}
