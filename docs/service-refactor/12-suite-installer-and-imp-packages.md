# 12 · 套件安装壳与 imp 独立包

> 本文记录 6B 之后的包结构调整。`09`、`10` 中关于 `castboard/shell`、`castboard-imp`、`castboardUi` 的描述是当时状态，以本文为准。

## 1. 最终目录

```text
packages/
├── agent/dsh
├── castboard/
│   ├── contract/          # 只保留 castboard host/UI 协议；不再包含 imp 类型
│   ├── host/              # 唯一 /api/castboard owner
│   └── client/            # board / drawer / overlay；自己注册 sidebar + main
├── imp/
│   ├── contract/          # @meiyukichan/dsh-magica-imp-contract
│   ├── host/              # @meiyukichan/dsh-magica-imp，提供 ctx.magicaImp
│   │                      # 同时带 client 半边：设置页「我的助手」
│   └── lark/              # @meiyukichan/dsh-magica-imp-lark（独立 bundle）
├── spellbook/{contract,toolkit,event-log,agent-executor}
├── teamwork/{contract,sdk,server,store,auth,login,client}
└── suite/                 # @meiyukichan/dsh-magica-castboard；顶层安装壳
```

- `castboard/imp` 与 `castboard/shell` 不再存在；imp 与 castboard 位于同一 `packages/` 层级。
- `packages/castboard/shell` 不再存在；没有额外的 `shell` 子目录，顶层安装包就是 `packages/suite`。
- 顶层包名保持 `@meiyukichan/dsh-magica-castboard`，用户安装命令不变。
- 根 `pnpm-workspace.yaml` 与 `package.json` 的 workspaces 增加 `packages/suite`，同时继续匹配 `packages/*/*`。

## 2. 顶层安装壳

`packages/suite` 是**纯组装包**：

- host 半边 `src/index.ts` 是空 `apply`，不提供 service、不注册路由、不写业务状态。
- 不再有 client 半边，不再导出 `./client`，`dsh` 里没有 `dsh.client`。
- `dsh.bundle.patch` 指向 `cordis.patch.yml`，一次插入整套默认插件行：

  - `dsh-magica-toolkit`
  - `dsh-magica-event-log`
  - `agent-executor`
  - `dsh-magica-agent-dsh`
  - `dsh-magica-teamwork-auth`
  - `dsh-magica-teamwork-sdk`
  - `dsh-magica-teamwork-login`
  - `dsh-magica-teamwork-client`
  - `dsh-magica-imp`
  - `dsh-magica-castboard-host`
  - `dsh-magica-castboard-client`
  - 以及顶层安装壳自身 `@meiyukichan/dsh-magica-castboard`

- `package.json` 声明上述包为 `dependencies`，所以发布安装时用户只需安装
  `@meiyukichan/dsh-magica-castboard`，组件包由它带入。

## 3. imp 包

- `packages/imp/contract`：
  - 包名 `@meiyukichan/dsh-magica-imp-contract`；
  - 从 `castboard-contract` 移出 `ImpService`、`IMP_SDK_VERSION`、`ImpXmlNode`、
    `ImpChannel*`、`ImpTrackReminder` 等类型和 handshake 常量；
  - 负责 `Context.magicaImp` 的声明合并；
  - `castboard-contract` 不再导出 imp 类型，也不再依赖 React。
- `packages/imp/host`：
  - 包名 `@meiyukichan/dsh-magica-imp`；
  - 唯一 `ctx.magicaImp` provider，原 `castboard-imp`；
  - 现在带 `dsh.client` / `./client`，把原 `castboard-client` 中的「我的助手」设置页
    （`AssistantsSection`、`registry`、`styles`）迁入；
  - lark 已迁入 `packages/imp/lark`，通过 imp contract 与 `globalThis` 助手面板注册约定接入；
  - 仍只通过 `ctx.magicaTeamwork` 消费 teamwork，只通过 `ctx.magicaCastboard.links` 读取 issue 关联。

## 4. castboardUi 与侧边栏

- `ctx.castboardUi` 服务已删除；`CastboardPanel` / `CastboardUi` 类型从
  `castboard-contract` 删除。
- `castboard-client` 不再 `inject: ['castboardUi']`，不再调用 `registerPanel`；
  它直接注册 `sidebar.panellist` + `main`，与 `teamwork-client` 的做法一致。
- 设置页「我的助手」由 `imp` 自己的 client 半边注册 `settings.section`。
- 顶层壳只负责组装，不承担任何侧边栏 registry。

## 5. 验证

- 根 `pnpm typecheck`、`pnpm test`、`pnpm build` 全部通过。
- 新建最小 profile `castboard-suite-min`：
  - `package.json` 的依赖和 bundles 只包含顶层安装包 `@meiyukichan/dsh-magica-castboard`；
  - `dsh --profile` 启动后，页面出现 **Task panel**、**Projects** 侧栏；
  - Settings 内出现 **My Assistants**；
  - 浏览器无 `pageerror`。
- `castboard-6b-headless` 改为只依赖顶层安装包后，`castboard_task` 工具正常返回。
- 3080 的默认 `web` profile 未修改。

## 6. lark 迁移（6C）

- 旧 `dsh-magica-imp-lark` 已迁入 `packages/imp/lark`，包名保持 `@meiyukichan/dsh-magica-imp-lark`，仍是独立 bundle，不进入 suite 默认 bundle。
- 运行时依赖改为服务：
  - `dsh-magica-imp-contract` 提供 `ImpService` 类型和 `IMP_SDK_VERSION` 握手常量；新增 `sdkVersion`、`integrations`、`contexts`、`interactions.onInteraction` 契约面，lark 不再通过 cast 读取 imp 实现内部对象；
  - 日志使用 `ctx.magicaEventLog.createEventLogger(...)`，硬依赖只声明 `inject: ['magicaEventLog', 'magicaImp']`，与 `teamwork-client`、`teamwork-login`、`castboard-host` 的服务接法一致；
  - `resolveDshHome` 改为包内本地实现，不再 import 旧 spellbook SDK；
  - lark 插件通过 `ctx.magicaImp` 直接读取助手宿主 service，不再使用旧的 `HostFace` / `ctx.get('magicaImp')` 竞态写法；
  - `/lark-api` 通过 `ctx.inject(['webServer'], ...)` 等 webServer 就绪后注册，不再把 webServer 当作硬依赖；
  - 技能列表的 cwd 优先读 DSH 0.2 的 `workspaceRegistry.list()`，`workspace` 只作兼容 fallback；
  - 移除无消费者的 `imp-lark` 服务 provider。
- 客户端继续使用 `__IMP_REGISTER_ASSISTANT__` 向 imp 设置页注册飞书面板，入口名称改为完整包名。
- 迁移前 `/lark-api`、会话存储、飞书应用凭据和客户端面板逻辑保持不变。
- e2e 测试工具迁入 `packages/imp/lark/tools/e2e`（本地 mock Lark WS、事件注入、会话上下文解码等）；测试手册与旧报告迁入 `packages/imp/lark/docs`。
- 验证：lark 包 `typecheck`、`build`、`test` 通过（91/91）；根 `pnpm typecheck`、`pnpm test`、`pnpm build` 通过。

## 7. 服务名前缀（magica）

为避免与其他插件的全局 Cordis 服务撞名，本仓所有自有服务统一使用 `magica` 前缀：

| 旧服务名 | 新服务名 |
|---|---|
| `toolkit` | `magicaToolkit` |
| `eventLog` | `magicaEventLog` |
| `agentExecutors` | `magicaAgentExecutors` |
| `teamwork` | `magicaTeamwork` |
| `teamworkAuthHeaders` | `magicaTeamworkAuthHeaders` |
| `teamworkLogin` | `magicaTeamworkLogin` |
| `castboard` | `magicaCastboard` |
| `castboardHost` | `magicaCastboardHost` |
| `imp` | `magicaImp` |

DSH 内置服务（`webServer`、`tools`、`systemPrompt`、`slots`、`locale`、`workspaceRegistry` 等）不在此列，保持原名。
