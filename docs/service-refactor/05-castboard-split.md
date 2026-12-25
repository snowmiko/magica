# 05 · castboard 拆分方案

> 目标：保留 `@meiyukichan/dsh-magica-castboard` 作为顶层安装壳，把它的业务实现拆成可替换的组件插件。这里采用 **3 个功能插件（board / imp / client）+ 顶层壳 + 契约包** 的模型；“3 个”是用户所说的“拆成三个”，顶层壳和契约包是组装/契约设施，不算功能插件。
>
> 后续最终调整见 [12-suite-installer-and-imp-packages.md](12-suite-installer-and-imp-packages.md)：imp 已独立为 `packages/imp/{contract,host}`，顶层壳移至 `packages/suite` 且无 client 半边，`castboardUi` 已删除。本文保留当时设计。

## 1. 现状审计

当前 `dsh-magica-castboard` 同时承担：

- **顶层壳**：`src/index.ts` 的 `apply` 组装 tools/systemPrompt、runtime、SDK faces、`/api/castboard` 路由、imp assistant；`cordis.patch.yml` 插入自己与 `agent-dsh` 两行；
- **board host**：`host/ledger/*`、`host/pipeline/*`、`host/exec/*`、`host/dispatch/*`、`host/tools/*`、`host/context/*`、`host/portrait/*`、`host/http/routes/{state,tasks,issues,settings,magica}.ts`；
- **imp host**：`host/imp/*`（assistant、curator、context、interactions、gateway、tracks、templates、storage）；直接读 castboard link 表文件（`assembly.ts:309-312`、`paths.ts:114-118`）；
- **teamwork 集成**：`pipeline/sdk-face.ts`（约 20 组 SDK 能力）、`ensureDataPlane`（`src/index.ts:1984-2032`）、`host/http/routes/{auth,teamwork}.ts`、imp 的 `gateway/teamwork.ts`；
- **client**：任务面板、board store、交互 overlay、登录 gate、团队项目管理页、助手设置；全部在 `src/client` 一个 bundle 中；直接 import `TeamworkPanel`/`UI_CSS`；
- **共享协议**：`src/shared/wire.ts` 与 `interaction-protocol.ts` 被 host/client 同时 import。

当前它提供/消费的服务：

- host `castboard` 服务：`src/index.ts:461-482`，但 public face 只声明 `interactions`/`comments`（`host/exec/interaction-face.ts:44-48`），实际内部还塞 `contexts`/`sections`（`src/index.ts:471-476`），imp 以临时结构类型读取；
- host `imp` 服务：`host/imp/apply.ts:121-132`；
- host `agentExecutors`（来自 spellbook）和 `tools`/`systemPrompt`；
- client 侧没有任何 `provide`；侧栏注册是直接 `slots.inject`。

## 2. 目标包与职责

| 包 | 类型 | row | 提供/注入 | 职责 |
|---|---|---|---|---|
| `@meiyukichan/dsh-magica-castboard` | bundle + host/client shell | 是（bundle 自挂） | 提供 `ctx.castboardUi`（client）；host 侧提供路由聚合/壳能力 | 安装入口；bundle patch 挂载所有默认组件；client 页面服务；host 路由前缀聚合；**不做业务实现** |
| `@meiyukichan/dsh-magica-castboard-contract` | 契约包（无 row） | 否 | — | `CastboardService`、`CastboardHostService`、`CastboardUi`、wire/interaction 协议类型 |
| `@meiyukichan/dsh-magica-castboard-host` | host provider | 是 | `ctx.castboard`、`ctx.castboardHost` | ledger/pipeline/exec/dispatch/tools/context/portrait；board HTTP 路由；持有 storage lease |
| `@meiyukichan/dsh-magica-castboard-imp` | host provider | 是 | `ctx.imp` | imp assistant/curator/context/interactions/gateway/tracks/templates/storage；消费 host/teamwork/spellbook 服务 |
| `@meiyukichan/dsh-magica-castboard-client` | client plugin | 是 | — | board 页面、抽屉、交互 overlay、助手设置；通过 `castboardUi` 注册页面；不 import teamwork/login UI |

**3 个功能插件**：`castboard-host`、`castboard-imp`、`castboard-client`。顶层壳 + 契约包是必要的基础设施。

> 用户要求“至少三个：imp/host/client”，因此推荐直接按 `castboard-imp`、`castboard-host`、`castboard-client` 拆；不要为了包数量再把 imp 塞回 host。顶层壳与契约包是额外的基础设施，不替代这三个功能插件。

### 2.1 为什么 imp 要独立

- imp 提供独立的 `imp` 服务，`imp-lark`/未来助手插件只依赖这个服务；如果它埋在 castboard host 中，无法独立替换/热更新；
- imp 目前直接读 castboard link 表文件（`assembly.ts:309-312`），这是跨包文件格式耦合；独立后必须改为 `castboardHost`/`castboard` 的服务查询（例如 `linkOf(issueId)`、`onLinksChanged`）；
- imp 的 `ctx.configure` 与 curator/context 生命周期应归 imp provider，board lease 归 board provider。

## 3. 服务契约

### 3.1 `ctx.castboard` / `ctx.castboardHost`

```ts
// castboard-contract
export interface CastboardService {
  // 目前 imp/外部真正需要的 face：interactions/contexts/sections/comments
  readonly interactions: InteractionFace
  readonly contexts: ContextFace
  readonly sections: SectionFace
  readonly comments: CommentFace
  // link / issue 关系（替代文件读取）
  linkOf(issueId: string): BoardLink | undefined
  onLinksChanged(listener: (issueId: string) => void): () => void
}

export abstract class CastboardHostService extends Service {
  constructor(ctx: Context) { super(ctx, 'castboardHost') }
  // 任务/issue 台账、租约、写入 gate、路由聚合等 board 内部能力
  abstract lease(): BoardLease
  abstract isWritable(): boolean
  abstract issues: IssueFace
  ...
}
```

- `ctx.castboard`：跨插件公共控制面（目前 castboard 的 interaction-face 的不完整契约应补全）；
- `ctx.castboardHost`：board 内部/写入控制面（租约、台账、写入 gate），**只供 castboard-imp 等受信插件使用**，不作为 UI/外部 API；
- 不暴露 `db`、文件路径、`Map`、HTTP handler 或 SDK transport；
- 每个修改操作带 actor/授权上下文（见 [02-technical-design.md](02-technical-design.md) 与 teamwork 文档）；不让 service 从全局读取“当前用户”。

### 3.2 `ctx.imp`

- 由 `castboard-imp` 提供（替代旧 castboard monolith 中的 `host/imp/apply.ts`）；
- `imp` 契约由 `@meiyukichan/dsh-magica-imp` 提供；provider 必须唯一，不能在旧 castboard 和新 imp 包同时 provide；
- 旧 castboard monolith 的 `host/imp/apply.ts` 在迁移期间通过 adapter 调用新服务，完成迁移后删除。

### 3.3 `ctx.castboardUi`（client）与页面 API

接口形状：

```ts
// castboard-contract/client
export interface CastboardPanel {
  id: string
  order?: number
  label: string | (() => string)
  icon: ComponentType<{ size?: number; active?: boolean }>
  component: ComponentType<Record<string, unknown>>
  locale?: string
  /** 可选：这个 panel 需要的数据/动作注入 */
  inject?: () => Record<string, unknown>
}

export interface CastboardUi {
  registerPanel(panel: CastboardPanel): () => void
}

```

实现仍是“provider 在 apply 顶层创建 registry，内部成对注册 `sidebar.panellist` + `main`；consumer 用自己的 `ctx.effect` 包住 disposer”。注意：

- 官方 `slots` 才是 UI 组合、授权、HMR 的权威；`castboardUi` 只是页面注册的便捷 face；
- provider reload 时消费者因 `inject` 重跑并重注册；`slots.inject` 在 owner 重挂时重新执行；
- 不要在 provider 的 `ctx.effect` 内创建 registry；不要使用事件作为页面注册总线。

## 4. 顶层壳（旧 castboard 包）的职责收敛

目标顶层包（`@meiyukichan/dsh-magica-castboard`）只做：

1. `package.json` / `dsh.bundle.patch` / `dsh.client` 的组装声明；
2. bundle patch 插入所有默认组件 rows（含 `agent-dsh` 行）；
3. client 侧提供 `castboardUi`（页面服务）；
4. host 侧提供一个**单一路由前缀 owner**（当前 `/api/castboard`）和 route-provider 聚合（见下）；
5. 兼容出口：暂时 re-export 旧类型/旧 helper（标记 deprecated），让外部消费者平滑迁移；
6. **不** import host/imp/teamwork/spellbook 的业务实现文件；不持有台账/lease；不直接提供 `imp`/`castboard`。

### 4.1 单一路由前缀

当前 DSH 对相同 `(kind, path)` 的 `webServer.register` 重复注册会抛错（AGENTS.md 的 webServer 规则；源码 `src/index.ts:2164-2187` 当前唯一注册 `/api/castboard`）。拆分后不能让 board、imp、teamwork 分别再注册 `/api/castboard`。

推荐：

- 顶层 shell 的 host 侧注册一个 `prefix /api/castboard` handler；
- shell 提供一个 **`castboardRoutes` 路由注册服务**（或等价的 route-provider 聚合）；host/imp 插件把处理函数/子路由注册进来，不直接调用 `webServer.register({kind:'prefix', path:'/api/castboard'})`；
- 路由表在 handler 调用时动态读取；启动时与请求时处理空表/服务缺失；
- 现有客户端 URL 保持不变；后续按域拆前缀需单独做版本迁移；
- 当前路由清单所有者迁移：

| 当前路由 | 新 owner |
|---|---|
| `/api/castboard/state`、`/tasks`、`/issues`、`/settings`、`/magica`（board 相关） | `castboard-host` |
| `/api/castboard/auth` | `teamwork-server` 的 auth 路由（BFF）或 shell route provider，取决于 auth 设计 |
| `/api/castboard/teamwork` | `teamwork-server` |
| imp 相关接口 | `castboard-imp` |

### 4.2 storage lease / 写入 gate

当前 lease 在 castboard `createRuntime` 中创建并保护 task/issue/link/comment 写入（`src/index.ts:484-506`），路由用 `isWritable()` 拒绝非 owner 写。拆分后：

- **lease 归 `castboard-host`**；
- imp、client、shell 通过 `castboardHost` 权限查询/route gate；不得各起一份；
- 非 owner 写入拒绝/重试语义保持；
- lease 的 owner 身份、文件锁/心跳等实现沿用旧代码，迁移前有测试锁定。

### 4.3 imp 与 link 关系

`host/imp/assembly.ts:309-312` 和 `imp/storage/paths.ts:114-118` 直接读 link 文件；改为 `castboardHost` 服务查询/订阅（`linkOf`/`onLinksChanged`）。服务不可用时 imp 应 fail/降级明确，不能静默读旧文件造成状态分叉。

## 5. 前端拆分

### 5.1 castboard-client

- board 页面、抽屉、编辑器、交互 overlay、助手设置（v1 可继续留在 castboard-client）；
- 通过 `castboardUi` 注册 `castboard` panel（id `castboard`，order 40）；
- **删除**：
  - `TeamworkIcon`、`TeamworkPage`、`TeamworkPanel` 的 import 和 `teamwork` panel 注册；
  - `AuthGate`/login endpoints 的 import 和 `castboard-auth` overlay 注册；
  - `TeamworkPanel`/`UI_CSS` 的跨插件 import；
  - 任何对 teamwork SDK 的 host 客户端 import（host 不再在 client）。
- 共享 wire/interaction 协议从 `castboard-contract` 导入 type/常量，不复制实现；如果必须共用编码函数，放 sdk 的 browser-safe 子入口。

### 5.2 teamwork-client / teamwork-login

- 项目管理页面和登录页面分别在各自包中（见 [03-teamwork-split.md](03-teamwork-split.md)）；
- teamwork-client 直接注册 `sidebar.panellist`（id `teamwork`，order 41）和 `main`（key `teamwork`），不依赖 `castboardUi`；host 半侧注册 `/api/teamwork/panel/*` BFF，全部数据只经 `ctx.teamwork`；
- teamwork-client 在 client 侧提供 `ctx.teamworkClient.registerTab()`，四个默认 tab 也由同一服务注册；其他插件可动态注册/注销自己的 tab（详见 [08-teamwork-client.md](08-teamwork-client.md)）；
- teamwork-login 注册 `shell.overlay` 的登录/注册 gate；登录/注册/改密/登出 BFF 在 host 半侧，不再由 castboard 主入口注册。

### 5.3 事件源侧边栏（未来）

- 独立页面插件通过 `castboardUi.registerPanel` 或直接 slots 注册事件源侧边栏页面；
- 不依赖 castboard board 的内部数据；数据走 host service/HTTP/Remote；和 castboard 的共享数据通过可选 client service 提供；
- 详见 [06-event-source-sidebar.md](06-event-source-sidebar.md)。

## 6. 依赖/启动图

```
castboard-contract (contract)
      ▲             ▲                 ▲
      │             │                 │
castboard-host   castboard-imp   castboard-client
      ▲             ▲                 ▲
      │             └── inject castboard/castboardHost
      └──── inject teamwork/spellbook/...
castboard (shell/bundle)
  ├─ host: route aggregator + castboardRoutes
  └─ client: provides castboardUi
```

- `castboard-host` 是 `castboard` / `castboardHost` provider；`castboard-imp` 依赖它和 `imp` 契约；`castboard-client` 依赖 `castboardUi`（client）。
- 顶层 shell 的 client 服务必须先激活；使用 `castboardUi` 的页面插件硬 inject 时会在 castboard 被禁用时 PENDING（client boot fail）——默认 castboard bundle 强制一起安装可接受；独立/可选页面（事件源侧边栏）要用可选注入。
- `castboard-imp` 还需补齐 `castboard`/`castboardHost` 的全量 face（当前 `castboard` service 的 public face 仅声明 interactions/comments，实际 contexts/sections 被塞进对象，见审计）。
- `imp` 服务 provider 唯一：迁移期间旧 castboard 与新 castboard-imp 不能同时激活；命令 `--dump-config`/service conflict 检查要加入发布验证。

## 7. 迁移与风险

1. **先做 contract + services，不要先物理搬目录**：为 `castboard`/`castboardHost`/`castboardUi` 补全契约；让旧 monolith 提供这些服务；把 imp 消费的 link 文件读取改为 board 服务查询。
2. **再拆 host/imp**：拆出 `castboard-host` 后先让 imp 注入 host；再物理拆 `castboard-imp`；每一步保留旧包兼容导出。
3. **路由前缀与 lease 先归位**：在拆包前，确认 `/api/castboard` 只有顶层 shell 一个注册点，lease 由 board service 唯一持有；否则拆包会同时暴露重复 route/双写问题。
4. **前端最后拆**：先 `castboardUi` 页面服务 + 移除 castboard 内嵌 teamwork/login；再拆 `castboard-client` 独立插件。
5. **旧包变壳**：最后把旧 `dsh-magica-castboard` 变为只有 bundle、页面服务、路由聚合和兼容导出的壳；删除业务 import。
6. **外部消费者兼容**：`imp-lark` 仍依赖 `imp` 服务；旧 `teamwork`/`spellbook`/castboard 导出类型在过渡期保留，标记 deprecated。

### 测试重点

- `webServer` 只有一个 `/api/castboard` 注册；路由聚合在 host/imp/旧 owner 切换时正确分发；重复注册测试。
- lease：多实例/非 owner 写入拒绝；host/imp 不各自持 lease。
- `imp` 服务唯一 provider；旧 castboard 与新 imp 不可同时提供。
- `castboardUi`：panel 注册/重复 id/consumer 卸载/provider 重载/slot owner 重挂；`sidebar.panellist` 与 `main` id 成对。
- 客户端：castboard-client 无 teamwork/login import；teamwork-client/login 无 castboard 内部实现 import。
- 现有测试迁移：`sdk-face.test.ts`、`host.test.ts`、`client-endpoints.test.ts`、`panel-contract.test.ts`、`imp/assembly.test.ts`（见审计报告对应段落）需要重写为 service contract/owner 测试或保留兼容层测试。
- 顶层复制/改名/禁用原 bundle 的安装演练。

## 8. 待确认

- 是否接受最终 **host + imp + client 三个功能插件**（推荐）？如果坚持只有三包（shell + server + client），imp 先合并进 server 的风险是后续无法独立替换 imp；需明确接受。
- `castboardUi` 是否只负责页面注册，还是同时承载 BoardStore/shared data/actions？（v1 建议只做页面注册；共享数据后续以独立 service 增量加入。）
- `impUi`（助手设置页/`imp-lark` 当前 globalThis 注册）是否作为独立 client service 预留？（建议是，作为后续服务化项；不在 v1 强制。）
- `castboard` 顶层壳 host 侧是否承担路由聚合 + `castboardRoutes`，还是把 `/api/castboard` 直接归 `castboard-host`？（推荐 shell 聚合，保持单前缀 owner。）
