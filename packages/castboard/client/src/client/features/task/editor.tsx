/**
 * Task editor: fields, execution mode, checklist, and the two submit paths.
 *
 * The form only collects fields and calls store methods; write serialization, the state
 * machine, and checklist overwrite semantics all live on the host side.
 * The model is free text (`provider/model`); empty means the host default model.
 *
 * @module dsh-magica-castboard/client/features/task/editor
 */
import { IconCloseOutlineRegular, Input, Switch } from '@deepseek-ai/dsh-client-ui-primitives'

import type { Permission, TaskRecord, Urgency } from '../../../shared/wire.ts'
import { ActionButton, Dropdown, Sheet, SlashPromptInput } from '../../kit/index.ts'
import type { BoardStore } from '../../data/state/index.ts'
import type { TemplateView } from '../../data/index.ts'
import type { Translate } from '../../labels/index.ts'
import { stampTime } from '../../data/derive/index.ts'
import { AcceptancePicker } from './acceptance-picker.tsx'
import { ChecklistEditor } from './checklist-editor.tsx'
import { Field, permissionChoices, urgencyChoices } from './form-fields.tsx'
import { CRON_PRESETS, attachmentKind, attachmentName, modelChoices } from './form-model.ts'
import { useComposerForm } from './use-composer-form.ts'

export { Field, urgencyChoices } from './form-fields.tsx'
export { attachmentKind, attachmentName } from './form-model.ts'

/** Card creation / editing form. */
export function Composer({ store, t, lang, task, prefill }: {
  store: BoardStore
  t: Translate
  lang: 'zh' | 'en'
  task?: TaskRecord
  prefill?: TemplateView['spec']
}) {
  const {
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
  } = useComposerForm({
    store,
    t,
    ...(task === undefined ? {} : { task }),
    ...(prefill === undefined ? {} : { prefill }),
  })

  return (
    <Sheet
      open
      onClose={() => { store.closeComposer() }}
      title={editing ? t('form.edit') : t('form.create')}
      {...(editing ? { hint: t('form.editSubtitle') } : {})}
      width="lg"
      footer={(
        <span className="lt-sheet-foot">
          <span className="lt-sheet-hint" data-tone={valid ? undefined : 'bad'}>{hint}</span>
          <span className="lt-sheet-buttons">
            <ActionButton onClick={() => { store.closeComposer() }}>{t('common.cancel')}</ActionButton>
            {editing && (
              <ActionButton
                disabled={!valid || runBlocked || busy}
                title={runBlocked ? t('form.runBlocked') : busy ? t('form.runBusy') : t('form.runTitle')}
                onClick={() => { submit(true) }}
              >
                {t('form.run')}
              </ActionButton>
            )}
            <ActionButton tone="primary" disabled={!valid || busy} onClick={() => { submit(false) }}>
              {editing ? t('form.save') : t('form.submitCreate')}
            </ActionButton>
          </span>
        </span>
      )}
    >
      <div className="lt-sheet-body lt-composer-grid">
        <div className="lt-composer-col lt-composer-left">
          <section className="lt-form-card">
          <Field label={t('form.title')} required full>
            <input ref={titleRef} className="lt-native" data-input="task-title" value={title} maxLength={200} placeholder={t('form.titlePlaceholder')} onChange={event => { setTitle(event.target.value) }} />
          </Field>
          <div className="lt-form-row">
            <Field label={t('form.project')} required>
              <Dropdown
                label={t('form.project')}
                dataId="workspace"
                value={workspaceId}
                choices={effectiveWorkspaces.map(workspace => ({ value: workspace.id, label: workspace.title || workspace.path }))}
                onChange={setWorkspaceId}
                emptyLabel={t('form.projectEmpty')}
              />
            </Field>
            {editing
              ? (
                <Field label={t('form.model')}>
                  <Dropdown
                    label={t('form.model')}
                    dataId="model"
                    value={model}
                    choices={modelChoices(effectiveCatalog, model, t)}
                    onChange={setModel}
                    emptyLabel={modelEmpty}
                  />
                </Field>
                )
              : (
                <Field label={t('dispatch.project')}>
                  <Dropdown
                    label={t('dispatch.project')}
                    dataId="task-issue-project"
                    value={projectId}
                    choices={[
                      { value: '', label: t('dispatch.noProject') },
                      ...(targets?.projects ?? []).map(row => ({ value: row.id, label: row.label })),
                    ]}
                    onChange={value => { setProjectId(value); setAssignee(''); setInstance('') }}
                    emptyLabel={targets === undefined ? t('form.acceptLoading') : targets.online === false ? t('dispatch.offline') : t('dispatch.emptyProjects')}
                  />
                </Field>
                )}
          </div>
          {!editing && (
            <div className="lt-form-row">
              <Field label={t('dispatch.assignee')} required>
                <Dropdown
                  label={t('dispatch.assignee')}
                  dataId="task-issue-assignee"
                  value={assignee}
                  choices={memberChoices}
                  onChange={value => { setAssignee(value); setInstance('') }}
                  emptyLabel={targets === undefined ? t('form.acceptLoading') : targets.online === false ? t('dispatch.offline') : t('dispatch.emptyMembers')}
                />
              </Field>
              <Field label={t('dispatch.instance')}>
                <Dropdown
                  label={t('dispatch.instance')}
                  dataId="task-issue-instance"
                  value={instance}
                  choices={instanceChoices}
                  onChange={setInstance}
                  emptyLabel={targets === undefined ? t('form.acceptLoading') : targets.online === false ? t('dispatch.offline') : t('dispatch.emptyInstances')}
                />
              </Field>
            </div>
          )}
          </section>
          <section className="lt-form-card lt-detail-card">
          <Field label={t('form.detail')} required full>
            <SlashPromptInput
              store={store}
              workspaceId={workspaceId}
              value={detail}
              onChange={setDetail}
              rows={6}
              maxLength={20000}
              placeholder={t('form.detailPlaceholder')}
              ariaLabel={t('form.detail')}
            />
          </Field>
          </section>
          {!editing && (
            <section className="lt-form-card lt-attachment-card">
              <div className="lt-form-card-title">{t('form.inputAttachments')} <span className="lt-form-card-hint">{t('form.inputAttachmentsHint')}</span></div>
              <div className="lt-attachments">
                {attachments.length === 0 && <span className="lt-note">{t('issue.onlineAttachEmpty')}</span>}
                {attachments.map(path => (
                  <div className="lt-attach-row" key={path}>
                    <span className="lt-attach-icon">{attachmentKind(path)}</span>
                    <span className="lt-attach-main">
                      <span className="lt-attach-name">{attachmentName(path)}</span>
                      <span className="lt-attach-path">{path}</span>
                    </span>
                    <button type="button" className="lt-attach-remove" aria-label={t('issue.onlineAttachRemove')} title={t('issue.onlineAttachRemove')} onClick={() => { setAttachments(current => current.filter(item => item !== path)) }}>
                      <IconCloseOutlineRegular size={12} />
                    </button>
                  </div>
                ))}
                <div className="lt-row">
                  <Input
                    className="lt-input"
                    value={draftPath}
                    placeholder={t('issue.onlineAttachPath')}
                    spellCheck={false}
                    onChange={event => { setDraftPath(event.target.value) }}
                    onKeyDown={event => {
                      if (event.key !== 'Enter') return
                      event.preventDefault()
                      addAttachment()
                    }}
                  />
                  <button type="button" className="lt-attach-add" disabled={draftPath.trim() === ''} onClick={addAttachment}>{t('issue.onlineAttachAdd')}</button>
                </div>
              </div>
            </section>
          )}
        </div>
        <div className="lt-composer-col lt-composer-right">
          <section className="lt-form-card lt-exec-card">
            <Field label={t(editing ? 'form.urgency' : 'form.executionMode')} full>
              <Dropdown label={t(editing ? 'form.urgency' : 'form.executionMode')} dataId="urgency" value={urgency} choices={urgencyChoices(t).filter(choice => editing || choice.value !== 'runtime')} onChange={value => { setUrgency(value as Urgency) }} />
            </Field>
            <div className="lt-exec-summary">
              <span className="lt-exec-dot" data-urgency={urgency} />
              <span className="lt-exec-hint">{t('form.executionHint')}</span>
              <span className="lt-exec-pill">{urgency}</span>
            </div>
          </section>
          <section className="lt-form-card">
            <div className="lt-form-card-title">{t('form.executionSettings')}</div>
            <Field label={t('form.agent')} full>
              <Dropdown
                label={t('form.agent')}
                dataId="agent"
                value={agent}
                choices={(state.agents ?? []).length === 0
                  ? [{ value: 'dsh', label: 'dsh' }]
                  : (state.agents ?? []).map(row => ({
                      value: row.aliases[0] ?? row.id,
                      label: row.aliases[0] ?? row.id,
                    }))}
                onChange={setAgent}
              />
            </Field>
            <Field label={t('form.permission')} full>
              <Dropdown label={t('form.permission')} dataId="permission" value={permission} choices={permissionChoices(t)} onChange={value => { setPermission(value as Permission) }} />
            </Field>
            {!editing && (
              <Field label={t('form.model')} full>
                <Dropdown
                  label={t('form.model')}
                  dataId="model"
                  value={model}
                  choices={modelChoices(catalog, model, t)}
                  onChange={setModel}
                  emptyLabel={modelEmpty}
                />
              </Field>
            )}
            <div className="lt-schedule-row">
              <Switch
                checked={mode === 'scheduled'}
                onChange={next => { setMode(next ? 'scheduled' : 'queue') }}
                label={t('form.schedule')}
                className="lt-schedule-switch"
              />
              <span className="lt-schedule-label">{t('form.schedule')}</span>
            </div>
            {mode === 'scheduled' && (
              <Field label={t('form.cron')} required full>
                <Input className={cronBad ? 'lt-input lt-input-bad' : 'lt-input'} value={cron} placeholder={t('form.cronPlaceholder')} spellCheck={false} onChange={event => { setCron(event.target.value) }} />
                <span className="lt-cron-presets">
                  {CRON_PRESETS.map(preset => (
                    <button key={preset.cron} type="button" className="lt-cron" data-on={cron.trim() === preset.cron} onClick={() => { setCron(preset.cron) }}>
                      {t(preset.key)}
                    </button>
                  ))}
                  <span className="lt-cron-next">
                    {cronCheck?.next !== undefined
                      ? t('form.cronNext', { time: stampTime(cronCheck.next) })
                      : cronCheck === undefined ? t('form.cronPending') : ''}
                  </span>
                </span>
              </Field>
            )}
          </section>
          <section className="lt-form-card">
            <div className="lt-form-card-title">{editing ? t('form.checklist') : t('form.checklistOptional')}</div>
            <ChecklistEditor rows={rows} onChange={setRows} t={t} editing={editing} />
          </section>
          <section className="lt-form-card">
            <div className="lt-form-card-title">{t('form.accept')}</div>
            <AcceptancePicker list={acceptList} onChange={setAcceptList} strategies={strategies} t={t} />
          </section>
        </div>
      </div>
    </Sheet>
  )
}

