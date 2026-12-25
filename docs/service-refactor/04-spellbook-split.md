# 04 · spellbook 拆分方案

> 目标：把当前“纯库”拆成 **Contract + 三个 host 功能插件（toolkit / agent-executor / event-log）+ 可选 client UI**。核心不是拆目录，而是把跨插件的 **工具、AgentExecutor registry、诊断事件日志** 从函数 import 改成 Cordis service。

## 1. 当前实现审计（源码事实）

`dsh-magica-spellbook` 是纯库（无 `dsh.bundle`、无 `apply`/`inject`）：

| 区域 | 当前文件 | 内容 | 当前消费者 |
|---|---|---|---|
| AgentExecutor 契约 | `src/agent/contract.ts` | AgentExecutor、AgentSessionHandle、AgentStartOptions、交互事件定义 | agent-dsh、castboard |
| AgentExecutor 注册表 | `src/agent/registry.ts` | `AgentExecutorRegistry` class、`ensureAgentExecutors`、`get/register/list`；`ensureAgentExecutors` 通过 `ctx.root.provide('agentExecutors', registry)` **惰性落 root**（116-133 行） | castboard、agent-dsh（函数 import） |
| Agent 会话台账 | `src/agent/store.ts` | Agent 执行/会话存储；使用 `dshHomePath` 服务（150-158 行）及 home 解析混用 | castboard、agent-dsh |
| 诊断日志 | `src/core/logger.ts` | `createEventLogger`，写 `$DSH_HOME/logs/<pluginName>`，内存环、周轮转、批量 flush、脱敏 | castboard、teamwork、imp-lark、pwa |
| 纯工具 | `src/core/{home,router,net,ensure-workspace}.ts` | DSH_HOME 解析、inbound HTTP helper、private-network fetch、workspace helper | castboard、teamwork、imp-lark、pwa |
| 共享类型 | `src/shared/{dsh,interaction}.ts` | DSH 类型、交互协议/常量（`magica/interaction-changed` 领域事件定义在此） | castboard、agent-dsh |
| 浏览器交互面板 | `src/client/panel/*` | `createInteractionSurface`、接口轮询、`conversation.composer` 接管 | 当前 madoka 仓库内**没有直接消费者**（只有自测/README） |
| 目录浏览器 | `src/client/directory-browser/*` | DirectoryBrowser 组件、图标、过滤 | 当前 madoka 仓库内**没有直接消费者** |

补充事实（审计）：

- `lib/client.js` 是普通 ESM bundle，不是 DSH loader 闭包；消费方需要自己写 `apply`；
- 仓库内未发现 client panel 调用者；拆分前应确认外部消费者，避免为一个死 API 强行造插件；
- spellbook 当前的跨包 value import 是主要耦合（castboard/agent-dsh/teamwork/imp-lark/pwa 都 import 其运行时导出）；
- `shared/interaction.ts` 的交互契约在仓库内存在多份：spellbook shared、agent contract、agent-dsh shared；拆分时必须确定唯一契约宿主，避免漂移；
- 日志工厂目前多在模块顶层创建（castboard `host/shared/event-log.ts`、teamwork `sdk/log.ts`），没有 dispose；服务化后需要 per-plugin child + `ctx.effect` 回收；
- `agent/store.ts` 使用 DSH `dshHomePath` 服务，而 `core/home` 使用环境变量回退；拆分后统一路径来源。

## 2. 目标包

| 包 | 类型 | row | 提供/注入 | 职责 |
|---|---|---|---|---|
| `@meiyukichan/dsh-magica-spellbook-contract` | Service Definition/契约库 | 否 | — | `ToolkitService`、`AgentExecutorRegistryService`、`EventLogService` 抽象类与共享类型；不提供运行时工具、不占 row |
| `@meiyukichan/dsh-magica-toolkit` | host provider（插件） | 是 | 提供 `ctx.toolkit` | home/router/net/ensure-workspace 等服务化工具；无状态 helper 通过服务调用，不再 import 工具库 |
| `@meiyukichan/dsh-magica-agent-executor` | host provider（插件） | 是 | 提供 `ctx.agentExecutors` | `agent/{contract,base,registry,store}` 的插件化实现；替代 root lazy provide |
| `@meiyukichan/dsh-magica-event-log` | host provider（插件） | 是 | 提供 `ctx.eventLog` | 诊断日志/轮转/脱敏；注入 toolkit/官方 home 解析路径；生命周期由 `ctx.effect` 回收 |
| `@meiyukichan/dsh-magica-spellbook-ui` | client plugin（可选） | 可暂不启用 | 可选 `ctx.spellbookUi` | interaction panel、DirectoryBrowser；当前 madoka 内部无消费者，先冻结/不纳入默认 bundle |

用户说的“拆成三个插件”对应：`toolkit`、`agent-executor`、`event-log` 三个运行时插件；`spellbook-contract` 是 Service Definition 契约库（不是 SDK、不是运行时插件）。`spellbook-ui` 是后来按真实消费需求再拆的可选 client 插件，不应为了包数量强行成为默认安装项。

### 2.1 命名（DSH 风格）

- 服务：`toolkit`、`agentExecutors`、`eventLog`（均 lowerCamel；`agentExecutors` 沿用已有常量名）。DSH 已有 `ctx.logger`，不要占用 `logger`；如果最终验收发现 `eventLog` 与 DSH 命名冲突，则用 `magicaEventLog`（同样是 lowerCamel）。
- 事件：`magica/interaction-changed` 是已有的领域事件，保持 lowercase kebab；它是领域事件，不是 diagnostic event log。不要把它改名为日志事件。
- 包名沿用 `dsh-magica-*` 前缀；功能包名采用能力名（`agent-executor`、`event-log`、`toolkit`），不再全部挂在 `spellbook` 下。

## 3. 服务契约（建议）

```ts
// spellbook-contract
import { Service, type Context } from '@deepseek-ai/cordis'
import type { AgentDescriptor, AgentExecutor, AgentId, AgentRegistration } from './agent/types.js'

declare module '@deepseek-ai/cordis' {
  interface Context {
    toolkit: ToolkitService
    agentExecutors: AgentExecutorRegistryService
    eventLog: EventLogService
  }
}

export abstract class ToolkitService extends Service {
  constructor(ctx: Context) { super(ctx, 'toolkit') }
  abstract home: { resolveDshHome(): string; userHome(): string; dshHomePath(...parts: string[]): string }
  abstract net: { createProxyFetch(...args: unknown[]): unknown; createLimitedFetch(...args: unknown[]): unknown }
  abstract workspace: { ensureWorkspace(...args: unknown[]): Promise<unknown> }
  abstract router: { readJsonBody(...args: unknown[]): Promise<unknown>; sendJson(...args: unknown[]): void }
}

export abstract class AgentExecutorRegistryService extends Service {
  constructor(ctx: Context) { super(ctx, 'agentExecutors') }
  abstract register(registration: AgentRegistration): () => void
  abstract has(id: AgentId): boolean
  abstract get(id: AgentId): AgentExecutor | undefined
  abstract require(id: AgentId): AgentExecutor
  abstract list(): readonly AgentDescriptor[]
  abstract idOf(id: AgentId): AgentId | undefined
}

export interface EventLogger {
  log(level: 'debug' | 'info' | 'warn' | 'error', event: string, detail?: unknown): void
}

export abstract class EventLogService extends Service {
  constructor(ctx: Context) { super(ctx, 'eventLog') }
  abstract create(namespace: string, options?: LogOptions): EventLogger
}
```

实现约束：

- `AgentExecutorRegistryService` 的 `register` 返回 disposer；消费者必须用 `ctx.effect` 包裹（服务重载时重新注册）；
- 保留原有的重名/别名冲突 `AgentRegistryError` 行为；不要静默覆盖；
- provider 的 registry 随 provider fiber 卸载；不再在 root 上持久化一个不可回收的 Map；如果真的要进程级持久，必须明确写成独立 provider 并在文档/测试中说明；
- `EventLogService.create` 为每个插件创建 child logger；provider 在 `ctx.effect` 中关闭/刷新定时器/文件句柄；不能继续在模块顶层创建 logger；
- `EventLogService` 的日志格式、轮转、脱敏路径先复用旧 `core/logger` 实现（不改变用户数据/日志格式）；
- `ctx.logger`（DSH 官方）能替换的部分优先用官方 logger；只有在需要保留当前 JSONL/周轮转语义时才注册 `eventLog`。

## 4. 依赖/启动

```
spellbook-contract (Service Definitions/types, no row)
        ▲              ▲                 ▲
        │              │                 │
    toolkit      agent-executor      event-log
 (ctx.toolkit)  (ctx.agentExecutors) (ctx.eventLog)
        ▲              ▲                 ▲
        │              ├─ agent-dsh      ├─ castboard-host
        ├─ event-log   ├─ castboard-host ├─ castboard-imp
        ├─ castboard-host/imp            ├─ teamwork-server/auth
        ├─ teamwork-server/auth          ├─ imp-lark (optional)
        ├─ imp-lark (optional)           └─ pwa (optional)
        └─ pwa (optional)
```

- 硬依赖写 `inject`；如果某些插件可在没有 logger 的情况下工作（例如 pwa 的独立模式），用 `ctx.get`/`ctx.inject` 可选处理，但不要在 client 侧硬 inject 一个可选服务导致 boot PENDING；
- `agent-dsh` 必须在自己的 apply 中 `inject: ['agentExecutors']` 并注册 executor；不能用模块顶层 `ensureAgentExecutors()`；
- `event-log` 如果需要 home 解析，显式 `inject: ['toolkit']`（或使用 DSH 官方 home 服务），形成明确的传递依赖；
- castboard host/imp 不再 import `@meiyukichan/dsh-magica-spellbook/agent`、toolkit 工具或 logger 值。

## 5. Toolkit 插件与 browser-safe 约束

`toolkit` 现在是**host provider 插件**，不是纯库，也不属于 `spellbook-contract`：

```ts
// 伪接口，表达服务面
ctx.toolkit = {
  home: { resolveDshHome(), userHome(), dshHomePath() },
  net: { createProxyFetch(), createLimitedFetch() },
  workspace: { ensureWorkspace() },
  router: { readJsonBody(), sendJson(), sendText(), ... },
}
```

边界：

- `spellbook-contract` 只放 Service Definition/类型；**不要**把 home/router/net/workspace 的实现再塞回契约包；
- 如果你更想严格对齐官方，优先把 home/webServer/net 等能力换成 DSH 官方服务；`toolkit` 只承载官方未覆盖、且确实跨插件复用的工具；
- `toolkit` 是 host 插件，不进入浏览器 bundle；client UI 需要工具时通过 host BFF/Remote；browser-safe 的 shared/协议类型放契约包或单独的 browser-safe 子入口；
- `shared/dsh.ts` 中的 `asSessionId`/`serviceOf` 等运行时代码被 client `carrier.ts` import；拆分时不能把 Node 依赖带进浏览器 bundle；
- 交互契约唯一化：`magica/interaction-changed` 的常量/类型迁移到契约包的 browser-safe 入口，agent contract/agent-dsh 引用同一份；在迁移前先写契约测试锁定形状；
- `home` 与 `dshHomePath`：toolkit 服务提供统一实现；event-log/store 通过显式注入服务或路径，不再各自 env 回退。

## 6. `spellbook-ui` 的处置

当前仓库内无消费者，建议：

1. 不把它纳入默认顶层 bundle；
2. 把现 `src/client/panel` + `directory-browser` 冻结在一个可选包中，保留现有 `./client` 导出；
3. 当外部项目需要 DSH 页面时，再为它加 `dsh.client`、`dsh.bundle`、slot 注册和 `spellbookUi` 服务；
4. 在未确认外部消费者前，不为其虚构 UI service/API；否则会增加无意义的服务面和维护成本。

## 7. 从旧 API 迁移

| 旧 API | 新方式 |
|---|---|
| `ensureAgentExecutors(ctx)` | `ctx.agentExecutors`（先 inject） |
| `getAgentExecutor(ctx, id)` / `ensureAgentExecutor(...)` | `ctx.agentExecutors.get/require`；fallback 逻辑由服务接口保留 |
| `listAgentExecutors(ctx)` | `ctx.agentExecutors.list()` |
| `registerAgentExecutor(ctx, ...)` | `ctx.agentExecutors.register(...)`，disposer 放 consumer `ctx.effect` |
| `createEventLogger(namespace)` | `ctx.eventLog.create(namespace)` |
| `resolveDshHome` / `readJsonBody` / `sendJson` / `net` helper | `inject: ['toolkit']` 后调用 `ctx.toolkit.*`；或 DSH 官方能力；不跨插件 import 实现 |
| `AgentExecutorRegistry` class import | 只从 `spellbook-contract` import type/abstract；runtime provider 用 `agent-executor` |
| `@meiyukichan/dsh-magica-spellbook/agent` value import | 删除；迁移后用 `inject: ['agentExecutors']` |
| client panel 直接 import | 仅 `spellbook-ui` 包内部使用；其他插件通过 slots/service，不 import 组件 |

迁移顺序：

1. 抽 `spellbook-contract`（只含 Service Definition/类型）和 `toolkit` provider（home/router/net/ensure-workspace 服务化）；先复制、保持旧路径 re-export；
2. 新增 `agent-executor` provider 并让 `agent-dsh` 改为 inject；兼容 `ensureAgentExecutors` adapter；
3. 新增 `event-log` provider，注入 toolkit；迁移 castboard/teamwork/lark/pwa 的 logger 与 toolkit 使用；处理 logger 工厂顶层创建/关闭；
4. 删除 spellbook 的 runtime import；保留旧 `dsh-magica-spellbook` 包作为兼容库一个版本；
5. 最后按真实需求迁 `spellbook-ui`（当前不做）。

## 8. 测试/验收

- registry：root lazy provide 移除后的 provider 生命周期、重复注册、别名、disposer、provider 重载后消费者重跑；
- logger：namespace 隔离、flush/轮转/脱敏、provider 卸载清理、文件句柄关闭；
- `agent-dsh` 集成：executor list 与旧行为一致；
- toolkit：provider 服务注入、服务卸载/重载、home/net/workspace 方法与旧 helper 等价；host 插件不泄漏到 browser bundle；
- 契约唯一性：interaction-changed 常量/类型只有一份，agent-dsh/teamwork 等类型检查通过；
- 旧 API 兼容 adapter 测试；旧 `spellbook` 包测试保留至弃用；
- 边界扫描：castboard/agent-dsh/imp-lark/pwa/teamwork 无 `@meiyukichan/dsh-magica-spellbook` 运行时 import（除明确标注的过渡 adapter）。

## 9. 风险/待确认

- `eventLog` vs `ctx.logger`：DSH 官方 logger 是否满足当前诊断输出；若可以，优先迁移官方，减少一个自定义服务。
- 进程级 registry 语义：现有 `ctx.root.provide` 是为了跨 plugin 重载共享；改为 provider 后是否影响 `agent-dsh`/castboard 的执行器生命周期，需要测试；若必须保留跨重载共享，改为明确的进程级 provider 或 root service，不要隐式 lazy。
- `spellbook-ui` 外部消费者未知；先冻结，不强行纳入默认 bundle。
- 事件/交互契约三份漂移；需要先统一契约，再拆包。
