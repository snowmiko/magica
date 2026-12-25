import { useCallback, useEffect, useState } from 'react'

import { searchTeamworkProjectAccounts } from './api.ts'
import type {
  TeamworkMemberCandidate,
  TeamworkMemberChoice,
  TeamworkPanelPage,
  TeamworkProject,
} from './types.ts'

export interface TeamworkMemberSearchState {
  results: readonly TeamworkMemberCandidate[]
  searching: boolean
  error: string | undefined
  reset: () => void
}

export function useTeamworkMemberSearch(options: {
  apiBase: string
  page: TeamworkPanelPage
  project: TeamworkProject | undefined
  query: string
  picked: TeamworkMemberChoice | undefined
}): TeamworkMemberSearchState {
  const [results, setResults] = useState<readonly TeamworkMemberCandidate[]>([])
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const reset = useCallback((): void => {
    setResults([])
    setSearching(false)
    setError(undefined)
  }, [])

  useEffect(() => {
    if (options.project === undefined || options.page !== 'projects') return
    const keyword = options.query.trim()
    if (keyword === '' || options.picked !== undefined) {
      reset()
      return
    }
    const projectId = options.project.id
    setSearching(true)
    setError(undefined)
    const timer = setTimeout(() => {
      void searchTeamworkProjectAccounts(options.apiBase, projectId, keyword).then(rows => {
        setResults(rows)
        setSearching(false)
      }).catch((cause: unknown) => {
        setResults([])
        setSearching(false)
        setError(cause instanceof Error ? cause.message : String(cause))
      })
    }, 250)
    return () => { clearTimeout(timer) }
  }, [options.apiBase, options.page, options.picked, options.project, options.query, reset])

  return { results, searching, error, reset }
}
