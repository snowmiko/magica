# 03 · Teamwork 数据模型与 API

> ⚠️ **历史设计（已废弃）**：本文的 `dsh_teamwork_ultra_event` + `dsh_teamwork_ultra_delivery`、`/ultra/groups`、`/ultra/deliveries`、ACK 均为旧方案。当前以 [db/README](db/README.md) 和 [api/README](api/README.md) 为准：事件合并为单表 `dsh_teamwork_discussion_event`，无 delivery/ACK，事件轮询为 `GET /ultra/events?sinceId=...&limit=...`。
>
> 本文仅保留历史推导，不要再据此实现接口或表。

> 本文定义跨实例的**控制面与事件总线**。所有表继续使用 Teamwork 现有约定：`dsh_teamwork_` 前缀、表单数、UTC ISO-8601 毫秒文本时间、显式索引名、弱引用优先、系统状态用 CHECK 兜底。

## 1. 表关系

```mermaid
erDiagram
  ACCOUNT ||--o{ ASSISTANT : owns
  ACCOUNT ||--o{ ULTRA_HUMAN_MEMBER : joins
  ASSISTANT ||--o{ PROJECT_ASSISTANT : in
  PROJECT ||--o{ PROJECT_ASSISTANT : contains
  PROJECT ||--o{ ULTRA_GROUP : hosts
  ULTRA_GROUP ||--o{ ULTRA_MEMBER : has
  ULTRA_GROUP ||--o{ ULTRA_HUMAN_MEMBER : has
  ASSISTANT ||--o{ ULTRA_MEMBER : plays
  ULTRA_GROUP ||--o{ ULTRA_EVENT : emits
  ULTRA_EVENT ||--o{ ULTRA_DELIVERY : delivers
```

没有单独的 `assistant_track` 表：**讨论组 track 的唯一跨实例记录是 `ultra_member.track_id`**。Lark 原生 track 留在本地 imp，不进入跨实例目录。未来如果出现“非讨论组”的通用 assistant 直连需求，再单独增加 track 表，不要把本地全部 track 同步上来。

## 2. 表结构草案

### 2.1 `dsh_teamwork_assistant`

每台实例上报的 imp 助手目录；**角色不在这里**。

| 列 | 类型 | 空 | 说明 |
|---|---|---|---|
| `id` | INTEGER PK | 否 | 自增 |
| `assistant_id` | TEXT | 否 | imp `appId`；唯一 |
| `account_id` | TEXT | 否 | 所属 Teamwork 账号；弱引用 |
| `instance` | TEXT | 否 | 助手所在 DSH 实例 `ip:port`；弱引用 |
| `name` | TEXT | 否 | 助手名 |
| `template_id` | TEXT | 否 | 当前 imp templateId |
| `plugin_name` | TEXT | 是 | 创建该 app 的接入插件，如 Lark / ultra |
| `status` | TEXT | 否 | `active` / `inactive` |
| `last_seen_at` | TEXT | 是 | 最后上报时间 |
| `created_at` / `updated_at` | TEXT | 否 | UTC ISO |

建议索引：

```sql
uk_tw_assistant_id           (assistant_id)
idx_tw_assistant_acct        (account_id)
idx_tw_assistant_instance    (instance)
idx_tw_assistant_status      (account_id, status)
```

说明：

- `assistant_id` 是 imp appId；
- 本表只存全局身份/在线信息；`role` 不在这里，项目级职责/能力描述在 `dsh_teamwork_project_assistant`；
- `plugin_name` 用于 UI 显示、判断 native 平台，不是硬性路由依据；只要该实例的 ultra 插件存在，任意 app 都可以创建 transport=ultra 的 track（见 04）；
- `libraryDir`、密钥、完整 persona/profile 不上报；
- 不存在 `track_id` 列：创建项目助手不会创建 track。

### 2.2 `dsh_teamwork_project_assistant`

项目与助手的关系。把助手拉入项目只建立这一行，不创建 track/issue/session。

| 列 | 类型 | 空 | 说明 |
|---|---|---|---|
| `id` | INTEGER PK | 否 | 自增 |
| `project_id` | INTEGER | 否 | Teamwork 项目 |
| `assistant_id` | TEXT | 否 | assistant |
| `summary` | TEXT | 是 | 用户把助手拉进项目时填写的职责说明；项目级，可不同 |
| `capabilities` | TEXT | 是 | 用户填写的项目内能力标签，JSON 数组；项目级 |
| `added_by` | TEXT | 否 | 添加者 Teamwork 账号 |
| `created_at` / `updated_at` | TEXT | 否 | UTC ISO |

建议索引：

```sql
uk_tw_project_assistant       (project_id, assistant_id)
idx_tw_project_assistant_asst (assistant_id)
```

服务的约束：只有 assistant 所属账号（或项目管理者）可加入；项目归档/助手不存在时拒绝；删除项目助手时如有 active ultra group 引用需拒绝或先关闭。

说明：

- `summary` / `capabilities` 是**项目级**信息，由用户拉助手进项目时填写；同一个 assistant 在不同项目可不同；
- 它们不是 assistant 级字段，不进入 assistant 目录上报；
- 组上下文通过 group 所属 `project_id` + member 的 `assistant_id` 读取本项目的 `project_assistant.summary` / `capabilities`。

### 2.3 `dsh_teamwork_ultra_group`

| 列 | 类型 | 空 | 说明 |
|---|---|---|---|
| `id` | INTEGER PK | 否 | 自增 |
| `group_id` | TEXT | 否 | 组 UUID；唯一 |
| `project_id` | INTEGER | 否 | 所属项目 |
| `name` | TEXT | 否 | 讨论组名 |
| `status` | TEXT | 否 | `pending` / `ready` / `active` / `closed` |
| `created_by` | TEXT | 否 | 创建者账号 |
| `created_at` / `updated_at` | TEXT | 否 | UTC ISO |
| `closed_at` | TEXT | 是 | 归档时间 |

建议索引：

```sql
uk_tw_ultra_group_id          (group_id)
idx_tw_ultra_group_project    (project_id, status)
idx_tw_ultra_group_updated    (updated_at DESC)
```

状态定义：

- `pending`：存在尚未 `ready` 的成员，或前一次创建/变更尚未完成；
- `ready`：当前所有 **assistant** 成员 ready，尚未开始过组内消息；人类成员不影响 ready；
- `active`：第一条合法 message event 被接受；assistant 与 human 成员集合冻结；
- `closed`：归档。

组长不冗余存储在本表，由 `ultra_member` 的唯一 role=ultraimp 决定；需要快速查询时 JOIN 成员表。

### 2.4 `dsh_teamwork_ultra_member`

组成员及组内 track 映射。

| 列 | 类型 | 空 | 说明 |
|---|---|---|---|
| `id` | INTEGER PK | 否 | 自增 |
| `group_id` | TEXT | 否 | ultra group |
| `assistant_id` | TEXT | 否 | assistant |
| `role` | TEXT | 否 | `ultraimp` / `sceneimp` |
| `status` | TEXT | 否 | `pending` / `ready` / `failed` / `left` |
| `instance` | TEXT | 否 | 创建/承载该组轨道的实例 |
| `track_id` | TEXT | 是 | 该组在该实例的 imp trackId；就绪后填写；稳定标识 |
| `last_error` | TEXT | 是 | 创建失败/重试说明 |
| `created_at` / `updated_at` | TEXT | 否 | UTC ISO |
| `ready_at` | TEXT | 是 | 进入 ready 的时间 |

建议索引：

```sql
uk_tw_ultra_member            (group_id, assistant_id)
uk_tw_ultra_member_leader     (group_id) WHERE role = 'ultraimp'
idx_tw_ultra_member_assistant (assistant_id, status)
idx_tw_ultra_member_group     (group_id, status)
```

说明：

- group 内同一 assistant 只能有一个 member；
- partial unique 保证每组最多一个 ultraimp；创建服务保证至少一个；
- 成员表只保存 assistantId + trackId；没有有效 `track_id` 不能 ready；
- issueId 不写入成员表：主 issue 由 imp 本地维护，会因终态/归档/不可打开而轮换，trackId 才是稳定标识；
- `instance` 在加入时快照，用于事件路由；如果助手迁移实例，需要处理旧 track/成员的清理（后续）；
- 删除成员在 v1 不推荐；若支持，只允许 `pending`/`ready` 且未 active，并发 `track.retire` 事件。

### 2.5 `dsh_teamwork_ultra_event`

只追加的事件；事件本身不包含接收者/ACK 状态，支持一个事件投多个 recipient。

| 列 | 类型 | 空 | 说明 |
|---|---|---|---|
| `id` | INTEGER PK | 否 | 全局单调排序（AUTOINCREMENT） |
| `event_id` | TEXT | 否 | 事件 UUID；幂等键 |
| `group_id` | TEXT | 否 | 所属讨论组 |
| `kind` | TEXT | 否 | `track.create` / `track.retire` / `message` |
| `sender_kind` | TEXT | 是 | `assistant` / `human`；message 必填 |
| `sender_assistant_id` | TEXT | 是 | 发送者 assistant；human 消息为空 |
| `sender_track_id` | TEXT | 是 | 发送者 track；assistant 消息使用 |
| `sender_user_id` | TEXT | 是 | 发送者 human 的用户账号；human 消息使用 |
| `target_kind` | TEXT | 是 | `assistant` / `human`；message 必填 |
| `target_id` | TEXT | 是 | assistantId 或 human userId；目标 assistant 的 track 由 delivery 解析 |
| `payload` | TEXT | 是 | JSON：消息文本等；附件放在附件表，不重复写入 payload |
| `created_at` | TEXT | 否 | UTC ISO |

建议索引：

```sql
uk_tw_ultra_event_id     (event_id)
idx_tw_ultra_event_group (group_id, id)
```

- `ultraimp`/`sceneimp` 不是独立 kind；由成员角色决定；
- 事件接收者、目标 track、投递状态在 delivery 表；但人类 target 没有 delivery，只在消息日志中；
- 事件同时充当讨论组消息日志：人类页面读取消息事件（含 assistant/human sender 与 target）；
- 人类消息的 sender_user_id 来自认证账号，不能由客户端伪造；`@` 解析结果由页面提交、服务端校验；
- 组内消息不会因为删除/变更成员而复制历史；新成员看不到未投递给它的旧事件（见开放问题）。

### 2.6 `dsh_teamwork_ultra_delivery`

一条事件对一个接收助手的投递。

| 列 | 类型 | 空 | 说明 |
|---|---|---|---|
| `id` | INTEGER PK | 否 | 自增 |
| `event_id` | TEXT | 否 | 事件 |
| `recipient_assistant_id` | TEXT | 否 | 接收助手 |
| `recipient_track_id` | TEXT | 是 | 目标组 track；`track.create` 时为空 |
| `recipient_instance` | TEXT | 是 | 创建事件时的目标实例快照 |
| `status` | TEXT | 否 | `pending` / `delivered` / `acked` / `failed` |
| `attempts` | INTEGER | 否 | 默认 0 |
| `available_at` | TEXT | 是 | 重试可用时间 |
| `delivered_at` | TEXT | 是 | 最近一次返回时间 |
| `acked_at` | TEXT | 是 | 插件确认时间 |
| `last_error` | TEXT | 是 | 最近失败原因 |
| `created_at` / `updated_at` | TEXT | 否 | UTC ISO |

建议索引：

```sql
uk_tw_ultra_delivery              (event_id, recipient_assistant_id)
idx_tw_ultra_delivery_pending     (recipient_assistant_id, status, id)
idx_tw_ultra_delivery_track       (recipient_assistant_id, recipient_track_id, status, id)
idx_tw_ultra_delivery_instance    (recipient_instance, status, id)
```

投递语义：

- event 是内容；delivery 是每个接收者的独立状态；
- `track.create` 的接收者用 `assistant_id` 匹配（尚无 track）；
- `message` 的接收者用 `assistant_id` + `track_id` 匹配；
- 轮询不要求独占 lease：插件按分页读取 `pending` 或 `delivered` 未 ACK 的记录，处理后 ACK；
- 至少一次投递；插件用 `event_id` 做幂等：
  - message → 作为 imp `messages.send.msgId`；
  - track.create → 以 `group_id + assistant_id` 校验已有 track，存在则复用；
- `failed` 由超过最大重试/明确不可恢复错误设置，保留给人工处理；不静默删除。

### 2.7 ultra 群消息附件（复用现有附件表）

不新建表，复用 `dsh_teamwork_issue_attachment`（现有 target_type: issue/comment）：

| 字段 | ultra_message 语义 |
|---|---|
| `target_type` | `'ultra_message'`（新增枚举） |
| `target_id` | `dsh_teamwork_ultra_event.event_id`；该 event 必须 `kind='message'` |
| `file_id` | Teamwork file service 上传后的 fileId |
| `file_name` | 上传时的文件名，供目标下载后恢复显示名 |
| `role` | 固定 `'assigner'`（发送方提供） |

说明：

- 附件属于 message event，所有 recipient 共享同一批附件；
- 目标不能是 assistantId，否则无法区分同一 assistant 的多条消息；
- 现有唯一索引 `(target_type, target_id, file_id)`、文件删除和查询逻辑可复用；
- 出向附件权限由模型的 owner + `attachment_whitelist` 说明和 ultra 目标校验共同约束；Teamwork 不解析 Lark allowlist；owner 不在 whitelist 中但仍允许；
- 现有表没有 `kind` 列；目标插件按文件名推断 image/file，imp 对两者都走评论附件；
- 需要同步更新 SQLite `ck_tw_attachment_target`、Teamwork `ATTACHMENT_TARGET_TYPES`、SDK 类型和 add/list 校验；role 仍为 `assigner`，不新增 role。

### 2.8 `dsh_teamwork_ultra_human_member`

讨论组中的人类成员。人类不是 assistant，没有 role/track/instance/ready；只是参与/查看讨论组消息的用户账号。

| 列 | 类型 | 空 | 说明 |
|---|---|---|---|
| `id` | INTEGER PK | 否 | 自增 |
| `group_id` | TEXT | 否 | ultra group |
| `user_id` | TEXT | 否 | Teamwork 用户账号 |
| `added_by` | TEXT | 否 | 添加者 Teamwork 账号 |
| `created_at` / `updated_at` | TEXT | 否 | UTC ISO |

建议索引：

```sql
uk_tw_ultra_human_member      (group_id, user_id)
idx_tw_ultra_human_member_usr (user_id)
```

说明：

- 人类成员不进入 `ultra_member`，不参与组 ready；ready 仍只看 assistant track；
- 人类成员可在 `pending`/`ready` 阶段加入/移除，`active` 后与 assistant 一起冻结；
- 人类成员 ID 进入 ultra 注入的组上下文名单；
- 页面访问/发送必须校验 human 是该组成员；不能仅靠隐藏按钮；
- 人类消息通过组消息 API 写入 `ultra_event`（sender_kind=human），不经过 imp app/track；
- 人类消息 target 为 human 时只写消息日志，不生成 assistant delivery。

## 3. 上报（assistant report）

```http
POST /dsh-teamwork/v1/ultra/assistants/report
{
  "accountId": "yukino",
  "instance": "192.168.3.7:3080",
  "assistants": [
    {
      "assistantId": "...",
      "name": "测1",
      "templateId": "lark-assistant",
      "pluginName": "@meiyukichan/dsh-magica-imp-lark"
    }
  ]
}
```

- 每台实例的 ultra 插件在加载时、以及本地 app 变化时上报**该实例的 app 快照**；
- 服务端按 `(account_id, instance)` 做快照语义：本轮未出现的旧助手标为 `inactive`，不删除；
- 加载时无需等待 Teamwork 可用：失败后退避重试，不阻塞 imp 正常运行；
- 不上报 track/issue/会话/库路径/具体人格内容；
- 不上报 `summary` / `capabilities`；这些是项目级字段，在 `project_assistant` 中由用户填写；
- `account_id` 是 Teamwork 账号；当前 imp app 的 `account.owner` 是平台侧 owner（如 Lark union id），两者不是同一概念，需在 UI/上报中明确区分。

## 4. 项目助手与讨论组 API（草案）

以下都走 Teamwork 认证；具体 path 可按现有 `/dsh-teamwork/v1` 规范调整。

### 4.1 项目助手

```http
GET    /projects/:projectId/assistants
POST   /projects/:projectId/assistants       { assistantId, summary?, capabilities? }
PATCH  /projects/:projectId/assistants/:assistantId  { summary?, capabilities? }
DELETE /projects/:projectId/assistants/:assistantId
```

### 4.2 助手目录

```http
GET /ultra/assistants?mine=1
GET /ultra/assistants?projectId=24
```

### 4.3 讨论组与成员

```http
POST   /ultra/groups
       { projectId, name, ultraAssistantId, humanUserIds?: ["..."] }
POST   /ultra/groups/:groupId/members
       { assistantIds: ["..."] }          // 先写 pending member，再发 track.create
DELETE /ultra/groups/:groupId/members/:assistantId
       // 仅在 pending/ready 且未 active 时；产生 track.retire
POST   /ultra/groups/:groupId/humans
       { userIds: ["..."] }
DELETE /ultra/groups/:groupId/humans/:userId
       // 仅在 pending/ready 且未 active 时

GET    /ultra/groups/:groupId
GET    /ultra/groups?projectId=24
POST   /ultra/groups/:groupId/close
```

组创建/加成员服务：

1. 校验 project、assistant∈project、assistant.instance 在线/已上报；
2. 校验 invite 的角色/唯一 ultraimp；
3. 写 group + members(pending) + `track.create` events（同一事务，**先占位，再发事件**）；members 仅以 assistantId/role/instance 占位，不写 issueId、不要求已有 trackId；
4. 插件创建 track 后以 trackId 回写 member → ready（不保存 issueId）；重算 group 状态；
5. human members 只写 `ultra_human_member`，不参与 track 创建/ready；human 变更仅限 pending/ready；
6. group ready 只由 assistant member 决定；group active 后 assistant 与 human 成员都冻结。

### 4.4 事件产出

插件出向 `imp_response` 后写事件：

```http
POST /ultra/groups/:groupId/messages
{
  "senderAssistantId": "...",
  "senderTrackId": "...",
  "targetKind": "assistant" | "human",
  "targetId": "...",              // assistantId 或 human userId
  "text": "...",
  "attachments": [
    { "fileId": "<uploaded fileId>", "fileName": "diagram.png" }
  ]
}
```

人类页面使用另一个接口（sender 从 Teamwork 认证账号推断，不接受客户端伪造）：

```http
POST /ultra/groups/:groupId/human-messages
{
  "targetKind": "assistant" | "human",  // 省略 = 默认 ultraimp
  "targetId": "...",                    // 省略时默认 ultraimp
  "text": "...",
  "attachments": [ ... ]
}
GET /ultra/groups/:groupId/messages?after=<event id>&limit=50
```

人类页面只能读取/写入该消息流；读取要求是组 human member。`POST human-messages` 做同样校验。`@` 是页面解析后提交的 target；服务端再验证目标 belongs to group。

服务层必须：

- 校验 group 处于 `ready` / `active`；
- 校验 sender 是该组成员，target 是组内成员，且角色符合协议（assistant → 仅协议允许的 assistant/human 目标；human → assistant 或 human）；
- assistant 目标是 human 时只写消息日志，不生成 assistant delivery；agent 目标为其他 sceneimp 时，sceneimp 侧校验必须拒绝（除非源协议允许 ultraimp）；
- human 消息无 target 时默认 ultraimp；target human 时不生成 assistant delivery；human @ 自己或未知对象拒绝；
- 目标 human 时必须校验其仍在 group human member 表中；目标 assistant 必须校验其仍是 group member；
- 第一条合法 message event 把 group 置为 `active`；
- 生成 event；仅当 target 是 assistant 时生成 delivery；event 的 `sender_*` 由服务端的可信调用身份/参数校验产生；
- 不允许在 `pending` 阶段发消息；
- 附件 target 为 `ultra_message`，target_id 为本次 event_id，role 为 `assigner`。

### 4.5 轮询与 ACK

```http
GET  /ultra/deliveries?assistantIds=a1,a2&trackIds=t1,t2&limit=50
POST /ultra/deliveries/:deliveryId/ack
POST /ultra/deliveries/:deliveryId/fail { error }
```

- 插件从本地缓存知道自己的 assistantIds/trackIds；
- `track.create` 只需要 assistantIds；
- `message` delivery 返回 event 的附件元数据（fileId，file_name 等）；插件再通过 file service 下载；
- 返回按 delivery.id 升序；
- ACK 幂等；
- 插件崩溃/重启后重新轮询未 ACK 的记录；
- 服务端不推送长连接。轮询间隔建议独立配置（例如默认 2–5 秒），使用 `ctx.effect` 清理定时器。

## 5. 本地 JSON（ultra 插件缓存）

建议路径：`$DSH_HOME/storages/ultra/groups.json`（与 `imp-tracks.json`、castboard 文件分开）。

```json
{
  "version": 1,
  "instance": "192.168.3.7:3080",
  "accountId": "yukino",
  "groups": {
    "<group_id>": {
      "projectId": 24,
      "name": "登录超时排查组",
      "status": "ready",
      "members": {
        "<assistant_id>": {
          "role": "ultraimp",
          "instance": "192.168.3.7:3080",
          "trackId": "<track_id>",
          "summary": "负责统筹与验收",
          "capabilities": ["coordination"],
          "status": "ready"
        }
      },
      "humans": {
        "<user_id>": { "name": "张三" }
      }
    }
  }
}
```

- 只缓存本实例参与的 group、assistant member 和 human participant 映射；
- Teamwork 是事实来源，缓存可重建；
- 缓存里的 member trackId 供 ultraimp 的 `at` 校验、消息路由和上下文渲染；sceneimp 的模型上下文过滤掉其他 sceneimp；
- human 列表用于 @/直接回复和页面显示；human ID 不进入 imp；
- 文件写入原子化，不写 platform token / 密钥 / 完整消息日志；
- 如果本地缓存丢失，重新从 Teamwork 拉 group/member/human；未 ACK 的 delivery 仍能补投。

## 6. 权限与可见性（待确认）

- assistant 上报/项目助手/讨论组 API 需要 Teamwork 认证；
- 建议项目助手只能由 owner 或项目管理者添加；组只能由项目成员创建；
- 当前 Teamwork 服务没有细粒度资源级授权，若要“私人助手不可见”，需要在 API/项目成员层补；这是后续安全问题，不应在 v1 中假装已解决；
- 消息事件的 sender/target 校验由服务端和插件双保险；仅隐藏 context 中的 trackId 不是安全边界。

## 7. 与现有 Teamwork 表的关系

- `assistant`/`project_assistant` 是新增的助手维度；不复用 `project_member`（那是人工账号成员）；
- 成员表不保存主 issue 引用；主 issue 由 imp 本地 track 维护并懒创建/轮换；现有 castboard 问题的 `source=im` 隐藏规则不变；
- 不新增 `assistant_track` 的全局同步表；讨论组 track 在 `ultra_member`，原生 Lark track 留在本地；
- 团队消息事件不写 `dsh_teamwork_issue_comment` 作为总线（但目标 imp 入站经 `messages.send` 会写目标主 issue 的评论，这是 imp 的入站落点）。
