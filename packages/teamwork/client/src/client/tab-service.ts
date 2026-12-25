import type { TeamworkClientService, TeamworkTabDefinition } from '../types.ts'

/** Create the client-side tab registry. Built-in and third-party tabs use the same methods. */
export function createTeamworkClientService(): TeamworkClientService {
  const tabs = new Map<string, TeamworkTabDefinition>()
  const listeners = new Set<() => void>()
  let snapshot: readonly TeamworkTabDefinition[] = []

  const publish = (): void => {
    const next = [...tabs.values()].sort((left, right) => {
      const order = (left.order ?? 1000) - (right.order ?? 1000)
      return order !== 0 ? order : left.id.localeCompare(right.id)
    })
    snapshot = next
    for (const listener of [...listeners]) listener()
  }

  return {
    registerTab(tab) {
      if (tab.id.trim() === '') throw new Error('teamwork tab id must not be empty')
      if (tabs.has(tab.id)) throw new Error(`teamwork tab already registered: ${tab.id}`)
      tabs.set(tab.id, tab)
      publish()
      let disposed = false
      return () => {
        if (disposed) return
        disposed = true
        if (tabs.get(tab.id) === tab) {
          tabs.delete(tab.id)
          publish()
        }
      }
    },
    listTabs() {
      return snapshot
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
