# 04 · `dsh_teamwork_discussion_member`

> 状态：**字段已确认**。assistant 与 human 共用一张表；v1 讨论组内每个 assistant 有一条记录，human 也有一条记录。

## 1. 用途

- 记录讨论组成员、组内角色、assistant 的 ready/track 状态；
- human 只参与讨论组页面，不创建 imp track，不参与 ready；
- 不再单独建 `ultra_human_member`。

## 2. 建议字段

| 列 | 类型 | 空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | 否 | — | 内部主键 |
| `discussion_id` | TEXT | 否 | — | 讨论组 UUID，弱引用 |
| `member_kind` | TEXT | 否 | — | `human` / `assistant`，与项目成员表同名同值 |
| `account_id` | TEXT | 否 | — | 成员身份键：human 行填 Teamwork 账号；assistant 行填 imp appId |
| `role` | TEXT | 否 | — | `human` / `ultraimp` / `sceneimp` |
| `responsibility` | TEXT | 否 | — | **组内职责描述，所有成员必填** |
| `status` | TEXT | 是 | — | assistant：`pending` / `ready` / `failed` / `left`；human 为 NULL |
| `instance` | TEXT | 是 | — | assistant 实例快照；`status='ready'` 时必填；human 为 NULL |
| `track_id` | TEXT | 是 | — | assistant 组 trackId；`status='ready'` 时必填；human 为 NULL |
| `last_error` | TEXT | 是 | — | assistant 创建/重试失败说明；human 为 NULL |
| `ready_at` | TEXT | 是 | — | assistant 进入 ready 的时间；human 为 NULL |
| `created_at` | TEXT | 否 | now | UTC ISO-8601 毫秒 |
| `updated_at` | TEXT | 否 | now | UTC ISO-8601 毫秒 |

## 3. 约束与索引

```sql
uk_tw_discussion_member        (discussion_id, account_id)
uk_tw_discussion_member_leader (discussion_id) WHERE role = 'ultraimp'

idx_tw_discussion_member_acct  (account_id, member_kind, status)
idx_tw_discussion_member_group (discussion_id, status)
```

约束：

- `member_kind IN ('human', 'assistant')`；
- `role IN ('human', 'ultraimp', 'sceneimp')`；
- 所有行：`responsibility` 非空；
- human 行：`member_kind='human'`、`role='human'`，且 `status/instance/track_id/last_error/ready_at` 全为 NULL；
- assistant 行：`member_kind='assistant'`、`role IN ('ultraimp','sceneimp')`，`status` 非空；
- `status='ready'` 时，`instance`、`track_id`、`ready_at` 必须非空；`pending` 阶段允许它们为空；
- 每组最多一个 `role='ultraimp'`（partial unique）；至少一个由创建/启动服务校验；
- `status='left'` 只用于移出成员的历史记录，v1 默认不通过删除实现。

## 4. 组内语义

- assistant 成员：加入时必须有组内 `responsibility`，`pending` → 插件创建 track → `ready`；失败可 `failed`；移出可 `left`；`pending` 允许没有 `instance/track_id`，`ready` 时必须补齐；进入 `ready` 时清空 `last_error`；
- human 成员：`account_id` 填 Teamwork 账号 + `human` 角色，必须有 `responsibility`，不参与 ready；
- 讨论组 `ready` 的条件：所有 `member_kind='assistant'` 的成员 `status='ready'`；
- 讨论组 `active` 后成员集合冻结，不再添加/移除；
- `instance` 在加入组时从 assistant 目录快照写入；`ready` 时必须存在；assistant 跨实例迁移的清理留到后续；
- `track_id` 是跨实例稳定标识，不能把 issueId 写入成员表。

## 5. 明确不放在本表

- 项目级 `summary` / `capabilities`：在 `dsh_teamwork_project_member`，只用于项目级展示；
- 组内职责描述：**在本表 `responsibility`**，由拉人进组时填写；
- `name`：在 `dsh_teamwork_assistant`，API 列表时可派生 `displayName`；
- `issue_id`：在 imp 本地；主 issue 会轮换；
- 事件/消息：`dsh_teamwork_discussion_event`。

## 6. 已确认

- `uk_` 是唯一索引，`idx_` 是普通索引；
- 讨论组成员表与项目成员表统一使用 `account_id` 作为成员身份键：
  - human 行填 Teamwork 账号；
  - assistant 行填 imp appId；
- assistant 的 `instance` / `track_id` 在 `status='ready'` 时不可为空，`pending` 阶段允许为空；
- 所有成员（human + assistant）必须有组内职责 `responsibility`；
- `left` 状态保留定义，v1 移除成员时优先删除记录，不强制产生 `left`。
