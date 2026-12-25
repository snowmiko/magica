# 06 · 讨论组上下文与 ultraimp / sceneimp 协议

> 本文件只描述 **transport=ultra 的组 track** 上的上下文和 `imp_response` 目标规则。它不改变 imp 的人格/协议默认注入，也不改变 Lark track 的任何上下文。

## 1. 上下文作用域

讨论组上下文是 ultra 插件注册的一个名为 `group` 的自定义 context：

```ts
contexts.register({
  id: 'ultra-group',         // 全局 id 唯一；Lark 已占用 id:'group'，不能用同一个 id
  transport: 'ultra',        // 仅 ultra transport；只看 transport，不按 templates 过滤
  render(input) { ... }
})
```

- 只有当 `track.transport === 'ultra'` 且该 track 在本地组缓存中时渲染；
- 任何 app/template 都可以获得这个上下文（包括被复用的 Lark app）；
- 不使用 Lark 的 `transport=lark` 的 DM/群聊上下文；那些按 transport 匹配被排除；
- 上下文是**附加的**：imp 默认 persona/protocol 仍按 04 的规则注入，ultra 组上下文不重复人格、库、协议基础规则。

## 2. 谁在组里

- 组成员包括 assistant 和 human：assistant 有组内角色 `ultraimp` / `sceneimp`，人类有 Teamwork 用户账号 ID、`role='human'` 和 `responsibility`；人类没有 imp track 或 ready；
- 人类只能通过 ultra 插件提供的讨论组对话页面发送/查看消息；页面不属于 imp；
- ultraimp 拥有全部 assistant 和 human 视图，并负责协调所有助手；
- sceneimp 只看到 ultraimp、自己和 human 成员；**不能感知其他 sceneimp**；
- 人类页面可以列出全部讨论组消息；助手只能看到 receiver 为它的事件及注入上下文的部分。

## 3. 成员描述来源

超助手的组上下文需要“每个组员是干啥的”。来源：

1. `dsh_teamwork_discussion_member` 记录组内角色和 **`responsibility`（组内职责描述，所有成员必填）**；
2. `assistant.name`（API 可派生为 `displayName`）；
3. human 成员的 Teamwork 用户账号 ID/显示名、`role='human'` 和 `discussion_member.responsibility`（不是 assistant，没有 track/ready）。

项目级 `dsh_teamwork_project_member.summary` / `capabilities` 仍用于项目视图，但不作为组上下文职责来源；组内职责以 `discussion_member.responsibility` 为准。`domain` 不需要。

## 4. ultraimp 上下文（完整）

建议通过 custom context 渲染结构化 XML（名称可调整），示例：

```xml
<ultra_group context="ultraimp">
  <group id="..." name="登录超时排查组" project="24" status="active" />
  <self assistant-id="..." role="ultraimp" name="测1" />
  <responsibility>
    你是本讨论组的 ultraimp（组长）。你负责理解任务、拆分分工、向组员发消息和收纳结论。
    你的目标是让本组完成工作，而不是代替组员做所有细节。
  </responsibility>
  <members>
    <member assistant-id="..." role="ultraimp" name="测1" status="ready">
      <responsibility>负责统筹、验收与对齐</responsibility>
    </member>
    <member assistant-id="..." role="sceneimp" name="测2" status="ready">
      <responsibility>负责数据库/索引性能</responsibility>
    </member>
    <member assistant-id="..." role="sceneimp" name="测3" status="ready">
      <responsibility>负责接口兼容性</responsibility>
    </member>
  </members>
  <humans>
    <human user-id="u_123" role="human" name="张三">
      <responsibility>负责验收与业务确认</responsibility>
    </human>
  </humans>
  <attachment_whitelist>
    <target kind="assistant" id="..." />
    <target kind="assistant" id="..." />
    <target kind="human" id="u_123" />
  </attachment_whitelist>
  <protocol>
    <rule>只能通过 imp_response 的 at 指定本组成员 assistantId 或 human user-id；不要直呼未列出的目标。</rule>
    <rule>不要 at 自己；不要使用 all（v1）。无效目标会被插件拒绝，你会收到错误并应更正后重试。</rule>
    <rule>组内消息是异步的；发出后等待下一轮入站，不要假设对方已读或已完成。</rule>
    <rule>如当前消息来自 human，未指定 at 时默认回复该 human；向其他成员发消息时显式 at。</rule>
    <rule>附件只能发给 owner，或本上下文 attachment_whitelist 中列出的成员；没有 whitelist 时只允许 owner。</rule>
  </protocol>
</ultra_group>
```

要点：

- 必须包含**全部 assistant 成员**及其 assistantId（imp appId），以及**全部 human 成员**及其 user-id；所有成员都带 `responsibility`；
- 必须包含**自己**的 role/职责；
- 包含组 name/purpose/status/project；
- 每个 assistant 成员的 `dsh_teamwork_discussion_member.responsibility` 用于组内分工；
- `at` 的可选值由此列表给出（assistant assistantId 或 human user-id）；
- ultraimp 协调所有 assistant；这是它能看到完整名单的原因；
- `attachment_whitelist` 是附加权限集合：owner 由基础 protocol 单独允许；whitelist 不包含自己；ultraimp 为其他组 assistant + humans；sceneimp 只有超级助手 + humans；
- 不应包含其他无关 app 的 assistantId、私密库内容或平台 token；
- `trackId` 不进入组上下文；插件内部把当前讨论组的 `assistantId` 映射到成员表的 `track_id`。同一讨论组内一个 assistant 只有一个成员/组 track，因此由 `discussion_id + assistantId` 可以唯一解析。

## 5. sceneimp 上下文（受控）

```xml
<ultra_group context="sceneimp">
  <group id="..." name="登录超时排查组" project="24" status="active" />
  <self assistant-id="..." role="sceneimp" name="测2" />
  <leader assistant-id="..." role="ultraimp" name="测1" />
  <responsibility>
    你是本组的 sceneimp（领域场景助手）。通常向组长 ultraimp 反馈；
    人类直接 @ 你时，可以回复该人类；不要尝试联络或感知其他 sceneimp。
  </responsibility>
  <members>
    <member assistant-id="..." role="ultraimp" name="测1" ...>
      <responsibility>负责统筹、验收与对齐</responsibility>
    </member>
    <member assistant-id="..." role="sceneimp" name="测2">
      <responsibility>负责数据库/索引性能</responsibility>
    </member>
  </members>
  <humans>
    <human user-id="u_123" role="human" name="张三">
      <responsibility>负责验收与业务确认</responsibility>
    </human>
  </humans>
  <attachment_whitelist>
    <target kind="assistant" id="..." />
    <target kind="human" id="u_123" />
  </attachment_whitelist>
  <protocol>
    <rule>你只能向 ultraimp 或人类成员发送消息。</rule>
    <rule>当前消息来自 human 时，省略 at 默认回复该 human；来源是 ultraimp 时，省略 at 默认回复 ultraimp。</rule>
    <rule>看不到其他 sceneimp 的 assistantId/名称；不要猜测或尝试绕过。</rule>
    <rule>附件只能发给 owner，或本上下文 attachment_whitelist 中列出的成员（超级助手和 human）；没有 whitelist 时只允许 owner。</rule>
  </protocol>
</ultra_group>
```

要点：

- 包含组长名称/assistantId、自己的名称/职责，以及 human 成员的**名称/user-id/responsibility**；
- **不包含**其他 sceneimp 的 assistantId/名称；
- 可以发给 ultraimp 或 human，不能发给其他场景助手；插件按消息来源自动补默认 `at`；
- `attachment_whitelist` 只包含 ultraimp + humans；owner 由基础 protocol 单独允许；看不到其他 sceneimp；
- 不需要显示所有成员的 instance/平台细节；只给协作所需信息；
- 隐藏字段是 UX/信息最小化，**真正的强制在 deliverer + 服务端**；不能把“模型不知道 assistantId”当作安全保证。

## 6. `imp_response.at` 规则

| 发送者 | `at` 是否必填 | 允许值 | 未填/非法时 |
|---|---|---|---|
| **ultraimp** | 入向来自 human 时可省；否则必填 | 其他 assistant 的 assistantId，或 human userId | 报错，不产生 event；模型收到失败回执后重试 |
| **sceneimp** | 可省略 | 省略时：来源 human → 该 human；来源 ultraimp → ultraimp；填写时必须是 ultraimp 的 assistantId 或 human userId | 报错，不产生 event；模型重试 |

人类页面发送规则（不经过 `imp_response`）：

- 未 @ → 默认 ultraimp；
- @ assistant → 该 assistant（agent 目标）；
- @ human → 该 human（只写消息日志，不生成 assistant 可轮询事件）；
- @ 自己/未知 → 拒绝；不产生 assistant event。

v1 规则：

- 不允许 `at` 指向自己；
- 不允许 `at` 未知/非成员；
- sceneimp 不允许把其他 sceneimp 作为 `at`；ultraimp 可以指定任意 assistant/human；
- 不允许 `all`；`all` 可能作为后续版本功能（需另定 fan-out 语义、应答归属、上下文长度等）；
- assistant 的 `at` 是 assistantId（imp appId）或 human userId 字符串，不需要 `@` 前缀；
- 人类页面的目标由页面解析、服务端校验；
- group 必须 `ready`/`active`；`pending` 阶段任何组消息都拒绝；
- ultra 插件拒绝的调用返回明确的 `Send failed: invalid-target ...`，由 `imp_response` 工具回执；不应静默丢弃或自动改目标；
- 服务端在创建 message event 时复核发送者、目标、角色和 human 成员关系，不能只信插件或页面。

## 7. 角色职责的提示词边界

- **ultraimp**：负责理解目标、拆分、向适当组员或人类发消息、收集反馈、做最终判断/汇总；可感知全部助手与人类并负责协调；应避免把同一任务同时发给多人造成重复工作（提示词层面）；
- **sceneimp**：负责自己被分配的领域任务；可向 ultraimp 或人类反馈；不感知其他 sceneimp，不直接指挥其他组员，不直接发起组外发送；
- 人类页面可查看讨论组消息、发送消息；人类 ID 进入所有助手上下文；
- 角色是成员属性，提示词里的“你是 ultraimp/sceneimp”来自成员记录，不是 app template 固定；同一 assistant 加入另一个组时由新组上下文重新确定角色；
- 助手原有的系统提示词/人格不会因为组角色被重写；组上下文提供的是**本组职责和协作边界**；
- 如果用户希望不同的“超级助手人格/知识库”，应在 app/profile 层配置；组角色不负责加载库。

## 8. 上下文动态性和刷新

### 8.1 渲染时机

- 组上下文 provider 每次 collect 都必须重新读取当前本地组缓存（discussionId、assistantId/human 成员、status、role；trackId 只在插件内部路由使用，不渲染进上下文）；**不要缓存渲染结果**；
- 上下文在 session 启动/恢复/压缩时重注入；所有组 track session 都在所有 assistant 成员 ready 后才首次启动；
- 某个 assistant 首次收到该组消息、触发其组内 session 启动时，插件应先通过 `GET /ultra/discussions/:discussionId/members` 分页拉全成员刷新本地 roster，并把本地 group 标为 active，再调用 `imp.messages.send`；context provider 读取刷新后的本地缓存，不同 assistant 的首次会话按各自首次收消息时间启动；
- `track.create` 只带该 assistant 自己的 `groupName/role/responsibility`，不携带完整组员名单；完整职责以首条消息前刷新的成员列表为准；
- 组上下文不能替代消息；群聊消息仍走 `discussion_event` 事件日志和插件 cursor 轮询。

### 8.2 组状态变化

- `track.create` 成员 ready、group ready、assistant/human 成员集合变化（在未 active 前）都会改变可用 roster/目标列表；
- 这些变化发生在任何组会话启动之前；每个 assistant 的首次注入在其首条组消息激活时读取最新名单；
- group `active` 后 assistant/human 成员冻结，v1 不存在 active 后成员变化；
- 因此不需要 context refresh API；provider 不缓存即可。

### 8.3 注入时机

- 现有 imp 在 session 启动、恢复、压缩时注入/重注入；不新增刷新入口；
- 组上下文始终在成员最终确定后首次注入，因此无需针对在线会话做增量刷新；
- 实现时每次渲染都必须从 provider 实时读取组状态，不能缓存快照。

### 8.4 `imp.contexts` 的实际注册形态

ultra 插件在 `apply` 时注册一个 transport=`ultra` 的自定义上下文；**注册时只固定 `render` 回调和匹配条件**，不生成内容：

```ts
imp.contexts.register({
  id: 'ultra-group',
  transport: 'ultra',
  position: 'after',
  order: 100,
  render(input) {
    // input.app: appId/name/templateId/libraryDir
    // input.track: trackId/label/transport/issueId?
    const group = localGroupStore.findByTrackId(input.track.trackId)
    if (group === undefined) return undefined
    const self = group.members.find(m => m.memberKind === 'assistant' && m.accountId === input.app.appId)
    if (self === undefined) return undefined
    return buildGroupContextNodes(group, self, input)
  },
})
```

要点：

- `imp` 只提供 `app`、`track`、`issueId`、`now`，不提供讨论组、成员或角色数据；
- `render` 通过闭包读取 ultra 插件的本地 group store；本地 store 以 `trackId` 关联讨论组，同一 assistant 可以在多个组，不能只用 appId；
- 组员名单、组内 `role`、`responsibility`、human 成员都来自本地 roster 缓存，不用 template/assistant 类型猜角色；
- `input.app` 提供 assistant 身份/模板信息，`self.role` 决定上下文形状和可见性：ultraimp 全量，sceneimp 过滤其他 sceneimp；
- `render` 是同步纯读取，不能在回调里请求 Teamwork；首条消息前必须刷新并写入本地 roster；
- 回调每次在 session 启动/恢复/压缩渲染时调用，结果不缓存；返回 `undefined`/空数组表示不注入；
- imp 负责用 `<imp_ultra_context_group>` 包装、转义并注入，插件只返回 `ImpXmlNode[]`。

## 9. 上下文与 `at` 的关系

- ultraimp 的上文 `<members assistant-id=...>` 与 `<humans user-id=...>` 是 assistant/human `at` 值的来源；
- sceneimp 只看到 leader、自己和 human 成员；自动补/校验由插件完成；
- 如果助手直接收到 human 消息，默认回复该 human；如果 source 超助手，默认回复超助手；
- 如果成员变更（未 active），变更发生在首个组会话启动前；首次上下文和 `at` 校验读取最新成员，active 后冻结；
- 如果 group 尚未 ready，不应提供可发送的目标（或标注 pending）；此时消息被拒绝；
- 插件不应该把其他 sceneimp 的 assistantId/名称注入 sceneimp 上下文以“方便 @all”；这是明确禁止的。

## 10. 测试点

建议至少覆盖：

1. ultraimp context 包含所有 assistant 成员 assistantId/role/responsibility 和全部 human 的 user-id/名称/responsibility；
2. sceneimp context 不包含其他 sceneimp 的 assistantId/名称，只包含 leader、自己、human；
3. 复用的 Lark app：persona、protocol 仍是该助手/模板的默认；ultra 组 context 是 transport 级；Lark 群聊上下文不出现；
4. ultraimp 缺 `at` 且来源非 human → 失败；`at` 非成员/自己/`all` → 失败；来源 human 时缺 `at` → 回复 human；
5. sceneimp 缺 `at` → 按来源填 human/ultraimp；`at` 其他 sceneimp → 失败；
6. pending 阶段发送 → 拒绝；
7. 成员变动后（未 active）、首次会话启动时上下文包含最新 assistantId/human 列表及各自 responsibility；无需刷新已启动会话；
8. 服务器端校验与插件校验一致；
9. 重复 event 不产生重复主 issue 评论；
10. active 后 assistant/human 成员集合冻结，拒绝增删；
11. human 页面无 @ → ultraimp；@ assistant → 目标事件；@ human → 消息日志、无 assistant 可轮询事件；
12. human 直接 @ sceneimp → sceneimp 默认回复 human；human @ 其他 sceneimp 时该 sceneimp 不会感知其他场景助手；
13. ultraimp 的 attachment_whitelist 覆盖所有其他组 assistant + humans；sceneimp 只有 ultraimp + humans；任何 sceneimp 的 whitelist 不包含其他 sceneimp；owner 不在 whitelist 但始终允许；
14. Lark 的 attachment_whitelist 使用 allowlist；allowlist 为空时没有 whitelist、只允许 owner。

## 11. 开放问题

1. 是否允许 super 发 `all`？v1 暂不允许。
2. sceneimp 是否允许把某条消息同时抄送其他 sceneimp（例如“抄送”语义）？v1 不允许直接发其他 sceneimp；如需，由 ultraimp 转发。
3. 人类页面的人类间消息只展示，不做专门通知；是否需要未读提醒/通知属于后续 UI 问题。
4. 是否需要在上下文中显示每个成员的在线状态/实例？建议只显示组内状态，不展示实例细节。
