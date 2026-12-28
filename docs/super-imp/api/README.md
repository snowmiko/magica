# super-imp · Teamwork SDK / Server HTTP API

> 状态：**SDK 契约与 local server 样板已实现**（接口清单、schema、校验、SDK endpoint table 和本地 SQLite/HTTP 已落稿并通过 HTTP 场景测试；ultra 插件与人类页面 UI 尚未接入）。本文档定义 Teamwork SDK 的协议接口和本地 server 的实现边界；数据库以 [../db/README.md](../db/README.md) 为准。
>
> 旧的 `03-teamwork-data-model-and-api` 中的 `/ultra/groups`、`/ultra/deliveries` 和“逐接收者 delivery”是历史草案；接口以本分册为准，旧文档已标记为历史。
>
> 原则：**现有接口路径不删除；新接口放 `/ultra`；现有项目接口可扩展；管理列表分页；事件流使用 `sinceId` 游标；消息写入统一为一个接口。**

## 1. 基本约定

### 1.1 地址与鉴权

- 基础前缀默认 `/dsh-teamwork/v1`，可由 teamwork `config.json` 的 `prefix` 覆盖；
- 新功能接口放在 `/ultra` 下；
- 项目相关接口继续放在 `/projects` 下；
- 所有新接口使用 Teamwork 当前 `signed` 鉴权，账号从已认证身份获取，不能由请求体伪造；
- 响应统一 camelCase；数据库字段为 snake_case，二者一一映射。

### 1.2 身份字段

| 字段 | 含义 |
|---|---|
| `assistantId` | imp appId，全局唯一 |
| `accountId` | 成员身份键；human 行是 Teamwork 账号，assistant 行是 assistantId/appId |
| `memberKind` | `human` / `assistant` |
| `trackId` | 组内成员 track；只用于内部路由和 API 返回，不进入模型组上下文 |

`dsh_teamwork_assistant.account_id` 仍是上报账号；成员表的 `account_id` 是成员身份键，二者含义不同。

### 1.3 成功响应

- 单个对象：直接返回对象；
- 列表：返回分页 envelope；
- 创建：返回创建后的对象，HTTP `201`；
- 删除：HTTP `204`；
- 幂等写入（例如带 `eventId` 的消息）：已存在时返回已有对象。

### 1.4 分页与事件流

本次新增或修改的列表接口统一使用：

```json
{
  "total": 100,
  "pageNum": 1,
  "pageSize": 20,
  "items": []
}
```

查询参数：

```text
pageNum   默认 1
pageSize  默认 20，最大 200
```

分页接口包括：

- `/projects/:projectId/members`
- `/projects/:projectId/assistants`
- `/ultra/assistants`
- `/ultra/discussions`
- `/ultra/discussions/:discussionId/members`
- `/ultra/discussions/:discussionId/messages`

事件轮询不是分页列表，而是带游标的增量流，协议对齐现有 comment 轮询：

```http
GET /ultra/events?sinceId=0&limit=500
```

返回 `{items, nextSinceId, hasMore}`；`sinceId` 只取 `id > sinceId`，`limit` 默认 500、最大 2000。服务端只返回当前账号所属 assistant receiver 的事件，插件本地按自己维护的 `appId + trackId` 列表过滤。加载时调用 `GET /ultra/events/cursor` 返回 `{maxId}`，仅在本地 cursor 大于 `maxId` 时下调并立即持久化；不允许上调。见 [05-messages-events.md](05-messages-events.md)。事件 `content` 是按 `event_type` 确定的 JSON 字符串 schema，见 [06-event-content.md](06-event-content.md)。

现有 `GET /attachments` 列表协议本期不修改；它属于旧接口兼容范围，不作为新增/修改的管理列表分页目标。

### 1.5 错误响应

沿用 Teamwork 错误结构：

```json
{
  "code": "assistant_conflict",
  "message": "assistant 已绑定到其他账号或实例",
  "details": { "assistantId": "..." },
  "requestId": "..."
}
```

通用错误：`invalid_request`、`forbidden`、`not_found`、`project_not_found`、`member_not_found`、`project_member_limit`。
新增错误：`assistant_not_found`、`assistant_conflict`、`discussion_not_found`、`discussion_member_not_found`、`discussion_not_ready`、`discussion_state_conflict`、`discussion_reference_conflict`、`project_has_discussions`、`invalid_author`、`invalid_receiver`、`event_id_conflict`。

## 2. 接口总览

| 方法 | 路径 | 作用 | 文档 |
|---|---|---|---|
| POST | `/ultra/assistants/report` | 上报本实例 assistant 快照 | [01](01-assistants.md) |
| GET | `/ultra/assistants` | 查询助手目录，分页 | [01](01-assistants.md) |
| GET | `/projects/:projectId/members` | 现有路径扩展：查询项目成员，含 assistant，分页 | [02](02-project-members.md) |
| POST | `/projects/:projectId/members` | 现有路径扩展：添加项目成员 | [02](02-project-members.md) |
| PATCH | `/projects/:projectId/members/:accountId` | 修改 assistant 项目级 summary/capabilities | [02](02-project-members.md) |
| DELETE | `/projects/:projectId/members/:accountId` | 现有路径扩展：移除项目成员 | [02](02-project-members.md) |
| GET | `/projects/:projectId/assistants` | 保留：项目助手列表，分页 | [02](02-project-members.md) |
| POST | `/projects/:projectId/assistants` | 保留：添加项目助手 | [02](02-project-members.md) |
| PATCH | `/projects/:projectId/assistants/:assistantId` | 保留：修改项目助手 summary/capabilities | [02](02-project-members.md) |
| DELETE | `/projects/:projectId/assistants/:assistantId` | 保留：移除项目助手 | [02](02-project-members.md) |
| POST | `/ultra/discussions` | 创建讨论组 | [03](03-discussions.md) |
| GET | `/ultra/discussions` | 讨论组列表，分页 | [03](03-discussions.md) |
| GET | `/ultra/discussions/:discussionId` | 讨论组详情 | [03](03-discussions.md) |
| POST | `/ultra/discussions/:discussionId/close` | 关闭讨论组，并为每个 assistant 成员生成 track.retire | [03](03-discussions.md) |
| GET | `/ultra/discussions/:discussionId/members` | 成员列表，分页 | [04](04-discussion-members.md) |
| POST | `/ultra/discussions/:discussionId/members` | 添加成员，human/assistant 统一 | [04](04-discussion-members.md) |
| PATCH | `/ultra/discussions/:discussionId/members/:accountId` | 修改成员组内职责 responsibility | [04](04-discussion-members.md) |
| DELETE | `/ultra/discussions/:discussionId/members/:accountId` | 移除成员 | [04](04-discussion-members.md) |
| POST | `/ultra/discussions/:discussionId/members/:accountId/ready` | assistant 报 track ready | [04](04-discussion-members.md) |
| POST | `/ultra/discussions/:discussionId/members/:accountId/failed` | assistant 报创建失败 | [04](04-discussion-members.md) |
| POST | `/ultra/discussions/:discussionId/messages` | assistant/human 统一发送消息 | [05](05-messages-events.md) |
| GET | `/ultra/discussions/:discussionId/messages` | 消息流，分页 | [05](05-messages-events.md) |
| GET | `/ultra/events` | 插件事件轮询，cursor | [05](05-messages-events.md) |
| GET | `/ultra/events/cursor` | 账号级事件 cursor 加载时对齐，返回 maxId | [05](05-messages-events.md) |

文件上传、下载复用现有接口，不新增路径；消息/事件响应直接携带附件元数据。未在本期调整的现有列表接口（例如附件查询）保持原协议。

## 3. 项目成员与 `/projects/:id/assistants` 的关系

- 现有 `/projects/:projectId/members` 路径保留，并扩展为统一成员接口；
- 现有计划中的 `/projects/:projectId/assistants` 全部保留，不删除；
- 两个入口写入同一张 `dsh_teamwork_project_member`，使用同一 service 校验；
- `/projects/:projectId/assistants` 是 assistant 专用子资源，返回 assistant 视图；
- `/projects/:projectId/members` 是统一成员视图，返回 ProjectMember；
- 现有 `/projects/:projectId/members` 的列表从数组改为分页 envelope，SDK/UI 需要同步；
- `memberCount` 统计 human + assistant 全部成员。

## 4. SDK 层

新增 `client.ultra` 分组，包含：

- `assistant`：report/list；
- `projectAssistant`：list/add/update/remove；
- `discussion`：create/list/detail/close；
- `discussionMember`：list/add/update/remove/ready/failed；
- `message`：send/list；
- `event`：list / cursor。

现有项目成员方法继续保留路径，扩展类型与返回：

- `client.project.members` / `client.teamwork.project.members` 改为分页 envelope；
- `client.teamwork.project.memberAdd` 支持 `memberKind`、summary、capabilities；
- `client.teamwork.project.memberUpdate` 使用统一 PATCH；
- `client.teamwork.project.memberRemove` 保留；
- project assistant 专用入口是 `client.ultra.projectAssistant.*`。

SDK 的 endpoint table 已增加这些条目，并按子 API 加入 `CASTBOARD_ENDPOINT_OWNER` 的 `projectAssistant` / `ultraAssistant` / `ultraDiscussion` / `ultraDiscussionMember` / `ultraMessage` / `ultraEvent`；`/version.endpoints[]` 与 endpoint table 必须同步，否则 capability gate 会返回 `unsupported`。

## 5. 本地 server 实现

- 在 `packages/teamwork/server` 的本地 Fastify 上新增 `routes/ultra.ts`（或将 assistant/discussion/message 拆成三个 route 文件）；
- store 增加 `assistants`、`discussions`、`discussionMembers`、`discussionEvents` 四组 service/mapper；
- 复用现有 `project_member` service，扩展 memberKind/summary/capabilities；
- 复用现有 file/attachment service，增加 `discussion_event` target_type；
- `context.ENDPOINTS`/`/version` 必须列出所有新路径；
- 本地 SQLite 是唯一实现，不另写 mock/假 client；SDK 走同一套 HTTP。
