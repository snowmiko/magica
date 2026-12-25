# 04 · imp-host：transport、track provisioning 与上下文注入

> 这是本设计中最重要的一层改造。目标不是“给 ultra 开个后门”，而是把 imp 现有的**身份/通道**耦合拆开；Lark 的单聊/群聊行为保持不变，但为显式声明 transport，Lark 插件允许做 `transport:'lark'` 的接口适配。  
> 已确认的逐项决策记录见 [decisions](decisions.md)（D1：track.transport；D2：SessionRoute 拆分；D3：Delivery/capability transport 路由；D4：transport-only custom context；D5：ensureIssue 内部私有、成员 ready 只看 track；D6：track 幂等由 ultra 插件本地 JSON 负责；D7：不需要 context refresh；D8：实例/应用身份与项目级职责字段；D9：ultra 群消息附件；D10：人类成员与讨论组页面；D11：context 注册/渲染/注入；D12：close 生成 track.retire；D13：事件不冗余显示名；D14：管理列表分页与事件流 comment 轮询；D15：事件 cursor 加载时对齐；D16：事件简单增量 + 本地 interest 过滤）。

## 1. 现状：为什么直接 `createTrack` 不足以复用已有助手

当前 imp 的模型是：

- `ImpApp.templateId` → `ImpTemplate.label`（例如 `lark`）；
- `SessionRegistry.rebuild()` 用 `templates.get(app.templateId)?.label` 得出 session route 的 `label`（`packages/imp/host/src/sessions/registry.ts`）；
- `imp_response` 的 deliverer 用这个 label 路由（`messages/router.ts` / `session.route.label`）；
- 自定义 context 按 `app.templateId` 过滤，并且用同一个 label 命名（`context/registry.ts`、`assembly.ts#sectionsFor`）；
- `ImpTrack` 的 `label` 是**显示名**（如 Lark 群名/单聊对象名），不是 transport；
- `tracks.createTrack(appId,{label})` 只创建 track；主 issue 的创建在 `messages.send` 的 `ensureIssue` 中懒完成，`ensureIssue` 不是 contract 方法。

所以，直接用 Lark app 调 `createTrack` 会出现：

1. 新 track 的 session route 仍然是 `lark`；
2. `imp_response` 会交给 Lark deliverer；但该 track 不在 `lark-sessions.json` 中，找不到 chat → 投递失败；
3. Lark 的 `registerLarkContexts` 仍按 `app.templateId` 被考虑；`chatOfTrack` 找不到该 track，所以群聊 context 刚好不出现，但这是因为“没有 chat”，不是可依赖的隔离设计；
4. Lark 的 track 显示名/轮询/会话绑定都与真实 chat 绑定；同一个 app 的 Lark 原生 track 与这个“非 Lark” track 无法在现有 route 模型中共存；
5. 因此“给 Lark app 创建 track”不能单独靠某几个字段关掉上下文；真正需要分离的是 **transport 和 template label**。

## 2. 新抽象

### 2.1 四层

| 概念 | 本设计中的含义 | 存储 |
|---|---|---|
| **profile / identity** | assistant 身份、助手库、persona、skills、模板 | `ImpApp` + `templateId` |
| **template label** | 助手身份/模板命名空间，如 `lark` / `ultra` | `ImpTemplate.label` |
| **transport** | 这次对话的消息入站/出站通道，如 `lark` / `ultra`；助手库和默认 persona/protocol 不属于它 | **新增** `ImpTrack.transport` |
| **display label** | 用户可读的通道名，如群名/对象名 | `ImpTrack.label`（沿用） |

`transport` 由调用插件显式指定，且是该插件的唯一 transport。**新 track 不再从 template label 推导 transport**；只有旧的持久化 track 缺字段时，读取阶段仍按 template label 兼容。Lark 插件会显式传 `transport:'lark'`。

```ts
// imp contract（草案）
tracks.createTrack(appId, {
  label: string;                  // 显示名，已有
  transport: string;              // 必填；如 'lark' / 'ultra'
}): { trackId: string };
```

- `createTrack` 只创建 track，不创建 issue，不启动 session；
- **`ensureIssue` 保持内部私有**（D5），不进入 contract；主 issue 在第一条入站消息时由 `messages.send` 内部懒创建；
- ultra 插件创建组成员 track 后直接报 ready；只报 trackId，不保存 issueId；
- **不要**给 `createTrack` 增加 `createIssue: boolean` 之类的分支，保持“轨道创建”和“主 issue 保证”两个内部分层；
- **`transport` 创建后不可变**：不存在修改 transport 的 API；`relabel` 只能改显示名；需要换通道必须新建 track。完整决策见 [decisions](decisions.md) 的 D1。

### 2.2 兼容规则

1. 旧 `imp-tracks.json` 没有 `transport` 字段 → 读取阶段按 `template.label` 兼容解析；
2. 新 track 必须显式给 `transport`；不从 template label 推导；
3. `onResponse` / `onDownload` / `setCapabilities` 注册 key 总是显式 transport；Lark 注册 `lark`；
4. custom context 注册必须显式给 transport，已删除 `templates` 过滤；旧代码的 context 注册需更新，Lark 已在适配范围内；
5. 同一 app 可以有多个 track，每个 track 各自有 transport、主 issue、会话、上下文；
6. 旧 track 缺失字段的兼容只用于读取，不写回；新数据必须显式。

### 2.3 幂等创建：属于 ultra 插件，不属于 imp

imp 不理解 Teamwork group、讨论组事件或“同一个外部会话”的业务身份，因此 **不为 createTrack 增加 externalKey / 去重逻辑**；`createTrack` 每次调用都新建 track。

重复 track 的处理放在 ultra 插件：

- `groups.json` 保存 `groupId + assistantId → trackId` 映射；
- `track.create` 处理前先查本地映射；已有 trackId 就复用并报 ready；
- 映射由 ultra 插件原子写入；Teamwork 成员表只回写 trackId；
- 事件重放、cursor 丢失、插件重启后（本地 JSON 已写入）都不会重复创建；
- createTrack 已成功、本地 JSON 尚未写入时的崩溃窗口不考虑；v1 不增加 externalKey 或其他 imp 幂等键。

详见 [05-ultra-plugin-and-event-bus](05-ultra-plugin-and-event-bus.md) 本地 JSON 与 track.create 处理。

## 3. Session route 与 persona/protocol 分离

`SessionRoute` 目前只有一个 `label`。**D2 已确认：拆成 `templateLabel` / `transport`，并移除旧的 `label`（不保留 alias）**：

```ts
interface SessionRoute {
  sessionId: string
  appId: string
  trackId: string
  issueId: string
  templateLabel: string // template.label；助手身份/默认 persona/protocol
  transport: string     // track.transport（旧数据缺字段时读取回退 templateLabel）；消息通道
}
```

`ImpRoute`（传给 message deliverer 的 route）同样改成显式的 `templateLabel` + `transport`，不再用 `label` 猜测语义。完整决策见 [decisions](decisions.md) 的 D2。

### 3.1 各部分用哪个 label

| 部分 | 使用 | 原因 |
|---|---|---|
| persona 根元素/自定义 persona 库（`imp_<label>_persona`） | `templateLabel` | 这是“我是谁”；复用 Lark app 时保持其人格/身份 |
| persona 的库、模板、skills、自定义 distill channels、persona blocks/summaries | `templateLabel`（app.templateId） | 库属于助手身份，不属于某次传输 |
| custom distill channel 的 `renderProtocol`/`renderContext`（库级协议扩展） | `templateLabel` | 它描述“如何使用这个库”，应跟随助手；平台环境由 context 承担（见 09） |
| protocol 根（`imp_<label>_protocol`） | `templateLabel` | 默认 protocol 属于助手/imp；transport 只通过自定义 context 注入平台约定，不改助手的默认 protocol |
| outbound delivery | `transport` | ultra 组必须交给 ultra deliverer，不交给 Lark |
| inbound attachment downloader | `transport` | 入站附件由当前通道适配器处理 |
| custom contexts | `transport`（必填，插件显式） | 通用 custom context 只由 transport 持有；按 track.transport 匹配 |
| remembered 上下文 / protocol 插入点 | `templateLabel` | 它跟随默认 protocol/助手上下文，不是平台环境 |
| interaction（approval/question）卡片路由 | `transport` | 卡片由通道插件交付；`ImpInteractionEvent.label` 改为 `transport`（并补 `templateLabel`） |
| `imp_note` 的库/通道权限 | `templateLabel` | 助理库的语义；是否允许写仍归助手模板/库 |

这样，一个 Lark app 的 ultra track 会看到：

- `<imp_lark_persona ...>`：原来的 Lark 助手身份、库和人格；
- `<imp_lark_protocol ...>`：助手/模板的默认协议（不因外包给 ultra 而改变）；
- 没有 `<imp_lark_context_group>`：Lark 的群聊上下文被 transport 匹配挡掉；
- `<imp_ultra_context_group>`：由 ultra 插件提供的讨论组上下文（承载组角色/协作规则）。

这是一次**有意的语义拆分**，不是把 Lark 改造成 ultra。

## 4. Custom context：只由 transport 注入（D4）

> 模板插件的助手库、蒸馏通道、persona blocks、库级协议扩展的归属，见 [09-template-plugin-capabilities](09-template-plugin-capabilities.md)。它们的规则与这里不同：**库/蒸馏跟随助手，不按 transport 过滤。**
>
> D4 已确认：**`contexts.register` 只提供 transport 级 custom context；`scope` 和 `templates` 字段都已删除。** 助手级的库/身份内容由 persona、custom channel、persona blocks、remembered 等既有链路注入，不通过这个 registry。`transport` 必填，host 不再从 template label 推导或回退。

### 4.1 接口

当前 `ImpContextRegistration` 有 `templates?: string[]`，渲染时只比较 `app.templateId`。最终按 D4 改为：

```ts
interface ImpContextRegistration {
  // existing...
  /** 必填；当前 transport 插件自己的 transport label（如 lark / ultra）。 */
  transport: string;
  render(input: ImpContextInput): readonly ImpXmlNode[] | undefined;
}
```

`templates` 字段从 custom context registration 中移除。`ImpContextInput`：

```ts
track: {
  trackId; label; issueId?;
  transport: string;      // required
};
app: {
  appId; name; templateId; libraryDir;
};
```

规则：

- 所有 custom context 都是 transport 级；
- 仅当 `track.transport === registration.transport` 时渲染；
- 不按 app.templateId 过滤，不从 template label 推导；
- 包装/命名空间使用该 transport；
- 不存在 assistant scope，也不存在 template fallback；
- Lark 插件显式传 `transport:'lark'`；ultra 插件显式传 `transport:'ultra'`；
- 如果某个 transport 内要按 app 模板区分 context，由 `render` 自己检查 `input.app.templateId`；这不再是宿主过滤规则；
- 模板插件的库摘要、persona blocks、custom channels 不通过 `contexts.register`，按 template label 持续生效。

### 4.2 这不是“关掉模板插件上下文”

不需要给每条 track 增加 `disableTemplateContexts: true`。transport 直接决定哪些 context 属于当前通道：

- **Lark DM/群聊 context** 注册 `transport:'lark'`；
- **ultra 组 context** 注册 `transport:'ultra'`；
- 同一 app 在多个 transport 工作时，选择哪个 track 的 transport 就决定注入哪套 custom context；
- 如果 `track.transport` 与注册的 transport 不匹配，就不渲染；没有回退；
- 如果未来确实需要“同一个 transport 也不注入某模板的 context”，由 transport 插件在自己的 `render` 里判断，或以后加策略；当前不增加。 

### 4.3 模板插件的库/蒸馏不受 custom context 影响

- 助手库、custom distill channel、`ImpDistillChannel` 的 `targets/guidance/summary/templates/renderProtocol/renderContext`、persona blocks、`imp_note` 渠道：**仍按 template label（app 身份）**，不按 track.transport 过滤；
- 库级 `renderProtocol`/`renderContext` 用 template label 选择；protocol 根标签也用 template label；
- curator 按 template label 选择渠道（不是 track transport）；
- 因此 Lark app 的库/蒸馏在 ultra track 中继续工作；这是复用已有助手的必要语义；
- 如果用户希望不同 transport 拥有不同库，应使用不同 app/profile，而不是切掉当前库。

详见 [09-template-plugin-capabilities](09-template-plugin-capabilities.md)。

### 4.4 兼容性验证

必须新增/保留这些测试：

1. Lark app + Lark track：persona/protocol/context/delivery 与当前完全一致；
2. Lark app + ultra track：
   - persona/protocol 仍是助手/模板的默认（lark）；
   - Lark 的 dm/group context 不渲染；
   - ultra 组 context 渲染；
   - outbound 走 ultra deliverer；
   - Lark deliverer 不被调用；
3. ultra 原生 app + ultra track：全部 ultra，正常；
4. 旧 track 无 transport 字段：仅读取阶段按 app template label 兼容；新 track 必须显式 transport；
5. app 的 `imp_note`/库通道、custom distill channels、persona blocks 仍按 template label 不变；
6. custom context 的 `transport` 匹配正确；不匹配时不渲染、不回退；
7. 助手级 custom channel / persona block / remembered 在 Lark 与 ultra track 都仍生效（它们不走 contexts.register）。

Lark 插件需要做显式适配：`registerLarkContexts` 传 `transport:'lark'`，并移除 `templates` 参数；track 创建也传 `transport:'lark'`。ultra 组 context 显式传 `transport:'ultra'`。这符合"每个插件显式指定唯一 transport、自己管理自己的注入"。

## 5. Delivery 路由（D3）

`messages.deliverTo` 的参数从 route label 改为 `route.transport`：

```ts
await service.messages.deliverTo(route.transport, message, route);
```

- `onResponse('lark', ...)` 只接 transport=lark；`onInteraction('lark', ...)` 同理；
- `onResponse('ultra', ...)` 接 transport=ultra；
- Lark 的这两个注册 key 必须用 transport 常量 `'lark'`，不能继续用可配置的 `resolved.label`；回调逻辑不变；
- **`lark` 与 `ultra` 是同级 transport**，imp 不优待 Lark，也不新增 ultra 专用路由；
- **无 deliverer 时直接返回 `no-handler`，不回退到 template label 对应的 deliverer**；
- `onDownload`、`setCapabilities`、`capabilitiesOf` 的参数语义同样是 transport（D3）；当前 Lark 自己下载附件并传本地 path，不注册 `onDownload`；这不妨碍该接口按同级 transport 保留；
- `route` 继续携带 `templateLabel`、`transport`、`appId`、`trackId`、`issueId`，供 deliverer 校验/回填；
- `imp_response` 工具仍透传 `at`；校验由 transport 的 deliverer 做（见 05），宿主不增加平台特判；
- `remember`、消息 dedupe、正文/附件发送仍由 imp 原有机制处理；
- `messages.send` 入站附件若无本地 path，下载器按 `track.transport` 查找，找不到则警告/跳过，不回退到 template 的 downloader；
- `labelOf(appId)` 的旧调用点需要逐个调整：
  - 附件下载/发送 label：should use track transport；
  - 库/上下文/`imp_note` 的 label：仍用 template label；
  - 不要用一个 `label` 变量同时覆盖两者。

完整 D3 见 [decisions](decisions.md)。

## 6. 主 issue 与 session

- `ensureIssue` 保持内部私有；主 issue 在第一条 `messages.send` 时由 internal ensure 懒创建；
- ultra 插件创建组成员轨道后只报 trackId ready，不保存 issueId；
- 会话在第一条 `messages.send` 时懒启动；因此“创建 track”不会触发 assistant 工作；
- group 在 `ready` 前不能发消息；`ready` 后由第一条组消息激活并启动 session；成员在这之前已确定；
- group `active` 后成员冻结；v1 不存在“在线组会话期间组员变化”的窗口；
- 主 issue 仍由 imp `ensureIssue` 内部创建，`source=im`；不改变 castboard 任务面板/“我的 Issue”的隐藏规则。

## 7. 不需要 context refresh

之前考虑过新增 `tracks.refreshContext`，但按当前生命周期不需要：

- 所有组 track session 都在所有成员 ready 后、第一条组消息激活时才启动；
- 会话启动前不存在已注入过旧名单的组会话；首次注入读取当前完整成员；
- `active` 后成员冻结，不会在会话运行期间改成员；
- 现有 imp 的启动/恢复/压缩注入足以覆盖生命周期；provider 每次渲染都实时读取，不缓存。

因此：

- `ImpService` 不增加 `refreshContext`；
- 不新增 `ContextReinjector.refresh`；
- 不增加任何成员变更刷新入口；
- 如果未来允许 active 后改成员，或允许成员确定前提前启动组会话，再重新设计 refresh。

## 8. 复用 Lark app 的完整路径

以 Lark app A（`templateId=lark-assistant`，template.label=`lark`）作为 sceneimp 为例：

1. ultra 插件上报 A 的目录（assistantId、instance、name、template/plugin）；
2. 用户在项目/组里选择 A 作为 sceneimp；
3. Teamwork 创建 pending member + `track.create` 事件；
4. A 所在实例的 ultra 插件轮询到事件；
5. ultra 插件调用 `tracks.createTrack(A.appId, { label: group.name, transport: 'ultra' })`；
6. 向 Teamwork 上报 ready（只需 trackId）；主 issue 在首条消息时由 imp 内部懒创建；
7. group ready；首批消息进来时：
   - session route：`templateLabel=lark`、`transport=ultra`；
   - persona 仍是 A 的 Lark/助手库人格；
   - protocol 仍是助手/template 的默认协议（lark）；
   - Lark 的自定义 context（transport=lark）不渲染；
   - ultra 的组 context（transport=ultra）渲染；
   - `imp_response` 交给 ultra deliverer，由 ultra 插件校验目标、写 Teamwork 事件；
   - Lark 的 `onResponse`、`lark-sessions`、Lark 轮询完全不参与这个 track；
8. A 原已存在的 Lark 单聊/群聊 track 仍正常走 Lark，互不影响。

这里不需要复制/重命名/改 template A；也不需要在 Lark 插件里加“忽略 ultra track”的开关。

### 8.1 同一个 app 的助手库/记忆

- 复用同一个 app 时，Lark 与 ultra 共享同一个助手库、人格、记忆、skills；
- 模板插件注册的 custom distill channels、persona blocks、库级 protocol 扩展、`imp_note` 渠道也随 app 保留；见 09；
- 这是“同一个助手，多种通道”的自然语义；
- 如果用户希望两个通道拥有不同人格/知识，应该创建/配置不同的 imp app（ultra 插件可以提供 profile/知识配置 UI），而不是在同一个 app 上开两个上下文开关；
- 群组角色（ultraimp / sceneimp）由组上下文和成员关系提供，不改变 app 身份。

### 8.2 Lark 限制与边界

- Lark 的 allowlist 是 Lark 用户入口的安全边界；ultra 事件由另一条受控路径进入 imp，不走 Lark allowlist。这个新入口的安全由 Teamwork 账号/项目权限/成员校验承担；
- Lark 的聊天标题同步、聊天历史、Lark 会话存储不处理 ultra track；
- 如果 Lark app 的 persona 明确写了“你在飞书群聊”，它仍然是身份描述；我们只保证**Lark 的群聊上下文**不会被注入到 ultra track。若需要完全中性的 sceneimp 人格，应使用 ultra 原生/单独配置的 app；
- 不建议通过修改 Lark 的 `templateId` 或复制 app 来达到复用目的。

## 9. 需要暴露给 ultra 插件的 imp 信息

ultra 插件在加载时/事件处理时需要：

- 本地 app 列表：已有 `apps.list()` / `onChange`；
- track 创建、transport：本稿；主 issue 由 imp 内部懒创建，不公开 ensureIssue；
- 当前实例标识：`ImpService.instance()`；必须与 issue 的 assigneeInstance/sourceInstance 同源；解析不到返回 undefined，ultra 等待/重试，不使用 spellbook 的 `mineInstance` 替代；
- 当前 app 身份：`apps.list()` 已提供 appId/name/templateId；D8 增加 `plugin`（接入插件名）；template label 可由 templateId 查询；
- 当前 track 的 transport（用于本地校验/上下文）；
- **不需要** context refresh（D7）；
- **不读取也不在 imp 保存** `summary`/`capabilities`：它们是用户把助手拉进项目时填写的 `dsh_teamwork_project_member` 项目级字段；不同项目可不同；`domain` 已删除。
- `accountId` 来自 ultra 插件自己的 Teamwork 账号，不从 imp app 的 `account.owner` 读取。

## 10. 影响范围清单

建议改动目录：

- `packages/imp/contract/src/index.ts`：`createTrack` 选项（transport）、context input/registration、route/interaction 事件类型、`ImpService.instance()`、`ImpAppSummary.plugin`；ensureIssue 不进 contract；不增加 refreshContext；
- `packages/imp/host/src/tracks/schema.ts`、`tracks/registry.ts`：track.transport；ensureIssue 保持内部；
- `packages/imp/host/src/sessions/registry.ts`：templateLabel + transport route，移除 label；
- `packages/imp/host/src/assembly.ts`：persona/protocol/context label、delivery；库级 `protocolExtras` 仍按 templateLabel 选择；
- `packages/imp/host/src/interactions/bridge.ts`：interaction deliverer 按 transport 路由；事件字段从 label 改为 transport（+ templateLabel）；
- `packages/imp/host/src/channels/registry.ts`：库级 channel/persona block 继续按 template label；不按 transport 过滤；
- `packages/imp/host/src/messages/router.ts` / `messages/types.ts`：attachment downloader/transport label；
- `packages/imp/host/src/context/registry.ts` / `context/sections.ts`：transport 过滤、wrapper label；
- `packages/imp/host/src/apps/registry.ts`：如需要暴露 template label/summary；
- `packages/imp/lark`：需要做显式 transport 适配（track 创建、context 注册、`onResponse`/`onInteraction` 注册传 `lark`；移除 context 的 templates 参数）；行为语义不变；
- `packages/imp/host/tests`、`packages/imp/lark/tests`：双 transport 回归。

## 11. 不采用的方案

| 方案 | 为什么不采用 |
|---|---|
| 复制 Lark app/改名为 ultra 模板 | 分裂身份、库、记忆；同一助手无法同时保留平台身份与组角色；只是绕过模型 |
| 给 track 增加 `disableTemplateContext` 布尔字段 | 只关上下文，解决不了 deliverer 路由/会话绑定；且破坏跨 transport 的正交语义 |
| 让 ultra 插件直接读/写 `imp-tracks.json` 或 `lark-sessions.json` | 破坏 imp 作为唯一写者；游标/聊天绑定的内部结构变化会破坏插件 |
| 将 ultra 组消息塞进 castboard issue 评论 | 与 README 的独立群聊总线目标冲突；也会复用错误的轮询/权限模型 |
| 为 ultra 强制复用 Lark deliverer | 会错误发送到 Lark chat；Lark 没有该 track 的绑定 |
| 让 Lark app 的 ultra track 也注入 Lark 群上下文 | 语义错误；应由 transport 隔离 |

## 12. 该层确认后的预期

- imp 能表达“同一个助手，多个 transport”；
- Lark 原生逻辑语义无需改，但需显式传唯一 transport（`lark`）；既有测试保持默认路径；
- ultra 组能直接复用任意本地 imp app（包括 Lark app），不必复制；
- 上下文注入由 track transport 决定，模板插件的平台上下文不会泄漏；
- 成员 ready 只看 track；主 issue 懒创建；所有组会话在成员 ready 后首次启动，无需 context refresh。
