# ultraimp / sceneimp 设计文档

> 状态：**设计文档**。Teamwork SDK/local server 已实现；ultra 插件、人类讨论组页面和超级助手 UI 尚未实现。  
> 目的：先确定超级助手、讨论组、事件总线和 imp/lark 复用模型，再讨论哪些落到 teamwork、castboard、imp、lark 和新的 ultra 插件。  
> 编写日期：2026-12-22。

## 1. 命名

| 名称 | 含义 |
|---|---|
| **ultraimp** | 讨论组里的超级助手 / 组长角色。由用户把某个 assistant 拉入讨论组并指定为组长。 |
| **sceneimp** | 讨论组里的领域场景助手 / 组员角色。 |
| **ultra 插件** | `@meiyukichan/dsh-magica-imp-ultra`，包目录建议 `packages/imp/ultra`，提供本设计中的超级助手通道、事件循环、讨论组工具/接口、上下文和 `imp` 接入。 |
| **assistant** | 一个 imp app：有 `impAppId`、助手库、人格/技能、所在实例。它是稳定身份，不等同于某一次讨论组里的角色。 |
| **track** | 一次具体对话通道：1:1 绑定常驻主 issue 和运行时主会话。 |
| **transport** | 本设计新增的通道传输概念：负责消息入站/出站和该通道持有的自定义 context。`lark` 和 `ultra` 是 transport；一个 assistant 可以有多个不同 transport 的 track。助手库、默认人格/协议仍属于 assistant。 |
| **group member** | assistant 在某个讨论组里的成员关系，带 `ultraimp` / `sceneimp` 角色。角色是组成员属性，不是 app 的永久类型。 |
| **human participant** | 讨论组里的 Teamwork 用户账号；有 `role='human'` 和组内 `responsibility`，无 imp app/track/ready，只能通过 ultra 讨论组页面参与。 |

## 2. 推荐方案一句话

**Teamwork 负责“谁是谁、谁在哪个项目/讨论组、组员是否就绪、消息事件队列”；每台实例上的 ultra 插件负责轮询事件、调用 imp 创建 track、把消息送入 imp 并把 `imp_response` 送回事件总线；imp 负责 assistant/track/issue/session/上下文这些运行时事实，并在首条消息时内部懒创建主 issue；新增一个干净的 per-track transport 抽象来承载 ultra 通道，同时让 Lark 原通道完全不变。**

## 3. 关键抽象（本设计的核心）

当前 imp 把“助理身份”和“通道传输”都压在一个 `template.label` 上：

- `app.templateId` → template.label（例如 `lark`）；
- `session` 的 route label 取 template.label；
- `imp_response` 按这个 label 找 deliverer；
- 自定义 context 又按 app.templateId 过滤渲染。

新设计把它拆成四层，**默认值全部保持现有行为**：

| 层 | 代表什么 | 取值 |
|---|---|---|
| app / template | 助手身份、助手库、人格、技能 | `template.label`，如 `lark` / `ultra` |
| track | 一次会话 / 一个聊天频道 | trackId、track label（显示名） |
| transport | 消息入站/出站通道，以及该通道的自定义 context | 新字段；由插件显式指定，唯一 |
| group member | 讨论组里的 assistant 业务角色 | `ultraimp` / `sceneimp` |
| human participant | 讨论组的人类用户账号 | 无 imp 角色/track |

这样：

- 一个 Lark app 可以继续拥有 Lark 的 track；也可以额外拥有 `transport=ultra` 的讨论组 track；
- 在 ultra track 上，消息走 `ultra` deliverer，Lark 的群聊上下文不会注入，Lark 的会话/轮询/回复逻辑不参与；
- app 的身份、助手库、人格和记忆仍是原来那个 Lark 助手，不需要复制 app、不需要 retemplate；
- `ultraimp` / `sceneimp` 不是 app 类型，而是组成员角色；同一个 assistant 可以在一个组当 ultraimp、在另一个组当 sceneimp。

模板插件注册的**助手库、custom distill channel、persona blocks、库级 protocol 扩展**属于助手级，不按 transport 隔离；通用 custom context 则只由 transport 持有，由插件显式指定唯一 transport，按 `track.transport` 注入。因此 Lark 助手的库和蒸馏在 ultra 组中仍是同一个，而 Lark 的 DM/群聊环境上下文不会泄漏。详见 [09-template-plugin-capabilities](09-template-plugin-capabilities.md)。

详见 [04-imp-transport-and-track-provisioning](04-imp-transport-and-track-provisioning.md)。

## 4. 总体结构

```text
                   Teamwork 数据库 / 服务
     ┌────────────────────────────────────────────┐
     │ dsh_teamwork_assistant                     │
     │ dsh_teamwork_project_member                │
     │ dsh_teamwork_discussion                    │
     │ dsh_teamwork_discussion_member             │
     │ dsh_teamwork_discussion_event              │
     └───────────────┬────────────────────────────┘
                     │ 事件轮询(sinceId) / 上报 / 查询
        ┌────────────┼────────────────┐
        ▼            ▼                ▼
   实例 A ultra 插件  实例 B ultra 插件   实例 C ultra 插件
        │            │                │
        ▼            ▼                ▼
   imp.apps / tracks / messages / contexts（每台实例）
        │
        ├─ ultra transport → 讨论组事件总线
        ├─ lark transport  → Lark（原有逻辑，不变）
        └─ castboard shared library / main issue（运行时事实）
```

- **Teamwork 是控制面和跨实例事实来源**：助手目录、项目成员、讨论组、成员、事件日志。
- **每台实例的 ultra 插件是本地桥**：维护本地讨论组/track 缓存，轮询 Teamwork，调用 imp，收发 `imp_response`。
- **imp 是运行时**：assistant、track、main issue、session、上下文、transport。
- **castboard 是共享台账/运行时会话**：ultra 组的 track 主 issue 继续走 imp 的 gateway，`source=im`，不需要把组消息塞进 castboard 评论。
- **lark 是现有 transport**：不参与 ultra 组；现有 Lark 痕迹、上下文、会话、轮询保持原样。

## 5. 讨论组的生命周期（推荐状态机）

```text
pending ──(所有 assistant 成员 ready)──▶ ready ──(第一条组消息)──▶ active ──(归档)──▶ closed
   ▲                                  │
   └──(ready/待启动前增删成员、member 失效)┘
```

- `pending`：有 assistant 成员未就绪，不能开始工作；
- `ready`：当前所有 assistant 成员已就绪，可以开始工作；human 不参与 ready；
- `active`：组内已经开始过消息，assistant/human 成员集合冻结；需改成员时建议新建讨论组；
- `closed`：归档；对所有 assistant 成员生成 `track.retire(group_closed)`；
- assistant 成员：`pending` / `ready` / `failed` / `left`；human 无 ready 状态；
- 助手：`active` / `inactive`；
- 事件轮询：本地 `sinceId` cursor；没有 delivery/ACK 状态。

是否再增加“显式 launch / seal”步骤，见 [08-ownership-and-roadmap](08-ownership-and-roadmap.md) 的开放问题。当前推荐不强制 launch：`ready` 之后、`active` 之前仍可调整成员；此时尚无组会话，不需要 context refresh；一旦 `active`，成员冻结。

## 6. 推荐文档阅读顺序

1. [01-scope-and-model](01-scope-and-model.md)：目标、术语、领域模型、边界和不变量；
2. [02-architecture](02-architecture.md)：组件、职责、关键时序；
3. [03-teamwork-data-model-and-api](03-teamwork-data-model-and-api.md)：**历史设计，已被 db/api 分册替代**；仅保留早期推导，不再作为接口实现依据；
4. [04-imp-transport-and-track-provisioning](04-imp-transport-and-track-provisioning.md)：**imp-host 的核心改造**、track transport、custom context 按 transport 注入、成员仅凭 trackId ready、现有 Lark 逻辑兼容；
5. [05-ultra-plugin-and-event-bus](05-ultra-plugin-and-event-bus.md)：ultra 插件、助手上报、组创建、track 创建事件、消息事件、at 校验、本地缓存；
6. [06-group-context-and-role-protocol](06-group-context-and-role-protocol.md)：ultraimp / sceneimp 的上下文协议、at 规则、成员职责；
7. [07-existing-assistants-and-lark](07-existing-assistants-and-lark.md)：如何使用已有 imp / Lark 助手，以及 Lark 所需的显式 transport 小适配；
8. [08-ownership-and-roadmap](08-ownership-and-roadmap.md)：**历史路线文档**（含旧表/旧 API 名称；当前表与接口以 db/api 分册为准）；
9. [09-template-plugin-capabilities](09-template-plugin-capabilities.md)：模板插件的助手库、蒸馏通道、persona/context 的自归属与跨 transport 规则；
10. [10-imp-lark-first-phase](10-imp-lark-first-phase.md)：**imp + Lark 第一阶段改造范围**、已核对的跨包边界、实现清单和不做项；
11. [decisions](decisions.md)：逐项确认的设计决策记录（D1–D16：track transport、SessionRoute、transport 路由、custom context、ensureIssue 私有与懒 issue、ultra 本地 JSON 幂等、不需要 context refresh、实例/应用身份与项目级职责字段、附件 owner+whitelist/群消息附件、人类成员与讨论组页面、讨论组自定义上下文的注册/渲染/注入时机、关闭讨论组生成 track.retire、事件不冗余显示名、管理列表分页与事件流 comment 轮询、事件 cursor 加载时对齐、事件简单增量 + 本地 interest 过滤）。
12. [db/README](db/README.md)：**Teamwork 数据库表设计分册**（已确认；旧 03 表名/拆分的旧描述逐步以分册为准）。
13. [api/README](api/README.md)：**Teamwork SDK/server HTTP API 分册**（接口路径、参数/返回、分页、事件轮询和 local server 实现边界）；
14. [14-ultra-plugin-detailed-design](14-ultra-plugin-detailed-design.md)：**ultra 插件实现级详细设计**（包结构、配置、本地存储 schema、启动/重建、事件处理、context、`imp_response`、附件、失败策略和测试计划）。

## 7. 初步的职责归属（详见 08）

| 负责方 | 是否需要改 | 关键内容 |
|---|---|---|
| **Teamwork** | 是（核心） | assistant 目录、项目成员、讨论组/assistant 成员/human 成员、事件日志与消息、附件 target 与 API、`sinceId` 事件轮询 |
| **imp host / contract** | 是（核心且需要优雅改造） | track 级 transport、custom context 按 transport 注入、必要时的实例/应用信息暴露；`ensureIssue` 保持内部；不增加 context refresh；Lark 语义行为不变，但需显式 transport 适配 |
| **ultra 插件** | 是（新包） | 加载时上报本地 assistants、事件轮询、track 创建（主 issue 由 imp 懒创建）、消息送入 imp、`imp_response` 校验与回填、组上下文、人类讨论组页面、组创建工具/接口、本地 JSON |
| **castboard** | 预期不改 | 主 issue 仍走 imp gateway；`source=im` 的 issue/task 已从任务面板和“我的 Issue”隐藏；组消息总线不使用 castboard 评论 |
| **lark** | 需要小适配 | 显式传 `transport:'lark'`（track 创建、context 注册、`onResponse`/`onInteraction` 注册）；移除 context 的 templates 参数；Lark 原有单聊/群聊行为语义不变 |

## 8. 需要尽早确认的产品问题

1. **assistant 上报范围**：每台实例的 ultra 插件加载时，是否上报该实例上的**所有** imp app？谁拥有这些 app？是否只上报显式加入项目的助手？当前建议先上报全部本地 app，并记录归属与实例，后续可加开关。
2. **assistant 实例/账号迁移**：当前同一 `assistantId` 被另一实例/账号上报会冲突；迁移/换账号的清理和重绑定流程尚未定义。
3. **非 ultraimp assistant 的 active 要求**：项目助手加入项目要求 active；组创建/加成员时只有 ultraimp 明确要求 active，其他 assistant 是否也必须 active（还是允许先加入、等其上线后 ready）尚未定。
4. **`all` / fan-out**：组内 `at=all` 是否支持、应答归属和上下文长度如何处理，留到后续。
5. **知识库/助手配置**：ultra 插件提供“助手库、知识库、蒸馏、读取/注入”的封装层，具体是复用 imp 现有 library/custom distill channel，还是引入外部知识库/RAG；这独立于讨论组机制，但会影响模板、上报字段和权限。
6. **人类页面**：页面通知、未读、分页等交互细节可后续再定。
7. **事件查询优化**：当前是账号级简单增量 + 本地 appId/trackId 过滤；后续若要严格只按本地 active 组查询，需要再设计 `discussion.activate` 通知或服务端过滤。

## 9. 文档边界

- 本文档集是设计与协议分册；Teamwork SDK 契约与 local server 样板已实现；ultra 插件与人类页面 UI 尚未接入；imp + Lark 第一阶段已按 [10](10-imp-lark-first-phase.md) 实现。
- 本文档集把 imp-host 改造视为**允许且推荐**，但要求：
  - 默认值保持现有 Lark/Lark-created app 行为；
  - 不通过复制 app 或改 template 来绕过 transport；
  - 不把 `imp-tracks.json` 作为跨插件/跨实例协议；
  - 不把讨论组消息总线塞进 castboard。
- 后续在 [db](db/README.md) 与 [api](api/README.md) 分册基础上补 ultra 插件、人类页面和产品决策；最终以确认后的决策为准。
