# 06 · `dsh_teamwork_issue_attachment` 修改

> 状态：**字段已确认**。最后一张表：复用现有附件表，只新增讨论组事件的 target 类型。

## 1. 现状

现有字段：

```text
id
target_type       issue / comment
target_id
file_id
file_name
role              assigner / assignee
description
created_at
updated_at
```

现有约束/索引：

```sql
ck_tw_attachment_target  target_type IN ('issue', 'comment')
ck_tw_attachment_role    role IN ('assigner', 'assignee')
uk_tw_attachment         (target_type, target_id, file_id)
idx_tw_attachment_target (target_type, target_id)
idx_tw_attachment_target_role (target_type, target_id, role)
```

## 2. 修改

- `target_type` 增加 `'discussion_event'`；
- `target_id` 填 `discussion_event.event_id`；
- 该 event 必须是 `event_type='message'`；
- `role` 复用现有 `'assigner'`（发送方提供附件）；
- 不新增列、不新增附件表。

`discussion_event` 是事件表；只有 `message` 事件允许挂附件，`track.create` / `track.retire` 不允许挂附件。

## 3. 约束

```sql
ck_tw_attachment_target  target_type IN ('issue', 'comment', 'discussion_event')
```

现有唯一索引和查询索引保持不变：

```sql
uk_tw_attachment                  (target_type, target_id, file_id)
idx_tw_attachment_target          (target_type, target_id)
idx_tw_attachment_target_role     (target_type, target_id, role)
```

应用层校验：

- `discussion_event` 的 `target_id` 必须能在 `dsh_teamwork_discussion_event` 找到；
- 对应事件必须 `event_type='message'`；
- 讨论组事件的附件 `role` 只允许 `assigner`；
- 附件写入与 message event 同一事务；
- 附件读取按 `target_type='discussion_event' AND target_id=event_id`；
- 文件删除/查询逻辑复用现有附件表。

## 4. 迁移

SQLite 不能直接修改已有的 CHECK 约束，所以这张表需要一次重建式迁移：

1. 新建带新 CHECK 的 `dsh_teamwork_issue_attachment_new`；
2. 原样复制全部现有行；
3. 删除旧表，重命名为 `dsh_teamwork_issue_attachment`；
4. 重建唯一索引和两个普通索引；
5. 整个迁移在事务里完成。

现有 `issue` / `comment` 附件数据不改变。

## 5. 已确认

1. `target_type` 使用 `discussion_event`，不使用 `discussion_message`；
2. 附件沿用现有 `role='assigner'`，不为讨论组事件新增 role；
3. 这张表做重建式迁移，不绕过 SQLite CHECK。
