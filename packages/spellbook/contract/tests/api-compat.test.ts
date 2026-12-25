import { describe, it } from 'node:test'
import type {
  DshWorkspaceLike,
  DshWorkspaceRegistryLike,
  EnsureWorkspaceOptions,
  EventLogger,
  JsonRouteContext,
  JsonRouteOptions,
  JsonRouteResult,
  JsonRouterConnection,
  JsonRouterMethod,
  JsonRouterOptions,
  JsonRouterRoute,
  JsonRouterTrust,
  LogLevel,
  ProxyFetchHandle,
  ProxyFetchInit,
  ProxyFetchOptions,
} from '../src/index.ts'

// Type-level compatibility check: every old toolkit/logger public name used
// during migration must still resolve from the contract package.
type CompatibilitySurface = [
  EventLogger,
  JsonRouteContext,
  JsonRouteOptions,
  JsonRouteResult,
  JsonRouterConnection,
  JsonRouterMethod,
  JsonRouterOptions,
  JsonRouterRoute,
  JsonRouterTrust,
  LogLevel,
  ProxyFetchHandle,
  ProxyFetchInit,
  ProxyFetchOptions,
  EnsureWorkspaceOptions,
  DshWorkspaceLike,
  DshWorkspaceRegistryLike,
]

describe('contract compatibility surface', () => {
  it('keeps the old public type names available', () => {
    const surface: CompatibilitySurface | undefined = undefined
    void surface
    // Runtime-only assertion; the real check is TypeScript compiling this file.
    if (surface !== undefined) throw new Error('unreachable')
  })
})
