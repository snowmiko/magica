# 02 · 组件架构与关键时序

## 1. 组件

### Teamwork（共享控制面）

- 保存 assistant 目录、project member、discussion/member、discussion_event；
- 提供 assistant 上报、项目助手、讨论组创建/成员、事件轮询 API（`sinceId` cursor，无 ACK）；
- 是跨实例的**控制面和事件事实来源**；
- 不保存 imp 的 track 游标、会话内容、assistant 库文件。

### ultra 插件（每台实例一个）

包名：`@meiyukichan/dsh-magica-imp-ultra`（目录建议 `packages/imp/ultra`）。

- 向 imp 注册 `ultra` transport：
  - `imp.messages.onResponse('ultra', ...)`；
  - 必要时 `onDownload`、模板、上下文；
  - 以 `imp.apps` 枚举本地助手，加载时上报 Teamwork；
  - 轮询 Teamwork discussion_event（`sinceId` cursor）；
  - 调用 `imp.tracks.createTrack`、`imp.messages.send`、`imp.contexts`；`ensureIssue` 仍由 imp 内部在首条消息时调用；
  - 维护本地 `groups.json` 缓存；
  - 对 ultraimp / sceneimp 的 `imp_response.at` 做校验/回填；
  - 提供创建讨论组、项目助手管理等接口/工具/UI；
  - 提供人类讨论组页面（列出组消息、发送/@）和 human member/消息目标处理。
- **不直接写 imp 内部文件**，不直接读写 Lark 的 session store，不碰 castboard 的评论轮询。

### imp host / contract

- 负责 app、track、main issue、session、context、message router；
- 新增 track-level `transport` 与 custom context 的 transport 过滤；
- `ensureIssue` 保持内部私有；不向插件公开；
- 新 track 必须显式指定 transport；每个插件使用自己的唯一 transport，保持现有 Lark 行为语义；
- 仍是 runtime 事实来源，不把讨论组/项目数据放进 imp。

### castboard

- 提供共享台账、imp gateway、主 issue/session 的运行时设施；
- 保持 `source=im` 过滤：ultra 组主 issue 不进任务面板、“我的 Issue”；
- 不为 ultra 组消息总线做改造。

### lark

- 仍然是 transport=`lark` 的一个实现；
- 现有单聊/群聊 track、上下文、轮询、发送逻辑不变；仅显式传 transport `lark`；
- Lark app 可以被 ultra 组复用：额外创建 transport=`ultra` 的 track，由 ultra 插件接管该 track；
- Lark 的群聊上下文通过 transport 匹配不进入 ultra track。

## 2. 责任矩阵（概览）

| 能力 | Teamwork | ultra 插件 | imp host | castboard | lark |
|---|---|---|---|---|---|
| assistant 目录 | 表/API | 加载时上报 | 提供 apps | — | — |
| project assistant | 表/API | UI/工具封装 | — | — | — |
| ultra group/member | 表/API/状态机 | 调用/缓存 | — | — | — |
| human 成员/页面 | human member + message 表/API | 页面读写/@ 解析 | — | — | — |
| 事件日志 | event 表/API（receiver + sinceId） | 轮询/cursor | — | — | — |
| track 创建 | 发 track.create 事件 | 消费事件、调 imp | 新 track/transport | gateway/issue | — |
| 主 issue | 不保存 issue 引用 | 不主动创建；首条消息时由 imp 内部 lazy ensure | 懒创建/绑定 | shared library | — |
| 组内消息 | 存事件 | 入站送 imp、出向写事件 | messages.send | target主 issue | — |
| 讨论组上下文 | 组/成员数据 | 渲染、注册 context | 注入/重注入 | — | 作用域外，不注入 |
| at 校验 | 服务层再校验 | deliverer 强制校验 | 透传 | — | 不参与 |
| 知识/助手配置 | 摘要 | 封装 UI/接口 | apps/profile/curator | — | — |

## 3. 启动时：本地 assistant 上报

```mermaid
sequenceDiagram
  participant U as ultra plugin (instance A)
  participant I as imp.apps
  participant T as Teamwork
  U->>I: list() / onChange
  U->>T: report assistants(local app snapshot)
  T-->>U: ok (account + instance scoped)
  U->>U: write 本地 assistant cache (optional)
```

- 上报单位：**实例 + Teamwork 账号**。
- 上报内容：`assistantId=impAppId`、name、templateId、pluginName、instance；`summary` / `capabilities` 是项目级 `dsh_teamwork_project_member` 字段，不在 assistant 目录上报中。
- 不上报：库路径、隐藏配置、平台 token、track 游标。
- 上报是 assistant 目录同步，**不创建**项目、讨论组、track 或主 issue。
- 如果实例上的 imp app 发生变化（创建/改名/模板变化），再上报增量或全量快照。
- 助手上报与 app 是否被拉入项目无关：先有目录，再有项目关系和讨论组。

## 4. 加项目与建组

```mermaid
sequenceDiagram
  participant User
  participant T as Teamwork
  participant U1 as ultra plugin (instance A)
  participant U2 as ultra plugin (instance B)
  participant I1 as imp (instance A)
  participant I2 as imp (instance B)

  User->>T: add assistant a1 to project P
  Note over T: project_member(P,a1); no track
  User->>T: create ultra group G in P with a1 as ultraimp
  T->>T: tx: group pending + member(a1, ultraimp, pending) + event(track.create→a1)
  U1->>T: poll events for local assistant a1 (sinceId)
  T-->>U1: track.create(event, group G, role ultraimp)
  U1->>I1: createTrack(a1, label=G.name, transport=ultra)
  I1-->>U1: trackId
  U1->>T: report member ready(trackId)  // 只报 trackId
  T->>T: recompute G status (pending/ready)
  User->>T: add scene a2 to G
  T->>T: tx: member(a2, sceneimp, pending) + event(track.create→a2)
  U2->>T: poll for a2
  T-->>U2: track.create
  U2->>I2: createTrack
  I2-->>U2: trackId
  U2->>T: member ready(trackId)
  T->>T: all ready → G ready
```

要点：

- **先写 pending member，再发事件**；这个顺序必须在一个事务或等价的先置操作里保证，避免事件先到但成员不存在。
- 事件总线的接收者分两类：
  - `track.create`：接收者是 `assistantId`（track 还没创建）；
  - `message`：接收者是目标 `assistantId`（track 通过成员表解析；事件表不存 trackId）。
- 超助手 track 先创建、后加 scene 成员时，group 可在 `ready` / `pending` 间变化；在 `active` 之前允许。此时还没有启动任何组会话，不存在“刷新已注入上下文”；只需在首条消息触发会话启动前刷新完整成员列表，再调用 `messages.send`。
- 创建 track 时**不发送** group ready/初始化工作消息；track 创建完成即成员 ready，不要求主 issue。
- 主 issue 在第一条入站消息时由 imp 内部 `ensureIssue` 懒创建；issue 创建不单独启动会话，会话随该消息启动。

## 5. 组内消息：ultraimp → sceneimp

```mermaid
sequenceDiagram
  participant UI as ultraimp session
  participant U1 as ultra plugin (instance A)
  participant T as Teamwork
  participant U2 as ultra plugin (instance B)
  participant I2 as imp (instance B)
  participant SI2 as sceneimp session

  UI->>U1: imp_response(text, at=scene assistantId)
  U1->>U1: validate at ∈ group members (not self)
  U1->>T: create event(message, sender=a1, target=a2)
  T->>T: validate G ready/active; target member; role
  T-->>U1: event accepted
  U2->>T: poll events for local a2 (sinceId)
  T-->>U2: message event
  U2->>I2: messages.send({appId a2, trackId, author=sender, text, msgId=eventId})
  I2->>SI2: incoming issue comment + session wake
  SI2->>U2: imp_response (target auto-filled to ultra)
  U2->>T: create message event(target=ultra)
  ...
```

- 入站仍通过 imp `messages.send`；因此目标侧会生成一条来自发送者的 issue comment，触发目标主会话，并携带讨论组上下文。
- 事件 ID 作为 `messages.send` 的 `msgId`，利用 imp 原有 dedupe 保证事件重放不重复评论。
- 事件日志本身不进入 castboard 的评论轮询；它只负责消息的顺序、目标和可轮询的 receiver 事件，不使用 ACK。
- 目标主 issue 的评论是 imp 的既定入站记录；不是组总线存储的替代品。
- 附件路径：`imp_response.attachments` → ultra 上传到 Teamwork file service → 群消息 event → 目标 ultra 下载 → `messages.send` 本地 path → 主 issue 评论附件；附件行挂在 `discussion_event`/event_id 上。
- 人类页面：允许组内人类读取/发送讨论组消息；无 @ 默认 ultraimp，@ assistant 生成 receiver=该 assistant 的事件，@ human 只写消息日志；assistant @ human 也只写消息日志。人类没有 imp track，整个入口不经过 imp。

## 6. 组内消息：sceneimp → ultraimp

- sceneimp 的 `imp_response` 可以没有 `at`；
- ultra 插件根据 route（app/track）识别它是 sceneimp 的组 track，自动把 target 填为 ultraimp 的 assistantId；
- 如果 sceneimp 显式传了非 ultra 的 `at`，v1 建议拒绝（或忽略并覆盖，需决策）；
- 之后与上面相同：Teamwork discussion_event → 超助手实例轮询 → `imp.messages.send` → ultraimp 会话。

## 7. 上下文注入时序

```mermaid
sequenceDiagram
  participant U as ultra plugin
  participant I as imp host
  participant S as DSH session
  
  I->>S: first message / session resume / compaction
  I->>U: render context (transport=ultra, app, track)
  U->>U: resolve group membership cache (source Teamwork)
  U-->>I: role-specific group context
  I->>S: inject named context
```

- 组上下文是 transport=`ultra` 的自定义上下文，由 ultra 插件注册；
- imp 默认上下文（人格/协议）仍由 imp 注入，不重复；
- 上下文在**会话启动/恢复/压缩重注入**时渲染，不在创建 track 时强制执行；
- 所有组 track session 都在所有成员 ready 后、由首条组消息激活时首次启动，因此首次注入读取当前完整成员；之后 active 冻结，不存在在线会话期间成员变化。
- group 尚未 ready 时不发送 message event，也不存在已启动的组 track session；不需要 context refresh。

## 8. 本地缓存与事实来源

- 每台实例的 ultra 插件维护 `groups.json`（建议路径见 05）；
- 它只缓存**本实例参与的组**及其成员/trackId；Teamwork 仍是唯一事实来源；
- 本地缓存丢失后：从 Teamwork 拉取 group/member 重新构建，并从已持久化的 `sinceId` 重新拉取事件（事件日志保留，不依赖 ACK）；
- track/issue/transport 的事实仍在 imp；本地缓存只保存映射和路由所需信息；
- 不允许 Teamwork 反向写 imp 文件；所有 imp 操作通过 `ctx.magicaImp` 完成。

## 9. 与现有 imp/Lark 的边界

- Lark 的发送通过 `imp.messages.onResponse('lark', ...)` 注册；ultra 通过 `onResponse('ultra', ...)` 注册；
- Lark track 的 transport 为 `lark`（新建时显式传入）；
- 新 ultra track 的 route transport=ultra，即使其 app 的 template label 是 lark；
- Lark 自定义上下文注册显式指定 `transport:'lark'`；因此不会进入 ultra track；
- 模板插件的助手库、custom distill channel、persona blocks、库级 protocol 扩展仍按 template label 跟随 app，不按 transport 过滤；通用自定义 context 只由 transport 持有，按 track.transport 匹配（见 09）；
- Lark 的 `lark-sessions`、轮询、allowlist、chat label sync 不处理 ultra track；
- Lark app 的身份、persona、库仍被复用；这是“身份”和“通道”分离的直接收益。

实现细节见 [04-imp-transport-and-track-provisioning](04-imp-transport-and-track-provisioning.md)。
