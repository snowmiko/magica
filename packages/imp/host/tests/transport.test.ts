import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ContextRegistry } from '../src/context/registry.ts'
import { conclusionXml, permissionXml } from '../src/context/protocol-context.ts'
import { MessageRouter } from '../src/messages/router.ts'
import { SessionRegistry } from '../src/sessions/registry.ts'
import { TrackRegistry } from '../src/tracks/registry.ts'
import { tracksFile } from '../src/storage/paths.ts'

const app = {
  appId: 'app-1',
  name: 'Assistant',
  templateId: 'tpl-1',
  label: 'Assistant',
  plugin: 'lark',
  libraryDir: '/tmp/library',
  account: { bot: 'bot', owner: 'owner' },
} as never

function registry(root: string, device = '127.0.0.1:0'): TrackRegistry {
  return new TrackRegistry({
    root,
    apps: { get: () => app, setOwner: async () => undefined } as never,
    device: () => device,
    templateLabelOf: () => 'lark',
  })
}

test('track transport is required for new tracks and old tracks fall back to template label', () => {
  const root = mkdtempSync(join(tmpdir(), 'imp-transport-'))
  try {
    const created = registry(root).createTrack('app-1', { label: 'chat', transport: 'ultra' })
    assert.equal(created.transport, 'ultra')
    const reread = registry(root).getTrack('app-1', created.trackId)
    assert.equal(reread?.transport, 'ultra')

    const file = tracksFile(root)
    const stored = JSON.parse(readFileSync(file, 'utf8')) as {
      tracks: Record<string, Record<string, { transport?: string }>>
    }
    const record = stored.tracks['app-1']?.[created.trackId]
    if (record !== undefined) delete record.transport
    writeFileSync(file, JSON.stringify(stored))

    const legacy = registry(root).getTrack('app-1', created.trackId)
    assert.equal(legacy?.transport, 'lark')
    assert.throws(() => registry(root).createTrack('app-1', { label: 'x' } as never), /transport is required/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('track effective instance follows the issue-resolution source', () => {
  const root = mkdtempSync(join(tmpdir(), 'imp-instance-'))
  try {
    const fallback = registry(root, '127.0.0.1:0')
    fallback.setGateway({ ownerInstance: () => '10.0.0.2:0' } as never)
    assert.equal(fallback.effectiveInstance(), '10.0.0.2:3080')

    const configured = registry(root, '10.0.0.3:4000')
    assert.equal(configured.effectiveInstance(), '10.0.0.3:4000')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('custom context is matched and wrapped by transport only', () => {
  const contexts = new ContextRegistry()
  contexts.register({ id: 'lark-only', transport: 'lark', render: () => [{ tag: 'x', text: 'lark' }] })
  contexts.register({ id: 'ultra-only', transport: 'ultra', render: () => [{ tag: 'x', text: 'ultra' }] })
  const input = (transport: string) => ({
    app: { appId: 'app-1', name: 'Assistant', templateId: 'tpl-1', libraryDir: '/tmp/library' },
    track: { trackId: 'track-1', label: 'chat', transport },
    issueId: 'issue-1',
    now: 0,
  })
  const rendered = contexts.renderFor(input('ultra'))
  assert.equal(rendered.after.length, 1)
  assert.match(rendered.after[0]?.text ?? '', /<imp_ultra_context_ultra_only>/)
  assert.equal(rendered.after[0]?.id, 'ultra-only')
  assert.throws(() => contexts.register({ id: 'missing', render: () => [] } as never), /invalid context transport/)
})

test('message delivery and capabilities are keyed by transport without label fallback', async () => {
  const router = new MessageRouter({ apps: { get: () => undefined } as never, tracks: {} as never, maxAttachments: 1 })
  router.onResponse('lark', () => ({ ok: true, deliveredTo: 'lark-chat' }))
  router.setCapabilities?.('lark', { image: true })
  assert.equal(router.capabilitiesOf?.('lark').image, true)
  assert.deepEqual(await router.deliverTo('ultra', { text: 'hello' }), { ok: false, error: 'no-handler' })
  assert.equal((await router.deliverTo('lark', { text: 'hello' })).ok, true)
  assert.throws(() => router.onResponse('lark', () => ({ ok: true })), /already registered/)
})

test('session routes carry templateLabel and track transport', () => {
  const sessions = new SessionRegistry({
    apps: { get: () => app } as never,
    templates: { get: () => ({ label: 'lark' }) } as never,
    tracks: {
      trackOfIssue: () => ({ appId: 'app-1', track: { trackId: 'track-1', transport: 'ultra' } }),
    } as never,
  })
  sessions.rebuild({ revision: 1, links: { 'issue-1': { assigneeSessionId: 'session-1' } } })
  assert.deepEqual(sessions.resolve('session-1'), {
    sessionId: 'session-1',
    appId: 'app-1',
    trackId: 'track-1',
    issueId: 'issue-1',
    templateLabel: 'lark',
    transport: 'ultra',
  })
})

test('attachments protocol is owner plus whitelist, defaulting to owner only', () => {
  const permission = permissionXml()
  assert.match(permission, /owner or the current attachment_whitelist/)
  assert.match(permission, /without a whitelist, only the owner/)
  assert.match(conclusionXml(), /attachment_whitelist/)
})
