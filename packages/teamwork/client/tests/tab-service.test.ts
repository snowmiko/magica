import test from 'node:test'
import assert from 'node:assert/strict'

import { TEAMWORK_LABEL_TABLES, teamworkLabelOf, teamworkTransitionLabel } from '../src/client/labels.ts'
import { createTeamworkClientService } from '../src/client/tab-service.ts'
import { resolveTeamworkTabLabel } from '../src/client/tab-label.ts'
import { teamworkPanelEn } from '../src/client/panel-labels.en.ts'
import { teamworkPanelZh } from '../src/client/panel-labels.zh.ts'

test('teamwork-client tab registry orders, unregisters and notifies subscribers', () => {
  const service = createTeamworkClientService()
  let notifications = 0
  const off = service.subscribe(() => { notifications++ })

  const disposeB = service.registerTab({ id: 'b', order: 20, label: 'B', component: () => null })
  service.registerTab({ id: 'a', order: 10, label: 'A', component: () => null })
  service.registerTab({ id: 'c', label: 'C', component: () => null })
  assert.deepEqual(service.listTabs().map(tab => tab.id), ['a', 'b', 'c'])
  assert.equal(notifications, 3)

  disposeB()
  assert.deepEqual(service.listTabs().map(tab => tab.id), ['a', 'c'])
  assert.equal(notifications, 4)
  assert.throws(() => service.registerTab({ id: 'a', label: 'dup', component: () => null }), /already registered/)
  off()
})

test('teamwork-client tab labels resolve keys, LocalizedText and translation functions', () => {
  const t = (key: string, params?: Record<string, string | number>): string =>
    key === 'teamwork.panel.sample' ? `translated:${params?.['name'] ?? ''}` : key
  const resolveText = (text: string | Readonly<Record<string, string>>): string =>
    typeof text === 'string' ? text : (text['zh'] ?? text['en'] ?? '')

  assert.equal(resolveTeamworkTabLabel({ key: 'teamwork.panel.sample', params: { name: 'a' } }, t, resolveText), 'translated:a')
  assert.equal(resolveTeamworkTabLabel({ zh: '我的插件', en: 'My Plugin' }, t, resolveText), '我的插件')
  assert.equal(resolveTeamworkTabLabel(() => 'function label', t, resolveText), 'function label')
  assert.equal(resolveTeamworkTabLabel('plain', t, resolveText), 'plain')
})

test('teamwork-client built-in dictionaries are parallel and include the four page labels', () => {
  assert.deepEqual(Object.keys(teamworkPanelEn).sort(), Object.keys(teamworkPanelZh).sort())
  for (const key of [
    'teamwork.panel.title',
    'teamwork.panel.page.my-projects',
    'teamwork.panel.page.my-issues',
    'teamwork.panel.page.my-devices',
    'teamwork.panel.page.projects',
    'teamwork.panel.entry.label',
  ]) {
    assert.equal(typeof teamworkPanelZh[key as keyof typeof teamworkPanelZh], 'string', `zh missing ${key}`)
    assert.equal(typeof teamworkPanelEn[key as keyof typeof teamworkPanelEn], 'string', `en missing ${key}`)
  }
})

test('teamwork label tables keep lookups and wildcard transitions', () => {
  assert.equal(teamworkLabelOf('column', 'in_progress', 'zh'), '进行中')
  assert.equal(teamworkLabelOf('column', 'missing-key', 'en'), 'missing-key')
  assert.equal(TEAMWORK_LABEL_TABLES.status.todo?.en, 'To do')
  assert.equal(teamworkTransitionLabel('in_review', 'done', 'en'), 'Accept')
  assert.equal(teamworkTransitionLabel('todo', 'archived', 'zh'), '归档')
})
