# 04 · 讨论组成员 API

> 对象：`dsh_teamwork_discussion_member`。assistant 和 human 共用同一接口；`memberKind` / `accountId` 与表字段一致。

## 1. 公共对象

### DiscussionMember

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | number | 内部主键 |
| `discussionId` | string | 讨论组 |
| `memberKind` | `human` \| `assistant` | 成员类型 |
| `accountId` | string | human 是 Teamwork 账号；assistant 是 imp appId |
| `displayName` | string \| null | 只读派生：assistant.name 或 human 账号显示名 |
| `role` | `human` \| `ultraimp` \| `sceneimp` | 组内角色 |
| `responsibility` | string | **组内职责描述；所有成员必填** |
| `status` | `pending` \| `ready` \| `failed` \| `left` \| null | assistant 状态；human 为 null |
| `instance` | string \| null | assistant 实例；human 为 null |
| `trackId` | string \| null | assistant 组 track；human 为 null |
| `lastError` | string \| null | assistant 创建/重试错误；human 为 null |
| `readyAt` | string \| null | assistant ready 时间；human 为 null |
| `createdAt` | string | UTC ISO-8601 毫秒 |
| `updatedAt` | string | UTC ISO-8601 毫秒 |

约束语义：

- 所有成员 `responsibility` 必须非空；
- `memberKind='human'` 时，`role='human'`，`status/instance/trackId/lastError/readyAt` 为空；
- `memberKind='assistant'` 时，`role` 为 `ultraimp`/`sceneimp`；
- assistant `status='ready'` 时，`instance`、`trackId`、`readyAt` 非空；
- `trackId` 是不透明字符串；调用方不得把 issueId 当 trackId；
- 同一个 `(discussionId, accountId)` 唯一，由成员表唯一索引保证。

## 2. `GET /ultra/discussions/:discussionId/members`

### 查询

```http
GET /ultra/discussions/:discussionId/members?pageNum=1&pageSize=20&memberKind=assistant&status=ready
```

| 参数 | 说明 |
|---|---|
| `pageNum` / `pageSize` | 分页 |
| `memberKind` | 可选：`human` / `assistant` |
| `status` | 可选：assistant 状态过滤 |

### 响应

```json
{
  "total": 4,
  "pageNum": 1,
  "pageSize": 20,
  "items": [ DiscussionMember ]
}
```

可见性：组成员、当前账号上报的 assistant 所在组、或拥有项目可见权限的调用者。

## 3. `POST /ultra/discussions/:discussionId/members`

### 请求

```json
{
  "members": [
    {
      "memberKind": "assistant",
      "accountId": "307b91f6-2f18-4a7a-b482-ddbd03f3d594",
      "role": "sceneimp",
      "responsibility": "负责数据库/索引性能"
    },
    {
      "memberKind": "human",
      "accountId": "u_123",
      "responsibility": "负责验收与业务确认"
    }
  ]
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `members` | 是 | 待添加成员数组 |
| `members[].memberKind` | 是 | `human` / `assistant` |
| `members[].accountId` | 是 | 成员身份键 |
| `members[].role` | 否 | assistant 默认 `sceneimp`；human 固定 `human` |
| `members[].responsibility` | 是 | 组内职责描述；所有成员必填 |

### 规则

- 讨论组必须是 `pending` / `ready`；`active` / `closed` 返回 `409 discussion_state_conflict`；
- assistant 必须是项目 assistant，且未被移出项目；不能重复添加；
- assistant 和 human 都必须提供非空 `responsibility`；
- human 账号必须存在；
- 每组最多一个 `ultraimp`；已有 ultraimp 时再添加 `ultraimp` 返回 `409`；
- assistant 写入 `status='pending'`、`instance` 从 assistant 目录快照写入，并生成 `track.create` 事件；
- 如果组原本是 `ready` 而新增了 pending assistant，组状态重算为 `pending`；
- human 立即写入，`status/instance/trackId/lastError/readyAt` 为空；human 不影响 ready 状态；
- 成员添加在同一事务中完成；事件和成员不能只写一半；
- 批量添加为原子操作，任一项校验失败则不写入；
- 成功返回新增的成员数组，HTTP `200`。

### 响应

```json
{
  "members": [ DiscussionMember ]
}
```

## 4. `PATCH /ultra/discussions/:discussionId/members/:accountId`

修改成员的组内职责描述。human 和 assistant 都适用；仅 `pending` / `ready` 允许；`active` / `closed` 拒绝。

### 请求

```json
{
  "responsibility": "负责接口兼容性"
}
```

### 规则

- human 和 assistant 成员都允许修改；
- `responsibility` 必须非空；
- 修改后由上下文 provider 在后续 collect 时读取最新值；
- 组 active 后冻结，和成员集合一起拒绝修改；
- 返回更新后的 DiscussionMember。

## 5. `DELETE /ultra/discussions/:discussionId/members/:accountId`

### 规则

- 仅允许 `pending` / `ready`，`active` / `closed` 拒绝；
- 不能移除 `ultraimp`，否则组没有组长；
- assistant 移除：删除或标记成员记录，并生成 `track.retire` 事件，`content={"reason":"member_removed"}`；v1 默认直接删除记录，`status='left'` 保留给后续历史保留策略；
- human 移除：直接删除；human 移除不影响 ready；
- assistant 移除后按剩余 assistant 的 ready 状态重算 group 状态（剩余全部 ready 则保持/回到 ready）；
- 返回 `204`。

### 错误

- `404 discussion_member_not_found`；
- `409 discussion_state_conflict`；
- `409` 移除 ultraimp 被拒绝。

## 6. `POST /ultra/discussions/:discussionId/members/:accountId/ready`

仅 assistant 使用。

### 请求

```json
{
  "trackId": "9e1b..."
}
```

### 规则

- `accountId` 是 assistant appId；
- 调用者必须是该 assistant 的上报账号，或拥有项目/组管理权限；
- 成员必须存在且 `member_kind='assistant'`；
- 组状态必须是 `pending` / `ready`；`active` / `closed` 拒绝；
- `trackId` 非空；成员 `instance` 优先用加入时的快照；若为空，服务端从 assistant 目录解析；仍解析不到则拒绝；然后在事务中写 `trackId`、`status='ready'`、`readyAt=now`，清空 `lastError`；
- 所有 assistant 成员 ready 后，组从 `pending` 转为 `ready`；
- 返回更新后的 DiscussionMember。

### 错误

- `400 invalid_request`：trackId 为空；
- `404 discussion_member_not_found`；
- `403 forbidden`：不是该 assistant 的上报账号；
- `409 discussion_state_conflict`。

## 7. `POST /ultra/discussions/:discussionId/members/:accountId/failed`

仅 assistant 使用。

### 请求

```json
{
  "error": "createTrack failed: ..."
}
```

### 规则

- 写 `status='failed'`、`lastError=error`、`readyAt=null`；
- 组必须是 `pending` / `ready`；`active` / `closed` 拒绝；
- 组状态重算：存在未 ready 的 assistant 时必须为 `pending`；不得在失败后仍保留 `ready`；
- assistant 后续可重新调用 ready/failed；成功 ready 后按全员 ready 规则重算；
- 返回更新后的 DiscussionMember。

### 错误

- 同上；`error` 为空时 `400 invalid_request`。

## 8. SDK 映射

- `client.ultra.discussionMember.list(discussionId, query)`
- `client.ultra.discussionMember.add(discussionId, input)`
- `client.ultra.discussionMember.update(discussionId, accountId, { responsibility })`
- `client.ultra.discussionMember.remove(discussionId, accountId)`
- `client.ultra.discussionMember.ready(discussionId, accountId, { trackId })`
- `client.ultra.discussionMember.failed(discussionId, accountId, { error })`

## 9. 实现注意

- `member_kind` / `account_id` / `role` 的关系由 service 校验；
- 添加 assistant 与生成 `track.create` 事件必须同事务；
- 移除 assistant 与生成 `track.retire` 事件必须同事务；
- `active` 后的成员冻结是服务端强约束，不能只靠 UI；
- `trackId` 只在内部/HTTP 响应中传递，不进入模型组上下文。
