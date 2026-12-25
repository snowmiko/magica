# 02 · 技术细节方案

> 证据基线：DSH `0.2.1-rc.5` 源码（下文 `DSH:` 相对 `D:\project-code\test\deepseek-harness`）与 madoka 当前 `main`。凡是标明“已验证”的，均有源码路径/行号；方案形状是建议，需按 Spike 清单验证。
>
> **2026-12-20 teamwork 边界修正**：`teamwork-sdk` 是唯一的 `ctx.teamwork` provider，统一代理 local/remote 并维护 `config.json`；remote 模式不启动本地 store/server，local 模式由 SDK 自动确保 `teamwork-server` + `teamwork-store` 启动。`teamwork-server` 只是本地 HTTP 服务，不是 `ctx.teamwork` provider；`teamwork-auth` 只出站 headers；`teamwork-login` 为可选默认登录/注册/改密实现 + UI。下文中旧的 `ctx.teamworkAuth`、`teamworkAuth` 登录/鉴权、`teamwork-server` 提供 `ctx.teamwork` 等接口草案按此修正。

## 1. 命名规范（与 DSH 对齐）

### 1.1 服务名

DSH 服务名统一是 **lowerCamelCase 的语义名词/短语**，直接对应 `ctx.<name>`；不使用 slash，不使用 `dsh` 前缀；缩写按单词大小写（DSH 现有 `commandUi`、`feedbackUi`、`uiSession`、`uiWorkspace`、`sessionQuery`、`pluginNavigation` 等）。

| madoka 服务 | 类型 | 说明 |
|---|---|---|
| `ctx.castboard` | Host | castboard 控制面公共面（由 `castboard-host` 提供）；供 imp 等受信插件使用 |
| `ctx.castboardHost` | Host | host 内部/写入控制面：lease、写入 gate、issue/link 查询；由 `castboard-host` 提供 |
| `ctx.castboardRoutes` | Host | 路由聚合服务：顶层 castboard shell 提供，host/imp 注册 `/api/castboard` 子路由 |
| `ctx.castboardUi` | Client | 顶层 client shell 的面板/布局注册服务；**不是** `castboardUI`（不匹配 DSH 的 `commandUi`/`feedbackUi` 大小写风格） |
| `ctx.teamwork` | Host | teamwork 统一服务面（项目、issue、设备、文件、组合方法；唯一 provider 为 `teamwork-sdk`，统一代理 local/remote） |
| `ctx.teamworkAuthHeaders` | Host | 出站请求认证 headers（默认实现可替换为纯 headers） |
| `ctx.teamworkStore` | Host | 仅本地 SQLite 仓储/迁移；由 SDK 在 local 模式启动（不是 config owner） |
| `ctx.toolkit` | Host | toolkit 插件提供的 home/router/net/ensure-workspace 等工具服务 |
| `ctx.agentExecutors` | Host | spellbook 的 AgentExecutor registry |
| `ctx.eventLog` | Host | spellbook 的 JSONL 事件日志能力（DSH 已有 `ctx.logger`，不要占用 `logger` 这个名字） |

规则：

- 新服务必须先查 DSH 是否已占用同名 `ctx.*`；避免与官方 service 冲突。
- 服务名不要带 `/`；`remote.<namespace>` 是 Typert remote 的特殊形态，不是本仓自定义服务名的模板。
- `castboardUi` 虽然带 `Ui`，但它是 client 侧服务，与 DSH `commandUi`/`feedbackUi` 的命名同型。
- 多个服务如果属于同一领域，用共同前缀（`teamwork`/`teamworkAuth`/`teamworkStore`），不要造 `teamworkAuthService` 之类重复后缀。

### 1.2 事件名

DSH 事件名统一是 **lowercase kebab-case + slash 域前缀**，例如：

- `plugin-market/changed`
- `workspace/session-activity`
- `agent/pre-step`
- `fs/write-intent`
- `tools/execute`
- `session-telemetry/record`

本仓建议事件：

| 事件 | 模式 | 用途 |
|---|---|---|
| `castboard/panel-registered` | `emit` | 通知侧栏逻辑面板注册完成；仅观察，不等待 |
| `castboard/panel-unregistered` | `emit` | 面板被移除；清理缓存 |
| `castboard/panel-resolve` | `waterfall` | 可选：渲染/读取时允许插件包裹/替换面板描述（不是启动注册） |
| `teamwork/auth-check` | `waterfall` | 可选：对一次鉴权决策做策略链；核心鉴权仍走 `ctx.teamworkAuthHeaders` 与本地 server 入站认证 |
| `teamwork/changed` | `emit` | 可选：teamwork 数据版本变化，供观察者失效缓存 |

规则：

- 事件名全小写、kebab-case；不要用 `castboard.panel.registered`、`castboard:panel` 或 camelCase。
- 事件必须通过 `declare module '@deepseek-ai/cordis' { interface Events { ... } }` 声明；文档注释中写 `@mode`（DSH 用 `@mode waterfall`/`@mode emit` 等）。
- 对只观察的事件，监听器不要做异步工作（`emit` 不 await，async rejection 会变成浮动 Promise）；需要等待全部处理时用 `parallel` 并在调用方 catch `AggregateError`。
- 事件没有历史回放，不作为“等待服务/页面注册完成”的同步屏障。

### 1.3 事件声明示例

```ts
declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * A logical castboard panel was registered.
     * @mode emit
     */
    'castboard/panel-registered'(panel: { id: string; order: number }): void

    /**
     * Resolve/override a panel descriptor before shell rendering.
     * Listeners must call next(); returning without it deliberately vetoes.
     * @mode waterfall
     */
    'castboard/panel-resolve'(
      panel: CastboardPanelDescriptor,
      next: () => Promise<CastboardPanelDescriptor>,
    ): Promise<CastboardPanelDescriptor>
  }
}
```

## 2. Cordis 服务模型（已验证）

### 2.1 Service Definition / Provider / Consumer

DSH 的 capability seam 模式（`docs/glossary.zh.md`）在源码中的形态是：

1. **Service Definition**：`export abstract class XxxService extends Service`，构造器 `super(ctx, '<name>')`，方法声明为 `abstract`；
2. **Provider**：子类继承 Definition，实现方法；Loader 加载它的默认导出；构造时自动 `ctx.provide`；
3. **Consumer**：`export const inject = ['<name>']`，使用 `ctx.<name>`；不要 import Provider 的实现。

可验证例子：

- `dsh-shell` 定义 `ShellExecutor extends Service`：`DSH:packages/shell/shell/src/index.ts:30-96`；
- `dsh-bash-local` 作为 Provider 继承/实现：`DSH:packages/shell/bash-local/src/index.ts:15`；
- Service 构造器注册：`DSH:vendor/cordis/src/service.ts:42-58`；
- 同名重复提供直接抛错：`DSH:vendor/cordis/src/reflect.ts:289-291`；
- 缺依赖的 fiber 保持 PENDING，依赖满足后激活；依赖消失会卸载并等待重跑：`DSH:vendor/cordis/src/fiber.ts:597-673`；
- 生命周期由 `ctx.effect` 管理，disposer 逆序执行：`DSH:vendor/cordis/src/fiber.ts:403-442`。

### 2.2 没有服务优先级

已验证事实：

- `Service` 没有 `priority`/`order` 字段；构造器只有 `(ctx, name)`：`DSH:vendor/cordis/src/service.ts:11-25,42-58`；
- `ctx.provide(name, value, check)` 第三参是 availability predicate，不是优先级：`DSH:vendor/cordis/src/reflect.ts:277-305`；
- 在 cordis 源码中搜索 priority/order/sequence 没有服务注册层的结果；
- 事件监听只有 `prepend` / `global`，没有数字优先级：`DSH:vendor/cordis/src/events.ts:111-117`；
- Slot 的 `priority`/`order` 只属于 UI slot registry，不属于 Cordis 服务。

结论：**不要设计“服务注册序号”**。顺序语义放在以下位置之一：

1. 硬依赖：`inject`（服务可用性驱动）；
2. 多提供者选择：配置里显式 `providerId`，或单槽独占 registry（重复注册抛错）；参考 DSH `WebRuntime`/`BrowserUseRegistry`；
3. 多消费者列表：领域 registry 的显式 `order` + 稳定 tie-break（建议 id，不用注册顺序），参考 `SidebarRightTabRegistry` / `DocumentPreviewRegistry`；
4. 子系统隔离：`ctx.isolate` / Loader `isolate`，不要用一个优先级数字模拟多实现。

### 2.3 客户端/服务注入与 `dsh.client.inject` 的区别

| 维度 | Cordis service inject（模块 `inject` / `ctx.inject`） | `dsh.client.inject` |
|---|---|---|
| 单位 | 服务名 | npm 包名 |
| 时机 | 服务就绪才 apply | 浏览器 bundle 工厂到达/预取与 HMR diff |
| 未满足 | fiber PENDING；client boot 审计失败 | 不造成 Cordis 等待 |
| 可否替换 | 可以（同名 provider 替换/重载） | 不可以（包身份） |

证据：`DSH:packages/client/AGENTS.md:89-101`；`DSH:packages/client/modules/src/client/system.ts:251-278`；`DSH:packages/client/modules/src/client/entries.ts:180-187`；`DSH:packages/client/web/src/boot-client.ts:66-88`。

**关键**：madoka client 插件的可选服务不要写进导出 `inject`；否则 client 启动时 PENDING 会让整个 Web boot 失败（真实教训见 `dsh-magica-rune/cordis.patch.yml:34-36`）。可选服务用 `ctx.get` 或 `ctx.inject(['x'], scope => ...)`。

## 3. 加载顺序、启动与事件（已验证）

### 3.1 激活不是行顺序

- Loader 并发创建 entries：`DSH:vendor/loader/src/config/group.ts:48-65`；
- Host 启动 `loader.await()` 后审计；可选 PENDING 警告、required fatal：`DSH:packages/boot/app-boot/src/index.ts:1153-1167,1200-1241`；
- Client boot 要求所有 entry active；PENDING 直接失败：`DSH:packages/client/web/src/boot-client.ts:66-88`；
- 因此“顶层壳先 provide，发事件，waterfall 再注册其他服务”**不能依赖**：其他 entry 可能尚未 apply；事件没有回放；HMR 不会重放启动事件。

### 3.2 正确启动协议

1. 每个服务由明确的 Provider 在 `apply` 顶层创建并 `ctx.provide`（或 `Service` 构造器自动 provide）；
2. Consumer 用 `inject` 等待硬依赖；
3. 可选服务用 `ctx.get` 判空或 `ctx.inject` 回调（服务变化时可重跑）；
4. 客户端注册服务不要创建在 Provider 的 `ctx.effect` 内（会导致消费者在 boot 时卡住、无明确错误）；参考 `DSH:packages/client/ui-sidebar-right/src/client/index.ts:104-110`；
5. 需要等所有 Loader 行完成用 `loader.await()`（插件通常不需要）；不要用事件当 barrier。

### 3.3 事件模式速查

| 模式 | 语义 | 本仓用语 |
|---|---|---|
| `emit` | 同步、不 await、无法阻止后续 | 只做通知/缓存失效 |
| `parallel` | await 全部，失败抛 AggregateError | 需要等待全部观察者时 |
| `serial` | 按监听器顺序 await，遇到 bail 停止 | 顺序门禁/候选链 |
| `bail` | 同步，遇第一个 bail 值停止 | 单值认领 |
| `waterfall` | 环绕中间件；监听器必须调用 `next()` 或明确短路 | 可覆盖/可包裹的决策 |

`waterfall` 没有超时、取消和 listener 级错误隔离；调用方若 await 要自行处理错误/超时（`Promise.race`）。不要把带长副作用的注册放在 waterfall 中。

## 4. 建议的服务契约

> 具体的完整方法签名在各自的拆分文档中给出；这里定义边界。Service Definition 必须落在 `*-contract` 包中，Provider 才 import 运行时的基类；`*-contract` 不是 SDK、不提供运行时能力。

### 4.1 Host 服务

```ts
// castboard-contract
declare module '@deepseek-ai/cordis' {
  interface Context {
    castboard: CastboardService
  }
}

export abstract class CastboardService extends Service {
  constructor(ctx: Context) { super(ctx, 'castboard') }

  // 公共控制面（只暴露其他插件真正需要的面；内部 pipeline 不直接暴露）
  abstract openIssue(issueId: string): Promise<void>
  abstract listIssues(filter?: IssueFilter): Promise<IssueSummary[]>
  abstract listInteractionInbox(): Promise<InteractionRecord[]>
  ...
}
```

```ts
// teamwork-contract
declare module '@deepseek-ai/cordis' {
  interface Context {
    teamwork: TeamworkService
    teamworkAuth: TeamworkAuthService
    teamworkStore: TeamworkStoreService
  }
}

export abstract class TeamworkService extends Service {
  constructor(ctx: Context) { super(ctx, 'teamwork') }
  abstract project: ProjectFace
  abstract issue: IssueFace
  abstract device: DeviceFace
  abstract file: FileFace
}

export abstract class TeamworkAuthService extends Service {
  constructor(ctx: Context) { super(ctx, 'teamworkAuth') }
  abstract status(): AuthSnapshot
  abstract login(input: LoginInput): Promise<AuthSnapshot>
  abstract register(input: RegisterInput): Promise<AuthSnapshot>
  abstract logout(): Promise<void>
  abstract authenticate(headers: AuthHeaders): CurrentUser
}
```

```ts
// spellbook-contract
declare module '@deepseek-ai/cordis' {
  interface Context {
    agentExecutors: AgentExecutorRegistry
    eventLog: EventLogService
  }
}

export abstract class AgentExecutorRegistry extends Service {
  constructor(ctx: Context) { super(ctx, 'agentExecutors') }
  abstract register(executor: AgentExecutor): () => void
  abstract get(id: string): AgentExecutor | undefined
  abstract list(): readonly AgentExecutor[]
}

export abstract class EventLogService extends Service {
  constructor(ctx: Context) { super(ctx, 'eventLog') }
  abstract create(namespace: string, options?: LogOptions): EventLogger
}

export abstract class ToolkitService extends Service {
  constructor(ctx: Context) { super(ctx, 'toolkit') }
  // home/router/net/workspace 等工具能力；具体签名在 spellbook-contract 中收敛
  abstract home: { resolveDshHome(): string; userHome(): string; dshHomePath(...parts: string[]): string }
  abstract net: unknown
  abstract router: unknown
  abstract workspace: unknown
}
```

说明：

- 当前实现由 `teamwork-sdk` 在 local 模式启动本地 `teamwork-server` 与 `teamwork-store`；remote 模式完全不启动二者。`teamwork-store` 只负责 SQLite/仓储/迁移，不拥有 `config.json`。
- `teamwork-store` 只供本地 server 内部使用，不暴露给 UI；不要把 `store` 方法暴露成公共 API。
- `eventLog` 不是 DSH 的 `ctx.logger`；DSH 官方 logger 已存在，冲突时优先复用 `ctx.logger` 或改为 `ctx.diagnostics`（实现前查一次官方服务表）。
- `agentExecutors` 要与 DSH 官方 `agents` 区分；只承载 spellbook 的 `AgentExecutor` 注册表。

### 4.2 Client 服务

```ts
// castboard-contract/client (或 castboard-contract 的 client 子入口)
export interface CastboardPanelDescriptor {
  id: string
  order?: number
  label: string | (() => string)
  icon: ComponentType<{ size?: number; active?: boolean }>
  component: ComponentType<Record<string, unknown>>
  locale?: string
  /** 注册在 sidebar.panellist + main 两条 slot；默认 true */
  registersSidebar?: boolean
}

export interface CastboardUi {
  /** 返回 disposer；调用方应放进自己的 ctx.effect */
  registerPanel(panel: CastboardPanelDescriptor): () => void
  /** 可选：共享当前打开的 panel id / board 数据，供其他壳层读取 */
  activePanel?: { getSnapshot(): string | undefined; subscribe(listener: () => void): () => void }
  openPanel?(id: string): void
}
```

`castboardUi` 的命名遵循 DSH `commandUi`/`feedbackUi`；client 服务不跨到 host（浏览器是独立 Cordis 根）。

## 5. `castboardUi` 注册协议设计

### 5.1 目标

用户在 `castboard` 顶层 UI 中看到的任务面板、项目管理、未来事件源侧边栏页面，不需要 castboard 在主入口硬编码它们：

- `castboard-client` 注册 `castboard` 任务面板；
- `teamwork-client` 注册 `teamwork` 项目管理面板；
- 未来事件源侧边栏插件注册侧边栏事件源页面。

### 5.2 关键取舍：service 是便捷层，slot 是权威

DSH 官方已经提供完整的 UI 组合机制：

- `sidebar.panellist`（list/root）声明侧栏入口；
- `main`（keyed/root）按 id 渲染页面；
- 用 `ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(...))` 和 `ctx.slots.inject('main', ...)`；
- 一个插件可以独立注册自己的页面，不依赖 castboard 的注册服务；HMR/卸载/授权由 slots 负责。

因此必须区分两件事：

1. **页面注册的权威机制是 `ctx.slots`**；`castboardUi.registerPanel` 只是对两处 slot 注册的便捷封装，不能成为新的物理 slot 系统。
2. `castboardUi` 同时可作为**共享数据/动作服务**（如 board observable、openIssue），但这不是必需的初始范围。

如果希望 `teamwork-client` 在 castboard 被禁用时仍可独立显示项目管理，它应当直接注册 slot（或通过另一个可选壳层），不要把 `castboardUi` 变成硬性依赖。

### 5.3 推荐实现（v1）

Provider：`castboard` 顶层 client shell，在自己的 `apply` **顶层**（不是 `ctx.effect` 内）创建 registry 并 provide：

```ts
// 示意，不是最终 API 文件
export function apply(ctx: Context) {
  const registry = new CastboardUiRegistry(ctx) // 内部持有 panels map
  const dispose = ctx.provide('castboardUi', registry)
  ctx.effect(() => dispose, 'castboardUi')
}
```

消费者：

```ts
export const inject = ['slots', 'locale', 'castboardUi']

export function apply(ctx: Context) {
  ctx.effect(() => ctx.castboardUi.registerPanel({
    id: 'castboard',
    order: 40,
    label: () => ctx.locale.resolve('...'), // 实际用 slot locale 机制
    icon: SidebarIcon,
    component: PanelPage,
  }), 'register castboard panel')
}
```

实现要点：

- `registerPanel` 内部对每个 panel 调 `ctx.slots.inject('sidebar.panellist', callback)` 和 `ctx.slots.inject('main', callback)`；将两个 disposer 合并返回；
- 注册表在 apply 顶层创建并立即 provide；**不要在 effect 内创建 registry**，否则消费者 apply 时可能卡住（DSH `ui-sidebar-right` 的注释已警告）；
- 消费者必须把返回 disposer 包进自己的 `ctx.effect`；`registerPanel` 自身不能假定调用者生命周期；
- `id` 重复要 fail-loud；`order` 相同可按 id 稳定排序，不要依赖注册顺序；
- 如果使用 `Service` 子类，可让 Cordis 把方法调用绑定到调用者 `ctx`，但必须保证 provider 自身仍能拿到 slots；v1 建议使用已验证的 plain registry + consumer-owned effect，类型上再包一层 Service 风格接口均可；
- Provider 卸载时所有 slot 注册随 provider fiber 清理；消费者注入服务会在 provider 重载时自动卸载/重跑（`inject`），但 provider 重载会重建 registry，消费者需要重新注册；Spike 必须覆盖此 HMR 场景；
- 如果 `sidebar.panellist`/`main` 的 slot 声明尚未出现，`slots.inject` 会等待；出现后重新运行；不要在 `registerPanel` 里用手工全局事件补注册。

### 5.4 备选方案

- **纯 slot**：不提供 `registerPanel`，每个插件直接 `ctx.slots.inject`；最符合 DSH，最稳。可作为降级/最终形态。
- **共享数据服务 + 直接 slot**：`castboardUi` 只提供 board/store/actions，不发页面注册 API；`teamwork-client` 用 slots 自己注册；避免 provider 重载重注册复杂度。
- **页面子槽**：如果页面需要挂载到 castboard 页面内部（如 castboard 自己的 tab/侧栏区），由 castboard 的页面组件声明 child slots，插件 `ctx.slots.inject` 注入；这比 service 传递 React 组件更符合 DSH 授权模型。

## 6. Profile patch 与顶层复制替换

### 6.1 patch 规则（已验证）

`applyEntryPatches`（`DSH:vendor/include/src/index.ts:57-127`）：

- 后层按 `id` 覆盖；`config` 整体替换、不深合并；
- 若 patch 带 `name`，必须等于目标行现有 `name`，否则 warning + skip；`name` 是断言，不是 rename；
- 不能用同 id + 新 name 换实现；
- 替换实现：`disabled: true` 旧行，再 `insert` 新 id + 新 name；或替换整个 package/bundle 版本；
- 行顺序不决定激活；依赖由 `inject` 驱动；
- profile 层顺序：bundle patches → profile `cordis.patch.yml` → home patch → overlays。

### 6.2 复制顶层 `castboard` 替换（主路径）

用户希望“拿回顶层 castboard，改成自己的，然后改 id/name 对应”，这是**复制 bundle 包**，不是用 profile patch 改 name：

1. 复制 `dsh-magica-castboard` 目录（必要时连同子插件）到自己的命名空间；
2. 改 `package.json.name`（如果希望独立安装）；改 `cordis.patch.yml` 中自己的 shell 行、所有组件行的 `id` 和 `name`；
3. 保留或替换组件：使用我们的子包时，row 的 `name` 指向它们的包名；fork 子包时改成自己的包名；
4. 从 profile 的 `dsh.profile.bundles` 移除原 `@meiyukichan/dsh-magica-castboard`，再 `dsh plugin add <你的本地目录>`，或直接安装新 bundle；
5. 不要让原 bundle 和新 bundle 同时激活同一批行/服务，否则可能重复 row id 或重复 `ctx.provide` 抛错；
6. `dsh --dump-config` 确认没有重复 id、目标 name 可解析。

本仓现状提醒：旧 `dsh-magica-castboard/cordis.patch.yml` 除了插入自己的行，还插入了 `dsh-magica-agent-dsh`（第 10-17 行）。复制顶层壳时**不要漏掉 agent-dsh 行**，否则 `agent-dsh` 执行器消失。重构后的顶层 bundle 应把默认组件（含 agent-dsh）集中成一份清单。

### 6.3 只替换子插件

- 子插件有稳定 row id（计划中：`castboard-shell`、`castboard-host`、`castboard-client`、`castboard-teamwork-*`、`castboard-spellbook-*`）；
- 禁用旧行 + 插入新行，服务名不变，消费者不改；
- 同包名本地 fork（`link:`）可保持 row 的 `name` 不变，但要保留该包自己的全部依赖/cordis.patch 行为；
- 不同时启用两个提供同一服务的 provider；否则 `ctx.provide` 重复抛错。

## 7. Host / Client 边界

- Host 和 Client 是两个独立 Cordis 根；host service 不能在浏览器中直接访问（`DSH:packages/client/web/src/boot.ts:79-97`）。
- Host↔browser 数据通路：
  - 现有 castboard：同源 `/api/castboard` 短轮询（BoardStore 5s，API 10s 超时），或 Typert Remote；
  - 新代码优先沿用已有 HTTP/Remote 协议，客户端插件自己拥有 transport；不要 import host 包的值；
  - 不要自建 SSE/WebSocket；插件事件只能走短轮询或白名单 `remote.$on`；
  - 如果让 `teamwork-client` 用独立 host 插件的数据，API 路径/协议要作为契约版本化；不要依赖 castboard 的内部路由实现。
- Client 跨插件只允许 `import type`（声明合并）；运行时用 Cordis service / event / slot。
- Client 组件的 `ctx` 不进入组件；数据/回调通过 slot 的 `inject` face、store、locale、owner props 传入（`DSH:docs/subsystems/slots.zh.md:106-114`）。
- `castboardUi` 是 client 服务；host `castboard` 是另一个名字空间/另一侧，不要混用。

## 8. 可选的共享数据服务

`castboardUi` 若只做页面注册，事件源侧边栏/未来 UI 需要 board 数据时仍要各自请求。建议后续（非本轮必需）把共享状态放到 service：

```ts
interface CastboardUi {
  registerPanel(panel: CastboardPanelDescriptor): () => void
  readonly board: {
    getSnapshot(): BoardSnapshot
    subscribe(listener: () => void): () => void
  }
  openIssue(issueId: string): void
}
```

消费方把 service 转换成 slot 的 `inject` face；组件仍只拿派生 props。是否复用 BoardStore 的轮询要看服务生命周期，不要重复创建相同轮询。

## 9. 验证与边界检查

### 9.1 必须测试

- 服务定义/provider 契约测试；重复 provide 抛错；缺 provider 时 consumer 的 PENDING（host 警告 / client boot fail）；
- provider disable/insert 替换；`config` 整对象替换；profile/home/overlay 层顺序；
- `castboardUi.registerPanel` 在 slot 声明前后注册、consumer 卸载、provider 重载、slot owner 重挂；
- 硬 inject 可选服务导致 client PENDING 的反向测试；
- top-level bundle 复制/改名后安装：`dsh --dump-config`、`dsh plugin add`、Web 启动；
- 每个子插件单独禁用后，其他插件行为/启动审计；
- 边界 lint：跨插件运行时 import、`dsh.client.external` 误用、`link:` 残留。

### 9.2 Day-1 Spike 结果优先级

1. 顶层 `castboard` bundle + self row（DSH `web-app` 已有先例）；
2. `castboardUi` registry 生命周期（详见 [05-castboard-split.md](05-castboard-split.md)）；
3. `teamwork-store`/auth/server 无环启动图；
4. 顶层依赖闭包与 peer 兼容校验；
5. 顶层复制/改名安装演练。

## 10. 明确不确认 / 需运行验证

- `Loader` 的 availability gate / loader await 拦截在 madoka 组合中的实际表现；
- Service 方法通过 Cordis tracker 绑定 caller context 的细节（普通 registry vs Service 子类），需用 HMR/消费者卸载测试验证；
- `ctx.on` disposer 的返回值不应被业务逻辑依赖（DSH 注释与实现有细微差异）；
- 浏览器 HMR 真实路径：只读源码/测试不足以替代真实页面验证。

## 11. 官方模板对照与临时目录验证（2026-12-20）

### 11.1 对照的官方模板

| 官方角色 | 官方实现 | 我们的对应 |
|---|---|---|
| Service Definition | `dsh-shell` 的 `abstract class ShellExecutor extends Service`，构造器 `super(ctx, 'shell')`，default export：`DSH:packages/shell/shell/src/index.ts:30-96` | `teamwork-contract` / `castboard-contract` / `spellbook-contract` 的抽象 Service 与类型 |
| Service Provider | `dsh-bash-local` 的 `LocalBashExecutor extends ShellExecutor`，default export：`DSH:packages/shell/bash-local/src/index.ts:97,404` | `teamwork-sdk`、`castboard-host`、`castboard-imp`、`agent-executor`、`event-log` 的 provider |
| Consumer | `dsh-tool-bash` 导出 `inject = ['tools', 'shell', ...]`：`DSH:packages/shell/tool-bash/src/index.ts:34` | `castboard-host` 等 `inject: ['teamwork', ...]` |
| Bundle 自挂 row | `dsh-web-app` 的 patch 插入 `name: '@deepseek-ai/dsh-web-app'`：`DSH:packages/bundle/web-app/cordis.patch.yml:197-199` | 顶层 `castboard` bundle 自挂 row + 组件 rows |
| Client 注册服务 | `ui-commands` 的 `CommandUiRuntime extends Service`：`DSH:packages/client/ui-commands/src/client/service.ts:76-77`，`ui-sidebar-right` 的顶层 registry | `castboardUi` 页面注册服务 |

**重要**：`teamwork-contract` 是 Service Definition/contract，**不是运行时 provider**。`castboard-host` 的 `inject: ['teamwork']` 等待的是 `ctx.teamwork` 的唯一 provider `teamwork-sdk`，不是 `teamwork-contract` 这个包，也不是 `teamwork-server`；`teamwork-server` 只是 SDK 在 local 模式下使用的本地 HTTP 服务。

### 11.2 临时目录实验

使用 DSH 安装自带的 Cordis `4.0.5` 与 `@deepseek-ai/cordis-plugin-loader 1.0.6`（与 DSH 相同），在系统临时目录 `%TEMP%\dsh-cordis-order-20261220` 创建：

- `teamwork-definition.mjs`：`TeamworkService extends Service`，构造器 `super(ctx, 'teamwork')`；
- `teamwork-provider-extends.mjs`：`TeamworkProvider extends TeamworkService`；
- `consumer.mjs`：`export const inject = ['teamwork']`，apply 中直接调用 `ctx.teamwork.ping()`；
- 另含 contract-only 行 `contract.mjs`（只 apply、不 provide），用于验证契约包不提供 runtime。

运行结果（官方模式 probe-official.mjs）：

```text
official-style test: consumer loaded BEFORE provider
after consumer create: service = undefined | entries = castboard-host:0
now load provider (extends Service Definition)
[consumer] apply: path=pong-from-official-pattern
after loader.await: service = pong-from-official-pattern | entries = castboard-host:2,teamwork-provider:2
```

解释：

- `entries` 的 fiber 状态 `0` = PENDING、`2` = ACTIVE；
- consumer 先加载，但 `ctx.teamwork` 不存在时保持 PENDING，apply 不执行；
- 等 provider 加载完成并响应服务后，consumer 才 apply；在 `apply` 中能读取 `ctx.teamwork`；
- provider 用 `Service` 子类构造器提供，与官方 `dsh-shell`/`dsh-bash-local` 同构。

缺少 provider 的 probe（`probe-missing.mjs`）：

```text
1. create optional consumer (ctx.get, no inject)
[optional-consumer] apply: service=undefined
2. missing provider: loader.entries = optional-consumer:2,castboard-host:0
3. calling loader.await() with missing provider
4. loader.await() returned; service = undefined
5. entries after await = optional-consumer:2,castboard-host:0
```

结论：

- `loader.await()` 只等 loader 的 import/lifecycle 任务，**不会**替缺少 provider 的 PENDING fiber 无限等待或使其激活；
- 硬依赖必须把服务名放进 `inject`，并且有实际 provider 提供该服务；
- `ctx.get('teamwork')` 只能做可选读取，不能保证服务已就绪；用它的 consumer 会先 apply 并得到 `undefined`；
- 这验证了“`castboard-host` 必须在 teamwork provider 之后拿到服务”不能靠行顺序或事件，正确保证是：provider 提供 `ctx.teamwork`，consumer `inject: ['teamwork']`，Cordis 在服务可用时重跑 consumer。

> 实验未启动完整 DSH Web profile；使用的是 DSH 安装中同一版本的 Cordis/loader。完整 profile 的 `dsh.client` PENDING 审计另有源码证据（`DSH:packages/client/web/src/boot-client.ts:66-88`），列为实施前 Spike。
