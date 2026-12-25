# 09 · castboard 6A 审计

> 目标：castboard 彻底解耦 teamwork 业务。castboard 只通过 `ctx.teamwork` 接口消费 teamwork；不再 import 旧 `@meiyukichan/dsh-magica-teamwork`，不再实现 login/项目管理/设备列表/设备自动上报。
>
> 后续包结构调整见 [12-suite-installer-and-imp-packages.md](12-suite-installer-and-imp-packages.md)：本文中的 `castboard-imp` 已变为 `packages/imp/host`（包名 `@meiyukichan/dsh-magica-imp`），`castboard/shell` 已变为 `packages/suite` 且不再有 client 半边。以下保留 6A 当时记录。

## 1. 已确认迁出 castboard 的 teamwork 业务

| 能力 | 现在归属 | 状态 |
|---|---|---|
| 登录/注册/改密/登出 host 实现 | `teamwork-login`（`ctx.teamworkLogin`） | 已迁出 |
| 登录/注册 client UI + BFF | `teamwork-login` | 已迁出 |
| 项目管理四页 + tab 注册 | `teamwork-client` | 已迁出 |
| 项目/issue/设备/账号协议读取 | `teamwork-sdk` 的 `ctx.teamwork` | 已迁出 |
| 本地 SQLite/迁移/仓储 | `teamwork-store` | 已迁出 |
| 本地 HTTP domain/入站认证/路由 | `teamwork-server` | 已迁出 |
| 设备列表/设备管理 UI | `teamwork-client` + `ctx.teamwork` | 已迁出 |
| 项目/设备管理 BFF（`/api/castboard/projects`、`/devices`） | `teamwork-client` / `teamwork-server` | **6A 已从 castboard-host 删除** |
| 登录 BFF（`/api/castboard/auth*`） | `teamwork-login` / `teamwork-server` | **6A 已从 castboard-host 删除** |
| 设备自动上报 | `teamwork-sdk`（6A 本批迁移） | **本批完成** |

设备自动上报现在由 `TeamworkSdkProvider` 在已认证状态下执行，使用 `ctx.teamwork` 的
`teamwork.device.mine` 与 `device.sync`，并把已有设备一起带上，避免 full sync 误停其他机器。
共享 `config.json` 新增：

```json
{
  "deviceReport": false
}
```

- 缺省或 `true`：保持旧行为，启动/登录后自动上报。
- `false`：完全不上报；运行中改成 `false` 也会在下一轮检查时停止。
- 上报成功/失败仍写 `device-auto-report-ok` / `device-auto-report-failed` 事件。
- 该能力不再由 castboard host 实现，也不再由 castboard-host 读取设备列表。

保留在 castboard 内的 teamwork 消费只有两类：

1. **只读协议面**：issue/comment/attachment/workspace/账号状态等 castboard 自身业务所需读取；
2. **issue 目标选择**：`/api/castboard/issue-targets` 通过 `IssueQueryFace` 读取项目、成员和设备实例，
   仅用于创建/指派 issue，不提供项目或设备管理页面/BFF。

## 2. 6A 已完成的边界改造

### 2.1 host

- `src/pipeline/sdk-face.ts` 现在是 `ctx.teamwork` 的只读适配器：通过 Proxy 绑定嵌套 API 方法，
  不再构造/加载旧 SDK，不再 `ensureDeviceReported`；只保留只读 `auth.status()`。
- `src/index.ts` 只注入 `teamwork`、`eventLog`、`agentExecutors`、`toolkit` 等 ctx 服务，
  不再动态 import 旧 teamwork/spellbook，不再启动旧数据面/旧 imp。
- 已删除 `src/http/routes/teamwork.ts` 与 `src/http/routes/auth.ts`；`/api/castboard` 不再提供
  `/projects`、`/devices`、`/auth` 这些 teamwork 管理/登录 BFF。
- `ctx.castboard` 提供 interactions/contexts/sections/comments/links，并新增
  `registerExternalInteractions`；`ctx.castboardHost` 提供 instanceId/isWritable/links。
- 旧 castboard 的 `builtin-templates.json` 资源已随 host 包保留，旧 `imp` 资源已随 imp 包保留。

### 2.2 imp

- castboard-imp 现在独立为 `@meiyukichan/dsh-magica-castboard-imp`，提供唯一的 `ctx.imp`。
- 默认 gateway 只接收 `TeamworkServiceFace`；不 import 旧 `CastboardClient`，不自行创建客户端。
- 会话关联表通过 `ctx.castboard.links`（`table()`/`subscribe()`）读取，不再读取
  `castboard-link.json`；`castboardLinkFile` 已从 imp 源码删除。
- 事件日志、agent executor、工具注册分别走 `ctx.eventLog`、`ctx.agentExecutors`、`ctx.tools`。
- 助手会话的待决问题通过 `ctx.castboard.registerExternalInteractions` 发布。

### 2.3 目录结构

新拆出的包不再保留 package-name 重复层级：

```text
packages/castboard/contract/src/*        # 契约
packages/castboard/host/src/*            # host 实现（原 src/host 摊平，shared 已合并）
packages/castboard/imp/src/*             # imp 实现（原 src/imp 摊平）
packages/teamwork/sdk/src/*              # SDK 实现（原 src/sdk 摊平）
```

`teamwork/client/src/client`、`teamwork/login/src/client` 保留：它们是 host/client 双入口包的
标准 client 半边，与 `src/index.ts` 的 host 半边成对，不是重复嵌套。

## 3. 6A 包边界

- `castboard-contract`：`ctx.castboard` / `ctx.castboardHost` 服务定义、互动/链接/上下文/评论接口、
  旧 imp contract 类型兼容导出。无 row、无运行时代码。
- `castboard-host`：提供 `ctx.castboard` / `ctx.castboardHost`；注册 `/api/castboard` 唯一前缀；
  迁移旧 host 的 DB/link/imp storage 兼容读写；只通过适配器消费 `ctx.teamwork`。
- `castboard-imp`：提供唯一 `ctx.imp`；迁移旧 assistant/curator/context/gateway/tracks；
  gateway 只通过 `ctx.teamwork`，关联表只通过 `ctx.castboard.links`。
- 6A 不切换 3080 默认 castboard UI；6B 再做 castboard-client、`castboardUi`、顶层壳和旧 UI 删除。

## 4. 6A 验证记录

- host/imp、teamwork-sdk、castboard-contract 的 typecheck/build/test 通过；根 `pnpm typecheck`、
  `pnpm test`、`pnpm build` 通过。
- 临时 profile `castboard-6a`（3081）：
  - `GET /api/castboard/state` 返回 200，保留旧 task/issue 数据，`schemaVersion=1`，
    `version=0.2.1-alpha.10`；
  - `GET /api/castboard/projects`、`/devices/mine`、`/auth` 返回 404；
  - imp 日志显示 `gateway-installed`、`imp-external-interactions-registered`、
    `imp-context-providers-registered`，会话关联由 service 提供；
  - SDK 日志显示 `device-auto-report-ok`，默认行为保持。
- 3080 的 `web` profile 未修改。
- 6B 的 client/shell 拆分与浏览器验证见 [10-castboard-6b-client.md](10-castboard-6b-client.md)。
