/**
 * Public contracts shared by the madoka spellbook plugins.
 *
 * This entry point re-exports the service definitions, shared data types, and
 * the abstract agent-executor base. Concrete providers are shipped by the
 * separate runtime plugin packages.
 *
 * @module @meiyukichan/dsh-magica-spellbook-contract
 */

export * from './event-log.ts'
export * from './toolkit.ts'
export * from './agent-executor.ts'
export * from './agent-executor-service.ts'
export * from './agent-base.ts'
