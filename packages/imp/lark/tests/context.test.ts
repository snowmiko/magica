import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  buildDmContext,
  buildGroupContext,
  buildLarkContext,
  larkContextSection,
  registerLarkContexts,
} from '../src/imp/context.ts'
import type { LarkContextChat } from '../src/imp/context.ts'
import type {
  ImpCustomContextInput,
  ImpCustomContextRegistration,
  ImpCustomContextRegistry,
} from '@meiyukichan/dsh-magica-imp-contract'

const dm: LarkContextChat = { chatId: 'oc_dm', chatType: 'p2p', label: 'lark', userId: 'ou_u', userName: 'snow' }
const group: LarkContextChat = { chatId: 'oc_g', chatType: 'group', label: 'lark', userName: 'snow' }
const allowedGroup: LarkContextChat = { ...group, allowlist: ['on_a', 'on_b'] }

type Registered = ImpCustomContextRegistration

function fakeRegistry(): { face: ImpCustomContextRegistry; items: Map<string, Registered> } {
  const items = new Map<string, Registered>()
  return {
    items,
    face: {
      register(item) {
        items.set(item.id, item)
        return () => { items.delete(item.id) }
      },
    },
  }
}

const inputFor = (trackId: string): ImpCustomContextInput => ({
  app: { appId: 'app-1', name: 'assistant', templateId: 'lark-assistant', libraryDir: '/tmp/library' },
  track: { trackId, label: 'lark', transport: 'lark' },
  issueId: 'issue-1',
  now: 0,
})

describe('lark contexts', () => {
  it('renders a dm context with user identity', () => {
    const nodes = buildDmContext(dm)
    assert.equal(nodes[0]?.tag, 'lark_direct_message')
    // user= carries the full "id name"; the body sentence only uses the name.
    assert.equal(nodes[0]?.attrs?.user, 'ou_u snow')
    assert.equal(nodes[0]?.text, 'You are in a direct message with snow.')
  })

  it('renders a group context as legacy IM style sub-tags', () => {
    const nodes = buildGroupContext(group)
    assert.equal(nodes[0]?.tag, 'lark_group')
    assert.equal(nodes[0]?.attrs?.name, 'lark')
    const tags = (nodes[0]?.children ?? []).map(child => child.tag)
    assert.deepEqual(tags, ['context', 'frequency', 'addressed', 'not_addressed', 'urgent', 'noise', 'peers', 'mention'])
    const addressed = nodes[0]?.children?.find(child => child.tag === 'addressed')
    assert.ok(addressed?.text?.includes('@-mentions you'))
    const noise = nodes[0]?.children?.find(child => child.tag === 'noise')
    assert.ok(noise?.text?.includes('chatter as tasks'))
    const peers = nodes[0]?.children?.find(child => child.tag === 'peers')
    assert.ok(peers?.text?.includes('main issue id'))
    assert.ok(peers?.text?.includes('role=assigner'))
    const mention = nodes[0]?.children?.find(child => child.tag === 'mention')
    assert.ok(mention?.text?.includes('open_id'))
    assert.ok(mention?.text?.includes('"all"'))
    assert.ok(mention?.text?.includes('direct messages'))
    const frequency = nodes[0]?.children?.find(child => child.tag === 'frequency')
    assert.ok(frequency?.attrs?.hint?.includes('come fast'))
    // chat_id appears only once, on the attribute; the body does not repeat it.
    const rendered = JSON.stringify(nodes)
    assert.equal(rendered.split(String(nodes[0]?.attrs?.chat_id)).length - 1, 1)
  })

  it('chooses by chat type', () => {
    assert.equal(buildLarkContext(dm)[0]?.tag, 'lark_direct_message')
    assert.equal(buildLarkContext(group)[0]?.tag, 'lark_group')
  })

  it('injects the existing allowlist as the attachment whitelist, without the owner', () => {
    const nodes = buildGroupContext(allowedGroup)
    const whitelist = nodes.find(node => node.tag === 'attachment_whitelist')
    assert.ok(whitelist !== undefined)
    assert.deepEqual(whitelist.children?.map(child => child.attrs), [
      { kind: 'human', id: 'on_a' },
      { kind: 'human', id: 'on_b' },
    ])
    assert.equal(buildGroupContext(group).some(node => node.tag === 'attachment_whitelist'), false)
    assert.equal(buildDmContext({ ...dm, allowlist: ['on_a'] }).some(node => node.tag === 'attachment_whitelist'), true)
  })

  it('names sections the way imp does', () => {
    assert.equal(larkContextSection('dm'), 'imp-lark-context-dm')
    assert.equal(larkContextSection('group', 'lark'), 'imp-lark-context-group')
  })
})

describe('registerLarkContexts', () => {
  it('registers dm and group as after contexts and disposes both', () => {
    const registry = fakeRegistry()
    const dispose = registerLarkContexts({ contexts: registry.face, chatOfTrack: () => dm })
    assert.deepEqual([...registry.items.keys()].sort(), ['dm', 'group'])
    assert.equal(registry.items.get('dm')?.position, 'after')
    assert.equal(registry.items.get('dm')?.transport, 'lark')
    assert.equal(registry.items.get('dm')?.name, 'imp-lark-context-dm')
    assert.equal(registry.items.get('group')?.name, 'imp-lark-context-group')
    dispose()
    assert.equal(registry.items.size, 0)
  })

  it('renders only the matching chat type', () => {
    const registry = fakeRegistry()
    registerLarkContexts({ contexts: registry.face, chatOfTrack: trackId => (trackId === 'p2p-track' ? dm : group) })
    assert.equal(registry.items.get('dm')?.render(inputFor('p2p-track'))?.[0]?.tag, 'lark_direct_message')
    assert.equal(registry.items.get('dm')?.render(inputFor('group-track')), undefined)
    assert.equal(registry.items.get('group')?.render(inputFor('group-track'))?.[0]?.tag, 'lark_group')
    assert.equal(registry.items.get('group')?.render(inputFor('p2p-track')), undefined)
  })

  it('skips rendering when the chat is unknown and never carries templates', () => {
    const registry = fakeRegistry()
    registerLarkContexts({ contexts: registry.face, chatOfTrack: () => undefined })
    assert.equal(registry.items.get('dm')?.render(inputFor('x')), undefined)
    assert.equal('templates' in (registry.items.get('dm') ?? {}), false)
  })
})
