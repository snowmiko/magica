import { Button, IconChevronDownOutlineRegular, Input, Menu, Pill } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'

import { Empty } from '../ui/primitives.tsx'
import type {
  TeamworkPanelPage,
  TeamworkPanelTranslator,
  TeamworkProject,
  TeamworkProjectSort,
} from './types.ts'

export interface TeamworkProjectBrowserProps {
  t: TeamworkPanelTranslator
  page: Extract<TeamworkPanelPage, 'my-projects' | 'projects'>
  projects: readonly TeamworkProject[]
  keyword: string
  onKeywordChange: (value: string) => void
  sort: TeamworkProjectSort
  sortOpen: boolean
  onSortOpenChange: (open: boolean) => void
  onSortChange: (sort: TeamworkProjectSort) => void
  onCreate: () => void
  onOpen: (project: TeamworkProject) => void
}

export function TeamworkProjectBrowser(props: TeamworkProjectBrowserProps): ReactNode {
  const t = props.t
  return (
    <>
      <div className="dsh-atw-filterrow">
        <Menu
          open={props.sortOpen}
          onClose={() => { props.onSortOpenChange(false) }}
          selectedId={props.sort}
          onSelect={id => { props.onSortChange(id as TeamworkProjectSort) }}
          items={[
            { id: 'updated', label: t('teamwork.panel.sort.updated') },
            { id: 'name', label: t('teamwork.panel.sort.name') },
          ]}
          anchor={(
            <Button variant="outline" size="sm" onClick={() => { props.onSortOpenChange(!props.sortOpen) }} aria-haspopup="menu">
              {props.sort === 'name' ? t('teamwork.panel.sort.name') : t('teamwork.panel.sort.updated')}
              <IconChevronDownOutlineRegular size={14} />
            </Button>
          )}
        />
        <Input
          value={props.keyword}
          placeholder={t('teamwork.panel.search.projects')}
          onChange={event => { props.onKeywordChange(event.target.value) }}
          className="dsh-atw-compact-input"
          style={{ width: 200, flex: 'none' }}
        />
        {props.page === 'projects' ? (
          <Button variant="primary" size="sm" onClick={props.onCreate}>{t('teamwork.panel.project.create')}</Button>
        ) : null}
      </div>
      {props.page === 'projects' ? (
        <div className="dsh-atw-card" style={{ cursor: 'default' }}>{t('teamwork.panel.projects.hint')}</div>
      ) : null}
      {props.projects.length === 0 ? (
        <Empty text={t('teamwork.panel.projects.empty')} />
      ) : (
        <div className="dsh-atw-project-grid">
          {props.projects.map(project => (
            <div
              key={project.id}
              className="dsh-atw-project-card"
              role="button"
              tabIndex={0}
              onClick={() => { props.onOpen(project) }}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  props.onOpen(project)
                }
              }}
            >
              <div className="dsh-atw-project-card-head">
                <strong className="dsh-atw-project-card-title">{project.name}</strong>
                <Pill className="dsh-atw-role-pill">
                  {project.visibility === 'private' ? t('teamwork.panel.project.private') : t('teamwork.panel.project.public')}
                </Pill>
              </div>
              <div className="dsh-atw-project-card-desc">{project.description ?? t('teamwork.panel.project.noDescription')}</div>
              <div className="dsh-atw-project-card-meta">
                <div><span>{t('teamwork.panel.project.owner')}</span><b>{project.owner ?? '—'}</b></div>
                <div><span>{t('teamwork.panel.project.membersTitle')}</span><b>{t('teamwork.panel.project.members', { count: project.memberCount })}</b></div>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
