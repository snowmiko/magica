# Lark 实机全场景测试记录（2026-12-21）

## 环境与启动

- DSH web：`http://127.0.0.1:3080`，进程启动于 `2026-12-21 00:41:30`；加载的 `packages/imp/host/lib/index.js`、`packages/castboard/host/lib/index.js` 构建时间为 `2026-12-21 00:39:34`，包含冷会话修复 `6c9ddde`。
- 测试 profile：`C:\Users\snowYuki\.dsh\profiles\web`，测试期间临时加入 `@meiyukichan/dsh-magica-imp-lark`，`wsDomain: http://127.0.0.1:3999`、`historyBackfill: false`；测试结束后已从 `.tmp/lark-e2e-web-profile-backup` 完整还原（5 个文件 SHA256 全部匹配，lark 插件热卸载）。
- mock：重启后重新拉起，端口 `3999`；临时 PID `11324`。重连后 `/state` 的 `clients=4`（包含目标 app `cli_ab9ba6dc223a1bf4`）。
- 测试对象：测1
  - appId：`cli_ab9ba6dc223a1bf4`
  - impAppId：`a9902df9-afc1-49ae-ba74-5a5cd655ed54`
  - p2p chatId：`oc_1fef22db5c0023df6a512af3c436ae5b`
  - group chatId：`oc_4ee14572d9c10b87b1053e2e3009a4ba`（神秘中转站）
  - 当前主 track：`625836c5-a84e-4b32-98ed-b4c6f13cf587`
  - 当前 main issue：`a0be717f-6fbd-4683-b7b0-9bbc8567b191`
  - 当前 assistant session：`session-583e62d1-1ab1-455e-9091-701c8a713faa`

## 结果总览

| 组 | 通过 | 失败 / 限制 |
|---|---|---|
| S1-S4 | 通过 | — |
| M1-M12 | 除 M8 外通过 | M8：sticker 仍生成 `(无内容)` 评论，未按“忽略”处理（已知问题复现） |
| C1-C7 | 通过 | — |
| O1-O5 | 通过 | O5 使用 bot 不在群的 chat，Lark 返回 230002 |
| Q1-Q9 | 通过 | Q10/Q11 由 Q5-Q8 的执行链路覆盖；无独立子 issue |
| G1-G3 | 通过 | G4 未能验证：当前群只绑定了目标 bot |
| 清理 | 完成 | 测试 profile 已还原、mock 已停止 |

## S：启动与连接

### S1 连接与 S2 `/lark-api/state`
- 重启后 mock 曾随 3080 一起消失，日志出现 `lark-sdk connect ECONNREFUSED 127.0.0.1:3999`。
- 重新启动 mock 后，`POST /lark-api/reconnect`（`appId=cli_ab9ba6dc223a1bf4`）返回 `{"ok":true}`；mock `/state` 的 `clients=1`。
- `/lark-api/state`：目标助手 `connected=true`，`label=测1`，`impAppId=a9902df9-afc1-49ae-ba74-5a5cd655ed54`。
- 结论：通过（mock 需要随 3080 重启后重新拉起并 reconnect）。

### S3 绑定稳定 / S4 不回补
- 测试开始前及重启后，目标 chat 的 track 仍为 `625836c5-...`，main issue 仍为 `a0be717f-...`，未发生重启换单。
- 测试开始时 `historyBackfill=false`，启动日志没有 `lark-backfilled`。
- 为 G1/M12 临时改为 `historyBackfill=true` 后，热重载产生了回补日志；测试后已改回 `false`，热重载后没有再次回补。
- 结论：S3/S4 通过（临时开关已恢复）。

## C：上下文、重启与压缩

### C1 初始三条上下文
- 会话 `session-583e62d1-...` 初始 `instructions` 上下文：
  - seq=17 `imp-lark-persona`
  - seq=18 `imp-lark-protocol`
  - seq=19 `imp-lark-context-dm`
- 校验：persona 3829 chars，`character` 开闭标签各占一行；`<discipline>`/`<libraries>` 存在；protocol 含 `track_id=625836c5-...`、`issue_id=a0be717f-...` 和完整标签；dm 含 chat/owner。
- persona 的 `skills` 列表带 `truncated="true"`（技能超过 `SKILLS_MAX`/条数预算，`persona`/`character` 本体未截断）。
- 结论：通过。

### C2 普通轮次不重复
- 注入 `e2e-c2-004331`，issue 复用 `a0be717f-...`，真实回复 `c2-ok`。
- 会话事件从 `events=52/impContexts=6` 增长到 `events=65/impContexts=6`；没有新增 `imp-lark-*` context 行。
- 结论：通过。

### C3 重启恢复与绑定
- 重启 3080 后注入 `e2e-c3-004305`。
- imp 日志：`issue-reused ... a0be717f-...`；session 仍为 `session-583e62d1-...`；没有新 issue/session；`imp-context-delivered ... imp-lark-persona、imp-lark-protocol、imp-lark-context-dm`（`resume` 路径）。
- 会话新增 `snapshot` 上下文 seq=39/40/41，`section` 分别为三条上下文；真实回复 `c3-ok`。
- 说明：当前实现日志事件名为 `imp-context-delivered`，测试手册中旧名 `imp-context-restored` 未出现。
- 结论：通过，且验证了 `6c9ddde` 的冷会话修复。

### C4 `/compact` 后重注入
- 通过 Playwright 打开会话并输入 `/compact`；UI 显示 `Compacted 69 history items (~12089 tokens)`。
- 下一条消息 `e2e-c4-compact-20261221` 触发 `imp-context-reinjected`（`snapshot`）；真实回复 `c4-ok`。
- 会话新增 seq=220-223：persona / protocol / remembered / dm；`remembered` 为 9 条（当时已有旧窗口）。
- 结论：通过；存在持久 remember 窗口，所以除三条基础上下文外多一条 remembered。

### C5 remembered 窗口与下一次压缩
- 要求助手 `imp_response` 带 `remember:true` 回复；真实回复 `c5-remember-ok`，imp 日志 `imp-response-remembered`。
- 第二次 `/compact`：UI 显示 `Compacted 16 history items (~6721 tokens)`。
- 下一条消息 `e2e-c5-after-compact-20261221` 触发 `imp-context-reinjected`；`imp-context-remembered` 从 9 条变为 1 条，旧窗口未带入；会话新增 seq=259-262；真实回复 `c5-ok`。
- 结论：通过。

### C6 侧栏冷会话打开/恢复
- 用户再次重启 3080（进程创建于 `01:09:00`）；mock 重新拉起、reconnect 后，不发送任何新用户消息。
- Playwright 展开 `测1` 工作区并打开冷会话 `测1 - 单聊`。
- 日志出现 `imp-context-recheck session-583e62d1-...: resume` 和 `imp-context-delivered ... imp-lark-persona、imp-lark-protocol、imp-lark-context-dm`，没有新增用户消息。
- 结论：通过（实际事件名仍为 `imp-context-delivered`）。

### C7 重启后压缩
- C6 后再次通过 UI 执行 `/compact`：`Compacted 127 history items (~37322 tokens)`。
- 注入 `e2e-c7-after-restart-compact-20261221`；`issue-reused ... a0be717f-...`，session 仍为 `session-583e62d1-...`。
- `imp-context-reinjected`；上下文快照 seq=659-662（persona、protocol、remembered count=1、dm）；真实回复 `c7-ok`。
- 结论：通过（无重复、seq 递增、旧窗口未带回）。

## M：入站消息类型

### M1 / M9 文本、去重
- M1 由 C2 文本消息覆盖：lark `message-ingested ok=true`，真实回复 `c2-ok`，ACK 200。
- M9：第二次注入同一 `message_id=e2e-c2-004331`；lark `message-ingested`，imp 日志 `message-deduped`；没有新增回复。
- 结论：通过。

### M2 mentions
- 事件 `e2e-m2-mentions-20261221`；`@_user_1/@_user_2` 渲染为 `@snowMiku/@测1`；issue 评论文本保留两个名字；真实回复 `m2-ok`。
- 结论：通过。

### M3 post 富文本
- 真实 post 消息 `om_x100b7db429478ca4dfead9c6d4d3fc1`：标题 + 两行文本 + 图片；图片下载 70762B，评论含三行文本和图片附件。
- 合成链接 post `e2e-m3-link-20261221`：评论显示 `Lark 链接(https://example.com/docs)`。
- 结论：通过。

### M4-M7 附件
- M4 图片：真实消息 `om_x100b7db4263498a0c4eb3af0a578d40`；图片 70762B 落盘，评论“发送了 1 个附件”。
- M5 文件：`om_x100b7db427e1b4a0df3fe2b6ef623b9`；`lark-file-ok.txt` 13B，内容核对通过。
- M6 语音：`om_x100b7db427b0c4a0dd476bfdb97bad3`；`voice.opus` 28915B，评论 `[语音]`。
- M7 视频：`om_x100b7db427715ca0de2d6476c1508cb`；`e2e-video.mp4` 788493B + 封面图 70762B，评论 `[视频]`。
- 结论：通过。

### M8 未知类型
- 注入 sticker（`e2e-m8-sticker-20261221`）：未崩溃，但创建了空评论 `(无内容)`，助手回复询问空消息。
- 结论：失败/已知问题：当前设计未按“忽略”处理。

### M10 延迟事件
- `e2e-m10-delayed-20261221`，`create_time` 落后约 15117 秒；lark 日志 `lark-message-delayed`，imp 日志 `message-deduped`。
- 结论：通过（按配置与去重策略标记，不产生新评论）。

### M11 群聊 @ / 不 @
- 带 @ 的群消息 `e2e-m11-group-at-20261221`：进入群 track `1452c607-...`，注入 `imp-lark-context-group`，真实群消息回复 `group-at-ok`。
- 不带 @ 的群消息 `e2e-m11-group-noat-20261221`：已入库但没有回复，群历史无新增。
- 结论：通过。

### M12 入群/退群事件
- 见 G1/G2：bot.deleted 触发 `lark-bot-removed` 和 `retired=true`，mock 4 个 app 级 WS 连接保持；bot.added 触发 `lark-group-history-primed ...: 20`，只在首条新消息附加一次历史。
- 结论：通过（实际入群历史为 20 条；测试手册 M12 写的 200 与 G1 的 20 不一致，以代码/旧报告为准）。

## O：出向

### O1 文本
- 多条文本回复已通过真实 Lark 历史验证（如 `c2-ok`、`c4-ok`）。结论：通过。

### O2 长文本
- 请求约 5200 字；真实历史出现两条 app 文本，长度 `3935` 与 `1570`，共 5505 字，顺序正确。结论：通过。

### O3 图片/文件
- 一次 `imp_response` 发送文本 + 图片 + 文件；真实历史依次出现 text、image、file，文件名为 `lark-file-ok.txt`。结论：通过。

### O4 群 @ / DM 忽略
- 群消息回复内容 `@_user_1 group-at-out-ok`；DM 在同样设置 `at` 时内容为 `dm-at-ignore-ok`，没有 @ 前缀。结论：通过。

### O5 失败出向
- 在目标 bot 不在的群 `oc_b727152fb0e919dd11d54905f4b9281b` 注入消息；Lark API 返回 `230002 Bot/User can NOT be out of the chat`；imp 日志 `response-undeliverable`，没有伪造成功。
- 副作用：为目标 app 新建了该群绑定/track（`219ddb54-...`），需在清理时决定是否 retire。

## Q：卡片、子 issue 与权限

### Q1 单选
- 助手调用 `ask_user_question`；卡片 interaction `8fe9aa36-bbdf-4daa-94bc-b87ea7cef284`；注入 `choice=茶` 后 `card-answered ... answered`；真实回复 `q1-茶`。
- 结论：通过。

### Q2 多选
- interaction `b462c971-d85f-4edb-ae9c-a81b8d1c1e87`；`form_value={chk_0:true,chk_2:true}` 提交；真实回复 `q2-苹果、葡萄`。
- 结论：通过。

### Q3 自定义输入
- interaction `a2988860-c222-479f-9879-101dca9d601d`；`form_value.custom=选项C`；真实回复 `q3-选项C`。
- 结论：通过。

### Q4 重复提交
- 再次注入 Q1 同一事件；lark 日志 `card-answered ... → not-found`；没有新的助手回复。
- 结论：通过。

### Q5 子 issue 写入
- 创建子 issue `7e92b31b-368a-4900-a91a-1b6303b225fa`；`.tmp/lark-q5.txt` 内容 `q5-ok`；主助手真实回复 `q5-done`。
- 结论：通过。

### Q6 子 issue 向主助手提问
- 创建子 issue `cf89ce57-e0d2-4bde-8893-a3249d081b65`；子任务评论询问文件名，主助手回复 `lark-q6.txt`；子任务写入 `.tmp/lark-q6.txt` = `q6-ok`；主助手回复 `q6-done`。
- 结论：通过。

### Q7 子 issue 无法决定，转问用户
- 创建子 issue `fad0a23a-b70a-4b54-a572-989d7712716c`；主助手创建用户问题卡片 interaction `ba6e79f0-d9fb-41fc-bb24-f979ac165c97`；注入 `alpha` 后主助手评论回子 issue；子任务写入 `.tmp/lark-q7.txt` = `alpha`；主助手回复 `q7-done`。
- 结论：通过。

### Q8 子 issue 提权
- 创建 read-only 子 issue `7dcb96ae-b4bc-4921-80d6-0f036ccfabfd`；写入被 read-only 拒绝，产生 approval interaction `3e303144-cc8b-4b84-a5fe-9b401df545f5`；主助手（assigner session `583e...`）批准 `allowed-once`；子任务写入 `.tmp/lark-q8.txt` = `q8-ok`；主助手回复 `q8-done`。没有向用户推审批卡片。
- 结论：通过。

### Q9 主助手自身提权
- 要求主助手直接写 `.tmp/lark-q9.txt` 并重试 `workspace-write`；imp 日志 `escalation-denied`，文件未创建，未推用户卡片；主助手回复 `q9-result-被拒...`。
- 结论：通过。

### Q10 / Q11 说明
- Q10（子 issue 结论回传主助手）：Q5-Q8 的最终 `q5-done/q6-done/q7-done/q8-done` 已覆盖。
- Q11（子 issue 权限）：Q5 的 workspace-write、Q8 的 read-only 提权已覆盖。
- Q1-Q4 卡片操作均未创建子 issue；该轮只触发了卡片交互。

## G：群聊与生命周期

### G1 入群历史
- 临时 `historyBackfill=true` 后注入 `im.chat.member.bot.added_v1`；日志 `lark-group-history-primed ...: 20`。
- 首条新群消息 `e2e-g1-history-message-20261221` 触发 `group-history-attached`，助手回复 `history-ok`；第二条群消息没有再次 `group-history-attached`，助手回复 `second-ok`。
- 结论：通过（实际 20 条）。

### G2 退群
- 注入 `im.chat.member.bot.deleted_v1`；日志 `lark-bot-removed`；目标群绑定 `retired=true`；mock 4 个 app 级连接保持；移群后 DM 仍正常回复 `g2-dm-ok`。
- 结论：通过。

### G3 重新加入 / 重新绑定
- 退群后再发群消息；创建新绑定 track `35957b19-9c8b-43da-9690-6398396586b4` 与新 issue `612ce427-60c6-4fed-b784-5445d7d1178a`；真实回复 `rejoin-ok`。
- 结论：通过。

### G4 多 bot 同群
- 当前 `lark-sessions.json` 中目标群 `oc_4ee14572...` 只有测1的 app 绑定，无法确认第二个 bot 同群，未执行。
- 结论：未能验证（环境限制）。

## 待补与清理

- [x] C6：重启后从侧栏打开冷会话，验证上下文恢复。
- [x] C7：压缩后重启，验证旧 session 复用与上下文重注。
- [x] 恢复 web profile（删除临时 lark 覆盖/依赖），停止 mock；lark 插件热卸载，`/lark-api` 已返回 404。
- [ ] 测试产生的临时 track/binding（如 O5 的 `219ddb54-...`、G3 的 `35957b19-...`）与子 issue 尚未删除（按需清理）。
- [ ] 将本记录与必要测试脚本归档。

## 关键命令/日志

- lark 日志：`C:\Users\snowYuki\.dsh\logs\dsh-magica-imp-lark\log-2026-12-21.ndjson`
- imp 日志：`C:\Users\snowYuki\.dsh\logs\dsh-magica-imp\log-2026-12-21.ndjson`
- mock：`http://127.0.0.1:3999/state`
- lark API：`http://127.0.0.1:3080/lark-api/state`
- 本地测试 profile 的 `historyBackfill` 已恢复为 `false`。
