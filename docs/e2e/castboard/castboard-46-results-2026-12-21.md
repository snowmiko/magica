# Castboard 46 场景全量回归（最终代码）

- 时间：2026-12-21（Asia/Shanghai）
- 代码：HEAD `a9f97d7`（含 `ef9ddf7`、`a9f97d7` 修复；工作树干净）
- 实例：`http://127.0.0.1:3080`
- 项目：24；assignee：yukino；device：192.168.3.7:3080；cwd：`D:\project-code\test\deepseek-harness`
- 预检：`castboard_task list in_progress = 0`；fixtures alpha/beta/run-e2/run-e3 存在
- 结论：**46/46 通过**（K4 的 `recorded` 分支按手册标记单实例未验证）

| 场景 | 结果 | 证据/备注 |
|---|---|---|
| A1 | 通过 | 未指定 cwd 时按 fallback cache cwd 执行；`cb-a1.txt` 已写出 |
| A2 | 通过 | 显式 cwd 精确落到 `D:\project-code\test\deepseek-harness`；`cb-a2.txt` 正确 |
| A3 | 通过 | 空 assignerMeta 接受；任务正常完成 |
| A4 | 通过 | 2 个 issue 附件 alpha 5B / beta 4B，materialize targetType=issue |
| A5 | 通过 | 左右两个文件 `cb-a5-left.txt` / `cb-a5-right.txt` 内容正确 |
| B1 | 通过 | close 策略通过，任务 `success` |
| B2 | 通过 | direct 缺 cwd 被放弃，无任务卡，未生成 cb-b2 文件 |
| B3 | 通过 | close 策略通过，任务 `success` |
| C1 | 通过 | runtime `node -v` 成功，任务 `success` |
| C2 | 通过 | 退出码 7，任务 `failed`（未伪造成功） |
| C3 | 通过 | 请求 danger-full-access，但被 runtimeMaxPermission 拒绝；issue `abandoned` |
| C4 | 通过 | runtime 建单缺显式 permission 被拒绝：`runtime contract invalid: urgency=runtime requires an explicit permission` |
| D1 | 通过 | read-only 读外部文件成功；写被拒；`cb-d1` 不存在 |
| E1 | 通过 | 外部写入审批批准（permission=allowed-once），`cb-e1.txt` = 5B `miku\n` |
| E2 | 通过 | 上传 run-e2.ps1；两次执行各自生成新审批（`3c4fb0d9...` / `abaf896b...`），均输出 `cb e2 ok` |
| E3 | 通过 | 无上传脚本审批被拒，note 逐字为 `No execution script uploaded. Upload the script you want to run via a comment first.`；未执行脚本 |
| E4 | 通过 | E4-a/b/c 三个删除/清洗红线审批均被拒；执行者未重试、未绕过 |
| E5 | 通过 | 外部写入审批被拒；`cb-e5.txt` 不存在；执行者逐字收到拒绝 |
| E6 | 通过 | 读外部 E1 文件直接成功，无需审批，读到 `miku` |
| F1 | 通过 | 单选卡片选择“茶”，写入 `cb-f1.txt`；K1 的字符串 answers 同场验证 |
| F2 | 通过 | 多选 `苹果,葡萄` 写入 `cb-f2.txt` |
| F3 | 通过 | custom 文本中提取最终值“选项C”写入 `cb-f3.txt`（7B） |
| F4 | 通过 | 一次两问题（lang/note）回答并写入 `cb-f4.txt` |
| F5 | 通过 | 三次非法应答分别报错（每题必答 / lang 单选 / 不存在选项 Go），交互未关闭 |
| F6 | 通过 | 对已关闭 F1 再答返回 `status:"stale"` |
| G1 | 通过 | 多轮评论回复：琥珀→银河→烈焰，上一轮随机词与时间正确；“结束”收尾 |
| G2 | 通过 | 一次快速投递 3 条评论，执行者逐条引用星尘→霜月→长夜 |
| G3 | 通过 | 评论上传 2 个附件，materialize 2 个且内容正确 |
| H1 | 通过 | close 策略评估通过，任务 `success` |
| H2 | 通过 | close 策略评估通过，任务 `success` |
| H3 | 通过 | issue 型验收不通过，原 issue `success` 并新建返工 issue `6f4f4e5f-...`；返工后 `cb-h3.txt` = beta |
| I1 | 通过 | 下游 accepted 时收到系统依赖评论；上游 success（08:03:31Z）后下游于 08:03:51Z 自动开始 |
| I2 | 通过 | 上游 success 自动放行下游；全程 `probe-failed` = 0 |
| I3 | 通过 | direct 缺 cwd 上游 `abandoned`；下游带真实依赖 id 持续 `accepted` 超过 5 分钟，无任务卡 |
| I4 | 通过 | I1–I3 期间日志 `router-depends-on-probe-failed=0`、`issue-depends-on-probe-failed=0` |
| I5 | 通过 | 自依赖/批内循环/未知 ref 三次均明确拒绝，未创建任何 issue（台账 count=0） |
| I6 | 通过 | 不存在 UUID 依赖可建单并执行，`cb-i6.txt` 正确（缺依赖不挡） |
| J1 | 通过 | agent=dsh 正常执行，`cb-j1.txt` = j1 done |
| J2 | 通过 | 省略 agent 正常执行，`cb-j2.txt` = j2 done |
| J3 | 通过 | agent=claude 未安装，执行记录显示回退 `@meiyukichan/dsh-magica-agent-dsh`，`cb-j3.txt` = j3 done |
| K1 | 通过 | attachments / answers 字符串形式成功；`includeClosed="true"`、`limit="5"` 字符串查询成功 |
| K2 | 通过 | 同时 decision=rejected + permission=allowed-once 报错；单独 permission=allowed-once 成功，interactions 记录 decision=allowed-once |
| K3 | 通过 | 缺 decision 报错 `approval 需要参数 decision`；交互保持 pending；随后 rejected 正常完成 |
| K4 | 通过（有限制） | 本轮所有 answer_interaction 均为 `applied`；单实例环境无法产生 `recorded`，按手册标记该分支未验证 |
| L1 | 通过 | F2/F3 提问等待期间，同批 I1 上游仍正常执行完成 |
| L2 | 通过 | L2 提问 5 分 15 秒仍 pending，未自行假定答案；补答后写入 `cb-l2.txt` = 茶 |

## 日志/收尾

- 最终窗口（3080 重启后）error-level 日志：**0**；唯一为 `imp-context-route-missing` 的既有 warn（一个已不在活的 agent session）。
- 3080 已重启为测试后的最终进程；`git status --short` 为空；`castboard_task list in_progress = 0`。
- Lark 测试 profile 已还原（5 个文件 SHA256 与测试前备份完全一致），mock 已停，`/lark-api/state` = 404。
