/**
 * Teamwork UI primitives: low-level building blocks shared by the panel views.
 *
 * Styles come from `UI_CSS` (`dsh-atw-*` classes), injected by the host as `<style data-plugin>`.
 *
 * @module dsh-magica-teamwork/client/ui/primitives
 */
import { useEffect, type CSSProperties, type ReactNode } from 'react'

/** Common props. */
export interface BaseProps {
  className?: string
  style?: CSSProperties
  children?: ReactNode
}

/** 1) Button. */
export function Button(props: {
  children: ReactNode
  onClick?: () => void
  variant?: 'default' | 'primary'
  disabled?: boolean
  title?: string
  className?: string
}): ReactNode {
  return (
    <button
      type="button"
      className={`dsh-atw-button ${props.className ?? ''}`.trim()}
      data-variant={props.variant ?? 'default'}
      disabled={props.disabled}
      title={props.title}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
}

/** 2) Badge. */
export function Badge(props: { children: ReactNode; tone?: 'neutral' | 'urgent' | 'warn' | 'ok' }): ReactNode {
  return (
    <span className="dsh-atw-badge" data-tone={props.tone ?? 'neutral'}>
      {props.children}
    </span>
  )
}

/** 3) Avatar (first letter). */
export function Avatar(props: { name: string; size?: number }): ReactNode {
  const initial = props.name.trim().slice(0, 1).toUpperCase() || '?'
  return (
    <span className="dsh-atw-avatar" style={{ width: props.size ?? 20, height: props.size ?? 20 }} title={props.name}>
      {initial}
    </span>
  )
}

/** 4) Input. */
export function Input(props: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  onEnter?: () => void
  disabled?: boolean
  autoFocus?: boolean
}): ReactNode {
  return (
    <input
      className="dsh-atw-input"
      value={props.value}
      placeholder={props.placeholder}
      disabled={props.disabled}
      autoFocus={props.autoFocus}
      onChange={event => { props.onChange(event.target.value) }}
      onKeyDown={event => { if (event.key === 'Enter') props.onEnter?.() }}
    />
  )
}

/** 5) Empty state. */
export function Empty(props: { text: string; action?: ReactNode }): ReactNode {
  return (
    <div className="dsh-atw-empty">
      <div>{props.text}</div>
      {props.action}
    </div>
  )
}

/** 6) Spinner. */
export function Spinner(): ReactNode {
  return <span className="dsh-atw-spinner" role="status" aria-label="loading" />
}

/** 7) Tabs. */
export function Tabs<T extends string>(props: {
  items: readonly { key: T; label: string }[]
  active: T
  onChange: (key: T) => void
}): ReactNode {
  return (
    <div className="dsh-atw-tabs" role="tablist">
      {props.items.map(item => (
        <button
          key={item.key}
          type="button"
          role="tab"
          className="dsh-atw-tab"
          data-active={item.key === props.active ? '1' : '0'}
          aria-selected={item.key === props.active}
          onClick={() => { props.onChange(item.key) }}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

/** 8) Modal (Esc closes it; the footer renders only when provided). */
export function Modal(props: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  width?: string
}): ReactNode {
  useEffect(() => {
    if (!props.open) return undefined
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') props.onClose() }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [props.open, props.onClose])
  if (!props.open) return null
  return (
    <div className="dsh-atw-modal-mask" onClick={props.onClose} role="presentation">
      <div
        className="dsh-atw-modal"
        style={props.width === undefined ? undefined : { width: props.width }}
        onClick={event => { event.stopPropagation() }}
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
      >
        <h3 style={{ marginTop: 0 }}>{props.title}</h3>
        {props.children}
        {props.footer === undefined ? null : <div style={{ marginTop: 12, display: 'flex', gap: 8, justifyContent: 'flex-end' }}>{props.footer}</div>}
      </div>
    </div>
  )
}
