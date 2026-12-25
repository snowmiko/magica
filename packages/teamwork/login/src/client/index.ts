import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { LoginGate } from './gate.tsx'
import { NS, en, zh } from './labels.ts'

export const name = '@meiyukichan/dsh-magica-teamwork-login/client'
export const inject = ['slots', 'locale'] as const

interface SlotsFace {
  inject(key: string, callback: () => (() => void)): (() => void) | void
  register(options: Record<string, unknown>, component: unknown): () => void
}
interface LocaleFace {
  register(ns: string, dictionaries: Record<string, Record<string, string>>): () => void
  bind(ns: string): (key: string, params?: Record<string, string | number>) => string
}
interface Ctx {
  slots: SlotsFace
  locale: LocaleFace
  effect(callback: () => () => void, label?: string): void
}

export function apply(ctx: Context): void {
  const client = ctx as unknown as Ctx
  const t = client.locale.bind(NS)
  client.effect(() => client.locale.register(NS, { zh, en }), 'dsh-magica-teamwork-login:locale')
  client.slots.inject('shell.overlay', () =>
    client.slots.register(
      {
        name: 'shell.overlay',
        id: 'teamwork-login',
        order: 10,
        inject: () => ({ t }),
      },
      LoginGate,
    ),
  )
}
