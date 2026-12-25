/**
 * Host half of the castboard client plugin. The panel UI runs in the browser half;
 * the host entry only exists so the plugin row can load as a normal package.
 */
import type { Context } from '@deepseek-ai/cordis'

export const name = '@meiyukichan/dsh-magica-castboard-client'

export function apply(_ctx: Context): void {}
