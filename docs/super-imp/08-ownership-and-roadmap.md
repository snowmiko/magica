# 08 · 改动归属、实现阶段与开放决策

> ⚠️ 历史路线文档：文中 `assistant`/`project_assistant`/`ultra_group`/`ultra_member`/`ultra_event`/`ultra_delivery` 等旧表名、`/ultra/deliveries` 和 ACK 方案已被 [db/README](db/README.md) 与 [api/README](api/README.md) 替代。当前是单事件表、无 delivery/ACK，事件轮询使用 `sinceId` cursor。开发以新分册和 decisions D1–D16 为准。

## 1. 结论先行

要实现 ultraimp / sceneimp 讨论组，核心改动是三块：

1. **Teamwork**：提供跨实例的助手目录、项目助手、讨论组/成员、事件/投递数据与 API（控制面）；
2. **ultra 插件**（新包）：每实例的事件桥、track/issue 创建、imp 入站/出站、at 校验、讨论组上下文、本地缓存、管理接口；
3. **imp-host/contract**：把 template label 与 transport 分离，增加 custom context 的 transport 归属/过滤等运行时能力；`ensureIssue` 保持内部；不增加 context refresh。

**castboard 不需要为新总线改代码；lark 插件只需做显式 transport 小适配，不改其单聊/群聊语义。** castboard 只需回归测试/保持现有契约：

- castboard 继续通过 imp gateway 创建 `source=im` 主 issue，并继续把 `source=im` 的 issue/task 从任务面板和“我的 Issue”中隐藏；
- Lark 继续处理自己的 transport=lark track；ultra track 由 transport 匹配隔离。

## 2. 与早先表设计的差异

早先讨论过 `dsh_teamwork_assistant` + `dsh_teamwork_assistant_track` 两张表；这个方向不够，因为：

| 早先问题 | 新设计 |
|---|---|
| 把 `role` 放在 assistant 上 | role 是 **group member** 的属性；同一 assistant 在不同组可不同角色 |
| 需要把所有 track 上报到 `assistant_track` | 原生 Lark track 不必上报；讨论组 track 由 `ultra_member.track_id` 记录 |
| 没表达项目 → 助手关系 | 增加 `project_assistant`，加入项目不创建 track |
| 没表达“先 pending 占位，再发事件” | 增加 group/member 状态和 event/delivery |
| 没表达 at-least-once/收件人 | event 与 delivery 分离，支持 ACK/重投/幂等 |
| 没表达本地缓存与 cross-instance 轮询 | API 支持按 assistant/track 查询 delivery；ultra 插件维护 groups.json |

最终表结构见 03：`assistant`、`project_assistant`、`ultra_group`、`ultra_member`、`ultra_event`、`ultra_delivery`。

## 3. 改动矩阵

### Teamwork（需要改，核心）

- store：7 张超组相关表（assistant、project_assistant、group、member、human_member、event、delivery）、状态 CHECK、索引、迁移；
- contract / SDK / server：
  - assistant report（加载/变更时 snapshot 上报）；
  - 目录查询；
  - project assistant CRUD；
  - ultra group 创建/关闭/状态；
  - member 增删（v1 限制在 active 前）与 ready/failed 上报；
  - event 创建（track.create/track.retire/message）和 delivery fan-out；
  - delivery 查询、ACK/fail；
  - 服务端二次校验（sender/target/role/group 状态）；
- 测试：状态机、事务顺序（先占位后发事件）、轮询/ACK/幂等、权限。
- **不**复刻 imp 的 track 游标/消息日志到 Teamwork。

### imp-host / contract（需要改，核心抽象）

详见 04：

- `ImpTrack.transport`（新 track 必填；旧数据缺字段读取时按 template label 兼容）；
- `SessionRoute` 拆分 templateLabel / transport；
- createTrack 支持 transport；不提供 externalKey，幂等由 ultra 插件本地 JSON 处理；
- 通用自定义 context 只由 transport 持有，增加必填 `transport` 字段（插件显式指定唯一 transport），按 track.transport 匹配；
- 助手库、custom distill channel、persona blocks、库级 protocol 扩展仍按 template label（助手级），不随 transport 过滤；详见 09；
- persona/protocol/context/delivery/attachment 分别使用正确 label；
- `ensureIssue` 保持内部私有；成员 ready 只看 track；
- 暴露 `ImpService.instance()`（与 issue 实例同源）；`ImpAppSummary` 增加 `plugin`；template label 按需从 templates 读取；
- **Lark/旧 imp 的行为语义不变**；Lark 仅需显式传 transport，旧 track 数据读取兼容；
- 测试：默认轨回归 + Lark app ultra 轨 + ultra 原生 app + 无 transport 旧数据迁移。
- 不改变 `source=im` 主 issue、不改变 castboard 任务面板隐藏规则。

### ultra 插件（新包，核心业务逻辑）

目录建议：`packages/imp/ultra`；包名：`@meiyukichan/dsh-magica-imp-ultra`。

- 注册 `ultra` transport/模板/上下文；
- 加载时上报本地 assistant 目录；
- 轮询 Teamwork delivery；
- 处理 track.create：createTrack + ready（只报 trackId）；
- 处理 message：`imp.messages.send` + ACK；
- 处理 `imp_response`：定位 group/member，按 ultraimp/sceneimp 校验 `at`，写 message event；
- 实现组上下文（角色/完整或受限 roster/trackId）；
- 本地 groups.json；
- 项目助手/讨论组管理接口/工具/UI 的封装；
- 项目助手/项目级职责字段（summary/capabilities）与知识库/蒸馏的封装层（可以后续）；
- 测试：事件幂等、at 校验、上下文、离线重试、双 transport。

### castboard（预期不改）

- 不把组消息总线塞进 issue comment 轮询；
- 用 imp gateway 创建的主 issue 仍 `source=im`；
- 继续过滤任务面板和“我的 Issue”的 `source=im`（此前已实现）；
- 不做新的 group/member/event 表或接口；
- 只需回归：ultra 主 issue 不出现在任务队列；子 issue 流程不受影响。

### Lark（需要小适配）

- 显式传 `transport:'lark'`：track 创建、custom context 注册、`onResponse`/`onInteraction` 注册；
- 移除 context 注册的 `templates` 参数/过滤（D4）；
- 继续原有单聊/群聊创建、绑定、轮询、发送、上下文的语义；
- 可回归验证：Lark app 的 ultra track 不渲染 Lark 群聊上下文、不用 Lark 发送器；
- 不需要重建 Lark 插件来处理已有助手；不写 ultra 专用分支。

### 新包/协作边界

- ultra 插件与 Teamwork 通过 Teamwork service/SDK/REST 通信；
- ultra 插件与 imp 通过 Cordis service `ctx.magicaImp`；
- ultra 插件不能直接 import Lark 内部，不能直接改 imp 存储、castboard 存储；
- Teamwork 不直接调用 imp；跨实例只通过事件。

## 4. 接口草案（实现前需定稿）

### 4.1 Teamwork

见 03。关键：

```text
POST /ultra/assistants/report
POST /projects/:id/assistants
POST /ultra/groups
POST /ultra/groups/:id/members
POST /ultra/groups/:id/messages
POST /ultra/groups/:id/members/:assistantId/ready
GET  /ultra/deliveries
POST /ultra/deliveries/:id/ack
```

### 4.2 imp

```ts
createTrack(appId, { label, transport })
```

### 4.3 幂等 track 创建：ultra 插件负责

imp 不增加 externalKey；`createTrack` 每次调用都新建 track。ultra 插件在本地 `groups.json` 中维护 `groupId + assistantId → trackId`：

- `track.create` 先查本地映射；已有 trackId 就复用；
- 没有映射才调用 `createTrack`，成功后原子写入本地映射，再报 ready/ACK；
- 这样处理 Teamwork event 至少一次投递、ACK 丢失、插件重启（映射已落盘）等情况；
- createTrack 成功到本地映射落盘之间崩溃的窗口不考虑，v1 不做额外幂等机制。

## 5. 实现阶段建议

### Phase 0：决策（本文档的评审）

先确认第 7 节开放决策，尤其是角色来源、成员变动规则、旧助手复用方式，以及组创建表面。

### Phase 1：imp 运行时抽象

- track transport、custom context 的 transport 过滤、route 拆分；
- ensureIssue 保持内部；不增加 context refresh；幂等由 ultra 插件本地 JSON 处理；
- 默认兼容测试；Lark 显式 transport 适配 + 回归；
- 不依赖 Teamwork/ultra 插件即可验证。
- **这是后续所有跨 transport 复用的地基，建议最先做。**

### Phase 2：Teamwork 控制面

- 7 张超组相关表、迁移、store/contract/SDK/server API；
- assistant report、project assistant、group/member、human member、event/delivery、group message/attachments；
- 状态机、事务顺序、轮询/ACK；
- 先以 fake ultra 客户端验证事件。
- 可与 Phase 1 并行。

### Phase 3：ultra 插件打通

- 注册 ultra transport、助手上报、轮询；
- track.create + ready（只报 trackId）；
- 消息入站/出站、at 校验、上下文；
- 人类讨论组页面：消息列表/发送/@ 解析、human member、直接回复；
- 群消息附件：Teamwork file upload/download + `ultra_message` 附件 target + imp `messages.send`；
- 本地缓存；
- 先用 fake Teamwork/两个实例跑“双助手讨论组”；
- 再验证已有 Lark app 作为 sceneimp；
- 验证 source=im 隐藏、Lark 原通道不回归。

### Phase 4：产品面与扩展

- 项目助手/讨论组 UI 或工具；
- project_assistant summary/capabilities 编辑（用户拉助手进项目时填写）；
- 助手配置/知识库/蒸馏封装；
- 成员删除/迁移/关闭流程；
- 权限、审计、可观测性；
- 人类页面通知/未读/历史分页等交互增强。

## 6. 测试矩阵

| 层次 | 测试 | 目的 |
|---|---|---|
| imp | 无 transport 旧 track + Lark app 回归 | 保证原有逻辑不变 |
| imp | Lark app + transport=ultra：persona/protocol 仍按助手，无 Lark context、有 ultra context | 核心复用 |
| imp | ultra 原生 app + transport=ultra | 新路径 |
| imp | 首条消息懒创建主 issue；首次会话注入当前完整成员 | 事件重试与成员确定后启动 |
| lark | 现有 DM/群聊上下文、onResponse、轮询 | 验证显式 transport 适配后行为不变 |
| teamwork | 创建组事务顺序、pending/ready/active、active 后冻结 | 状态机 |
| teamwork | delivery 至少一次、ACK 幂等、目标校验 | 总线语义 |
| ultra | ultraimp 全量视图；sceneimp 不感知其他 sceneimp；human 进入上下文 | 可见性与角色隔离 |
| ultra | human 页面发送：无 @→ultraimp、@assistant→delivery、@human→日志；human 直接 @ assistant 后默认回复 human | 人类消息与回复 |
| ultra | assistant `at` human、human 消息 author、无 imp track | 人类与 imp 边界 |
| lark | attachment_whitelist = allowlist；owner 始终允许；empty allowlist = owner only | Lark 附件白名单 |
| imp | base protocol owner+whitelist；无 whitelist 默认 owner | 通用附件权限 |
| ultra | 两实例 track.create/message 重试、离线 | 跨实例可靠性 |
| ultra | 附件上传→event→下载→messages.send；非法目标/超限失败 | 附件链路与权限 |
| castboard | source=im 隐藏回归、子 issue 流程 | 运行时兼容 |

## 7. 开放决策

以下按影响从高到低列；括号内是文档目前的**推荐默认**，但不是最终决定。

1. **角色来源**：ultraimp/sceneimp 是每组成员属性，还是 app 固定类型？（推荐：每组成员属性；同一助手可跨组任不同角色。）
2. **已有助手复用**：是否确认采用 per-track transport 复用同一 app？（推荐：是；见 07。若不接受改 imp-host，则要接受复制 app 的分裂方案。）
3. **成员变动规则**：`ready` 后、`active` 前是否允许增删 assistant/human 成员？`active` 后是否冻结？（推荐：允许；active 冻结。组会话在 active 前不启动，不需要 context refresh。）
4. **assistant 上报范围/归属**：每台实例上报全部 app 还是授权名单？多用户共享实例时 owner 如何映射到 Teamwork 账号？（推荐：个人实例先上报全部；但必须有 owner mapping/开关。）
5. **项目级职责字段**：`summary` / `capabilities` 已确认由用户在把助手拉进项目时填写、按项目不同；`domain` 不需要。具体编辑入口、权限，以及项目内修改后是否影响历史组文本属于产品实现细节。
6. **知识库/蒸馏**：复用 imp library/custom distill channel，还是要外部 RAG/向量库？（独立设计；不应阻塞组总线。）
7. **组创建表面**：先做 Teamwork API + UI，还是同时给 ultra 助手一个 tool？谁有权创建/加成员？（推荐：API 权威，UI 先做；tool 后置且权限受限。）
8. **`all`**：是否允许超助手广播？v1 暂不允许，后续加 fan-out。
9. **成员删除/迁移/关闭**：v1 是否只支持关闭、不删除成员？建议先不做删除；active 后更不允许。
10. **local JSON 存放与安全**：固定路径还是每个账号/实例隔离？插件文件权限如何避免普通助手读取全部 trackId？（路由强制是底线。）
11. **消息存储/审计**：event/delivery 保留多久？主 issue 评论重复/归档策略？需要清理任务。
12. **多平台/多助手**：同一组能否包含非 imp 助手？v1 只支持 imp app。
13. **跨实例大消息**：是否需要在总线侧分片/失败重试；附件和文本大小先沿用现有 service 限制。
14. **人类页面交互增强**：未读通知、历史分页、页面实时刷新方式等，不阻塞核心消息/成员模型。

## 8. 需要优先确认的三件事

如果只先确认三件，我建议：

1. **采用 transport 复用已有助手**：它决定 imp-host 的改造范围和是否需要复制 app；
2. **成员角色/成员变动规则**：它决定数据模型和首个组会话的成员确定时机；
3. **组创建表面与项目助手控制面**：它决定先做哪套接口、谁有权创建/加成员。

这三件确认后，02/03 的架构基本可以固化；其余细节可以在实现阶段收敛。

## 9. 当前文档不包含

- 具体代码实现/迁移脚本；
- 最终 API 字段命名（path、错误码、事件 payload 的精确 schema）；
- 知识库/外部 RAG 实现；
- UI 设计；
- 权限/审计的最终方案；
- 公共包版本变更、构建/发布步骤。

以上应在方案确认后的实施阶段，按本仓 0.2.x 的包结构、测试规范与日志约定落地。
