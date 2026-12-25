# 06 · 事件源侧边栏页面（sidebar page）设计

> 本文只做设计，不实现。
>
> 用户原意：未来增加一个“事件源页面”的侧边栏插件，它本身是一个新的插件/壳子。本文统一使用“事件源侧边栏页面 / event-source sidebar page”。
>
> 后续最终调整见 [12-suite-installer-and-imp-packages.md](12-suite-installer-and-imp-packages.md)：`castboardUi` 已删除，事件源页面应直接注册官方 `sidebar.panellist` + `main` slot。

## 1. 目标与边界

- 在 DSH 侧边栏增加一个页面入口（例如“事件源”），点击后在 `main` 区域展示事件源列表/健康状态/最近事件/生成 issue 统计；
- 它是一个**独立插件（未来可以是独立 bundle/壳）**，不是 castboard 内部硬编码页面；
- 通过 `castboardUi` 注册页面（或直接注册官方 slots），不 import castboard-client 的组件/内部实现；
- 事件源数据走 host service + BFF/Remote；不在浏览器自建 SSE/WebSocket；
- 与现有 castboard 的 issue/teamwork 能力复用，但不把数据面绑定到 castboard 私有 SDK；
- 本期不实现，仅固定包边界、页面 id、数据契约草案与安装方式。

## 2. 建议包 / 形态

| 项 | 建议 |
|---|---|
| 包名（暂定） | `@meiyukichan/dsh-magica-event-source-sidebar` |
| 形态 | bundle + client page plugin（未来可带 host 半侧，或另拆 `event-sources` host service 包） |
| 页面 id | `event-sources`（最终按需定；避免与 `castboard`/`teamwork` 冲突） |
| 侧栏顺序 | `order` 约 60（castboard 40、teamwork 41；留间隔） |
| 安装 | 未来独立安装：`dsh plugin --profile web add @meiyukichan/dsh-magica-event-source-sidebar`；可选，不属于 castboard 默认 bundle |
| 依赖 | client：`castboardUi`、`slots`、`locale`；host（若实现）：`teamwork` 服务和事件源 BFF/Remote 接口 |

它作为“壳”的含义：

- 自己有 bundle patch、自己的 client 页面、自己的 host/服务边界；
- 未来可以把事件源适配器（Webhook、CI、监控、IM 渠道等）作为其子插件/行组装；
- 但**不要**再复制一套 castboard 的 issue/host/imp 实现；需要的能力通过可注入服务获得。

## 3. 页面注册（如何出现在侧边栏）

推荐优先使用 `castboardUi.registerPanel`（用户要求），实现上对应官方 slot：

```ts
export const inject = ['castboardUi', 'slots', 'locale']

export function apply(ctx: Context) {
  ctx.effect(() => ctx.castboardUi.registerPanel({
    id: 'event-sources',
    order: 60,
    label: () => t('eventSources.entry'),
    icon: EventSourcesIcon,
    component: EventSourcesPage,
  }), 'register event source panel')
}
```

等价的原生写法：

- `ctx.slots.inject('sidebar.panellist', ...id/order/label/icon...)`
- `ctx.slots.inject('main', ...key=event-sources...)`

约束：

- 两处 id 必须一致；`sidebar.panellist` 是 list，`main` 是 keyed；
- `castboardUi` 是可选服务：如果这个页面插件要能在 castboard 被禁用的 profile 中独立运行，不能用硬 `inject: ['castboardUi']` 导致 client boot PENDING；用 `ctx.inject(['castboardUi'], ...)` 或在 castboard 不存在时直接注册 slots（需确认页面宿主）；
- 页面组件不接触 `ctx`；数据/回调通过 slot 的 `inject` face、store、locale 传入；
- 图标可复用现有侧栏图标风格（`strokeWidth` 与 DSH 图标对齐），但图标组件不修改宿主 DOM（当前 castboard `SidebarIcon` 通过 closest button 注入 badge 的做法应避免成为新页面的依赖；若需 badge/count，应作为页面服务的正式能力）。

## 4. 数据面（host 设计草案）

事件源页面的数据不属于浏览器直接读 DB；host 侧服务/路由提供只读视图和受保护操作。

### 4.1 未来 host 服务

建议名字（DSH lowerCamel 风格）：`ctx.eventSources`，Service Definition 可暂放独立 contract 包，或由未来 host 包提供。

草案：

```ts
export interface EventSourceView {
  id: string
  label: string
  sourceCode: string              // 对齐 teamwork issue_source / issue.source
  sourceInstance?: string
  status: 'online' | 'offline' | 'error'
  version?: string
  lastSeenAt?: string
  lastEventAt?: string
  queued: number
  failed: number
  lastError?: string
  issueCounts?: { total: number; open: number; failed: number }
}

export interface EventSources {
  list(): Promise<EventSourceView[]>
  recentEvents(sourceId: string, limit?: number): Promise<EventSourceEvent[]>
  register(input: RegisterEventSourceInput): Promise<EventSourceView>
  setEnabled(sourceId: string, enabled: boolean): Promise<void>  // 安全动作，需 owner/管理员
  configFor(sourceId: string): Promise<EventSourceConfig>
}
```

命名注意：

- 服务用 `eventSources`（lowerCamel）；事件用 `event-sources/changed`（lowercase kebab + slash 域前缀）；
- 命名使用 `eventSources` / `event-sources/...`，不要使用其他容易误解的占位名；
- 不要复用 `ctx.teamwork` 来塞事件源管理；事件源是独立能力，issue 写入仍通过 `ctx.teamwork`/issue source 关系。

### 4.2 与 teamwork 的关系

- 事件源身份沿用 teamwork 的 issue source 概念：`source` / `sourceInstance` / `issue_source` 表；
- 事件源页面显示“已连接的 source”和“最近生成的 issue”，但 issue 的创建/流转走 `teamwork` 服务（`ctx.teamwork`），不直接写 SQLite，不 import SDK；
- 需要 source 注册/校验的操作调用 eventSources host 服务；不把 `sourceCode` 当作 issue ID；
- 权限：注册/禁用/重连等动作需要 owner/管理员；普通用户只读；错误/队列/失败数可读但不泄露凭据或原始 payload 中的敏感字段。

## 5. 浏览器数据通路

- 第一版可走独立 BFF 前缀（例：`/api/event-sources`）或宿主已有的 Remote；**不要**新增 SSE/WebSocket；
- 页面组件短轮询（建议 ≥5s，任务完成/页面卸载/达到上限时停止；定时器归 `ctx.effect`），或使用 shell 已转发的 `ctx.remote.$on` 白名单事件；
- 如果事件推送需要一个“变更通知”，host 端可提供版本号/游标，页面在轮询时比较；不要在插件里自建长连接；
- 页面数据 service 可以通过 client-side `registerPanel` 的 `inject` face 传入（组件拿 props，不直接拿 ctx）；
- 对外展示的数据模型不要暴露原始凭据；事件源配置中敏感字段用现有 secret 机制，不进入 DOM。

## 6. 页面信息架构（草案）

1. 顶部：标题、刷新、最近同步时间、连接总数；
2. 列表：sourceCode/label、类型、状态（online/offline/error）、最后心跳、最后事件、队列/失败数、关联 issue 数；
3. 行展开/详情：最近 N 条事件摘要、最近生成的 issue 链接、错误（脱敏）、配置摘要（脱敏）；
4. 动作：注册事件源、查看最近事件、复制配置（脱敏）、重连/禁用（需权限；二次确认）；
5. 空态/错误态：没有事件源、服务不可用、权限不足分别显示，不伪装成 0 条数据。

具体 UI 文案走 locale，组件使用 DSH ui-primitives 与 `--dsw-alias-*` token；不要新造一套视觉语言。

## 7. 挂载/依赖图

```
castboard (shell/bundle)
  ├─ castboard-host
  ├─ castboard-imp
  ├─ castboard-client (board page)
  ├─ teamwork-client / teamwork-login
  └─ (可选) event-source-sidebar
         ├─ client page → castboardUi.registerPanel
         └─ host (future) → ctx.eventSources + BFF
              ├─ ctx.teamwork (issue source / issue write)
              └─ ctx.eventLog (diagnostics)
```

- 事件源侧边栏**不进入 castboard 默认 bundle**；作为可选独立插件安装；
- 如果它硬 inject `castboardUi`，在 castboard 被禁用时 client boot PENDING；因此应明确支持模式：
  1. 需要 castboard 壳：作为 castboard 的伴随插件，注入 castboardUi；
  2. 独立运行：直接注册 slots 或使用自己的壳；不依赖 castboard client service；
- 不改变顶层 castboard 安装命令；用户按需安装。

## 8. 未来实现步骤（本轮不执行）

1. 先做只读页面 + 静态/模拟数据，验证 sidebar id/order、locale、图标、权限；
2. 做 host `ctx.eventSources` 服务（先只读 list/status，再写操作）；
3. 接 teamwork issue source 数据与 issue 创建；
4. 做安全动作（register/enable/reconnect）与 secret 脱敏；
5. 最后评估是否拆出独立 `event-sources` host 包/子插件；不在第一步就造 5 个包。

## 9. 待确认

- 包名是否用 `dsh-magica-event-source-sidebar`，还是 `dsh-magica-event-sources`（页面/服务是否合包）？
- 事件源页面在 castboard 被禁用时是否需要独立存在？如果不需要，可硬依赖 castboardUi；如果需要，必须用可选注入/直接 slots。
- host 服务命名为 `eventSources` 是否与现有/未来 DSH 服务冲突；确定后写进服务注册表。
- 事件源数据是否复用 teamwork 的 issue source 表，还是单独存储；不建议静默改现有 SQLite schema。
