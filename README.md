# madoka

> **让模型负责执行，让 imp 助手负责过滤、拆解与中转，让人只处理真正需要人的决策。**

madoka 是围绕 [DSH](https://github.com/deepseek-ai)（DeepSeek Harness）构建的一套协同插件集合。

代码仓库：[snowmiko/magica](https://github.com/snowmiko/magica)

它要解决的核心问题，不是「再做一个看板」，也不是「再接一个聊天机器人」，而是：

> **模型会话已经能干越来越多的事，但产生的文件、评论和数据流也在爆炸式增长。如果每一步都等人逐条审核，人就会成为整个循环里最慢、最同步的卡点。**

因此 madoka 引入 **imp 助手**：它把外部事件接成 issue，管理主 issue 与子 issue（会话任务），自己处理大部分过程问题，过滤中间信息，只把真正需要人拍板的内容暴露给人。

---

## 为什么需要 imp 助手

### 人的位置变了

模型具备执行力之后，瓶颈从「能不能干」变成了「人能不能审得过来」：

```
过去：
  模型输出 → 人逐条阅读 → 人判断 → 人转发 → 下一个模型
                    ▲
                    └── 人卡在每一步

现在：
  imp 助手管理 issue 树、子会话与评论
      ├─ 常规问题：助手自己答
      ├─ 过程信息：留在 issue 里
      ├─ 权限/任务：由子 issue 执行并回传
      └─ 只有关键事项：才升级给人
                    ▲
                    └── 人只在少数高价值节点介入
```

人不是被排除在循环之外，而是从**每个步骤的同步审批者**，变成**少数关键决策的最终权威**。

### imp 助手怎么工作

imp 助手是一个**有自己库、身份和任务树的抽象助手**：

- **接入事件**：IM、工单、CI、监控等外部事件进入共享台账，成为 issue；
- **管理任务**：track（聊天频道 / 讨论组 / 工作组）与常驻主 issue、运行时主会话**严格一对一**；正常情况下一直复用，只有在无法拉起或恢复该常驻 issue/会话时才切换 session + main issue。助手再把活拆成子 issue；每个子 issue 对应一次独立会话任务；
- **处理过程**：子 issue 的提问、进度、权限申请先回到主助手；主助手能答就答，能判断就判断；
- **过滤信息**：过程评论、执行日志、普通产物留在 issue 评论与附件里，不逐条推给人；`imp_response` 是用户可见的出口，没必要的回复用 `silent` 省略；
- **只暴露关键**：验收、权限/提权、预算、跨团队冲突、助手确实无法判断的问题，才通过 IM 卡片或界面交给人。

**过滤不等于隐藏**：原始评论、产物、审批与执行记录仍然保存在共享台账中，可追溯、可回放；只是默认不再要求人逐条阅读。

### 一个判断准则

| 情况 | 谁处理 |
|---|---|
| 常规问答、资料查询、执行路径选择 | imp 助手自己判断，必要时问子 issue |
| 子 issue 的普通提问 | 主助手监听评论并回答 |
| 子 issue 的权限申请 | 主助手判断；无法决定时再转问人 |
| 文件、日志、过程评论、中间产物 | 留在 issue；不默认推送给人 |
| 验收、预算、权限升级、跨团队冲突、助手置信度不足 | **人** |
| 最终验收与关闭 | **人** |

主助手会话默认是 **read-only**：它不能自己直接写文件或跑命令，只能通过派发子 issue 让执行会话动手；主助手自身的提权请求会被拒绝，避免主助手绕过任务树直接改变系统。这一约束也是“过滤与中转”能够成立的安全边界。

### 当前能力与设计目标

**已经落地（imp 抽象助手）**：

- `imp` 助手宿主（`magicaImp`）、`imp-contract` 契约与 `castboard` 控制面；
- 主 issue / 子 issue / 评论 / 交互 / 验收链路；
- 主助手只读、派子 issue、子 issue 权限申请与提问回传；
- 用户提问/审批卡片的推送与回答；
- 飞书单聊/群聊接入、图片/文件/富文本/语音/视频；
- 助手库（persona / memory / skills）与蒸馏馆长；
- 评论作为跨会话、跨实例、可恢复的上下文总线。

**尚未实现（下一步）——多助手协同框架**：

- 让多个业务封装的 imp 助手（超级助手 + 领域场景助手）组成团队，由超级助手统一编排；
- 多个封装助手之间的任务分派、讨论组形态与自动汇总；
- 更确定的升级阈值（什么情况下必须问人）；
- 多助手的预算、并发、成本与可观测；
- 让“随时插话”和“只处理关键决策”同时成立的人机交互。

当前“过滤”主要通过 imp 助手协议、主助手的判断以及 `imp_response` / `silent` 语义实现；后续可以把升级阈值、过滤规则进一步做成确定性策略。

---

## 一条任务的旅程

```
外部系统 / IM / 人
        │ 创建 issue（带 source）
        ▼
  teamwork 共享台账（唯一事实来源）
        │
        ▼
  主 issue ──▶ imp 助手（主会话）
        │              │
        │              ├─ 能在库/台账里查到的，自己处理
        │              ├─ 需要动手的，派子 issue
        │              └─ 需要人拍板的，才推给人
        │
        ├─ 子 issue A ──▶ 执行会话 A ──▶ 评论/产物
        ├─ 子 issue B ──▶ 执行会话 B ──▶ 评论/产物
        └─ 子 issue C ──▶ 执行会话 C ──▶ 评论/产物
        │
        ▼
  子 issue 的专业问题 → 主助手监听、自答或转问用户
  子 issue 的权限申请 → 主助手批准/拒绝/转问
  子 issue 的结论     → 主助手汇总，只把关键信息通过 imp_response 给人
        │
        ▼
  人：验收 / 授权 / 关闭
```

**评论就是总线**：子 issue 的提问、进度、结论都通过评论回传，主助手在评论上回答；因此跨会话、跨实例、断线重连都不会丢失上下文。`interactions` 则把手动确认、提问和审批变成非阻塞事件，不再要求执行者死等。

---

## 架构总览

```
        人（浏览器 / IM）      外部系统（工单 / CI / 监控）      其它 DSH 实例
              │                         │                         │
              │ 只处理关键决策/验收       │ teamwork SDK            │ teamwork SDK
              ▼                         ▼                         ▼
      ┌──────────────────────────────────────────────────────────────┐
      │  事件面  teamwork：项目 / 成员 / 设备 / issue / 评论 / 附件    │
      │  —— 唯一事实来源，append-only，跨实例共享                      │
      └───────────────────────────┬──────────────────────────────────┘
                                  │ issue 事件流
                                  ▼
      ┌──────────────────────────────────────────────────────────────┐
      │  控制面  castboard                                            │
      │  router（协议转换）/ 租约 / 调度 / 重试 / 验收策略             │
      └───────┬───────────────────────────────┬──────────────────────┘
              │ 建卡或直连                     │ 任务 / 评论 / 交互
              ▼                               ▼
      ┌───────────────────────┐      ┌───────────────────────────────┐
      │ 执行面                 │      │ 智能面  imp host               │
      │ agent-dsh / 其它执行者 │      │ magicaImp：助手库 / 通道 / 馆长 │
      │ （spellbook 契约）     │      │ ×N 个助手 × 蒸馏馆长           │
      └───────────────────────┘      └───────────────────────────────┘
```

| 平面 | 负责 | 包 |
|---|---|---|
| 事件面 | 「发生了什么、谁该看到」 | `teamwork` |
| 控制面 | 「谁执行、何时执行、失败了怎么办」 | `castboard` |
| 执行面 | 「真的跑起来」 | `agent-dsh`（+ `spellbook` 的 `AgentExecutor` 契约） |
| 智能面 | 「记住、学会、下次更好」；过滤与拆解过程 | `imp` 宿主 + `imp-contract`（+ `imp-lark` 接入） |

外围还有 `imp-lark` 把飞书接成助手入口，`pwa` 提供独立桌面壳；`rune` / `index` 是不在当前 workspace 的历史独立包。

---

## 四个「多」

| 维度 | 含义 | 承载 |
|---|---|---|
| **多系统** | 每个外部系统都是一个事件源，事件统一成 issue，结果回写到源系统 | `teamwork` + `source` 字典 |
| **多实例** | 多台机器 / 多个工作区 / 多个 DSH 进程共享一份台账，可互相派活 | `teamwork` 设备表 + `castboard` 租约与 runtime |
| **多人** | 账号、项目、成员、可见性、验收归属；谁派的活、谁答的审批都可追溯 | `teamwork` 账号与项目模型 |
| **多助手** | imp 助手已落地；超级助手 / 领域场景助手是带入业务后的 imp 封装实现；多助手协同框架仍是下一步 | `imp` 宿主 + `imp-contract` + 蒸馏馆长 |

它们不是四套东西，而是**同一份台账的四个视角**：一张 issue 上同时写着「来自哪个系统、在哪台机器上跑、谁验收、哪个助手在跟这段对话」。

### 多系统：每个系统都是事件源

「多系统协同」不是把几个服务拼起来，而是：

> **每个系统都是独立事件源；issue 是跨系统流转的事件；执行结果和产物回到源系统能消费的事件流。**

- **保留事件源身份**：issue 带 `source` 与 `sourceInstance`；`source` 必须先在 `dsh_teamwork_issue_source` 里注册；
- **统一事件模型**：IM 消息、工单、CI 结果进入共享库后都是同一种 issue / comment / artifact；
- **不侵入源系统**：外部系统不需要改造成 DSH 插件，只需要接 teamwork SDK 或它的 HTTP 面。

### 多实例：同一份台账，谁在线上谁干活

| 执行形态 | 谁在动 | 典型场景 |
|---|---|---|
| **本机执行** | 当前实例的 Agent 会话 | 本机开发、修 bug、写文档 |
| **跨机派活** | 目标实例的 Agent 会话 | 让另一台机器（或另一个人）执行 |
| **Runtime 直连** | 目标实例的 shell | 只读检查、临时命令、探活 |

`runtime` 不建 task、不起会话、不过 router，把「远程执行一次命令」做成共享库里的可审计事件，而不是一条黑色 RPC（带 cwd / permission / sandbox 三道闸门）。

### 多人：账号、项目与归属

- `teamwork` 自带账号体系：第一个注册的账号成为 `administrator`，其余按项目成员管理；
- 项目有可见性（`private` / 团队）与成员上限，issue 归属到人；
- 审批与提问的归属是**人**，不是进程：答案可以来自另一个会话、另一台实例、另一个账号；
- 服务默认只绑回环——它是「指导性服务」而不是访问控制网关，跨机请走 SSH 隧道或反向代理。

---

## 多助手：一个 imp 抽象助手，多种业务封装

> **超级助手、领域场景助手都不是第二套/第三套助手实现。**
> 它们都是**带入一定业务后的 imp 助手**：同一个抽象契约、同一个宿主、同一套库与 issue/评论/交互链路，只是封装了不同的业务模板、persona、skills、工具面、通道与编排配置。

### 超级助手 / 领域场景助手 = 带入业务的 imp 封装实现

| 封装实现 | 带入的业务 | 典型配置 |
|---|---|---|
| **领域场景助手** | 某个业务领域的专业角色 | 领域人格、领域技能与通道、工具面、知识库、领域验收口径 |
| **超级助手** | 多助手协同的管控业务 | 只读主会话、派子 issue、监听评论、处理提问/权限、过滤过程、升级给用户 |

二者的共同点：

- 运行时仍然是 imp 助手宿主，**不新增第二套助手运行时**；
- 仍然使用同一套 `apps / tracks / messages / interactions / templates / distillChannels` 能力面；
- 仍然受同一套权限边界与共享台账约束；
- 区别只在“带入了什么业务”：人格、技能、工具、通道、模板和编排配置。

### 1. 抽象助手：契约 + 独立宿主

```
你的场景插件 ──import type──▶ imp-contract（契约，类型与常量）
       │                              ▲
       └── ctx.magicaImp ─────────────┘ implements：imp host
```

- [`imp`](packages/imp/host/) 是助手宿主，通过 `ctx.provide('magicaImp', …)` 提供能力面：
  `apps` / `tracks` / `messages` / `interactions` / `templates` / `channels` / `integrations` / `contexts`；
- [`imp-contract`](packages/imp/contract/) 只放 service 定义与共享类型，
  接入方不直接 import 实现；
- 接入方（`imp-lark`，或后续的 QQ / 微信 / 钉钉 / 内部工单桥）通过 `magicaImp` 服务协作，
  宿主不在就降级，绝不抛错。

**一个助手 = 一个库目录 + 平台侧身份**。库就是它的全部记忆：

```
$DSH_HOME/storages/imp/partner/<appId>/
├─ persona/
│  ├─ person.md          # Base persona: set at creation, then human-owned
│  ├─ character.md       # Traits: one durable trait per line
│  ├─ discipline.md      # Rules: required and forbidden behavior
│  ├─ goals.md
│  ├─ places.md
│  └─ relationships/
├─ memory/
│  ├─ index.md           # Directory: read this first to find your way
│  ├─ lessons.md · errors.md
│  ├─ topics/ · projects/
│  └─ events/<月>/<日>.md
├─ skills.json           # Skills: name plus a one-line description
├─ issues.json           # 子 issue 记录/关联（持久化，不随会话切换丢失）
├─ docs/ …               # Custom channels declared by the plugin (optional)
├─ queue/<channel>.jsonl # 待蒸馏队列（只追加）
└─ attachments/
```

### 2. 领域场景助手封装实现 = 模板 + 人格骨架 + 自定义通道 + 工具面

| 要素 | 做什么 | 用到的契约 |
|---|---|---|
| **模板** | 一个平台一个 `label`，定义名字、描述、默认人格 | `templates.publish({ templateId, label, name, persona, channels })` |
| **人格骨架** | 建助手时落 `persona/*.md`；不填就留**空文件**给用户自己写 | `apps.create({ persona })` |
| **自定义通道** | 声明这类助手额外维护哪些库路径、模板文件、蒸馏指引 | `distillChannels.register({ id, targets, guidance, templates, summary, renderContext, renderProtocol, toolHint })` |
| **工具面** | 它该有哪些工具/技能（由 DSH tools 与助手/插件能力面控制） | `rune` 是不在当前 workspace 的历史独立包 |

举例，三种领域场景助手可以共存于一个宿主：

```
文档助手   通道 docs/     → 蒸馏去写 docs/ 下的规范、索引
运维助手   通道 runbooks/ → 蒸馏去写故障处置手册、常见错误
需求助手   通道 briefs/   → 蒸馏去写需求澄清模板、验收口径
```

它们共用同一个蒸馏机制、同一套台账、同一个「谁派的活」链路，但**各自的库互不串味**。

### 3. issue 是助手的工作单元

助手不是在真空中聊天——它派活走的就是看板链路：

```
用户在飞书说「帮我把登录超时修了」
  → 助手用 castboard_issue 建一张主 issue（带 source / 工作区 / 验收策略）
  → 需要动手时派子 issue → router / 执行会话干活 → 子 issue 回传结论
  → 主助手筛选、汇总，用 imp_response 把关键结果复述给用户
  → 需要人拍板的提问/审批，才变成卡片或界面待决项
```

于是「聊天里说的」和「看板上跑的」是**同一批东西**：看板上的「待办 / 进行中 / 待验收」，
就是他跟你聊出来的任务；子 issue 的执行记录、权限申请和产物也都能在同一张台账里回放。

### 4. 自学习 ↔ 自蒸馏：一次闭环

```
      ┌──────────────────────── 一次协作 ────────────────────────┐
      │  issue → 执行（Agent 会话 / 跨机 / runtime）              │
      │      → 结论与产物写回 issue 评论                          │
      │      → 助手顺手 imp_note 记一条（task/reflection/person/  │
      │        trait/skill）                                     │
      └───────────────────────────┬──────────────────────────────┘
                                  │ 追加写入
                                  ▼
              partner/<appId>/queue/<channel>.jsonl（只追加）
                                  │
                                  ▼  馆长每小时一拍（首拍 +15s）
                     ┌──────────────────────────┐
                     │ 馆长会话：一个通道一批    │
                     │ 失败退避 30s，连错 3 次停 │
                     └────────────┬─────────────┘
                                  │ 按通道的 writes 落盘
                                  ▼
        persona/ · memory/ · skills.json · docs/ …（下一轮作为上下文注入）
```

几个别误解的点：

- **蒸馏不是「聊天记录归档」**：它按通道重写结构化文档（性格、纪律、经验、主题、技能），
  下一轮注入的是提炼后的摘要，不是原始对话；
- **`person.md` 永不蒸馏**：它不在任何通道的 `writes` 里，只来自创建参数，之后归人；
- **没积压就不开会话**：队列是游标消费，空拍直接返回，不会为了「跑一下」白烧一次会话；
- **多助手互不干扰**：每个助手自己的库、自己的队列、自己的馆长进度（`curator.json`）。

### 5. 多助手的基础能力：共享台账与能力分工

- **同一份台账**：A 助手建的 issue，B 助手能看到（取决于项目可见性），也能接着干；
- **能力可以分工**：文档助手只拿文档类工具、运维助手只拿终端类工具（由 DSH 工具权限与助手配置控制）；
- **人是最终权威**：人格底座、验收结论、审批答案都归人；助手只能往库里写它被允许写的路径。

这些是 imp 抽象助手/宿主已经提供的基础能力；让多个业务封装助手按角色组成团队、由超级助手统一调度的协同框架仍未实现（见下一节）。

### 6. track、常驻会话与主 issue 严格一对一

- **track** 是助手面向外部的工作通道：一个聊天频道、讨论组或工作组；
- **一个 track 严格绑定一个常驻主 issue 和一条运行时主会话**，不是每条消息新建 issue/session；
- 正常情况下持续复用这个常驻 issue/会话；只有在主 issue/会话**无法拉起或恢复**时，才会切换到新的 session + main issue；
- **子 issue 记录持久化在助手目录（如 `issues.json`）**，不随主会话切换而丢失；
- 上下文压缩：当前使用通用压缩；**更面向助手的专用压缩策略正在设计**，重点保留任务树、关键结论、未决交互和助手记忆，而不是简单截断聊天记录。

---

## 多助手协同框架（未实现）：把业务封装的 imp 助手组织成团队

> **imp 抽象助手已经实现；超级助手、领域场景助手是带入业务后的 imp 封装实现**；这里尚未实现的是把这些业务封装组织成团队的“多助手协同框架”本身。
> 即：让多个带入业务的 imp 封装（超级助手 + 领域场景助手）通过统一编排、讨论组、任务分派与升级规则协作，而不是再造一种助手。

### 目标形态：一条 issue 的旅程

一个需求事件进来，归属到团队但**没分到人**——系统不急着找人，而是把这条 issue 变成一个「讨论组」，由超级助手接管：

```
事件（issue：归属团队，未分人）
   │
   ▼
超级助手（作为一个带入协同业务的 imp 封装，挂在某个人的某个实例上）
   │
   ├─① 派给「需求调研设计助手」
   │      ├─ 处理中需要与开发对齐 ──▶ 评论超级助手 ──▶ 中转发给开发助手
   │      └─ 产出：设计文档 + 交付件 ──▶ report 回评论
   │
   ├─② 超级助手读设计 → 拆分 → 建子 issue → 分发给 N 个「开发助手」
   │      ├─ 开发助手提问 ──▶ 超级助手自答；答不了才升级给人
   │      ├─ 需要设计澄清 ──▶ 超级助手中转给设计助手
   │      └─ 各自完成 ──▶ report 回各自子 issue
   │
   ├─③ 汇总 → 派给「测试助手」
   │      └─ 缺陷 ──▶ 回流给对应开发助手（带原始复现与产物）
   │
   └─④ 全绿 → 交人验收 ←── 整条链路上唯一必须打扰人的一步
```

### imp 抽象助手已经提供的地基

| 需要的能力 | 已有的东西 |
|---|---|
| 工作单元与拆分 | issue / 子 issue / 依赖 / 状态机（`castboard`） |
| 助手之间的通信 | 评论作为上下文总线（append-only、跨会话、跨实例） |
| 角色化（设计 / 开发 / 测试） | 每个助手一套独立库：persona / memory / skills（`imp`） |
| 提问与审批 | `interactions` + 评论控制协议（`requested` / `answered`） |
| 权限隔离 | DSH 工具权限 / 子 issue 显式权限 |
| 多实例 | `teamwork` 设备表 + 跨机派活 + runtime 直连 |
| 过滤与升级 | 超级助手处理常规问题；`ask_user_question` 只把关键问题推给人 |

### 协同框架还缺什么（后续工作从这里开始）

- **编排层**：谁决定「下一个该谁」——固定状态机？规划器？还是显式 DAG？
- **升级策略**：置信度从哪来（自评？交叉验证？历史成功率？），阈值谁定、怎么调；
- **讨论组形态**：评论已经是总线，但还没有「组」的概念——多人 + 多助手同场时，谁看得见谁；
- **成本与限流**：N 个助手各开一个会话，token 是真金白银，需要预算与并发上限；
- **可观测**：一条 issue 上要能一眼看出「谁在等谁、卡在哪一步」；
- **人的位置**：验收和关键授权之外，人是否还需要一个「随时插话」的入口（当前答案是需要）。

---

## 包地图

当前 `packages/` workspace 中有 20 个发布包，统一版本 `0.2.1-alpha.12`：

| 包 | 作用 | 形态 | 版本 |
|---|---|---|---|
| [`dsh-magica-castboard`](packages/suite/) | 顶层 suite 安装包：带上 teamwork / spellbook / agent / imp / castboard 组件 | 插件/安装壳 | `0.2.1-alpha.12` |
| [`dsh-magica-imp-lark`](packages/imp/lark/) | 飞书接入：单聊/群聊、附件、卡片交互 | 插件 | `0.2.1-alpha.12` |
| [`dsh-magica-pwa`](packages/pwa/) | DSH Web 桌面壳 + 壳内设置 tab；独立插件，不注册 Cordis 服务 | 插件 + 桌面壳 | `0.2.1-alpha.12` |
| [`dsh-magica-agent-dsh`](packages/agent/dsh/) | 执行面：把 DSH 会话实现成 `AgentExecutor` | 插件 | `0.2.1-alpha.12` |
| [`dsh-magica-imp`](packages/imp/host/) | IM 助手宿主、curator、gateway、设置页 | 插件 | `0.2.1-alpha.12` |
| [`dsh-magica-castboard-host`](packages/castboard/host/) | 看板控制面：services、ledger、routes、本地生命周期 | host 服务 | `0.2.1-alpha.12` |
| [`dsh-magica-castboard-client`](packages/castboard/client/) | 看板 Web 客户端：board、issue drawer、interactions | 客户端/UI | `0.2.1-alpha.12` |
| [`dsh-magica-castboard-contract`](packages/castboard/contract/) | castboard host 的 service 定义与共享类型 | 契约/类型 | `0.2.1-alpha.12` |
| [`dsh-magica-teamwork-sdk`](packages/teamwork/sdk/) | `ctx.teamwork` protocol provider（local/remote） | SDK/provider | `0.2.1-alpha.12` |
| [`dsh-magica-teamwork-server`](packages/teamwork/server/) | 本地 teamwork HTTP 服务 | 本地服务 | `0.2.1-alpha.12` |
| [`dsh-magica-teamwork-store`](packages/teamwork/store/) | SQLite store、迁移与仓储 | 存储 | `0.2.1-alpha.12` |
| [`dsh-magica-teamwork-auth`](packages/teamwork/auth/) | 出站 teamwork 认证 headers provider | 运行时库 | `0.2.1-alpha.12` |
| [`dsh-magica-teamwork-client`](packages/teamwork/client/) | teamwork 客户端页面与 tab 注册表 | 客户端/UI | `0.2.1-alpha.12` |
| [`dsh-magica-teamwork-login`](packages/teamwork/login/) | 可选默认账号登录/注册/改密实现 | 运行时库 | `0.2.1-alpha.12` |
| [`dsh-magica-teamwork-contract`](packages/teamwork/contract/) | teamwork 协议类型、端点表、共享配置 | 契约/类型 | `0.2.1-alpha.12` |
| [`dsh-magica-agent-executor`](packages/spellbook/agent-executor/) | AgentExecutor 注册表与会话台账 provider | 运行时库 | `0.2.1-alpha.12` |
| [`dsh-magica-event-log`](packages/spellbook/event-log/) | NDJSON 诊断日志与 bug-report export | 运行时库 | `0.2.1-alpha.12` |
| [`dsh-magica-toolkit`](packages/spellbook/toolkit/) | path / HTTP routing / 有界 fetch / workspace helpers | 运行时库 | `0.2.1-alpha.12` |
| [`dsh-magica-spellbook-contract`](packages/spellbook/contract/) | spellbook suite 的 service 契约与共享类型 | 契约/类型 | `0.2.1-alpha.12` |
| [`dsh-magica-imp-contract`](packages/imp/contract/) | imp 助手宿主与 access 插件的 service 定义 | 契约/类型 | `0.2.1-alpha.12` |

> 重构前的根目录独立包 `dsh-magica-rune`、`dsh-magica-index` 不在当前 `packages/` workspace 内，不随本次 workspace 发布。预留的 imp-qq/imp-wechat/agent-claude/agent-codex 也没有当前 workspace 发布包。

### 依赖方向

本仓库是 pnpm monorepo；内部依赖全部在包内写成 `workspace:*`，由 pnpm 在发布 tarball 时改写为具体版本。顶层 `@meiyukichan/dsh-magica-castboard` 是用户安装入口，会通过依赖闭包带上 workspace 内的 teamwork / spellbook / agent / imp / castboard 组件，用户不需要逐个安装内部包。

完整依赖图与发布顺序见 [release-process.md](docs/release-process.md#2-依赖顺序)。

---

## 安装

### 只要任务看板（含跨机派活）

```bash
dsh plugin --profile web add @meiyukichan/dsh-magica-castboard
```

会带上 workspace 内的 teamwork / spellbook / agent / imp / castboard 组件。重启 `dsh web` 后从侧栏进看板。

### 在飞书里跟助手说话

```bash
dsh plugin --profile web add @meiyukichan/dsh-magica-castboard   # Host (board + assistant capabilities)
dsh plugin --profile web add @meiyukichan/dsh-magica-imp-lark    # Lark integration
```

重启后：设置 → **飞书助手** → 创建助手（填名字、扫码）→ 在飞书里搜到机器人开单聊或拉进群。
细节见[飞书接入文档](packages/imp/lark/README.md)。

### 桌面壳

```bash
dsh plugin --profile web add @meiyukichan/dsh-magica-pwa
```

重启后桌面会有 `DeepSeek Harness Pwa.exe`，由它拉起 `dsh web` 并提供原生窗口；标题栏 `⋯ → 设置` 是壳内设置 tab。

---

## 测试与文档

- 飞书助手全链路测试手册：[lark-e2e-test-plan.md](docs/e2e/lark/lark-e2e-test-plan.md)
- 2026-12-25 实机测试报告：[lark-e2e-test-report-2026-12-25.md](docs/e2e/lark/lark-e2e-test-report-2026-12-25.md)
- PWA 桌面壳 E2E / 压测指南：[pwa-e2e-guide.md](docs/e2e/pwa/pwa-e2e-guide.md)
- PWA 2026-12-25 压测记录：[pwa-e2e-report-2026-12-25.md](docs/e2e/pwa/pwa-e2e-report-2026-12-25.md)
- Castboard E2E 指南：[castboard-e2e-guide.md](docs/e2e/castboard/castboard-e2e-guide.md)
- Castboard 2026-12-25 结果：[castboard-46-results-2026-12-25.md](docs/e2e/castboard/castboard-46-results-2026-12-25.md)
- 发布流程与版本顺序：[release-process.md](docs/release-process.md)
- Service 化重构方案（imp / host / client）：[service-refactor/README.md](docs/service-refactor/README.md)
- Castboard 拆分与设计：[05-castboard-split.md](docs/service-refactor/05-castboard-split.md)
- Suite 安装包与 imp 包拆分：[12-suite-installer-and-imp-packages.md](docs/service-refactor/12-suite-installer-and-imp-packages.md)
- super-imp 设计文档：[super-imp/README.md](docs/super-imp/README.md)

## 各包一句话

- **castboard** — 顶层 suite 安装包；看板控制面/客户端拆到 castboard-host / castboard-client，契约在 castboard-contract。五个机制：issue 是事件源、
  router 是协议转换器、评论是上下文总线、interaction 是非阻塞事件、runtime 是跨实例直连 RPC。
- **imp** — IM 助手宿主（curator / gateway / 设置页）；类型契约在 `imp-contract`。
- **imp-lark** — 飞书接入。
- **teamwork** — 事件面服务与 SDK，已拆为 contract / store / server / sdk / auth / client / login。
- **agent-dsh** — 执行面：把一张卡片变成一次 DSH 会话，写执行报告、回传结论。
- **spellbook** — 拆为 contract + toolkit / event-log / agent-executor 运行时插件，不再是单包 SDK。
- **rune** — 能力管理：按工作区开关工具与技能；当前不在 `packages/` workspace。
- **pwa** — DSH Web 的桌面壳与壳内设置 tab；独立插件，不注册 Cordis 服务。

---

## 版本策略

- 主版本 `0.2` 跟随 DSH 的 `0.2.x`；编译/测试基线为 DSH `0.2.1-rc.5`；
- 当前 `packages/` workspace 的 20 个包统一走 `0.2.1-alpha.N`；根包 `@meiyukichan/madoka-root` 是 private，不发布，版本同步；
- `rune` 单独走 `0.2.0-alpha.N`；`index` 属于只维护的 `0.1.2` 线；两者都不在当前 workspace；
- peer 区间覆盖三条线：
  `>=0.2.0-rc.2 <0.3.0-0 || >=0.2.1-rc.5 <0.3.0-0 || >=0.2.2-rc.1 <0.3.0-0`；
- 内部依赖统一写 `workspace:*`；`pnpm publish` 会在 tarball 中改写成具体版本，不需要切 `link:` / `^版本`；
- 不写 `engines.dsh`：那会让兼容闸只校验这一条、跳过逐包 peer。

---

## 开发

本仓库是 **pnpm workspace**（`pnpm-workspace.yaml` 匹配 `packages/*/*`、`packages/suite`、`packages/pwa`），根目录统一安装和锁依赖：

```powershell
pnpm install
pnpm -r --if-present build
pnpm -r --if-present test
pnpm -r --if-present typecheck

# 单包
pnpm --filter @meiyukichan/dsh-magica-pwa build
pnpm --filter @meiyukichan/dsh-magica-pwa test
```

构建产物约定：`lib/` 下只有 `index.js` / `client.js`（压缩）+ 类型声明，**不产出 `*.js.map`**；
client bundle 是 lazy-CJS 闭包（`window.__ModuleLoader__.load(...)`）。PWA 的 `build` 会额外执行 `cargo build --release`，并把桌面壳复制到 `build/` 与桌面；运行中的壳会占用桌面 exe，构建前先关闭，或设置 `DSH_PWA_SKIP_DESKTOP_COPY=1` 只生成包产物。

## 许可

[MIT](LICENSE)
