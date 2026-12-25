# 02 · `dsh_teamwork_project_member` 修改

> 状态：**字段已确认**。把 `project_assistant` 合并进现有项目成员表；不新建 assistant 项目成员表。
>
> 统一命名：`member_kind` = `human` / `assistant`，与 `dsh_teamwork_discussion_member` 共用同一字段名和值；`role` 仍表示各表自己的业务角色。
>
> 成员表的 `account_id` 是成员身份键：human 行填 Teamwork 账号，assistant 行填 assistant appId。`dsh_teamwork_assistant.account_id` 仍表示助手的上报账号，两者含义不同。

## 1. 现状

当前表：

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | 主键 |
| `project_id` | INTEGER | 项目，FK 到 `dsh_teamwork_project` |
| `account_id` | TEXT | 人类成员账号 |
| `role` | TEXT | `owner` / `manager` / `member` |
| `joined_at` | TEXT | 加入时间 |
| `updated_at` | TEXT | 更新时间 |

当前约束：

```sql
uk_tw_member        (project_id, account_id)
uk_tw_member_owner  (project_id) WHERE role = 'owner'
```

当前问题：现有查询会把 assistant 行当作人类成员；一个账号下可能有多个 assistant，需要把 assistant appId 作为成员身份放进 `account_id`。

## 2. 建议字段

保留原字段，新增：

| 列 | 类型 | 空 | 默认 | 说明 |
|---|---|---|---|---|
| `member_kind` | TEXT | 否 | `human` | `human` / `assistant` |
| `summary` | TEXT | 是 | — | 项目级职责说明；仅 assistant 行 |
| `capabilities` | TEXT | 是 | — | 项目级能力标签 JSON 数组；仅 assistant 行 |

assistant 行沿用：

- `account_id`：填 assistant 的 imp appId（不是 assistant 表里的 Teamwork 上报账号），保持现有 `NOT NULL`；
- `role`：固定 `member`，assistant 不能当项目 owner/manager；
- `joined_at` / `updated_at`：同人类成员；
- 不再新增 `assistant_id`。

## 3. 约束与索引

```sql
uk_tw_member        (project_id, account_id)
uk_tw_member_owner  (project_id) WHERE role = 'owner'

idx_tw_member_acct  (account_id)
idx_tw_member_pid   (project_id)
idx_tw_member_kind  (project_id, member_kind)
```

新增/变更约束：

- `member_kind IN ('human', 'assistant')`；
- `member_kind='assistant'` => `role='member'`；
- 不新增 `assistant_id`；
- 原 `uk_tw_member(project_id, account_id)` 保留。

## 4. 对现有项目逻辑的影响

必须区分“人类成员”和“assistant 成员”：

- 项目可见性、owner/manager 权限判断、项目列表 `mine`、issue 权限判断：只看 `member_kind='human'`；
- `memberCount` 统计全部成员（human + assistant），项目列表/详情均包含 assistant；
- 现有私有项目人数上限直接复用 `memberCount`，因此也计入 assistant；如果将来要排除，另行增加只统计 human 的计数字段；
- `owner` 子查询只取 `member_kind='human' AND role='owner'`；
- 添加/移除人类成员走现有接口；添加/移除 assistant 走项目助手接口，按 `account_id=assistantId` + `member_kind='assistant'` 区分；
- 删除项目成员表记录时，如果 assistant 仍被未关闭的讨论组（`pending` / `ready` / `active`）引用，需要业务层阻止。

## 5. 迁移方式

只需 additive schema migration，不需要迁移或重写任何现有行，也不需要重建唯一索引：

```sql
ALTER TABLE dsh_teamwork_project_member
  ADD COLUMN member_kind TEXT NOT NULL DEFAULT 'human'
    CHECK (member_kind IN ('human', 'assistant'));
ALTER TABLE dsh_teamwork_project_member ADD COLUMN summary TEXT;
ALTER TABLE dsh_teamwork_project_member ADD COLUMN capabilities TEXT;

CREATE INDEX idx_tw_member_kind ON dsh_teamwork_project_member(project_id, member_kind);
```

- 现有行自动成为 `member_kind='human'`；
- 不新增 `assistant_id`，原 `uk_tw_member(project_id, account_id)` 保留；
- 跨列的 `assistant => role='member'` 建议放 service 校验，避免为 CHECK 重建表；
- 迁移后再修改项目 mapper/service，让现有查询显式区分 `member_kind`。

## 6. 已确认

1. assistant 行的 `account_id` 保持 `NOT NULL`，填 assistant appId；不新增 `assistant_id`；
2. assistant 行的 `role` 固定为 `member`，不允许项目 owner/manager；
3. `memberCount` 统计全部成员（human + assistant），assistant 也计入。
