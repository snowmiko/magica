# Lark 助手 E2E 回归测试报告（2026-12-25）

- 实例：DSH Web 3080，源码 HEAD `7b10a104` + 未提交 Lark 改动（`normalize.ts`/`context.ts`/`service.ts`/`index.ts`）。
- 测试方式：真实 3080 + 本地 mock Lark WS（`wsDomain=http://127.0.0.1:3999`）+ 真实助手会话；Lark 源码单测 93/93 通过。
- 目标：`测1` / app `cli_ab9ba6dc223a1bf4` / DM `oc_1fef22db5c0023df6a512af3c436ae5b` / track `625836c5-a84e-4b32-98ed-b4c6f13cf587` / main issue `a0be717f-6fbd-4683-b7b0-9bbc8567b191`。
- 结论：**43/43 E2E 场景通过**；M8 sticker 现已按测试手册忽略（旧轮次为失败项）。

## 结果矩阵

| 组 | 结果 | 摘要 |
|---|---|---|
| S1-S4 | 通过 | 连接、state、track/main issue 稳定、historyBackfill=false 时无历史回补 |
| C1-C7 | 通过 | 三条上下文、不重复、重启恢复、压缩重注入、remembered、冷打开、重启后压缩 |
| M1-M12 | 通过 | text/mentions/post/图片/文件/语音/视频/未知类型/去重/延迟/群聊/入群退群 |
| O1-O5 | 通过 | 文本、超长分片、图片+文件、群 @/DM 忽略、失败出向 230002 |
| Q1-Q11 | 通过 | 单选/多选/自定义/重复提交、子 issue、relay 提问、用户卡片、提权、结论回传 |
| G1-G4 | 通过 | 入群历史一次、退群 retire、重新加入新绑定、多 bot |

## 关键证据

- S1-S4
  - mock `/state` 目标 app 连接（重启后曾因 mock 未启动出现 SDK 连接重试；启动 mock 后通过 `/lark-api/reconnect` 恢复，最终 clients 含目标 app）。
  - `/lark-api/state`：`测1 connected=true`。
  - `lark-sessions.json` / `imp-tracks.json`：DM track `625836c5-...`、main issue `a0be717f-...` 未变；`historyBackfill=false` 启动时没有新的 `lark-backfilled`。
- C1-C7
  - 初始/恢复：`imp-context-delivered` 三条 `imp-lark-persona/protocol/context-dm`；冷打开无新消息也触发。
  - C2：第二条普通消息后上下文条数不变。
  - C4/C7：UI `/compact` 成功，日志 `imp-context-reinjected`，新 seq 三条基础上下文。
  - C5：`imp_response remember:true` 后压缩，重注入包含 `imp-lark-context-remembered`（seq 3996）。
- M1-M12
  - M2：`@_user_1/@_user_2` 在会话中还原为 `@snowMiku @测1`。
  - M3：真实带图 post（121102B）与链接 post 均入站；评论保留标题/行/`Lark 链接(https://example.com/docs)`。
  - M4-M7：真实上传 image/file/audio/media 并注入；附件落盘 121102B、15B、28915B、788493B + 封面 121102B。
  - M8：新 message id 注入 sticker 后无 `message-ingested`、无会话新增、无空评论。
  - M9：重复 message id 第二次 `message-deduped`。
  - M10：旧 create_time 记录 `lark-message-delayed`（15607s）。
  - M11：群 @ 进入群 track 并回复；不 @ 只入库不回复。
  - M12：bot.added 预取 20 条历史，首条消息只附一次 `group-history-attached`；bot.deleted retire 绑定且 app WS 不断。
- O1-O5
  - O1：真实文本回复。
  - O2：真实聊天两片 3987 + 2063 字，顺序正确。
  - O3：真实聊天依次出现文本、image、file（`lark-q5-20261225.txt`）。
  - O4：群回复 `@_user_1 group-at-out-20261225-ok`；DM 内容为纯文本 `dm-at-ignore-20261225-ok`。
  - O5：`response-undeliverable`，Lark 230002。
- Q1-Q11
  - Q1/Q2/Q3：卡片 `answered`、助手收到选择并回复；Q4 重放 `not-found`。
  - Q5：子 issue `19c81c06-...` 写入 `.tmp/lark-q5-20261225.txt`（15B）。
  - Q6：子 issue 先问主助手文件名/内容，再写 `.tmp/lark-q6-20261225.txt`。
  - Q7：用户卡片选 A 后只写 `.tmp/lark-q7-20261225-a.txt`，b 不存在。
  - Q8：read-only 子 issue 经主助手内部批准 `workspace-write` 写文件；未向用户推审批卡。
  - Q9：主助手写文件触发 `escalation-denied`，文件不存在，未推用户卡片。
  - Q10/Q11：由 Q5-Q8 的结论回传、workspace-write/read-only 权限覆盖。
- G1-G4
  - G1：`lark-group-history-primed: 20`，首条消息 `group-history-attached`，第二条无重复附加。
  - G2：`lark-bot-removed`、`retired=true`，4 个 app WS 保持。
  - G3：重新加入后新 track `f5cbecc1-...` 并回复。
  - G4：自身 bot `message-self-skipped`，其他 bot 消息入库并回复。

## 测试记录与注意事项

- Q3 首次手工注入带了 `submit:true` 到无选项自定义表单，得到 `invalid`；去掉 `submit` 后 `answered`，属于测试脚本拼装错误，非产品缺陷。
- Q9 首次只要求“尝试 write”，助手直接停止；补发要求携带 `danger-full-access` 重试后才出现 `escalation-denied`，随后验证通过。
- 本轮结束时将恢复原始 profile（移除临时 mock/`historyBackfill` 覆盖）并停止 mock。
