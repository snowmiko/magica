# 07 · 迁移与发布方案

> 本文只规划迁移，不执行迁移。目标：每一步都可回滚、可测试，不把“全部拆完”作为一次大爆炸发布。发布流程沿用 [../release-process.md](../release-process.md)（版本、workspace 发布、发布 tag；当前流程以该手册为准）。
>
> **已落地批次**：`teamwork-contract`、`teamwork-auth`（出站 headers，可纯 headers 替换）、`teamwork-sdk`（**唯一的 `ctx.teamwork` provider**，统一代理 local/remote，并维护 `config.json`）。真实旧 server fixture 的 51 个协议端点与非登录原子/组合接口饱和测试已通过。配置了 remote 时只连接远端，不启动本地 store/server；未配置 remote 时由 SDK 自动确保本地 `teamwork-server` + `teamwork-store` 启动。`teamwork-login` 的可选默认 host 账号登录/注册/改密/登出实现（`ctx.teamworkLogin`）与 client UI（登录/注册弹窗 + BFF `/api/teamwork/auth`）已完成，并经真实本地 server 流程验证；删除该包即移除默认 host 登录逻辑，账号读取仍留在 SDK/server。本地 `teamwork-store`、`teamwork-server` 已实现：store 拥有 SQLite/迁移/仓储，server 拥有本地 HTTP/domain/入站认证/路由/生命周期；SDK 在 local 模式确保二者启动，remote 模式不启动。新 server 已通过 51 个逻辑接口饱和测试；3081 与 3080 均完成真实验收（3080 使用新 SDK 自动启动的新 server 与 store）。

## 1. 迁移原则

1. **契约先行，物理拆包后置**：先把 service contract、provider adapter、consumer 注入做好；文件搬家是最后一步。
2. **旧入口兼容**：旧的 `dsh-magica-teamwork`、`dsh-magica-spellbook`、`dsh-magica-castboard` 导出/安装路径在一段 alpha 周期保留；新包从依赖图上层开始替换。
3. **唯一 owner**：
   - 每个 Cordis 服务只有一个 provider（重复 `provide` 会抛错）；
   - `/api/castboard` 前缀只有一个 `webServer.register` owner；
   - SQLite/迁移/写入 lease 只有一个 owner（本地 DSH in-process 或独立 server 二选一）；
   - imp 的 link 关系只通过 board/host 服务读取，不直接读 link 文件。
4. **显式 actor**：任何涉及权限的 service 方法必须接收 actor/scoped context，不能从进程全局状态推断当前用户。
5. **不在本轮实现事件源侧边栏**：只保留设计文档与命名约定。
6. **发布/开发统一**：开发态 internal dependency 使用 `workspace:*`；`pnpm publish` 会把它们写成具体版本，不再切 npm ranges 或恢复 `link:`。

## 2. 阶段计划

### P0：契约与 Spike（不改业务行为）

交付：

- `teamwork-contract`（Service Definition：`teamwork`、`teamworkAuth`、`teamworkStore` 或等效 contract）、`castboard-contract`、`spellbook-contract` 的抽象/类型；
- `castboard` UI 页面服务的契约（`castboardUi`）和至少一个 slot 注册 Spike；
- `castboard` 顶层 bundle 自挂 row 的 Spike（参考 DSH `web-app` 自挂自己）；
- 服务替换/禁用演练与测试。

验收：

- 顶层 `dsh plugin add` 仍可启动；
- 重复 provider/保留旧 provider 的冲突行为有测试；
- `castboardUi` 注册/卸载/重复 id/HMR 有最小测试；
- 文档/配置示例可运行（包括用户复制顶层 bundle 替换路径）。

### P1：旧实现外包服务（adapter，不搬文件）

交付：

- 在现有 **castboard** 中提供 `ctx.castboard`（补全现有不完整 face）、`ctx.castboardHost`（或等价 lease/board face）、`ctx.imp`（唯一的 imp provider）；
- 在现有 **spellbook** 实现外套 `ctx.agentExecutors` / `ctx.eventLog` provider adapter（或先由新 `agent-executor`/`event-log` 插件包装旧实现）；
- 在现有 **teamwork** host 侧提供 `ctx.teamwork`/`ctx.teamworkAuth`/`ctx.teamworkStore` 的 adapter；
- 旧函数/import 仍可用，并在调用处记录迁移标记。

验收：

- 服务和旧 API 并存时不会双注册；重复 provide 报错被测试捕获；
- actor 参数从第一天进入 service 接口（不允许把 CurrentUser 放进全局）；
- 单 DB owner、单 route prefix、单 lease 约定有测试；
- castboard 当前 685 个测试和 teamwork/agent-dsh 相关测试仍通过（adapter 层）。

### P2：消费者迁移（从 castboard 开始）

交付：

- castboard host 不再动态 import teamwork SDK、不再 `ensureDataPlane`；改为 `inject: ['teamwork']`（以及 `teamworkAuth`/`teamworkStore` 按需）；
- castboard 不再 import spellbook logger/registry 值；改为 `inject: ['eventLog','agentExecutors']`（或 `ctx.inject` 可选）；
- agent-dsh/imp-lark/pwa/teamwork 的 spellbook 运行时 import 逐项迁移；
- castboard 内部补齐 `castboard`/`castboardHost` service face；imp 从读 link 文件改为 `castboardHost` 查询；
- 约 20 组 `SdkFaces` 能力逐一改为 teamwork service 调用，最后删除 `sdk-face.ts` / `ensureDataPlane`。

验收：

- `castboard`/`teamwork`/`spellbook` 的 host 源码无跨包运行时代码 import（除 contract/type）；
- 新增 actor 并发测试、DB 单 owner 测试、route 单前缀测试、lease 测试；
- 现有关键流程（创建项目/issue、评论、派发、验收、附件、登录、imp 交互）端到端通过；
- 性能/错误处理不回退（事件边界 catch、clock/timer/effect 清理）。

### P3：物理拆包（先 teamwork，再 spellbook，再 castboard）

建议顺序：

1. **teamwork**：`teamwork-store` → `teamwork-auth` → `teamwork-server` → `teamwork-login` → `teamwork-client`；原来的 `teamwork` 包保留为兼容/远端 SDK/CLI；UI 登录和项目页从 castboard 移除；
2. **spellbook**：`spellbook-contract` → `toolkit` → `agent-executor` → `event-log`；保留旧 `spellbook` 兼容出口；client UI 是否独立另议；
3. **castboard**：`castboard-host` → `castboard-imp` → `castboard-client` → 顶层 `castboard` 变壳；`imp` provider 从旧 monolith 移到 `castboard-imp`（不能双 provider）；
4. **顶层 bundle**：旧 `dsh-magica-castboard` 的 `cordis.patch.yml` 改为插入 host/imp/client + agent-dsh + teamwork/spellbook 组件 rows；旧业务 import 删除。

验收：

- 顶层安装命令与现有 profile 升级路径可用；
- 用户复制顶层包改 id/name 后能安装（演练）；
- 子插件 disable/insert 替换演练；
- 旧包 disable + 新包启用之间无重复 service/route/lease；
- 客户端 module bundle 契约（loader 闭包、无 sourcemap、无 Node 依赖泄漏）逐包测试。

### P4：清理与弃用

- 旧 `dsh-magica-teamwork` / `dsh-magica-spellbook` 的运行时代码 import 归零后，发布 deprecation 提示并保留一个版本；
- 删除重复的 `sdk-face`、`ensureDataPlane`、castboard 内 login/teamwork UI；
- 更新 README、发布手册、包地图、测试门；
- 移除临时兼容 re-export（如果外部无消费者）。

### P5：事件源侧边栏原型（可选，另立任务）

- 按 [06-event-source-sidebar.md](06-event-source-sidebar.md) 设计实现；
- 先只读页面/模拟数据，再做 host `eventSources` 服务与安全动作；
- 不纳入 castboard 默认 bundle。

## 3. 发布策略

### 3.1 版本与包

- 采用统一 alpha 版本线（例如下一次 `0.2.1-alpha.11` 或由发布负责人指定）；新包和旧包各自在 package.json 版本；顶层 `castboard` 版本仍可由用户可见安装命令决定；
- 发布顺序示例（待契约包实际名单确定）：

```
spellbook-contract
  → toolkit / agent-executor / event-log
teamwork-contract（contract）
  → teamwork-store → teamwork-auth / teamwork-server
  → teamwork-login / teamwork-client
castboard-contract（contract）
  → castboard-host → castboard-imp / castboard-client
  → castboard（bundle + shell）
```

（按依赖边，不按 Cordis row 顺序；provider 先发布/可解析后，再发布 consumer；consumer 的 workspace 依赖在 tarball 中写成具体版本。）

- 内部依赖统一使用 `workspace:*`；发布前按 [release-process.md](../release-process.md) 先发布无内部依赖的 contract/provider，再发布 consumer；全部发布后 tag；不需要切换/恢复 `link:`；
- 顶层 `castboard` 必须继续通过 `dsh plugin add @meiyukichan/dsh-magica-castboard` 安装；其内部组件依赖由顶层包依赖闭包安装，**不要要求用户逐个安装组件**；
- 旧包兼容层（teamwork/spellbook/castboard old）如果发布，必须标明 deprecated；不能让旧包与新包同时作为 active bundle 造成重复 service/route。

### 3.2 自定义/替换发布（用户复制顶层壳）

- 用户复制 `dsh-magica-castboard` 后，用自己的包名/id/name 组装自己的 bundle；**不需要**通过 profile patch 改原行 name；
- 原 top-level bundle 必须从 `dsh.profile.bundles` 移除或禁用全部原 rows，避免相同 service/route/lease 冲突；
- 顶层壳的版本与内部组件的 Service Definition 版本必须兼容（peer/contract version）；跨大版本不兼容时给出明确启动错误，不静默运行。

## 4. 关键验收门槛（来自审计）

| 风险 | 必须有的测试/门禁 |
|---|---|
| actor 串号 | 多账号并发调用 service / HTTP，验证 actor 不串；未带 actor 的权限方法 fail-loud |
| DB 双写 | 本地 in-process/standalone server 模式互斥；单实例锁；迁移 owner 测试 |
| route 前缀 | 整个进程只有一个 `/api/castboard` 注册；重复注册测试；route 聚合分发 |
| lease | 非 owner 写入拒绝；board/host 单 lease；imp 不绕过 |
| imp 文件耦合 | imp 不再 import/readLinkTable 文件；link 查询通过 host service；测试替换 fake |
| 可选 client service | 禁用一个服务 provider 时 client boot 不因 PENDING 失败（`ctx.inject`/`ctx.get`/能力位） |
| 页面服务 | sidebar/main 成对注册、重复 id 抛错、consumer/watcher/HMR 生命周期 |
| SDK 残留 | 扫描 host/imp/teamwork 的 lib/source 无 SDK/local-service import；`sdk-face` 删除 |
| 契约漂移 | 每类 contract 只保留一份（wire/interaction/permissions/roles）；跨包类型测试 |
| 用户自定义 | 复制顶层 bundle 改 id/name 安装；子插件 disable+insert；`--dump-config` |
| 客户端 bundle | 每个 client 包 DSH loader 闭包工厂、平台 external、无 Node-only import、无 map |
| 数据兼容 | SQLite schema/user_version、credentials v2、castboard link、imp storages 读写兼容 |

## 5. 影响最大的测试（需要预留工作量）

- `castboard/tests/sdk-face.test.ts`：约 20 组 SDK 能力的形状/fallback，删除 SDK 后要改为 service contract 测试；
- `castboard/tests/host.test.ts`、`client-endpoints.test.ts`、`panel-contract.test.ts`：auth 路由、`/api/castboard` 前缀、overlay、侧栏图标/样式；
- `castboard/tests/imp/assembly.test.ts`、`interactions/service-client.test.ts`：imp 的 castboard service/provider 与 link 读取；
- `castboard/tests/agent-phase2.test.ts`、`imp/interactions/multi-select.test.ts`：spellbook agent registry 直接 import；
- `castboard/tests/bundle.test.ts`：client 闭包契约测试要复制到新 client 包；
- teamwork 的 contract/sdk/auth/migrate 测试：endpoint owner、credential v2、schema 迁移 owner；
- `spellbook/tests/agent/registry.test.ts`：root lazy service 语义改变；
- `imp-lark/tests/service.test.ts` + `imp/tests/contract.test.ts`：imp 服务拆分/版本握手；
- 当前没有 `teamwork/src/client` UI 行为测试：项目页/登录迁出前需要补 Playwright 或组件集成测试。

## 6. 迁移期兼容策略

- **旧包路径**：`@meiyukichan/dsh-magica-spellbook/agent`、`@meiyukichan/dsh-magica-teamwork`、castboard 旧导出保留 re-export，但内部转调新 service/adapter；打 log 警告；
- **旧安装**：`dsh-magica-castboard` bundle 仍保留，默认行逐步切到新组件；profile 的旧 rows 不要与新 rows 同时激活；
- **旧数据**：
  - SQLite `user_version=1` 不改变 schema owner；
  - credentials v2 / castboard link / imp storages 读路径兼容；
  - 如必须写迁移，先加只读 read-through，再后台迁移；不在拆包 PR 里改格式；
- **旧 UI**：登录/项目管理页迁出时，先保留旧组件导出（deprecated）一个版本；新插件使用 `castboardUi`/正式 slots；两套 UI 不要同时挂到同一个 sidebar id。

## 7. 回滚

- 当前/旧 castboard 作为 monolith 可在一段时间内重新启用；回滚操作：
  1. 禁用新 `castboard-*` rows 或移除新 bundle；
  2. 重新启用旧 `dsh-magica-castboard` 行/旧 bundle；
  3. 确认无旧服务与新服务同时提供（否则先禁用），清理 route/lease；
- 回滚前确认 DB 没被新组件做不可逆迁移；我们的方案要求 DB owner/schema 不变，直到独立迁移阶段。
- 发布回滚遵循 npm 版本不可覆盖：发新 alpha 修复，不重发同一版本。

## 8. 实施前决策

1. 是否采用 `castboard-host` / `castboard-imp` / `castboard-client` 三功能插件（用户确认至少三个）；`castboard-contract` 契约包是否独立（推荐是）。
2. `teamwork-store` 是否独立；若独立，SQLite/迁移归它；若不独立，选择哪个 owner 及 DB 模式。
3. 页面服务最终名固定为 `castboardUi`（与 DSH `commandUi`/`feedbackUi` 风格一致）；如果需要改成页面专用名（如 `castboardPages`），必须在实现前统一，不得两套并存。
4. 浏览器数据层保留 `/api/castboard` 聚合前缀多久；teamwork 新 API 前缀 `/api/teamwork` 是否同时提供。
5. `imp` 服务是否只由 `castboard-imp` 提供（推荐）；旧 castboard 过渡期如何避免重复提供。
6. 旧 `teamwork`/`spellbook`/castboard 兼容层保留一个还是两个 alpha；外部消费者清单。
7. `spellbook-ui` 是否有外部消费者；没有则冻结，不纳入默认 bundle。

## 9. 总结（给实施者）

1. **先修接口语义**：actor、单 DB owner、单 route prefix、单 lease、imp link 查询；
2. **再加服务适配器**：`castboard`/`castboardHost`/`imp`、`teamwork`/`teamworkAuth`/`teamworkStore`、`agentExecutors`/`eventLog`；
3. **再切消费者**：castboard/agent-dsh/teamwork/lark/pwa；
4. **最后搬文件**：teamwork → spellbook → castboard → 顶层壳；
5. **发布/收尾**：按 release 手册先发 provider/contract，再发上层；完成后 tag；workspace 依赖始终是 `workspace:*`，由 `pnpm publish` 写入具体版本；
6. **事件源侧边栏**：暂不实现，只保留 [06-event-source-sidebar.md](06-event-source-sidebar.md) 设计。
