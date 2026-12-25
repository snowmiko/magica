import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'

import type { TeamworkPanelTranslator } from './types.ts'

export interface TeamworkPaginationProps {
  t: TeamworkPanelTranslator
  pageInfo: {
    total: number
    pageNum: number
    pageSize: number
  }
  onPageChange: (pageNum: number) => void
}

export function TeamworkPagination(props: TeamworkPaginationProps): ReactNode {
  const { total, pageSize } = props.pageInfo
  if (total <= 0) return null
  const pages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)))
  const pageNum = Math.min(Math.max(1, props.pageInfo.pageNum), pages)
  return (
    <nav className="dsh-atw-pagination" aria-label={props.t('teamwork.panel.pagination.label')}>
      <Button
        variant="outline"
        size="sm"
        disabled={pageNum <= 1}
        onClick={() => { props.onPageChange(pageNum - 1) }}
      >
        {props.t('teamwork.panel.pagination.prev')}
      </Button>
      <span className="dsh-atw-pagination-info">
        {props.t('teamwork.panel.pagination.page', { page: pageNum, pages })}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={pageNum >= pages}
        onClick={() => { props.onPageChange(pageNum + 1) }}
      >
        {props.t('teamwork.panel.pagination.next')}
      </Button>
      <span className="dsh-atw-pagination-total">
        {props.t('teamwork.panel.pagination.total', { total })}
      </span>
    </nav>
  )
}
