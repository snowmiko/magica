# 01 · 总体方案

> 目标不是“再包一层 SDK”，而是把 madoka 从**库调用型插件**改造成**Cordis 服务拼装型插件**：每个可替换能力有 Service Definition、Provider 和 Consumer；顶层 `castboard` 只负责组装和前端壳服务。
>
> **2026-12-20 实现修正**：`teamwork-sdk` 是唯一的 `ctx.teamwork` provider，统一代理 local/remote，并由它维护 `config.json`；配置了 remote 时只连接远端，不启动本地 store/server；未配置 remote 时 local，由 SDK 自动确保本地 `teamwork-server` 与 `teamwork-store` 启动。`teamwork-server` 只是本地 HTTP 服务（domain/入站认证/路由/生命周期），不提供 `ctx.teamwork`；`teamwork-store` 仅本地持久化且不拥有 config；`teamwork-auth` 只出站 headers；`teamwork-login` 才是可选默认登录/注册/改密实现 + UI。下文中旧的 `ctx.teamworkAuth`、SDK 内置登录、`teamwork-server` 提供 `ctx.teamwork`、config 归 store 等描述均以该修正为准。

## 1. 现状问题

当前仓库的主要耦合点（已核对源码）：

| 位置 | 现状 | 问题 |
|---|---|---|
| `dsh-magica-castboard/src/index.ts` | host 动态 import `@meiyukichan/dsh-magica-teamwork`，使用 `CastboardClient` / `ensureLocalService` | castboard 依赖 teamwork 的**实现形态**；换 teamwork 实现要改 castboard |
| `dsh-magica-castboard/src/client/features/teamwork/page.tsx` | 直接 import `TeamworkPanel` | 前端跨插件值 import；UI 生命周期和 castboard 绑死 |
| `dsh-magica-castboard/src/client/design/index.ts` | 直接 import teamwork 的 `UI_CSS` | CSS/样式所有权跨插件 |
| `dsh-magica-castboard/src/host/**` | 大量 import spellbook 的 agent 注册表、event logger、HTTP 工具 | Spellbook 是 SDK 库而非服务；消费者只能 import |
| `dsh-magica-castboard/src/index.ts` | 自己挂载 teamwork 登录状态/AuthGate、注册 teamwork 侧边栏和页面 | 登录 UI 属于 teamwork，不应嵌在 castboard 壳里 |
| `dsh-magica-teamwork/src` | 同一个包内同时是 `sdk`、`server`、`client`（组件库）以及登录弹窗；server 内部把 auth/accounts/projects/issues 都挂在统一 `AppContext` | 无法独立替换 auth/server；UI 依赖 server 的数据库/HTTP 实现细节 |
| `dsh-magica-spellbook/src` | `agent` registry、event logger、HTTP/home 工具、client panel/DirectoryBrowser 都在一个库里 | agent registry 和日志是进程能力，不应靠库单例；client UI 与 host 库混在一起 |
| `dsh-magica-imp-lark`、`dsh-magica-agent-dsh`、`dsh-magica-pwa` | 直接 import spellbook 的运行时导出 | 一个公共库的演化会同时牵动所有消费者；无法通过服务替换 |

结果：

- 服务替换必须 fork 包并改 import；
- HMR/卸载时注册所有权混乱（库自带的全局状态、UI 样式、事件监听器）；
- UI 插件之间互相 import 组件，违反 DSH client 的跨插件原则；
- 依赖图以“库”为单位，不以“能力”为单位，无法表达谁提供 auth、谁提供存储、谁负责页面。

## 2. 目标与非目标

### 目标

1. **能力服务化**：用 DSH 的 `Service Definition → Provider → Consumer` 模式替代跨包运行时调用。
2. **顶层安装不变**：用户仍安装 `@meiyukichan/dsh-magica-castboard`，由它作为 bundle 一次挂载默认组件。
3. **组件可替换**：`auth`、`server`、`client`、`login`、`spellbook runtime`、`castboard server/client` 均可通过 profile patch 替换。
4. **前端注册服务化**：`castboard` 顶层提供 `ctx.castboardUi`，各客户端插件注册侧边栏面板；撤销 castboard 中内嵌的 teamwork 页面和登录 gate。
5. **去掉跨包运行时代码 import**：host 走 Cordis service；host↔browser 走 HTTP/Typert remote；类型和契约走 Service Definition 包。
6. **为事件源侧边栏留出独立壳子**：事件源侧边栏不是 castboard 内部页面，而是未来的独立插件/bundle，通过 `castboardUi` 接入。

### 非目标（本轮）

- 不改 DSH/Cordis 核心；
- 不实现事件源侧边栏（只设计）；
- 不重写 `imp` 抽象助手、`imp-lark`、`pwa`、`rune` 的业务语义；
- 不声称已经实现“超级助手 + 领域场景助手”的协同框架；
- 不一次性删除旧 `teamwork`/`spellbook` 库；迁移期保留兼容 shim，最后再弃用。

## 3. 目标架构

```
┌────────────────────── DSH Web shell (slots / locale / webServer / remote) ──────────────────────┐
│                                                                                                   │
│  Client experience shells                        Browser UI plugins                               │
│  ┌──────────────────────────────┐               ┌────────────────────────────────────────┐       │
│  │ castboard (bundle + client shell) │──provides──▶│ ctx.castboardUi                       │       │
│  │  registerPanel / 侧栏目录    │               └──────────┬───────────────┬─────────────┘       │
│  └──────────────┬───────────────┘                          │               │                     │
│                 │ inject castboardUi                       ▼               ▼                     │
│                 │                              ┌─────────────────┐ ┌──────────────────┐            │
│                 │                              │ castboard-client│ │ teamwork-client  │            │
│                 │                              │ 任务面板        │ │ 项目管理         │            │
│                 │                              └─────────────────┘ └──────────────────┘            │
│                 │                              ┌─────────────────┐ ┌──────────────────┐            │
│                 │                              │ 事件源侧边栏 (future)│ │ teamwork-login   │            │
│                 │                              │ 事件源页面      │ │ 登录/注册弹窗    │            │
│                 │                              └─────────────────┘ └──────────────────┘            │
├───────────────────────────────────────────────────────────────────────────────────────────────────┤
│  Host Cordis services                                                                             │
│                                                                                                   │
│  castboard-host ──provides──▶ ctx.castboard / ctx.castboardHost                                 │
│        │ injects: spellbook providers, teamwork services, castboard-contract                           │
│        │                                                                                          │
│  castboard-imp ──provides──▶ ctx.imp                                                              │
│        │ injects: castboard-host / castboard / teamwork / spellbook providers                     │
│        │                                                                                          │
│  teamwork-sdk ──provides──▶ ctx.teamwork（唯一 provider；维护 config.json）      teamwork-auth ──provides──▶ ctx.teamworkAuthHeaders
│        ├─ remote 配置 ──▶ 远端 HTTP
│        └─ 未配置 remote ──▶ 本地 teamwork-server（HTTP）+ teamwork-store（SQLite）
│                                                                                          │       │
│                                                                                          │       │
│  toolkit                  ──provides──▶ ctx.toolkit                                      │       │
│  agent-executor           ──provides──▶ ctx.agentExecutors                               │       │
│  event-log                ──provides──▶ ctx.eventLog                                     │       │
│        ▲ injects: spellbook-contract                                                     │       │
│        └───────── castboard-host / castboard-imp / agent-dsh / teamwork / imp-lark ──────┘       │
└───────────────────────────────────────────────────────────────────────────────────────────────────┘
```

平面划分：

| 平面 | 包 | 说明 |
|---|---|---|
| 安装/组装面 | `castboard`（bundle + client shell） | 只声明 bundle 与组件 rows，提供 `ctx.castboardUi`；不藏业务实现 |
| Host 控制面 | `castboard-host` | 任务/issue、router、runtime、board HTTP/Remote、storage lease；提供 `ctx.castboard` / `ctx.castboardHost` |
| 助手能力面 | `castboard-imp` | imp host（assistant/curator/context/gateway/tracks）；提供 `ctx.imp` |
| 协作领域面 | `teamwork-*` | 账号/认证、store、server（项目/issue/设备/文件）、前端 client/login |
| 基础能力面 | `spellbook-*` | `toolkit`（host provider）、`agent-executor`（host provider）、`event-log`（host provider）、`spellbook-contract`（契约） |
| 契约面 | `*-contract` | Service Definition + 类型 + 协议；不运行、不占 row |
| 未来扩展面 | 事件源侧边栏 | 独立事件源页面壳子；本期只设计 |

## 4. 包清单与职责

### 4.1 `castboard` 家族

| 包 | 类型 | row | 提供 | 注入 | 来源/职责 |
|---|---|---|---|---|---|
| `dsh-magica-castboard` | bundle + host/client shell | 是（bundle 自挂；见风险/Spike） | `ctx.castboardUi`（client）、`ctx.castboardRoutes`（host 路由聚合） | `slots`、`locale`（client）；`webServer`（host 注册前缀） | `cordis.patch.yml` 组装所有默认组件；client 注册服务；不再直接 import teamwork/spellbook 实现 |
| `dsh-magica-castboard-contract` | 契约包 | 否 | — | — | `CastboardService` / `CastboardHostService` / `CastboardRoutes` / `CastboardUi` 类型、panel descriptor、Remote/HTTP 类型 |
| `dsh-magica-castboard-host` | host provider | 是 | `ctx.castboard`、`ctx.castboardHost` | `teamwork`、`eventLog`、`agentExecutors`、`toolkit`、`castboardRoutes` | 现 castboard host 的 task/issue/router/runtime/board HTTP；storage lease；不包含 imp，不直接 import teamwork SDK |
| `dsh-magica-castboard-imp` | host provider | 是 | `ctx.imp` | `castboard`、`castboardHost`、`teamwork`、`eventLog`、`agentExecutors`、`toolkit`、`castboardRoutes` | 现 castboard host 的 `host/imp/**`；assistant/curator/context/interactions/gateway/tracks；通过 host 服务读取 link 关系，不读 link 文件 |
| `dsh-magica-castboard-client` | client plugin | 是 | 无（或客户端展示服务） | `castboardUi`、`slots`、`locale` | 现 castboard 前端：任务面板、board store、interaction overlay、助手设置；注册任务面板；不包含 teamwork/login UI |

> 现 castboard 的登录功能拆到 `teamwork-login`；项目管理面板拆到 `teamwork-client`；`TeamworkPanel` 组件库不再由 castboard import。

### 4.2 `teamwork` 家族

| 包 | 类型 | row | 提供 | 注入 | 来源/职责 |
|---|---|---|---|---|---|
| `dsh-magica-teamwork-contract` | 契约包 | 否 | — | — | `TeamworkService`、`TeamworkAuthHeadersService` 等协议/类型；config.json 读写归 SDK |
| `dsh-magica-teamwork-store` | 本地存储包 | 否 | — | — | SQLite 连接、迁移、账号/project/issue/device/file 仓储；不拥有 config.json；仅 local 模式由 SDK 启动 |
| `dsh-magica-teamwork-auth` | host provider | 是 | `ctx.teamworkAuthHeaders` | `toolkit` | 只提供出站 headers；默认凭据 + `/auth/token`；不负责登录/密码/入站认证 |
| `dsh-magica-teamwork-server` | 本地服务包 | 否 | —（本地 HTTP 服务） | — | 项目/issue/设备/附件领域 + 本地 Fastify 服务 + 入站认证 + 路由；不是 `ctx.teamwork` provider |
| `dsh-magica-teamwork-sdk` | host provider | 是 | `ctx.teamwork`（唯一 provider） | `teamworkAuthHeaders`、`toolkit`、`eventLog` | 统一 local/remote 代理；维护 config.json；remote 不启动本地 store/server，local 自动确保 server/store 启动 |
| `dsh-magica-teamwork-client` | client plugin | 是 | — | `castboardUi`、`slots`、`locale` | 项目管理四页、组件、样式；通过 `castboardUi.registerPanel` 注册 |
| `dsh-magica-teamwork-login` | host 账号实现 + client plugin | 是 | — | `slots`、`locale`；默认 host 账号实现按需使用 SDK | 登录/注册/改密 UI + 默认 host 账号实现；删除该包即移除默认登录/注册/密码逻辑 |

本地/远端模式：`teamwork-sdk` 读取并维护 `config.json`；有 remote 配置时只连接远端，不启动本地 store/server；未配置 remote 时 local，并由 SDK 自动确保 `teamwork-server` 与 `teamwork-store` 启动。`teamwork-server` 永远不是 `ctx.teamwork` provider。

### 4.3 `spellbook` 家族

| 包 | 类型 | row | 提供 | 注入 | 来源/职责 |
|---|---|---|---|---|---|
| `dsh-magica-spellbook-contract` | 契约包 | 否 | — | — | `ToolkitService`/`AgentExecutorRegistryService`/`EventLogService` 抽象类与共享类型；不占 row、无运行时工具 |
| `dsh-magica-toolkit` | host provider（插件） | 是 | `ctx.toolkit` | 无（或 DSH 官方 home 服务） | home/router/net/ensure-workspace 等剩余工具能力；替代直接 import toolkit 库 |
| `dsh-magica-agent-executor` | host provider（插件） | 是 | `ctx.agentExecutors` | `toolkit` | agent contract/base/registry/store；替代旧 `ensureAgentExecutors` root lazy provide |
| `dsh-magica-event-log` | host provider（插件） | 是 | `ctx.eventLog` | `toolkit` | 诊断事件日志/轮转/脱敏；按插件创建子 logger 并在 `ctx.effect` 回收 |
| `dsh-magica-spellbook-ui` | client plugin（可选） | 可暂不启用 | `ctx.spellbookUi`（可选） | `castboardUi`、`slots`、`locale` | interaction panel、DirectoryBrowser；当前仓库没有内部消费者，先冻结/不纳入默认 bundle |

> 用户要求的“三个插件”对应 `toolkit`、`agent-executor`、`event-log` 三个运行时插件；`spellbook-contract` 只是 Service Definition；`spellbook-ui` 是当前无消费者的可选 UI 插件，不强行加入默认安装。旧 `dsh-magica-spellbook` 在迁移期保留为兼容库（只给旧消费者）。

### 4.4 未来事件源侧边栏

| 包 | 类型 | 说明 |
|---|---|---|
| `dsh-magica-event-source-sidebar` | bundle + client shell（未来） | 只设计：注册 `castboardUi` 的 `事件源侧边栏` 面板，消费 `ctx.teamwork`/`ctx.castboard`；不直接 import castboard/teamwork 实现。详见 [06-event-source-sidebar.md](06-event-source-sidebar.md)。 |

### 4.5 保留并改造的现有插件

| 包 | 变更 |
|---|---|
| `dsh-magica-agent-dsh` | 仍是一个执行插件 row；不再 import spellbook 运行库，改为 `inject: ['agentExecutors']`。**当前 castboard bundle patch 会插入它（`dsh-magica-castboard/cordis.patch.yml:16-17`），复制顶层壳时必须保留/重写这一行**。 |
| `dsh-magica-imp-lark` | 仍独立；host 侧对 `imp` 可选读取，日志改为 `eventLog` 服务；client 侧继续通过自己的 `/lark-api` 与页面机制工作。 |
| `dsh-magica-rune` / `dsh-magica-pwa` | 主要迁移日志/HTTP 等 spellbook 运行库依赖；不参与本轮包拆分。 |
| `dsh-magica-index` | 0.1.2 维护线，不参与。 |

## 5. 依赖图

包依赖（`A → B` 表示 A 依赖 B 的 npm 包/服务契约）：

```
castboard-contract ──────────────────────────────┐
teamwork-contract ────────────────────────┐       │
spellbook-contract ────────────┐       │       │
                              ▼       ▼       ▼
castboard ──▶ castboard-host / castboard-imp / castboard-client
   │               │
   │               ├──▶ teamwork-server ──▶ teamwork-store
   │               ├──▶ teamwork-auth ─────▶ teamwork-store
   │               ├──▶ toolkit
   │               ├──▶ agent-executor
   │               └──▶ event-log
   ├─▶ castboard-client ──▶ castboard-contract
   ├─▶ teamwork-client ──▶ castboard-contract
   ├─▶ teamwork-login ──▶ castboard-contract
   └─▶ toolkit / agent-executor / event-log ──▶ spellbook-contract
```

（实际 npm 依赖还要包含 `@deepseek-ai/cordis`/DSH peer；图中省略。）

**约束**：

- 契约包不依赖任何 provider；provider/consumer 依赖契约包。
- 客户端 UI 插件只通过 `castboardUi`/slots/locale 以及 host 的 HTTP/Remote 协议交互；不 import 其他插件的 React 组件。
- 顶层 `castboard` 包声明所有默认组件的 npm 依赖，并在自己的 bundle patch 中插入 rows；它只做组装，不把子插件代码打进自己的 bundle。

## 6. 安装与升级

### 用户安装（不变）

```powershell
dsh plugin --profile web add @meiyukichan/dsh-magica-castboard
```

顶层包的 `cordis.patch.yml`（示意）：

```yaml
- insert:
    - id: castboard-shell
      name: '@meiyukichan/dsh-magica-castboard'
    - id: castboard-host
      name: '@meiyukichan/dsh-magica-castboard-host'
    - id: castboard-imp
      name: '@meiyukichan/dsh-magica-castboard-imp'
    - id: castboard-client
      name: '@meiyukichan/dsh-magica-castboard-client'
    - id: dsh-magica-agent-dsh
      name: '@meiyukichan/dsh-magica-agent-dsh'
    - id: castboard-teamwork-store
      name: '@meiyukichan/dsh-magica-teamwork-store'
    - id: castboard-teamwork-auth
      name: '@meiyukichan/dsh-magica-teamwork-auth'
    - id: castboard-teamwork-server
      name: '@meiyukichan/dsh-magica-teamwork-server'
    - id: castboard-teamwork-login
      name: '@meiyukichan/dsh-magica-teamwork-login'
    - id: castboard-teamwork-client
      name: '@meiyukichan/dsh-magica-teamwork-client'
    - id: castboard-toolkit
      name: '@meiyukichan/dsh-magica-toolkit'
    - id: castboard-spellbook-agent-executor
      name: '@meiyukichan/dsh-magica-agent-executor'
    - id: castboard-spellbook-event-log
      name: '@meiyukichan/dsh-magica-event-log'
```

- **不要依赖行顺序激活**：组件由 `inject` 决定；行顺序只影响默认冲突时的配置可读性。
- `castboard` 的 bundle patch 和自身 row 的先后不影响服务图；若自挂 row 不可行，fallback 是增加独立 `castboard-shell` 包（见 Spike）。
- `castboard` 的 `dsh.client` 需要声明它自身的 client 依赖包名（`dsh.client.inject` 是包依赖图，不是 Cordis `inject`）；具体列表在实现时按所需 shell 能力补全，不能把它当服务注入。

### 用户自定义/替换

1. **替换子插件**（推荐）：在 profile 的 `cordis.patch.yml` 中禁用默认 row，再插入自己的实现 row：
   ```yaml
   - id: castboard-teamwork-server
     disabled: true
   - insert:
       - id: my-teamwork-server
         name: '@my-org/dsh-teamwork-server'
         config:
           # 完整重述 config；patch 是整对象替换
           ...
   ```
   服务名 `ctx.teamwork` 不变；consumer 不用改。
2. **替换 UI 插件**：禁用 `castboard-teamwork-client`，插入自己的插件，在自己的插件中通过 `castboardUi.registerPanel` 注册。
3. **复制顶层壳改（用户主路径）**：复制 `dsh-magica-castboard` 包及 `cordis.patch.yml` 到自己的包名；直接改这份 **bundle 源文件**里的 `id` 和 `name` 对应关系，安装自己的 bundle，并从 profile 中移除原 `dsh-magica-castboard` bundle。复制后的修改不依赖 profile patch 的 name 断言，因此这里可以自然改 id/name；不要只改某一行名称然后仍用 profile patch 去覆盖原行。注意保留/重写当前 bundle 中的 `agent-dsh` 行。
4. **只改某个子插件代码**：同包名本地 link fork（保持 row name 不变），或改新包名后 disable 旧行 + insert 新行；需遵守同一 Service Definition 版本。

> 稳定 row id 是公共配置契约，发布后不要重命名；用户覆盖依赖 id。具体限制与证据见 [02-technical-design.md](02-technical-design.md)。

## 7. 迁移阶段

| 阶段 | 内容 | 可验证结果 |
|---|---|---|
| P0 | 写契约包与服务定义；Spike：自挂 bundle、`castboardUi` provider、服务替换、profile patch disable+insert | 不改变业务；`dsh plugin add` 仍可启动 |
| P1 | 抽 `teamwork-contract`、`spellbook-contract`、`castboard-contract`；provider 先包现有实现（adapter） | 老实现继续工作；新消费者可以 inject；旧 import 仍在但受标记 |
| P2 | 拆 teamwork：store → auth → server → client/login；迁移 auth 页与项目页出 castboard | castboard 不再 import `TeamworkPanel`、`UI_CSS`、`CastboardClient`；侧栏由 teamwork-client 注册 |
| P3 | 拆 spellbook：runtime + client；迁移 logger/agent registry 消费者 | castboard/agent-dsh/imp-lark 等服务化；旧库只留兼容 |
| P4 | 拆 castboard：shell bundle + castboard-host + castboard-imp + castboard-client；迁出登录/项目管理 | 顶层安装不变；`castboard` 只做组装与 `castboardUi`；imp 由 castboard-imp 独立提供；任务面板由 castboard-client 注册 |
| P5 | 清理旧包、旧 import、link 依赖；更新发布/测试文档；事件源侧边栏原型（可选） | 代码扫描无跨插件运行时代码 import；自定义替换演练通过 |

每阶段都可以在 alpha 版本中独立发布；不要把“全部拆完”作为一次不可回滚的大爆炸发布。

## 8. 验证清单

### 单元/集成

- 每个 Service Definition 有 provider 契约测试；重复 provider 抛错；缺 provider 时 consumer pending 而不崩溃。
- provider 替换测试：disable 默认 row + insert 新 row，consumer 仍工作；config 被完整替换的断言。
- service 卸载/重载：`ctx.effect` 清理；castboardUi 的 panel 注册在 slot owner 重挂时恢复、consumer 卸载时移除。
- 前端 Playwright：任务面板、项目管理、登录/注册、侧边栏顺序（order）、HMR/刷新。

### 边界检查

- 新增 repo 检查：跨插件运行时代码 import（除 Service Definition 类/type/常量）直接失败；
- `npm pack`/`npm view` 检查依赖地址无 `link:`、无意外 source 文件；
- `dsh --dump-config` 观察 rows 与覆盖关系；
- 替换演练：本地 fork 一个 UI 插件，验证 disable+insert 后页面正常。

### 兼容

- 旧 `castboard` 安装命令不变；
- 现有数据目录/SQLite schema 不变（拆 store/auth 不迁移数据库文件，只拆代码所有权）；
- 旧 `teamwork`/`spellbook` 包在过渡期保留，不破坏外部消费者；弃用前至少一个小版本发布 deprecation 提示。

## 9. 主要风险

| 风险 | 处理 |
|---|---|
| 顶层包自挂 row 不可用 | fallback：`castboard-shell` 独立包；顶层 bundle 只做组装；安装入口仍为 castboard |
| `castboardUi` 的 slot 生命周期复杂 | provider 持有 panel registry，slot owner 重挂时重放；consumer disposer 绑定 effect；用 Playwright/HMR 实测 |
| auth/server/store 循环依赖 | 推荐 `teamwork-store`；最小版 server 提供 store 且 auth 通过依赖/可选服务，禁止 hard inject 环 |
| 契约包环依赖 | 契约包只能被 provider/consumer 依赖；顶层壳允许依赖子插件，子插件不能依赖顶层壳 |
| 客户端协议仍耦合 HTTP | 把浏览器 API 明确为版本化协议；UI 插件自己拥有 transport；后续可改 Typert remote；不要让 UI import host 包 |
| 大量包/版本管理 | 统一发布版本；顶层 bundle 固定依赖范围；沿用 release-process 的 link→npm→发布→恢复 link 流程 |
| `Link:` 开发态与发布态混淆 | 发布时使用 npm ranges；发布后恢复 link；文档与脚本保证不会把 link 发布出去 |
| 旧 import 残留 | 分阶段 + boundary check；最后删除兼容库 |

## 10. 待确认的产品/技术选择

1. `teamwork-store` 是否作为正式包（推荐是；否则需要最小版的可选 auth 方案）。
2. `castboard-contract` 是否独立（推荐是；否则 3 包方案要把 Service Definition 放进 provider 并接受替换边界退化）。
3. 浏览器数据层：Phase 1 保持同源 HTTP API，还是直接迁 Typert remote？（建议 Phase 1 保留 HTTP 以降低风险，Phase 2 再评估 remote。）
4. 顶层壳是 `bundle+client shell` 自挂，还是增加独立 `castboard-shell` 包？（建议先 spike 自挂。）
5. 旧 `teamwork`/`spellbook` 兼容库保留多久、是否发布弃用版本。
6. 事件源侧边栏的 host 服务是否独立 `event-source-sidebar-contract`，还是先只消费 `ctx.castboard`/`ctx.teamwork`。
