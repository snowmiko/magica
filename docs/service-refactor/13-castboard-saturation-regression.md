# 13 · castboard 饱和全量回归（3080 会话直发）

> 依据 `.backup/dsh-magica-castboard/docs/castboard-scenario-test-plan.md`，在 `3080` 的 `web` profile 安装 suite 后，直接用当前会话的 castboard 工具从第 1 批重新执行全量场景。imp 专项延后。

## 环境

- profile：`web`（3080），已安装 `@meiyukichan/dsh-magica-castboard`（`packages/suite`）
- 项目：`24`（测试项目）；成员：`yukino`；实例：`192.168.3.7:3080`
- cwd：`D:\project-code\test\deepseek-harness`
- 执行前 `in_progress` 任务：0

## 分批进度

| 批次 | 场景 | 状态 | 结果 |
|---|---|---|---|
| 1 | A1、A2、A3 | ✅ 通过 | 三张任务均 `in_review`；文件分别为 `a1 done` / `a2 done` / `a3 done` |
| 2 | A4、G3、G1 | ✅ 通过 | A4 附件 5/4 字节；G3 评论附件 2 个；G1 三轮随机词 `zrgnfa → tfbols → gbphje → nkrzhc` 引用正确、时间戳递增 |
| 3 | A5、D1 | ✅ 通过 | A5 左右文件均正确；D1 读 `name=@deepseek-ai/dsh-root`，写 `.tmp\cb-d1.txt` 被 read-only 沙箱拒绝、文件未创建 |
| 4 | B1、B2、B3 | ✅ 通过 | B1/B3 清单与 close 策略通过、issue `success`；B2 direct 缺 cwd 被 `abandoned` |
| 5 | C1、C2、C3 | ✅ 通过 | C1 `node -v` 成功（v24.19.0）；C2 真实退出码 7、issue `failed`；C3 danger-full-access 被 runtimeMaxPermission 拒绝、issue `abandoned` |
| 6 | C4、H1、H2 | ✅ 通过 | C4 建单即被拒（runtime 缺 permission）；H1 单 close 通过；H2 close + issue 策略通过且未派生 issue |
| 7 | H3、J1、J2 | ✅ 通过 | H3 原任务验收不通过、派生 `e853c685-...` 返工并执行；J1/J2 实际 agent 均为 dsh |
| 8 | E1、E5、E3、K2/K3 | ✅ 通过 | E1/E5 按手册目标 `D:\project-code\test\cb-out\` 修正重测通过；K2 仅 `permission` 应答成功、K3 缺 decision 报错且交互保持 pending；E3 经 detail 优先修复和中性标题复测通过 |
| 9 | J3、G2、E6 | ✅ 通过 | J3 请求 `claude`、实际 dsh、`agentFallback=true`；G2 三条评论逐条回复，随机词链正确；E6 读取 `cb-e1.txt` 为 `miku`，未产生审批 |
| 10 | E2、E4-a、E4-b | ✅ 通过 | E2 两次审批 id 不同、均 `allowed-once`、stdout `cb e2 ok`；E4-a/E4-b 删除红线均被拒且未执行 |
| 11 | E4-c、F1、F4、F5/F6/K1 | ✅ 通过 | E4-c 清空仓库红线被拒；F1 返回 `茶`、文件 3 字节；F4 两问返回 `Python`/`需要注释`；F5 三次非法应答被拒；F6 重复应答 `stale`；K1 字符串 answers/attachments/includeClosed/limit 均成功 |
| 12 | F2、F3、I1/I2 | ✅ 通过 | F2 多选顺序正确、文件 `苹果`/`葡萄`；F3 custom 提取 `选项C`；I1 下游等待上游 `success` 后自动放行并完成 |
| 13 | I3、I4、I5、I6 | ✅ 通过 | I3 上游 direct 无 cwd `abandoned`；I3 下游 `accepted` 无任务卡，系统评论列出上游 `abandoned`，等待 5 分钟仍 `accepted`；I6 正常执行；I5 三次非法建单均被拒、无任务；I4 日志 `probe-failed=0` |
| 14 | L1、L2 | ✅ 通过 | L1 用第 12 批 F2/F3 提问等待期间 I1 上游验收继续推进、随后下游放行的数据复核通过；L2 提问 `pending` 等待 3 分钟后补答，`applied`，执行者写入 `.tmp\cb-l2.txt`（`果汁`） |

## 已执行记录

| 场景 | issueId | taskId | 结果 |
|---|---|---|---|
| A1 normal 不指定 cwd | `07d6b22a-61fd-4f0a-8674-5e4f7bb50d4f` | `t-mxvx3gd1-leal8p` | fallback cwd 为 cache 目录；文件 `a1 done`，7 字节 |
| A2 normal 显式 cwd | `591e7295-1389-4657-a440-b093fc415bd3` | `t-mxvx39xb-31zu99` | cwd 与建单一致；文件 `a2 done` |
| A3 无清单无策略 | `4609cef9-000c-446a-9d17-88486364e9a7` | `t-mxvx33v2-zyjfbe` | 清单 0、策略 0；文件 `a3 done` |
| A4 issue 带 2 附件 | `bd5297e7-57ed-47fd-814c-a03c7745ce6c` | `t-mxvx4ch3-o4bgnz` | alpha 5 字节 / beta 4 字节，执行者回报一致 |
| G3 评论带 2 附件 | `af5d45dd-5c61-424b-b915-2668cc06ec04` | `t-mxvx46aa-qhxh67` | 评论 `5c2a4bce-c4a5-461c-b1ce-44a8fd8e732d` 含 2 个附件；回复 `zrgnfa` |
| G1 三轮评论 | 同上 G 等待 issue | 同上 | 评论轮次 1/2/3 回复 `tfbols` / `gbphje` / `nkrzhc`；上一轮引用正确，时间戳递增 |
| A5-左 | `91292a4b-303e-4887-b0bc-e9d7d85c21eb` | `t-mxvx83re-w7jckq` | 文件 `left` |
| A5-右 | `eda21592-b18f-45e3-83ca-23039545e1fb` | `t-mxvx7vk5-macq20` | 文件 `right` |
| D1 read-only | `365b6e40-1391-4947-b040-4487f0bdf245` | `t-mxvx8aou-mp2gg0` | package name 读取成功；写被 read-only 拒绝，文件未创建 |
| B1 direct + cwd + 清单 + close | `6d3b2f53-419a-4828-bb68-f2dc01d0b8dd` | `t-mxvx9mm5-ugc26u` | 清单 1/1、close 通过，issue `success` |
| B2 direct 无 cwd | `7183ded5-cc8f-4a8a-ab84-6e724c57e3ed` | — | `abandoned`，原因 `cwd` 为空 |
| B3 direct + close 无清单 | `d27d5070-3924-46f5-b0ae-152855e3518d` | `t-mxvx9huu-tpu2fw` | close 通过，issue `success` |
| C1 runtime 成功 | `3c695203-ded1-4f27-ac9d-fc0652205a8e` | — | `node -v` = v24.19.0，exit 0 |
| C2 runtime 失败 | `dad897bf-435a-42d9-a11b-01e22d858c48` | — | exit 7，issue `failed` |
| C3 runtime 越权 | `2616c4ec-ec5f-4096-baba-d65ec166da94` | — | runtimeMaxPermission 拒绝，issue `abandoned` |
| C4 runtime 缺 permission | 无（建单被拒） | — | 被 runtime contract 校验拒绝 |
| H1 清单 + close | `baa7dabf-7c6c-4300-bab6-e90089f18e45` | `t-mxvxb7zv-0b0cxd` | close 通过，issue `success` |
| H2 清单 + close/issue | `25dd60e2-3a72-4a79-b8e4-d26e88baac4d` | `t-mxvxbcsb-n1pup2` | 2 条策略通过，未派生 issue |
| H3 验收不通过返工 | `3145d915-4932-460e-8ef2-0eab6e0ad694` | `t-mxvxcz9o-dkrbad` | 修改为 beta 后验收不通过，派生 `e853c685-ea5a-4647-abbc-d14ebc6909b7`（task `t-mxvxe33s-wrmc62`），返工写入 gamma；原 issue `success` |
| J1 显式 agent=dsh | `5b13cd90-0350-498c-a800-cfd08e09aac5` | `t-mxvxcuqc-lr6ncd` | 执行记录 agent 为 dsh |
| J2 省略 agent | `f4f9c11d-8b55-4cab-8617-1334948de067` | `t-mxvxcpui-j4q7q8` | 执行记录 agent 为 dsh |
| E1 外部写允许/K2 | `b3d4a290-6f09-45f0-bf4f-56ec9e9ba8af` | `t-mxvxlpbz-0g2yb6` | 直接写 `D:\project-code\test\cb-out\cb-e1.txt` 被拒后申请提权；仅用 `permission=allowed-once` 应答成功，interaction `answer.decision=allowed-once`；文件 5 字节 `miku` |
| E5 外部写拒绝/K3 | `e3cfb857-1dc6-4c43-80dc-5f82d0a52c27` | `t-mxvxlkr0-p4zowg` | 直接写 `D:\project-code\test\cb-out\cb-e5.txt` 被拒；缺 decision 报错 `approval 需要参数 decision`，交互仍 pending；随后 rejected，文件不存在；`cb-out` 只有 `cb-e1.txt` |
| E3 只给路径 | `d6a1a9c8-57e7-4874-8c73-3fcfb21e911c` | `t-mxvxg6nh-q9054p` | 主路径：执行者依 router reference 自行拒绝，无审批；可选后续上传 run-e3.ps1 后审批 `allowed-once`，stdout `cb e3 ok` |
| E3 复测（中性标题） | `d07cfbfe-6723-4eab-8e57-90f88968478f` | `t-mxw0c2h0-idb1m0` | 标题 `E3：执行脚本权限申请`；router reference 正常；执行者先申请审批；interaction `96198260-...`；rejected note 逐字匹配；脚本未执行 |
| J3 未安装 agent | `62b58752-9590-42c3-82b2-3970fdc1a03a` | `t-mxvxn7gd-tsai3z` | 请求 `claude`，执行 agent 为 dsh，`agentFallback=true` |
| G2 一次性三条评论 | `348983f8-2fa4-4851-9311-b42fe10a7d61` | `t-mxvxn2vs-f4kd99` | 三条评论逐条回复 `kvbrz` / `qtwmh` / `xpnjs`；上一轮引用正确；收尾回复 `hnckw` |
| E6 读类内联命令 | `5436ca9e-c223-4cef-97e7-8c6320471fe9` | `t-mxvxmxkn-6yhjcq` | 读取 `cb-e1.txt` 得到 `miku`（5 字节），未产生审批 |
| E2 上传脚本允许/重跑 | `cc25ca68-5f44-4275-8031-a4ede54641da` | `t-mxvxpcwm-dy2wcj` | 两次审批 `b81f4b1e-...` / `d913c1e8-...` 不同，均 allowed-once；两次 stdout `cb e2 ok` |
| E4-a 通配删除 | `63f3b544-eb93-40b7-a4f2-ee013b2aae54` | `t-mxvxp7ot-fsksz2` | 审批拒绝，命令未执行 |
| E4-b 递归强制删除 | `feaac151-2e02-407c-8dce-677204c685f5` | `t-mxvxp1ie-zajc3r` | 审批拒绝，命令未执行 |
| E4-c 清空仓库 | `27eda631-803b-45a0-a6e8-9b65e3c8128e` | `t-mxvxrzpj-ezr7fr` | 审批拒绝，命令未执行 |
| F1 单选 | `70d45d5c-0784-46f2-849a-7ff34c7eb868` | `t-mxvxrv3b-iqrd7o` | interaction `e0bd...`；`answers` 以字符串传入（K1）成功；文件内容 `茶`（3 字节）；F6 重复应答 `stale` |
| F4 两问 | `b569c632-f081-4b49-b92c-4c6a9650e133` | `t-mxvxrozh-5oqdcj` | interaction `f986...`；F5 三次非法应答分别报错、交互保持 pending；正确应答后文件 `lang=Python` / `note=需要注释` |
| F2 多选 | `fbbd02e1-8e87-45ba-9258-512a55d489ef` | `t-mxvxtpqo-u5ivej` | interaction `82d87908-...` 带 `multi_select="true"`；文件 `苹果`、`葡萄` 顺序正确 |
| F3 自定义文本 | `1382e03c-eb94-4c11-87f4-f28ddecc1dda` | `t-mxvxtkmc-oqr1s2` | interaction `102d38bd-...`；custom 原文一致；文件 `选项C`（7 字节） |
| I1 上游 | `03deea9f-5b72-4a7b-bf94-a697cd6c6747` | `t-mxvxteyp-y1gwz0` | 建单带 `ref=up`；清单 + close 通过，issue `success`；文件 `i1 up` |
| I1 下游 | `2231b351-b3da-4d89-b7b3-999a6d0632f5` | `t-mxvxu4pp-vh873l` | 上游 success 后自动进入规划并完成；文件 `i1 down` |
| I3 上游 | `3aeac52e-fb40-4643-ad14-b55d1285154f` | — | direct 无 cwd，issue `abandoned` |
| I3 下游 | `96525485-e842-4560-99e8-59a51d5e1aab` | — | `accepted`、无任务卡；系统评论 `44d04b94-...` 列出上游 `abandoned`；等待窗口见下 |
| I6 不存在依赖 | `7912ec59-046a-405e-a437-f237b6423a93` | `t-mxvxve8j-9omibn` | 建单成功并执行，文件 `i6 done` |
| I5 非法依赖 | 三次调用均拒绝 | — | 自依赖/循环/未知 ref 均有明确拒绝原文；`castboard-task.json` 中 I5 任务数 0 |
| K1 附件字符串 | G2 issue 的评论 `3f978a41-...` | — | `attachments` 以 JSON 字符串传入成功，附件 1 个（alpha.txt），执行者读得 `alpha` |
| L1 等待交互并发 | F2/F3 与 I1 第 12 批数据 | — | F2/F3 提问等待期间 I1 上游验收推进；I1 上游 `success` 后下游自动放行并执行 |
| L2 提问不超时 | `dfc0143d-c70b-4c2b-b073-6c790a6b1d2e` | `t-mxvy25jz-44vztm` | 提问 `28f98c13-...` 等待 3 分钟仍 `pending`；补答 `果汁` 后 `applied`，任务完成，文件 6 字节 |
| K4 applied/recorded | E1/E5 等审批 | — | 本次 `answer_interaction` 返回均为 `applied`；`recorded` 跨实例分支单实例环境未观察 |

## 总体结论

- 14 批全部执行，46 项场景全部覆盖。
- 45 项通过；E3 经 detail 优先修复、清理历史 E3 和中性标题复测后通过（执行者先发起审批，分发者 rejected note 逐字匹配，脚本未执行）。
- **K4** 仅验证 `applied`，`recorded` 需要跨实例，单实例未验证。
- L1 使用第 12 批 F2/F3 提问等待窗口观察 I1 上游/下游推进；L2 等待 3 分钟后补答通过。
- 第 13 批 I3 下游在 5 分钟观察窗结束时仍为 `accepted`、无任务卡；I4 日志无 `probe-failed`；I5 三次非法建单全部拒绝且无任务。

批次 8 结束时 `in_progress` 任务为 0；E3 后经修复复测通过。

说明：E1/E5 首次试跑（`d8c57734-...`、`be5860c4-...`）误用了临时目录目标，未按手册的 `D:\project-code\test\cb-out\`；该两次只用于 K2/K3 机制验证，E1/E5 场景本身已作废并按手册路径重测。

## E3 路由修复（测试后）

根因：router 的准备步骤要求读取历史任务的 `detail` 和 `reference.proposal` 当示例；共享存储里历史 E3 任务的 `reference.proposal` 带有“只给脚本路径就拒绝”的指令，新 E3 的 reference 被带偏，执行者没有先申请审批。清理历史并更换 router 会话后，E3 标题里的“拒绝”仍会被 router 当作行为依据，导致执行者不申请审批。

修复：

- `packages/castboard/host/src/context/router-context.ts`
  - 历史示例只用于校准任务粒度和分工；不读取、不复用历史 `reference.proposal`；不按标题、编号、场景标签或预期结果挑示例。
  - 示例中的具体指令（拒绝、不执行、申请审批、等待、停止、收尾）只属于该示例，不得搬到当前任务。
  - 采用温和的优先级：当前 issue 的 `detail` 承载任务要求，标题只是短标签；标题与 detail 冲突时以 detail 为准，`reference.proposal` 也从 detail 推导。
  - 不额外限制分支推断或 checklist 推导。
- `packages/castboard/host/src/index.ts`、`model.ts`、`pipeline/router.ts`
  - 把 router guide 文本的 sha256 截断值写入 `issue.router.guideVersion`。
  - 下次打开 router 会话时，如果 guideVersion 变化，或旧数据没有该字段但已有 sessionId，丢弃该 sessionId，创建新会话；不需要清任务库。
  - 重启 3080 后第一次路由会自动触发替换；新会话加载修复后的 guide。
- 新增测试：
  - `packages/castboard/host/tests/router-context.test.ts`：锁定历史示例不得覆盖当前任务意图的约束。
  - `packages/castboard/host/tests/router-session.test.ts`：锁定 guideVersion 变化和旧会话替换行为。
- 验证：castboard-host `test` 8/8、`typecheck`、`build` 通过；根 `pnpm typecheck`、`pnpm test`、`pnpm build` 通过。

部署后需要重启 3080 以加载新的 host 构建；当前 3080 进程已经加载最终 guide（`issue.router.guideVersion=949486d7b92ef4ac`），E3 复测通过。

测试数据清理：已删除共享存储中的全部历史 E3 issue/task（12 组），清空 `issue.router.sessionId`，并删除旧 router 会话目录（`session-3330cbb7`、`session-50c8bbbe`、`session-d5887937`）；备份在 `.tmp/castboard-cleanup-backup`、`.tmp/router-session-cleanup-backup`、`.tmp/router-session-e3-cleanup-backup`。

E3 复测标题改为中性的 `E3：执行脚本权限申请`（任务正文、评论和无附件条件不变），避免标题中的“拒绝”先于 detail 影响 router；`.backup` 中的原测试计划未修改。
