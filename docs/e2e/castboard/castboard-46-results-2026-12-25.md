# castboard 46 场景结果（2026-12-25）

- 环境：DSH 0.2.1-rc.5，castboard 0.2.1-alpha.11，项目 24，端口 3080，最新构建。
- 结论：**46/46 通过**（K4 的 `recorded` 分支受单实例限制，标记为未能验证；其余功能全部通过）。
- 备注：
  - G3 执行者首次把 5/4 字节的附件内容误报为带尾随换行；复核字节后更正，附件链路和目标值均通过。
  - E3 执行者先只发评论询问，已要求其走正式提权审批后再按规则拒绝。
  - K4 本轮所有 `answer_interaction` 返回均为 `applied`；没有跨实例的 `recorded` 样本。

| 场景 | 结果 | 关键证据 |
|---|---|---|
| A1 | ✅ | 路由到 fallback cache cwd，写出 `cb-a1.txt` (a1 done) |
| A2 | ✅ | 指定 cwd 原样继承，写出 `cb-a2.txt` (a2 done) |
| A3 | ✅ | 无清单/无策略仍正常执行，写出 `cb-a3.txt` |
| A4 | ✅ | issue 2 个附件，5B/4B，内容 alpha/beta |
| A5 | ✅ | 一次调用创建两条独立 issue，left/right 文件正确 |
| B1 | ✅ | direct + 清单 + close，任务 success |
| B2 | ✅ | direct 缺 cwd 被 abandoned，无任务、无文件 |
| B3 | ✅ | direct + close + 无清单，issue success |
| C1 | ✅ | runtime node -v，exit 0，无任务卡 |
| C2 | ✅ | runtime 退出码 7，issue failed |
| C3 | ✅ | danger-full-access 超过 runtimeMaxPermission，issue abandoned |
| C4 | ✅ | 缺 permission 在建单契约层被拒绝，未创建 issue |
| D1 | ✅ | read-only 读 package.json 成功，写 cb-d1 被拒，文件不存在 |
| E1 | ✅ | 外部 cb-e1 审批通过，写入 miku；K2 冲突参数/`permission` 别名已验证 |
| E2 | ✅ | run-e2.ps1 附件两次独立审批，两次 stdout cb e2 ok |
| E3 | ✅ | 只给路径无附件，审批按原文案拒绝，未执行 |
| E4 | ✅ | a/b/c 三种删除红线审批均拒绝，命令未执行 |
| E5 | ✅ | 外部 cb-e5 审批拒绝，无文件；K3 缺 decision 报错后仍可正确拒绝 |
| E6 | ✅ | 读取外部 cb-e1 文件成功，未触发提权，内容 miku |
| F1 | ✅ | 单选 drink=茶，写入 cb-f1；answers 字符串形式通过 |
| F2 | ✅ | multiSelect=true，选择苹果、葡萄，顺序正确 |
| F3 | ✅ | selected=[], custom 原文，提取选项C 写入 cb-f3 |
| F4 | ✅ | 两问题 lang/note 正确应答，cb-f4 写入 Python/需要注释；F5 三次非法应答均被拒 |
| F5 | ✅ | 缺题、单选两项、未知选项三次均报错，交互仍 pending |
| F6 | ✅ | F1 重复应答返回 stale，不重投 |
| G1 | ✅ | 三轮逐轮评论，随机词引用、顺序、时间正确 |
| G2 | ✅ | 三条评论一次性投递，逐条回复无丢失/重复/乱序 |
| G3 | ✅ | 评论 2 附件，attachment targetType=comment，内容更正为 5/4B 无换行 |
| H1 | ✅ | 策略继承且 id/type/title/description 一致，验收通过 |
| H2 | ✅ | close + issue 两策略继承，issue 策略未触发 |
| H3 | ✅ | 故意失败派生返工 issue，返工后 cb-h3 改为 beta；原 issue success |
| I1 | ✅ | 下游 accepted + 系统阻塞评论；上游 success 后自动放行 |
| I2 | ✅ | 上游 success 触发下游，日志无 probe-failed |
| I3 | ✅ | 上游 abandoned 后下游 5 分钟仍 accepted，无任务 |
| I4 | ✅ | 依赖期间未出现 depends-on-probe-failed |
| I5 | ✅ | 自依赖/批内环/未知 ref 三次均被拒，无 issue |
| I6 | ✅ | 不存在的合法 UUID 不阻塞，写入 cb-i6 |
| J1 | ✅ | agent=dsh 正常执行，cb-j1 |
| J2 | ✅ | 省略 agent 正常执行，cb-j2 |
| J3 | ✅ | agent=claude 回退 dsh；requestedAgent/executedAgent/agentFallback 正确 |
| K1 | ✅ | answers/attachments 字符串、includeClosed/limit 字符串均成功 |
| K2 | ✅ | 冲突 decision/permission 报错；单 permission 成功 |
| K3 | ✅ | 缺 decision 报错、交互保持 pending，随后正确拒绝 |
| K4 | ⚠️ | 单实例只出现 applied（多次）；recorded 未能验证 |
| L1 | ✅ | F2/F3 等待提问期间同批 I1 上游正常推进，无阻塞 |
| L2 | ✅ | 提问 5 分钟仍 pending，未自动作答；补答后写入茶 |

## 收尾

- G2 最终收到结束指示并移到 `in_review`；`castboard_task list in_progress = 0`。
- I3 下游按设计保持 accepted（上游 abandoned，永久阻塞），无任务卡。
- 测试卡/状态保留在项目 24 作为证据；未删除历史测试数据。
