# 14 · ultra 插件详细设计（实现级）

> 状态：**待实现**。本文是 `@meiyukichan/dsh-magica-imp-ultra`（`packages/imp/ultra`）的实现级详细设计。  
> 基础设计见 [05-ultra-plugin-and-event-bus](05-ultra-plugin-and-event-bus.md)、[06-group-context-and-role-protocol](06-group-context-and-role-protocol.md)、[04-imp-transport-and-track-provisioning](04-imp-transport-and-track-provisioning.md)、[07-existing-assistants-and-lark](07-existing-assistants-and-lark.md)。  
> Teamwork 表和 HTTP 协议分别以 [db/README](db/README.md)、[api/README](api/README.md)、[decisions](decisions.md) 为准。  
> **本文不实现插件代码**；它把事件桥、track 生命周期、组上下文、`imp_response`、本地存储、恢复和测试方案细化到可直接实现的粒度。

## 1. 目标、边界与术语

### 1.1 目标

ultra 插件是安装在各 DSH 实例上的**本地桥**，只做六件事：

1. 向 Teamwork 上报本实例的 imp assistant 目录；
2. 轮询 Teamwork 账号级 `discussion_event` 事件流；
3. 把 `track.create` 变成 imp track，并把成员置为 ready；
4. 把 `message` 变成 `imp.messages.send`，把 `track.retire` 变成本地退役；
5. 为 `transport='ultra'` 注册讨论组上下文；
6. 接住 `imp_response`，校验组内目标后写回 Teamwork `message` 事件。

它必须复用 imp 的 app、track、issue、session、persona、库、skills、记忆；复用 Teamwork SDK 的鉴权和 HTTP 客户端。

### 1.2 非目标（v1）

- 不创建第二个 assistant runtime，不复制 Lark/其他 app；
- 不读/写 `imp-tracks.json`、`lark-sessions.json` 或 castboard 评论表；
- 不调用 imp 的内部 `ensureIssue`，不在 `track.create` 阶段创建主 issue；
- 不把讨论组消息塞进 castboard 的 issue/comment 轮询；
- 不在 ultra 插件内实现 Teamwork 数据库或本地 HTTP server；这些由 `packages/teamwork/store` 和 `packages/teamwork/server` 负责；
- 不重新定义助手库、知识库、persona 或 skills；
- 不实现 `at=all` / fan-out；
- v1 不处理 `interaction`（approval/question）卡片；需要审批的工具不应依赖 ultra 组会话；
- 管理 UI、人类讨论组页面、知识库配置属于独立里程碑，不能反向成为事件桥的依赖。

### 1.3 术语

| 术语 | 含义 |
|---|---|
| **ultra assistant** | 本插件上报的本实例 imp app；身份键是 appId |
| **group / discussion** | Teamwork 讨论组；`discussionId` 是全局 UUID |
| **group track** | 某个 assistant 在该讨论组的 `transport='ultra'` 的 imp track |
| **member** | 讨论组成员：assistant（appId）或 human（Teamwork 账号） |
| **ultraimp / sceneimp** | assistant 在某一个讨论组内的角色，不是 app 的永久属性 |
| **Teamwork account** | ultra 插件自己的 Teamwork 上报账号，由 `magicaTeamwork.accountId` 提供 |
| **instance** | 本 DSH 实例的 `imp.instance()`，不是 Teamwork `mineInstance` |
| **trackId** | imp track 标识；只用于本地路由，不进入模型可见的组上下文 |
| **eventId** | Teamwork 事件幂等键；message 事件同时作为 imp `msgId` |
| **member ready** | assistant 的组 track 已创建并回写 Teamwork |

## 2. 包、依赖和注入

### 2.1 包结构

```text
packages/imp/ultra/
├── package.json
├── cordis.patch.yml
├── README.md
├── src/
│   ├── index.ts                 # name / inject / apply / wiring
│   ├── config.ts                # 配置解析和边界
│   ├── runtime.ts               # 单例运行态、启动/停止、timer/inflight
│   ├── report.ts                # assistant snapshot 上报
│   ├── event-loop.ts            # cursor、拉取、批处理、退避、blocked 状态
│   ├── event-processor.ts       # track.create / message / track.retire
│   ├── team/
│   │   └── client.ts            # 对 magicaTeamwork 的类型化薄封装
│   ├── store/
│   │   ├── groups.ts            # 群/成员/track 内存态 + groups.json
│   │   ├── cursor.ts            # 账号级 event-cursor.json
│   │   ├── atomic.ts            # 临时文件 + rename
│   │   └── types.ts             # 本地存储 schema
│   ├── context/
│   │   └── group.ts             # transport=ultra 的 custom context
│   ├── outbound.ts              # imp_response 目标校验 + Teamwork 写回
│   ├── attachments.ts           # 入站下载、出站上传、路径安全
│   └── log.ts                   # 事件日志封装
└── tests/
```

`package.json` 建议：

```json
{
  "name": "@meiyukichan/dsh-magica-imp-ultra",
  "type": "module",
  "main": "./lib/index.js",
  "types": "./lib/types/index.d.ts",
  "exports": {
    ".": {
      "types": "./lib/types/index.d.ts",
      "import": "./lib/index.js",
      "default": "./lib/index.js"
    },
    "./package.json": "./package.json"
  },
  "dsh": {
    "bundle": {
      "patch": "./cordis.patch.yml"
    }
  },
  "files": ["lib", "cordis.patch.yml", "README.md"]
}
```

v1 是 **host-only 插件**：不需要 `dsh.client`，不生成 `lib/client.js`。人类页面/管理 UI 如放在同包，未来再增加 client 半侧和 `exports["./client"]`。

### 2.2 Cordis 注入

```ts
export const name = '@meiyukichan/dsh-magica-imp-ultra'
export const inject = ['magicaImp', 'magicaTeamwork', 'magicaEventLog'] as const
```

- `magicaImp`：`packages/imp/host` 的 `ImpService`；
- `magicaTeamwork`：`packages/teamwork/sdk` 提供的 Teamwork 服务；本地模式自动启动 local server，ultra 不自己启动；
- `magicaEventLog`：使用统一的 `createEventLogger('dsh-magica-imp-ultra')`，不直接 `console.*`。

不要在 ultra 包中 import `@meiyukichan/dsh-magica-teamwork-sdk` 或 `...-server` 的实现类；只使用 contract 中的服务类型和 `ctx.magicaTeamwork`。

### 2.3 `cordis.patch.yml`

```yaml
- insert:
    - id: dsh-magica-imp-ultra
      name: '@meiyukichan/dsh-magica-imp-ultra'
      config:
        pollIntervalMs: 3000
        pollLimit: 500
        reportIntervalMs: 60000
```

配置只描述桥的运行参数；**不在这里配置 `instance`、`accountId`、Teamwork token 或服务器地址**，这些必须来自实际运行态。

## 3. 运行时拓扑

```text
                Teamwork (remote or local server)
                 │  assistant.report            │  event.list/cursor
                 │  discussionMember.ready     │  message.send
                 │  discussion/member.list     │  file.upload/download
                 ▼                              ▼
┌─────────────────────────────────────────────────────────────┐
│                  ultra 插件 (host-only)                       │
│  ReportLoop ──────────────┐                                 │
│  EventLoop ── EventProcessor ── TrackProvisioner            │
│      │             │                │                       │
│      └──── store/groups.json/event-cursor.json ─────────────┘   │
│  ContextProvider (transport=ultra)                            │
│  Outbound (imp_response via messages.onResponse('ultra'))     │
└──────────────────────┬──────────────────────────────────────┘
                       │ imp service
                       ▼
                 imp host / assistant apps / tracks / sessions
```

运行态原则：

- **一个 EventLoop**，顺序处理事件；不要把同一事件流并行处理；
- **一个 ReportLoop**，上报与轮询互不阻塞；报告失败不影响事件处理；
- **一个组/成员/track 内存索引**，`render` 是同步读取；
- **一个 Teamwork 账号级 cursor**，不按 group 分 cursor；
- **一个本地写队列**：groups/cursor 写入串行化，避免 JSON 半写；
- 不建立 SSE/WebSocket；使用 `setTimeout` 链式轮询，全部 timer 由 `ctx.effect` 回收。

## 4. 账号、实例和 assistant 身份

| 数据 | 来源 | 备注 |
|---|---|---|
| Teamwork account | `magicaTeamwork.accountId` | 上报 assistant 的账号；账号为空时不报、不拉事件 |
| instance | `imp.instance()` | 必须与 imp 主 issue 的实例同源；解析不到时等待/重试；不要用 `magicaTeamwork.mineInstance` 替代 |
| assistantId | `imp.apps.list()` 的 `appId` | imp appId；全局唯一 |
| assistant name | `imp.apps.list()` 的 `name` | 上报快照 |
| templateId | `imp.apps.list()` 的 `templateId` | 上报快照 |
| pluginName | `imp.apps.list()` 的 `plugin` | 创建该 app 的接入插件；可为空 |
| group | `track.create`/Teamwork API | `discussionId` |
| local track | `imp.tracks.createTrack` | `trackId`；只用于本地路由 |
| member | Teamwork `discussion_member` | 身份键 = assistantId 或 human accountId |

**账号边界**：事件流只返回当前账号所属 assistant 的 receiver 事件；插件只能处理 `imp.apps` 中本地存在的 assistant。看到了其他账号/其他实例的事件时，按“非本地目标”跳过，不写本地 group，也不把这条事件当作错误。

**账号切换**：本设计不支持在一个本地 store 中平滑切换 Teamwork 账号。若读取到的 `accountId` 与 `event-cursor.json` 中的 `accountId` 不同，必须：

1. 将本地 cursor 视为 0，丢弃旧账号事件游标（不要用一个账号的 `sinceId` 去拉另一个账号的流）；
2. 记录 `ultra-account-changed`；
3. 按 Teamwork 重新拉取当前账号的 group 列表重建本地缓存；
4. 不迁移旧的 `groups.json` 语义；assistant 目录冲突由 Teamwork 的 assistant report 处理。

## 5. 配置

```ts
export interface UltraConfig {
  /** 正常轮询间隔；默认 3000ms，最小 1000ms */
  pollIntervalMs?: number
  /** 单次事件拉取上限；默认 500，范围 1..2000 */
  pollLimit?: number
  /** assistant 快照周期；默认 60000ms */
  reportIntervalMs?: number
  /** app 变更后的上报去抖；默认 500ms */
  reportDebounceMs?: number
  /** 瞬时失败退避起点；默认 2000ms */
  retryBaseMs?: number
  /** 瞬时失败退避上限；默认 60000ms */
  retryMaxMs?: number
  /** 入站附件下载并发上限；默认 2，最大 4 */
  attachmentConcurrency?: number
  /** 单个附件下载上限；默认 64 MiB；超过时作为永久失败处理 */
  attachmentMaxBytes?: number
  /** 本地存储根；默认 $DSH_HOME/storages/ultra */
  storageDir?: string
}
```

- 配置越界做夹取/告警，不因单个配置值阻塞插件加载；
- 不提供 `instance`/`accountId` 覆盖；
- 不保存 Teamwork 密码或 token；
- `pollLimit` 与 SDK/服务端上限保持一致（最大 2000）。

## 6. 本地数据

### 6.1 文件位置

```text
$DSH_HOME/storages/ultra/
├── groups.json
├── event-cursor.json
└── attachments/
    └── <discussionId>/
        └── <eventId>/
            └── <safe-file-name>
```

- 不写 `imp-tracks.json`、`lark-sessions.json` 或 castboard 数据；
- 不保存消息正文、完整历史、persona 或库内容；
- 文件写入使用“临时文件 + rename”；读失败时不要用半截内容覆盖旧文件；
- 文件权限按本机 DSH 默认；
- 每个文件带 `version`；未知高版本拒绝写入并记录 `unsupported-store-version`。

### 6.2 `groups.json`

建议 schema：

```ts
interface GroupsFile {
  version: 1
  groups: Record<string, LocalGroup>
}

interface LocalGroup {
  discussionId: string
  projectId: number
  name: string
  status: 'pending' | 'ready' | 'active' | 'closed'
  createdBy: string
  createdAt: string
  updatedAt: string
  closedAt: string | null
  rosterSyncedAt: string | null
  members: Record<string, LocalMember>
}

interface LocalMember {
  memberKind: 'human' | 'assistant'
  accountId: string
  displayName: string | null
  role: 'human' | 'ultraimp' | 'sceneimp'
  responsibility: string
  status: 'pending' | 'ready' | 'failed' | 'left' | null
  instance: string | null
  /** 仅本实例 assistant 的本地 track；其他成员的 trackId 不落本地路由 */
  trackId: string | null
  /** 仅本实例 assistant track 的最近入向来源；不在模型上下文中渲染 */
  lastInbound: {
    accountId: string
    memberKind: 'human' | 'assistant'
    role: 'human' | 'ultraimp' | 'sceneimp'
  } | null
}
```

约束：

- `groups` 以 `discussionId` 为键；`members` 以 `accountId` 为键；
- 只有 `memberKind='assistant'` 且 `imp.apps.get(accountId)` 存在的成员才保存 `trackId`；
- human 成员没有 trackId，`status=null`；
- `lastInbound` 只用于 `imp_response` 缺省目标，不是消息历史；
- `responsibility` 是**组内职责**，不是项目级 `summary`；
- `displayName` 来自 Teamwork 成员列表（assistant.name 或 human 账号显示名）；
- 组 `status` 以本地已处理事件/重建结果为准；`active` 后成员冻结；
- 不在 `groups.json` 中存 `issueId`，不存 track 的 issue，不存消息正文；
- 群关闭后可以保留闭群记录供诊断，但 context provider 必须对 `closed` 返回 `undefined`；
- 文件损坏/版本不认识时：记录 `groups-store-corrupt`，把原文件以 `.corrupt.<timestamp>` 备份，启动空缓存并按第 9 节重建；不要静默覆盖旧诊断为无文件。

内存索引：

```text
groupById: discussionId -> LocalGroup
trackById: trackId -> { group, member }
trackByGroupAssistant: (discussionId, assistantId) -> trackId
```

`trackById` 是派生索引，来自 `members[].trackId`，不单独持久化。

### 6.3 `event-cursor.json`

```ts
interface CursorFile {
  version: 1
  accountId: string
  sinceId: number
  updatedAt: string
}
```

- 一个 Teamwork 账号一条 cursor；
- `sinceId` 是 Teamwork `discussion_event.id`；
- 文件不存在时 `sinceId = 0`；
- `accountId` 不同时按第 4 节重置；
- cursor 只在整批事件处理成功后推进；持久化失败不推进，下次重放；
- 不存 assistantId、trackId、discussionId 列表；
- 不按 group 维护 cursor。

### 6.4 附件目录

- 入站下载路径按 `discussionId/eventId/fileId` 分层，文件名做 basename/非法字符清洗；
- 文件名冲突时在 basename 前加短 fileId/序号；不得使用路径分隔符、`..` 或绝对路径；
- `attachmentMaxBytes` 超出、文件不存在、下载错误作为可识别错误；
- 附件目录是缓存，不作为 Teamwork 文件的唯一副本；
- 出站附件从 app 库目录读取，具体安全规则见第 12 节。

## 7. 启动与卸载

### 7.1 启动顺序

`apply(ctx, config)` 应完成：

1. 解析配置、创建 logger；
2. 创建 `Runtime` 和本地 Store；
3. **在注册 context 前加载 `groups.json`**（至少同步读入内存），构建 `trackById` 索引；
4. 注册 `transport='ultra'` 的 custom context 和 `messages.onResponse('ultra', ...)`；
5. 注册 `imp.messages.setCapabilities('ultra', { image: true, file: true })`（如果 host 提供）；
6. 注册 `imp.apps.onChange`，去抖后触发 assistant report；
7. 启动 ReportLoop 和 EventLoop：先做 cursor 对齐，再做首次轮询；
8. `ctx.effect` 注册卸载清理：停 timer、取消后续 poll/report、移除 listeners/context/onResponse、等待当前写队列落盘。

`apply` 不应因为 Teamwork 暂不可用而失败；它只启动后台重试。

### 7.2 卸载

- 停止所有 timer，不再接受新事件；
- 正在进行的 EventLoop/ReportLoop 用 abort/`closed` 标记防止继续写 store；
- 让本地写队列完成或明确失败，不留下半截 JSON；
- 可选：正常卸载时尝试一次带短超时的空 assistant report，把本实例的 assistant 标为 inactive；失败只记录 `ultra-unload-report-failed`，不阻塞卸载；
- 不删除 `groups.json`、`event-cursor.json` 或 imp 数据；
- 不删除 imp track、主 issue 或 session 历史。

## 8. Assistant 上报

### 8.1 输入

从 `imp.apps.list()` 生成快照：

```ts
{
  instance: imp.instance(),
  assistants: apps.map(app => ({
    assistantId: app.appId,
    name: app.name,
    templateId: app.templateId,
    pluginName: app.plugin ?? null,
  })),
}
```

- `assistantId` 是 imp appId，不是 Teamwork 账号；
- `pluginName` 来自 `ImpAppSummary.plugin`，不是 token；
- `name/templateId` 从 imp app 当前值读取；
- 上报快照包含**本实例所有** imp app（v1）；如果产品决定只报显式加入项目的助手，再增加配置/筛选，但不要在上报前把项目关系写进 imp；
- `instance` 缺失：不发送快照，记录 `ultra-report-wait-instance`，稍后重试；
- Teamwork `accountId` 为空/anonymous：不发送快照，等待认证状态变化/重试。

### 8.2 触发时机

- 插件启动完成后立即上报一次；
- `imp.apps.onChange` 后去抖（默认 500ms）上报；
- 每 `reportIntervalMs` 上报一次，保证 `lastSeenAt` 刷新；
- 上报中再次发生变化：设置 `dirty`，当前请求结束后再报一次，不并发打多个 report；
- 上报失败时不阻塞 imp，不影响 lark/其他 transport；按退避重试。

### 8.3 错误

| 错误 | 处理 |
|---|---|
| `401 login_required` / `account_disabled` | 不重试飞起；退避，等待 auth 恢复 |
| `409 assistant_conflict` | 记录 `ultra-assistant-conflict`；不覆盖、不迁移；等待人工处理 |
| `400 invalid_request` / 未知字段 | 记录并修正输入；这是本地实现错误，不应热重试 |
| 网络/5xx/timeout | 退避重试 |
| `unsupported` | 记录 `ultra-unsupported`，等待 Teamwork 版本升级/能力探测；不阻塞 imp |

## 9. 本地缓存恢复

`groups.json` 是缓存，Teamwork 是权威。正常启动只读本地文件；以下情况必须重建：

- `groups.json` 缺失；
- JSON 解析失败；
- 不认识的 schema 版本；
- 用户/维护者显式清理后；
- 检测到本地 track 与 Teamwork 成员 `trackId` 不一致。

重建步骤（只读，不创建新 track）：

1. 通过 `magicaTeamwork.ultra.discussion.list({ mine: true, pageNum, pageSize: 200 })` 分页列出当前账号相关的组；
2. 对每个未被判定为 `closed` 的组，分页读取 `discussionMember.list`；
3. 选出 `memberKind='assistant'` 且 `imp.apps.get(accountId)` 存在的成员；
4. 用成员行里的 `trackId` 调 `imp.tracks.getTrack(appId, trackId)` 校验；
5. track 存在：恢复 group/member/track 映射；track 不存在：不伪造映射，记录 `ultra-rebuild-track-missing`；
6. 组状态、角色、职责、displayName 按 Teamwork 当前值更新；`lastInbound` 丢失置空；
7. `rosterSyncedAt=now`；
8. 重建完成后再启动 EventLoop；
9. 不读取消息历史，不为已关闭组重建可路由的 track。

约束：

- 重建不调用 `createTrack`，不把 Teamwork 的 ready 成员改成 pending；
- 如果 Teamwork 中成员已 ready 但本地 imp track 丢失，v1 不自动创建第二个 track；记录错误，等待人工处理（没有 imp 的 externalKey，盲目建会重复 issue/session）；
- 如果本地 `groups.json` 丢失但 cursor 仍在高位，重建负责恢复 group membership；
- 如果 cursor 丢失但 groups 存在，按 cursor=0 重放事件；`track.create`/`track.retire` 使用本地映射/成员回填做幂等；
- 本地 `lastInbound` 丢失时，`imp_response` 的缺省目标不可靠；这属于可接受的重建限制，显式 `at` 仍可用。

## 10. 事件轮询

### 10.1 账号级 cursor

```text
加载:
  cursor = read event-cursor.json
  if cursor.accountId != current account -> cursor.sinceId = 0
  if cursor missing -> 0
  maxId = await magicaTeamwork.ultra.event.cursor()   // SDK 折叠为 number
  if localSinceId > maxId: localSinceId = maxId; persist immediately
  // 绝不上调 localSinceId
```

- `event.cursor()` 返回 `{maxId}`；SDK 的 `event.cursor()` 折叠为 number；
- 只有 `local > max` 时下调；本地小于 max 保持原值；
- 缺失 cursor 从 0 开始，不跳过历史；
- cursor 对齐失败只 `warn`，不阻塞启动，使用本地值；
- 账号级 cursor 和 Teamwork 事件范围一致（当前账号所属 assistant receiver）；
- 不按 group/assistant 维护 cursor。

### 10.2 拉取循环

```text
loop:
  if stopped/blocked: stop
  result = await ultra.event.list({ sinceId: cursor, limit: pollLimit })
  if !result.ok:
    if transient: schedule backoff; continue
    if permanent: block / log; stop
  for event of result.items (id ascending):
    await process(event)
    // 任何事件失败: 整个 response batch 不推进 cursor
  cursor = result.nextSinceId
  persist cursor
  if result.hasMore: schedule immediately (or small yield)
  else: schedule pollIntervalMs
```

- 不传 `assistantId`、`discussionId`、`eventType`；过滤在本地；
- 事件按 `id` 升序处理；不要冻结整批 interest set；
- `track.create` 处理更新本地索引后，同批后面的 `message` 使用更新后的映射；
- `nextSinceId` 来自服务端，不由插件自行计算最后一条 id；
- 空批的 `nextSinceId` 使用请求值，不倒退；
- 没有 ACK，不保存 delivery 状态；
- `hasMore` 时继续拉取；仍遵守单 loop 不重入；
- 每次 poll 只允许一个 inflight；下一次定时器在本次完成之后设置。

### 10.3 事件选择

- 事件流返回账号内所有 assistant 的事件；插件只处理 `imp.apps` 中存在的 assistant；
- 不本地存在/未映射的 assistant：跳过，记录 debug，不视为错误；
- 本地存在但没有 group/track 的 message：按第 9 节启动/重建；运行时没有第三方自愈时记录 `ultra-message-unknown-track` 并跳过；
- `track.create` 的事件接收者是本地 app 时，即使本地 group 未知也可以创建最小 group；
- `track.create` 的目标不是本地 app：跳过；
- `message` 的目标 receiver 不是本地 track：跳过；
- `track.retire` 的目标不是本地 track：跳过（幂等）；
- 跳过的事件仍算本批处理成功，cursor 可以推进；它们不属于本实例。

### 10.4 失败策略

分两类，不要混在一起：

| 类别 | 例子 | 行为 |
|---|---|---|
| **可重试** | timeout、network、5xx、429、SDK `network_error`；`imp.messages.send` 的 `gateway-unavailable`/`issue-failed`；文件下载临时错误 | 不推进 cursor；指数退避重试同一批 |
| **不可重试** | 400 invalid_request/unknown_field；event content JSON 非法；discussion_not_found；discussion_state_conflict；本地 app/track 缺失；附件 404/权限永久拒绝 | 不推进 cursor；记录 `ultra-event-blocked`；停止自动轮询，避免热循环；人工修复/重启后重试 |

- 不可重试不是“静默丢弃”：cursor 不推进，事件可重放；
- 不自动跳过毒事件，因为跳过会导致后续事件被处理但当前业务状态异常；
- 一个事件失败，整批 cursor 不推进；重放时 `track.create`/`ready`/`messages.send` 用本地 mapping、`msgId`、服务端 `trackId` 做幂等；
- 阻塞期间 plugin 仍可接收 imp 原生通道，但 ultra 组事件停止；
- 日志中给出 eventId/discussionId/receiver、错误 code 和是否需要人工。

### 10.5 退避

```text
normal poll: pollIntervalMs
transient failure: min(retryBaseMs * 2^attempt, retryMaxMs) + jitter
hasMore: 立即/50ms yield
```

- 不忙等；
- report 和 event poll 使用各自的 timer；
- 不使用 `setInterval` 以免重叠；用 `setTimeout` 串联；
- 卸载时清除 timer；event loop 的 inflight 标记在 finally 清理。

## 11. 事件处理

### 11.1 `track.create`

输入：

```json
{
  "discussionId": "…",
  "eventType": "track.create",
  "receiver": "assistant-app-id",
  "content": "{\"groupName\":\"组名\",\"role\":\"ultraimp\",\"responsibility\":\"…\"}"
}
```

处理顺序：

1. 解析 content，验证 `groupName/role/responsibility`；非法 JSON/缺字段 → 不可重试，阻塞；
2. 校验 `receiver` 是本地 app；不是本地则跳过；
3. 查本地 `groups[discussionId].members[receiver].trackId`；**此处只确定是否已有有效 track，不调用 ready**：
   - **有 trackId 且 `imp.tracks.getTrack` 有效**：复用；
   - **有 trackId 但 imp track 不存在**：移除 stale mapping，继续准备创建；
   - **无 trackId**：若本地为已知组且尚未 active，先向 Teamwork 查该成员行的 `trackId`；若存在且本地 imp track 有效，恢复 mapping（处理“report ready 成功但本地 JSON 丢失”的窗口）；否则准备创建；
4. 若 group 已 `closed`：不创建/不 ready，记录 debug，视为完成；
5. 若 group 已 `active` 但本地没有有效 trackId：**不要新建 track**，记录 `ultra-track-lost-active` 并进入不可重试/人工恢复，避免同一活跃组出现多个 track；已有有效 track 时只修复本地映射，不调用 ready；
6. 需要创建时调 `imp.tracks.createTrack(appId, { label: groupName, transport: 'ultra' })`；
7. **原子写入** group/member/track mapping 到内存和 `groups.json`（写 queue 完成后再继续）；
8. 需要时（本地成员状态未知/非 ready，且 group 为 pending/ready）调用 `magicaTeamwork.ultra.discussionMember.ready(discussionId, receiver, { trackId })`；group 已 active 时不再 ready；
9. 成功或已有 ready（重复）则完成；失败则按第 10.4 处理；
10. 不调用 `ensureIssue`，不创建 issue，不启动 session。

细节：

- `track.create` 事件由 Teamwork 在创建组/添加成员时产生；目标 assistant 可能还没有 track；
- `role` 是组角色，直接写入 `LocalMember.role`；
- `responsibility` 是快照，后续以成员列表为准；
- `instance` 从本地 assistant 目录读取；服务端 ready 也会从 assistant 目录补齐；
- `trackId` 是唯一 imp track 映射；不写 `issueId`；
- 同一 `(discussionId, assistantId)` 的处理在 EventLoop 中串行；不要并发 `createTrack`；
- 如果 `createTrack` 成功、mapping 落盘失败：不报 ready；下次重放可能触发新的 createTrack（D6 接受的无 externalKey 窗口）；
- 如果 `ready` 失败但 track 已落盘：下次重放复用 track，不重复创建；
- replayed `track.create` 对 group active 的目标不调用 ready（服务端 ready API 只允许 pending/ready）；只修复本地映射/记录。

### 11.2 `message`

输入字段由 `discussion_event` 给出：`eventId`、`discussionId`、`author`/`authorType`、`receiver`/`receiverType`、`content` JSON、`attachments`。

处理顺序：

1. 校验 event receiver 对应本地 assistant/track；没有本地 track → 跳过（不属于本实例）；
2. 查本地 group；group 明确 `closed` → 忽略该消息（历史重放；不启动 session）；
3. 解析 `content`，读取 `text`；非法 JSON/缺 text → 阻塞；不能把损坏事件静默当空文本；
4. 在 `imp.messages.send` 前刷新完整成员列表：
   - 分页 `discussionMember.list`，直到 total 覆盖；
   - 更新本地 group.members/role/responsibility/status/displayName；
   - 保留 local trackId，不能把本地 track 覆盖成另一个 track；
   - 更新 `rosterSyncedAt`；
5. 将本地 group `status` 标为 `active` 并持久化 **在调用 messages.send 之前**（该事件证明 Teamwork 已 active；context provider 看到 active）；
6. 下载所有事件附件（详见 12.1），任一失败 → 整批重试；
7. 解析 `author` 的 displayName（用刷新后的 roster；缺失回退 accountId）；
8. 调用：

```ts
imp.messages.send({
  appId: receiver,
  trackId,
  author: { account: event.author, displayName },
  text: text ?? '',
  attachments: localAttachments, // 若存在
  msgId: event.eventId,
  at: Date.parse(event.createdAt),
})
```

9. 成功后记录 `lastInbound`：当前 local member 的最近来源 = event author/memberKind/role；持久化；
10. `duplicate` 也算成功（imp 已经见过同一 eventId），但仍确保 local active/lastInbound 记录；
11. 不修改 Teamwork 消息，不写本地消息历史，不把正文写 groups.json。

顺序约束：

- **先刷新 roster，再标 active，再下载/发送**；context provider 不能看到不完整名单；
- **先标 active，再调用 messages.send**；否则首轮 session 注入看到 pending；
- `lastInbound` 在 send 成功后写；失败重试时不留下假来源；
- 如果消息正文为空且只有附件：`text` 传 `''`，附件照常；API 已保证 content/attachments 至少一个；
- 一条事件失败，不推进 cursor；`msgId=eventId` 让重放不重复写 imp comment/issue；
- 不因本地状态 pending/ready 拒绝 message；message event 本身就是 active 证据；
- 本地 closed 组合法忽略历史消息，但不启动 session、不发 imp。

### 11.3 `track.retire`

content：

```json
{"reason":"member_removed"}
{"reason":"group_closed"}
```

处理：

- 读取 event receiver 对应的本地 member/track；找不到：记录 debug，按幂等跳过；
- `member_removed`：
  - 删除该 assistant 的本地 member/trackId/lastInbound；
  - 从内存索引移除；
  - 其他成员保留；
- `group_closed`：
  - 将 group 标为 `closed`、写 `closedAt`；
  - 清除该 group 下所有本地 assistant 的 trackId/lastInbound（避免后续重放继续路由）；
  - 其他本地 assistant 的 `track.retire(group_closed)` 后续到达时按幂等跳过；
  - 不从 imp 删除 track/issue/session，不删除历史；
- 不修改 Teamwork 组/事件（只处理事件）；
- 不要求 human 的 retire（服务端不发 human receiver）；
- 重放重复 retire 不重复清理。

## 12. 附件

### 12.1 入站下载

- 通过 `magicaTeamwork.file.download(fileId)` 获取 `Buffer`；
- 路径：`storageDir/attachments/<discussionId>/<eventId>/<safeFileName>`；
- `safeFileName` 来自附件的 `fileName`，做 basename、控制字符/Windows 非法字符清洗、长度限制；为空则用 fileId；
- 写入使用原子临时文件/rename，失败不留下半截；
- 单附件不超过 `attachmentMaxBytes`；
- 并发受 `attachmentConcurrency` 限制；
- 下载失败、文件不存在、哈希/权限错误：不推进 cursor，按第 10.4 分类；
- `imp.messages.send` 的附件对象：

```ts
{
  kind: isImageFile(name) ? 'image' : 'file',
  name,
  path: absolutePath,
  size,
  // mime 可选；不影响协议
}
```

- 不依赖 `imp.messages.onDownload('ultra')`：插件已经在事件处理阶段把文件下载到本地路径；
- 不把附件正文塞进 `content` JSON；
- 不在多个 assistant 之间共享临时路径；每个目标 track 各自下载；
- 下载缓存可清理；v1 不做自动回收任务。

### 12.2 出站上传

- `imp_response.attachments` 是本地绝对路径；
- 只允许上传到当前 assistant app 的 `libraryDir` 下的文件；解析 realpath 后检查前缀，拒绝目录、符号链接越界、不可读文件；
- 使用 `magicaTeamwork.file.upload({ name, data })`；
- 所有附件上传成功后再调用 `message.send`；任一失败则不创建 message 事件，向 `imp_response` 返回错误；
- 上传响应提供 `fileId/fileName`；message.send 的附件元数据使用上传结果的 fileName；
- 上传成功但 message.send 失败会留下孤儿文件；v1 不做自动删除（普通成员无删除文件权限），记录 `ultra-outbound-orphan-file`；
- 不上传出 app 库以外、不执行任何候选文件。

## 13. 组上下文

### 13.1 注册

```ts
imp.contexts?.register({
  id: 'ultra-group',
  transport: 'ultra',
  position: 'after',
  order: 100,
  render(input) {
    const group = local.groups.byTrackId(input.track.trackId)
    if (group === undefined) return undefined
    const self = group.members[input.app.appId]
    if (self === undefined || self.memberKind !== 'assistant') return undefined
    if (group.status !== 'active') return undefined
    return buildGroupContext(group, self)
  },
})
```

- **id 必须是 `ultra-group` 或其它全局唯一 id，不能是 `group`**：`imp.contexts.register` 以 id 全局索引，Lark 已注册 `group`/`dm`；覆盖会导致 Lark context 被替换。`input.track.transport` 过滤不能解决 id 冲突；
- `transport: 'ultra'`、`position:'after'`、`order:100`；
- imp 包装后节点名应为 `imp_ultra_context_ultra_group`；
- `render` 同步纯读取；不能 await、不能请求 Teamwork、不能写盘；
- 只从内存 group store / track index 读取；
- 输入只有 app/track/issueId/now；不要依赖闭包里的全局单例外的隐式状态；
- 每次调用重新读取，不缓存渲染结果；`render` 返回 `undefined`/空数组就不注入；
- context 仅在 group active 时返回（pending/ready 没有 session；closed 不可路由）。

### 13.2 读取源

- group name/project/role/responsibility/status：本地 `groups.json` 内存态；
- self：`input.app.appId` 在 group members 中的 assistant 行；
- members：本地 roster（在首条消息前刷新）；
- human 的 accountId/displayName/responsibility；
- 不读取项目级 `dsh_teamwork_project_member.summary/capabilities`；
- 不读取其他 app 的私有库、persona、skills；
- 不渲染 `trackId`、`issueId`、Teamwork token、实例内路径。

### 13.3 可见性

- **ultraimp**：全部 assistant 成员（含自己）+ 全部 human 成员；
- **sceneimp**：ultraimp、自己、全部 human；**过滤掉其他 sceneimp**；
- 角色必须来自当前 group member，不从 template/app 猜测；
- `self.role` 决定形状；同一个 assistant 在不同组可以是不同角色。

### 13.4 节点

返回 `ImpXmlNode[]`；imp 负责包装/转义。建议结构：

```xml
<ultra_group context="ultraimp">
  <group id="…" name="…" project="24" status="active" />
  <self assistant-id="…" role="ultraimp" name="…" />
  <leader assistant-id="…" role="ultraimp" name="…" />          <!-- scene 才需要 -->
  <responsibility>…</responsibility>
  <members>
    <member assistant-id="…" role="ultraimp" name="…" status="ready">
      <responsibility>…</responsibility>
    </member>
    <member assistant-id="…" role="sceneimp" name="…" status="ready">
      <responsibility>…</responsibility>
    </member>
  </members>
  <humans>
    <human user-id="…" name="…" role="human">
      <responsibility>…</responsibility>
    </human>
  </humans>
  <attachment_whitelist>
    <target kind="assistant" id="…" />
    <target kind="human" id="…" />
  </attachment_whitelist>
  <protocol>…</protocol>
</ultra_group>
```

- `ultraimp` 版本包含全部 assistant；`sceneimp` 版本不包含其他 sceneimp；具体模板和文案沿用 06 的规范；
- 每个成员都带 `responsibility`；
- 所有 name/id 做 XML 转义由 imp 的 renderer 负责；插件只在 `attrs/text` 中提供字符串；
- 如果 `attachment_whitelist` 为空，省略该节点；基础 protocol 仍然 owner-only；
- `protocol` 必须明确：`imp_response.at` 用 assistantId 或 human user-id；不使用 trackId；不使用 `all`；invalid target 会被拒绝；
- 不提供 `at` 的缺省规则由第 14 节说明，context 中只写协作规则，不写本地实现细节。

### 13.5 附件白名单

- **owner**：当前 assistant 自己；基础 imp protocol 单独允许，不放进 whitelist；
- **ultraimp**：其他 assistant 成员（排除自己）+ 所有 human 成员；
- **sceneimp**：ultraimp + 所有 human 成员；不含自己、不含其他 sceneimp；
- whitelist 不包含自己，避免把 owner 重复塞进列表；
- 白名单是模型提示/协议约束，真正强制仍在 imp base protocol + ultra deliverer + Teamwork 服务端；
- whitelist 为空时不创建 `<attachment_whitelist>` 节点。

### 13.6 注入时机

- imp 在 session 启动、恢复、压缩时注入/重注入；ultra 不新增 refresh API；
- 首条组消息前完成 roster 刷新并标 active，之后才调用 `imp.messages.send`；
- 所有组 session 在成员 ready/首条消息后才启动；
- active 后成员冻结；
- provider 不缓存；没有 `refreshContext`；
- 正常重启后由 imp 的恢复注入重新渲染；本地 groups 缓存需要可读。

## 14. `imp_response` 出向

### 14.1 注册

```ts
imp.messages.onResponse('ultra', async (message, route) => { ... })
```

- 只用 transport 字面量 `'ultra'`，不要用 template label；
- `route` 有 `templateLabel`（身份）、`transport`（ultra）、`appId`、`trackId`；
- 先验证 `route?.transport === 'ultra'` 且 `route.appId = self`；
- 通过 `route.trackId` 找本地 member/group；无映射 → `{ ok: false, error: 'not-an-ultra-track' }`；
- group 必须 `active` 或 `ready`；`closed`/未知 → 失败；发送时服务端还会复核；
- `self` 必须是 group assistant member；否则拒绝；
- 不处理 `silent`（host 已在 `deliverTo` 提前返回）；`remember` 由 host 处理；只处理文本/附件/at。

### 14.2 默认目标和规则

`at` 是 assistantId（imp appId）或 human user-id 的字符串，不是 trackId，不带 `@` 前缀。

| 发送者 | 入向来源（lastInbound） | 省略 `at` | 显式 `at` |
|---|---|---|---|
| ultraimp | human | 回复该 human | 任意 assistant/human 成员，不能自己、不能 all |
| ultraimp | assistant | 报错 `invalid-target` | 任意 assistant/human 成员，不能自己、不能 all |
| sceneimp | human | 回复该 human | 仅 ultraimp 或 human 成员 |
| sceneimp | ultraimp | 回复 ultraimp | 仅 ultraimp 或 human 成员 |
| sceneimp | 其他/无 | 报错 | 仅 ultraimp 或 human 成员 |

- 目标必须存在且仍为组成员；
- 目标 assistant 必须 `memberKind='assistant'`；human 目标 `receiverType='human'`；
- 目标不能是发送者自己；
- 目标不能是未知成员；
- v1 不支持 `at=all`；
- 后进者/目标 sceneimp 对 sceneimp 的规则同时由插件和 Teamwork 服务端校验；
- 如果 `lastInbound` 缺失或来源已不是组员，省略 `at` 直接失败；不能猜 ultraimp；
- 发送者 `at` 不指定时，如果入向是 human 且 human 仍在组，才可默认回复该 human。

### 14.3 写回 Teamwork

目标确定后：

1. 生成/使用 `eventId`（建议每次 `imp_response` 调用生成 UUID）；
2. 上传 `message.attachments`（12.2）；任一失败 → 返回错误，不写 event；
3. 调用：

```ts
magicaTeamwork.ultra.message.send(discussionId, {
  eventId,
  author: self.accountId,         // self assistant appId
  authorType: 'assistant',
  receiver: target.accountId,
  receiverType: target.memberKind,
  content: message.text,
  attachments: uploaded,          // [{ fileId, fileName }]
})
```

4. 成功返回 `{ ok: true, deliveredTo: target.accountId }`；失败返回 `{ ok: false, error: ... }`，`imp_response` 工具会把错误显示给模型；
5. 不写本地消息历史，不写 imp track；消息由 Teamwork 事件流送给目标；
6. 目标为 human 时，事件 receiver 是 human，不产生 assistant 可轮询事件；页面通过 messages API 读取；
7. 目标为 assistant 时，目标实例的 EventLoop 轮询并 `imp.messages.send`。

### 14.4 已知限制

- `ImpOutboundMessage` 没有模型调用级消息 ID；插件无法区分“同一 `imp_response` 的重试”和“新的相同文本”。v1 不承诺出向 HTTP 歧义下的 exactly-once；如果服务端已经接受但响应丢失，模型重试可能产生重复事件。后续可在 imp `ImpOutboundMessage` 增加可选 `messageId/turnId` 或由适配器提供稳定幂等键；
- 若上传附件成功、message.send 失败，文件成为孤儿；普通成员不能删除，记录 `ultra-outbound-orphan-file`；
- 不做 `interaction` 卡片；需要审批的工具在 ultra 组会话中不可用/不完整。

## 15. 人类页面、管理面与交互

### 15.1 人类讨论组页面

- 人类页面不属于事件桥；它使用 Teamwork 人类账号和 REST API：
  - 列表：`GET /ultra/discussions?mine=1`
  - 详情/成员：`GET /ultra/discussions/:discussionId`、`GET .../members`
  - 消息：`GET .../messages`、`POST .../messages`
  - 发送：`authorType='human'`, `author=current human`, receiver 由 `@` 解析；省略 `@` 默认 ultraimp；
- 人类页面不经过 imp track，不创建/读取 imp issue；
- 人类消息 target assistant → 事件流；target human → 产生事件记录但没有 assistant 轮询（事件流只返回 assistant receiver）；
- UI 的 `@` 目标列表从成员 roster 读取；页面不直接信任未校验目标；
- 人类页面的会话/消息分页/未读后续处理；v1 设计只定义协议，不定义 UI 组件；
- 人类页面需要 Teamwork 人类鉴权；不要复用 ultra 插件自己的 assistant 上报账号冒充人类。

### 15.2 管理面

- Teamwork API 是项目助手、讨论组、成员的唯一权威；
- 管理 UI/工具应是薄封装，不新建第二套组数据库，不绕过项目权限；
- 如果作为模型工具暴露：
  - 只能让 ultraimp/具备项目管理权限的会话使用；
  - sceneimp 不应获得创建组/解散组/改成员的工具；
  - 服务端仍要按 Teamwork 权限校验；
  - 工具不应成为事件桥正常运行的依赖；
- v1 可以只提供 Teamwork SDK/API，管理 UI 与工具属于后续里程碑。

### 15.3 `interaction`

- v1 不注册 `messages.onInteraction('ultra', ...)`，不把 approval/question 卡片写入 Teamwork；
- ultra 组会话中依赖人工审批的工具在 v1 没有完整交互闭环；应在产品上避免，或后续新增交互事件/人类页面卡片协议；
- 不要假装 approval 已通过，也不要在无卡片时自动回答。

## 16. 本地 JSON 的持久化实现

### 16.1 写入

- 所有 group/cursor 变更先改内存态，再由**单写队列**串行持久化；
- 写文件：`writeFile(path.tmp, JSON.stringify(data, null, 2))` → `rename(tmp, path)`；
- `rename` 失败保留旧文件并记录 `ultra-store-write-failed`；
- 目录不存在时递归创建；
- 不在 render / synchronous hot path 中写大文件；
- 不把 token、消息正文、附件内容、完整库注入 groups.json；
- `event-cursor.json` 单独写，避免与 group 大文件互相阻塞。

### 16.2 读取

- 正常启动读取 groups/cursor；
- 结构未知/版本不支持：记录，备份，重建；
- `groups`/`members` 不一致（member 有 trackId 但 `trackById` 不存在）：修复索引，不凭空创建 track；
- `trackId` 重复：记录 `ultra-track-id-duplicate`，拒绝静默覆盖，按 Teamwork 重建/人工处理；
- 读取文件失败不能阻塞插件加载；空 store 启动。

### 16.3 不保存的内容

- 消息正文、附件内容、完整发言历史；
- `issueId`、track 的主 issue 内容；
- 项目级 `summary/capabilities`；
- Teamwork token、密码、私密库内容；
- persona/skills/个人资料副本；
- 其他实例的 assistant track 路由。

## 17. 错误、日志与可观测性

### 17.1 日志

使用 `ctx.magicaEventLog.createEventLogger('dsh-magica-imp-ultra')`，只记事件名/ID/错误码，不记 token/正文。

建议事件名：

- `ultra-loaded`, `ultra-disposed`
- `ultra-assistant-report-ok`, `ultra-assistant-report-failed`
- `ultra-cursor-aligned`, `ultra-cursor-reset`
- `ultra-event-poll-failed`, `ultra-event-blocked`
- `ultra-track-created`, `ultra-member-ready`, `ultra-ready-failed`
- `ultra-message-ingested`, `ultra-message-duplicate`
- `ultra-track-rebuilt`, `ultra-rebuild-track-missing`
- `ultra-context-render-failed`
- `ultra-response-invalid-target`, `ultra-response-sent`, `ultra-response-failed`
- `ultra-outbound-orphan-file`
- `ultra-store-write-failed`, `ultra-store-corrupt`

### 17.2 重试状态

- EventLoop 的 `blocked` 状态只在日志/运行态；v1 不新增 HTTP API 或 delivery 表；
- 人工处理方式：修复 Teamwork/本地 track→重启插件→重放同一 cursor 批次；
- 不在 blocked 时自动跳过事件；不伪造 cursor 进展；
- ReportLoop 和 EventLoop 的失败互不覆盖；report 失败不影响团队消息入站。

### 17.3 绝不静默

- `imp.messages.send` 失败不能假装成功；
- `file` 下载/上传失败不能静默丢附件；
- `at` 校验失败不能自动改目标；
- `track.create` 失败不能报 ready；
- `track.retire` 不能删除 imp 历史。

## 18. 安全与隔离

1. **Teamwork 账号隔离**：只处理 `magicaTeamwork.accountId` 所属 assistant 的事件；
2. **本地 app 隔离**：只处理 `imp.apps` 中存在的 appId；事件流可能包含同一账号的其他实例助手，必须跳过；
3. **组内可见性**：sceneimp 看不到其他 sceneimp 的 assistantId/名称；context 和 deliverer 双重约束；
4. **trackId 不外露**：`trackId` 只留在插件内部映射和 imp API；不写 XML、不写 prompt、不写 message receiver；
5. **文件系统**：入站下载路径清洗、出站路径解析/realpath 限定在 app library；不执行上传文件；
6. **凭据**：不保存 Teamwork token；不记录；
7. **本地文件**：groups.json 含成员身份但不含消息正文；文件权限和 DSH 数据目录一致；
8. **权限**：Teamwork action 权限由服务端校验；插件不自行放宽 `at`、成员、项目权限；
9. **context 最小化**：不注入项目级 summary/capabilities、私有库、其他 app 数据、实例路径；
10. **没有自建长连接**：只用 imp/Teamwork 提供的 poll 模式和本地 timer；
11. **没有后台线程/worker**：异步 API + 受控并发，避免占满 libuv 线程池。

## 19. 配置与运行示例

```yaml
# cordis.patch.yml
- insert:
    - id: dsh-magica-imp-ultra
      name: '@meiyukichan/dsh-magica-imp-ultra'
      config:
        pollIntervalMs: 3000
        pollLimit: 500
        reportIntervalMs: 60000
        reportDebounceMs: 500
        retryBaseMs: 2000
        retryMaxMs: 60000
        attachmentConcurrency: 2
        attachmentMaxBytes: 67108864
```

建议运行时序：

```text
1. apply
2. load groups/cursor (memory)
3. register ultra context / onResponse / capabilities
4. register apps.onChange
5. start ReportLoop (immediate + interval)
6. start EventLoop: cursor align -> poll
7. app change -> debounced report
8. first message -> refresh members -> active -> send -> context active
9. close/member retire -> local retire
10. dispose -> stop timers/loops, cleanup
```

## 20. 测试计划

### 20.1 单元测试

- 配置夹取、默认值；
- groups/cursor schema、版本、损坏恢复；
- atomically write：临时文件、rename、写失败保留旧文件；
- 内存 `trackById` 重建；
- `event.cursor` 只在 local > max 时下调；不会上调；
- 批次 cursor：成功推进、失败不推进、`hasMore` 继续；
- `track.create` 幂等：已有 mapping、已有 imp track、stale mapping、本地成员 trackId 恢复、closed 组；
- `message` 顺序：刷新成员 → active → 下载 → send → lastInbound；
- `track.retire`：member_removed、group_closed、重复；
- `at` 目标表：ultraimp/sceneimp、human/assistant、缺省、自己、all、非成员、其他 sceneimp；
- context：ultraimp 全量、sceneimp 过滤、self、human、whitelist、closed/pending 不注入、id 不冲突；
- 附件路径清洗、重复 fileId、大小上限、路径越界；
- report snapshot、inactive、conflict、无 instance；
- `imp_response` 输出与错误；
- 不读/写 imp-tracks/lark-sessions。

### 20.2 集成测试

- 使用真实 local Teamwork server + 当前 SDK；
- fake imp service 提供 apps/tracks/messages/contexts/onResponse；
- 一个 assistant 生成组 → track.create → ready → message → active → context；
- 两个 assistant（ultraimp/sceneimp）消息路由、默认 at、非法 at；
- close → track.retire → 无新消息；
- member_removed；
- 附件上传/下载；
- cursor 对齐；
- 重启后从 groups/cursor 恢复；
- groups 丢失时重建（含本地 trackId 校验）；
- 一个账号多个副 assistant 只处理本地；
- 事件失败重放幂等；
- unstable server/backoff；
- 无 imp/Teamwork 时优雅降级。

### 20.3 验收矩阵

| 验收项 | 期望 |
|---|---|
| 本实例 apps 上报 | Teamwork 目录出现；instance/account 正确 |
| track.create | 每个本地 assistant 一个 transport=ultra track，无 issueId |
| ready | 只报 trackId；group ready 后可用 |
| 首条消息 | 本地 group active；context 已按最新 roster 注入 |
| 超助手/场景助手 | context 可见性符合角色；其他 sceneimp 不泄漏 |
| imp_response | 合法目标写 Teamwork；非法目标返回错误 |
| 人类消息 | 默认 ultraimp；@ assistant → 事件；@ human → 仅日志 |
| 附件 | 入站/出站目标与白名单正确 |
| 关闭 | 不删除 imp 历史；本地停止路由 |
| 重启 | cursor 不倒退；事件幂等 |
| 缓存丢失 | 从 Teamwork 重建 group/track；不伪造 issue |
| 故障 | 不静默丢消息；不阻塞 imp 原生通道 |

## 21. 里程碑

1. **M1 事件桥基础**：包骨架、配置、logger、本地 store、assistant report、event loop/cursor、track.create、message、track.retire；
2. **M2 上下文**：ultra-group context、roster 刷新、角色过滤、附件白名单；
3. **M3 出向**：`imp_response`、目标校验、lastInbound、附件上传、Teamwork message；
4. **M4 恢复/观测**：缓存重建、blocked、日志、远端 mock/真实 server 测试；
5. **M5 产品面**：人类讨论组页面、管理 UI/工具；之后才考虑 interactions、`all`、知识库配置。

**验收门槛**：M1–M4 通过真实 local server 的事件/消息闭环后，才把管理面作为独立插件/UI 工作推进；不要让管理面反向改变事件协议。

## 22. 开放问题

1. assistant 上报是否上线后改为“只上报显式加入项目的助手”；
2. 非 ultraimp assistant 是否必须 active（当前由 Teamwork 项目/组规则决定，组场景 scene 可先加入）；
3. assistant 迁移实例/账号、`assistant_conflict` 后的恢复流程；
4. 是否增加 `discussion.activate` 事件来做严格 active 本地查询；
5. 本地 groups.json 丢失时，Teamwork ready 但 imp track 丢失的恢复策略；
6. 出向 `imp_response` 的稳定幂等键（需要 imp `ImpOutboundMessage` 扩展）；
7. `interaction`（approval/question）是否要经过 Teamwork 人类页面；
8. 人类页面通知/未读/分页；
9. `at=all` / fan-out；
10. 知识库/助手配置的产品形态。

## 附录 A · 插件使用的 Teamwork API

插件通过 `ctx.magicaTeamwork` 调用，不直接发 HTTP：

| 用途 | 方法 |
|---|---|
| 目录上报 | `magicaTeamwork.ultra.assistant.report` |
| 事件游标 | `magicaTeamwork.ultra.event.cursor` |
| 事件增量 | `magicaTeamwork.ultra.event.list` |
| group 重建/查询 | `magicaTeamwork.ultra.discussion.list/get` |
| 成员恢复/刷新 | `magicaTeamwork.ultra.discussionMember.list` |
| 成员 ready | `magicaTeamwork.ultra.discussionMember.ready` |
| 成员 failed | `magicaTeamwork.ultra.discussionMember.failed`（如 createTrack 不可恢复失败） |
| 入站/出向消息 | `magicaTeamwork.ultra.message.send/list` |
| 文件 | `magicaTeamwork.file.upload/download` |
| 管理面（后续） | `magicaTeamwork.ultra.projectAssistant.*`、`discussion.*`、`discussionMember.*` |

对应 HTTP 见 [api/README](api/README.md)，事件 content schema 见 [api/06-event-content](api/06-event-content.md)。

## 附录 B · 关键不变量汇总

- Teamwork 是 group/member/event 事实源；
- imp 是 track/issue/session/persona 事实源；
- **trackId 不进入模型上下文**；
- **ultra 插件维护一个账号级的事件 cursor**；
- **`track.create` 成功但 mapping 未持久化，是 D6 接受的无 externalKey 窗口**；
- **ready 只报 trackId**；
- **主 issue 只在首条消息进入 imp 时懒创建**；
- **message 处理先刷新 roster、标 active，再调用 messages.send**；
- **`imp_response` 的目标只允许 assistantId 或 human user-id，不允许 trackId/all**；
- **sceneimp 不感知其他 sceneimp**；
- **附件是 owner + whitelist 的权限边界，whitelist 不是唯一强制层**；
- **关闭讨论组只退役本地路由，不删除 imp 历史/issue/session**；
- **没有 ACK/delivery 表；失败不静默推进 cursor**。
