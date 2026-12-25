# 05 · `dsh_teamwork_discussion_event`

> 状态：**字段已确认**。合并原 `ultra_event` + `ultra_delivery`；直接作为讨论组的消息/事件日志，不保存逐接收者投递状态。

## 1. 用途

- 记录讨论组的消息、`track.create`、`track.retire` 事件；
- 一条事件只有一个目标（v1 不做 fan-out），因此一条记录就是一次目标事件；
- 人类页面读取消息事件；实例插件按接收方 assistant + 本地 `id` cursor 轮询；
- 不使用单独 delivery 表、不存 ACK/attempt/available_at；
- 结构参考 `dsh_teamwork_issue_comment`：唯一 ID、作用域、author/content、author 类型、时间；讨论组额外保留 receiver 与 `event_type`。

## 2. 建议字段

| 列 | 类型 | 空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | 否 | — | 全局递增排序，插件轮询 cursor |
| `event_id` | TEXT | 否 | — | 事件 UUID；唯一；imp 幂等键 |
| `discussion_id` | TEXT | 否 | — | 所属讨论组 |
| `event_type` | TEXT | 否 | — | `message` / `track.create` / `track.retire` |
| `author` | TEXT | 是 | — | 发送方身份键，与成员表 `account_id` 同值；message 必填 |
| `author_type` | TEXT | 是 | — | `assistant` / `human`；message 必填，控制事件为 NULL |
| `receiver` | TEXT | 否 | — | 接收方身份键，与成员表 `account_id` 同值 |
| `receiver_type` | TEXT | 否 | — | `assistant` / `human` |
| `content` | TEXT | 否 | — | **JSON 字符串**；schema 由 `event_type` 决定，见 [api/06-event-content](../api/06-event-content.md) |
| `created_at` | TEXT | 否 | now | UTC ISO-8601 毫秒 |

## 3. 约束与索引

```sql
uk_tw_discussion_event_id              (event_id)
idx_tw_discussion_event_group          (discussion_id, id)
idx_tw_discussion_event_receiver       (receiver_type, receiver, id)
idx_tw_discussion_event_receiver_group (receiver_type, receiver, discussion_id, id)
```

约束：

- `event_type IN ('message', 'track.create', 'track.retire')`；
- `author_type IN ('assistant', 'human')`（控制事件为 NULL）；
- `receiver_type IN ('assistant', 'human')`；
- message 事件要求 `author`、`author_type`、`receiver`、`receiver_type` 非空；
- 所有事件 `content` 均为合法 JSON 字符串；具体字段由 JSON 协议校验；
- `track.create` / `track.retire` 目标是 assistant，`author` / `author_type` 为 NULL；
- 一条事件只有一个 `receiver`，不做单事件多目标；
- 事件只追加，不更新、不删除；删除讨论组时按业务策略归档，不物理删除事件。

## 3.1 与评论表的对应

| 评论表 | 事件表 |
|---|---|
| `comment_id` | `event_id` |
| `issue_id` | `discussion_id` |
| `author` | `author` |
| `content` | `content` |
| `comment_author_type` | `author_type` |
| `created_at` | `created_at` |

评论表的 `comment_role` 对应组成员角色，讨论组事件不冗余，读 `discussion_member.role`；评论表没有 receiver，讨论组消息需要显式 `receiver`，这是事件表额外保留的字段。

## 4. 轮询与幂等

- 插件按当前认证账号的 assistant receiver 事件做**简单增量**：`receiver_type='assistant'` + 当前账号权限范围，`id > since_id`；不把 assistant/discussion/eventType 列表作为服务端查询条件；
- 控制事件和 message 事件共用同一个账号级 `since_id` cursor；插件按 `id` 顺序逐条处理，不冻结整批本地 `appId+trackId` 映射：
  - `track.create` 用于发现本地尚无的新讨论组；不能因为当前本地 group 未知就跳过；
  - message 事件按 `(receiver, discussion_id)` 映射到本地 track，只处理本地 track 存在的事件；
  - message 事件只由 active 组产生，ready 组没有 message 事件；
- 查询与 comment 一样只做最简单的自增 id 增量，范围过滤留到插件本地；后续再优化服务端过滤；
- 关闭讨论组：在同一事务中为关闭时仍存在的每个 assistant 成员插入 `track.retire`，`content={"reason":"group_closed"}`；human 不发；已 closed 的重复 close 不重复发；
- 不要求服务端 ACK，服务端不保存投递状态；
- message 用 `event_id` 作为 imp `messages.send.msgId` 去重；
- `track.create` / `track.retire` 以 `discussion_id + receiver` 和成员表 `track_id` 做本地幂等；
- 序号使用 `id`；同一讨论组内按 `id` 升序，跨讨论组共享全局顺序。
- `receiver` 是成员身份键，不是 trackId；本表不冗余 receiver track。
- `author` 同样是成员身份键；本表不冗余 author track。assistant 发送者如需来源 track，也按 `(discussion_id, member_kind='assistant', account_id=author)` 从成员表解析。
- 接收方 assistant 的 track 解析：`(discussion_id, member_kind='assistant', account_id=receiver)` → `dsh_teamwork_discussion_member.track_id`；
- `track.create` 事件发生时目标 assistant 可能还没有 track，所以不能把 receiver 存成 trackId；插件创建 track 后回写成员表；`track.create.content` 带 groupName/role/responsibility，具体见 [api/06-event-content](../api/06-event-content.md)；
- message 事件要求接收方成员已 `ready`，此时成员表 `track_id` 已存在；
- human receiver 没有 track，也没有插件轮询，只通过人类页面读取。

## 5. 附件

复用 `dsh_teamwork_issue_attachment`：

- `target_type = 'discussion_event'`
- `target_id = event_id`（必须 event_type='message'）
- `role = 'assigner'`（沿用附件表现有 role）

不新增附件表；message 的正文与附件共同组成一条消息。

## 6. 不放在本表

- 发送方/接收方成员的 `role`、`status`、`instance`：`discussion_member`；
- 接收方 assistant 的 track：`discussion_member.track_id`；
- 发送方/接收方名字：assistant 表或账号表；
- 投递状态、重试次数、ACK 时间：v1 不存；
- issueId：imp 本地。

## 7. 已确认

1. 事件表命名为 `dsh_teamwork_discussion_event`，而不是 `_message`；
2. 发送方使用 `author` / `author_type`，接收方使用 `receiver` / `receiver_type`；事件表没有 author_track；
3. 轮询是当前账号 assistant receiver 事件的简单自增 id 增量；控制事件与 message 事件共用一个账号级 cursor，插件本地按 appId+trackId 过滤；
4. 本表不冗余 receiver track，目标 track 从成员表查；
5. 本表没有 delivery/ACK 状态列；
6. 组上下文与 `at` 使用 assistantId（appId），trackId 只用于插件内部路由。
