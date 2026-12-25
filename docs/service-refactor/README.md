# Service Refactor：把 madoka 拆成 Cordis 服务插件

> 状态：**设计/规划中**，本文档描述目标架构与拆分计划，尚未开始代码重构。
> 调研基线：DSH `0.2.1-rc.5`（源码 `D:\project-code\test\deepseek-harness`）与当前 madoka `main`。

## 一句话结论

把“插件包之间的 SDK 调用”改成 **DSH 的 capability seam**：

- **Service Definition**：只声明稳定服务名、方法和类型；
- **Service Provider**：实现服务并 `ctx.provide(...)`（或继承 Service 定义类）；
- **Consumer**：只 `inject` 服务，不 import 对方的运行时代码。

`castboard` 仍然是对外安装入口，但它从“大单体插件”变成**顶层组装壳子**：位于 `packages/suite`，通过一个 bundle patch 一次挂载 toolkit/event-log/agent-executor/agent-dsh、teamwork 的 auth/sdk/login/client、独立的 imp host、以及 castboard-host/castboard-client；用户安装命令不变。安装壳本身没有 client 半边，也不提供侧边栏 registry，UI 组件直接注册自己的 slot。

## 核心决策

| 问题 | 结论 |
|---|---|
| 能否给 Cordis 服务设置 priority/序列号？ | **不能**。Cordis 没有服务优先级参数；同名 `ctx.provide` 重复注册直接抛错。顺序用 `inject` 依赖表达，列表顺序用 slot `order` 或自定义 registry 的 `order` 字段。 |
| 是否用“顶层发事件 + waterfall”来初始化其他服务？ | **不推荐作为加载机制**。事件没有重放，晚加载的监听器会错过；waterfall 是运行时决策/拦截链，不是服务注册器。用 `inject` 保证加载依赖；事件/waterfall 只做运行期策略、解析和覆盖。 |
| `castboard-host` 如何保证在 teamwork 服务之后启动？ | 它 `inject: ['magicaTeamwork']`，等待的是**提供 `ctx.magicaTeamwork` 的 provider**（`teamwork-server` 或替换实现），不是 `teamwork-contract` 契约包。`teamwork-contract` 不提供运行时服务；只加载契约行时 consumer 保持 PENDING（临时目录实测见 [02-technical-design.md](02-technical-design.md) §11）。 |
| 用户能否在 `cordis.yaml`/profile patch 里“替换某个 id 的插件”？ | **不能直接改该行的 name**：profile patch 的 `name` 必须和原行一致，否则被跳过。子插件应 `disabled: true` 禁用原行再 `insert` 新 `id + name`；**顶层 `castboard` 的最自然替换方式是复制整个包，改自己的 `cordis.patch.yml` 里的 id/name，然后安装自己的 bundle**。 |
| 服务名、事件名如何与 DSH 保持一致？ | **服务**：lowerCamelCase 语义名，如 `commandUi`、`feedbackUi`、`teamworkAuth`，不用 slash，不用全大写缩写；**事件**：lowercase kebab-case + slash 域前缀，如 `plugin-market/changed`、`tools/execute`、`castboard/panel-registered`。服务通过 `interface Context` 声明合并，事件通过 `interface Events` 声明合并并标注模式（`@mode`）。DSH 的 `ctx.logger` 已被官方占用，不改名冒用。 |
| 是否需要包间 Service Definition 包？ | 需要，但它是 **Service Definition/契约库**，不是运行时 SDK、不是插件 row；与 DSH 官方 `dsh-shell` 同理。所有运行时能力包（包括 toolkit）必须是插件；只有契约包是必要例外。 |
| `castboard` 安装方式是否改变？ | **不变**：仍是 `dsh plugin --profile web add @meiyukichan/dsh-magica-castboard`；安装后由顶层 bundle 挂载所有默认组件。 |
| 前端如何注册侧边栏？ | 不在顶层壳提供 registry；组件自己注册 `sidebar.panellist` 和 `main` 既有 slot。`castboard-client` 注册任务面板，`teamwork-client` 注册项目管理，事件源侧边栏插件也直接注册自己的 slot。DSH 物理侧边栏只有既有的 `sidebar.panellist` 等 slot，插件不能凭空新增物理槽位。 |

## 文档地图

| 文档 | 内容 |
|---|---|
| [01-overall-plan.md](01-overall-plan.md) | 总体方案：目标架构、包清单、依赖图、安装与自定义、迁移阶段、测试与风险 |
| [02-technical-design.md](02-technical-design.md) | 技术细节：Cordis 服务/事件/waterfall/加载顺序、服务契约、配置替换与校验；其中 `castboardUi` 方案最终由 12 取代 |
| [03-teamwork-split.md](03-teamwork-split.md) | teamwork 的 contract / store / auth / server / client / login 拆分 |
| [04-spellbook-split.md](04-spellbook-split.md) | spellbook 拆成 toolkit、agent-executor、event-log 三个插件，以及 contract 与可选 UI |
| [05-castboard-split.md](05-castboard-split.md) | 历史设计：castboard 拆成 imp / host / client 三个功能插件、顶层壳与 `castboardUi` 页面服务；最终见 12 |
| [06-event-source-sidebar.md](06-event-source-sidebar.md) | 未来事件源侧边栏页面壳子的设计；本期只设计不实现 |
| [07-migration-and-release.md](07-migration-and-release.md) | 分阶段迁移、兼容、发布顺序、验收与回滚 |
| [plugin-inventory.md](plugin-inventory.md) | **插件清单（历史上按 6A 名称记录）**：所有契约包/插件包的完整名称、提供服务、硬/可选依赖与默认 bundle 组合 |
| [12-suite-installer-and-imp-packages.md](12-suite-installer-and-imp-packages.md) | **最终包结构**：`packages/suite` 纯安装壳、`packages/imp/{contract,host}`，以及移除 `castboardUi` 后各组件的 slot 自注册 |

## 目标包地图（建议）

### 运行插件（有 row，可启停/替换）

| 包 | 作用 |
|---|---|
| `@meiyukichan/dsh-magica-castboard`（`packages/suite`） | **纯组装安装壳**：host 半边空插件，无 client 半边、无 `castboardUi`；通过 bundle patch 一次挂载整套默认插件；用户只安装它 |
| `@meiyukichan/dsh-magica-castboard-host` | castboard host 控制面 provider：任务/issue、router、runtime、storage lease、HTTP/Remote |
| `@meiyukichan/dsh-magica-imp`（`packages/imp/host`） | imp 助手 provider + 「我的助手」client 半边：assistant、curator、context、gateway、tracks；提供 `ctx.magicaImp` |
| `@meiyukichan/dsh-magica-castboard-client` | 任务面板、交互 overlay 等 castboard 前端；自己注册 `sidebar.panellist` + `main` |
| `@meiyukichan/dsh-magica-teamwork-sdk` | **唯一的 `ctx.magicaTeamwork` provider**：统一代理 local/remote，维护 `config.json`；remote 不启动本地 store/server，local 自动确保本地 server/store 启动 |
| `@meiyukichan/dsh-magica-teamwork-auth` | 出站请求 headers provider（`ctx.magicaTeamworkAuthHeaders`；可替换为纯 headers） |
| `@meiyukichan/dsh-magica-teamwork-store` | 本地 SQLite/迁移/仓储（仅 local，由 SDK 启动；不拥有 config） |
| `@meiyukichan/dsh-magica-teamwork-server` | 本地 HTTP 服务：domain、入站认证、路由、本地服务生命周期（不是 `ctx.magicaTeamwork` provider） |
| `@meiyukichan/dsh-magica-teamwork-client` | 项目管理前端；自己注册 `sidebar.panellist` + `main` |
| `@meiyukichan/dsh-magica-teamwork-login` | 可选默认 host 账号登录/注册/改密/登出实现 + client UI；删除即移除默认账号逻辑 |
| `@meiyukichan/dsh-magica-toolkit` | host provider（插件）：提供 `ctx.magicaToolkit`，封装 home/router/net/ensure-workspace 等剩余工具能力 |
| `@meiyukichan/dsh-magica-agent-executor` | host provider（插件）：提供 `ctx.magicaAgentExecutors` |
| `@meiyukichan/dsh-magica-event-log` | host provider（插件）：提供 `ctx.magicaEventLog` |
| `@meiyukichan/dsh-magica-spellbook-ui`（可选） | interaction panel、DirectoryBrowser 的 client UI 插件；当前无内部消费者，暂不纳入默认安装 |
| `@meiyukichan/dsh-magica-event-source-sidebar` | 未来事件源页面壳子（本期只设计） |

### 契约包（没有 row）

| 包 | 作用 |
|---|---|
| `@meiyukichan/dsh-magica-castboard-contract` | `ctx.magicaCastboard` / `ctx.magicaCastboardHost` 的 Service Definition、wire 与 interaction protocol 类型 |
| `@meiyukichan/dsh-magica-imp-contract` | `ctx.magicaImp` 的 Service Definition、IMP_SDK_VERSION、imp 交互/轨道/频道类型 |
| `@meiyukichan/dsh-magica-teamwork-contract` | `ctx.magicaTeamwork` / `ctx.magicaTeamworkAuthHeaders` 的 Service Definition、协议类型、端点表、配置类型 |
| `@meiyukichan/dsh-magica-spellbook-contract` | Service Definitions（`ToolkitService`、`AgentExecutorRegistryService`、`EventLogService`）与共享类型；不提供运行时能力 |

> 契约包**不是运行插件**：不声明 `dsh.bundle`，没有 row。它是 DSH 里 Service Definition 的归属；如果把它塞进壳子或子插件，会造成 npm 依赖环和“替换 provider 时类型跟着实现走”的问题。

## 与用户想法的对齐

| 用户提出的点 | 采纳方式 |
|---|---|
| 去掉所有旧 SDK 调用依赖 | 采纳：不再依赖旧 monolith SDK 运行库；所有运行时能力（包括 teamwork 的 local/remote 代理）都是插件，通过 provider/consumer 服务协作；`teamwork-sdk` 本身是新的 `ctx.magicaTeamwork` provider 插件。客户端→host 继续通过 HTTP/Typert 边界。 | 
| teamwork 拆成 auth/sdk/server，再加 login/client | 采纳为 `teamwork-contract` + `teamwork-sdk`（唯一 `ctx.magicaTeamwork` provider，统一 local/remote）+ `teamwork-auth`（出站 headers）+ `teamwork-store` + `teamwork-server`（本地 HTTP 服务）+ `teamwork-client` + `teamwork-login`。旧 `teamwork` monolith 只作兼容/工具。 |
| spellbook 拆成三个 | 采纳为三个运行时插件：`toolkit`、`agent-executor`、`event-log`；`spellbook-contract` 只放 Service Definition；`spellbook-ui` 作为无当前消费者的可选 client 插件单列。 |
| castboard 拆成三个 | 最终为 **imp / host / client 三个功能插件**（`imp/host`、`castboard-host`、`castboard-client`）；旧 `dsh-magica-castboard` 保留为 `packages/suite` 的纯组装安装壳，另设 `castboard-contract` 与 `imp-contract` 契约包（不占 row）。 |
| castboard 顶层组装壳子，安装尽量不变 | 采纳：旧包名 `dsh-magica-castboard` 保留；包位于 `packages/suite`，通过 bundle patch 一次挂载默认组件；用户只安装它。 |
| 顶层提供多个侧边栏位置，castboard/teamwork 各自注册 | 不采纳独立 registry：删除 `castboardUi`，组件直接注册 `sidebar.panellist` + `main`，与 teamwork-client 一致。 |
| 顶层服务注册后发事件，waterfall 去注册其他服务 | **部分不采纳**：加载顺序用 `inject`；waterfall 只用于面板/鉴权等运行期决策；不把启动注册建立在事件上。 |
| 用户拿回插件改后替换 cordis.yaml 的 id | 采纳：**复制顶层 `castboard` 包后，用户可直接改自己 bundle patch 里的 id/name，安装自己的 bundle**；不使用原顶层 bundle 即可。只替换某个子插件时才走 disable 旧行 + insert 新行。 |
| 事件源侧边栏是一个新壳子，暂不实现 | 采纳：单列设计文档，作为可选的独立 bundle；未来直接注册官方 slots，不再依赖 `castboardUi`；不侵入 castboard-host / imp。 |

## 实施前必须先验证的 Spike

1. 顶部 `castboard` 包作为 **bundle + 自挂 row** 是否在 0.2.1-rc.5 正常工作（DSH 自己的 `@deepseek-ai/dsh-web-app` 已在 bundle patch 中自挂 row，证据见 `packages/bundle/web-app/cordis.patch.yml` 的 `web-runtime` 行；但仍需用 madoka 包名实测）。
2. `castboardUi` 的 provider 在 `slots` 声明/重挂时是否能正确重放全部 panel 注册，并且消费者卸载时 disposer 干净。
3. `teamwork-auth` / `teamwork-store` 的启动图是否无环，且现有 SQLite schema 不需分库。
4. 顶层 bundle 的依赖闭包是否能让 `dsh plugin add @meiyukichan/dsh-magica-castboard` 一次安装所有子包并正确校验每个子包的 DSH peer。
5. 替换 provider 的 profile patch（disable + insert）能在真实 profile 中生效，且 `dsh --dump-config` 可见。

> 这些 spike 不改变最终架构；如果某项不成立，文档对应处给出 fallback（例如 top-level shell 拆成单独 `castboard-shell` 包、或把 store 并入 server）。
