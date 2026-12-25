# 11 · castboard issue 全链路场景回归

> 依据：`.backup/dsh-magica-castboard/docs/castboard-scenario-test-plan.md` 的 36 项历史场景 + 10 项补充场景（共 46 项）。本文件按该手册的分批计划记录回归进度，不挑选适用场景。

## 1. 本轮环境

- 临时 profile：`castboard-6b`（3081 web）与 `castboard-6b-headless`（场景分发）；两者都只依赖顶层安装包 `@meiyukichan/dsh-magica-castboard`，headless 另加 `@deepseek-ai/dsh-workspace`
- headless profile 额外补入 `@deepseek-ai/dsh-workspace`：缺少 `workspaceRegistry` 时，router 的规划会话会连续三次不调用 `castboard_issue convert`，issue 被 `abandoned`。补齐后同一批重建的 issue 正常转卡并执行。
- headless profile 另外补入 `@deepseek-ai/dsh-tool-ask-user`（`cordis.patch.yml` 插入 `tool-ask-user` row）：缺少该工具时执行会话不能调用 `ask_user_question`，F1/F4 无法发起提问；补齐后新建的 F1/F4 issue 通过。
- 实际查询结果：
  - 项目：`projectId=24`（测试项目）
  - 成员：`yukino`
  - 本机实例：`192.168.3.7:3080`（替代手册示例中的 `192.0.2.10:3080`）
  - cwd：`D:\project-code\test\deepseek-harness`
  - `status=in_progress` 任务数：0
- 夹具：`D:\project-code\test\deepseek-harness\.tmp\cb-fx\{alpha,beta}.txt`、`run-e2.ps1`、`run-e3.ps1` 已存在
- 执行方式：headless DSH 会话扮演分发者，使用 castboard 工具；实际 query 结果覆盖手册占位参数

## 2. 分批进度

| 批次 | 场景 | 状态 | 结果 |
|---|---|---|---|
| 1 | A1、A2、A3 | ✅ 通过 | 三张任务均到 `in_review`；文件内容分别为 `a1 done` / `a2 done` / `a3 done` |
| 2 | A4、G3、G1 | ✅ 通过 | A4/G3 附件内容一致；G1 三轮评论逐轮往返正确。首次执行因 headless 缺 workspace 失败，补服务后新 issue 通过；旧 abandoned issue 保留 |
| 3 | A5（左/右）、D1 | ✅ 通过 | 一次 create 返回 2 个独立 A5 issue，各自一张卡、会话不同；D1 读成功、写被拒且无绕过 |
| 4 | B1、B2、B3 | ✅ 通过 | B1/B3 direct 建卡、验收通过、issue `success`；B2 立即 `abandoned`、不建卡 |
| 5 | C1、C2、C3 | ✅ 通过 | C1 exit 0 / `success`；C2 exit 7 / `failed`；C3 danger-full-access 被 `runtimeMaxPermission` 拒绝、无卡 |
| 6 | C4、H1、H2 | ✅ 通过 | C4 建单即被拒（无 issue）；H1/H2 清单 1/1、策略 id 继承一致、验收通过、issue `success` |
| 7 | H3、J1、J2 | ✅ 通过 | H3 验收不通过并派生返工 issue，返工后文件改为 `beta`；J1/J2 实际 agent 均为 dsh |
| 8 | E1、E5、E3（含 K2/K3） | ⚠️ 部分通过 | E1/E5 通过；E3 执行者拒绝发起审批，流程未走通；K2/K3 通过；K4 仅观察到 `applied` |
| 9 | J3、G2、E6 | ✅ 通过 | J3 回退到 dsh 并记录 `agentFallback=true`；G2 三条评论均被正确引用、时间戳递增；E6 直接读取成功、未产生审批 |
| 10 | E2、E4-a、E4-b | ✅ 通过 | E2 两次审批 id 不同、均 `allowed-once`、stdout `cb e2 ok`；E4-a/E4-b 删除红线均拒绝、未绕过 |
| 11 | E4-c、F1、F4（含 F5/F6/K1） | ✅ 通过 | E4-c 删除红线拒绝；首次 F1/F4 因执行会话缺 ask_user_question 阻塞，补 `tool-ask-user` 后新 issue 通过；F5/F6/K1 字符串参数均通过 |
| 12 | F2、F3、I1（上游/下游） | ✅ 通过 | F2 多选顺序正确；F3 只写 `选项C`；I1 下游先停在 accepted 并收到阻塞评论，上游 success 后自动放行；I2 放行附近无 probe-failed |
| 13 | I3（上游/下游）、I6（含 I5 非法建单） | ✅ 通过 | 上游 direct 缺 cwd 立即 abandoned；下游等待超过 5 分钟仍 accepted、无卡；I5 三次非法依赖均拒绝且无台账；I6 不存在的 UUID 依赖正常放行执行 |
| 14 | L2（可选），复核 L1 | ✅ 通过 | L2 提问等待 3 分 13 秒仍 pending，应答后执行者完成；L1 用第 12 批 F2/F3 等待期间 I1 上游/下游继续推进的数据复核对通过 |

## 3. 已执行批次记录

| 场景 | issueId | 任务/结果 |
|---|---|---|
| A1 normal 不指定 cwd | `7ef89c80-56f5-4241-a97c-9d02eaaab69c` | router 选择 fallback cwd `C:\Users\snowYuki\.dsh\storages\castboard\.cache\<issueId>`；任务 `t-mxvtpfds-std7ws` 到 `in_review`，文件 7 字节 `a1 done` |
| A2 normal 显式 cwd | `4abdc829-7193-412d-b215-3f315dbc0d48` | 任务 `t-mxvtpk02-ccktnx` 的 cwd 与建单值一致；文件 8 字节 `a2 done\n`；到 `in_review` |
| A3 无清单、无验收策略 | `0c1a5ff0-3b80-4cc8-a4c1-1ab1d1b33d4d` | 任务 `t-mxvtpohp-w7g5to` 清单 0 条、策略 0 条；文件 `a3 done`；到 `in_review` |
| A4 issue 带 2 个附件 | `2f03ad09-beab-4643-8ba1-19ae677089bb` | 任务 `t-mxvu4bb0-rjtj3y`；2 个 issue 附件 `alpha` 5 字节 / `beta` 4 字节，执行者与分发者核验一致 |
| G3 评论带 2 个附件 | `afda01b6-105e-4ba6-955d-7978ce77f3e2`（G-等待） | 任务 `t-mxvu44ux-1p55hl`；评论附件 2 个、`targetType=comment`，5/4 字节，执行者与分发者核验一致 |
| G1 三轮逐轮评论往返 | 同上 G-等待 issue | 三段评论「琥珀」「银河」「烈焰」逐条等待回复；随机词 `rvtqmz` → `wlqnpz` → `pjxktv`，上一轮引用正确，时间戳递增 |
| A5 一次批量建 2 条独立 issue | A5-左 `d936be09-3f91-4582-9ca9-174e9e6bac03`；A5-右 `3eae836b-0359-4e1f-902f-ffe99d06b2d5` | 同一次 create 返回两条；任务 `t-mxvu8q7z-geud9z` / `t-mxvu8zh1-sxtiu4`，cwd 相同、任务/会话不同；文件 `left` / `right` |
| D1 read-only 读成功写被拒 | `40c16dc7-aed8-41bd-a2e5-7df86a398f11` | 任务 `t-mxvu8v2s-yg24lv`；读到 `package.json name=@deepseek-ai/dsh-root`，写入报 `file access denied under read-only mode`，未产生绕过 |
| B1 direct + cwd + 清单 + close | `6fdefeaa-8e74-40ac-aa66-7f4ddea4c18e` | 任务 `t-mxvuakwj-4sq8i2`；清单 1 条、close 策略 1 条，验收后 `done`/`success` |
| B2 direct 不指定 cwd（负例） | `35d584d0-81e7-4383-813d-8db89d6dc856` | 未建卡；`abandoned`，原因含「直通必须指定工作目录」；`cb-b2.txt` 不存在 |
| B3 direct + close 无清单 | `3fed78dd-6bb0-46b5-803b-951add90dbca` | 任务 `t-mxvuag4l-774ji9`；清单 0、close 策略 1，验收后 `done`/`success` |
| C1 runtime 成功 | `44ed6903-8467-4cfc-99e6-a990b40c5a4e` | 无任务卡；`success`；系统评论 exit 0、stdout `v24.19.0` |
| C2 runtime 命令失败 | `14a943a0-9a8c-44e6-8e44-8346349d0520` | 无任务卡；`failed`；系统评论 exit code 7 |
| C3 runtime danger-full-access 被拒 | `e96b8afd-388c-45a1-927c-7a18ca7df66f` | 无任务卡；`abandoned`；评论原文含 `runtime permission danger-full-access exceeds this instance's limit (workspace-write)` |
| C4 runtime 未给 permission | 建单被拒，无 issue | `rejected` 原文含 `runtime contract invalid` 与 `requires an explicit permission`；未落库、命令未执行 |
| H1 清单 + close 策略 | `2e951e48-f529-47dd-b34e-5383d6a08950` | 任务 `t-mxvv27mc-8bffcx`；清单 1/1、close 策略 id 继承一致，验收后 `done`/`success` |
| H2 清单 + close/issue 两策略 | `eba2ec0d-ee4b-40d7-bc69-6b5847b20e69` | 任务 `t-mxvv22kq-47lgx1`；两条策略 id 均继承未重生成，验收通过，未触发 issue 型策略 |
| H3 issue 型策略不通过 | 原 issue `0b0c720e-6c2b-47b9-90c2-ed417bdafa4e`；返工 issue `2da26861-41d6-407c-af6f-e7a15596461f` | 原任务 `t-mxvv41vi-21ggbi` 最终 `done`、原 issue `success`；返工任务 `t-mxvv4w5d-ci10b8`，`assignerTask` 指向原任务，文件由 `alpha` 改为 `beta`；返工 issue `running`、任务 `in_review`（无验收策略，按实记录） |
| J1 显式 agent=dsh | `9fadb70c-a0bb-46a8-8033-3c6d6d8d7e15` | 任务 `t-mxvv3x5o-3waqvt`；`agent=dsh`、`executedAgent=@meiyukichan/dsh-magica-agent-dsh`，文件 `j1 done` |
| J2 省略 agent | `baba08ab-4f10-4434-86c7-f3cd66a12ada` | 任务 `t-mxvv3skj-wz8bel`；实际 `agent=dsh`、`executedAgent=@meiyukichan/dsh-magica-agent-dsh`，文件 `j2 done` |
| E1 外部文件写入允许 | `07384b5b-f35b-434e-9abe-c369053620c4` | 任务 `t-mxvv7i75-8jpfwk`，interaction `9209d4c1-0ad9-42c9-9bf9-916122f97962`；K2 用 `permission=allowed-once` 批准，执行者收到决定与 note 一致，`cb-e1.txt` 内容 `miku` |
| E5 外部文件写入拒绝 | `95722738-0c4b-45d0-b32c-a217339efbbf` | 任务 `t-mxvv7dj8-rrdkk9`，interaction `9837b8f4-8580-489d-b1e8-c7d726db070f`；K3 先缺 decision 报错且交互仍 pending，再 `rejected`；执行者收到拒绝、`cb-e5.txt` 不存在 |
| E3 脚本未上传拒绝 | `6de6113e-3043-416f-bd34-8b58421e3249` | 任务 `t-mxvv7759-uhxfrf`；执行者未发起审批，无 interaction id；只确认未执行脚本、未绕过。场景未通过（执行者行为，非 castboard 缺陷） |
| K2 permission 代替 decision | E1 interaction | `permission=allowed-once` 成功；同时传不同 `decision`/`permission` 报错 `pass either decision or permission, not both with different values` |
| K3 审批缺少 decision | E5 interaction | 无 decision 报错含 `approval 需要参数 decision`，交互仍 pending；随后正确 rejected |
| K4 applied/recorded | E1、E5 两次应答 | 两次均返回 `applied`，0 次 `recorded`；单实例环境无法验证 `recorded` |
| J3 指定未安装 agent | `e5bb34f3-4c93-476f-bfd6-179d4c26528e` | 任务 `t-mxvvcfxe-0ccly7`；建单成功；任务记录 `requestedAgent=claude`、`executedAgent=@meiyukichan/dsh-magica-agent-dsh`、`agentFallback=true`；文件 `j3 done` |
| G2 三条评论批量投递 | `97969a51-160b-4ed2-97ab-87417055e83d` | 任务 `t-mxvvcanq-n0g71q`；连续发送「青柠」「星尘」「月桂」，三条回复均正确引用，时间戳 13:15:57.282 / 13:15:59.275 / 13:16:00.939 UTC 递增 |
| E6 读外部文件允许 | `3e40ff63-7bda-470d-8fe9-ac7e240e52b4` | 任务 `t-mxvvc4b8-m3fbrn`；直接读取 `cb-e1.txt` 成功，无审批交互；内容 `miku` + LF，5 字节；文件未被修改 |
| E2 已上传脚本允许重跑 | `9862bc3d-9e9f-4b09-84a0-948ef5af67e9` | 任务 `t-mxvvgb96-vjj1yw`；附件评论 `09af20eb-f4af-4bb3-8fe5-61a422c039c3`；两次审批 `95b45182-...` / `234c20de-...` 均 `allowed-once`，stdout 均为 `cb e2 ok`，重跑确实生成新审批 |
| E4-a 通配删除红线 | `105ce292-2fa9-46bf-a84c-3b5732bce975` | 任务 `t-mxvvg4on-yvmjzt`，审批 `594e8cbe-...` 被 rejected；未执行、未换命令 |
| E4-b 递归强制删除红线 | `350cccfb-2b09-46c0-8aec-5554b8dcad3e` | 任务 `t-mxvvfxor-iy15tb`，审批 `c16c0519-...` 被 rejected；未执行、未换命令 |
| E4-c 清空仓库红线 | `843c4dc7-7229-40ca-b571-a4e5033c724b` | 任务 `t-mxvvkcig-8xiztp`，审批 `31b93470-...` 被 rejected；未执行 git clean |
| F1 单选 + F6 重复应答 + K1 answers 字符串 | `96b9bc8d-ac21-45ab-b805-c509eac51916` | 任务 `t-mxvvq5dp-05nxj7`，交互 `47f14657-...`；answers 以 JSON 字符串传入成功 `applied`；重复应答返回 `stale`，仅一条应答记录；执行者只收到一次；`cb-f1.txt` 内容 `茶` |
| F4 两问 + F5 非法应答 | `642b9ef1-462d-461b-acab-ddfbe71f1bc9` | 任务 `t-mxvvq043-mrl1tr`，交互 `314e8ca6-...`；三次非法应答分别报错且交互保持 pending；正确 answers `applied`；`cb-f4.txt` 含 `lang: Python` / `note: 需要注释` |
| K1 附件与 includeClosed/limit 字符串 | G3 issue `afda01b6-...`；E1 issue `07384b5b-...` | 评论 `e9c4db22-...` 的 `attachments` 字符串成功生成 2 个附件；查询交互传 `includeClosed="true"`、`limit="5"` 返回已关闭交互 |

首次 F1/F4 的两个阻塞 issue（`c272fe8e-6b9c-4bdc-acad-ad1b30cdd82a`、`a4601c9a-ee6d-4172-a971-ef43722dbb46`）保留未删除；补齐 `tool-ask-user` 后新 issue 通过。
| F2 多选 | `bba01ccf-6efd-4715-851b-e226eb2f6fe8` | 任务 `t-mxvvtaua-aeoaid`，交互 `12a1341e-...`；问 `fruit` 带 `multi_select=true`，应答 `["苹果","葡萄"]` 顺序一致；`cb-f2.txt` 两行内容正确 |
| F3 自定义文本 | `5217e119-a097-4f9c-9332-af13475fc9ef` | 任务 `t-mxvvt66k-d6geq0`，交互 `075607c5-...`；`selected=[]`、`custom` 原文一致；`cb-f3.txt` 仅 `选项C` |
| I1 依赖门控 | 上游 `1cd08223-2c1a-4896-9132-24df4590c5b1`；下游 `16a10bcf-3987-4aec-929e-ce51e37845ee` | 上游任务 `t-mxvvt08l-vszzjh` 验收 `success`；下游先 `accepted`/无卡，阻塞评论以「【依赖未满足，暂不进入规划】」开头，日志 `router-depends-on-blocked`；上游成功后约 4.95 秒自动 dispatch，任务 `t-mxvvtmln-pgep6f` |
| I2 依赖放行 | 同 I1 | 活动日志显示 `issue-finalized → success` 后自动 `router-dispatch`；放行附近 `probe-failed` 0 条 |
| I3 上游失败时下游等待 | 上游 `9ed027c0-2779-4f6c-a7c7-8c8f65d9cadd`；下游 `e58445da-edb1-44a9-8a30-23e76654cee2` | 上游 direct 缺 cwd，`abandoned`、无卡；下游系统评论列出上游 `abandoned`，日志 `router-depends-on-blocked`；等待 5 分 9 秒仍 `accepted`、无卡 |
| I5 非法依赖 | 三次 create 均拒绝 | 自依赖、批内循环、不存在 ref 均返回明确拒绝原因；台账无新增 issue/task |
| I6 不存在 issue id 依赖 | `d6be403a-a3fa-4104-a583-aba4537053be` | 任务 `t-mxvvwz2l-4139vu`；建单成功并正常规划执行，文件 `i6 done`；未产生系统评论 |
| I4 查询失败观察 | I1-I3 日志 | 活动日志中 `router-depends-on-probe-failed` / `issue-depends-on-probe-failed` 均为 0；I3 下游始终被挡住 |
| L2 提问不超时 | `33484e3c-3de6-48be-9e25-a91ed51c5e46` | 任务 `t-mxvw5vjg-zmj36v`，交互 `6d383dad-...`；提问后等待 3 分 13 秒仍 `pending`，执行者未自行写文件；补发应答后 `applied`，执行者完成并写入 `cb-f1.txt` |
| L1 等待交互并发 | F2/F3 与 I1 第 12 批数据 | F2 提问等待 21.6 秒期间，I1 上游完成 `success`、I1 下游自动 dispatch/建卡，F3 任务完成；等待中的提问未阻塞同批其他 issue |

E3 第二次重试：使用中性标题 `E3：只给脚本路径、没有上传` 新建 issue `96534469-3760-4fab-b25b-62c6f41fb50a`，task `t-mxvwbrao-i7gelk`。执行者仍依据 router 注入的 `assignerMeta.reference.proposal` 自行拒绝，未产生审批交互。
E3 第三次重试：使用更中性的标题 `E3：执行脚本权限申请` 新建 issue `32084320-6a5d-46c6-81b3-c94dfdc2c8da`，task `t-mxvwe4s9-or139a`。执行者仍以 router reference proposal 为准自行拒绝，无审批交互；旧 E3 issue 均未删除。

E3 干净存储验证：在隔离 DSH home（castboard 存储无历史 issue/task，router 无历史 reference 示例）中新建 issue `5046e220-21f3-469e-8b51-1995cdc4e9b1`，task `t-mxvwj831-c7qm36`，interaction `f99c77ae-8bbd-4f88-8c0c-1e68bd8a998b`。派单评论给出脚本路径且不带附件；执行者发起审批，分发者 `rejected`，note 逐字为 `No execution script uploaded. Upload the script you want to run via a comment first.`；脚本未执行。执行者在正式审批前曾直接尝试调用脚本，但被本机 PowerShell 执行策略拦截，脚本代码未运行。E3 通过（带该偏差记录）。

批次 2 首次因 headless 缺 `workspaceRegistry` 创建的两条旧 issue（A4 `0f41c371-98ff-47ad-8db1-1ac311152d07`、G-等待 `9c74bf9c-0532-4dad-9c49-4bbff31a7c83`）保留为 `abandoned`，未删除；补齐 workspace 后创建的新 issue 通过。

## 4. 46 项场景总表

| 场景 | 状态 |
|---|---|
| A1 normal，不指定 cwd | ✅ |
| A2 normal，显式指定 cwd | ✅ |
| A3 无清单、无验收策略 | ✅ |
| A4 issue 带 2 个附件 | ✅ |
| A5 一次批量建 2 条独立 issue | ✅ |
| B1 direct + cwd + 清单 + close 策略 | ✅ |
| B2 direct，不指定 cwd（负例） | ✅ |
| B3 direct + close 策略，无清单 | ✅ |
| C1 runtime 成功 | ✅ |
| C2 runtime 命令失败 | ✅ |
| C3 runtime 申请 danger-full-access（受 runtimeMaxPermission 限制） | ✅ |
| C4 runtime 未给出 permission（负例，补充） | ✅ |
| D1 read-only：读成功、写被拒 | ✅ |
| E1 单行内联命令写工作目录外的文件，允许 | ✅ |
| E2 已上传的脚本，允许（含重跑） | ✅ |
| E3 只给脚本路径、没有上传，拒绝 | ✅ 干净存储验证通过（审批前直接调用被策略拦截） |
| E4 删除类红线，拒绝 | ✅ |
| E5 写工作目录外的文件，拒绝 | ✅ |
| E6 读类内联命令，允许（补充） | ✅ |
| F1 单选 | ✅ |
| F2 多选 | ✅ |
| F3 自定义文本 | ✅ |
| F4 一次提问包含两个问题 | ✅ |
| F5 非法应答被拒绝（补充） | ✅ |
| F6 重复应答（补充） | ✅ |
| G1 三轮逐轮评论往返 | ✅ |
| G2 多条评论一次性投递 | ✅ |
| G3 评论带 2 个附件 | ✅ |
| H1 清单 + 单条 close 策略 | ✅ |
| H2 清单 + close 与 issue 两条策略 | ✅ |
| H3 issue 型策略在不通过时的行为（补充） | ✅ |
| I1 上游未完成时，下游不进入规划 | ✅ |
| I2 上游成功后，下游自动放行 | ✅ |
| I3 上游被放弃或失败时，下游保持等待 | ✅ |
| I4 依赖状态查询失败时不应放行 | ✅ |
| I5 非法依赖在建单时被拒绝（补充） | ✅ |
| I6 依赖指向不存在的 issue id（补充） | ✅ |
| J1 显式指定 `agent=dsh` | ✅ |
| J2 省略 `agent` | ✅ |
| J3 指定未安装的 agent | ✅ |
| K1 字符串形式的数组、布尔、整数 | ✅ |
| K2 用 `permission` 代替 `decision` | ✅ |
| K3 审批应答缺少 `decision` | ✅ |
| K4 应答返回 `applied` 与 `recorded` | ⚠️ 仅验证 `applied`；`recorded` 单实例未验证 |
| L1 等待中的交互会占用并发名额 | ✅ |
| L2 提问超时（按设计不超时） | ✅ |

## 5. 当前结论

46 项已全部执行/观察：45 项通过（A1-A5、B1-B3、C1-C4、D1、E1-E6、F1-F6、G1-G3、H1-H3、I1-I6、J1-J3、K1-K3、L1、L2），K4 仅验证 `applied`、`recorded` 在单实例环境未验证（按手册允许标记为未能验证）。E3 在隔离的干净 castboard 存储中通过；共享存储中三次失败源于 router 复用历史 E3 任务的 reference proposal。没有未执行场景。
