# 10 · imp + Lark 第一阶段改造范围

> 本文只覆盖 **imp host/contract + Lark 插件** 的独立改造。  
> 目标是先完成 D1–D4、D8 的 imp 侧部分、D9 的 owner+whitelist base protocol、Lark 的显式 transport 与 allowlist whitelist 适配；**不修改 castboard、Teamwork、ultra、人类页面或附件表**。

## 1. 依据

- D1：track 级 `transport`；新 track 必填，旧 track 读取兼容；Lark 显式传 `lark`。
- D2：`SessionRoute` / `ImpRoute` 拆为 `templateLabel` + `transport`，移除 `label`。
- D3：delivery、downloader、capabilities、interaction 按 transport 路由。
- D4：custom context 只按 transport 匹配；删除 `templates` 字段；transport 必填。
- D8（imp 部分）：`ImpService.instance()` 与 issue 实例同源；`ImpAppSummary` 增加 `plugin`。
- D8 的 `summary` / `capabilities`、`domain` 删除、`dsh_teamwork_project_member` 字段属于 Teamwork，不在本阶段。
- D9（本阶段部分）：
  - base protocol 改为“附件只能发给 **owner + 当前 whitelist**；无 whitelist 时只允许 owner”；
  - Lark 插件把已有 allowlist 作为 whitelist 注入自己的 custom context；owner 仍是独立默认权限；不新增 Lark 配置；
  - allowlist 为空 / 未确认时视为无 whitelist（owner only）；
  - Teamwork `ultra_message` 附件 target、上传/下载链路、ultra 组 whitelist 注入不在本阶段。
- D10：人类成员与讨论组页面完全由 ultra/Teamwork 处理，imp 不改。
- D1 的 `externalKey` 已撤销；D6 的幂等只在 ultra 本地 JSON；本阶段无 imp 改动。
- D5 的 `ensureIssue` 保持内部私有；D7 不做 context refresh；本阶段无代码改动。

## 2. 已核对的调用边界

改造前在仓库内检查：

- `createTrack` 的调用点只有：
  - `packages/imp/lark/src/service.ts`
  - `packages/imp/lark/tests/`
  - imp host 自己的类型/单测
- `contexts.register` 的实际使用方只有 Lark（`packages/imp/lark/src/imp/context.ts`）。
- `onResponse` / `onInteraction` 的注册方只有 Lark；ultra 是未来插件。
- `SessionRoute` / `ImpRoute` 只在 imp host 内部消费；Lark 的回调使用 `route.trackId`，不使用旧 `label`。
- `ImpAppSummary` 增加 `plugin` 是 additive；不改变现有字段。
- `ImpService.instance()` 由 imp 自己提供，不依赖 castboard 或 Teamwork 的新接口。
- 不需要修改 castboard、Teamwork、ultra 或任何其他包。

因此本阶段的范围可以严格限制在：

```text
packages/imp/contract
packages/imp/host
packages/imp/lark
```

## 3. 代码改动清单

### 3.1 contract

- `ImpTrack`：增加可选存储字段 `transport`；新 createTrack 必须传。
- `ImpTrackView`：暴露 effective `transport`（旧数据缺字段时按 template label 兼容）。
- `tracks.createTrack`：输入改为必须带 `transport: string`。
- `SessionRoute` / `ImpRoute` 相关类型：拆分 `templateLabel` + `transport`，移除 `label`。
- `ImpRoute`（如果有公开/内部共享 type）：同步移除 label。
- `ImpInteractionEvent`：`label` → `transport`，增加 `templateLabel`（保持可选字段的兼容习惯，D2）。
- `ImpCustomContextRegistration`：
  - `transport: string` 必填；
  - 删除 `templates`；
  - 删除 scope（当前本来没有）。
- `ImpContextInput`：增加 `track.transport`；remove templates matching.
- `IMP_SDK_VERSION` 从 2 升到 3（createTrack / context / route / interaction 都是破坏性接口变更）。
- `ImpService.instance(): string | undefined`。
- `ImpAppSummary.plugin: string`。
- `onResponse` / `onDownload` / `setCapabilities` / `capabilitiesOf` / `onInteraction` 的参数语义注释从 label 改为 transport；不要保留回退。

### 3.2 imp host

- `tracks/schema.ts`、`tracks/registry.ts`：
  - 持久化/读取 track.transport；
  - `createTrack` 必填 transport；
  - createTrack 生成 view 返回 transport；
  - 旧数据缺字段时读取回退 template label；
  - 不添加 externalKey、不去重、不验证 transport 注册。
- `sessions/registry.ts`：
  - `SessionRoute` 拆分；
  - `templateLabel` 从 template 取；
  - `transport` 从 track 取（旧数据兼容回退 template label）；
  - 移除 `label`；
  - 保持 `templateLabel` 外其他行为不变。
- `messages/router.ts`：
  - deliverer/downloader/capabilities map keyed by transport；
  - `deliverTo` 用 transport；
  - 入站附件下载用 track.transport，不回退 template label；
  - `route` 字段同步；
  - 保留 Lark 自下载路径，不改变 Messages send 逻辑。
- `context/registry.ts`：
  - 删除 templates 过滤和 label/默认 transport 推导；
  - 只按 `track.transport === registration.transport` 匹配；
  - wrapper/namespace 使用 transport；
  - 未提供 transport 的注册无效（运行时校验 + 类型必填）。
- `assembly.ts` / context assembly：
  - persona/protocol/库/remembered 用 templateLabel；
  - mode/transport context 用 track.transport；
  - 删除 `labelOf` 中旧的 attachment label 调用点，按 transport/templateLabel 语义分别替换。
- `context/protocol-context.ts`：
  - 附件参数/权限文案改为“owner 或当前 attachment whitelist；无 whitelist 时 owner only”；
  - imp 不解析 whitelist，只在文案中引用；whitelist 由 custom context 提供。
- `interactions/bridge.ts`：
  - 按 `route.transport` 路由；
  - event 字段 `label` → `transport`；
  - 回调/输出语义不变。
- `apps/registry.ts` + service：
  - `ImpAppSummary` 补充 `plugin`；
  - app 表已有 `plugin`，不需要新增持久化字段。
- `service.ts` / `apply.ts`：
  - 暴露 `ImpService.instance()`；
  - 使用与 issue 相同的有效实例解析（config device / host-resolved instance / Teamwork fallback），不新增 Teamwork API；
  - 实例解析不到返回 `undefined`。
- 不修改 `ensureIssue`、不新增 refresh、不新增 externalKey。

### 3.3 Lark

- `packages/imp/lark/src/service.ts`：
  - `tracks.createTrack(impAppId, { label, transport: 'lark' })`。
- `packages/imp/lark/src/imp/context.ts`：
  - `registerLarkContexts` 注册 `transport: 'lark'`；
  - 删除 `templates` option 和 spread；
  - 保留 `label` 用于 section 名称/模板 identity，不再拿它当 transport；
  - 从该 app 的 Lark allowlist 注入 `<attachment_whitelist>` 子 XML；owner 不写进 whitelist，仍按基础 owner 权限处理；allowlist 为空不生成 whitelist 节点。
- `packages/imp/lark/src/index.ts`：
  - `messages.onResponse('lark', ...)`，不要用 `resolved.label` 充当 transport；
  - `interactions.onInteraction('lark', ...)` 同上；
  - callback 逻辑不改（仍用 `route.trackId` / `event.trackId`）；
  - 不注册 `onDownload`；capabilities 行为不变。
- Lark 配置：
  - `label` 仍为 imp template label，可自定义；transport 固定 `'lark'`；
  - template label 不再作为路由/上下文归属键。
- Lark 测试：
  - context tests 删除 `templates` 参数；
  - 新增 allowlist whitelist 注入/空 allowlist 无节点测试；
  - service test mock/expect 增加 `transport: 'lark'`；
  - 任何 onResponse/onInteraction 断言改为 transport key。

## 4. 明确不做（本阶段）

- 不修改 Teamwork 任何表/API/SDK；
- 不新增 ultra 插件、事件总线、human 页面；
- 不修改 castboard；
- 不修改 D9 的 Teamwork 附件 target/表、下载/上传链路；
- 不注入 ultra 组 whitelist（超组阶段再做）；
- 不实现 D8 的 `summary` / `capabilities`、`domain` 删除、`dsh_teamwork_project_member` 字段；
- 不实现 D10；
- 不实现 D6 的幂等键；
- 不实现 D7 的 refresh；
- 不把 D5 的 `ensureIssue` 暴露到 contract；
- 不实现 Teamwork/ultra 附件。

## 5. 验证计划

实现过程中：

1. imp host 单测覆盖：
   - createTrack transport 必填；旧 track 回退；
   - SessionRoute/ImpRoute 拆分；
   - transport-keyed delivery/downloader/capabilities/interaction；
   - context transport-only，templates 不再生效；
   - instance 与 issue 实例同源；
   - app summary plugin。
2. Lark 单测覆盖：
   - track 创建传 `transport: 'lark'`；
   - context 注册带 transport、无 templates；
   - onResponse/onInteraction 注册 key 为 `'lark'`；
   - 回调逻辑/消息行为回归。
3. 只运行 imp 相关和 Lark 相关测试；不让其他包的测试因 API 变更而受影响。
4. 代码完成后报告用户，等待用户重启 web profile。
5. 重启后按 `packages/imp/lark/docs` 的既有测试文档执行从头全量 Lark 回归；该阶段再报告实际结果。

## 6. 风险与注意

- `createTrack` 是破坏性 contract 变更，但仓库内调用点只有 Lark/测试，已核对。
- `ImpCustomContextRegistration.templates` 被删除，目前实际使用方只有 Lark；不要保留兼容 alias，避免 transport/template 再次混用。
- Lark 的 `label` 可配置，不能作为 transport；transport 固定为 `'lark'`。
- Lark allowlist 为空时不要生成空 whitelist 或把 owner 塞进 whitelist；基础 owner 权限独立存在。
- D8 的 `instance()` 必须使用 issue 的同一套解析；如果解析不到，返回 undefined，不能猜。
