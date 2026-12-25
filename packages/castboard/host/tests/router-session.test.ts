import test from 'node:test'
import assert from 'node:assert/strict'

import type { IssueRouterState } from '../src/model.ts'
import { IssueRouterService } from '../src/pipeline/router.ts'

async function acquire(
  state: IssueRouterState,
  guideVersion: string,
): Promise<{ openedWith: string | undefined; patches: IssueRouterState[]; state: IssueRouterState }> {
  const patches: IssueRouterState[] = []
  let openedWith: string | undefined = 'not-called'
  const service = new IssueRouterService({
    issues: {
      router: () => ({ ...state }),
      saveRouter: async (patch: IssueRouterState) => {
        Object.assign(state, patch)
        patches.push(patch)
      },
    } as never,
    openSession: async (sessionId) => {
      openedWith = sessionId
      return {
        id: 'new-session',
        resumed: false,
        run: async () => ({ kind: 'done' }) as never,
        dispose: async () => {},
      } as never
    },
    guideVersion,
    log: () => {},
  })
  try {
    await (service as unknown as { acquireSession(): Promise<unknown> }).acquireSession()
    return { openedWith, patches, state }
  } finally {
    await service.dispose()
  }
}

test('router drops the resident session when the guide version changes', async () => {
  const result = await acquire({ sessionId: 'old-session', guideVersion: 'old-guide' }, 'new-guide')
  assert.equal(result.openedWith, undefined, 'the old session id must not be resumed')
  assert.ok(result.patches.some(patch => patch.sessionId === ''))
  assert.equal(result.state.guideVersion, 'new-guide')
})

test('router drops a legacy session recorded before guideVersion existed', async () => {
  const result = await acquire({ sessionId: 'legacy-session' }, 'new-guide')
  assert.equal(result.openedWith, undefined, 'a legacy session must be replaced')
  assert.ok(result.patches.some(patch => patch.sessionId === ''))
  assert.equal(result.state.guideVersion, 'new-guide')
})
