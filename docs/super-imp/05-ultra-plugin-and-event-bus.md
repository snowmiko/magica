# 05 · ultra 插件与讨论组事件总线

## 1. 插件职责

`@meiyukichan/dsh-magica-imp-ultra`（目录 `packages/imp/ultra`）是安装在各 DSH 实例上的**本地桥**：

- 向 imp 注册 `ultra` transport；
- 向 Teamwork 上报本实例的 assistant 目录；
- 维护本地群/成员/track 缓存；
- 轮询 Teamwork `discussion_event`（`sinceId` cursor），执行 `track.create` / `track.retire` / `message`；
- 用 `imp.messages.send` 把组消息送入目标 assistant；
- 用 `imp.messages.onResponse('ultra', ...)` 接住目标 assistant 的回复，校验目标后写 Teamwork 事件；
- 为 ultra transport 注册讨论组上下文（见 06）；
- 提供/封装项目助手、讨论组创建、加成员等管理接口/工具/UI；
- 可以封装助手配置（profile/知识库/蒸馏），但这不是讨论组传输的核心。

它**不是**：

- 不是 castboard 的 issue 评论轮询器；
- 不是第二种 assistant runtime；
- 不是 imp-tracks / lark-sessions 的读写者；
- 不是每个平台各写一套 Teamwork 同步；Teamwork 写入统一由它这个实例桥负责。

## 2. 加载时的注册与上报

建议在 `apply` 中（全部用 `ctx.effect` 清理）：

1. 注册 integration / 模板（若提供 ultra 原生助手）：
   - `integrations.register({ id:'ultra', capabilities:['group','discussion']... })`；
   - 模板 label 统一为 `ultra`；具体 templateId 可按 profile 拆分，但 role 不在 template 上硬编码；
   - `templates.publish` 供 ultra 原生助手使用。现有 Lark app 不需要新模板。
2. 注册 imp transport：
   - `imp.messages.onResponse('ultra', deliver)`；
   - 可选 `setCapabilities('ultra', { image: true, file: true })`；
   - 群消息附件由 ultra 在调用 `messages.send` 前自行从 Teamwork 下载并传本地 path，不依赖 `onDownload`；
   - 注册 custom context（见 06）。
3. 注册本地 app 变化监听：
   - `imp.apps.onChange` → 重新上报 assistant 快照。
4. 上报当前 assistant 目录：
   - 调 Teamwork assistant report；
   - 带上 `instance`、Teamwork 账号、所有本地 app 的本地身份信息（appId/name/templateId/plugin）；
   - 失败时退避重试，不阻塞 imp。
5. 开始事件轮询循环：
   - 立即一拍 + 固定间隔（可配置，例如 2–5 秒）；
   - 读取本地 groups.json / imp.apps 后确定 `assistantIds`、`trackIds`；
   - **加载时先对齐 cursor**：调用无过滤参数的 `GET /ultra/events/cursor`，仅当本地 `sinceId` > `maxId` 时下调并立即持久化；缺失 cursor 保持 0；
   - 按对齐后的本地 `sinceId` 拉取 `GET /ultra/events?sinceId=...&limit=...`；只维护一个账号级事件 cursor；
   - 按 `id` 顺序逐条处理；不要冻结整批 interest set；`track.create` 更新本地后，同批后续 message 使用更新后的映射；
   - 处理成功后推进本地 cursor；失败不推进，下次重取；
   - 退出/卸载时清理 timer 和 inflight。

## 3. assistant 上报的字段与来源

| 字段 | 来源 | 说明 |
|---|---|---|
| `assistantId` | imp appId | 唯一 |
| `name` | imp app.name | |
| `templateId` | imp app.templateId | |
| `pluginName` | `imp.apps` 的 `plugin`（或 `imp.templates.get(templateId)?.plugin`） | Lark / ultra 等 |
| `instance` | `imp.instance()` | 必须与 issue 使用的实例同源；解析不到时等待/重试 |
| `accountId` | ultra 插件自己的 Teamwork 账号 | 不是 imp app 的 `account.owner` |
| `status` | 本地加载/卸载 | active / inactive |
| `lastSeenAt` | 上报时间 | 用于 UI 判定 stale |

> `summary` / `capabilities` 不在这张 assistant 目录表/上报 payload 中：它们属于 `dsh_teamwork_project_member` 的项目级字段，不随 assistant 上报；拉成员（assistant/human）进入讨论组时填写的是 `dsh_teamwork_discussion_member.responsibility`，不等同于项目级 summary。

- 上报范围建议先用“当前 Teamwork 账号 + 本实例所有 imp app”；这是一个**目录快照**，不是加入项目。
- 只有被加入项目的 assistant 才会在项目层面可见，但目录可以先列出“用户名下的所有助手”。
- 多用户共享/助手 owner 与 Teamwork 账号的映射，见 08 的开放问题。

## 4. 事件协议

### 4.1 `track.create`

**发送方**：Teamwork 服务（在创建 group/member 时）。
**接收者**：`assistantId`（成员尚未有 track）。
**content**：JSON 字符串 `{"groupName": "...", "role": "ultraimp|sceneimp", "responsibility": "..."}`；具体 schema 见 [api/06-event-content](api/06-event-content.md)。`discussionId` 和 `receiver` 在事件列上。

插件的处理顺序：

1. 幂等检查：本地 `groups.json` 中 `groupId + assistantId` 是否已有 trackId；已有则跳过创建，直接报 ready；
2. 没有映射时解析 `content`，取 `groupName` 调 `imp.tracks.createTrack(appId,{ label: groupName, transport:'ultra' })`；
3. 把 group/member/track 写入本地缓存（成员只记 trackId，不记 issueId）；
4. 向 Teamwork 报 `member ready`（**只需要 trackId**）；
5. 成功加入本次事件批处理；整批处理成功后由账号级 cursor 推进（任一事件失败则不推进，下轮重取整批）。

- **imp 不提供 externalKey / 去重**；幂等由 ultra 插件本地 `groups.json` 负责。正常重放、cursor 丢失或重启后（本地映射已写入）会命中已有 trackId；映射写入必须原子化，并在报 ready 前完成。同一个 `groupId + assistantId` 的处理需要串行化，避免两个重复事件同时通过无映射检查。
- **不调用 `ensureIssue`**；主 issue 保持懒创建。成员 ready 不依赖 issue。
- 如果 track 已存在：复用并报 ready，不创建新 issue。
- 如果 group 已 closed：按 close 产生的 `track.retire` 处理，不启动工作。
- 主 issue 在首条消息进入该 track 时由 imp 内部创建；创建失败由该次 `messages.send` 返回，而不是在 track.create 阶段阻止成员 ready。

### 4.2 `message`

**发送方**：目标成员的 ultra 插件；实际由某个成员的 `imp_response` 引发。
**接收者**：目标 assistantId（track 通过本组本地映射解析）。
**content**：JSON 字符串 `{"text": "..."}`；附件列表（fileId/fileName 等）在附件表，author/receiver 在事件列上。

处理：

1. 通过本地 group/track 映射确认目标 track 属于本实例；
2. 服务端只对 `ready`/`active` 组生成 message；本地状态可能滞后（例如仍为 `pending`/`ready`），**不要因本地状态拒绝**；以 message event 作为服务端已 active 的激活信号；但本地已明确 `closed` 的组在历史重放时忽略该 message；
3. 如有附件，先用 Teamwork file service 下载到本地路径；任一失败则不推进本地 cursor，下次重取；不静默丢弃；
4. 若本地 group 不是 `active`，先标为 `active`，再启动 session；这样上下文渲染看到的是 active 状态；
5. 调用 `imp.messages.send({appId, trackId, author:{account: senderAssistantId, displayName: senderName}, text, attachments: localPaths, msgId: eventId})`；其中 `senderName` 不来自 event，而是用事件 `author` 在本组本地 roster/成员列表的 `displayName` 解析，human 发送者同理；
6. 成功（或 duplicate）后该事件视为已处理；账号级 cursor 在整批成功后推进。

- 同一 event 重放时，`msgId=eventId` 让 imp 去重，不再写第二条主 issue 评论；
- 发送方与接收方的角色/合法性由 Teamwork 服务端复核；插件本地也检查；
- 附件由 event 共享；recipient 各自下载后交给 imp，不在 imp 层共享临时路径；
- 附件 kind 由文件名扩展名推断（image/file）；`imp.messages.send` 仍将附件写到主 issue 评论。

### 4.3 `track.retire`

`content` 为 JSON 字符串 `{"reason": "member_removed|group_closed"}`：

- 移除 assistant 成员（仅 `pending`/`ready` 且未 `active`）时，`reason='member_removed'`；
- **关闭讨论组时必须发**：服务端在关闭事务中为每个 assistant 成员生成一条 `track.retire`，`reason='group_closed'`；human 成员不发；重复 close 不重复发；
- 插件收到后把本地 group 标记 closed/retired / 从 group 映射移除，停止该组路由；**不要求删除 imp track 或主 issue 历史**，是否归档 imp 侧数据另行决定；
- `pending`/`ready` 的 assistant 也要发；若 `track.create` 尚未处理，按事件 id 顺序先 create 后 retire，插件按本地映射幂等处理；
- v1 仍禁止 active 后移除成员；关闭讨论组不受此限制。

## 5. `imp_response` 的校验与回填

这个逻辑在 ultra 插件的 `onResponse('ultra', ...)` 中，**不在通用 imp host**；因为只有 ultra 适配器知道组成员和 trackId。

### 5.1 定位发送者

根据 route/appId/trackId 在本地缓存中查找：

- 属于哪个 group；
- 发送者是 ultraimp 还是 sceneimp；
- 当前 group 状态；
- 所有成员及其 trackId。

如果找不到：拒绝（`not-a-ultra-track`）。

### 5.2 ultraimp

- **默认回复目标**：当前入向消息来源是 human 且没有 `at` 时，回复该 human；否则 `at` 必填；
- `at` 可以是组内另一个 assistant 的 assistantId（imp appId），或 human userId；
- `at=assistantId` 先按当前讨论组成员解析，再通过本地 `groups.json` 映射到该 assistant 的组 track；模型上下文中不出现 trackId；
- 不允许自己；不允许未知/非成员；不允许 `all`（可后续支持）；
- 目标 assistant 必须 `ready`，group 必须 `ready`/`active`；
- 若校验失败：deliverer 返回 `{ok:false,error:'invalid-target: ...'}`，`imp_response` 工具回执失败，ultraimp 可见错误并重试；不产生 event。

### 5.3 sceneimp

- 目标是 ultraimp 的 assistantId（imp appId），或人类成员 userId；
- 同上，`at=assistantId` 由插件在当前讨论组内解析为 ultraimp 的组 track；
- 当前入向来源是 human 时，省略 `at` 默认回复该 human；来源是 ultraimp 时，省略 `at` 默认回复 ultraimp；
- 如果显式传 `at`，只能是 ultraimp 的 assistantId 或人类成员；不能是其他 sceneimp；
- 校验失败返回明确错误；
- 插件写入 event 时 author=scene assistantId，receiver=允许的 assistant/human 成员身份键；
- sceneimp 的模型上下文不包含其他 sceneimp 的 assistantId/名称；无法感知其他场景助手。

### 5.4 模型可见上下文与安全边界

- ultraimp 的 context 包含全部 assistant 成员与 human 成员；由 ultraimp 协调所有助手；
- sceneimp 的 context 不包含其他 sceneimp 的 assistantId/名称；包含 ultraimp、自己和 human 成员；
- 真正禁止 sceneimp 直接私聊其他场景助手的是 **deliverer 校验 + Teamwork 服务端校验**，不是隐藏字段；
- 插件本地 groups.json 可能包含全部成员 trackId；插件权限边界应避免被普通助手读文件（文档/文件隔离另议）。不能把“模型看不见”当作唯一安全措施；模型可见的是 assistantId，trackId 只用于内部路由。

### 5.5 附件出向

- `imp_response` 的 `attachments` 是本地绝对路径；
- 校验 `at` 目标后，ultra 插件先用 Teamwork `file.upload` 上传每个文件；
- 上传成功后调用 Teamwork group message API，带 fileId 元数据，由服务端在创建 event 的同一事务里写附件行；
- 上传失败时 deliverer 返回明确错误，不写 event；
- 附件权限是 **owner + attachment_whitelist**；owner 始终允许，无 whitelist 时只允许 owner；
- ultra 组上下文注入 `attachment_whitelist`：ultraimp 为其他组 assistant + humans；sceneimp 为超级助手 + humans（不含其他 sceneimp）；owner 不写进 whitelist；
- 基础 imp protocol 只引用通用 whitelist，不解析组成员；具体目标校验仍在 ultra deliverer/Teamwork；
- Lark 的 whitelist 使用现有 allowlist（owner 始终单独允许）；详见 D9 与 07。

### 5.6 人类页面与人类消息

- 人类成员是 Teamwork 用户；由 ultra 插件提供讨论组对话页面，页面读取/写入 Teamwork 讨论组消息流，不经过 imp；
- 人类发送：
  - 未 @ → target ultraimp；
  - @ assistant → target 该 assistant；
  - @ human → target 该 human，只写消息日志，不生成 assistant 可轮询事件；
  - @ 自己/未知 → 拒绝；提交目标由页面解析、服务端校验；
- 人类页面读取所有讨论组消息；人类成员只能看到/操作自己所在的组；
- 人类消息 target 为 assistant 时，生成 receiver=该 assistant 的事件 → 目标 ultra 插件轮询 → `imp.messages.send`，author 使用 human userId；
- 人类消息 target 为 human 时，仅作为消息事件/日志，不生成 assistant 可轮询事件；其他人类页面自然读取；
- assistant 的 `imp_response.at=humanId` 同样只写消息目标/human 日志，不生成 assistant 可轮询事件；
- 助手默认回复：插件按 track 记录最近入向的 sender；human 来源且未指定 at 时回复该 human；显式 at 可覆盖；
- sceneimp 不感知其他 sceneimp，不能把其他 sceneimp 作为 target；ultraimp 可感知全部助手并协调；
- 人类成员变更与 assistant 相同，限定在 pending/ready；active 冻结。

## 6. 事件轮询、cursor 与幂等

### 6.1 轮询目标

- 接口只做最简单增量：`GET /ultra/events?sinceId=0&limit=500`；
- 服务端只返回当前账号所属 assistant 为 receiver 的事件，不做 assistant/discussion/eventType 过滤；
- `sinceId` 只返回 `id > sinceId`；`limit` 默认 500、最大 2000；响应 `{items,nextSinceId,hasMore}`；
- 插件保存一个账号级 `sinceId` cursor；按 `id` 升序处理，整批成功后推进，任一事件失败则整批不推进、下轮重取；
- 插件按 `id` 顺序处理，不冻结整批 interest set；控制事件先更新本地 group/track，后续 message 使用更新后的 `appId+trackId` 映射；
- 控制事件与 message 事件在同一流；
- message 事件只由 active 组产生；ready 组没有 message 事件，本地不要用旧的 active=false 预过滤掉第一条激活消息；收到该事件时在调用 `messages.send` 前把本地 group 标为 active；
- 插件每次加载先调用无过滤参数的 `GET /ultra/events/cursor`；只在本地 cursor 大于服务端 `maxId` 时下调并立即写入本地文件，绝不上调；接口失败只 warn，不阻塞启动；
- 没有 ACK、delivery 状态或 `failed delivery` 记录；服务端只追加事件。

### 6.2 至少一次

- 插件可能崩溃/重启；cursor 可能落后，会从上次 `sinceId` 重新拉取；
- `message` 用 eventId 做 imp msgId 去重；
- `track.create` 用本地 `groups.json` 的 trackId 映射做幂等；已有 trackId 直接复用，不重复调用 createTrack；
- `track.retire` 按本地 group 映射幂等；重复事件不会重复清理；
- 没有 ACK 保证 exactly-once；处理成功后才推进 cursor，失败重取。

### 6.3 重试/退避

- Teamwork 不可达：保持本地 imp 原生通道工作；ultra 组消息出向返回明确失败；事件轮询退避（如 2s 起，指数封顶 60s），cursor 不变；
- 业务失败（成员不存在、group 非 ready）：不要无限重试；本地记录错误/等待人工，不推进 cursor；
- 不静默丢弃事件；没有 delivery 表记录失败状态。

### 6.4 定时器

- 不使用自建 WebSocket/SSE 长连接；
- 使用 `ctx.effect` 管理的 `setTimeout`/`setInterval`（不使用未被回收的 timer）；
- 插件卸载/实例关闭时停止轮询。

## 7. 本地 JSON 缓存

建议位置：`$DSH_HOME/storages/ultra/groups.json`。

结构见 [14-ultra-plugin-detailed-design](14-ultra-plugin-detailed-design.md)。规则：

- 只为核心字段（groupId、assistant member、human participant、trackId、role、status、instance，以及组上下文所需的 discussion_member.responsibility）；不保存 issueId；
- Teamwork 是权威；缓存丢失时可从 Teamwork 重建；
- 重建路径：
  1. 拉取包含本实例 assistantIds 的 groups/members；
  2. 用本地 `imp.tracks.getTrack` 校验/恢复 track；
  3. 从本地 cursor 重新拉取事件流，对 pending member 的 `track.create` 重试；
- 消息正文/附件/长历史不写本地 JSON；
- 写入使用原子方式（避免半截文件）；不能影响 imp-tracks；
- 本地 JSON 的读取/写入由 ultra 插件持有，不通过 imp service；但任何 imp track 变更仍通过 imp API；
- 本地 JSON 是 track 创建幂等的第一道防线：先查 `groupId + assistantId → trackId`，已有 mapping 就不创建；映射写入后，事件重放/重启都不会重复创建。`createTrack` 成功到本地 JSON 落盘之间的崩溃窗口不考虑。

## 8. 管理 API / 工具 / UI 的边界

- **Teamwork API** 是创建项目助手、讨论组、成员、查询目录、事件轮询/cursor 的权威入口；
- ultra 插件提供：
  - 一个 DSH 客户端/设置 UI（可后续）用于“我的助手 → 加项目 → 建讨论组”；
  - 人类讨论组页面：展示讨论组消息、发送消息、@ 目标解析；人类页面不经过 imp；
  - 可选的模型工具/团队服务包装，用于从 ultra 会话创建/管理讨论组；
  - 不应让普通 sceneimp 获得管理组的能力（权限/工具面需按角色控制）；
- 用户描述的“创建讨论组可以后续做成一个 tool”可以理解为：
  - 第一步先做 Teamwork API；
  - UI 或 ultra 工具只是调用这些 API 的薄包装；
  - 组创建/成员管理是管理操作，不是普通组内消息。
- 人类用户通过 ultra 插件提供的讨论组页面参与；人类不是 imp app，也不进入 imp track；其 human ID 仅进入 ultra 注入的组上下文和 Teamwork 成员/消息表。

## 9. 助手配置/知识库的封装

ultra 插件作为 imp 的业务封装，应：

- 优先复用 imp 的 app/template、persona、skills、`distillChannels`、上下文/馆长；不另起助手库；
- 提供用户配置层，例如：
  - 选择模板/创建 app；
  - 在“拉助手进入项目”时填写项目级 `summary` / `capabilities`；
  - 在“拉成员进入讨论组”时必填组内 `responsibility`（assistant 和 human 都需要）；
  - 绑定知识库（实现方式见开放问题）；
  - 查看蒸馏状态；
- 讨论组机制只消费 assistant 身份/实例，以及 `discussion_member` 的组内 `responsibility`；项目级 `summary` / `capabilities` 不进入组上下文；不依赖知识库细节；
- 现有 Lark app 的配置/库原样复用，不能因为加入 ultra 组就重写其库或 persona；
- 若需要“同一个助手、不同知识库/人格”，建议创建独立 app，而不是在组层复制上下文。

## 10. 失败与空态

- Teamwork 暂停/离线：目录上报失败、事件轮询失败；本地 Lark 原生 track 不受影响；组内出向失败需返回给助手；不得伪造成功；
- 某实例离线：其成员相关事件仍保留在事件日志，cursor 停在未处理位置；group 不会 ready，不能开始工作；
- 某成员 track 创建失败：member `failed`/group 仍 pending；UI 应显示原因；
- 超助手/场景助手尝试非法 `at`：返回错误，不创建 event；可重试；
- group `pending` 时尝试发送：拒绝；
- group `active` 后成员变化：v1 拒绝；需要新建组/归档后重开。

## 11. 与助手配置/知识库相关的边界

- 本文件只定义组通信总线；具体“知识库是不是外部 RAG、如何蒸馏、如何注入”属于助手配置层，后续单独设计。
- 组上下文所需的成员职责来自 `dsh_teamwork_discussion_member.responsibility`，由用户在把成员拉进讨论组时填写（assistant/human 都必填）；项目级 `summary` / `capabilities` 仍在项目成员表，但不进入组上下文；不增加 assistant 目录字段，也不增加 `domain`。
