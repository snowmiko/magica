import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ROUTER_HANDOFF_XML,
  ROUTER_STEPS_XML,
  routerPreparationXml,
} from '../src/context/router-context.ts'

const files = {
  workspacesCustom: 'C:/tmp/custom_workspaces.json',
  strategyCustom: 'C:/tmp/custom_strategy.json',
  tasksDir: 'C:/tmp/tasks',
  workspaceIndex: 'C:/tmp/index.md',
  portraitDir: 'C:/tmp/portraits',
}

test('router prompt keeps historical examples from overriding the current issue intent', () => {
  const preparation = routerPreparationXml(files)

  assert.match(preparation, /ONLY to calibrate typical granularity and division of labor/)
  assert.match(preparation, /DO NOT read or reuse their reference\.proposal/)
  assert.match(preparation, /Never choose examples by matching the current issue's title/)
  assert.match(preparation, /Never carry over an example's task-specific instructions/)
  assert.match(preparation, /When the title and detail appear to conflict, treat the detail as authoritative/)
  assert.match(ROUTER_STEPS_XML, /must not import task-specific instructions from historical examples/)
  assert.match(ROUTER_STEPS_XML, /When the title and detail suggest different behavior, write reference\.proposal from the detail/)
  assert.match(ROUTER_HANDOFF_XML, /approval, refusal, execution, waiting, stop, or finish decision/)
})
