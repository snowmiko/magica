# 07 · 复用已有助手与 Lark 互操作

## 1. 结论

**支持复用已有 imp 助手，包括已经接入 Lark 的助手；推荐通过 per-track `transport` 直接复用同一个 app。** 不复制 app、不改 template；Lark 插件只需做显式 transport 适配（track 创建、context 注册、onResponse/onInteraction 注册）。

- 同一个 Lark app：
  - 原有 Lark 单聊/群聊 track 继续走 `transport=lark`；
  - 讨论组里额外创建 `transport=ultra` 的 track；
  - 两条 track 各自有主 issue、主会话、上下文和作用域；
  - app 的身份、助手库、persona、skills、记忆共享。
- `ultraimp` / `sceneimp` 是组成员角色，不是 app 永久类型。一个 Lark app 可以在组 A 当 ultraimp、在组 B 当 sceneimp。
- Lark 的真实群聊上下文**不会**注入 ultra track；不是靠“关掉 Lark 插件”，而是因为该 track 的 transport 不是 lark。
- 复用现有 app 的限定：
  - 该 app 所在实例必须安装 ultra 插件（因为它要负责创建/轮询 ultra track）；
  - app 的 template/persona/库按原样复用；
  - 如果用户希望同一个“业务领域”在 Lark 与 ultra 组拥有完全不同的身份/知识，应该创建新的 imp app，而不是复制上下文。

## 2. 为什么“直接给 Lark app 建 track”以前不行

现状（详见 04）：

- session route 的 label 从 app template label 派生，Lark app 永远是 `lark`；
- `imp_response` 的 deliverer 也按这个 label 路由，所以新建的 track 会被交给 Lark deliverer；
- Lark deliverer 只认识真实的 Lark chat（`lark-sessions` 里 `chatOfTrack` 绑定）；
- 新 track 没有 Lark chat，结果不是“发到错误的人”，就是投递失败；
- 现有 Lark context 按 `app.templateId` 过滤，因而“恰好”不会出现；这是偶然的缺失，不是设计保障；
- `createTrack` 也不创建主 issue，issue 创建绑定在 `messages.send` 的懒路径里。

所以，真正要改的是 **transport 和 template label 的分离**，而非给 Lark 加开关。

## 3. 方案对比

| 方案 | 做法 | 优点 | 缺点 | 结论 |
|---|---|---|---|---|
| **A. track transport 复用** | 同一 app 多一个 transport=ultra 的 track | 身份/库/记忆统一；不复制；Lark 只做小适配；同一助手多通道 | 需要 imp-host 改造；需要 custom context 按 transport 注入；主 issue 懒创建 | **推荐** |
| B. 复制/导入成 ultra 原生 app | 复制 persona/库，换 templateId | 与 Lark 原 app 解耦；不改 Lark 路由模型 | 分裂身份/库/记忆；助手“分身”；需 app 复制/迁移/报告；多一份维护 | 仅当需要完全独立人格时 |
| C. 直接 retemplate Lark app | 把 app 的 templateId 改成 ultra | 看似省事 | 破坏 Lark 原生 track 和插件绑定；不可取 | **拒绝** |
| D. 用另一个助手代理 | 新建 ultra 助手，转发给 Lark 助手 | 不改模型 | 多一层、多一份记忆；人设/关系错位；不是复用 | 后续可做，但不作为映射机制 |

## 4. 方案 A 的数据路径（Lark app）

```text
Lark app A (template=lark-assistant, template.label=lark)
├─ Lark track (transport=lark) ──▶ Lark deliverer / Lark chat / Lark 上下文
└─ ultra group track (transport=ultra)
   ├─ session route: templateLabel=lark, transport=ultra
   ├─ persona / library: lark 身份（模板/人格/库）
   ├─ protocol: 助手/模板默认（仍为 lark）
   ├─ custom context:
   │   ├─ Lark dm/group context → 因 transport!=lark 不渲染
   │   └─ ultra group context → 因 transport==ultra 渲染
   ├─ outbound → ultra deliverer（onResponse('ultra')）
   ├─ inbound → ultra 事件 → imp.messages.send → A 的 ultra track 主 issue
   └─ main issue → source=im（不会出现在任务面板/我的 Issue）
```

### 4.1 创建过程

1. 实例上的 ultra 插件上报 A（appId、instance、name、template/plugin）；
2. 用户把 A 加项目/讨论组，Teamwork 写 pending member + `track.create`；
3. A 所在实例 ultra 插件轮询；
4. 调用 `imp.tracks.createTrack(A.appId, { label: group.name, transport:'ultra' })`；
5. 报告 ready（只报 trackId）；不创建 issue、不报 issueId。

这里**不调用** Lark 的 `createTrack`，**不写** `lark-sessions`，**不创建** Lark chat 绑定。

### 4.2 使用过程

- 第一条群消息进入 A 的 ultra track 时，imp 内部懒创建主 issue，并触发 A 在 ultra track 的会话；
- 会话上下文：A 的 Lark persona/库 + 助手默认 protocol + ultra 组 context；
- A 的 `imp_response` 被 ultra deliverer 接住，校验 `at` 后写 Teamwork event；
- 事件被目标实例轮询后，通过 `messages.send` 送入目标；
- A 原有 Lark 群聊/单聊继续由 Lark 插件处理，完全不受影响。

## 5. Lark 群聊上下文是否要禁用？

**要禁用，但不是通过“给 Lark 加一个忽略 ultra track 的补丁”。**

推荐机制（04 第 4 节）：

```ts
// Lark 插件的注册（D4 适配后）
contexts.register({
  id: 'group',
  transport: 'lark',   // 显式 transport；不再按 templates 过滤
  render: ...
})
```

新规则：custom context 只按 `track.transport === registration.transport` 匹配。因此：

- A 的 Lark 原生 track：transport=lark → Lark group context 继续注入；
- A 的 ultra track：transport=ultra → Lark group context 不注入；
- 即使未来 Lark 增加更多 context，只要它们注册在 `transport:'lark'`，就不会泄漏到其他 transport；
- Lark 代码需要显式传 `transport:'lark'`，并将 `onResponse`/`onInteraction` 注册 key 改为 transport，同时移除 context 的 templates 参数；行为语义不变。

### 5.1 `chatOfTrack` 仍然存在，但不作为唯一防线

Lark 的 `chatOfTrack` 对 ultra track 会找不到 chat，因此本来也不会渲染真实群上下文；但：

- 这是“数据刚好没有”的结果，不是显式隔离；
- 如果未来 Lark 的上下文注册逻辑变化，可能误注入；
- transport 匹配是更通用、可测试的边界。

Lark 的 `chatOfTrack`、`lark-sessions` 不需要改；它们只对 Lark 的轨道有效。

## 6. Lark 的 poll / allowlist / 标题同步

复用 A 时，以下 Lark 逻辑**都不参与** ultra track：

- Lark 的 message polling / backfill 只扫描 `lark-sessions` 中的 chat；不会看到 ultra track；
- Lark 的 allowlist 是 Lark 入站边界；ultra 事件从 ultra/Teamwork 路径进入，不经过 Lark allowlist；新路径的安全由 Teamwork 权限 + 组成员校验 + ultra deliverer 负责；
- 附件权限：Lark 的 `attachment_whitelist` 复用该 app 已有 allowlist；owner 始终单独允许；不新增配置；allowlist 为空/未确认时不生成 whitelist，默认 owner only；
- 该 whitelist 只注入 Lark custom context，不改变 allowlist 的入站安全语义，也不改变 ultra 的成员校验；
- Lark 的 chat label/标题同步不会改 ultra track；组名由 ultra 创建时给定；
- Lark 的发送器（`onResponse('lark')`）不会收到 ultra track 的回复；
- 因此 A 的 Lark 身份/allowlist/会话不会被污染。

## 7. Lark 的 persona / 模板 / 库

- **保留**：A 的人格、助手库、skills、记忆、owner/bot、persona 身份；
- **不注入**：Lark 的 DM/群聊上下文（环境事实）；
- **追加**：ultra 组 context（角色和协作规则）；默认 protocol 不变；
- **不复制**：库/记忆不因加入组而分裂；
- **可选**：如果 A 的 persona 明确写了 “你是飞书群聊助手” 之类，模型仍会看到；这是身份配置，不是注入错误；用户要纯 sceneimp 人设时应创建 ultra 原生/独立配置 app。
- 如果 A 的库通道（如 Lark 相关自定义 distill channel）被视为平台特定，transport 过滤只隔离 custom context，不隔离库；这是有意为之：助手知识是多通道共享的。如果产品需要“通道级知识隔离”，需另行设计，不应伪装成 context 开关。

## 8. 需要 Lark 改什么？

**Lark 核心逻辑不需要改，但需要一小段显式 transport 适配。**

预期 Lark 侧：

- `registerLarkContexts` 显式传 `transport:'lark'`，并移除原 `templates` 参数/过滤；
- `ensureBinding` 创建 track 时显式传 `transport:'lark'`；
- `onResponse('lark')` / `onInteraction('lark')` 的注册 key 使用 transport；回调、`chatOfTrack`、聊天绑定、消息轮询语义不变；
- 增加回归测试，验证 Lark app 的 ultra track 不渲染 Lark context。

需要改的是：

- **imp-host/contract**：transport、custom context 按 transport 注入、实例/app 信息；ensureIssue 保持内部；不增加 context refresh；
- **Teamwork**：目录、项目助手、组/成员、事件日志；
- **新 ultra 插件**：事件桥、上下文、上报、校验、管理接口；
- **castboard**：无预期改动（保持 source=im 隐藏）。

## 9. 对于“复用已有助手”的产品约束

1. **角色与身份分离**：同一 A 在不同组可任 ultraimp/sceneimp；上下文体现当前角色，app 身份不变。
2. **角色不是 resource 复制**：不要在 app 创建时就把 A 标死为 sceneimp；组员关系是动态的。
3. **组内不能使用 A 的原 Lark 群聊上下文作为组上下文**；组上下文由 ultra 提供。
4. **A 和组内其他 sceneimp 之间不直接泄漏 trackId**：sceneimp 只拿 ultraimp、human 成员和自身；不感知其他 sceneimp，由插件强制。
5. **用户配置**：项目级 `summary` / `capabilities` 在 `dsh_teamwork_project_member`，用于项目视图；组内职责来自 `dsh_teamwork_discussion_member.responsibility`，在把成员拉进讨论组时必填。组上下文不使用项目级 summary/capabilities；不从私有库内容抓取，不增加 `domain`。
6. **群聊入口**：用户通过 ultra 插件提供的讨论组页面参与；如果通过 A 的 Lark DM 与它对话，那是 A 的 Lark track，而不是 ultra group track，不会自动获得组上下文。
7. **多实例**：A 的 app/库在某个实例；所有组相关 track 创建/消息路由由该实例 ultra 插件执行；实例离线则组不能就绪/不能收发。

## 10. 方案 A 的风险与缓解

| 风险 | 缓解 |
|---|---|
| Lark 的 persona 与组角色混杂 | 组上下文明确角色/边界；需要纯角色人设时创建独立 app |
| Lark 上下文误注入 ultra track | transport 匹配 + `chatOfTrack` 双保险 + 测试 |
| 助手库被多个通道共享造成记忆混杂 | 明确共享语义；需要隔离时使用独立 app/库 |
| Lark allowlist 被绕过 | ultra 入口使用 Teamwork 账号/组成员校验；记录审计；不允许任意助手自由连 |
| 同 app 多 track 的主 issue 混乱 | track label 使用组名；主 issue source=im；本地/Teamwork member track 映射；去重 |
| app 被移出实例/项目 | 组 member 标记/冻结；事件失败可见；后续清理流程 |
| 旧 imp track 没有 transport | 读取阶段按 template label 兼容；新 track 必须显式 transport |

## 11. 后续可选扩展

- **显式 context capabilities**：模板可声明“身份上下文” vs “transport 上下文”，让 host 更明确区分；
- **组角色上下文模板**：ultra/scene 可以有不同 persona 文件，但必须仍然是组上下文而非 app 身份覆盖；
- **多 transport 自定义通道**：某个知识库/蒸馏通道可按 transport 过滤；
- **按组单独配置知识**：如确实需要，显式的成员覆盖/组级知识，而不是 dump 到 assistant 全局库；
- **人类页面增强**：未读提醒、历史分页、实时刷新等；人类成员/消息和 @ 规则已由 D10 确定，imp 不参与。

## 12. 最终建议

选择 **A：track transport 复用**。它：

- 保留 Lark 原逻辑与用户已有助手；
- 只在 imp-host 增加正交的 transport/context 抽象；
- 用同一个 assistant 身份跨通道，符合“同一个助手，多种对话”；
- 不把 castboard 拖入群聊总线；
- 不通过复制/改名/隐藏字段实现“看似可用”。

如果团队暂时不愿改 imp-host，则只能选 B 的“复制为 ultra 原生 app”，但那是功能妥协；本设计建议按 A 推进。
