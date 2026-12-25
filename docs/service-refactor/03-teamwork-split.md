# 03 · teamwork 拆分方案

> 目标：把当前“纯库 + SDK + server + React 组件库 + 内嵌登录弹窗”的 `dsh-magica-teamwork` 拆成可独立替换的 Cordis 插件。`dsh-magica-teamwork` 在过渡期保留为兼容库，最终弃用。
>
> **本批落地的包边界（以本节为准）**
>
> - `teamwork-contract`：定义 `ctx.teamwork` 与 `ctx.teamworkAuthHeaders`、旧 SDK 协议类型、端点表、配置类型；**不是 provider**，不包含本地 server 或 store。`config.json` 的读写/默认值/remote 判定归 `teamwork-sdk`。
> - `teamwork-auth`：只提供**出站请求 headers**（`ctx.teamworkAuthHeaders`）。默认实现读取旧凭据并通过真实 `POST /auth/token` 交换；接口只需 `headers()`，可整体替换为纯 headers 实现。默认实现含供登录包调用的 `acceptSession / rotateAccountToken / clearMemory / clearStored`，但**不包含**登录/注册/改密/登出路由或 UI。
> - `teamwork-sdk`：**唯一的 `ctx.teamwork` provider**，统一代理 local/remote 两种后端；通过 `ctx.toolkit` 发请求、通过 `ctx.teamworkAuthHeaders` 认证。**config.json 归它维护**：配置了 `remote` 就只连接远端且不启动本地 store/server；未配置 remote 则 local，并自动确保本地 `teamwork-server` + `teamwork-store` 启动。登录/注册/改密/`admin.resetPassword` 不在 SDK 服务面；账号读取（`auth.me`、`auth.lookupAccount`、`admin.accounts` 等）保留。
> - `teamwork-login`：可选的标准 host 账号登录/注册/改密/登出实现（`ctx.teamworkLogin`）与 client UI（登录/注册弹窗 + BFF `/api/teamwork/auth`）已完成。删除该包即移除默认 host 登录/密码流程，不影响纯 headers auth 替换与本地/远端协议端点。
> - `teamwork-server`：**本地 HTTP 服务**，拥有本地 domain、入站认证和路由、本地服务生命周期；**入站认证只在 server 使用**。它不是 `ctx.teamwork` provider，也不与 SDK 互斥。local 模式由 SDK 自动启动。
> - `teamwork-store`：仅 local 模式持久化；**不拥有 `config.json`**，远程模式不启动。local 模式由 SDK 自动确保启动。
> - 共享 `config.json`（`<teamworkDataDir>/config.json`）由 `teamwork-sdk` 维护；`tls.rejectUnauthorized` 默认 `true`，可显式配 `false`。
> - 验收使用已发布旧 server 作为真实 HTTP fixture；新 `teamwork-server` 与 `teamwork-sdk` 的 51 个逻辑接口/全部非登录原子组与组合方法已通过真实服务饱和测试；3081 验证了 local 模式、登录 BFF 与 client UI，3080 验证了新 SDK 自动启动的新 server/store 与真实账号会话。
>
> 以下早期方案中与本节冲突的 `ctx.teamworkAuth`、SDK 内置登录、`teamwork-server` 提供 `ctx.teamwork`、server/auth 边、config 归 store 等描述，按本节修正。

## 1. 当前实现审计

| 区域 | 文件 | 现状/职责 | 问题 |
|---|---|---|---|
| SDK 入口 | `src/index.ts` | 导出 SDK、server 启动函数、server 类型；注释明确“Package entry (SDK): pure library, no apply/inject/dsh.bundle” | 不是插件；castboard 直接动态 import 它 |
| SDK | `src/sdk/*` | `createCastboardClient`、transport、project/issue/device/file/auth、local-service 启停 | 与 server 共享同包；castboard 依赖它的实现 |
| auth（server） | `src/server/auth/*`、`src/server/modules/account/*`、`src/server/routes/auth.ts` | JWT、密码哈希、auth cache、guard、账号服务、auth 路由 | 与 domain server 共用 `AppContext` 和 DB；很难单独替换 |
| server 装配 | `src/server/context.ts`、`src/server/app.ts` | 创建 db/accounts/projects/devices/issues/files/auth；Fastify 注册全部路由 | 一个 `AppContext` 同时拥有 auth 和 domain；行级独立替换困难 |
| domain modules | `src/server/modules/{project,device,issue,file}`、`src/server/routes/*` | project/issue/device/file 业务与 HTTP | 与 auth 路由共享入口 |
| server 运行 | `src/server/main.ts`、`src/sdk/local-service.ts`、`src/sdk/credentials.ts` | 本地 Fastify 服务启停、凭据/端口发现 | castboard `ensureDataPlane` 动态 import SDK 来启动它（`castboard/src/index.ts:1984-2032`） |
| React 组件库 | `src/client/*` | `TeamworkPanel`、组件、样式、`TeamworkLoginModal`；`TeamworkPanel` 直接 fetch `/api/castboard` | 不是插件；castboard 直接 import `TeamworkPanel` 和 `UI_CSS`（`castboard/src/client/features/teamwork/page.tsx:6`、`src/client/design/index.ts:7`） |
| 登录 UI | `castboard/src/client/features/auth/gate.tsx`、`castboard/src/client/data/endpoints/auth.ts`、castboard labels | 登录 gate/接口/文案在 castboard | 应该归 teamwork；castboard 入口注册了 `AuthGate` 到 `shell.overlay`（`castboard/src/client/index.ts:417-429`） |
| 项目管理注册 | `castboard/src/client/index.ts:379-402` | castboard 注册 `sidebar.panellist` id=`teamwork` + `main` key=`teamwork` | 页面注册属于 castboard 硬编码，不可替换 |

## 2. 目标包

| 包 | 类型 | 提供/注入 | 职责 |
|---|---|---|---|
| `@meiyukichan/dsh-magica-teamwork-contract` | 契约包（无 row） | 定义 `ctx.teamwork` / `ctx.teamworkAuthHeaders`、协议类型、端点、配置类型 | 上游依赖；不运行；config.json 的读写归 SDK |
| `@meiyukichan/dsh-magica-teamwork-store` | 本地存储包（无 row，仅 local） | — | SQLite 连接、迁移、账号/project/issue/device/file 仓储；不拥有 config.json；remote 模式不启动 |
| `@meiyukichan/dsh-magica-teamwork-auth` | host provider（row） | 提供 `ctx.teamworkAuthHeaders`；注入 `toolkit` | 只负责出站 headers，默认凭据 + `/auth/token`；可替换为纯 headers；不负责登录/入站认证 |
| `@meiyukichan/dsh-magica-teamwork-server` | 本地服务包（无 row，仅 local） | —（本地 HTTP 服务） | 项目/issue/设备/附件领域、本地 Fastify、入站认证、路由、本地服务生命周期；不是 `ctx.teamwork` provider |
| `@meiyukichan/dsh-magica-teamwork-sdk` | host provider（row） | 提供唯一的 `ctx.teamwork`；注入 `teamworkAuthHeaders`、`toolkit`、`eventLog` | 统一 local/remote 代理；维护 config.json 并决定 remote/local；remote 不启动本地 store/server，local 自动确保本地 server/store 启动；设备自动上报也由 SDK 承担，受 `config.json` 的 `deviceReport` 控制（默认 true，false 完全关闭） |
| `@meiyukichan/dsh-magica-teamwork-client` | client plugin（row） | host 注入 `teamwork`（可选 `webServer`）；client 注入 `slots`、`locale`，提供 `ctx.teamworkClient` | 四个内置 tab（My projects / My issues / My devices / Projects）+ 组件 + 样式；tab 注册服务；host BFF `/api/teamwork/panel/*` 只调用 `ctx.teamwork`；直接注册 `sidebar.panellist`/`main` slot |
| `@meiyukichan/dsh-magica-teamwork-login` | 可选默认账号实现 + client plugin | host 注入 `teamwork`、`teamworkAuthHeaders`、`toolkit`（可选 `webServer`）；client 注入 `slots`、`locale` | 登录/注册/改密/登出 BFF 与登录/注册 UI + 默认 host 账号实现；删除该包即移除默认登录/注册/密码逻辑 |

> `teamwork-client` 的实现细节和 tab 注册 API 见 [08-teamwork-client.md](08-teamwork-client.md)。客户端不 import host 包值；浏览器通过 same-origin host BFF 访问 host，host BFF 只消费 `ctx.teamwork`。`ctx.teamworkClient` 是 client 侧 tab 注册服务，不是浏览器 transport。
>
> **加载保证**：`castboard-host` 依赖的是 `ctx.teamwork` 的 **provider**（唯一提供者 `teamwork-sdk`），不是 `teamwork-contract` 契约包，也不是 `teamwork-server`。`teamwork-contract` 没有 row、不提供运行时服务；只要 `teamwork-sdk` 未激活，`castboard-host` 就保持在 PENDING，SDK 激活后 Cordis 自动重跑它。`teamwork-server` 是 SDK 在 local 模式下使用的本地 HTTP 服务，不参与 `ctx.teamwork` 的服务提供。

## 3. 为什么建议加 `teamwork-store`

当前 `AppContext` 是一个共享装配对象：

```ts
// 现状：src/server/context.ts 的核心结构
const accounts = new AccountService({ db, ... })
const auth = new LocalJwtAuthProvider({ db, ... })
const projects = new ProjectService({ db, ..., accounts })
const devices = new DeviceService({ db })
const issues = new IssueService({ db, ... })
const files = new FileService({ db, ... })
```

如果拆成 auth 和 server 但共享一个 DB，会出现启动依赖环：

```
auth 需要 DB/store  → server 若提供 store，server 需要 auth 做鉴权
```

当前实现依赖图：

```
teamwork-sdk（唯一 ctx.teamwork provider；维护 config.json）
  ├─ remote 配置 → 远端 teamwork HTTP 服务
  └─ 未配置 remote → local
       ├─ teamwork-server（本地 HTTP：domain + 入站认证 + 路由 + 生命周期）
       └─ teamwork-store（本地 SQLite/仓储/迁移；不拥有 config.json）

teamwork-auth（ctx.teamworkAuthHeaders）──▶ SDK 出站 headers
teamwork-login（可选默认 host 账号流程 + client UI）──▶ 使用 SDK 服务
```

- `teamwork-sdk` 是唯一提供 `ctx.teamwork` 的 provider；castboard/client 只消费 SDK 服务；
- `teamwork-sdk` 负责 `config.json` 的读写与 local/remote 判定；remote 模式不启动 store/server；
- local 模式由 SDK 自动确保 `teamwork-server` 与 `teamwork-store` 启动；
- `teamwork-server` 只作为本地 HTTP 服务，不提供 `ctx.teamwork`；
- `teamwork-auth` 只提供出站 headers，不负责登录/注册/密码或入站认证；
- 浏览器端不能注入 host 服务，UI plugin 不 import host 实现。

> 以下第 4 节及之后的部分接口草案（尤其 `ctx.teamworkAuth` 的登录/注册/鉴权方法）属于早期方案，已被 `ctx.teamworkAuthHeaders` + `teamwork-sdk` + 可选 `teamwork-login` 方案取代；如需实现，以本节和 [plugin-inventory.md](plugin-inventory.md) 为准。

## 4. 服务契约（历史草案）

### 4.1 `ctx.teamworkAuth`

```ts
export interface AuthSnapshot {
  state: 'authenticated' | 'login_required' | 'anonymous'
  accountId?: string
  displayName?: string
  globalRole?: 'administrator' | 'leader' | 'user'
}

export abstract class TeamworkAuthService extends Service {
  constructor(ctx: Context) { super(ctx, 'teamworkAuth') }
  abstract status(): AuthSnapshot
  abstract login(input: { accountId: string; password: string }): Promise<AuthSnapshot>
  abstract register(input: { accountId: string; password: string; displayName?: string; code?: string }): Promise<AuthSnapshot>
  abstract logout(): Promise<void>
  /** 解析 HTTP 头，失败抛 401/403（或返回判别式 Result） */
  abstract authenticate(headers: Record<string, string | string[] | undefined>): CurrentUser
  abstract requireAdministrator(user: CurrentUser): void
}
```

- 现有实现来源：`src/server/auth/{guard,local-jwt,cache,provider}.ts`、`src/server/modules/account/service.ts`、`src/server/routes/auth.ts`；
- auth 的 HTTP routes 建议仍放在 `teamwork-server` 的路由层（调用 `ctx.teamworkAuth`），这样 auth provider 不需要直接依赖 Fastify/HTTP 注册；这样做的代价是 server 的 `inject` 需要 `teamworkAuth`，但依赖图无环（store → auth → server）；
- 如果希望 auth 路由也独立成插件，可为 server 增加“路由注册服务”；初版不做，避免多一个注册总线。

### 4.2 `ctx.teamwork`

```ts
export interface TeamworkActor {
  accountId: string
  displayName?: string | null
  globalRole: 'administrator' | 'leader' | 'user'
  // 服务内权限判定只信 DB/actor 快照，不信浏览器传入的 role
}

export abstract class TeamworkService extends Service {
  constructor(ctx: Context) { super(ctx, 'teamwork') }
  // 所有需要权限的方法都必须显式带 actor；禁止在 service 内读“当前用户”全局态
  abstract project(actor: TeamworkActor): ProjectFace
  abstract issue(actor: TeamworkActor): IssueFace
  abstract device(actor: TeamworkActor): DeviceFace
  abstract file(actor: TeamworkActor): FileFace
}
```

`ctx.teamwork` 暴露领域对象/方法，不暴露 `db`、请求头、HTTP handler、SDK transport。

- 现有来源：`src/server/modules/{project,issue,device,file}/service.ts`；
- `src/server/routes/*` 负责把 HTTP 请求映射到这些方法；浏览器 API 的路径/序列化属于协议契约，放在 sdk 类型中；
- `castboard-host` 通过 `inject: ['teamwork']` 取得领域能力，不再动态 import `@meiyukichan/dsh-magica-teamwork`，不再调用 `ensureLocalService`。

### 4.3 本地服务/远端服务

当前 castboard 的 `ensureDataPlane`（`castboard/src/index.ts:1984-2032`）会让其动态 import SDK 并 `ensureLocalService({ autostart: true })`。拆分后：

- 本地默认：`teamwork-server` 作为 host provider，负责本地服务/ DB/认证/领域；castboard-host 只依赖服务接口。
- 远端部署：`teamwork-server` 也可以是一个代理到远端 teamwork 服务的 provider（具体实现可替换），castboard 无需感知。
- 迁移时保留 `DSH_TEAMWORK_AUTOSTART` / 配置文件语义；但所有权从 castboard 移到 teamwork-server。**不要让 castboard 继续启动 teamwork 的本地服务**，否则职责重复。

### 4.4 actor / 身份边界（必须显式）

当前 HTTP 路由每个请求都从认证头取 `CurrentUser` 再调用 domain service（`server/http/auth-hook.ts`、`server/routes/*`）；如果 Cordis host service 把“当前登录账号”做成进程级全局变量，会在同一 DSH 进程内并发请求/多账号场景串号或越权。

规则：

- `teamwork` 服务的方法必须显式接收 actor（`CurrentUser` / `ActorContext`），或返回一个**绑定 actor 的 scoped service**；不要让服务从 `ctx`/全局变量推断当前用户；
- 浏览器请求进入 `teamwork-server` 时取得 actor，再传 service；host 内部插件调用也必须显式传 actor，或通过有 owner 的会话作用域；
- 账号密码/accountToken/JWT 只留在 auth/server 内，不通过 service 暴露给 UI/普通插件；
- 用两个账号并发请求/并发 service 调用测试，验证不串号；登录 UI/BFF 测试不得直接接触 token（当前约定：browser never sees token）。

### 4.5 单 DB owner / 单实例

当前 server 有单实例锁（`server/main.ts:77-103`）和 `AppContext` 共享 DB。拆分 auth/server/store 时不能同时让“独立 Fastify 进程”和“DSH in-process 服务”各自打开同一个 SQLite 写入。

二选一：

1. **DSH 内嵌模式（默认本地）**：由 `teamwork-store`（或 `teamwork-server`）持有 DB/迁移；Fastify server 只作为浏览器 BFF/代理或运行在同一个 host provider 中；不另外启动独立写库进程。
2. **独立 server 模式（远端/单独部署）**：`teamwork-server` 是独立进程，持有 DB 和迁移；DSH 侧只通过 HTTP/SDK client adapter 访问，不在 host 内直接打开 DB。

在契约/配置里明确 owner 和模式；单实例锁保留在 owner 侧；迁移时不能同时启用两种 owner。`teamwork-contract` 只用于模式 2 / CLI，不进入本地 DSH host 的依赖图。

## 5. 浏览器 API 与 UI

### 5.1 路由归属

现状：

- `teamwork/src/client/pages/teamwork.tsx` 直接 fetch `${base}${path}`，默认 base `/api/castboard`；
- castboard host 的 `src/host/http/routes/teamwork.ts` 提供代理路由；`/api/castboard` 前缀定义在 `castboard/src/shared/wire.ts:13`；
- 拆分后 UI 不应依赖 castboard 的私有 API 前缀。

建议：

- `teamwork-server` 通过 DSH `webServer` 服务注册浏览器 API，前缀可配置（建议 `/api/teamwork`；兼容期可同时保留 `/api/castboard/*` 别名）；
- `teamwork-auth` 的登录/注册操作也通过 server 暴露的 auth 路由进行；
- `teamwork-client` 和 `teamwork-login` 自己拥有 fetch/remote 适配器；base URL 从配置/项目约定读取，不 import castboard；
- 如果后续改用 Typert Remote，则 `teamwork-contract` 定义远程 namespace 类型，client 用 `ctx.remote.teamwork`；这是后续可选项，不在第一阶段强推。

### 5.2 页面注册

`teamwork-client` 使用 castboard 顶层服务（用户要求）或直接 slots（DSH 原生）：

```ts
// 使用 castboardUi.registerPanel（示意）
export const inject = ['castboardUi', 'slots', 'locale']

export function apply(ctx: Context) {
  ctx.effect(() => ctx.castboardUi.registerPanel({
    id: 'teamwork',
    order: 41,
    label: () => t('teamwork.entry.label'),
    icon: TeamworkIcon,
    component: TeamworkPage,
  }), 'register teamwork panel')
}
```

或官方原生：

```ts
ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
  name: 'sidebar.panellist', id: 'teamwork', order: 41, label: () => t('...'),
}, TeamworkIcon))
ctx.slots.inject('main', () => ctx.slots.register({
  name: 'main', key: 'teamwork', locale: NS,
}, TeamworkPage))
```

团队建议：

- v1 可以按用户要求走 `castboardUi.registerPanel`，统一面板 id/order/icon；
- `teamwork-client` 必须通过 `castboardUi` **注入**而不是 import castboard client；如果它必须能在没有 castboard 的 profile 中运行，改为直接 slots + 可选 `ctx.inject(['castboardUi'], ...)`；硬 inject 会让无 castboard 的 client boot 因 PENDING 失败。

### 5.3 登录功能迁回

必须从 castboard 移除并迁到 `teamwork-login` 的文件/职责：

- `dsh-magica-castboard/src/client/features/auth/gate.tsx` → teamwork-login 的 AuthGate；
- `dsh-magica-castboard/src/client/data/endpoints/auth.ts` → teamwork-login 的 auth client adapter（或 teamwork-client-sdk）；
- `dsh-magica-castboard/src/client/labels/{zh,en}.ts` 的 `login.*` 文案 → teamwork-login 的 locale；
- `dsh-magica-castboard/src/client/index.ts:417-429` 的 `AuthGate` shell.overlay 注册 → 删除（由 teamwork-login 自己注册，或 castboardUi 提供 overlay 注册后由 teamwork-login 注册）；
- `dsh-magica-castboard/src/host/http/routes/auth.ts` 的 auth HTTP 路由 → teamwork-server 路由层（调用 auth 服务）；
- `dsh-magica-teamwork/src/client/auth/login-modal.tsx` → teamwork-login 的组件；
- `dsh-magica-castboard/src/client/index.ts` 不再 import AuthGate、TeamworkIcon、TeamworkPage、teamwork UI_CSS。

登录状态全局可见性：如果 `teamwork-login` 使用 `shell.overlay` 直接注册，注意 overlay 是 root list，仍需要正确的挂载/卸载；若走 `castboardUi`，可以在 castboardUi 中加 `registerOverlay`，但 v1 不必扩展，直接用官方 slot 更稳定。

## 6. 依赖/启动图

```
teamwork-contract (contract, no row)
       ▲                  ▲
       │                  │
teamwork-store ──▶ teamwork-auth ──▶ teamwork-server
       ▲                                   │
       └─────────────(store service)───────┘
                                           │
                              ctx.teamwork / HTTP /api/teamwork
                                           │
                         ┌─────────────────┴─────────────────┐
                         ▼                                   ▼
                 teamwork-client                        teamwork-login
                 (client, castboardUi)                 (client, shell.overlay)
```

启动顺序由 `inject` 决定，**不靠 row 顺序**：

1. store 激活；
2. auth 等 store；
3. server 等 store + auth；
4. client/login 等 `castboardUi`/slots/locale（以及各自的可选 API service）。

## 7. 模块迁移映射

| 现文件 | 新位置 |
|---|---|
| `src/sdk/types.ts`, `sdk/wire.ts`, 协议类型 | `teamwork-contract` |
| `src/server/{context,app,main}.ts`、domain modules | `teamwork-server`（DB/Factory 部分可进 store） |
| `src/server/db/*`、migrations、仓储代码 | `teamwork-store`（推荐） |
| `src/server/auth/*`、account module、auth routes 的业务部分 | `teamwork-auth`（HTTP routes 留在 server 调用 auth） |
| `src/server/auth/guard.ts` | `teamwork-auth` 的 `authenticate` 实现 |
| `src/client/pages/teamwork.tsx`、components、styles | `teamwork-client` |
| `src/client/auth/login-modal.tsx` | `teamwork-login` |
| `castboard/src/client/features/auth/*`、auth endpoints、login labels | `teamwork-login` |
| `castboard/src/client/index.ts` auth/teamwork 注册 | 删除，分别迁到 login/client |
| `castboard/src/host/http/routes/teamwork.ts` | `teamwork-server`（代理/路由） |
| `castboard/src/host/http/routes/auth.ts` | `teamwork-server`（调用 auth 服务） |

## 8. 风险与测试

| 风险 | 处理 |
|---|---|
| auth/server 启动环 | 推荐独立 `teamwork-store`；最小版用 `ctx.get('teamworkAuth')` 延迟读取，禁止硬 inject 环 |
| auth 路由/登录状态全在 castboard | 逐文件迁移；castboard 中保留的 login 文案/endpoint 全部删除 |
| UI 依赖 castboard API 前缀 | `teamwork-server` 自己拥有浏览器 API；base 可配置；兼容别名可保留一个版本 |
| `CastboardClient` 运行时依赖 | castboard 不再 import SDK；如果外部消费者还需要 SDK，保留旧包一个兼容版本，标记 deprecated |
| HMR/双击启动 | store 本地服务只启动一次；service 销毁要关闭 Fastify/DB；`ctx.effect` 管理 disposer |
| UI 注册生命周期 | 优先官方 slots；如用 castboardUi，按 [02-technical-design.md](02-technical-design.md) 的 registry 生命周期测试 |
| 客户端可选依赖 | client plugin 不要硬 inject 可选 host service；当 castboard 可禁用时改用 `ctx.inject`/`ctx.get` |

测试清单：

- store 迁移与仓储测试（从现有 server tests 迁入，不改 DB schema）；
- auth provider 契约测试（login/register/logout/guard/账号状态）；
- server provider 契约测试：项目/issue/设备/文件方法，HTTP 路由到服务的映射；
- 依赖图测试：缺 auth 时 server 的路由行为（若可选）或 boot 失败（若必选）；
- Playwright：登录/注册弹窗、项目管理四页、侧边栏 order=41、castboard 禁用时的行为；
- HMR：切换 provider/禁用 login client 时无残留 slot/service；
- `npm pack`/边界扫描：teamwork-client 不 import castboard、teamwork-login 不 import castboard/client、host 不 import 旧 SDK。

## 9. 分阶段实施

1. **契约**：先加 `teamwork-contract` 抽象类和类型；给现有 `teamwork` 库加一个 provider adapter，castboard 可开始注入 `ctx.teamwork`，同时保留旧 import 路径；
2. **store**：将 SQLite/migrations/仓储从 `server` 提出；现有 server 改为注入 store；
3. **auth**：将 auth 逻辑和账号服务独立；server 调用 auth service；迁移 auth routes；
4. **UI**：先建 `teamwork-login`（脱离 castboard 的登录 gate），再建 `teamwork-client`（项目管理页）；移除 castboard 中的两套 UI；
5. **清理**：castboard 不再 import teamwork SDK/组件/UI_CSS；旧 `teamwork` 库只输出兼容类型/迁移提示；更新 `imp-lark` 等消费者（若依赖 logging，改用 `eventLog`）。

## 10. 待确认

- 是否接受独立 `teamwork-store`（推荐）？
- auth HTTP routes 留在 `teamwork-server`（推荐）还是 auth 自己注册路由？
- 浏览器 API 是否从 `/api/castboard` 迁移到 `/api/teamwork`，以及要保留多久兼容别名？
- 是否提供浏览器侧 `teamwork-browser` service（多个 UI 共享 transport）还是各 UI 自己 fetch？
