/**
 * Plugin entry for the toolkit provider.
 *
 * The provider implementation lives in `provider.ts`; this file only exposes the default export
 * and the public helper-handle types expected by consumers.
 *
 * @module @meiyukichan/dsh-magica-toolkit
 */

export { default } from './provider.ts'
export type { ToolkitProxyFetchHandle, ToolkitProxyFetchOptions } from './provider.ts'
