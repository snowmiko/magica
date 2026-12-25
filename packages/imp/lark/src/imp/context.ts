/**
 * lark custom contexts (§6.4): register one `imp.contexts` entry for direct chats and one for group chats.
 *
 * imp handles wrapping in `<imp_lark_context_<id>>`, escaping, depth limits and truncation, and re-injection when a session appears or is compacted;
 * lark only supplies data nodes and **no longer injects directly into the session**.
 *
 * @module dsh-magica-imp-lark/imp/context
 */
import type { ImpCustomContextRegistry, ImpXmlNode } from '@meiyukichan/dsh-magica-imp-contract'

export type LarkXmlNode = ImpXmlNode

export interface LarkContextChat {
  readonly chatId: string
  readonly chatType: 'p2p' | 'group'
  readonly label: string
  readonly userName?: string
  readonly userId?: string
  /** Existing Lark allowlist for this app (used as the attachment whitelist; the owner stays separate). */
  readonly allowlist?: readonly string[]
}

/**
 * Direct-message context: peer identity + tone.
 *
 * No extra `<lark_dm>` wrapper: imp already wraps in `<imp_lark_context_dm>`, so another layer is redundant.
 * Give one node with attributes directly: `user` is the full "id name" (matching the speaker in comments), and the body contains only the name.
 * "Spawn a child issue" and "do not answer private questions" belong to protocol / platform semantics, not repeated here.
 */
export function buildDmContext(chat: LarkContextChat): readonly LarkXmlNode[] {
  const name = chat.userName?.trim() ?? ''
  const id = chat.userId?.trim() ?? ''
  const who = name !== '' ? name : id === '' ? 'the user' : id
  const user = name !== '' && id !== '' ? `${id} ${name}` : who
  return [
    {
      tag: 'lark_direct_message',
      attrs: { chat_id: chat.chatId, user },
      // State only the fact: who this turn is a direct message with. Tone and length belong to persona (differs per assistant) and protocol, not hardcoded here.
      text: `You are in a direct message with ${who}.`,
    },
    ...attachmentWhitelistNodes(chat.allowlist),
  ]
}

/**
 * Group-chat context: group identity + in-group behavior.
 *
 * Sub-tags correspond one-to-one with the legacy IM platform's `<group_chat>` (frequency / addressed / not_addressed / urgent / noise),
 * each trimmed to one sentence: on Feishu one message is one comment, so frequency only needs to note "messages arrive one after another".
 */
export function buildGroupContext(chat: LarkContextChat): readonly LarkXmlNode[] {
  return [
    {
      tag: 'lark_group',
      attrs: { chat_id: chat.chatId, name: chat.label },
      children: [
        { tag: 'context', text: 'You are in a group chat with several members; group messages are not private.' },
        { tag: 'frequency', attrs: { hint: 'messages arrive one at a time and can come fast' } },
        { tag: 'addressed', text: 'A message that @-mentions you is definitely for you: answer it.' },
        { tag: 'not_addressed', text: 'Without a mention it is usually chatter or context between members: read it, but reply only when needed.' },
        { tag: 'urgent', text: 'If someone is clearly in a hurry, send a short progress line first, then finish and send the conclusion.' },
        { tag: 'noise', text: 'Never treat group chatter as tasks.' },
        // Other assistant apps may share the group: direct messaging is allowed, but first ask for their main issue id, then align by commenting on their issue as assigner.
        { tag: 'peers', text: 'Other assistant apps may share this group. You may DM them, but ask for their main issue id first; align in private by commenting there with role=assigner.' },
        // Lark-specific mention semantics live with the Lark adapter; the generic imp_response.at is adapter-defined.
        { tag: 'mention', text: 'When replying with imp_response in this group, set at to an open_id shown in the conversation or "all" to mention everyone; it is ignored in direct messages.' },
      ],
    },
    ...attachmentWhitelistNodes(chat.allowlist),
  ]
}

/**
 * The template/transport that owns a Lark track.
 * It is independent of the configurable Lark template label (`resolved.label`).
 */
export const LARK_TRANSPORT = 'lark' as const

/**
 * Owner is always allowed by the base protocol; this node only carries the existing Lark allowlist.
 * No allowlist → no node → the base protocol falls back to owner-only.
 */
function attachmentWhitelistNodes(allowlist: readonly string[] | undefined): readonly LarkXmlNode[] {
  const ids = [...new Set((allowlist ?? []).map(id => id.trim()).filter(id => id !== ''))]
  if (ids.length === 0) return []
  return [{
    tag: 'attachment_whitelist',
    children: ids.map(id => ({ tag: 'target', attrs: { kind: 'human', id } })),
  }]
}

export function buildLarkContext(chat: LarkContextChat): readonly LarkXmlNode[] {
  return chat.chatType === 'group' ? buildGroupContext(chat) : buildDmContext(chat)
}

/** imp section name (matches `customContextSectionOf('lark', id)`). */
export function larkContextSection(id: 'dm' | 'group', label = 'lark'): string {
  return `imp-${label}-context-${id}`
}

export type LarkContextRegistryFace = ImpCustomContextRegistry

export interface RegisterLarkContextsOptions {
  readonly contexts: LarkContextRegistryFace
  /** Look up the local session by trackId (chatId / chatType / name / allowlist). */
  readonly chatOfTrack: (trackId: string) => LarkContextChat | undefined
  /** Template label for section names; the transport is always `lark`. */
  readonly label?: string
  readonly log?: (level: 'info' | 'warn', event: string, detail: string) => void
}

/**
 * Register the dm / group after-contexts; returns a combined disposer (for `ctx.effect`).
 * Rendering looks up the session by trackId; if not found, nothing renders for this turn.
 */
export function registerLarkContexts(options: RegisterLarkContextsOptions): () => void {
  const label = options.label ?? 'lark'
  const disposers: Array<() => void> = []
  for (const id of ['dm', 'group'] as const) {
    const dispose = options.contexts.register({
      id,
      transport: LARK_TRANSPORT,
      position: 'after',
      name: larkContextSection(id, label),
      render: input => {
        const chat = options.chatOfTrack(input.track.trackId)
        if (chat === undefined) return undefined
        if (id === 'dm' && chat.chatType !== 'p2p') return undefined
        if (id === 'group' && chat.chatType !== 'group') return undefined
        return id === 'dm' ? buildDmContext(chat) : buildGroupContext(chat)
      },
    })
    disposers.push(dispose)
  }
  options.log?.('info', 'lark-contexts-registered', `${label}: dm, group`)
  return () => {
    for (const dispose of disposers) dispose()
  }
}
