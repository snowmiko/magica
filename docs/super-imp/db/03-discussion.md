# 03 · `dsh_teamwork_discussion`

> 状态：**字段已确认**。讨论组本身；不存组长、不存组成员、不存 track、不存消息。

## 1. 用途

- 一个项目下的讨论组；
- 维护组的生命周期状态；
- 成员、组长、track、事件分别在 `discussion_member` / `discussion_event`。

## 2. 建议字段

| 列 | 类型 | 空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | 否 | — | 内部主键 |
| `discussion_id` | TEXT | 否 | — | 讨论组 UUID；全局唯一 |
| `project_id` | INTEGER | 否 | — | 所属 Teamwork 项目；弱引用 |
| `name` | TEXT | 否 | — | 讨论组名 |
| `status` | TEXT | 否 | `pending` | `pending` / `ready` / `active` / `closed` |
| `created_by` | TEXT | 否 | — | 创建者 Teamwork 账号 |
| `created_at` | TEXT | 否 | now | UTC ISO-8601 毫秒 |
| `updated_at` | TEXT | 否 | now | UTC ISO-8601 毫秒 |
| `closed_at` | TEXT | 是 | — | 关闭时间 |

## 3. 约束与索引

```sql
uk_tw_discussion_id       (discussion_id)
idx_tw_discussion_project (project_id, status)
idx_tw_discussion_updated (updated_at DESC)
```

约束：

- `status IN ('pending', 'ready', 'active', 'closed')`；
- `name` 去除首尾空白后长度 1–100；
- 不存 `ultraimp_assistant_id`、`leader_id`、`track_id`、`member_count`；
- 不存成员集合；成员由 `dsh_teamwork_discussion_member` 决定；
- `created_by` 是 Teamwork 账号弱引用，不要求是组成员；
- `project_id` 是项目弱引用；如项目仍有讨论组，项目删除前由 service 阻止。

## 4. 状态语义

- `pending`：存在尚未 ready 的 assistant 成员，或成员变更尚未完成；
- `ready`：所有 assistant 成员 ready，尚未接受过组内消息；human 成员不影响 ready；
- `active`：第一条合法 message event 被接受；assistant/human 成员集合冻结；
- `closed`：归档；close 事务为每个 assistant 成员生成 `track.retire`（`reason='group_closed'`），human 不发。

状态迁移由 service 控制，不靠客户端直接改：

```text
pending → ready     （所有 assistant 成员 ready，且至少有一个 ultraimp）
ready   → pending   （新增 pending assistant，或某个 assistant 变为 failed/重新等待）
pending/ready → active（第一条合法消息）
任何状态 → closed   （归档 + track.retire 通知）
```

## 5. 明确不放在本表

- 组长：`discussion_member` 中唯一 `role='ultraimp'`；
- 成员：`discussion_member`；
- track：`discussion_member.track_id`；
- ready 状态：`discussion_member.status`；
- 消息/事件：`discussion_event`；
- 附件：复用 `dsh_teamwork_issue_attachment`。

## 6. 已确认

1. 讨论组名允许同一项目内重名，不做唯一约束；
2. `closed` 时写 `closed_at`，非 `closed` 状态不带 `closed_at`，由 service 保证一致；
3. 项目仍有讨论组时阻止删除项目，和“有 issue 不允许删项目”一致。
