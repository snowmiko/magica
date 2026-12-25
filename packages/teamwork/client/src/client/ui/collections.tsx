/**
 * Teamwork UI collections: cards, columns, pickers, gates and transient notifications.
 *
 * @module dsh-magica-teamwork/client/ui/collections
 */
import { useState, type DragEvent, type ReactNode } from 'react'

import type { TeamworkLabelLang } from '../labels.ts'
import { Badge, Button, Empty, Input, Spinner } from './primitives.tsx'

/** 9) Card. */
export function Card(props: {
  id: string
  title: string
  meta?: ReactNode
  running?: boolean
  onClick?: () => void
  draggable?: boolean
  onDragStart?: (event: DragEvent<HTMLDivElement>) => void
}): ReactNode {
  return (
    <div
      className="dsh-atw-card"
      data-card-id={props.id}
      data-running={props.running === true ? '1' : '0'}
      draggable={props.draggable === true}
      onDragStart={props.onDragStart}
      onClick={props.onClick}
      role="button"
      tabIndex={0}
    >
      <div className="dsh-atw-card-title">{props.title}</div>
      {props.meta === undefined ? null : <div className="dsh-atw-card-meta">{props.meta}</div>}
    </div>
  )
}

/** 10) Column. */
export function Column(props: {
  status: string
  label: string
  count: number
  children: ReactNode
  onDropTask?: (taskId: string) => void
}): ReactNode {
  const [over, setOver] = useState(false)
  return (
    <div
      className="dsh-atw-column"
      data-column={props.status}
      data-drop={over ? '1' : '0'}
      onDragOver={event => { event.preventDefault(); setOver(true) }}
      onDragLeave={() => { setOver(false) }}
      onDrop={event => {
        event.preventDefault()
        setOver(false)
        const taskId = event.dataTransfer.getData('text/plain')
          || event.dataTransfer.getData('application/x-dsh-castboard-task')
          || event.dataTransfer.getData('application/x-dsh-teamwork-task')
        if (taskId !== '') props.onDropTask?.(taskId)
      }}
    >
      <div className="dsh-atw-column-head">
        <span>{props.label}</span>
        <span className="dsh-atw-count">{props.count}</span>
      </div>
      {props.children}
    </div>
  )
}

/** 11) List gate (shows a placeholder while loading; keeps the previous value during a retry). */
export function ListGate<T>(props: {
  state: { status: 'idle' | 'loading' | 'ready' | 'error'; message?: string; value?: T }
  children: (value: T) => ReactNode
  onRetry?: () => void
  emptyText?: string
  isEmpty?: (value: T) => boolean
}): ReactNode {
  const { state } = props
  if (state.status === 'loading' && state.value === undefined) return <Spinner />
  if (state.status === 'error') {
    return (
      <Empty
        text={state.message ?? '加载失败'}
        action={<Button onClick={props.onRetry}>重试</Button>}
      />
    )
  }
  if (state.value === undefined) return <Empty text={props.emptyText ?? '暂无数据'} />
  if (props.isEmpty?.(state.value) === true) return <Empty text={props.emptyText ?? '暂无数据'} />
  return <>{props.children(state.value)}</>
}

/** 12) Person picker (`search` is optional; candidates can be supplied by the host). */
export function PersonPicker(props: {
  value?: string
  candidates: readonly { id: string; name: string }[]
  onChange: (id: string | undefined) => void
  search?: (keyword: string) => void
  placeholder?: string
  lang?: TeamworkLabelLang
}): ReactNode {
  const [keyword, setKeyword] = useState('')
  return (
    <div className="dsh-atw-person" style={{ gap: 8 }}>
      <Input
        value={keyword}
        placeholder={props.placeholder ?? (props.lang === 'en' ? 'Search people' : '搜索成员')}
        onChange={value => {
          setKeyword(value)
          props.search?.(value)
        }}
      />
      <select
        className="dsh-atw-input"
        value={props.value ?? ''}
        onChange={event => { props.onChange(event.target.value === '' ? undefined : event.target.value) }}
      >
        <option value="">—</option>
        {props.candidates
          .filter(item => keyword === '' || item.name.toLowerCase().includes(keyword.toLowerCase()))
          .map(item => (
            <option key={item.id} value={item.id}>{item.name}</option>
          ))}
      </select>
    </div>
  )
}

/** 13) Project card wall. */
export function ProjectsCards(props: {
  items: readonly { id: string; name: string; description?: string; members?: number; private?: boolean }[]
  onOpen: (id: string) => void
  lang?: TeamworkLabelLang
}): ReactNode {
  if (props.items.length === 0) {
    return <Empty text={props.lang === 'en' ? 'No projects yet' : '还没有项目'} />
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
      {props.items.map(item => (
        <div key={item.id} className="dsh-atw-card" onClick={() => { props.onOpen(item.id) }} role="button" tabIndex={0}>
          <div className="dsh-atw-card-title">{item.name}</div>
          {item.description === undefined ? null : <div className="dsh-atw-card-meta">{item.description}</div>}
          <div className="dsh-atw-card-meta">
            {item.private === true ? <Badge tone="warn">{props.lang === 'en' ? 'Private' : '私有'}</Badge> : null}
            {item.members === undefined ? null : <Badge>{item.members}</Badge>}
          </div>
        </div>
      ))}
    </div>
  )
}

/** 14) Toast container (data comes from the module-level queue; the host calls `resetToasts()` on unmount). */
export function Toasts(props: { items: readonly { id: number; level: string; text: string }[]; onDismiss?: (id: number) => void }): ReactNode {
  if (props.items.length === 0) return null
  return (
    <div className="dsh-atw-toasts">
      {props.items.map(item => (
        <div
          key={item.id}
          className="dsh-atw-toast"
          data-level={item.level}
          onClick={() => { props.onDismiss?.(item.id) }}
          role="status"
        >
          {item.text}
        </div>
      ))}
    </div>
  )
}
