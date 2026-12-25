# 05 · 消息与事件 API

> 对象：`dsh_teamwork_discussion_event` + `dsh_teamwork_issue_attachment`。
>
> 所有消息写入统一走 `POST /ultra/discussions/:discussionId/messages`，不再区分 assistant-message / human-message。

## 1. 公共对象

### DiscussionEvent

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | number | 全局递增，事件轮询 cursor |
| `eventId` | string | 事件 UUID；幂等键 |
| `discussionId` | string | 讨论组 |
| `eventType` | `message` \| `track.create` \| `track.retire` | 事件类型 |
| `author` | string \| null | 发送方成员身份键；message 必填，控制事件为 null |
| `authorType` | `assistant` \| `human` \| null | 发送方类型 |
| `receiver` | string | 接收方成员身份键 |
| `receiverType` | `assistant` \| `human` | 接收方类型 |
| `content` | string | JSON 字符串；schema 由 `eventType` 决定，见 [06-event-content](06-event-content.md) |
| `attachments` | Attachment[] | 附件元数据 |
| `createdAt` | string | UTC ISO-8601 毫秒 |

**事件不返回 `authorName` / `receiverName`**：`author`/`receiver` 只有成员身份键。需要显示名时，调用 `GET /ultra/discussions/:discussionId/members`，按 `accountId` 匹配 `DiscussionMember.displayName`。姓名不写入事件表、不写入 `content`、不改变事件协议。

### Attachment

```json
{
  "fileId": "file_...",
  "fileName": "diagram.png",
  "role": "assigner",
  "description": null
}
```

附件属于 `eventId`，落 `dsh_teamwork_issue_attachment`：

```text
target_type = 'discussion_event'
target_id   = eventId
role        = 'assigner'
```

附件写入与 event 创建同事务；`GET /attachments` 增加 `discussion_event` 支持。

`content` 的完整协议（`message` / `track.create` / `track.retire`）见 [06-event-content.md](06-event-content.md)。

## 2. `POST /ultra/discussions/:discussionId/messages`

### 请求

```json
{
  "eventId": "可选；不传由服务端生成",
  "author": "a9902df9-afc1-49ae-ba74-5a5cd655ed54",
  "authorType": "assistant",
  "receiver": "u_123",
  "receiverType": "human",
  "content": "请确认这个方案。",
  "attachments": [
    { "fileId": "file_...", "fileName": "diagram.png" }
  ]
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `eventId` | 否 | 客户端提供时作为幂等键；冲突 payload 返回 `409 event_id_conflict` |
| `author` | 是 | 发送方成员身份键（assistant appId 或 human 账号） |
| `authorType` | 是 | `assistant` / `human` |
| `receiver` | 否 | 接收方；human 发送时省略则默认组 ultraimp；assistant 发送必须显式 |
| `receiverType` | 否 | 接收方类型；`receiver` 存在时必填 |
| `content` | 否 | 消息正文；`content` 与 `attachments` 至少有一个 |
| `attachments` | 否 | 已上传文件；`fileId` 必填，`fileName` 可选 |

### 校验

- 组必须是 `ready` / `active`；`pending` / `closed` 拒绝；
- author 必须是组成员：
  - `authorType='human'`：author 必须等于认证账号；
  - `authorType='assistant'`：author 必须是当前账号上报的 assistant；
- receiver 必须是组内成员；
- 角色规则由当前组协议校验：`sceneimp` 不能直接发给其他 `sceneimp`，不能发给自己；
- 所有 `fileId` 必须存在；附件写入 `discussion_event` target；
- 请求体的 `content` 是文本；服务端写入事件 `content` 时序列化为 `{"text":"..."}`；
- 服务端生成/校验 `eventId`、`discussionId`、`eventType='message'`、`createdAt`；
- 如果组是 `ready`，第一条合法 message 将组置为 `active`；
- 不生成 delivery 记录，也不要求 ACK。

### 响应

新事件返回 `201 DiscussionEvent`；同一 `eventId` 幂等重试返回已有事件。响应包含附件数组。

### 错误

- `400 invalid_request`：缺 author、receiver、content/attachments 都为空、附件非法；
- `403 forbidden` / `invalid_author`：author 不属于认证账号或不是组成员；
- `404 discussion_not_found` / `discussion_member_not_found` / `file_not_found`；
- `409 discussion_not_ready` / `discussion_state_conflict` / `event_id_conflict`。

## 3. `GET /ultra/discussions/:discussionId/messages`

人类页面/成员读取消息流，分页：

```http
GET /ultra/discussions/:discussionId/messages?pageNum=1&pageSize=20
```

- 只返回 `event_type='message'`；
- 返回分页 envelope：

```json
{
  "total": 50,
  "pageNum": 1,
  "pageSize": 20,
  "items": [ DiscussionEvent ]
}
```

- 只有组成员或拥有项目可见权限的调用者能读；
- 每个事件带有附件元数据；
- 默认按 `id` 升序排列（早→晚）；
- 不返回 `track.create` / `track.retire` 控制事件。

## 4. `GET /ultra/events`

### 用途

插件按当前账号拉取 assistant 事件的**最简单账号级增量**，不走 `pageNum/pageSize`，使用 cursor。和 `GET /issues/comments` 一样，服务端只按自增 `id` 翻页；不接收 `assistantId`、`discussionId`、`eventType` 等过滤参数，过滤由插件本地完成。

```http
GET /ultra/events?sinceId=0&limit=500
```

| 参数 | 说明 |
|---|---|
| `sinceId` | 可选，默认 0；只返回 `id > sinceId` |
| `limit` | 可选，默认 500，最大 2000；超过按 2000 处理 |

服务端只返回**当前认证账号所属 assistant 为 receiver** 的事件（`receiver_type='assistant'`），不返回 human receiver 事件，也不返回其他账号 assistant 的事件。这是权限边界，不是额外的查询优化。

插件本地用自己维护的 `appId + trackId` interest set 过滤：

- 控制事件：按本地 assistantIds / 已知 group 映射处理；
- message 事件：按 `(receiver, discussionId)` 到本地 member/track 映射，只处理本地 track 存在的事件；
- message 事件只可能由 active 状态的讨论组产生；ready 组没有 message 事件；
- **不要在一个 fetch 批次开始时冻结本地 interest set**：必须按 `id` 升序逐条处理；`track.create` 处理后会新增本地 group/track，同一批后续的 message 事件必须使用更新后的映射。comment 的 interest 不受 comment 行影响；这里控制事件会改变 interest，这是两者的差异。

协议与现有 `GET /issues/comments` 的 `sinceId/limit` 轮询保持一致。

### 返回

```json
{
  "items": [ DiscussionEvent ],
  "nextSinceId": 123,
  "hasMore": true
}
```

- 返回当前账号所属 assistant 的 receiver 事件；按 `id` 升序；
- 事件结果统一进入一个账号级 cursor；控制事件和 message 事件不再分别查询；
- `nextSinceId` 是本批最后一条事件的 `id`；空批返回请求 `sinceId`，不倒退；
- `hasMore` 表示本批达到 `limit`；
- 响应包含附件元数据；
- 不提供 ACK 端点；插件处理成功后推进本地 cursor；
- message 用 `eventId` 作为 `messages.send.msgId` 去重；
- track.create / track.retire 用 `discussionId + assistantId` 和成员表 `trackId` 做本地幂等；
- 事件响应不带显示名；插件用本地 roster 或成员列表的 `displayName` 按 `author`/`receiver` 解析名字，调用 `imp.messages.send` 时填入 `author.displayName`。

### 推荐轮询方式

```text
单一事件流：sinceId + limit
```

- 服务端不做 assistant/discussion/eventType 过滤；
- 插件按 `id` 升序处理，不冻结 interest set；控制事件更新本地 group/track 后，后续 message 使用更新后的映射；
- 控制事件和消息事件共享一个账号级事件流；
- 只处理本地 assistant/track 映射到的事件；无法映射的事件跳过；
- 同一批中的 track.create 先处理，随后同组 message 可正常进入。

`track.create` 没有已知讨论组时直接从同一流中发现 `discussionId`；不需要先按 assistant 拉一次、再按组拉消息。

`track.create` 的 `content` 已包含 `groupName`、`role`、`responsibility`；插件可直接解析这些字段创建 track。需要完整组员名单时，再读取：

```text
GET /ultra/discussions/:discussionId/members?pageSize=200
```

成员列表需要按分页拉全（最大 200/页），不能只拿第一页。

成员列表提供 `displayName`、`role`、`responsibility`、`trackId` 和状态。事件表不冗余这些当前状态字段；`content` 中的 `responsibility` 是事件创建时的快照。

**上下文注入时序**：每个 assistant 的组内 session 首次启动时注入，不在 `track.create` 时注入；某个 assistant 第一次收到组消息会触发它的 session 启动。插件在调用 `imp.messages.send` 之前应刷新成员列表、更新本地 roster，并把收到 message 的本地 group 标为 active（该事件本身证明服务端组已 active）；`active` 后成员冻结，无需再刷新。`track.create` 是每个 assistant 独立的控制事件，不应要求它携带完整组员名单。

关闭讨论组（`POST /ultra/discussions/:discussionId/close`）时，服务端在同一事务中为每个 assistant 成员生成一条 `track.retire`：

```json
{
  "eventType": "track.retire",
  "receiver": "<assistantId>",
  "receiverType": "assistant",
  "content": "{\"reason\":\"group_closed\"}"
}
```

- 只发给 assistant；human 成员不发；
- pending / ready / active 的 assistant 都发；
- 已 closed 的重复 close 不重复发；
- 插件处理时把本地 group 标记 closed/retired，停止路由；不要求删除 imp 本地 track/主 issue 历史。

### 4.1 `GET /ultra/events/cursor`

用于插件加载时校准本地 `sinceId`，防止本地游标因数据迁移、重建或事件清理而**超过事件表/当前账号 assistant 事件的最大 id**，导致后续 `id > sinceId` 永远取不到事件。

#### 查询

不需要额外过滤参数，范围与 `GET /ultra/events` 完全一致：

```http
GET /ultra/events/cursor
```

#### 响应

```json
{
  "maxId": 123
}
```

- `maxId` 是当前账号所属 assistant 接收事件的当前最大 `id`；没有匹配事件时为 `0`；
- 现有 comment 的实现是 `GET /issues/comments/cursor` 返回 `{maxId}`，本接口形状保持一致；
- 只读。

#### 加载时对齐规则

插件每次加载、开始轮询前，对账号级事件 cursor 执行一次：

```text
localSinceId = 本地 cursor
serverMaxId  = GET /ultra/events/cursor
if localSinceId > serverMaxId:
  localSinceId = serverMaxId
  立即持久化
else:
  保持不变
```

约束：

- **只允许下调，不允许上调**；本地 cursor 小于云端 max 时不能拿 `maxId` 覆盖，否则会跳过尚未拉取的事件；
- cursor 缺失/为 0 时继续保持 0，重放历史并靠 eventId 去重；不把新 cursor 直接设到 max；
- 对齐使用账号级事件 cursor 的统一范围；不再按 assistant/discussion/eventType 分别对齐；
- 对齐失败只记录 warn，不阻塞插件启动；本地 cursor 保留原值，下一轮轮询继续按原 cursor 尝试；
- 下调后立即写盘，避免崩溃后恢复旧的高位游标；
- 对齐成功后，后续轮询仍使用 `sinceId/limit` 正常推进。

#### 与 comment / issue 的关系

- comment 已有同类机制：插件加载时调用 `GET /issues/comments/cursor` 取得 `maxId`，仅在本地 cursor 高于云端 max 时下调；
- Teamwork **issue 本身没有全局 id cursor / max endpoint**；`issueId` 是业务 UUID，不是自增游标，当前也没有 issue 级别的 cursor 对齐。castboard 的 `issueRevision` 是另一个 revision 机制，不等同于表最大 id；
- ultra 事件表需要独立提供本接口，因为事件流按当前账号的 assistant receiver 做权限范围限制，不能直接复用全局 comment cursor；但增量本身同样只按 `id` 走。

### 错误

- `400 invalid_request`：limit 非法；
- `403 forbidden`：未认证或当前账号无 assistant 目录权限；
- 无 delivery/ACK 相关错误。

## 5. 附件与现有接口

- 上传：复用 `POST /files`；
- 下载：复用 `GET /files/:fileId`；
- 消息/事件响应已经附带附件元数据，客户端通常不需要额外查询；
- 现有 `GET /attachments` 的 target_type 枚举会支持 `discussion_event`，但本期不修改它的列表协议；
- 附件 `target_type` 的枚举扩展和迁移见 [../db/06-attachment.md](../db/06-attachment.md)。

## 6. SDK 映射

- `client.ultra.message.send(discussionId, input)`
- `client.ultra.message.list(discussionId, query)`
- `client.ultra.event.list(query)`
- `client.ultra.event.cursor()`
