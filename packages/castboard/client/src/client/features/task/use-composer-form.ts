/**
 * State and request layer for the task composer. Everything that talks to the store
 * (catalog, acceptance strategies, issue targets, cron preview, submit) lives here so the
 * component stays presentational.
 *
 * @module dsh-magica-castboard/client/features/task/use-composer-form
 */
import { useEffect, useRef, useState } from 'react'

import type { Permission, TaskRecord, Urgency } from '../../../shared/wire.ts'
import type { AcceptanceEntry, IssueTargets, ModelCatalogView, TemplateView } from '../../data/index.ts'
import type { BoardStore } from '../../data/state/index.ts'
import { readLastModel, readLastWorkspace, saveLastModel, saveLastWorkspace } from '../../data/state/index.ts'
import type { Translate } from '../../labels/index.ts'
import { stampTime } from '../../data/derive/index.ts'
import type { AcceptanceDraft } from './acceptance-picker.tsx'
import type { ChecklistRow } from './checklist-editor.tsx'
import { itemsEmpty, modelObject, parseModel, serializeModel } from './form-model.ts'

export interface ComposerSource {
  store: BoardStore
  t: Translate
  task?: TaskRecord
  prefill?: TemplateView['spec']
}

export function useComposerForm({ store, t, task, prefill }: ComposerSource) {
  const state = store.getSnapshot()
  const editing = task !== undefined
  const [title, setTitle] = useState(task?.title ?? prefill?.title ?? '')
  const [detail, setDetail] = useState(task?.detail ?? prefill?.detail ?? '')
  const [workspaceId, setWorkspaceId] = useState(task?.workspaceId ?? prefill?.workspaceId ?? readLastWorkspace() ?? state.filters.workspaceId ?? state.workspaces[0]?.id ?? '')
  const [urgency, setUrgency] = useState<Urgency>(task?.urgency ?? (editing ? 'normal' : 'direct'))
  const [agent, setAgent] = useState<string>(task?.agent ?? 'dsh')
  const [model, setModel] = useState(() => serializeModel(task?.model ?? prefill?.model ?? (editing ? undefined : readLastModel())))
  const [catalog, setCatalog] = useState<ModelCatalogView>({ models: [] })
  const agentRow = (state.agents ?? []).find(row => (row.aliases[0] ?? row.id) === agent)
  // The executor owns its model and workspace lists; only fall back to the
  // host catalog / board registry when it does not implement them.
  const agentModels = agentRow?.models ?? []
  const effectiveCatalog: ModelCatalogView = agentModels.length === 0
    ? catalog
    : {
        models: agentModels.map(row => ({
          provider: row.provider,
          model: row.model,
          name: row.label ?? `${row.provider}/${row.model}`,
          groupName: row.provider,
        })),
      }
  const effectiveWorkspaces = (agentRow?.workspaces?.length ?? 0) === 0
    ? state.workspaces
    : agentRow!.workspaces.map(row => ({ id: row.id, path: row.path, title: row.label ?? row.path }))
  const [mode, setMode] = useState<'queue' | 'scheduled'>(task?.execution?.mode === 'scheduled' || prefill?.execution?.mode === 'scheduled' ? 'scheduled' : 'queue')
  const [cron, setCron] = useState(task?.execution?.cron ?? prefill?.execution?.cron ?? '0 9 * * *')
  const [permission, setPermission] = useState<Permission>(() => {
    const current = store.permissionPreset()
    const live = current === 'read-only' || current === 'danger-full-access' || current === 'workspace-write'
      ? current
      : undefined
    return task?.permission
      ?? (prefill?.permission === 'read-only' || prefill?.permission === 'danger-full-access' || prefill?.permission === 'workspace-write' ? prefill.permission : undefined)
      ?? live
      ?? state.settings?.defaultPermission
      ?? 'workspace-write'
  })
  const [rows, setRows] = useState<ChecklistRow[]>(
    task?.checklist !== undefined && task.checklist.length > 0
      ? task.checklist.map(item => ({
        ...(item.id === undefined ? {} : { id: item.id }),
        text: item.text,
        done: item.done,
        ...(item.checkedBy === undefined ? {} : { checkedBy: item.checkedBy }),
        ...(item.checkedAt === undefined ? {} : { checkedAt: item.checkedAt }),
        ...(item.note === undefined ? {} : { note: item.note }),
      }))
      : (prefill?.checklist ?? []).map(text => ({ text, done: false })),
  )
  const [acceptList, setAcceptList] = useState<AcceptanceDraft[]>(
    ((task?.acceptanceStrategies ?? []) as unknown as AcceptanceEntry[]).filter(entry => typeof entry === 'object' && entry !== null),
  )
  const [strategies, setStrategies] = useState<AcceptanceEntry[] | undefined>(state.acceptanceStrategies as AcceptanceEntry[] | undefined)
  const [cronCheck, setCronCheck] = useState<{ cron: string; next?: number } | undefined>(undefined)
  const [targets, setTargets] = useState<IssueTargets | undefined>(undefined)
  const [projectId, setProjectId] = useState('')
  const [assignee, setAssignee] = useState('')
  const [instance, setInstance] = useState('')
  const [attachments, setAttachments] = useState<readonly string[]>([])
  const [draftPath, setDraftPath] = useState('')
  const [busy, setBusy] = useState(false)
  const titleRef = useRef<HTMLInputElement>(null)

  useEffect(() => { titleRef.current?.focus() }, [])

  // The project list arrives asynchronously: if the default project is gone (or changed by
  // another window), fall back to the remembered / filtered / first item.
  useEffect(() => {
    if (state.workspaces.length === 0) return
    if (workspaceId !== '' && state.workspaces.some(workspace => workspace.id === workspaceId)) return
    const next = readLastWorkspace() ?? state.filters.workspaceId ?? state.workspaces[0]?.id ?? ''
    if (next !== '' && next !== workspaceId) setWorkspaceId(next)
  }, [state.workspaces, state.filters.workspaceId, workspaceId])

  useEffect(() => {
    void store.fetchModelCatalog().then(view => {
      setCatalog(view)
      if (view.defaultModel === undefined) return
      const fallback = JSON.stringify(view.defaultModel)
      setModel(current => (current === '' ? fallback : current))
    })
  }, [store])

  useEffect(() => {
    if (state.acceptanceStrategies !== undefined) {
      setStrategies(state.acceptanceStrategies as AcceptanceEntry[])
      return
    }
    let live = true
    void store.loadAcceptance().then(list => { if (live) setStrategies(list as AcceptanceEntry[]) })
    return () => { live = false }
  }, [store, state.acceptanceStrategies])

  useEffect(() => {
    if (editing) return
    let live = true
    void store.fetchTargets(projectId === '' ? undefined : projectId).then(rows => {
      if (live) setTargets(rows)
    })
    return () => { live = false }
  }, [editing, projectId, store])

  useEffect(() => {
    const self = targets?.selfAccount
    if (self === undefined || self === '') return
    setAssignee(current => (current === '' ? self : current))
  }, [targets?.selfAccount])

  useEffect(() => {
    if (editing) return
    const preferred = targets?.localInstance
    if (preferred !== undefined && preferred !== '' && targets?.instances.some(row => row.id === preferred)) {
      setInstance(current => (current === '' ? preferred : current))
      return
    }
    if (instance !== '' && targets?.instances.some(row => row.id === instance)) return
    setInstance(targets?.localInstance ?? targets?.instances[0]?.id ?? '')
  }, [editing, instance, targets?.instances, targets?.localInstance])

  useEffect(() => {
    if (mode !== 'scheduled') return
    let live = true
    const timer = setTimeout(() => {
      void store.previewCron(cron.trim()).then(next => {
        if (live) setCronCheck({ cron: cron.trim(), ...(next === undefined ? {} : { next }) })
      })
    }, 300)
    return () => { live = false; clearTimeout(timer) }
  }, [cron, mode, store])

  const checked = cronCheck !== undefined && cronCheck.cron === cron.trim()
  const cronBad = mode === 'scheduled' && checked && cronCheck.next === undefined
  const valid = title.trim() !== ''
    && workspaceId !== ''
    && detail.trim() !== ''
    && (editing || (assignee.trim() !== '' && instance !== ''))
    && !cronBad
  const runBlocked = editing && task.status === 'in_progress'

  const rowItems = (): ChecklistRow[] => rows
    .map(row => ({ ...row, text: row.text.trim() }))
    .filter(row => row.text !== '')
  const hint = !valid
    ? (title.trim() === ''
        ? t('form.needTitle')
        : workspaceId === ''
          ? t('form.needProject')
          : detail.trim() === ''
            ? t('form.needDetail')
            : !editing && assignee.trim() === ''
              ? t('dispatch.needAssignee')
              : !editing && instance === ''
                ? t('dispatch.needInstance')
                : t('form.cronBad'))
    : mode === 'scheduled' && cronCheck?.next !== undefined
      ? t('form.nextRun', { time: stampTime(cronCheck.next) })
      : editing ? t('form.saveHint') : ''

  const pickedModel = parseModel(model)

  const memberChoices = (() => {
    const choices = (targets?.members ?? []).map(row => ({ value: row.id, label: row.label }))
    if (assignee !== '' && !choices.some(choice => choice.value === assignee)) {
      choices.unshift({ value: assignee, label: assignee })
    }
    return choices
  })()

  const instanceChoices = (() => {
    const choices = (targets?.instances ?? []).map(row => ({ value: row.id, label: row.label }))
    if (instance !== '' && !choices.some(choice => choice.value === instance)) {
      choices.unshift({ value: instance, label: instance })
    }
    return choices
  })()

  const addAttachment = (): void => {
    const path = draftPath.trim()
    if (path === '') return
    setAttachments(current => (current.includes(path) ? current : [...current, path]))
    setDraftPath('')
  }

  const issueMeta = (): Record<string, unknown> | undefined => {
    const checklist = rowItems().map(item => item.text)
    const parsedModel = modelObject(model)
    const meta: Record<string, unknown> = {
      ...(mode === 'scheduled' ? { cron: cron.trim() } : {}),
      ...(checklist.length === 0 ? {} : { checklist }),
      ...(acceptList.length === 0 ? {} : { acceptanceStrategies: acceptList }),
      ...(parsedModel === undefined ? {} : { model: parsedModel }),
      agent,
    }
    return Object.keys(meta).length === 0 ? undefined : meta
  }

  const payload = () => {
    return {
      title: title.trim(),
      detail: detail.trim(),
      urgency,
      workspaceId,
      agent,
      ...(pickedModel === undefined ? {} : { model: pickedModel }),
      permission,
      execution: mode === 'scheduled' ? { mode, cron: cron.trim() } as const : { mode } as const,
      ...(acceptList.length === 0 ? {} : { acceptanceStrategies: acceptList }),
    }
  }

  const submit = (runAfter: boolean): void => {
    if (!valid || busy || (runAfter && runBlocked)) return
    setBusy(true)
    void (async () => {
      const items = rowItems()
      if (editing) {
        const ok = await store.update(task.id, {
          ...payload(),
          model: pickedModel ?? null,
          checklist: itemsEmpty(rows) ? null : items,
          acceptanceStrategies: acceptList.length === 0 ? null : acceptList,
        })
        if (ok && runAfter) await store.run(task.id)
        return
      }
      const cwd = effectiveWorkspaces.find(workspace => workspace.id === workspaceId)?.path
      const meta = issueMeta()
      const created = await store.createIssue({
        ...(projectId === '' ? {} : { projectId: Number(projectId) }),
        title: title.trim(),
        detail: detail.trim(),
        assignee: assignee.trim(),
        urgency,
        ...(instance === '' ? {} : { assigneeInstance: instance }),
        ...(cwd === undefined || cwd === '' ? {} : { cwd }),
        permission,
        ...(attachments.length === 0 ? {} : { attachments: [...attachments] }),
        ...(meta === undefined ? {} : { assignerMeta: meta }),
      })
      if (created !== undefined) {
        store.closeComposer()
        saveLastWorkspace(workspaceId)
        saveLastModel(pickedModel)
      }
    })().finally(() => { setBusy(false) })
  }

  const modelEmpty = catalog.failures !== undefined && catalog.failures.length > 0
    ? t('form.modelEmptyFailures', { providers: catalog.failures.map(failure => failure.message === '' ? failure.name : `${failure.name}: ${failure.message}`).join(', ') })
    : t('form.modelEmpty')

  return {
    state,
    editing,
    title, setTitle,
    detail, setDetail,
    workspaceId, setWorkspaceId,
    urgency, setUrgency,
    agent, setAgent,
    model, setModel,
    catalog,
    effectiveCatalog,
    effectiveWorkspaces,
    mode, setMode,
    cron, setCron,
    permission, setPermission,
    rows, setRows,
    acceptList, setAcceptList,
    strategies,
    cronCheck,
    targets,
    projectId, setProjectId,
    assignee, setAssignee,
    instance, setInstance,
    attachments, setAttachments,
    draftPath, setDraftPath,
    busy,
    titleRef,
    cronBad,
    valid,
    runBlocked,
    hint,
    memberChoices,
    instanceChoices,
    addAttachment,
    submit,
    modelEmpty,
  }
}
