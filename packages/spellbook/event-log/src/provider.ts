/**
 * Cordis provider that registers the diagnostic log service (`ctx.magicaEventLog`).
 *
 * The provider owns the lifecycle of all child loggers it creates. Toolkit is injected only for
 * the home-path lookup; the log service itself keeps file handles, timers, and queues, and
 * releases them in its effect disposer.
 */

import type { Context } from '@deepseek-ai/cordis'
import {
  EventLogService,
  type EventLogger,
  type EventLogOptions,
} from '@meiyukichan/dsh-magica-spellbook-contract'
import { createEventLogger } from './logger.ts'
import { assertSingleSegment } from './naming.ts'
import { sanitizeText } from './redact.ts'

export default class EventLogProvider extends EventLogService {
  static inject = ['magicaToolkit']

  private readonly scope: Context
  private readonly children = new Set<EventLogger>()

  constructor(ctx: Context) {
    super(ctx)
    this.scope = ctx
    ctx.effect(() => () => {
      for (const child of this.children) child.dispose()
      this.children.clear()
    }, 'dsh-magica-event-log')
  }

  createEventLogger(pluginName: string, rootDir?: string): EventLogger {
    // Validate the namespace before consulting toolkit paths, so a bad segment
    // can never resolve outside logs/<pluginName>.
    assertSingleSegment(pluginName)
    const logRoot = rootDir ?? this.scope.magicaToolkit.dshHomePath('logs', pluginName)
    const child = createEventLogger(pluginName, logRoot)
    this.children.add(child)
    return child
  }

  create(pluginName: string, options: EventLogOptions = {}): EventLogger {
    return this.createEventLogger(pluginName, options.rootDir)
  }

  sanitize(text: string): string {
    return sanitizeText(text)
  }
}
