/**
 * Board toolbar: title, connection state, create menu, search, filters and view switches.
 *
 * @module dsh-magica-castboard/client/features/board/board-toolbar
 */
import {
  IconArchiveOutlineRegular,
  IconChevronDownOutlineRegular,
  IconChevronLeftOutlineRegular,
  IconSettingsOutlineRegular,
  Input,
} from '@deepseek-ai/dsh-client-ui-primitives'

import type { BoardState, BoardStore } from '../../data/state/index.ts'
import type { Translate } from '../../labels/index.ts'
import { ActionButton, Dropdown, Tip } from '../../kit/index.ts'
import { URGENCY_LABEL } from '../../data/derive/index.ts'

import { useBoardMenu } from './use-board-menu.ts'

/** Top toolbar of the board. */
export function BoardToolbar({ state, store, t, lang }: {
  state: BoardState
  store: BoardStore
  t: Translate
  lang: 'zh' | 'en'
}) {
  const { menuOpen, setMenuOpen } = useBoardMenu()
  return (
    <header className="lt-bar">
      <div className="lt-title-group">
        <h2 className="lt-heading">{t('board.title')}</h2>
        {state.version !== undefined && (
          <Tip label={t('board.version')}><span className="lt-version">· v{state.version}</span></Tip>
        )}
      </div>
      {state.status !== 'ready' && (
        <Tip label={state.error ?? t(state.status === 'offline' ? 'state.offline' : 'state.loading')}>
          <span className="lt-conn" data-status={state.status}>
            <span className="lt-conn-dot" data-status={state.status} />
            {t(state.status === 'offline' ? 'state.offline' : 'state.loading')}
          </span>
        </Tip>
      )}
      {state.status === 'offline' && (
        <button type="button" className="lt-textlink" onClick={() => { void store.refresh() }}>{t('common.retry')}</button>
      )}
      <div className="lt-split-wrap">
        <span className="lt-split">
          <ActionButton tone="primary" onClick={() => { store.openComposer() }}>{t('board.new')}</ActionButton>
          <ActionButton
            tone="primary"
            className="lt-split-caret"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={t('board.newMenu')}
            tooltip={t('board.newMenu')}
            onClick={() => {
              const next = !menuOpen
              setMenuOpen(next)
              if (next) store.prepareTemplateMenu()
            }}
          >
            <IconChevronDownOutlineRegular size={12} />
          </ActionButton>
        </span>
        {menuOpen && (
          <>
            <div className="lt-menu-backdrop" onClick={() => { setMenuOpen(false) }} />
            <div className="lt-menu" role="menu">
              {state.templates.map(template => (
                <button
                  key={template.id}
                  type="button"
                  className="lt-menu-item"
                  onClick={() => {
                    setMenuOpen(false)
                    store.newFromTemplate(template.spec)
                  }}
                >
                  <Tip label={(template.spec.detail ?? template.name[lang] ?? template.name.zh).slice(0, 120)}>
                    <span>{template.name[lang] ?? template.name.zh}</span>
                  </Tip>
                </button>
              ))}
              {state.templates.length > 0 && <div className="lt-menu-sep" />}
              <button type="button" className="lt-menu-item" onClick={() => { setMenuOpen(false); store.openTemplateManager() }}>{t('board.manageTemplates')}</button>
            </div>
          </>
        )}
      </div>
      <div className="lt-flex" />
      <Input
        className="lt-input lt-search"
        value={state.search}
        placeholder={t('board.search')}
        aria-label={t('board.search')}
        spellCheck={false}
        onChange={event => { store.setSearch(event.target.value) }}
      />
      <Dropdown
        label={t('board.allProjects')}
        value={state.filters.workspaceId ?? ''}
        choices={[
          { value: '', label: t('board.allProjects') },
          ...state.workspaces.map(workspace => ({ value: workspace.id, label: workspace.title || workspace.path })),
        ]}
        onChange={value => { store.setWorkspaceFilter(value === '' ? undefined : value) }}
      />
      <Dropdown
        label={t('board.sort')}
        value={state.sortBy}
        choices={[
          { value: 'default', label: t('board.sort.default') },
          { value: 'updated', label: t('board.sort.updated') },
          { value: 'urgency', label: t('board.sort.urgency') },
          { value: 'created', label: t('board.sort.created') },
          { value: 'title', label: t('board.sort.title') },
        ]}
        onChange={value => { store.setSortBy(value as typeof state.sortBy) }}
      />
      {(['urgent', 'normal', 'relaxed'] as const).map(urgency => (
        <button
          key={urgency}
          type="button"
          className="lt-filter"
          data-urgency={urgency}
          data-on={state.filters.urgencies.includes(urgency)}
          onClick={() => { store.toggleUrgency(urgency) }}
        >
          <span className="lt-dot" data-urgency={urgency} />
          {t(URGENCY_LABEL[urgency])}
        </button>
      ))}
      <div className="lt-icon-group">
        <ActionButton
          size="sm"
          className="lt-iconbtn"
          icon={state.secondaryOpen ? <IconChevronLeftOutlineRegular /> : <IconArchiveOutlineRegular />}
          tooltip={state.secondaryOpen ? t('board.back') : t('board.otherTasks')}
          aria-label={state.secondaryOpen ? t('board.back') : t('board.otherTasks')}
          aria-pressed={state.secondaryOpen}
          onClick={() => { store.toggleSecondary() }}
        />
        <ActionButton size="sm" className="lt-iconbtn" icon={<IconSettingsOutlineRegular />} tooltip={t('board.settingsTitle')} aria-label={t('board.settings')} onClick={() => { store.openSettings() }} />
      </div>
    </header>
  )
}
