# 09 · 模板插件能力：助手级与 transport 级

## 1. 直接回答

一个模板插件同时注册了**助手库**、**custom distill channel**、**persona 扩展/自定义上下文**时，不能把它们都当“平台上下文”一刀切掉，也不能把它们都当“通道协议”跟着 transport 走。

正确的边界是：

| 插件产物 | 归属 | 同一 app 换 transport 后 | 是否需要改 |
|---|---|---|---|
| 助手库、persona、skills、template `channels` 初始文件 | **助手级 / identity** | 保留；同一助手继续使用同一库 | 不改 |
| custom distill channel：`targets`、`guidance`、`summary`、`templates`、`renderContext`、`renderProtocol`、`toolHint` | **助手级 / library** | 保留；curator 仍可蒸馏、`imp_note` 仍可写、库说明仍注入 | 不改 |
| persona channel summary / `personaBlocks` | **助手级 / identity** | 保留 | 不改 |
| 压缩后的 remembered 上下文 | **助手级（imp 内部生成，按 track 存储）** | 保留该 track 自己的记忆 | 不改 |
| 自定义 context：Lark DM/群聊、ultra 组上下文等 | **transport 级** | 由 track.transport 决定注入哪套 | 注册时按 transport 匹配 |
| 入站/出站消息、附件、平台绑定、allowlist、chat 绑定、轮询 | **transport 级** | ultra track 走 ultra transport | 已有设计 |

**一句话：库、默认 persona/protocol、persona blocks、remembered 都跟随助手；`contexts.register` 的自定义 context 和消息收发只由 transport 持有。** 这里没有 `assistant` / `transport` 两种 context scope；通用 custom context 一律是 transport 级。

> 之前讨论过的 `scope` 字段已删除。  
> custom distill channel 的 `summary`、persona blocks、`renderProtocol`、curator 规则等从来不需要 `scope`；它们按 template label 选择，始终跟随助手。  
> `contexts.register` 不再用于“助手级通用 context”；如果未来确有这种需求，应单独设计 API。

## 2. 现有代码现状

当前 imp 已有明确的注册面：

- template 插件发布 `ImpTemplateDraft`：
  - `label`、`persona`、`description`；
  - `channels`（库的初始文件/目录模板）；
  - 见 `packages/imp/host/src/templates/schema.ts`、`packages/imp/lark/src/imp/template.ts`。
- template 插件可以注册 `ImpDistillChannel`：
  - `labels` 是 **template labels**（如 `lark`），不是 transport；
  - `targets` 是库内路径；`summary` 是给模型的库摘要；
  - `guidance`、`templates`、`renderContext`、`renderProtocol`、`toolHint`；
  - 见 `packages/imp/contract/src/index.ts`、`packages/imp/host/src/channels/registry.ts`。
- persona 扩展块 `ImpPersonaBlock`：
  - 通过 `labels` 选择 template label；
  - 见 `channels/registry.ts`。
- 自定义上下文 `ImpCustomContextRegistration`：
  - 当前代码有 `templates?: string[]`，按 app.templateId 过滤；D4 决定移除该过滤，改成必填 `transport`；
  - `render` 返回 context XML 节点；
  - 当前实际使用方是 Lark 的 `dm` / `group`；
  - 见 `packages/imp/lark/src/imp/context.ts`、`packages/imp/host/src/context/registry.ts`。
- 现有使用方：
  - Lark 注册 `dm`/`group` context，这是**平台环境**；
  - Lark 没有注册 custom distill channel；
  - 规划的 ultra 插件将是第二个使用方（组上下文）；
  - 目前没有其他插件使用这个 registry。

因此现状中：

- 库、distill channel、persona block 已经天然按 **template label** 归属；
- custom context 现在只用于平台/通道环境；
- 新 transport 需要把“身份/库/默认 protocol”与“transport 级 custom context、消息收发”明确分开。

## 3. 归属定义

### 3.1 助手级

适用于一个 assistant app 的所有 track，不论 track 的 transport：

- 助手库、persona、skills、记忆；
- template 的 `channels` 初始文件；
- custom distill channels 的所有字段与回调；
- persona channel summary / `personaBlocks`；
- remembered 上下文；
- `imp_note` 的库通道权限（仍按 template label）；
- curator 使用该 app 的所有 custom channels（仍按 template label）；
- 默认 imp protocol 及其库级 protocol 扩展。

这些不因 track 是 `lark` 还是 `ultra` 而改变。一个 Lark app 进 ultra 组时，它的库、蒸馏渠道、curator 和默认 protocol 仍然工作；这正是“复用已有助手”的核心。

### 3.2 transport 级

适用于一个具体通道 transport：

- 平台/通道的自定义 context（Lark 的 `dm` / `group`、ultra 组 context）；
- 消息入站/出站、deliverer、附件下载/发送；
- `attachment_whitelist`：由 transport 自己的 custom context 注入；base protocol 始终允许 owner，白名单只是额外允许集合；
  - Lark：复用 app 现有 allowlist（owner 独立保留）；
  - ultra：组上下文注入符合可见性的组员/超级助手；sceneimp 不包含其他 sceneimp；
  - 不设置 whitelist 时默认只允许 owner；每个模板插件可自行决定自己的 whitelist；
- 平台账号、allowlist、chat 绑定、轮询。

**默认 persona/protocol 不属于 transport**。ultra 组的协作规则通过 `contexts.register` 注册的 <imp_ultra_context_group> 注入，而不是替换 protocol。

### 3.3 自定义 context 只归 transport

一个自定义 context 的归属由它的 `transport` 字段决定：

- Lark 的 `dm`/`group`：显式 `transport:'lark'`；
- ultra 的组 context：显式 `transport:'ultra'`；
- 每个插件显式指定唯一 transport；host 不再从 template label 推导或回退；
- 不存在“同时适用于所有 transport 的通用 custom context”。

同一个模板插件可以同时拥有助手级产物（库、persona blocks）和 transport 级产物（custom context）；分类看注册的 API，而不是按插件来源猜。

## 4. 自定义 context 的接口

```ts
interface ImpCustomContextRegistration {
  id: string
  position?: 'before' | 'after'
  order?: number
  name?: string
  transport: string // 必填；插件显式指定自己的 transport
  render(input: ImpContextInput): readonly ImpXmlNode[] | undefined
}
```

`ImpContextInput` 增加：

```ts
track: { trackId; label; issueId?; transport }
```

渲染规则：

1. 仅当 `track.transport === registration.transport` 时渲染；
2. 不按 app.templateId 过滤，也不从 template label 推导；
3. 包装/命名空间使用该 transport；
4. Lark 的 dm/group context 注册 `transport:'lark'`；
5. ultra 插件注册的组 context 注册 `transport:'ultra'`；
6. 本 registry 不提供助手级 custom context；助手级内容走 persona/channel/personaBlocks/remembered。

> `templates` 字段已从这个 registry 移除。若某个 transport 内的 context 需要按 app 模板区分，在 `render(input)` 中检查 `input.app.templateId`。
>
> **context id 是全局唯一的。** Lark 已注册 `id:'group'`；ultra 插件应使用不同 id（例如 `id:'ultra-group'`），否则会触发 `context-overridden`。当前不改 id 的覆盖语义。

## 5. 库/蒸馏通道是否要加 transport？

**不加。** 理由：

- `ImpDistillChannel.labels` 是 template labels；它描述“哪个助手模板拥有这个库”，不是“通过哪个平台聊天”；
- `ImpChannelContext` 只有 app，没有 track/transport。它的回调天然是库级/助手级；如果让它感知 transport，会把库的格式说明和某平台的运行环境混在一起；
- curator 按 template label 选渠道（`packages/imp/host/src/curator/service.ts`），不按 track；它处理的是库，而不是聊天；
- `imp_note` 按 app 的 template label 允许渠道（`packages/imp/host/src/assembly.ts`）；这应继续保持。

因此：

- 模板插件注册的蒸馏渠道在 ultra track 里仍然存在；
- ultra 会话的蒸馏、`imp_note`、curator 仍写同一个助手库；
- 这是“同一个助手、多种通道”的预期行为；
- 如果用户希望 Lark 与 ultra 组拥有不同知识库，应该创建不同的 app/profile，而不是切掉当前 app 的库。

### 5.1 `renderProtocol` / `renderContext` 的归属

它们属于 **助手级**：

- `renderProtocol` 用于向模型说明如何使用该库/库的协议；
- `renderContext` 用于 curator 蒸馏时的库格式说明；
- 两者都不应携带“当前平台聊天环境”的事实；平台环境请注册为 transport 级 custom context；
- 实现时，protocol 本身（包括 `protocolExtras`）都用 **templateLabel**，不用 transport label。
  - 即：`<imp_lark_protocol>` + 来自该 app 的 template label 的库协议扩展。
  - transport 只通过自定义 context 注入平台环境/组规则；例如 ultra 组的 `<imp_ultra_context_group>`（`transport:'ultra'`）。
  - 这样默认 protocol 和库级协议扩展不会因为换 transport 而消失/改名，也不会让 Lark 的平台环境 context 漏进来。
- persona 的 channel summary、persona blocks 同理，用 **templateLabel** 选择。

> 如果未来确实出现“某个 transport 专有的库协议扩展”，应新增一个显式的通道级扩展/能力，不要往库级 `renderProtocol` 里塞平台环境。v1 不需要为这个假设增加复杂度。

### 5.2 自定义 channel 的各个字段注入到哪里（当前实现）

不是整个“知识库/channel”都注入 persona。当前 imp 的注入位置是分字段的：

| channel 字段 | 注入位置 | 谁渲染/注入 | 说明 |
|---|---|---|---|
| `summary`（`hint` + `entries`） | **persona 的 extension 区**，`<channel name path hint>` | imp host：`channels.summariesFor` → `buildPersonaXml` | 只是索引/摘要，不是知识正文；entries ≤8，persona extension 总预算 200 字 |
| `templates` | **app 的库文件**（创建时从 scaffold 复制） | app 创建/库初始化 | 不是上下文；模型需要时读文件 |
| `targets` | curator 写入目录 / `imp_note` 目标语义 | curator / imp host | 不直接注入到 persona |
| `guidance` | curator 的 `<channel_guidance>` | imp curator | 只指导蒸馏；不是主会话 persona |
| `renderContext` | curator 的 extra blocks | imp curator（`curator/service.ts`） | 每轮蒸馏的库格式/环境说明；不在主会话 |
| `renderProtocol` | protocol 的 extraBlocks，追加在 `</relay>` 后 | imp host：`channels.protocolExtras` → `buildProtocolXml` | 主会话中属于 protocol，不是 persona |
| `toolHint` | `imp_note` 工具描述 | imp host：`channelLines()` | 不是模型上下文块，只是工具说明 |
| `ImpPersonaBlock` | persona extension 区 | imp host：`channels.blocksFor` → `buildPersonaXml` | 插件可自定义 persona 扩展块；同样受 200 字预算约束 |
| 自定义 context 注册 | 主会话的 `<imp_..._context_...>` | imp host：`ContextRegistry` | 与 custom distill channel 是两套注册；如 Lark 的 dm/group |
| 库内文件正文 | **不会自动整库注入** | 模型按需读 / curator 处理 | 需要摘要或索引时由 summary/persona block/renderProtocol 描述 |

关键结论：

- 你所说的“自定义 channel 库”的**摘要/索引**注入 persona（`summary` → `<channel>`），这部分确实是注册到 **persona 渲染的扩展区**；
- 但知识库正文不会全部进入 persona；模型通过 tool 读库，curator 通过 `guidance`/`renderContext` 维护库；
- `renderProtocol` 注入 protocol，`renderContext` 注入 curator，`toolHint` 注入工具描述；
- 所有这些都是 **imp host 根据插件注册的数据生成**，插件只负责注册；不是 app 创建时的回调，也不是插件自己直接往 session 塞；
- 重启后行为不变：插件重新 apply/register，imp 重新执行 `sectionsFor`/curator，按当前 app/track 重新渲染。

### 5.3 超助手给已有 appId 新建 track 时

在采用 `track.transport` 的设计后，ultra 插件给某个已有 appId（例如一个 Lark app）新建讨论组 track：

```ts
imp.tracks.createTrack(appId, {
  label: group.name,
  transport: 'ultra',
})
```

会发生：

1. 这个 track 仍然绑定同一个 app / 同一个 templateId，不会复制 app，也不会换模板；
2. app 的模板插件如果已在当前实例 `apply` 并注册了 `distillChannels` / `personaBlocks`，那么这些注册仍然存在；
3. 当该 track 的首次会话启动（或恢复、压缩重注入）时，imp 的 `sectionsFor` 仍按 app.templateId 选出这个 app 的 custom channels：
   - `summary` → persona extension；
   - `personaBlocks` → persona extension；
   - `renderProtocol` → protocol extraBlocks；
   - 库文件、curator、`imp_note` 仍指向同一个助手库；
4. track.transport=ultra 只改变**消息收发/transport 级 custom context**：
   - Lark 的 dm/group context 不注入；
   - ultra 组 context 注入；
   - persona/protocol 仍是助手/模板的默认内容；
5. `createTrack` 本身不注入任何上下文；要等该 track 实际启动会话（通常是首条消息/恢复会话）才会组装 persona/protocol/context；
6. 如果该 app 的模板插件没有加载（或没有注册这些 custom channel），appId 仍存在，但对应的 channel summary/库规则不会自动出现；`apps.json` 的 `plugin` 字段不是恢复注册的机制。

因此，**“超助手给已有 appId 建一个 transport=ultra 的 track，原 app 的自定义 channel 库仍然生效”是正确的，前提是**：

- 该 app 的模板插件在当前实例已加载并完成注册；
- 你确认库级内容与 transport 级 custom context 保持分离（见 4、5.1、5.2）；
- 使用新的 imp transport/track 接口（当前生产代码的 `createTrack` 还没有 transport 参数，这是本设计的 imp-host 改造项）。

## 6. 一个模板插件的完整行为示例

假设插件 `@example/dsh-magica-imp-notes`：

- 发布 template `notes-assistant`（label=`lark` 或 `notes`）；
- 注册 custom distill channel `notes`，`labels=['notes-assistant']`，target=`notes/`，并注册 `renderProtocol` 与 `renderContext`；
- notes 库的说明、索引、使用方式通过 channel `summary` / `renderProtocol` / persona block 提供；不会再注册一个 assistant 级 custom context；
- 注册 platform context：transport 级，说明当前平台/聊天环境（如适用）；
- 还可能注册 persona block。

当对应 app 被复用到 ultra 讨论组：

- 助手库、notes 文件、notes channel、persona summary、`imp_note`、curator：**都保留**；
- notes 的 `renderProtocol`/`renderContext`：**保留**（库级），protocol 根仍是助手/模板的 label；
- notes 库摘要/索引：**保留**（channel summary / persona block / protocol）；
- platform context：**不注入 ultra**（其注册的 transport 不是 ultra）；
- ultra 组 context：由 ultra 插件注入；
- `imp_response`：走 ultra deliverer，不走 notes 插件自己的平台 deliverer。

如果插件作者希望 notes 库只在某个 transport 使用，那应通过不同的 app/profile 解决，或在未来引入显式库级 transport 策略；v1 不这样做。

## 7. Lark 的现有行为

Lark 现有的两个 context：

```ts
contexts.register({
  id: 'dm' | 'group',
  name: larkContextSection(...),
  transport: 'lark',
  render: ...
})
```

在新规则下：

- Lark 插件显式传 `transport:'lark'`，并移除原来的 `templates` 选项；
- 所以在 Lark track 上照常渲染；
- 在 Lark app 的 ultra track 上（transport=ultra）不渲染；
- Lark 代码需要做这个小适配；语义不变。

## 8. 兼容与迁移

1. 迁移后的规则：每个 custom context 必须显式 `transport`，且不再有 `templates` 过滤；
2. Lark 插件改为注册 `transport:'lark'`，并移除 context 的 `templates` 参数；track 创建也显式传 `transport:'lark'`；
3. 库/蒸馏/persona block/remembered 不变，不需要为它们迁移；
4. 其它使用 `contexts.register` 的插件必须改为显式传唯一 transport；否则注册无效；
5. 如果某个插件原本通过 `contexts.register` 注入“助手级库事实”，应改为 persona block 或 channel summary/协议扩展；`contexts.register` 不再承载助手级 context。

## 9. 对 ultra 讨论组的影响

- 超助手和场景助手若都是 Lark app，它们的库、蒸馏渠道、库协议扩展、persona 都在；
- 它们各自看到不同的组 context（ultraimp 完整、sceneimp 受限）；
- 它们不会看到 Lark 的 DM/群聊 context；
- 它们的 `imp_note` 仍按 template label 使用自定义渠道；
- 它们的 curator 仍可蒸馏到同一个库；
- 这意味着 ultra 组与 Lark 原生通道共享助手知识。若需要隔离，使用不同 app/profile；
- 这对“复用已有助手”是必要的；如果为了 transport 隔离库，已有助手的知识会在组里“失忆”，反而违背复用目标。

## 10. 测试点

1. 存在 custom distill channel 的 app 在 ultra track：
   - `imp_note` 允许该 channel；
   - curator 选到该 channel；
   - persona summary/blocks 仍存在；
   - 主 issue 仍是 source=im。
2. Lark custom context `transport:'lark'`：
   - Lark DM/group 不在 ultra track；
   - 在 Lark track 正常。
3. custom context `transport:'ultra'`：
   - 只在 ultra track；
   - 不要求 app template 是 ultra（Lark app 也可以用）。
4. custom context transport 不匹配：
   - 不渲染、不回退；
   - 缺少 transport 的注册无效。
5. custom channel 的 `renderProtocol`：
   - ultra track 仍包含；
   - protocol 根仍是助手/模板的 label。
6. 旧 context 代码（无 transport）不再被接受；需迁移为显式 transport；助手级 channel/persona/remembered 仍按 template label。
7. library/distill 不因为 transport 切换而清空或重定位。

## 11. 仍未决定的问题

- 是否需要“组级/通道级知识隔离”：如果需要，产品上应新增显式的组级知识绑定或独立 app/profile，而不是偷偷按 transport 过滤库；
- 是否要支持“transport 专有的库协议扩展”：当前建议由 transport 级 custom context 承担，不扩展 `ImpDistillChannel`；
- 如果未来确有“助手级、跨 transport 的通用 custom context”需求：应新增独立 API，不在当前 transport context registry 上加 scope 或 templates；
- 如果第三方模板插件原本把库级说明塞进 `contexts.register`，它在 ultra 组中不会再出现；应迁移到 persona/channel 链路；
- 人类入口由 ultra 插件/Teamwork 负责，与 context 归属无关；人类不是 imp app，不进入这个 registry。

## 12. 一句话总结

**模板插件的助手库和蒸馏通道是“助手的知识”，永远跟着 app 走；transport 只持有自己的自定义 context 和消息收发。** 这样既不会让可复用的助手失忆，也不会让 Lark 的群聊语义漏进 ultra 组。
