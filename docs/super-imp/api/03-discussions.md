# 03 · 讨论组 API

> 对象：`dsh_teamwork_discussion`。成员 CRUD 见 [04-discussion-members.md](04-discussion-members.md)，消息见 [05-messages-events.md](05-messages-events.md)。

## 1. 公共对象

### Discussion

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | number | 内部主键 |
| `discussionId` | string | 讨论组 UUID |
| `projectId` | number | 所属项目 |
| `name` | string | 讨论组名；不做项目内唯一 |
| `status` | `pending` \| `ready` \| `active` \| `closed` | 生命周期 |
| `createdBy` | string | 创建者 Teamwork 账号 |
| `createdAt` | string | UTC ISO-8601 毫秒 |
| `updatedAt` | string | UTC ISO-8601 毫秒 |
| `closedAt` | string \| null | 关闭时间 |

## 2. `POST /ultra/discussions`

### 用途

创建讨论组，并可在同一事务里写入初始 assistant/human 成员及 assistant 的 `track.create` 事件。

### 请求

```json
{
  "projectId": 24,
  "name": "登录超时排查组",
  "ultraAssistantId": "a9902df9-afc1-49ae-ba74-5a5cd655ed54",
  "ultraResponsibility": "负责统筹、验收与对齐",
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
| `projectId` | 是 | 项目 |
| `name` | 是 | 讨论组名，1–100 字符 |
| `ultraAssistantId` | 是 | 组长 ultraimp 的 assistantId；必须是该项目中的 assistant |
| `ultraResponsibility` | 是 | 组长在组内的职责描述 |
| `members` | 否 | 初始其他成员；所有成员必须有 `responsibility`；assistant 默认 `role='sceneimp'`；human 的 role 固定 `human` |

### 规则

- 创建者沿用项目操作权限（project owner/manager、administrator、leader）；
- `ultraAssistantId` 必须是项目成员 `member_kind='assistant'`；assistant 必须 active；
- `ultraResponsibility` 必须非空，作为该 ultraimp 成员的 `responsibility`；
- `members` 中 assistant 也必须是项目 assistant；human 的账号必须存在；两者都必须填写非空 `responsibility`；
- `members` 不能再包含 `ultraAssistantId`，否则返回 `400 invalid_request`；
- 创建组时 `status='pending'`；
- 每个 assistant 成员写入 `pending`、`instance` 从 assistant 目录快照写入，同时生成 `track.create` 事件；
- 组必须至少有一个 assistant（ultraimp）；
- `createdBy` 取认证账号。

### 成功响应（201）

返回 Discussion 对象：

```json
{
  "id": 7,
  "discussionId": "0c6e...",
  "projectId": 24,
  "name": "登录超时排查组",
  "status": "pending",
  "createdBy": "u_123",
  "createdAt": "2026-12-23T06:00:00.000Z",
  "updatedAt": "2026-12-23T06:00:00.000Z",
  "closedAt": null
}
```

成员列表通过 `GET /ultra/discussions/:discussionId/members` 读取。

## 3. `GET /ultra/discussions`

### 查询

```http
GET /ultra/discussions?pageNum=1&pageSize=20&projectId=24&mine=1&status=active
```

| 参数 | 说明 |
|---|---|
| `pageNum` / `pageSize` | 分页 |
| `projectId` | 按项目过滤；调用者需能访问该项目 |
| `mine` | `1`/`true`：当前账号是 human 成员，或当前账号上报的 assistant 在组内 |
| `status` | `pending` / `ready` / `active` / `closed` |

可见性：

- `projectId` 过滤遵循项目可见性；
- `mine=1` 只看当前账号相关的组；
- 两者都不传时：administrator/leader 可看全部，其他账号只返回 `mine` 范围的组。

### 响应

```json
{
  "total": 2,
  "pageNum": 1,
  "pageSize": 20,
  "items": [ Discussion ]
}
```

## 4. `GET /ultra/discussions/:discussionId`

### 响应

返回 Discussion 对象。成员通过成员列表接口读取，消息通过消息列表接口读取。

可见性：调用者是组成员，或当前账号上报的 assistant 在组内，或拥有项目可见权限。

### 错误

- `404 discussion_not_found`：不存在或不可见。

## 5. `POST /ultra/discussions/:discussionId/close`

### 用途

关闭讨论组，并通知所有 assistant 成员插件退役各自的组内 track。

### 规则

- 调用者需有项目 owner/manager、administrator 或 leader 权限；
- 允许从 `pending` / `ready` / `active` 进入 `closed`；
- 幂等：已 closed 时返回当前 Discussion，**不再生成新事件**；
- 写入 `status='closed'`、`closedAt=now`；
- 同一事务内，为关闭时仍存在的每个 assistant 成员生成一条 `track.retire` 事件：
  - `receiver` = 该 assistant 的 appId；
  - `content` = `{"reason":"group_closed"}`；
  - 无论成员处于 `pending` / `ready` / `active` 都要发；`failed` 成员也发，由插件按本地映射幂等处理；
  - human 成员不发；
  - 事件使用全局递增 `id`，和此前的 `track.create` 保持顺序；
- 不物理删除成员、事件或附件；人类页面仍可读取历史；
- closed 后拒绝新的成员变更和消息；
- 不删除 imp 本地 track、主 issue 或 session 历史；`track.retire` 只是让插件停止/退役本地映射，具体是否归档 imp 侧数据由插件和后续策略决定。

### 响应

返回 Discussion。关闭接口不直接返回生成的事件；插件通过 `GET /ultra/events` 轮询 `track.retire`。

### 错误

- `404 discussion_not_found`；
- `403 forbidden`；
- `409 discussion_state_conflict`：状态不允许关闭（当前实现只对 closed 做幂等）。

## 6. 状态与权限

```text
created: pending
所有 assistant member ready → ready
第一条合法 message event → active
close → closed + assistant member track.retire(group_closed)
```

- `ready` 后、`active` 前可变更成员；
- `active` 后成员冻结；
- `closed` 后不可写；
- 组状态由成员 readiness / 首条消息 / close 的 service 维护，客户端不能直接改；
- close 生成的 `track.retire` 与关闭同事务；已经 closed 的重复 close 不生成事件。

## 7. SDK 映射

- `client.ultra.discussion.create(input)`
- `client.ultra.discussion.list(query)`
- `client.ultra.discussion.get(discussionId)`
- `client.ultra.discussion.close(discussionId)`

## 8. 错误总表

- `400 invalid_request`：名称/成员参数非法；
- `401`：未认证；
- `403 forbidden`：无项目操作权限；
- `404 project_not_found` / `discussion_not_found` / `assistant_not_found`；
- `409 discussion_state_conflict`：讨论组状态不允许当前操作；
- `409 assistant_conflict`：assistant 账号/实例绑定冲突。
