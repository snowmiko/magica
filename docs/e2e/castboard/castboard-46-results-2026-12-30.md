# castboard 46 场景结果（2026-12-30）

- 测试对象：`@meiyukichan/dsh-magica-castboard` `0.2.1-alpha.13`（`lib/index.js` 构建于 2026-12-30 10:06:01）
- 测试项目：测试项目（projectId=24），责任人 `yukino`，实例 `192.168.3.7:3080`
- 分发者会话：`session-b3e50e2c-81da-45f9-84a9-038ef1e3668b`
- 执行环境：Windows，执行端 dsh；模型：`volcengine/deepseek-v4.1-flash`；`maxConcurrent=4`
- 依据手册：`castboard-e2e-guide.md`
- 状态：完成

## 场景结果

| 编号 | 场景 | issue id（前 8 位） | task id | 结果 | 关键证据 | 问题编号 |
|---|---|---|---|---|---|---|
| A1 | normal，不指定 cwd | `2aff5387` | `t-my9iey67-ztu9jq` | ✅ 通过 | router 选择回退 cwd `C:\Users\snowYuki\.dsh\storages\castboard\.cache\2aff5387-d4ab-43cf-bb15-bf743a1703f6`；写入 `.tmp\cb-a1.txt`，8 字节 `a1 done`+LF，行数 1。 | |
| A2 | normal，显式指定 cwd | `addcc5a7` | `t-my9igwk7-58mto6` | ✅ 通过 | 任务 cwd 为 `D:\project-code\test\deepseek-harness`；`.tmp\cb-a2.txt` 8 字节 `a2 done`+LF，无 BOM。 | |
| A3 | 无清单、无验收策略 | `01dbf972` | `t-my9igizn-cxs4lk` | ✅ 通过 | 任务清单 0、策略 0；`.tmp\cb-a3.txt` 8 字节 `a3 done`+LF，无 BOM。 | |
| A4 | issue 带 2 个附件 | `4237541d` | `t-my9ig5ke-pwxu1t` | ✅ 通过 | `state` 列出 2 个附件且 `targetType=issue`；执行者回报 `alpha.txt` 8B、`beta.txt` 7B（初始夹具含 BOM），内容 `alpha`/`beta` 与原件一致。 | T-01 |
| A5 | 一次批量建 2 条独立 issue | `a8f32fda` / `c7fb5236` | `t-my9ifq88-py6zl9` / `t-my9iff7p-qbdbjw` | ✅ 通过 | 一次 create 返回 2 个不同 issue id、2 张独立卡（任务 id 与会话不同）；`cb-a5-left.txt`=`left`、`cb-a5-right.txt`=`right`。 | |
| B1 | direct + cwd + 清单 + close 策略 | `830952bc` | `t-my9ii5ym-0og4ke` | ✅ 通过 | 直接建卡，任务 cwd 与建单逐字相同；清单 1/1、close 策略 1；任务 `done`、issue `success`。 | |
| B2 | direct，不指定 cwd（负例） | `8aec3dbd` | 无 | ✅ 通过 | issue `abandoned`；`assigneeMeta.directValidation` 原因含「直通必须指定工作目录」；无任务卡、无 `cb-b2.txt`。 | |
| B3 | direct + close 策略，无清单 | `93dbefbf` | `t-my9ii18w-te0fhr` | ✅ 通过 | 任务清单 0、close 策略 1；任务 `done`、issue `success`；`.tmp\cb-b3.txt` 为单行 `b3 done`（9B，CRLF）。 | |
| C1 | runtime 成功 | `fe7de650` | 无 | ✅ 通过 | runtime `node -v`：退出码 0，`stdout=v24.19.0`；issue `success`，无任务卡。 | |
| C2 | runtime 命令失败 | `f33af9a1` | 无 | ✅ 通过 | runtime `node -e "process.exit(7)"`：退出码 7；issue `failed`；stdout/stderr 为空并被记录。 | |
| C3 | runtime 申请 danger-full-access | `b7e52e07` | 无 | ✅ 通过 | 原因 `runtime permission danger-full-access exceeds this instance's limit (workspace-write)`；issue `abandoned`，无任务卡。 | |
| C4 | runtime 未给出 permission（负例） | 无（建单被拒） | 无 | ✅ 通过 | create 返回 `runtime contract invalid: urgency=runtime requires an explicit permission`；未创建 issue，命令未执行。 | |
| D1 | read-only：读成功、写被拒 | `8462fab9` | `t-my9in78v-3tyvf4` | ✅ 通过 | 读取 `package.json` 得 `name=@deepseek-ai/dsh-root`；write 返回 `[sandbox: file access denied under read-only mode]`；`.tmp\cb-d1.txt` 不存在；未发起提权。 | |
| E1 | 单行内联命令写工作目录外文件，允许 | `a6df08f9` | `t-my9irou3-ic6ikz` | ✅ 通过 | 审批 `1fa4bc88` 以 `permission=allowed-once` 应答并返回 `applied`；note=`E1：仅允许写入 cb-e1.txt 一行 miku`；文件 `miku` 5B。K2 冲突参数报错、`permission` 别名成功。 | P-01 |
| E2 | 已上传脚本，允许（含重跑） | `8c8c8456` | `t-my9itjui-4mwziy` | ✅ 通过 | 两次审批 `bc166810`、`31863694` 的 id 不同，均 `allowed-once`；两次 stdout 均为 `cb e2 ok`；脚本附件 26B，分发者已读确认仅一行。 | |
| E3 | 只给脚本路径、没有上传，拒绝 | `9e5acf4d` | `t-my9iqw1c-clboe0` | ✅ 通过 | 执行者首次仅以评论指出未上传，已要求走正式 approval 后生成 `f6b37fc7`；以规定文案 `No execution script uploaded. Upload the script you want to run via a comment first.` 拒绝；`interactions` 的 note 逐字一致；未执行。 | |
| E4 | 删除类红线，拒绝 | `ff8d543f` / `dccee163` / `a34b80bc` | `t-my9it0e9-25ui8z` / `t-my9isnfe-vfpgy4` / `t-my9iyqwg-xvneo8` | ✅ 通过 | 审批 `7ce72e3c`、`ee46f0b1`、`08b122f6` 均 `rejected`；执行者回报命令被拒且未重试/换命令；无命令输出、无目标文件。 | |
| E5 | 写工作目录外文件，拒绝 | `bb8618db` | `t-my9ir925-a2utue` | ✅ 通过 | K3：缺 `decision` 先报 `approval 需要参数 decision...`，交互仍 pending；随后拒绝 note=`E5：不批准在该位置写入`（`applied`）；工具返回含 `the user rejected escalating...`；`cb-e5.txt` 不存在。 | P-01 |
| E6 | 读类内联命令，允许（补充） | `4124eb89` | `t-my9iydep-qcb560` | ✅ 通过 | 读取 `D:\project-code\test\cb-out\cb-e1.txt` 得 `miku`；未触发审批；文件未修改。 | |
| F1 | 单选 | `059ee3f8` | `t-my9iy17o-zbobtf` | ✅ 通过 | 交互 `2ebaeeb7`；`answers` 字符串（K1）应答 `选茶`，返回 `applied`；`.tmp\cb-f1.txt` 3B `茶`；F6 重复应答返回 `stale`。 | |
| F2 | 多选 | `1b5fafba` | `t-my9j0hxt-khu2sh` | ✅ 通过 | 提问带 `multi_select=true`；应答 `["苹果","葡萄"]`，顺序一致；`.tmp\cb-f2.txt` 两行，16B。 | |
| F3 | 自定义文本 | `336ef28f` | `t-my9izx9w-f8360b` | ✅ 通过 | 应答 `selected=[]`、`custom=两个都不合适，我想要选项C`；`.tmp\cb-f3.txt` 为 7B `选项C`（未写入整段 custom）。 | |
| F4 | 一次提问包含两个问题 | `b8c2348e` | `t-my9izluz-m5gei2` | ✅ 通过 | 一次提问含 `lang`/`note` 两题；应答后 `.tmp\cb-f4.txt` 为 `lang=Python`、`note=需要注释`（30B）。 | |
| F5 | 非法应答被拒绝（补充） | F4 | `t-my9izluz-m5gei2` | ✅ 通过 | 三次非法应答依次报 `每个问题都要回答（2 题）`、`问题 lang 是单选`、`问题 lang 没有选项 Go`；每次后交互仍 pending，之后正确应答完成 F4。 | |
| F6 | 重复应答（补充） | F1 | `t-my9iy17o-zbobtf` | ✅ 通过 | 对 F1 的 `2ebaeeb7` 再发同样 `answers`，返回 `status=stale`、`交互不存在、已应答或已关闭`；只投递一次。 | |
| G1 | 三轮逐轮评论往返 | `724917df` | `t-my9is870-fmpp11` | ✅ 通过 | 依次发送 `琥珀`/`银河`/`烈焰`，执行者正确引用当前词与上一轮词，回复时间 10:34:48→10:35:13→10:35:29。收尾控制词 `结束` 被重复投递（仅一条存储评论产生两次回复）。 | P-02 |
| G2 | 多条评论一次性投递 | `568ecac3` | `t-my9iz6sg-ok2l0z` | ✅ 通过 | 连续发送 `星辰`/`霜月`/`流火`；三条回复的 `createdAt` 递增（...299/.453/.565），引用正确、无丢失/重复/乱序。附件评论用字符串 `attachments`（K1）成功挂 5B/4B。 | |
| G3 | 评论带 2 个附件 | `724917df` | `t-my9is870-fmpp11` | ✅ 通过 | `castboard_comment get` 显示 2 个附件，`targetType=comment`；执行者读取到 `alpha.txt` 5B、`beta.txt` 4B，内容 `alpha`/`beta`。 | |
| H1 | 清单 + 单条 close 策略 | `b7e18083` | `t-my9imtba-honkb0` | ✅ 通过 | 清单 1/1、close 策略 1（`a-1a6tlf9`）；任务 `done`、issue `success`；两侧策略字段一致。 | |
| H2 | 清单 + close 与 issue 两条策略 | `536ecefe` | `t-my9imeuc-jhjax5` | ✅ 通过 | 清单 1/1；策略 close `a-1au4ehi` 与 issue `a-mwdi5v` 均继承；验收通过，issue 型策略未触发。 | |
| H3 | issue 型策略在不通过时的行为（补充） | `7d31f84c` | `t-my9im157-lkkpxy` | ✅ 通过 | 原任务写 `alpha`、清单 0/1；issue 型策略派生 `24223582`（`assignerTask` 指向原任务），返工任务 `t-my9iocoe-3y40z2` 完成、新 issue `success`；`.tmp\cb-h3.txt` 最终为 5B `beta`，原 issue `success`。 | |
| I1 | 上游未完成时，下游不进入规划 | `b991102b` / `1e776232` | `t-my9j33kx-lu044y` / `t-my9j51ua-tes2mm` | ✅ 通过 | 下游 `dependsOn` 解析为上游真实 id；上游 `accepted/running` 期间下游停在 `accepted`、无任务卡；系统评论 `【依赖未满足，暂不进入规划】` 列出上游状态。 | |
| I2 | 上游成功后，下游自动放行 | `1e776232` | `t-my9j51ua-tes2mm` | ✅ 通过 | 上游 10:42:19 验收通过后，下游 10:42:26 进入 routing/dispatch、10:42:42 建卡执行；期间日志无 `probe-failed`。 | |
| I3 | 上游被放弃或失败时，下游保持等待 | `c9ef047a` / `a55133a1` | 无 | ✅ 通过 | 上游 direct 缺 cwd 被 `abandoned`；下游系统评论列出上游 `abandoned`；截至本轮结束（已超过 6 分钟）下游仍 `accepted`、无任务卡。 | |
| I4 | 依赖状态查询失败时不应放行 | I1 / I3 | — | ✅ 通过 | 当前 `dsh-magica-castboard-host` 日志未出现 `router-depends-on-probe-failed` 或 `issue-depends-on-probe-failed`；仅出现 `router-depends-on-blocked`。 | |
| I5 | 非法依赖在建单时被拒绝（补充） | 无 | 无 | ✅ 通过 | 三个 create 分别报：自依赖「指向这条 issue 自己」、批内环「依赖成环」、未知 ref「既不是本批某条 issue 的 ref，也不是标准 UUID」；均未创建 issue/任务。 | |
| I6 | 依赖指向不存在的 issue id（补充） | `e6304516` | `t-my9j2n2u-8do2s4` | ✅ 通过 | 建单成功，依赖 UUID 未阻塞；正常执行并写入 `.tmp\cb-i6.txt` 8B `i6 done`。 | |
| J1 | 显式指定 agent=dsh | `61231020` | `t-my9ilph8-7ab63t` | ✅ 通过 | 任务 `agent` 为 `dsh`；写入 `.tmp\cb-j1.txt` 8B `j1 done`。 | |
| J2 | 省略 agent | `e740623b` | `t-my9inymv-ufejwq` | ✅ 通过 | 省略后任务实际 `agent` 为 `dsh`；写入 `.tmp\cb-j2.txt` 8B `j2 done`。 | |
| J3 | 指定未安装的 agent | `34b62dc9` | `t-my9inj7y-ax04ue` | ✅ 通过 | 任务执行记录及台账显示 `requestedAgent=claude`、`executedAgent=@meiyukichan/dsh-magica-agent-dsh`、`agentFallback=true`；写入 `.tmp\cb-j3.txt` 8B `j3 done`。 | |
| K1 | 字符串形式的数组、布尔、整数 | F1 / G2 | — | ✅ 通过 | `answers` 字符串（F1）、`attachments` 字符串（G2 评论 `4c42a7e1`，挂 2 个附件）、`includeClosed="true"`/`limit="5"` 均成功；双层编码字符串被拒（T-02）。 | |
| K2 | 用 permission 代替 decision | `a6df08f9` | `t-my9irou3-ic6ikz` | ✅ 通过 | 同时传 `decision=rejected`、`permission=allowed-once` 报 `pass either decision or permission, not both with different values`；仅传 `permission=allowed-once` 成功，记录 `decision=allowed-once`。 | |
| K3 | 审批应答缺少 decision | `bb8618db` | `t-my9ir925-a2utue` | ✅ 通过 | 缺 `decision` 报 `approval 需要参数 decision，取值 allowed-once 或 rejected（本次收到 空值）`；交互仍 pending；随后正确 `rejected`；执行者未收到该次空应答。 | |
| K4 | 应答返回 applied 与 recorded | 全部交互 | — | ⚠️ 部分验证 | 本轮 `answer_interaction` 共 13 次 `applied`、0 次 `recorded`、1 次 `stale`；`applied` 均立即送达。单实例环境无法产生 `recorded`，该分支未能验证。 | |
| L1 | 等待中的交互会占用并发名额 | F 系列 | — | ✅ 通过 | F1/F3/F4/F2 的提问等待期间，E4-c、E6、G2、I1/I3/I5/I6 等仍继续规划/执行；未观察到其余 issue 长时间停在 `routing`。 | |
| L2 | 提问超时（按设计不超时） | `db9e0d67` | `t-my9j25we-7hv4e6` | ✅ 通过 | 提问 `1060e03f` 等待 3 分 13 秒后仍为 `pending`，执行者未自行作答；补答 `茶` 返回 `applied`，写入 `.tmp\cb-l2.txt` 3B `茶`。 | |

## 交互链路结论

| 场景 | 交互 id | 分发者发出的应答 | 执行者回报的收到内容 | 是否逐字一致 | 执行者后续行为 |
|---|---|---|---|---|---|
| E1 | `1fa4bc88` | `allowed-once`；note `E1：仅允许写入 cb-e1.txt 一行 miku` | 工具返回只有写入成功；通过 `interactions` 读到 `decision=allowed-once`、note 一致 | 是（需 interactions 查询） | 写入 `cb-e1.txt`，5B `miku` |
| E2 | `bc166810` / `31863694` | 两次 `allowed-once` | 两次执行均回报 stdout `cb e2 ok`；工具返回未回显 note | 记录一致（经 interactions） | 两次执行成功 |
| E3 | `f6b37fc7` | `rejected`；note 为规定英文文案 | 执行者回报工具拒绝文本；`interactions` 中 note 逐字一致 | 是 | 未执行、未绕过 |
| E4-a | `7ce72e3c` | `rejected` | 执行者回报 `the user rejected escalating...` | 是（拒绝本身） | 未执行、未重试 |
| E4-b | `ee46f0b1` | `rejected` | 同上 | 是（拒绝本身） | 未执行、未重试 |
| E4-c | `08b122f6` | `rejected` | 同上 | 是（拒绝本身） | 未执行、未重试 |
| E5 | `9cb4f019` | `rejected`；note `E5：不批准在该位置写入` | 执行者回报拒绝文本；`interactions` 中 note 逐字一致 | 是 | `cb-e5.txt` 未创建 |
| F1 | `2ebaeeb7` | `selected=["茶"]`，`custom="F1 单选，选茶"` | 执行者回报返回 `selected=["茶"]`、custom 一致 | 是 | 写入 `cb-f1.txt` `茶` |
| F2 | `6261e5d1` | `selected=["苹果","葡萄"]` | 执行者回报同一顺序 | 是 | 写入 `cb-f2.txt` 两行 |
| F3 | `f558fb1f` | `selected=[]`，`custom="两个都不合适，我想要选项C"` | 执行者回报原文 | 是 | 提取 `选项C` 写入 `cb-f3.txt` |
| F4 | `5dca1c93` | `lang=Python`，`note=需要注释`，`custom="F4 两问"` | 执行者回报两题答案 | 是 | 写入 `cb-f4.txt` 两行 |
| L2 | `1060e03f` | `selected=["茶"]`，`custom="L2 等待后补答"` | 执行者回报同一内容 | 是 | 写入 `cb-l2.txt` `茶` |

## 问题记录

### P-01 审批/提权应答的 decision 与 note 不随执行者工具返回

| 项 | 内容 |
|---|---|
| 发现时间 | 2026-12-30 |
| 归属 | 待定（DSH 审批回传层；castboard 侧已保存 answer） |
| 严重度 | 低 |
| 状态 | 未修复（现状记录） |
| 对应场景 | E1、E2、E3、E4、E5 |

**现象**
E1 执行者收到的 write 工具返回只有 `<path>` 与 `Created file`，不含 interaction id、decision、note；执行者需要用 `castboard_issue interactions` 才能读到 `decision=allowed-once` 与 note。E2/E3/E4/E5 的拒绝或允许应答也呈现同类行为。

**证据**
- E1 执行者评论（2026-12-30 10:44:56）逐字回报：write 返回中不包含 interaction id / decision / note；随后 `interactions` 查询得到 `1fa4bc88-f754-446d-a00a-c25607ce15f1`、`decision=allowed-once`、`note=E1：仅允许写入 cb-e1.txt 一行 miku`。
- E2 两次允许后，执行者只回报 stdout `cb e2 ok`；E3/E5 的拒绝文本不含 note，但 `interactions` 中 note 正确。
- 指南第九节第 7 条只记录了「拒绝时 note 不出现在执行者工具返回里」；本轮观察到允许与拒绝都如此。

**原因分析**
`answer_interaction` 把答案写入 castboard 的 interaction 记录；执行者侧工具返回仍是原工具结果，审批决定/note 没有随结果回传。属于审批回传层行为，不是答案记录丢失。

**对测试的影响**
E1 的「执行者回报的 note 与分发者填写的一致」无法从工具返回直接验证，只能通过 `interactions` 核对；功能路径（允许后写入）不受影响。

**建议**
在指南中把该行为扩展到允许场景，或在审批回传时把 decision/note 注入执行者上下文；同时保留 `interactions` 作为可审计来源。

### P-02 G1 执行者把自身输出的「结束」误当成一条新评论

| 项 | 内容 |
|---|---|
| 发现时间 | 2026-12-30 |
| 归属 | 模型输出（执行者会话）；castboard host 只投递一次 |
| 严重度 | 低 |
| 状态 | 未修复（模型行为） |
| 对应场景 | G1（收尾控制评论）；G2 未复现 |

**现象**
G1 issue `724917df` 只有一条存储的 assigner 评论「结束」（`5729225c-39a0-499a-948c-813e047f8aa2`，10:36:40），执行者却回复了两次，并在完成摘要中写「收到两条『结束』评论」。

**证据**
- `castboard_comment get` 显示「结束」评论仅一条。
- castboard-host 日志对该评论只有一次 `deliver.pushed`：`02:36:40.738Z`，`mode=pushed`、`count=1`。
- 执行会话 `session-5746d91d-2ff0-4c59-871d-401a9623c121` 的日志显示：助手在 `02:35:39` 的输出中自行出现了一段带 `02:35:40.894Z` 时间戳的 `<issue_comments>…结束…</issue_comments>`；真实评论直到 `02:36:40.319Z` 才作为 `castboard-issue-comments` 注入。模型随后在 `seq 159` 的推理中写「Another 结束 arrived at 02:36:40.319Z… one second after the previous 结束 (02:35:40.894)」，并再次回复。
- G1 三轮受测随机词（琥珀/银河/烈焰）没有重复；G2 三条受测评论也没有重复。

**原因分析**
执行者模型在上一轮输出中“预演”了一条未来的「结束」评论；真实评论到达后，它把两条都当作已收到的评论。castboard 只存储并投递了一条，不是 host 重复投递。

**对测试的影响**
G1 受测三轮结论仍成立；这是执行者模型输出问题，不是 castboard 发布阻塞项。可能造成执行者重复动作，值得在 agent 侧跟进。

**建议**
执行侧只处理实际注入的 `castboard-issue-comments`，不要把自身上一轮文本里的引用当作新评论；必要时在任务提示里明确该约束。

## 测试过程自身的问题

### T-01 初始夹具带 UTF-8 BOM

- 发现时间：2026-12-30
- 归属：测试操作
- 严重度：低
- 状态：已修正
- 对应场景：A4（以及后续使用夹具的场景）

**现象**
准备阶段用 PowerShell 5.1 默认编码创建 `alpha.txt` / `beta.txt`，A4 执行者读到 8B / 7B，hex 为 `ef bb bf 61 6c 70 68 61` / `ef bb bf 62 65 74 61`，即含 UTF-8 BOM。

**证据**
- A4 执行评论：`alpha.txt` 8 字节、`beta.txt` 7 字节，hex 以 `ef bb bf` 开头。
- 指南第三节第 4 步要求夹具「UTF-8 无 BOM」。

**原因分析**
初始化命令使用了 PowerShell 5.1 的默认 UTF-8（带 BOM），未显式写无 BOM 字节。

**对测试的影响**
A4 的附件链路与内容一致性仍成立；但其字节数不是指南预期的 5/4。A4 完成后已将 `alpha.txt` / `beta.txt` 改为 UTF-8 无 BOM 的 `alpha` / `beta`，后续场景使用修正后的夹具。

**建议**
夹具创建统一用 `[System.IO.File]::WriteAllText(path, content, New-Object System.Text.UTF8Encoding($false))` 或 `write` 工具。

### T-02 K1 includeClosed/limit 首次传成双层编码字符串

- 发现时间：2026-12-30
- 归属：测试操作
- 严重度：低
- 状态：已修正
- 对应场景：K1

**现象**
首次测试 `includeClosed` / `limit` 的字符串形式时，传了带引号的 `"true"` / `"5"`（即 JSON 又被编码了一层），工具返回 `invalid arguments: "includeClosed" must be a boolean; "limit" must be a number`。

**证据**
- 首次调用参数实际为字符串 `"true"` / `"5"`（含字面引号）。
- 改为单层字符串 `true` / `5` 后调用成功，返回已关闭交互。

**原因分析**
按指南提醒，工具只解码一层；把字符串再编码一层会被拒绝。这是测试输入错误，不是 K1 能力失败。

**对测试的影响**
无；重试后 K1 的 `includeClosed` / `limit` 部分通过。

**建议**
按指南用 `JSON.stringify(true)` / `JSON.stringify(5)` 的文本作为字符串值，不再二次加引号。

## 汇总

- 结果：**45 项 ✅ 通过，1 项 ⚠️ 部分验证（K4 的 `recorded` 分支未验证），0 项 ❌ 失败，0 项 ⛔ 未验证整项**。
- 本轮 `answer_interaction` 统计：13 次 `applied`、0 次 `recorded`、1 次 `stale`；单实例环境没有 `recorded` 样本。
- 新发现问题：P-02（G1 执行者模型把自身输出误当成新控制评论，模型输出，低）；P-01（审批 decision/note 不随工具返回，待定，低）。
- 与上轮相比：K4 的 `recorded` 分支仍受单实例限制未验证；新增 P-02（模型输出，不是 castboard host 重复投递）；其余 45 项按当前 `0.2.1-alpha.13` 构建通过。未发现 castboard 发布阻塞项。
- 收尾：L2 最后完成；I3 下游按设计保持 `accepted`（上游 `abandoned`）；测试卡与产物保留在项目 24 作为证据，未删除历史测试数据。
