# 01 · Assistant 目录 API

> 对象：`dsh_teamwork_assistant`。本文覆盖实例上报和目录查询；项目成员关系见 [02](02-project-members.md)。

## 1. 公共对象

### Assistant

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | number | 内部主键；不用于跨实例身份 |
| `assistantId` | string | imp appId，全局唯一 |
| `accountId` | string | 上报该 assistant 的 ultra 插件 Teamwork 账号 |
| `instance` | string | 实例 `ip:port` |
| `name` | string | 助手显示名 |
| `templateId` | string | 当前 imp templateId |
| `pluginName` | string \| null | 创建该 app 的接入插件 |
| `status` | `active` \| `inactive` | 当前状态 |
| `lastSeenAt` | string \| null | 最后一次上报时间 |
| `createdAt` | string | UTC ISO-8601 毫秒 |
| `updatedAt` | string | UTC ISO-8601 毫秒 |

`accountId` 是上报插件自己的 Teamwork 账号，不是 imp app 的 `account.owner`。

## 2. `POST /ultra/assistants/report`

### 用途

实例的 ultra 插件上报当前本地 assistant 快照。服务端以认证账号作为 `accountId`，不接受客户端传入其他账号。

### 请求

```http
Content-Type: application/json
```

```json
{
  "instance": "192.168.3.7:3080",
  "assistants": [
    {
      "assistantId": "a9902df9-afc1-49ae-ba74-5a5cd655ed54",
      "name": "测1",
      "templateId": "lark-assistant",
      "pluginName": "lark"
    },
    {
      "assistantId": "307b91f6-2f18-4a7a-b482-ddbd03f3d594",
      "name": "测2",
      "templateId": "lark-assistant",
      "pluginName": "lark"
    }
  ]
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `instance` | 是 | 本实例 `ip:port` |
| `assistants` | 是 | 本地 assistant 的快照；空数组表示本实例当前没有 assistant |
| `assistants[].assistantId` | 是 | imp appId |
| `assistants[].name` | 是 | 助手名 |
| `assistants[].templateId` | 是 | 当前 templateId |
| `assistants[].pluginName` | 否 | 接入插件名，可为 null/省略 |

### 语义

- 按 `assistantId` 校验已有记录：
  - 已存在但 `accountId` 或 `instance` 不同：返回 `409 assistant_conflict`，本次快照不提交；
  - 已存在且账号/实例一致：更新 name/template/plugin、`status='active'`、`lastSeenAt`、`updatedAt`；
  - 不存在：创建 `status='active'` 的记录。
- 同一 `(accountId, instance)` 下，本次未出现在快照里的旧 assistant 标为 `inactive`，`lastSeenAt` 不变；
- 同一请求中 `assistantId` 重复：`400 invalid_request`；
- `status` 不使用超时自动推导；只由上报/快照变化决定；
- 整个快照在一个事务内提交。

### 成功响应

```json
{
  "accountId": "u_123",
  "instance": "192.168.3.7:3080",
  "reported": 2,
  "inactivated": 1,
  "items": [
    {
      "id": 1,
      "assistantId": "a9902df9-afc1-49ae-ba74-5a5cd655ed54",
      "accountId": "u_123",
      "instance": "192.168.3.7:3080",
      "name": "测1",
      "templateId": "lark-assistant",
      "pluginName": "lark",
      "status": "active",
      "lastSeenAt": "2026-12-23T06:00:00.000Z",
      "createdAt": "2026-12-20T02:00:00.000Z",
      "updatedAt": "2026-12-23T06:00:00.000Z"
    }
  ]
}
```

`reported` 是本次快照内处理成功的 assistant 数；`inactivated` 是本次由 active 变为 inactive 的数量；`items` 是本次上报后的 assistant 记录。

### 错误

- `400 invalid_request`：instance 为空、assistantId 重复、未知字段；
- `401 login_required` / `unauthorized`：未认证；
- `409 assistant_conflict`：assistantId 已绑定到其他账号/实例。

## 3. `GET /ultra/assistants`

### 查询参数

```http
GET /ultra/assistants?pageNum=1&pageSize=20&mine=1&projectId=24&status=active
```

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `pageNum` | number | 1 | 页码 |
| `pageSize` | number | 20 | 每页数量，最大 200 |
| `mine` | boolean | — | `1`/`true`：只返回当前账号上报的 assistant |
| `projectId` | number | — | 只返回该项目中的 assistant |
| `status` | `active` \| `inactive` | — | 状态过滤 |

可见性：

- `mine=1`：只看 `account_id = 当前账号`；
- `projectId`：只看该项目 `project_member` 中 `member_kind='assistant'` 的成员；
- 两个都传时取交集；
- 都不传时：administrator/leader 可看全部，普通账号只看自己上报的 assistant。

### 响应

```json
{
  "total": 2,
  "pageNum": 1,
  "pageSize": 20,
  "items": [ Assistant ]
}
```

### 错误

- `400 invalid_request`：非法分页、非法 status；
- `401`：未认证；
- `404 project_not_found`：projectId 不存在或不可见。

## 4. SDK 映射

- `client.ultra.assistant.report(input)`
- `client.ultra.assistant.list(query)`

## 5. 与表的关系

字段直接对应 `dsh_teamwork_assistant`；`accountId` 来自认证账号，`instance` 来自请求体，`lastSeenAt` 由服务端写入，`status` 由快照/上报决定。写入使用 `assistantId` 作为业务幂等键。
