# super-imp · Teamwork DB 设计分册

> 状态：**已确认并已落迁移 002**。本目录是 Teamwork 数据库表设计的当前实现依据；新增 4 张表、project_member 扩展和 attachment 重建均已写入 `packages/teamwork/store/src/db/migrations/002_ultra_discussions.sql`。
>
> 旧的 `03` / `08` 里还保留着 `ultra_group`、`ultra_member`、`project_assistant` 等历史表名；这些文档已标记为历史，以本分册和 API 分册为准。
>
> HTTP 接口与 SDK/server 协议见 [../api/README.md](../api/README.md)。

## 1. 最终表清单

### 新增 4 张

| 表 | 作用 | 状态 |
|---|---|---|
| `dsh_teamwork_assistant` | 跨项目、跨实例的 imp 助手目录 | **已确认：01** |
| `dsh_teamwork_discussion` | 讨论组本身 | **已确认：03** |
| `dsh_teamwork_discussion_member` | 讨论组成员：assistant + human，共用一张表 | **已确认：04** |
| `dsh_teamwork_discussion_event` | 讨论组事件/消息日志；不再单独建 delivery | **已确认：05** |

### 修改 2 张现有表

| 表 | 修改 | 状态 |
|---|---|---|
| `dsh_teamwork_project_member` | 增加 `member_kind`、`summary`、`capabilities`；assistant 复用 `account_id` | **已确认：02** |
| `dsh_teamwork_issue_attachment` | 增加 `target_type='discussion_event'` 支持 | **已确认：06** |

## 2. 明确不新增

- 不新增 `project_assistant`：assistant 的项目成员关系放入 `dsh_teamwork_project_member`。
- 不新增 `ultra_human_member`：human 与 assistant 共用 `dsh_teamwork_discussion_member`，用 `member_kind` 区分身份、用 `role` 区分组内角色。
- 不新增 `delivery`：v1 一条事件只有一个目标，事件表直接作为轮询/消息日志；轮询依赖本地 cursor + imp 幂等。
- 不新增 `assistant_track`：讨论组 track 只记录在成员表的 `track_id`。
- 不新增附件表：复用 `dsh_teamwork_issue_attachment`。

## 3. 统一命名

- `member_kind`：`human` / `assistant`。`dsh_teamwork_project_member` 与 `dsh_teamwork_discussion_member` 共用同一字段名和值。
- `account_id`：成员身份键。human 行填 Teamwork 账号，assistant 行填 imp appId。注意：`dsh_teamwork_assistant.account_id` 仍表示助手的上报账号，两者含义不同。
- `role`：各表自己的业务角色。
  - 项目成员：`owner` / `manager` / `member`
  - 讨论组成员：`human` / `ultraimp` / `sceneimp`

## 4. 讨论顺序

1. [01 · `dsh_teamwork_assistant`](01-assistant.md)
2. [02 · `dsh_teamwork_project_member` 修改](02-project-member.md)
3. [03 · `dsh_teamwork_discussion`](03-discussion.md)
4. [04 · `dsh_teamwork_discussion_member`](04-discussion-member.md)
5. [05 · `dsh_teamwork_discussion_event`](05-discussion-event.md)
6. [06 · `dsh_teamwork_issue_attachment` 修改](06-attachment.md)
