# PWA 桌面壳 E2E / 压测指南

> 对象：`@meiyukichan/dsh-magica-pwa`（Rust + WebView2 桌面壳）
> 最近记录：[pwa-e2e-report-2026-12-25.md](pwa-e2e-report-2026-12-25.md)
> 以下命令默认在**仓库根目录**执行，路径均相对仓库根目录。

## 1. 前置条件

- Windows，已安装 WebView2 Runtime；
- `dsh web` 运行在 `http://127.0.0.1:3080`；
- Node.js 18+，并已安装 Playwright（脚本会尝试全局模块，或通过 `PWA_PLAYWRIGHT_MODULES` 指定模块目录）；
- 压测期间需要给桌面壳打开 WebView2 远程调试端口；
- 整个压测结束前不要手动关闭桌面壳。

## 2. 构建与单测

构建时避免覆盖正在运行的桌面 exe：

```powershell
$env:DSH_PWA_SKIP_DESKTOP_COPY = '1'
pnpm --filter @meiyukichan/dsh-magica-pwa build
```

单测：

```powershell
pnpm --filter @meiyukichan/dsh-magica-pwa test
cargo test --manifest-path packages/pwa/rust/Cargo.toml
```

构建产物在 `packages/pwa/build/DeepSeek Harness Pwa.exe`。

## 3. 启动桌面壳与 CDP

先打开远程调试端口，再启动桌面壳：

```powershell
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9366'
& "packages/pwa/build/DeepSeek Harness Pwa.exe"
```

需要让壳直接打开某个地址时追加 `--url`；不要把手动 token 写进仓库或测试记录。壳正常启动时会自行连接/拉起 DSH 并取得 token。

## 4. 全量压测

在已启动桌面壳的前提下执行：

```powershell
node packages/pwa/rust/scripts/ultra-stress.mjs 100 9366 3997
```

参数依次是：

```text
轮数（默认 100）  CDP 端口（默认 9366）  本地测试页端口（默认 3997）
```

脚本会：

- 启动本地测试页服务 `127.0.0.1:3997`（`/p0..p9`、`/ha`、`/hb`、`/x`）；
- 通过真实点击/标题栏菜单/地址栏操作标签页；
- 从 `⋯` 菜单打开设置 tab，定期切换左侧分类 tab；
- 真实提交 `/settings.json` 表单，验证 `githubUrl` 往返并在结束前恢复；
- 验证最大化切换、主题 IPC、历史后退/前进、`window.open('')` 占位不会产生幽灵标签；
- 结束时把标签收敛为 1 个，但不关闭应用。

通过标准：

```text
ULTRA RESULT rounds=100 fails=0 finalTabs=1
js errors total=0 ...
```

退出码为 `0` 才算全量通过；`jank max` 记录本轮 rAF 最大帧间隔，用于观察卡顿。

## 5. 记录方式

压测结束后在本目录新增记录，例如 `pwa-e2e-report-<日期>.md`，至少记录：

- 构建/版本、DSH 端口；
- 实际执行的轮数与命令；
- `ULTRA RESULT`、`js errors`、`jank max`；
- 本轮覆盖的特殊分支与失败/未验证项；
- 测试后是否恢复设置、关闭调试端口。
