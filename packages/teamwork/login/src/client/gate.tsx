import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives'

import { ServiceErrorModal } from './service-error.tsx'

type AuthState = 'authenticated' | 'login_required' | 'anonymous'

interface AuthSnapshot {
  state: AuthState
  accountId?: string | null
  displayName?: string | null
}

type Translate = (key: string, params?: Record<string, string | number>) => string

async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: {
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const data = await response.json().catch(() => ({})) as { message?: string } & T
  if (!response.ok) throw new Error(typeof data.message === 'string' ? data.message : `HTTP ${response.status}`)
  return data
}

interface DataPlaneStatus {
  ok: boolean
  reason?: string
  configPath?: string
}

/** The castboard host owns `/data-plane`; 404 means that host is not installed in this profile. */
async function apiDataPlane(): Promise<DataPlaneStatus | undefined> {
  const response = await fetch('/api/castboard/data-plane', {
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  })
  if (response.status === 404 || response.status === 501) return undefined
  const payload = await response.json().catch(() => null) as {
    ok?: boolean
    value?: DataPlaneStatus
    error?: { message?: string }
    message?: string
  } | null
  if (response.ok && payload?.ok === true && payload.value !== undefined) return payload.value
  return {
    ok: false,
    reason: payload?.error?.message ?? payload?.message ?? `HTTP ${response.status}`,
  }
}

const labelStyle = {
  display: 'grid',
  gap: 6,
  color: 'var(--dsw-alias-label-secondary)',
  fontSize: 12,
} as const

export function LoginGate(props: { t: Translate }): ReactNode {
  const [snapshot, setSnapshot] = useState<AuthSnapshot | undefined>(undefined)
  const [supported, setSupported] = useState(true)
  const [dismissed, setDismissed] = useState(false)
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [service, setService] = useState<DataPlaneStatus | undefined>(undefined)
  const [serviceDismissed, setServiceDismissed] = useState(false)
  const [serviceBusy, setServiceBusy] = useState(false)

  useEffect(() => {
    let alive = true
    const load = async (): Promise<void> => {
      try {
        const next = await api<AuthSnapshot>('/api/teamwork/auth')
        if (!alive) return
        setSnapshot(next)
        if (next.state === 'authenticated') {
          setDismissed(true)
          return
        }
        setAccount(previous => previous === '' ? next.accountId ?? '' : previous)
      } catch (cause) {
        if (!alive) return
        if (cause instanceof Error && cause.message.startsWith('HTTP 404')) setSupported(false)
      }
    }
    void load()
    const timer = setInterval(() => { void load() }, 10_000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    if (snapshot?.state !== 'authenticated' && dismissed) {
      // A changed account/session should be promptable again.
      setDismissed(false)
    }
  }, [snapshot?.state])

  const checkService = useCallback(async (): Promise<void> => {
    try {
      const next = await apiDataPlane()
      setService(next)
      if (next === undefined || next.ok) setServiceDismissed(false)
    } catch (cause) {
      setService({ ok: false, reason: cause instanceof Error ? cause.message : String(cause) })
    }
  }, [])

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async (): Promise<void> => {
      await checkService()
      if (alive) timer = setTimeout(() => { void tick() }, 5_000)
    }
    void tick()
    return () => {
      alive = false
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [checkService])

  const retryService = async (): Promise<void> => {
    if (serviceBusy) return
    setServiceBusy(true)
    try {
      await checkService()
    } finally {
      setServiceBusy(false)
    }
  }

  const required = props.t('required')
  const close = (): void => {
    setDismissed(true)
    setError(undefined)
  }
  const submit = async (): Promise<void> => {
    if (busy) return
    if (account.trim() === '' || password === '') {
      setError(required)
      return
    }
    if (mode === 'register' && password !== confirmPassword) {
      setError(props.t('passwordMismatch'))
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      const next = await api<AuthSnapshot>(
        mode === 'register' ? '/api/teamwork/auth/register' : '/api/teamwork/auth/login',
        'POST',
        {
          accountId: account.trim(),
          password,
          ...(mode === 'register' && displayName.trim() !== '' ? { displayName: displayName.trim() } : {}),
        },
      )
      setSnapshot(next)
      setDismissed(true)
      setPassword('')
      setConfirmPassword('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const serviceFailed = service !== undefined && service.ok === false
  const displayServiceError = serviceFailed && !serviceDismissed
  const loginNeeded = supported && snapshot !== undefined && snapshot.state !== 'authenticated' && !dismissed && !serviceFailed
  if (!loginNeeded && !displayServiceError) return null
  const registering = mode === 'register'
  return (
    <>
      {loginNeeded ? (
        <Modal
          open
          onClose={close}
          title={registering ? props.t('registerTitle') : props.t('title')}
          description={registering ? props.t('registerHint') : (snapshot?.state === 'login_required' ? props.t('expired') : props.t('anonymous'))}
      closeLabel={props.t('close')}
      footer={(
        <>
          <Button variant="outline" onClick={close} disabled={busy}>{props.t('cancel')}</Button>
          <Button variant="outline" onClick={() => { setMode(registering ? 'login' : 'register'); setError(undefined) }} disabled={busy}>
            {registering ? props.t('backToLogin') : props.t('register')}
          </Button>
          <Button variant="primary" onClick={() => { void submit() }} disabled={busy}>
            {busy ? props.t(registering ? 'registering' : 'submitting') : props.t(registering ? 'registerSubmit' : 'submit')}
          </Button>
        </>
      )}
    >
      <div style={{ display: 'grid', gap: 14, minWidth: 320 }}>
        <label style={labelStyle}>
          <span>{props.t('account')}</span>
          <Input
            value={account}
            placeholder={props.t('accountHint')}
            autoComplete="username"
            data-modal-autofocus
            disabled={busy}
            onChange={event => { setAccount(event.target.value) }}
            onKeyDown={event => { if (event.key === 'Enter') void submit() }}
            style={{ width: '100%' }}
          />
        </label>
        <label style={labelStyle}>
          <span>{props.t('password')}</span>
          <Input
            type="password"
            value={password}
            placeholder={props.t('passwordHint')}
            autoComplete={registering ? 'new-password' : 'current-password'}
            disabled={busy}
            onChange={event => { setPassword(event.target.value) }}
            onKeyDown={event => { if (event.key === 'Enter') void submit() }}
            style={{ width: '100%' }}
          />
        </label>
        {registering ? (
          <>
            <label style={labelStyle}>
              <span>{props.t('confirmPassword')}</span>
              <Input
                type="password"
                value={confirmPassword}
                placeholder={props.t('confirmPasswordHint')}
                autoComplete="new-password"
                disabled={busy}
                onChange={event => { setConfirmPassword(event.target.value) }}
                onKeyDown={event => { if (event.key === 'Enter') void submit() }}
                style={{ width: '100%' }}
              />
            </label>
            <label style={labelStyle}>
              <span>{props.t('displayName')}</span>
              <Input
                value={displayName}
                placeholder={props.t('displayNameHint')}
                disabled={busy}
                onChange={event => { setDisplayName(event.target.value) }}
                onKeyDown={event => { if (event.key === 'Enter') void submit() }}
                style={{ width: '100%' }}
              />
            </label>
          </>
        ) : null}
        {error === undefined ? null : <p role="alert" style={{ margin: 0, color: 'var(--dsw-alias-state-error)', fontSize: 12 }}>{error}</p>}
      </div>
        </Modal>
      ) : null}
      {serviceFailed && service !== undefined ? (
        <ServiceErrorModal
          open={displayServiceError}
          reason={service.reason ?? props.t('serviceErrorReason')}
          {...(service.configPath === undefined ? {} : { configPath: service.configPath })}
          busy={serviceBusy}
          t={props.t}
          onRetry={() => { void retryService() }}
          onClose={() => { setServiceDismissed(true) }}
        />
      ) : null}
    </>
  )
}
