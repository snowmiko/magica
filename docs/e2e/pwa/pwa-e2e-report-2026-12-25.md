# PWA 全量压测记录（2026-12-25）

- 对象：`@meiyukichan/dsh-magica-pwa`（left-tab / 设置页改版后的构建）
- 环境：DSH Web `http://127.0.0.1:3080`，CDP 端口 `9366`，本地测试页端口 `3997`
- 命令：

```powershell
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9366'
node packages/pwa/rust/scripts/ultra-stress.mjs 100 9366 3997
```

## 结果

- **100 轮，`fails=0`**
- 结束时 `finalTabs=1`
- JS errors：`0`
- `jank max=17ms`

## 覆盖

- 标题栏/菜单/标签操作、地址栏打开与刷新；
- 设置 tab、左侧分类切换、`/settings.json` 表单提交、`githubUrl` 往返与恢复；
- 下载页、最大化切换、主题 IPC、历史后退/前进；
- `window.open('')` 占位不产生幽灵标签；
- 全量结束后标签收敛为 1 个，设置恢复基线。

## 限制

- 该轮压测发生在 left-tab 改版之后；此后针对 URL 路由的修复只做了针对性 CDP 验证，**没有重新执行 100 轮全量压测**。
- 本记录不替代新的全量复跑；后续大改后应重新运行上面的命令更新记录。
