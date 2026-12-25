# 06 · 事件 `content` JSON 协议

> 状态：**协议已定**。`dsh_teamwork_discussion_event.content` 不是自由文本；它是一个 **JSON 字符串**，具体 schema 由 `event_type` 决定。

## 1. 通用约定

- `content` 是合法 JSON 对象的文本；
- DB 存 `TEXT`，API 返回时仍为 **JSON 字符串**；客户端按 `eventType` 解析；
- `content` 不包含 `discussionId`、`eventType`、`author`、`receiver`、`attachments` 等列字段；
- `content` 不包含 `displayName` / `authorName` / `receiverName`；显示名通过成员列表的 `displayName` 按身份键映射；
- `content` 必须是对象，不允许裸数组、裸字符串或 null；
- 服务端生成事件时按事件类型写入确定性字段；未知 `event_type` 或未知字段应拒绝；
- 附件属于 `dsh_teamwork_issue_attachment`，不重复写入 `content`；
- 具体字段值来自服务端权威表；`track.create` 的 `responsibility` 是事件创建时的快照，当前值仍以 `discussion_member` 为准。

## 2. 协议总表

| `event_type` | `content` 形状 | 生成方 |
|---|---|---|
| `message` | `{ "text": string }` | 消息发送 API |
| `track.create` | `{ "groupName": string, "role": "ultraimp" \| "sceneimp", "responsibility": string }` | 讨论组创建/加成员 |
| `track.retire` | `{ "reason": "member_removed" \| "group_closed" }` | 成员移除/关闭策略 |

## 3. `message`

```json
{
  "text": "请确认这个方案。"
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `text` | string | 是 | 消息正文；可以为空字符串（例如只有附件）；附件不放在这里 |

发送接口 `POST /ultra/discussions/:discussionId/messages` 的请求体 `content` 是**文本**；服务端持久化时包装为 `{"text": <content>}`。事件查询返回的 `DiscussionEvent.content` 是已经序列化好的 JSON 字符串。

## 4. `track.create`

```json
{
  "groupName": "登录超时排查组",
  "role": "ultraimp",
  "responsibility": "负责统筹、验收与对齐"
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `groupName` | string | 是 | 讨论组名，用于 imp `createTrack` 的 label |
| `role` | `ultraimp` \| `sceneimp` | 是 | 该 assistant 的组内角色 |
| `responsibility` | string | 是 | 该 assistant 的组内职责，来自成员加入时的必填字段 |

`track.create` 的 `receiver` 列是目标 assistantId；`discussionId` 列是讨论组；event 的 author 为空。插件收到后可以：

1. 解析 `content`，取 `groupName` 作为 track label；
2. 用 `role`、`responsibility` 初始化自己在该组的上下文。

`track.create` 的 content **不包含完整组员名单**：这是给单个 assistant 的事件，此时其他成员可能尚未 ready，成员集合也还没有冻结。完整 roster 和上下文注入按以下时序处理：

1. 每个 assistant 各自收到 `track.create` 并创建 track；
2. 所有 assistant ready 后，讨论组变为 `ready`；
3. 某个 assistant 首次收到该组消息时，它的组内 session 首次启动，context provider 注入上下文；不同 assistant 的首次会话按各自首次收消息时间启动；
4. **在该 assistant 的第一次 `messages.send` 之前**，插件应分页拉全 `GET /ultra/discussions/:discussionId/members?pageSize=200`（max 200/页）刷新本地 roster，再启动 session；
5. `active` 后成员冻结，不再刷新。

因此 track.create content 只携带“本 assistant 创建 track 所需的最小信息”；完整组员资料由成员列表接口在首条消息前提供。这样也能拿到其他成员最后的 responsibility，而不是使用 track.create 时的快照。

## 5. `track.retire`

```json
{
  "reason": "member_removed"
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `reason` | `member_removed` \| `group_closed` | 是 | 移除成员或关闭讨论组的原因 |

`track.retire` 的目标是 assistantId；trackId 从成员表/local groups 缓存解析；本表不冗余 trackId。

关闭讨论组时，服务端在关闭事务中为每个 assistant 成员生成 `track.retire`，`reason='group_closed'`；human 成员不发。重复 close 不重复生成。插件收到后把本地 group 标记 closed/retired，停止路由；不要求删除 imp 主 issue/session 历史。

## 6. 存储与校验

- 表字段：`content TEXT NOT NULL`；
- 服务端写 event 前校验；
  - `message`：`text` 为 string；
  - `track.create`：`groupName` 非空、`role` 合法、`responsibility` 非空；
  - `track.retire`：`reason` 合法；
- `content` 是 JSON 字符串而不是对象；DB/API 不替调用者二次包装；
- API 事件响应返回字符串，客户端不要直接当对象访问，应按 `eventType` 解析；
- 如果后续增加字段/事件类型，必须同步本协议文档和 API/DB schema，不在旧事件里自由扩展。

## 7. DB / API 映射

- DB：`dsh_teamwork_discussion_event.content TEXT NOT NULL`，存上述 JSON 字符串；
- API：`DiscussionEvent.content: string`，不是 object；客户端按 `eventType` 解析；
- `track.create` 的 `groupName`、`role`、`responsibility` 是创建事件时的值；需要最新成员状态时读成员表；
- 生成点：
  - 消息发送：`message`；
  - 创建讨论组/添加 assistant：`track.create`；
  - 移除 assistant：`track.retire`，`reason='member_removed'`；
  - 关闭讨论组：`track.retire`，`reason='group_closed'`，每个 assistant 成员一条，和关闭同事务、幂等。
