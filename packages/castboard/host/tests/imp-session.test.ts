import test from 'node:test'
import assert from 'node:assert/strict'

import { impTaskIdOfSession, ownedTaskOfSession } from '../src/pipeline/imp-session.ts'

test('imp assistant sessions resolve to their im issue task even without execution history', () => {
  const lookup = {
    links: {
      'im-old': { assigneeSessionId: 's', assigneeTaskId: 't-old' },
      'im-new': { assigneeSessionId: 's', assigneeTaskId: 't-new' },
      'dsh-own': { assigneeSessionId: 's', assigneeTaskId: 't-dsh' },
      'assigner-only': { assignerSessionId: 's', assigneeTaskId: 't-other' },
    },
    issueSource: (id: string) => ({
      'im-old': 'im',
      'im-new': 'im',
      'dsh-own': 'dsh',
      'assigner-only': 'im',
    } as Record<string, string>)[id],
    taskUpdatedAt: (id: string) => ({
      't-old': 10,
      't-new': 20,
      't-dsh': 30,
      't-other': 40,
    } as Record<string, number>)[id],
  }
  assert.equal(impTaskIdOfSession('s', lookup), 't-new', 'only im assignee links are eligible, newest task wins')
  assert.equal(impTaskIdOfSession('unknown', lookup), undefined)
})

test('imp lookup ignores trashed/missing tasks, empty session ids, and ordinary sessions', () => {
  const lookup = {
    links: {
      'im-missing-task': { assigneeSessionId: 'missing', assigneeTaskId: 't-missing' },
      'im-trashed': { assigneeSessionId: 'trashed', assigneeTaskId: 't-trashed' },
      'dsh-session': { assigneeSessionId: 'user', assigneeTaskId: 't-dsh' },
    },
    issueSource: (id: string) => ({
      'im-missing-task': 'im',
      'im-trashed': 'im',
      'dsh-session': 'dsh',
    } as Record<string, string>)[id],
    taskUpdatedAt: (id: string) => {
      if (id === 't-trashed') return undefined
      if (id === 't-missing') return undefined
      return 1
    },
  }
  assert.equal(impTaskIdOfSession('', lookup), undefined)
  assert.equal(impTaskIdOfSession('missing', lookup), undefined)
  assert.equal(impTaskIdOfSession('trashed', lookup), undefined)
  assert.equal(impTaskIdOfSession('user', lookup), undefined)
})

test('castboard task execution lookup stays first; imp fallback resumes the exact session', () => {
  const lookup = {
    links: { 'im-main': { assigneeSessionId: 'imp-session', assigneeTaskId: 't-imp' } },
    issueSource: (id: string) => (id === 'im-main' ? 'im' : undefined),
    taskUpdatedAt: (id: string) => (id === 't-imp' ? 1 : undefined),
  }
  const castboard = ownedTaskOfSession('castboard-session', () => 't-castboard', lookup)
  assert.deepEqual(castboard, { taskId: 't-castboard' }, 'existing castboard execution sessions are never replaced')
  const imp = ownedTaskOfSession('imp-session', () => undefined, lookup)
  assert.deepEqual(imp, { taskId: 't-imp', resumeSessionId: 'imp-session' }, 'a no-execution imp session resumes itself')
  assert.equal(ownedTaskOfSession('user-session', () => undefined, lookup), undefined)
})
