# ultraimp / sceneimp 设计决策记录

> 状态：持续更新。只记录已经确认的决策；尚未确认的内容仍保留在 01–09 的设计说明和 08 的开放问题里。
> 记录日期：2026-12-22。

## D1 · `ImpTrack.transport`（已确认）

### 背景

同一个 assistant 可能有多种消息通道：

- 原有 Lark 聊天；
- ultra 讨论组；
- 未来其他 transport。

assistant 的库、persona、默认 protocol、skills、memory 和 custom channel 都属于 app；transport 只是 track 级别的消息通道。不能因为 track 换了通道，就复制 app、换 template 或清空助手库。

### 决策

1. **字段名**：`ImpTrack.transport`；旧持久化数据可以缺失，新 track 创建**必须显式提供 transport**。
2. **作用域**：transport 是 **track 的属性**，不是 app 的属性。不在 `ImpApp` 上新增 transport。
3. **必填与兼容**：新 track 创建不再从 template label 推导 transport；每个插件显式传自己的唯一 transport。只有旧的 `imp-tracks.json` 记录缺少该字段时，读取阶段仍按 template label 兼容解析，**不写回、不用于新调用**。
4. **新 API**：
   ```ts
   tracks.createTrack(appId, {
     label: string,
     transport: string, // 必填
   })
   ```
   Lark 插件需要显式传 `transport:'lark'`（允许修改 Lark 代码）；ultra 传 `transport:'ultra'`。
5. **读取视图**：`ImpTrackView.transport` 返回 **effective transport**（新 track 的显式值；旧 track 缺字段时兼容回退 template label），让 ultra 插件不需要自行查 template。
6. **不可变（已确认）**：track 创建后 transport 永远不可变。不存在修改 transport 的 API；现有的 `relabel` 只能改显示名，不能改 transport；route、上下文作用域和消息投递始终以创建时的 transport 为准。需要换通道就新建 track，不在原 track 上切换。
7. **不新增专用服务/注册表**：不新增 `TransportService` 或独立的 transport 注册表；继续使用现有 `messages.onResponse(label)` / context 注册约定，transport 就是一个路由 label。
8. **v1 创建时不强制校验 transport 已注册**：创建/持久化接受 transport label；真正投递时由 deliverer 决定，找不到 deliverer 时返回明确失败。未来若需要提前失败，再增加轻量的 transport 查询接口。
9. **边界**：transport 只影响消息入站/出站和 transport 级上下文；**不影响** app 身份、templateId、助手库、persona、默认 protocol、custom distill channel、persona blocks、curator 或 `imp_note` 渠道。
10. **Lark 插件改动**：Lark 插件显式传 `transport:'lark'`（track 创建、context、message/interaction 注册）；这属于允许的接口适配，不改变 Lark 原单聊/群聊语义。Lark 的自定义 template label 不再充当 transport。

### 后续依赖

D1 只确定了 track 上的数据形状。以下仍按顺序讨论：

- SessionRoute 把 `templateLabel` 与 `transport` 分开；
- `imp_response` / `onResponse` 按 transport 路由；
- custom context 的 transport 归属/过滤（D4）；
- 成员/组上下文的首次注入等（`createTrack` 幂等键由 D6 确定不由 imp 提供；`ensureIssue` 由 D5 确定保持内部私有；context refresh 由 D7 确定不需要）。

### 影响的现有代码位置

- `packages/imp/contract/src/index.ts`：`createTrack` 的输入、`ImpTrackView`；
- `packages/imp/host/src/tracks/schema.ts`、`tracks/registry.ts`：字段持久化、默认解析、视图；
- `packages/imp/host/src/sessions/registry.ts`：route 使用 track transport（D2 细化）；
- Lark 插件：显式传 transport `lark`（track 创建、context 注册、`onResponse`/`onInteraction` 注册）；现有测试作为回归。

## D2 · `SessionRoute` 拆分（已确认）

### 背景

当前 `SessionRoute` / `ImpRoute` 只有一个 `label`。它同时被用来：

- 命名 persona / protocol / 助手上下文；
- 选择消息出站 deliverer；
- 路由 interaction、附件等通道能力。

在 D1 引入 `track.transport` 后，同一个 app 的 Lark 原生 track 与 ultra track 可能拥有不同的 transport。一个 `label` 无法同时表达“助手模板标签”和“消息通道标签”。

### 决策

1. `SessionRoute` 改为显式字段：
   ```ts
   interface SessionRoute {
     sessionId: string
     appId: string
     trackId: string
     issueId: string
     templateLabel: string // templates.get(app.templateId).label
     transport: string     // track.transport（旧数据缺字段时读取阶段回退 templateLabel）
   }
   ```
2. `ImpRoute`（传给 message deliverer 的 route）同步改成显式的 `templateLabel` + `transport`。
3. **移除 `SessionRoute.label` 和 `ImpRoute.label`，不保留兼容 alias**。现有内部调用方按语义显式改用 `templateLabel` 或 `transport`。
4. 分工：
   - `templateLabel`：persona、默认 protocol、库级 protocol/channel、remembered 上下文、protocol 插入点；
   - `transport`：消息出站 deliverer、所有通用 custom context、附件下载器、平台 capability、interaction 卡片路由。
5. interaction 同步切换：
   - `interactions/bridge.ts` 按 `route.transport` 查找 interaction deliverer；
   - `ImpInteractionEvent.label` 改为 `transport`，并增加 `templateLabel` 字段（均为可选，保持事件字段的灵活性）；
   - Lark 的 interaction handler 只读取 `trackId`，回调逻辑不变；但注册 key 必须显式使用 transport `'lark'`（不是可配置的 template label）；
   - 外部插件若读取旧的 `event.label`，需要迁移到 `transport`。
6. 旧的无 transport track（仅历史数据）：读取时回退 `templateLabel`；新 track 按 D1 必须显式 transport。
7. 这是派生在 SessionRoute 上的通道快照；`transport` 本身按 D1 不可变。`templateLabel` 仍按当前 app/template 解析（现有行为），不新增持久化字段。
8. 此处不改变 castboard；imp 仍是 route/上下文/投递的组装方。

### 影响的现有代码位置

- `packages/imp/contract/src/index.ts`：`ImpResponseDeliver` 的 route、`ImpInteractionEvent`；
- `packages/imp/host/src/sessions/registry.ts`：route 字段、`rebuild` 同时取 templateLabel 和 track transport；
- `packages/imp/host/src/assembly.ts`：persona/protocol/remembered 用 `templateLabel`；response 投递用 `transport`；
- `packages/imp/host/src/messages/router.ts`：deliverTo 的通道 label 统一为 transport（D3）；
- `packages/imp/host/src/interactions/bridge.ts`：按 transport 路由、事件字段改名；
- `packages/imp/lark`：D2 的 route 逻辑不改；D3 要求 `onResponse`/`onInteraction` 用 transport `'lark'`；D4 要求 context 注册和 track 创建显式传 `'lark'`；保留现有回归测试。

## D3 · Delivery / transport 能力路由（已确认）

### 背景

`imp_response` 当前按 `route.label` 找 deliverer；`onDownload`、`setCapabilities`、`capabilitiesOf` 也以 label 为 key。引入 track transport 后，这些“通道能力”必须按 transport 选择和注册。

**`lark` 与 `ultra` 是同级 transport**，imp 不对任何平台做特殊处理；一个 app 的 track 是 Lark 还是 ultra，只看该 track 的 transport。

### 决策

1. **`imp_response` 按 transport 选 deliverer**
   ```ts
   await service.messages.deliverTo(route.transport, message, route)
   ```
   不再使用 `route.label`。
2. **`onResponse` 的注册 key 是 transport**
   - Lark 注册 `onResponse('lark', ...)`；当前代码使用可配置的 `resolved.label`，需要改为 transport 常量 `'lark'`；
   - ultra 注册 `onResponse('ultra', ...)`；
   - 注册方法名保持不变，参数语义/文档改为 transport；
   - 没有 deliverer 时直接返回 `no-handler`，**不回退到 template label 对应的 deliverer**，绝不把 ultra 消息错投到 Lark。
3. **`onDownload` 与 capabilities 同样按 transport**
   - `onDownload('lark', ...)` / `onDownload('ultra', ...)`；
   - `setCapabilities` / `capabilitiesOf` 的 key 是 transport；
   - 入站附件没有本地 path 时，按 `track.transport` 找 downloader；找不到就警告/跳过，不回退到 template downloader；
   - 这些能力的注册是可选扩展，不影响当前 Lark 自己下载附件并传 path 的流程。
4. **入站消息入口仍按 appId/trackId**
   - 平台插件调用 `imp.messages.send({appId, trackId, ...})`；
   - imp 通过 track 找到实际 transport，不要求调用方再传 transport；
   - 消息正文/issue 仍由 imp 原有机制处理。
5. **interaction 归 D2**
   - D2 已确认 interaction bridge 按 `route.transport` 路由，事件字段 `label` 改为 `transport`（并补 `templateLabel`）；D3 不再重复定义。
6. **`imp_response` 其他语义不变**：`at` 透传、`remember`/`silent`、去重、stale issue 检查都不变。
7. **v1 的附件功能范围**：由 D9 确定；D3 只保证通道能力按 transport 路由。若某个 transport 未支持附件，应明确不支持，而不是找 Lark。

### 影响的现有代码位置

- `packages/imp/contract/src/index.ts`：`onResponse`/`onDownload`/`setCapabilities`/`capabilitiesOf` 的参数语义；
- `packages/imp/host/src/assembly.ts`：`imp_response` 调 `deliverTo(route.transport, ...)`；
- `packages/imp/host/src/messages/router.ts`：deliverer / downloader / capabilities 按 transport；
- `packages/imp/host/src/messages/router.ts` 的入站附件下载按 track transport；
- `packages/imp/lark`：D3 要求 `onResponse('lark')`/`onInteraction('lark')` 的注册 key 改为 transport（回调逻辑不变）；不要求补 `onDownload`；D4 的 context/track transport 适配另计；
- 不涉及 castboard。

## D4 · custom context 只由 transport 持有（已确认）

### 背景

`ImpCustomContextRegistration`（通过 `contexts.register`）是给 assistant session 注入**额外命名 context** 的通用扩展点。当前实际使用方 Lark 的 dm/group 都是平台环境；规划的 ultra 组上下文也是通道级。

此前试过区分 `assistant` / `transport` 两种 scope，以支持“助手级、可跨 transport 的通用 custom context”。但按最终边界：

- 助手库、persona、custom channel、persona blocks、remembered 等已是助手级，走各自既有链路；
- 通用 custom context 只由 transport 持有；
- 因此 `scope` 不需要，transport 直接决定由哪个 transport 注入。

### 决策

1. **去掉 `scope` 字段。** `ImpCustomContextRegistration` 不再区分 assistant / transport 归属，所有注册都是 transport 级。
2. **去掉 `templates` 字段。** 这个 registry 不再按 app.templateId 过滤；每个 assistant 模板插件显式指定自己的 transport，自己管理自己的 context 注入。若一个 transport 内要按 app 模板区分，在 `render(input)` 中检查 `input.app.templateId`，而不是让宿主按 templates 选。
3. 每个 transport 插件显式指定唯一 transport；`transport` **必填**，不提供默认值，也不从 template label 推导或回退。
4. 接口只保留：
   ```ts
   interface ImpCustomContextRegistration {
     id: string
     position?: 'before' | 'after'
     order?: number
     name?: string
     transport: string // 必填；由插件显式指定
     render(input): readonly ImpXmlNode[] | undefined
   }
   ```
5. 匹配规则：
   - 仅按 transport 匹配：`track.transport === registration.transport`；
   - 不匹配就不渲染；不进行 template 过滤、不回退到其他 transport；
   - 包装/命名空间使用该 transport。
6. `ImpContextInput` 必须提供 `track.transport`（保留 app、track、issueId、now）；`renderFor` 从输入读取，不再依赖单独的 label 参数，也不需要 `app.templateLabel` 做默认匹配。
7. Lark 插件改动：`registerLarkContexts` 显式传 `transport:'lark'`，并移除 `templates` 参数/过滤；这是允许的 Lark 接口适配。
8. ultra 插件显式传 `transport:'ultra'`；被复用的 Lark app 的 templateId 仍是 `lark-assistant`，不影响匹配。context `id` 仍要全局唯一（例如 `ultra-group`，不能和 Lark 的 `group` 重名）；一个 transport 可以有多个 context。
9. **`contexts.register` 不提供助手级通用 custom context**。如果未来确有需要，新增独立 API/决策，不在这个 transport context registry 中增加 scope。
10. 不新增“关闭 context”开关，也不按 template label 回退 transport。
11. `distillChannels`、persona blocks、custom channels、remembered、curator 等不走这个 registry；它们仍按各自的助手级/库级语义处理。

### 影响的现有代码位置

- `packages/imp/contract/src/index.ts`：`ImpCustomContextRegistration` 去掉 scope/templates，transport 必填；`ImpCustomContextInput`/`ImpContextInput` 增加 track.transport；
- `packages/imp/host/src/context/registry.ts`：去掉 scope/templates 过滤，按 transport 匹配与包装；
- `packages/imp/host/src/assembly.ts`：传 track.transport；上下文组装；
- `packages/imp/lark`：显式注册 transport `lark`，移除 templates 选项；同时 track 创建显式传 `transport:'lark'`；
- 不涉及 castboard。

## D5 · `ensureIssue` 不公开，成员 ready 只看 track（已确认）

### 背景

曾考虑公开 `tracks.ensureIssue`，让 ultra 插件在创建 track 时立即创建主 issue，再以 `trackId + issueId` 报 ready。但新决定是：

- `ensureIssue` 保持 imp 内部私有，不进入 contract；
- track 创建完成即成员 ready；
- 主 issue 在第一条入站消息时由 `messages.send` 内部的懒创建路径生成；
- 讨论组由用户 @ 或超级助手发消息等方式激活，而不是在 provisioning 阶段预先建 issue。

### 决策

1. **`ensureIssue` 不加入 `ImpService` contract**，继续只作为 `TrackRegistry` 内部方法和 `messages.send` 的懒创建路径。
2. 新的 track.create 处理：
   - 加成员时 Teamwork 只写 assistantId（pending），再发 `track.create` 事件；
   - `tracks.createTrack(appId,{label,transport})`；
   - 向 Teamwork 回写 member ready：只写 `trackId`；
   - 不调用 `ensureIssue`，不要求 `issueId`。
3. `discussion_member.status = ready` 的条件改为：**有有效 trackId 即可**；成员表只保存稳定的 assistantId + trackId，不保存 issueId（主 issue 会轮换）。
4. 首次激活：
   - 用户在讨论页面 @ 某个成员，或超级助手给成员发消息；
   - 目标实例 ultra 插件调用 `imp.messages.send`；
   - 内部 `ensureIssue` 创建主 issue，随后写入评论并启动会话；
   - issue 创建失败时由该次消息投递返回失败；讨论组不因此回退到 pending。
5. 主 issue 仍是 `source=im`；castboard 主 issue 创建/隐藏逻辑不变。
6. 讨论组上下文在主 issue 创建后随首次会话渲染；ready 时没有 issue 不影响成员/组状态。
7. Teamwork 成员表不保存 issueId；当前 issue 只保存在 imp 本地 track，随消息懒创建/轮换。轮换不需要同步到 Teamwork。
8. 旧 Lark 的 `messages.send` 懒创建路径不变；Lark 不因本决策改动。
9. 不涉及 castboard；主 issue 的 source=im、隐藏规则不变。

### 影响的现有代码位置

- `packages/imp/contract/src/index.ts`：**不**增加 ensureIssue；
- `packages/imp/host/src/tracks/registry.ts`：ensureIssue 保持私有；
- Teamwork ultra member 表/ready API：只保存 assistantId + trackId，不保存 issue_id；
- ultra 插件 track.create 处理：createTrack → ready(trackId)；不调 ensureIssue；
- 讨论组首次激活：继续走 `messages.send` 内部懒创建；
- castboard：不改。

## D6 · track 创建幂等由 ultra 插件本地 JSON 负责（已确认）

### 背景

曾考虑在 imp 的 `createTrack` 上增加 `externalKey`，用于应对 Teamwork `track.create` 事件的至少一次投递。但讨论组、成员和事件都是 ultra 插件的业务域，imp 不应理解 groupId、事件重放或“同一个讨论组会话”的业务身份。ultra 插件本来就维护 `groups.json`，trackId 的持久化和重复事件处理应放在这里。

### 决策

1. **imp 不增加 `externalKey` / 去重逻辑**；`createTrack` 每次调用都新建 track，保持通用、与业务无关。
2. ultra 插件在本地 `groups.json` 中维护 `groupId + assistantId → trackId`（及角色/状态/实例）；
3. `track.create` 处理前先查本地映射：
   - 已有 trackId：复用，不调用 createTrack，直接报 ready；
   - 没有映射：调用一次 `createTrack`，成功后将 mapping 原子写入本地 JSON，再报 ready；
   - 同一个 `groupId + assistantId` 的事件处理在插件内串行化，避免两个重复事件同时通过“无映射”检查。
4. 本地 JSON 是 ultra 的业务状态；Teamwork 是组/成员控制面权威，imp 是 track/issue 运行时权威；本地 JSON 丢失时可从 Teamwork 重建，已 ready 的成员可拿回 trackId。
5. 该方式覆盖：
   - 事件重放；
   - ready 上报成功后本地 cursor 丢失/事件重放；
   - 插件重启后本地映射仍在；
   - createTrack 成功后、本地 mapping 落盘前崩溃的窗口明确不考虑；v1 不为此在 imp 增加幂等键，也不做预分配 trackId 或孤儿清理。
6. `createTrack` 的 contract 回归保持简单：只新增 `transport` 参数；不新增 externalKey、不新增去重/查询语义。
7. 主 issue 仍由 imp 内部懒创建；重复事件与 issue 无关。
8. 不涉及 Teamwork/ castboard 表结构改动。

### 影响的现有代码位置

- `packages/imp/contract/src/index.ts`：`createTrack` 只增加 transport，不增加 externalKey；
- `packages/imp/host/src/tracks/registry.ts`：createTrack 保持“每次新建”；
- ultra 插件：groups.json 幂等映射、事件处理顺序、原子写入；
- Teamwork：不改；

## D7 · 不需要 context refresh（已确认）

### 背景

曾考虑新增 `tracks.refreshContext(appId, trackId, reason?)`，让 ultra 插件在组成员变化后刷新已启动会话里的组上下文。但现在所有组 track 会话都要在**所有成员 ready 之后**，由第一条组消息激活时启动；此前不存在已启动的组会话，之后成员冻结。

### 决策

1. **不新增 context refresh API**；`ImpService` 不增加 `refreshContext`，`ContextReinjector` 不增加刷新方法。
2. 所有组成员的 track session 都在 group ready 之后的首次消息才启动（或首次恢复/注入）；首次注入时读取当前完整成员，因此不会出现旧名单。
3. group `active` 后成员冻结；v1 不存在“active 后成员变化导致在线会话上下文过期”的场景。
4. 组上下文 provider 仍必须**每次渲染即时读取本地组状态，不缓存**；这是无需 refresh 的前提。
5. 现有 imp 的 session 启动/恢复/压缩注入机制保持不变；不需要额外的刷新入口。
6. 如果未来允许 active 后增删成员，或允许在成员最终确定前提前启动组会话，再重新设计 context refresh；当前不做。
7. 不涉及 imp contract/Teamwork/castboard/Lark 改动。

### 影响的现有代码位置

- `packages/imp/contract/src/index.ts`：不增加 refreshContext；
- `packages/imp/host/src/context/reinject.ts`：不增加 refresh 方法；
- 04 第 7 节从“必须新增”改为“不需要”；
- 06、08 的成员变更说明改为“会话启动前已完成成员确定”；
- 不涉及 castboard。

## D8 · 实例/应用身份与项目级职责字段（已确认）

### 背景

ultra 插件加载时要把本地助手目录上报 Teamwork，并创建组 track。需要从 imp 获取本实例的**有效实例值**和 app 身份；而 summary、capabilities 是用户在把助手拉进项目时填写的项目级信息，不同项目可以不同。

### 决策

1. **imp 暴露当前实例**：`ImpService.instance(): string | undefined`。
   - 必须与 imp 创建 issue 时的 `assigneeInstance`/`sourceInstance` 使用同一套解析和归一化逻辑；
   - 身份文件/host-resolved instance、`DSH_IMP_DEVICE`、Teamwork client fallback 的优先级保持一致；
   - 解析不到时返回 `undefined`；ultra 插件应等待/重试，不能自行用 spellbook 的 `mineInstance` 替代。
2. **`ImpAppSummary` 增加 `plugin`**（app 记录中的接入插件名），ultra 上报目录使用：`appId / name / templateId / plugin`。
3. **`summary` / `capabilities` 属于 `dsh_teamwork_project_member` 的 assistant 行**，由用户在“把助手拉进项目”时填写；不同项目可不同；不是 assistant/app 级字段。
   - `summary`：项目内职责说明；
   - `capabilities`：项目内能力标签（JSON 数组）。
4. **`domain` 不需要**：从 assistant 表、上报 payload 和组上下文来源中删除；imp 不持有这些字段。
5. **assistant 表只存全局身份/在线信息**：`assistant_id / account_id / instance / name / template_id / plugin_name / status / last_seen_at` 等；不存 summary/capabilities。
6. ultra 上报的 `accountId` 是它自己的 Teamwork 账号，不是 imp app 的 `account.owner`。
7. 组上下文读取 `dsh_teamwork_discussion_member.responsibility`（拉成员进组时必填，assistant/human 都需要）；项目级 `summary` / `capabilities` 只用于项目视图，不注入组上下文。
8. 不涉及 imp `ImpApp` 业务字段、不涉及 castboard/Lark 改动。

### 影响的现有代码位置

- `packages/imp/contract/src/index.ts`：增加 `ImpService.instance()`；`ImpAppSummary.plugin`；
- `packages/imp/host`：暴露与 issue 同源的实例解析；app summary 补 plugin；
- Teamwork `assistant` 表/上报 payload：移除 summary/domains/capabilities；
- Teamwork `dsh_teamwork_project_member` 表/API：增加 summary/capabilities；
- ultra 插件：目录上报、项目助手 UI、server 读取；
- castboard：不涉及。

## D9 · ultra 群消息附件复用 Teamwork 附件表（已确认）

### 背景

ultra 群消息需要支持图片/文件。Teamwork 已有 `file.upload` / `file.download` 和通用附件表 `dsh_teamwork_issue_attachment`；该表已有 `target_type`（issue/comment）和 `role`（assigner/assignee）。不新建附件表。

### 决策

1. **复用 `dsh_teamwork_issue_attachment`**，增加 `target_type = 'ultra_message'`。
2. `target_id = dsh_teamwork_discussion_event.event_id`；仅对 `event_type='message'` 的 event 生效。
3. `role` 复用 `'assigner'`，表示发送方提供的附件；不为群消息新增 role。
4. 附件与 message event 绑定，由 event 的所有 recipient 共享；不按 recipient 复制。
5. 复用现有 `file.upload` / `file.download` 存储；不新建文件库。
6. 发送顺序：
   - 从 `imp_response` 拿到本地 `attachments` 路径；
   - ultra 插件先上传到 Teamwork file service 得到 fileId；
   - 调用群消息 API 时带 attachment fileId 元数据；
   - Teamwork 在创建 event 的同一事务里写入 attachment 行；
   - payload 只保存文本等消息内容，附件以附件表为准。
7. 接收顺序：
   - ultra 插件轮询到 receiver event，拿到该 event 的 attachments；
   - 通过 Teamwork file service 下载到本地路径；
   - 调用 `imp.messages.send` 时传本地 `path`；imp 继续走现有主 issue 评论附件链路；
   - 任一下载失败则不推进 cursor，保留重试，不静默丢弃附件。
8. `kind`（image/file）当前表没有列；目标插件按文件名扩展名推断，imp 对 image/file 均按评论附件处理；若未来需要精确保存 kind，再另加列/元数据。
9. 附件发送权限（**owner + whitelist 两个集合**）：
   - 基础权限始终包含 owner；
   - 当前上下文可以注入一个 `attachment_whitelist`；附件只能发给 **owner 或 whitelist 中的成员**；
   - **没有 whitelist 时默认只允许 owner**；
   - whitelist 由助手模板/transport 插件自己通过 custom context 子 XML 注入，imp 不解析组/allowlist 语义；
   - Lark：whitelist = 该 Lark app 已有的 allowlist（union_id）；owner 仍单独允许；不新增配置；allowlist 为空时等价于无 whitelist（只允许 owner）；
   - ultra 组：ultraimp 的 whitelist = 除自己外的组 assistant 成员 + human 成员；sceneimp 的 whitelist = 超级助手（ultraimp）+ human 成员（**不包含其他 sceneimp**）；owner 单独允许；
   - imp 的 base protocol 文案改为“owner 或当前上下文的 whitelist；无 whitelist 则 owner only”，从而在 imp+Lark 阶段可以先安全落地；
   - 真正的目标/成员校验仍由各 transport deliverer 和 Teamwork 服务端负责；whitelist 不是安全边界的替代。
10. 大小/数量：沿用现有 imp 附件限制和 Teamwork file service 限制；超限明确返回错误。
11. 不新增附件表；castboard 既有 comment/issue 附件逻辑不变；Lark 既有附件发送链路不变，只增加 allowlist whitelist 注入。
12. 需要迁移 SQLite CHECK、Teamwork attachment target enum、SDK 类型和 add/list 校验；普通 issue/comment 附件行为不变。
13. **实现顺序**：
    - imp+Lark 第一阶段可以落地 base protocol 的“owner + whitelist、无 whitelist 则 owner”文案，以及 Lark 按 allowlist 注入 whitelist；
    - Teamwork 的 `ultra_message` 附件 target/下载/上传链路、ultra 组上下文 whitelist 注入仍在超组阶段实现；
    - whitelist 是模型侧权限说明，不能替代 deliverer/Teamwork 的服务端校验。

### 影响的现有代码位置

- Teamwork store：`ATTACHMENT_TARGET_TYPES`、附件校验、迁移；
- Teamwork contract/SDK：目标类型与接口；
- Teamwork group message API：接收 fileId 并在事务中写 event/attachment；
- Teamwork event 查询：返回 event 的 attachment 元数据；
- ultra 插件：`imp_response` 上传、入站下载、messages.send；
- imp host：protocol 附件说明与 transport 权限说明（按 D9 第 9 条调整）；
- castboard：不改既有附件链路；
- Lark：既有附件发送链路不变；通过现有 allowlist 注入 `attachment_whitelist`（owner 仍单独允许）。

## D10 · 人类成员与讨论组页面（已确认）

### 背景

人类用户可以参与讨论组，但只能通过 ultra 插件提供的讨论组对话页面发送/查看消息；人类不是 imp app，没有 track、issue 或 ready 状态。人类入口、@ 解析和消息路由全部属于 ultra 插件/Teamwork，不涉及 imp。

### 决策

1. **人类成员**用 Teamwork 用户账号 ID 标识；加入组后写入 `discussion_member`，`member_kind='human'`、`role='human'`、`responsibility` 必填；无 track/instance/ready，不是 imp app。
2. 人类只能通过 ultra 插件的讨论组页面发送消息；页面列出讨论组消息；**imp 不参与人类消息、页面或 human ID 处理**。
3. 人类页面发消息时按 @ 解析目标：
   - 未 @：默认目标 ultraimp；
   - @ 某个助手：直接生成该助手的事件消息；
   - @ 另一个人：只作为讨论组消息记录/展示，不生成 assistant 可轮询事件；各人类页面通过讨论组消息列表自然看到；
   - @ 自己或未知对象：拒绝；v1 一条消息解析一个主目标。
4. 讨论组消息日志统一记录 assistant/human 消息的：
   - sender kind + assistantId 或 userId；
   - target kind + assistantId 或 userId；
   - 附件（D9）；
   - 消息事件只写一个 receiver；只有 receiver 是 assistant 的事件会被插件轮询，human receiver 只供页面读取。
5. 助手可以 @ 人类：
   - 人类 ID 进入 ultra 注入的组上下文名单；
   - `imp_response.at=humanId` 时目标为 human，写入消息日志、不生成 assistant 可轮询事件；
   - 人类页面看到这条消息。
6. 直接回复人类：
   - 当当前入向消息来源是 human 且助手没有指定 `at` 时，默认回复该 human；
   - 显式 `at` 可以覆盖（瞄准允许的助手或人类）；
   - 来自 assistant 的消息仍按角色规则处理（scene → ultraimp；ultraimp 按当前协议）。
7. 可见性：
   - ultraimp 上下文包含全部助手成员和人类成员，并负责协调所有助手；
   - sceneimp 上下文只包含 ultraimp、自己、人类成员及组基本信息；**不包含其他 sceneimp 的 ID/名称/trackId**；
   - sceneimp 的 `at` 只允许 ultraimp 和人类成员，不能感知或直接 @ 其他场景助手；
   - 人类页面可列出讨论组消息；助手只能看到 receiver 为它的事件及注入上下文给它的部分。
8. human participant 的管理范围：
   - 人类成员可以在 `pending`/`ready` 阶段加入/移除；`active` 后与助手成员一起冻结（v1）；
   - 人类成员不参与 ready 判定，也不需要创建 track/issue；group ready 仍只由 assistant members 的 track 决定；
   - 人类成员变更在 active 前发生，因此不引入 context refresh（D7 仍成立）。
9. 人类消息和助手消息仍以 Teamwork group message API 为权威；页面只读/写该消息流；不把消息塞进 castboard issue comment/轮询。
10. 不涉及 imp contract；人 IDs 在 ultra 自定义 context 中注入，不进入 imp app/track。
11. 不新增 human→human 的专门事件类型；其消息作为 receiver=human 的消息事件存在讨论组消息日志中。

### 影响的现有代码位置

- Teamwork store/contract/API：human member 表、message sender/target kind、组消息列表、页面发送接口；
- Teamwork：message 事件只写一个 receiver；human receiver 不轮询，assistant receiver 由插件轮询；
- ultra 插件：人类页面、@ 解析、组上下文 human 名单、last-inbound 回复目标、消息日志查询；
- imp：**不改**；人类消息到助手通过现有 `messages.send` 的 author 字段进入；
- castboard/Lark：不涉及。

## D11 · 讨论组自定义上下文的注册、渲染和注入时机（已确认）

### 背景

`createTrack` 只创建 track，不创建 issue，也不启动 session。主 issue 在第一条入站 `messages.send` 时由 imp 内部 `ensureIssue` 懒创建；上下文只能在该 track 实际启动 session 后注入。imp 也不知道 Teamwork 讨论组数据。

### 决策

1. `createTrack` 只创建 track；不创建 issue/session，不触发 context render，不注入上下文；
2. ultra 插件在 `apply` 时调用 `imp.contexts.register`，固定：
   - `transport: 'ultra'`；
   - `id`、`position: 'before' | 'after'`、`order`；
   - `render` 回调；
3. 注册只是登记回调和匹配条件，**不生成上下文**；
4. `render` 是同步回调，imp 在以下时刻调用：
   - 该 track 的 session 首次启动（通常是首条入站消息，先懒创建 issue/session）；
   - session 恢复；
   - context 压缩后重注入；
5. `render(input)` 的 input 只有：
   - `app: { appId, name, templateId, libraryDir }`；
   - `track: { trackId, label, transport, issueId? }`；
   - `issueId`、`now`；
   - **不传入 discussionId、成员、role、responsibility**；
6. ultra 回调通过闭包读取本地 group store：
   - 用 `input.track.trackId` 找讨论组（同一 assistant 可在多个组，不能只用 appId）；
   - 用 `input.app.appId` 找自己；
   - 角色、职责、displayName、human 成员来自本地 roster；
   - 不能根据 template/assistant 类型猜组内角色；
7. `render` 返回 `ImpXmlNode[]`；imp 负责包装 `<imp_ultra_context_group>`、转义和注入。ultraimp 全量成员，sceneimp 过滤其他 sceneimp；
8. 完整成员名单必须在首次 `messages.send` 前刷新到本地 roster；render 内不能请求 Teamwork；
9. context 在 imp 中的位置：自定义 before 110 → persona 120 → protocol 130 → 自定义 after 140；`before/after` 是相对 persona/protocol，不是相对每条用户消息；
10. 不新增 context refresh API；不缓存渲染结果；不因成员变化刷新已启动 session；
11. session 启动时通过 imp 的 named context / plugin context message 机制注入；恢复和压缩后重注入；不重复注入历史里已有的同名 context。

### 影响的现有代码位置

- `packages/imp/contract`：`ImpCustomContextRegistration` / `ImpCustomContextInput`；
- `packages/imp/host`：`contexts.register`、`sectionsFor`、`ContextReinjector`、`deliver`；
- `docs/super-imp/06-group-context-and-role-protocol.md` §8.4；
- ultra 插件：`track.create` 只建 track，首条消息前刷新 roster，再调用 `imp.messages.send`。

## D12 · 关闭讨论组生成 `track.retire`（已确认）

### 背景

关闭讨论组原本只更新 `dsh_teamwork_discussion.status='closed'`，不生成事件。插件只轮询 Teamwork event，因此无法知道组已关闭，本地 group/track 映射会一直保留。

### 决策

1. `POST /ultra/discussions/:discussionId/close` 允许从 `pending` / `ready` / `active` 进入 `closed`；
2. 关闭时，在同一事务中为关闭时仍存在的**每个 assistant 成员**插入一条 `track.retire` 事件：
   - `receiver` = assistantId；`receiver_type='assistant'`；
   - `author` / `author_type` 为 NULL；
   - `content` = JSON 字符串 `{"reason":"group_closed"}`；
   - 事件 `id` 排在已有的 `track.create` 之后；
3. 只发给 assistant；human 成员没有 track，不发；
4. 不论 assistant 当前是 `pending` / `ready` / `active` / `failed` 都要发；`failed` 由插件按本地映射幂等处理；
5. 幂等：讨论组已经 `closed` 时，重复 close 返回当前 Discussion，不再生成 retire 事件；
6. 事件是通知清理，不是物理删除：
   - 不删除成员、事件、附件；
   - 不删除 imp 本地 track、主 issue 或 session 历史；
   - 插件收到后将本地 group 标记 closed/retired、停止路由，是否归档 imp 侧数据另行决定；
7. 插件若还没处理该组的 `track.create`，按事件 `id` 顺序先处理 create 再处理 retire；retire 的本地清理必须幂等；
8. 关闭接口的响应仍只返回 Discussion；的事件通过 `GET /ultra/events` 轮询，不随 close 响应返回。

### 影响的现有代码位置

- Teamwork store/API：`closeDiscussion` 事务、assistant 成员查询、event 插入；
- Teamwork contract/SDK：关闭接口语义说明；事件契约不变；
- Teamwork API：`track.retire` content 使用 `group_closed`；
- ultra 插件：处理 `track.retire`，标记 group closed/retired，停止消息路由；
- imp：不需要删除 track/issue 的 API；close 不涉及 imp contract；
- docs：`api/03`、`api/05`、`api/06`、`db/05`、`05-ultra-plugin`。

## D13 · 事件不冗余显示名，名字由成员列表解析（已确认）

### 背景

消息/事件接口只返回 `author`/`receiver` 身份键（assistantId 或 Teamwork accountId）。插件调用 `imp.messages.send` 需要 `author.displayName`，人类页面也需要显示发送者/接收者姓名。显示名是可变的展示数据，不应写进事件协议。

### 决策

1. `DiscussionEvent` 只保留身份键；**不新增 `authorName` / `receiverName` 列、响应字段或 `content` 字段**；
2. 显示名来自 `GET /ultra/discussions/:discussionId/members` 的 `DiscussionMember.displayName`（由 `assistant.name` 或 human 账号显示名派生）；
3. 客户端按 `accountId` 与事件 `author`/`receiver` 匹配；
4. ultra 插件优先用本地 roster 解析；首次会话前刷新成员列表；human 页面通过成员列表解析；
5. 不把姓名快照写入 DB；组消息只在 `active` 后产生，`active` 后成员冻结，关闭讨论组也不删除成员，因此消息中的成员仍可解析显示名；
6. 如果后续确实需要事件响应直接带名字，只能作为查询时派生的只读字段另行加，不写入表和 content，也不改变本决策的事件存储结构。

### 影响的现有代码位置

- Teamwork event API：不增加姓名字段；
- Teamwork SDK/客户端：按成员列表 `displayName` 做 ID→名字映射；
- ultra 插件：`imp.messages.send` 的 `author.displayName` 来自本地 roster / 成员列表；
- 人类页面：加载组员列表后渲染消息作者名；
- docs：`api/04`（`displayName`）、`api/05`（事件无名字）、`api/06`（content 无名字）。

## D14 · 分页边界：管理列表分页，事件流按 comment 轮询（已确认）

### 背景

“列表都分页”在讨论组里有两种不同需求：管理/展示列表是随机访问，适合 `pageNum/pageSize`；插件拉事件是有序增量消费，必须是 cursor。现有 comment 轮询已经使用 `sinceId/limit` + `nextSinceId/hasMore`。

### 决策

1. 新增/修改的管理列表统一使用 `{total,pageNum,pageSize,items}`：
   - `/projects/:projectId/members`
   - `/projects/:projectId/assistants`
   - `/ultra/assistants`
   - `/ultra/discussions`
   - `/ultra/discussions/:discussionId/members`
   - `/ultra/discussions/:discussionId/messages`
2. 事件流不是普通列表：`GET /ultra/events` 使用：
   - `sinceId`：可选，默认 0，只返回 `id > sinceId`；
   - `limit`：可选，默认 500，最大 2000；
   - 响应 `{items, nextSinceId, hasMore}`；
   - 空批 `nextSinceId` 返回请求值，不倒退；
   - **不使用** `pageNum/pageSize`，不使用 `afterId`/`nextAfterId`；
   - 协议与现有 `GET /issues/comments` 的 comment 轮询一致；
3. 插件本地保存一个账号级事件 `sinceId` cursor；整批处理成功后推进，任一事件失败则整批不推进、下次重取；没有 ACK 端点；
4. `limit` 达到上限时返回 `hasMore=true`，插件继续用 `nextSinceId` 拉取下一批；
5. 现有 `GET /attachments` 不是本期新增/修改的管理列表，保持原列表协议；
6. 新增/修改的接口中除本事件流外不得再引入其他分页例外。

### 影响的现有代码位置

- Teamwork API：`GET /ultra/events`；
- Teamwork SDK：事件查询类型和返回字段；
- ultra 插件：账号级本地 cursor 持久化、单流轮询 + 本地过滤；
- docs：`api/README`、`api/05`、`05-ultra-plugin`。

## D15 · 事件 cursor 加载时对齐（已确认）

### 背景

本地 `sinceId` 可能因为数据迁移、重建、事件清理或人为恢复而高于服务端当前最大 id。此时 `id > sinceId` 永远取不到新事件。comment 已有同类保护：`GET /issues/comments/cursor` 返回 `{maxId}`，插件加载时只在本地 cursor 高于云端 max 时下调。

### 决策

1. 新增 `GET /ultra/events/cursor`，不需要 assistant/discussion/eventType 过滤参数，范围与 `GET /ultra/events` 相同（当前账号的 assistant receiver 事件）；
2. 返回 `{maxId}`：账号级事件流最大 `id`；无事件返回 0；
3. 插件**每次加载、开始轮询前**，对账号级事件 cursor 做一次对齐：
   - 调用 `GET /ultra/events/cursor`；
   - 仅当 `localSinceId > serverMaxId` 时下调为 `serverMaxId`；
   - 不允许上调；本地 cursor 小于 max 时保持原值，避免跳过尚未拉取的事件；
   - 缺失 cursor 保持 0，重放历史并用 eventId 幂等；
   - 下调后立即持久化；接口失败只记录 warn，不阻塞启动；
4. 事件流只有一个账号级 cursor；控制事件和 message 事件不再分别对齐；
5. comment 的机制只针对 comment：`GET /issues/comments/cursor`；Teamwork issue 本身没有全局自增 id cursor/max endpoint，`issueId` 是业务 UUID；castboard 的 `issueRevision` 不是表 id 游标，不做同类对齐；
6. 事件 cursor 对齐不改变 `sinceId/nextSinceId/hasMore` 的轮询协议，也不引入 ACK。

### 影响的现有代码位置

- Teamwork server：`GET /ultra/events/cursor`；
- Teamwork SDK：`event.cursor()`；
- ultra 插件：加载时对齐本地 cursor，立即写盘；
- docs：`api/05`、`api/README`、`05-ultra-plugin`。

## D16 · 事件查询与 comment 同型：简单增量 + 本地 interest 过滤（已确认）

### 背景

`comment` 轮询不把本地 issueId 列表发给服务端：服务端只按自增 id 返回全局增量，客户端在 fetch 后用本地 interest set 过滤。讨论组事件先按同样方式做，后续再优化查询范围。

### 决策

1. `GET /ultra/events` 只做最简单增量：
   - 参数只有 `sinceId`、`limit`；
   - 不再传 `assistantId`、`discussionId`、`eventType`；
   - `limit` 默认 500、最大 2000；
   - 响应 `{items, nextSinceId, hasMore}`；
2. 服务端查询范围仅限**当前认证账号所属 assistant 为 receiver** 的事件（`receiver_type='assistant'`）；不返回 human receiver、不返回其他账号 assistant 的事件。这是权限边界；
3. 插件维护本地 interest set：
   - 本地 assistantId 及其 groups/tracks；
   - 用 `(receiver, discussionId)` 映射本地 member/track；
   - 只处理本地 track 存在的事件；
   - **不要冻结整个 fetch 批次的 interest set**：按 id 顺序逐条处理；`track.create` 会新增本地 group/track，同一批后续 message 必须用更新后的映射（comment 的 interest 不受 comment 行影响，这是两者差异）；
4. 控制事件和 message 事件共用一个账号级 `sinceId` cursor，不再分控制/分组查询；
5. `message` 事件只由 active 讨论组产生；ready 组没有 message 事件。插件本地不要用“当前本地 active=false”预过滤掉 ready 组的 message；否则第一条激活消息会因本地状态滞后而丢失。收到首条 message 时，在调用 `imp.messages.send` 前把本地 group 更新为 active，保证 session 首次注入看到 active 状态；
6. 本地无法映射 track/group 的事件跳过；不拿 `trackId` 做服务端查询参数，事件表不存 receiver track；
7. 这是 v1 的简单方案；后续可以再优化为按账号/assistant/discussion 过滤、批量 assistant 查询或服务端 join，当前不引入复杂查询；
8. comment 仍是全局增量；ultra 事件因隐私多一个当前账号 assistant receiver 范围，其余增量/本地过滤/cursor 对齐方式相同。

### 影响的现有代码位置

- Teamwork API：`GET /ultra/events` / `GET /ultra/events/cursor`；
- Teamwork SDK：`event.list({sinceId,limit})`、`event.cursor()`；
- ultra 插件：单事件流消费、本地 appId+trackId interest set、track 映射过滤；
- docs：`api/05`、`api/README`、`db/05`、`05-ultra-plugin`。
