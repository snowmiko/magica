# 02 · 项目成员与项目助手 API

> 对象：`dsh_teamwork_project_member` + `dsh_teamwork_assistant`。
>
> **路径保留原则**：现有 `/projects/:projectId/members` 不删除；原计划中的 `/projects/:projectId/assistants` 全部保留。两个入口共用同一个 project-member service / 同一张表。

## 1. 公共对象

### ProjectMember

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | number | project_member 内部主键 |
| `projectId` | number | 项目 ID |
| `memberKind` | `human` \| `assistant` | 成员类型 |
| `accountId` | string | 成员身份键；human=Teamwork 账号，assistant=appId |
| `displayName` | string \| null | human 账号名或 assistant.name |
| `role` | `owner` \| `manager` \| `member` | 项目角色；assistant 只能为 member |
| `summary` | string \| null | 项目级职责说明；仅 assistant |
| `capabilities` | string[] | 项目级能力标签；API 为数组，DB 存 JSON 文本 |
| `joinedAt` | string | 加入时间 |
| `updatedAt` | string | 更新时间 |

### ProjectAssistant

`/projects/:projectId/assistants` 的专用视图，返回成员关系 + assistant 目录信息：

| 字段 | 类型 | 说明 |
|---|---|---|
| `assistantId` | string | imp appId，即 project_member.account_id |
| `projectId` | number | 项目 ID |
| `memberKind` | `assistant` | 固定 |
| `role` | `member` | 固定 |
| `name` | string | assistant 名 |
| `instance` | string | 当前实例 |
| `templateId` | string | templateId |
| `pluginName` | string \| null | 接入插件 |
| `status` | `active` \| `inactive` | assistant 状态 |
| `summary` | string \| null | 项目级职责 |
| `capabilities` | string[] | 项目级能力标签 |
| `joinedAt` | string | 加入项目时间 |
| `updatedAt` | string | 更新时间 |

## 2. `/projects/:projectId/members`（现有路径，扩展）

### 2.1 `GET /projects/:projectId/members`

查询全量成员（human + assistant），分页：

```http
GET /projects/24/members?pageNum=1&pageSize=20&memberKind=assistant
```

| 参数 | 说明 |
|---|---|
| `pageNum` / `pageSize` | 分页 |
| `memberKind` | 可选过滤：`human` / `assistant` |

响应：

```json
{
  "total": 3,
  "pageNum": 1,
  "pageSize": 20,
  "items": [
    {
      "id": 10,
      "projectId": 24,
      "memberKind": "assistant",
      "accountId": "a9902df9-afc1-49ae-ba74-5a5cd655ed54",
      "displayName": "测1",
      "role": "member",
      "summary": "负责统筹",
      "capabilities": ["coordination"],
      "joinedAt": "2026-12-23T06:00:00.000Z",
      "updatedAt": "2026-12-23T06:00:00.000Z"
    }
  ]
}
```

### 2.2 `POST /projects/:projectId/members`

扩展请求，`memberKind` 缺省为 `human`：

```json
{
  "memberKind": "assistant",
  "accountId": "a9902df9-afc1-49ae-ba74-5a5cd655ed54",
  "role": "member",
  "summary": "负责统筹",
  "capabilities": ["coordination"]
}
```

规则：

- human：沿用现有账号成员校验、角色 `owner/manager/member` 和私有项目人数限制；
- assistant：
  - `accountId` 必须是已存在、active 的 assistant appId；
  - 调用者沿用项目成员管理权限（project owner/manager、administrator、leader）；
  - `role` 只能是 `member`（省略时按 `member`），不能传 `owner` / `manager`；
  - `summary` / `capabilities` 可省略；
  - 同一 assistant 已在项目：按同一 `(projectId, accountId)` 幂等更新 summary/capabilities，不产生重复行。
- 私有项目人数限制按 `memberCount` 全量口径（含 assistant）。

成功返回 ProjectMember；新成员返回 `201`。

### 2.3 `PATCH /projects/:projectId/members/:accountId`

修改项目级 assistant 信息：

```json
{
  "summary": "负责接口兼容性",
  "capabilities": ["api", "compatibility"]
}
```

- 只允许 `member_kind='assistant'` 的行；
- 只修改 `summary` / `capabilities`；
- 返回 ProjectMember。

### 2.4 `DELETE /projects/:projectId/members/:accountId`

沿用现有删除路径，支持 human 和 assistant：

- assistant 如果仍被未关闭（`pending` / `ready` / `active`）的讨论组引用，返回 `409`，不允许删除；
- 删除 human 仍按现有 owner/manager 规则；
- 返回 `204`。

## 3. `/projects/:projectId/assistants`（保留）

这是 assistant 专用子资源，全部保留原计划中的路径。

### 3.1 `GET /projects/:projectId/assistants`

分页返回 ProjectAssistant：

```http
GET /projects/24/assistants?pageNum=1&pageSize=20
```

响应 envelope 同全站分页格式。该接口等价于 `/members` 固定 `memberKind='assistant'`，并补 assistant 目录字段。

### 3.2 `POST /projects/:projectId/assistants`

```json
{
  "assistantId": "a9902df9-afc1-49ae-ba74-5a5cd655ed54",
  "summary": "负责统筹",
  "capabilities": ["coordination"]
}
```

- `assistantId` 映射到 `project_member.account_id`；
- 新成员写入 `member_kind='assistant'`、`role='member'`；
- 执行与 `/members` 相同的 assistant/项目权限校验；
- 返回 ProjectAssistant，新成员 `201`。

### 3.3 `PATCH /projects/:projectId/assistants/:assistantId`

```json
{
  "summary": "负责接口兼容性",
  "capabilities": ["api", "compatibility"]
}
```

返回更新后的 ProjectAssistant。

### 3.4 `DELETE /projects/:projectId/assistants/:assistantId`

- 删除对应 project_member assistant 行；
- 未关闭（`pending` / `ready` / `active`）的讨论组引用时返回 `409`；
- 返回 `204`。

## 4. 权限与一致性

- 项目成员管理沿用现有权限：administrator、leader、project owner/manager；
- assistant 不能成为项目 owner/manager；
- `/members` 是统一成员入口，`/assistants` 是 assistant 专用入口；两者写入同一张表，不允许绕开 service 直接写；
- `GET /projects/:projectId` 的现有 `memberCount` 统计 human + assistant；其成员结构使用同一 ProjectMember 数据来源；
- 旧的 `/projects/:projectId/members` 返回从数组变成分页 envelope，路径不删除；SDK 已按分页实现并兼容旧数组响应，UI 仍需同步；
- 删除成员时的讨论组引用检查与 [04-discussion-members.md](04-discussion-members.md) 共用规则。

## 5. 错误

- `400 invalid_request`：memberKind/role/字段非法；
- `403 forbidden`：无成员管理权限；
- `404 project_not_found` / `assistant_not_found` / `member_not_found`；
- `409 project_member_limit`；
- `409 discussion_reference_conflict`：assistant 仍被未关闭的讨论组引用；
- `409 assistant_conflict`：assistant 已绑定到其他账号/实例。

## 6. SDK 映射

- 现有 `client.project.members` / `client.teamwork.project.members` 方法保留，返回类型改为分页并带 memberKind；
- `client.teamwork.project.memberAdd` 扩展 `memberKind`、summary、capabilities；
- `client.teamwork.project.memberUpdate(projectId, accountId, input)` 使用统一 PATCH；
- `client.teamwork.project.memberRemove` 保留；
- 新增/保留：
  - `client.ultra.projectAssistant.list`
  - `client.ultra.projectAssistant.add`
  - `client.ultra.projectAssistant.update`
  - `client.ultra.projectAssistant.remove`
- 复用 request/response 类型 `ProjectMember`、`ProjectAssistant`。
