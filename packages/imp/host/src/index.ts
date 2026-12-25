import { applyAssistant, type ImpConfig } from './apply.ts'

export const name = '@meiyukichan/dsh-magica-imp'
export const inject = ['magicaCastboard', 'magicaCastboardHost', 'magicaTeamwork', 'magicaEventLog', 'magicaAgentExecutors', 'tools'] as const

export function apply(ctx: Parameters<typeof applyAssistant>[0], config: ImpConfig = {}): void {
  applyAssistant(ctx, config)
}
