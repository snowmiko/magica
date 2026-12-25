import { useCallback, useEffect, useRef, useState } from 'react'

import {
  fetchMyTeamworkDevices,
  fetchMyTeamworkIssues,
  fetchMyTeamworkProjects,
  fetchTeamworkAuth,
  fetchTeamworkProjectPage,
} from './api.ts'
import type { TeamworkPageData, TeamworkPanelPage, TeamworkProjectSort } from './types.ts'

export interface TeamworkPanelQuery {
  page: TeamworkPanelPage
  pageNum: number
  pageSize: number
  keyword: string
  projectSort: TeamworkProjectSort
  issueStatus: string
}

export interface TeamworkPanelPageInfo {
  total: number
  pageNum: number
  pageSize: number
}

export interface TeamworkPanelDataState {
  data: TeamworkPageData
  pageInfo: TeamworkPanelPageInfo
  loading: boolean
  role: string | undefined
  accountId: string | undefined
  reload: () => Promise<void>
}

const DEVICE_LOAD_SIZE = 200

function createEmptyTeamworkPageData(): TeamworkPageData {
  return { projects: [], myProjects: [], issues: [], devices: [] }
}

function useDebouncedValue<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => { setSettled(value) }, delay)
    return () => { clearTimeout(timer) }
  }, [value, delay])
  return settled
}

export function useTeamworkPanelData(
  apiBase: string,
  query: TeamworkPanelQuery,
  notify: (text: string) => void,
): TeamworkPanelDataState {
  const [data, setData] = useState<TeamworkPageData>(createEmptyTeamworkPageData)
  const [pageInfo, setPageInfo] = useState<TeamworkPanelPageInfo>({
    total: 0,
    pageNum: query.pageNum,
    pageSize: query.pageSize,
  })
  const [loading, setLoading] = useState(false)
  const [role, setRole] = useState<string | undefined>(undefined)
  const [accountId, setAccountId] = useState<string | undefined>(undefined)
  const requestId = useRef(0)
  const { page, pageNum, pageSize, projectSort, issueStatus } = query
  const keyword = useDebouncedValue(query.keyword, 250)

  const reload = useCallback(async (): Promise<void> => {
    const currentRequest = ++requestId.current
    setLoading(true)
    try {
      const authPromise = fetchTeamworkAuth(apiBase).catch(() => undefined)
      let next = createEmptyTeamworkPageData()
      let total = 0
      let resultPage = pageNum
      let resultSize = pageSize

      if (page === 'my-projects') {
        const result = await fetchMyTeamworkProjects(apiBase, { pageNum, pageSize, keyword, sort: projectSort })
        next = { ...next, myProjects: result.items }
        total = result.total
        resultPage = result.pageNum
        resultSize = result.pageSize
      } else if (page === 'projects') {
        const result = await fetchTeamworkProjectPage(apiBase, { pageNum, pageSize, keyword, sort: projectSort })
        next = { ...next, projects: result.items }
        total = result.total
        resultPage = result.pageNum
        resultSize = result.pageSize
      } else if (page === 'my-issues') {
        const result = await fetchMyTeamworkIssues(apiBase, {
          pageNum,
          pageSize,
          keyword,
          ...(issueStatus === '' ? {} : { status: issueStatus }),
        })
        next = { ...next, issues: result.items }
        total = result.total
        resultPage = result.pageNum
        resultSize = result.pageSize
      } else {
        const result = await fetchMyTeamworkDevices(apiBase, { pageNum: 1, pageSize: DEVICE_LOAD_SIZE })
        next = { ...next, devices: result.items }
        total = result.total
        resultPage = 1
        resultSize = DEVICE_LOAD_SIZE
      }

      const auth = await authPromise
      if (currentRequest !== requestId.current) return
      setRole(auth?.globalRole)
      setAccountId(auth?.accountId)
      setData(next)
      setPageInfo({ total, pageNum: resultPage, pageSize: resultSize })
    } catch (cause) {
      if (currentRequest === requestId.current) {
        notify(cause instanceof Error ? cause.message : String(cause))
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false)
    }
  }, [apiBase, page, pageNum, pageSize, keyword, projectSort, issueStatus, notify])

  useEffect(() => { void reload() }, [reload])

  return { data, pageInfo, loading, role, accountId, reload }
}
