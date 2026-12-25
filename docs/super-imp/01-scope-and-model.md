# 01 · 目标、范围与领域模型

## 1. 目标

让用户在自己的 DSH 实例上管理一组 imp 助手，并通过一个类似“群聊”的超级助手通道，把多个助手组织成讨论组：

- 用户可把自己的助手加入 Teamwork 项目；
- 项目里的助手最初只有 assistant_id / imp app，没有讨论组 track、主 issue 和会话；
- 用户可从项目中选一个助手作为 **ultraimp**，再拉若干助手作为 **sceneimp**，创建讨论组；
- 每个 assistant 组成员在自己的实例上都拉起一个 **transport=ultra** 的 imp track，并绑定常驻主 issue；human 成员没有 track；
- 所有 assistant 成员就绪后，讨论组才进入可工作状态；
- ultraimp 可以给任意组员/人类发消息、接收/回答组员或人类问题，并协调所有助手；
- sceneimp 只能给 ultraimp 或人类成员发消息，且不能感知其他 sceneimp；由 ultra 插件强制；
- 人类可以参与讨论组，但只能通过 ultra 插件提供的讨论组对话页面发送/查看消息；人类不是 imp app，没有 track；
- 讨论组消息通过独立的 **ultra 事件总线**（Teamwork）流转，再送入目标 imp；不使用 castboard 评论轮询；
- ultraimp 收到完整组信息（含全部 assistant/human 成员）；sceneimp 只拿到自己的角色、组长及 human 成员，不暴露其他 sceneimp 的 ID/名称/trackId，但路由仍由插件强制；
- 既有 imp 助手（包括已有 Lark 助手）可被用作 ultraimp / sceneimp；不改变 Lark 原有单聊/群聊逻辑；
- ultra 插件还可以承载助手配置（人格、助手库、知识库、蒸馏/读取注入等），作为 imp 的封装暴露——这部分与讨论组机制解耦。

## 2. 非目标（本阶段）

- 不重新实现一套 assistant runtime；ultraimp / sceneimp 仍然是 imp app。
- 不把讨论组消息总线实现为 castboard issue/评论轮询。
- 不把所有历史聊天记录搬进讨论组；只创建讨论组自己的 track 和主 issue。
- 不在 v1 做跨实例的直连网络/WebSocket；事件总线通过 Teamwork + 轮询。
- 不在 v1 设计中确定外部向量数据库/知识库实现；只保留封装边界。
- 人类用户不是讨论组里的 imp app，也不获得 imp track/主 issue；人类参与完全由 ultra 插件/Teamwork 处理。

## 3. 术语

| 术语 | 说明 | 当前是否已有 |
|---|---|---|
| **assistant** | 一个 imp app：`appId`、名字、模板、助手库目录、owner/bot、所在实例 | 有 |
| **实例 instance** | 一个 DSH/imp host，通常表示为 `ip:port`；一个 assistant 运行在某个实例上 | 有（issue/track 侧） |
| **project** | Teamwork 项目 | 有 |
| **project assistant** | 某 assistant 被拉进某项目后的成员关系 | 无，需要新增 |
| **ultra group** | 一个讨论组：项目内、有组长、成员、生命周期、独立事件总线 | 无，需要新增 |
| **group assistant member** | 某 assistant 在某个 ultra group 中的成员关系；带角色 `ultraimp` / `sceneimp` | 无，需要新增 |
| **human participant** | 某 Teamwork 用户账号在 group 中的参与关系；有 `role='human'` 和组内 `responsibility`，无 imp app/track/ready | 无，需要新增（Teamwork） |
| **discussion page** | ultra 插件提供的人类讨论组页面：列出组消息、发消息、@ 解析 | 无，需要新增（ultra 插件） |
| **session** | DSH 运行时主会话；一个 track 对应一个常驻主 issue/主会话 | 有 |
| **track** | imp 的一次对话通道；一个 track 有 1:1 的主 issue 和主会话 | 有 |
| **transport** | track 的消息入站/出站通道，决定用哪个 deliverer、注入哪些 transport 级自定义 context；本设计新增 track 级可覆盖 | 仅以 template label 隐含存在 |
| **main issue** | track 的常驻主 issue，承载该通道的对话/上下文 | 有 |
| **event** | 讨论组事件日志的一条记录；一条事件只有一个 receiver（创建 track、消息、退役等） | 无 |

## 4. 核心模型

```mermaid
flowchart LR
  A[Account] -->|owns| AS[Assistant / imp app]
  P[Teamwork Project] --> PA[Project Assistant]
  AS --> PA
  PA --> G[Ultra Group]
  G --> GM[Group Assistant Member]
  AS --> GM
  G --> HU[Human Participant]
  AC[Teamwork User] --> HU
  GM -->|1:1| T[imp track]
  T -->|1:1| I[Main Issue]
  T -->|transport ultra| EB[Ultra Event Bus]
  T -->|transport lark| L[Lark adapter]
  GM -->|role ultraimp / sceneimp| R[Group Role]
```

需要特别区分：

1. **assistant 身份**（imp app / 助手库）是长期的；它不等同于某个讨论组角色。
2. **track** 是一次通道会话；同一 assistant 可以有多个 track（多个讨论组、原有 Lark 聊天等）。
3. **transport** 是 track 的属性；同一 assistant 的不同 track 可以走不同 transport。
4. **group member** 是业务关系；角色 `ultraimp` / `sceneimp` 在组内有效。
5. **main issue** 属于 track，不属于 group member 的全局状态；group 只记住该 track 的 current issue。

一个 assistant 在不同组中可以承担不同角色；一个 assistant 也可以同时拥有：

- 原有 Lark 单聊/群聊 track（transport=lark）；
- 多个讨论组 track（transport=ultra），每个 track 有独立主 issue 和会话。

## 5. 运行时的数据归属

| 数据 | 事实来源 | 说明 |
|---|---|---|
| assistant 身份、库、persona、skills、app/template | 本地 imp（`imp-apps.json`） | 不复制到 Teamwork；Teamwork 只保存目录摘要 |
| track、主 issue、主会话、transport | 本地 imp（`imp-tracks.json` 等） | 不把 imp 游标同步到 Teamwork |
| assistant 目录（跨实例查询） | Teamwork `assistant` 表 | 由 ultra 插件加载时/变更时上报 |
| 项目与助手关系 | Teamwork `dsh_teamwork_project_member`（assistant 行） | 无 track，不代表已启动会话 |
| 讨论组、成员关系、就绪状态 | Teamwork ultra group/member 表 | 跨实例共享 |
| track 创建/消息/退役事件 | Teamwork `dsh_teamwork_discussion_event` 表 | 独立事件日志 |
| 本地组缓存（组/trackId/成员） | 每实例 ultra 插件 JSON | 可重建缓存，不是跨实例事实来源 |
| 组内消息正文与事件历史 | Teamwork `discussion_event`；目标主 issue 作为 imp 入站评论 | 目标侧经 `imp.messages.send` 落评论 |
| 人类参与者与讨论组页面 | Teamwork `discussion_member`(human) + ultra 插件页面 | 人类用户账号；无 imp app/track；页面读写讨论组消息流 |
| 讨论组消息流 | Teamwork `discussion_event` + `discussion_member` | 人类页面读取全部消息；assistant 接收者通过事件日志轮询 |

## 6. 关键不变量

1. **一个 ultra group 恰有一个 ultraimp**；不能没有组长，也不能有两个。
2. 所有 **assistant** group member 必须来自该 group 所在项目的 project assistants；human participant 是 Teamwork 用户，不要求是项目助手；组不能拉入项目之外的 assistant（除非后续显式扩展）。
3. 一个 assistant 在一个 group 内最多一个 member 记录 / 最多一个讨论组 track（v1）；human 有 `role='human'` 和 `responsibility`，没有 track/ready。
4. assistant 成员创建出有效 `track_id` 即进入 `ready`；不要求主 issue；主 issue 在第一条入站消息时由 imp 内部懒创建；human 不参与 ready。
5. 讨论组在 `ready` 之前不能接受任何 message event；组 track 的 session 只在 `ready` 后的首条消息激活时首次启动；`active` 后 assistant/human 成员集合冻结（v1 推荐）。因此不存在已启动组会话期间改成员的窗口，不需要 context refresh。
6. assistant 的 `imp_response.at`：ultraimp 可指定其他 assistant 的 assistantId（appId）或 human userId；sceneimp 只能指定 ultraimp 或 human userId，且不感知其他 sceneimp；human 页面的消息无 @ 默认 ultraimp，@ assistant 生成目标事件，@ human 只进消息日志。
7. **校验的执行点在 ultra 插件的 deliverer 和 Teamwork 侧的双重防线**；隐藏 trackId 只是 UX，不是安全边界。
8. 讨论组消息不经过 castboard issue/评论轮询；但目标 imp 入站仍通过 `imp.messages.send` 写入其默认主 issue 评论，这是 imp 的既定入站语义。
9. 新 track 必须显式指定 transport；只有旧 imp-tracks 记录缺字段时，读取阶段可按 template label 兼容。Lark 原有单聊/群聊行为语义不变，但插件需显式传 `transport:'lark'`。
10. 不修改或复制 assistant 的 template 来模拟跨 transport；使用 track.transport 表达。
11. 模板插件的助手库、custom distill channel、persona blocks、库级 protocol 扩展属于助手级，跟随 app 跨 transport 保留；不能因为 track 换 transport 而清空或过滤这些能力。
12. 通用自定义 context 只由 transport 持有；每个 transport 插件显式指定唯一 transport（必填，无默认/回退），按 track.transport 注入；不存在 assistant 级通用 custom context。助手级的库/身份内容仍由 persona、custom channel、persona blocks、remembered 等既有链路注入。

## 7. 用户旅程（抽象）

1. 用户在装有 ultra 插件的实例上登录 Teamwork；加载时本地上报 assistants（至少 appId/名称/模板/实例/账号）。
2. 用户在项目里加入某个 assistant；此时只有 project assistant 关系。
3. 用户创建讨论组，指定一个 project assistant 为 ultraimp；Teamwork 创建 group + member(pending)，再产生 `track.create` event。
4. 对应实例的 ultra 插件轮询到事件，调用 imp `createTrack`（transport=ultra），上报 trackId；member → ready（只报 trackId）。
5. 用户继续把项目里的其他 assistant 加入组为 sceneimp；同样先写 pending member 再发 event；成员逐个 ready。
6. 用户把 human 账号加入组；human 无 track/ready，不阻塞 assistant 的就绪；所有 assistant 成员 ready 后 group → ready。
7. 用户/超助手开始工作时，ultraimp 的组 track 或 sceneimp 的组 track 被触发；首条消息使 imp 内部懒创建主 issue 并启动会话，讨论组上下文在会话启动时注入。
8. 组内消息：
   - assistant → assistant 写事件，receiver=目标 assistant，由目标插件轮询；
   - assistant → human 写 receiver=human 的消息事件，只进入消息日志，不生成 assistant 可轮询事件；
   - human 页面无 @ → ultraimp；@ assistant → 直接生成 receiver=该 assistant 的事件；@ human → 只进消息日志。
9. 组进入 active 后 assistant/human 成员冻结；归档即 closed。

人类页面和人类消息不经过 imp；具体 @ 解析、页面读取由 ultra 插件处理。

## 8. 讨论组与 castboard 的边界

- ultra 组本身是 Teamwork 的逻辑组，不是 castboard issue。
- 每个成员的 group track 仍与 imp 主 issue 1:1 绑定；主 issue 由 imp 内部在第一条消息时懒创建（`ensureIssue` 不公开），`source=im`。
- 这些主 issue 是通道路由事实；castboard 的 `source=im` 过滤使它们不进任务面板和“我的 Issue”，避免内部通道污染日常队列。
- 超级助手派活给执行会话仍通过 castboard 子 issue；子 issue 结论回到主 issue 评论；这与讨论组消息总线是两条不同链路。
- 因此 castboard 侧预期**不需要为 ultra 组改代码**，只需要保持 `source=im` 过滤和 imp gateway 兼容。

## 9. 与“助手配置/知识库”的边界

ultra 插件是 imp 的业务封装，不是第二套助手实现：

- 可创建/管理 imp app（模板、persona、skills、库目录、知识文件）；
- 可利用 imp 现有的 `distillChannels`、`personaBlocks`、上下文注册来暴露知识库/蒸馏/读取注入；
- 讨论组机制只依赖 assistant 身份与摘要（名称、职责/能力、实例）；不依赖知识库实现；
- 是否采用外部 RAG/向量库，另行设计；不应把外部知识内容写进 Teamwork 目录表。

## 10. 待定但必须尽早确认的产品边界

见 [08-ownership-and-roadmap](08-ownership-and-roadmap.md) 的开放问题，重点：

- 角色是组内成员属性还是 app 固定属性（本设计暂按组内成员属性）；
- 助手上报范围（实例全部 app / 仅授权 app）；
- 是否允许 `ready` 后、`active` 前改动 assistant/human 成员（本设计建议允许；此时尚无组会话，不需要 context refresh）；
- 知识库是 imp 库内通道还是外部索引。
