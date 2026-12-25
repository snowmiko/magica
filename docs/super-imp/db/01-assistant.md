# 01 · `dsh_teamwork_assistant`

> 状态：**字段已确认**。这是跨项目、跨实例的 imp 助手目录；角色、项目职责、组成员关系、track 都不在本表。

## 1. 用途

- 每台实例的 ultra 插件上报本地 imp assistant，形成 Teamwork 可查询的目录；
- 提供 assistant 的当前身份与所在实例，供“把助手拉进项目”和讨论组使用；
- 不表示“已加入某个项目”，也不表示“已加入某个讨论组”。

## 2. 建议字段

| 列 | 类型 | 空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | 否 | — | 内部自增主键 |
| `assistant_id` | TEXT | 否 | — | imp `appId`；全局唯一 |
| `account_id` | TEXT | 否 | — | **上报该助手的 ultra 插件自己的 Teamwork 账号**；不是 imp app 的 `account.owner` |
| `instance` | TEXT | 否 | — | 助手所在 DSH 实例 `ip:port` |
| `name` | TEXT | 否 | — | 助手当前显示名 |
| `template_id` | TEXT | 否 | — | 当前 imp `templateId` |
| `plugin_name` | TEXT | 是 | — | 创建该 app 的接入插件名，如 `lark`；仅用于展示/识别，不作为路由依据 |
| `status` | TEXT | 否 | `active` | `active` / `inactive` |
| `last_seen_at` | TEXT | 是 | — | 最后一次上报时间；UTC ISO-8601 毫秒 |
| `created_at` | TEXT | 否 | now | UTC ISO-8601 毫秒 |
| `updated_at` | TEXT | 否 | now | UTC ISO-8601 毫秒 |

## 3. 约束与索引

```sql
uk_tw_assistant_id           (assistant_id)
idx_tw_assistant_acct        (account_id)
idx_tw_assistant_instance    (instance)
idx_tw_assistant_status      (account_id, status)
```

约束：

- `assistant_id` 唯一；
- `status IN ('active', 'inactive')`；
- 不存 `role`、`summary`、`capabilities`、`track_id`、`discussion_id`；
- 不存密钥、完整 persona/profile、完整库内容；
- `account_id` 是上报插件所属账号，用于按账号查目录；不是 imp app owner。

## 4. 写入/更新语义

- 按 `assistant_id` upsert；
- 上报更新：`account_id`、`instance`、`name`、`template_id`、`plugin_name`、`status`、`last_seen_at`、`updated_at`；
- 删除 assistant/应用后，优先把状态置为 `inactive`，不在有项目成员或讨论组成员引用时硬删除；
- 同一 `assistant_id` 被另一实例/账号上报时拒绝并记录冲突，不允许直接覆盖；
- `last_seen_at` 只作参考，不自动推导 `status`。

## 5. 已确认

1. `plugin_name` 允许 NULL，兼容历史/不完整上报；
2. 同一 `assistant_id` 被另一实例/账号上报时拒绝并记录冲突；
3. `status` 由上报插件主动上报，`last_seen_at` 只作最终上报时间，不自动翻转状态。
