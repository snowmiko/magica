/**
 * Host half of the Madoka suite installer. The installer owns no host service or
 * route; castboard-host is the sole `/api/castboard` owner and the other component
 * packages provide their own services. This entry only lets the suite load as a
 * normal plugin row.
 */
import type { Context } from '@deepseek-ai/cordis'

export const name = '@meiyukichan/dsh-magica-castboard'

export function apply(_ctx: Context): void {}
