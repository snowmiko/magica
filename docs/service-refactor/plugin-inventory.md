# 最终插件清单（设计版）

> 状态：设计清单，尚未实现。包名按本方案命名；版本号在发布时统一确定。
> 原则：**所有运行时能力包都是插件（有 row）；只有 Service Definition 契约包不占 row，不提供运行时能力。** 不再保留 SDK 运行时依赖。
>
> 后续最终包名与归属见 [12-suite-installer-and-imp-packages.md](12-suite-installer-and-imp-packages.md)：顶层壳在 `packages/suite`（纯组装、无 client），imp 在 `packages/imp/{contract,host}`，`castboardUi` 已删除。本文为 6A 时点清单。

## 1. 契约包（Service Definition；无 row、无运行时能力）

| 包名 | 内容 |
|---|---|
| `@meiyukichan/dsh-magica-castboard-contract` | `CastboardService`、`CastboardHostService`、`CastboardRoutes`、`CastboardUi`、panel descriptor 与共享协议类型 |
| `@meiyukichan/dsh-magica-teamwork-contract` | `TeamworkService`、`TeamworkAuthService`、`TeamworkStoreService`、协议类型 |
| `@meiyukichan/dsh-magica-spellbook-contract` | `ToolkitService`、`AgentExecutorRegistryService`、`EventLogService`、AgentExecutor/EventLogger 类型与协议 |
| `@meiyukichan/dsh-magica-imp` | 现有 `ImpService` 类型契约与握手常量；无运行时、无 row |

规则：

- 契约包被 provider/consumer 以 `import type` 或 Service Definition 抽象类引用；不运行、不提供 `ctx.*`；
- 契约包不进入 `dsh.profile.bundles`，不需要 row；
- 旧 `dsh-magica-teamwork` / `dsh-magica-spellbook` / 旧 SDK 不作为新运行时依赖；只保留迁移兼容出口。

## 2. 运行时插件（有 row；全部通过 Cordis service 协作）

### 2.1 castboard 家族

| 包名 | 角色 | 提供 | 硬依赖 `inject` | 可选依赖 |
|---|---|---|---|---|
| `@meiyukichan/dsh-magica-castboard` | 顶层安装壳 + bundle + host/client shell | `ctx.castboardUi`（client）、`ctx.castboardRoutes`（host 路由聚合） | `slots`、`locale`（client）；`webServer`（host，注册 `/api/castboard` 前缀） | — |
| `@meiyukichan/dsh-magica-castboard-host` | host 控制面 provider | `ctx.castboard`、`ctx.castboardHost` | `teamwork`、`teamworkAuth`、`eventLog`、`agentExecutors`、`toolkit`、`castboardRoutes` | — |
| `@meiyukichan/dsh-magica-castboard-imp` | imp 助手 provider | `ctx.imp` | `castboard`、`castboardHost`、`teamwork`、`teamworkAuth`、`eventLog`、`agentExecutors`、`toolkit`、`castboardRoutes` | — |
| `@meiyukichan/dsh-magica-castboard-client` | castboard client UI 插件 | — | `castboardUi`、`slots`、`locale` | `impUi`（未来助手设置服务） |

说明：

- 顶层壳的 host 侧只负责单一路由前缀聚合；`castboard-host`/`castboard-imp` 不各自注册 `/api/castboard`；
- `castboard-imp` 是唯一的 `ctx.imp` provider；迁移期旧 monolith 不能同时 provide；
- `castboard-host` 只等待唯一 `teamwork-sdk` 提供的 `ctx.teamwork`；缺该 provider 时保持 PENDING；
- `castboard-client` 不再 import teamwork/login UI；任务面板通过 `castboardUi` 注册。

### 2.2 teamwork 家族

| 包名 | 角色 | 提供 | 硬依赖 `inject` | 可选依赖 |
|---|---|---|---|---|
| `@meiyukichan/dsh-magica-teamwork-contract` | 契约/类型/协议端点/配置类型 | — | — | — |
| `@meiyukichan/dsh-magica-teamwork-store` | 本地持久化（仅 local 模式） | —（由 SDK 启动的本地存储） | — | — |
| `@meiyukichan/dsh-magica-teamwork-auth` | 出站请求认证 headers（默认实现；可替换为纯 headers） | `ctx.teamworkAuthHeaders` | `toolkit` | `eventLog` |
| `@meiyukichan/dsh-magica-teamwork-server` | 本地 HTTP 服务（domain + 入站认证 + 路由） | — | — | — |
| `@meiyukichan/dsh-magica-teamwork-sdk` | 唯一 `ctx.teamwork` provider；统一 local/remote 代理并维护 config.json | `ctx.teamwork` | `toolkit`、`teamworkAuthHeaders`、`eventLog` | —（local 模式内部启动 store/server） |
| `@meiyukichan/dsh-magica-teamwork-client` | 项目管理 UI 插件（四个内置 tab + 可扩展 tab 注册） | `ctx.teamworkClient`（client tab 服务） | client：`slots`、`locale`；host：`teamwork`（可选 `webServer`） | host BFF `/api/teamwork/panel/*` |
| `@meiyukichan/dsh-magica-teamwork-login` | 可选登录/注册/改密/登出 UI + 默认 host 账号实现 | — | host：`teamwork`、`teamworkAuthHeaders`、`toolkit`；client：`slots`、`locale` | `webServer`（BFF） |

### 2.3 spellbook 家族

| 包名 | 角色 | 提供 | 硬依赖 `inject` | 可选依赖 |
|---|---|---|---|---|
| `@meiyukichan/dsh-magica-toolkit` | 工具能力 provider | `ctx.toolkit` | —（或官方 home 服务） | — |
| `@meiyukichan/dsh-magica-agent-executor` | AgentExecutor registry provider | `ctx.agentExecutors` | `toolkit` | `eventLog` |
| `@meiyukichan/dsh-magica-event-log` | 诊断事件日志 provider | `ctx.eventLog` | `toolkit` | — |
| `@meiyukichan/dsh-magica-spellbook-ui` | 可选 client UI 插件 | `ctx.spellbookUi`（可选） | `slots`、`locale` | `castboardUi` |

### 2.4 现有保留插件（不拆或暂不拆）

| 包名 | 角色 | 提供 | 硬依赖 `inject` | 可选依赖 |
|---|---|---|---|---|
| `@meiyukichan/dsh-magica-agent-dsh` | 执行器插件（castboard bundle 插入其 row） | — | `agentExecutors` | `eventLog`、`toolkit` |
| `@meiyukichan/dsh-magica-imp-lark` | 飞书适配插件（独立 bundle/row） | `ctx.imp-lark`（现有） | `webServer` | `imp`、`eventLog`、`toolkit` |
| `@meiyukichan/dsh-magica-pwa` | 桌面壳插件 | — | — | `eventLog`、`toolkit` |
| `@meiyukichan/dsh-magica-rune` | 能力开关插件 | — | 无新增 | — |

### 2.5 未来插件（本期只设计，不实现）

| 包名 | 角色 | 提供 | 说明 |
|---|---|---|---|
| `@meiyukichan/dsh-magica-event-source-sidebar` | 事件源侧边栏页面插件/壳 | 未来 `ctx.eventSources` | client 通过 `castboardUi` 注册页面；数据经 host/BFF；不实现 |

## 3. 契约 → Provider → Consumer 关系

```text
teamwork-contract（契约/端点/配置类型；无 provider row）
  ├─ teamwork-sdk ────▶ ctx.teamwork（唯一 provider；维护 config.json）
  │       ├─ remote 配置 ──▶ 远端 HTTP 服务（不启动本地 store/server）
  │       └─ 未配置 remote ──▶ 本地 teamwork-server（HTTP）+ teamwork-store（SQLite）
  ├─ teamwork-auth ───▶ ctx.teamworkAuthHeaders ──inject──▶ toolkit（出站 headers）
  ├─ teamwork-server ─▶ 本地 HTTP 服务：domain + 入站认证 + 路由 + 生命周期（不是 ctx.teamwork provider）
  └─ teamwork-login ──▶ 默认 host 账号登录/注册/改密/登出实现 + UI（删除该包即移除默认账号流程）

spellbook-contract
  ├─ toolkit ─────────▶ ctx.toolkit
  ├─ agent-executor ──▶ ctx.agentExecutors ──inject──▶ toolkit
  └─ event-log ───────▶ ctx.eventLog ──inject──▶ toolkit

castboard-contract
  ├─ castboard (shell) ─▶ ctx.castboardRoutes / ctx.castboardUi
  ├─ castboard-host ────▶ ctx.castboard / ctx.castboardHost
  │       ──inject──▶ teamwork, eventLog, agentExecutors, toolkit, castboardRoutes
  ├─ castboard-imp ─────▶ ctx.imp
  │       ──inject──▶ castboard, castboardHost, teamwork, eventLog, agentExecutors, toolkit, castboardRoutes
  └─ castboard-client ──▶ (no service) ──inject──▶ castboardUi, slots, locale
```

## 4. 顶层 `castboard` bundle 的默认 row 组合

`@meiyukichan/dsh-magica-castboard` 的 `cordis.patch.yml` 计划插入以下 rows（行顺序不决定加载顺序）：

| row id | 包名 |
|---|---|
| `castboard` | `@meiyukichan/dsh-magica-castboard` |
| `castboard-host` | `@meiyukichan/dsh-magica-castboard-host` |
| `castboard-imp` | `@meiyukichan/dsh-magica-castboard-imp` |
| `castboard-client` | `@meiyukichan/dsh-magica-castboard-client` |
| `dsh-magica-agent-dsh` | `@meiyukichan/dsh-magica-agent-dsh` |
| `castboard-toolkit` | `@meiyukichan/dsh-magica-toolkit` |
| `castboard-spellbook-agent-executor` | `@meiyukichan/dsh-magica-agent-executor` |
| `castboard-spellbook-event-log` | `@meiyukichan/dsh-magica-event-log` |
| `castboard-teamwork-sdk` | `@meiyukichan/dsh-magica-teamwork-sdk` |
| `castboard-teamwork-auth` | `@meiyukichan/dsh-magica-teamwork-auth` |
| `castboard-teamwork-login` | `@meiyukichan/dsh-magica-teamwork-login` |
| `castboard-teamwork-client` | `@meiyukichan/dsh-magica-teamwork-client` |

不默认插入：

- `imp-lark`：独立 bundle/row，按需安装；
- `pwa`、`rune`：独立插件，按需安装；
- `spellbook-ui`：当前无内部消费者，暂不纳入；
- `event-source-sidebar`：未来可选插件。

## 5. 依赖约束摘要

1. **只有一个 provider per service**；重复 `ctx.provide` 抛错。
2. **硬依赖**用 `inject`；**可选依赖**用 `ctx.get`/`ctx.inject`；可选服务不得写进 client 的硬 `inject`。
3. `castboard-host` 等待 `teamwork-sdk` 提供的唯一 `ctx.teamwork`，不是 `teamwork-contract` 包，也不是 `teamwork-server`；契约包没有 row。
4. `castboardUi` 是 client 页面注册服务；官方 `slots` 仍是 UI 组合/授权的权威。
5. 顶层 bundle 只负责组合；不 import 子插件业务实现。
6. 旧 `dsh-magica-teamwork`、`dsh-magica-spellbook`、旧 SDK 不进入新插件依赖图，只保留兼容/弃用路径。
