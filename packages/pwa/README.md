# @meiyukichan/dsh-magica-pwa

把 DSH Web 包成原生桌面窗口的 DSH 插件：宿主在 workspace 的 `packages/pwa/`，Rust 桌面壳整体位于 [`rust/`](rust/)。PWA 是独立插件，**不注册 Cordis 服务**。

- **宿主半侧** `src/index.ts`：加载时补齐桌面的 `DeepSeek Harness Pwa.exe`（桌面缺失才从包内 `build/` 复制，失败只记日志）。桌面配置已移到壳内，不再注册插件设置路由或客户端设置页。
- **Rust 桌面壳** `rust/`：tao + wry 的原生窗口；`cargo build --release` 产物为 `rust/target/release/dsh-magica-pwa.exe`。标题栏 ⋯ 菜单里的「设置」打开壳内 `/settings` tab。

## 目录

```
packages/pwa/
├─ package.json / cordis.patch.yml / locale/ / tsconfig*.json
├─ src/                 # Host-only TS sources
├─ tests/               # node --test unit tests
├─ scripts/             # pnpm build / typecheck / clean
├─ build/               # Build output: DeepSeek Harness Pwa.exe (for packaging)
└─ rust/                # Rust desktop shell (Cargo workspace, crates, assets, icons, docs, legacy scripts)
```

## 构建

在 workspace 根目录执行：

```powershell
pnpm install
pnpm --filter @meiyukichan/dsh-magica-pwa build
pnpm --filter @meiyukichan/dsh-magica-pwa typecheck
pnpm --filter @meiyukichan/dsh-magica-pwa test
```

`pnpm --filter @meiyukichan/dsh-magica-pwa build` 顺序：清空 `lib/`、`build/` → esbuild 构建 `lib/index.js`（宿主 ESM）→ `tsc` 生成 `lib/types` → 在 `rust/` 执行 `cargo build --release` → 复制 exe 到 `build/DeepSeek Harness Pwa.exe` 与 `%USERPROFILE%\Desktop\DeepSeek Harness Pwa.exe`。

> 桌面 exe 正在运行时覆盖会失败：构建脚本会明确报错并以非零退出，请先关闭正在运行的应用再重试。
> 发布/CI 构建可设置 `DSH_PWA_SKIP_DESKTOP_COPY=1`，只生成包内 `build/DeepSeek Harness Pwa.exe`、不覆盖桌面 exe。
> 不要提交 `lib/`、`build/`、`rust/target/`（已在 `.gitignore` 中）。

## 设置

设置持久化在 `~/.dsh/storages/dsh-pwa/settings.json`，由桌面壳内的「⋯ → 设置」tab 管理；设置页左侧按「通用设置 / 外观 / 启动 / GitHub」分类：

```json
{
  "barHeight": 32,
  "port": 3080,
  "logo": { "light": "C:/path/l.png", "dark": "C:/path/d.png" },
  "launchCommand": "dsh web --port 3080 --no-open",
  "githubUrl": "https://github.com/snowmiko/magica.git"
}
```

- 设置页与壳内 `/settings.json` 使用扁平形状 `{ barHeight, port, logoLight, logoDark, launchCommand, githubUrl }`；保存后重启桌面壳生效。
- `githubUrl` 默认 `https://github.com/snowmiko/magica.git`，只接受 `http://` / `https://`；标题栏 GitHub 按钮和菜单都使用该配置，并在 App 内新 tab 打开。
- 标题栏高度范围 21~64；端口 1~65535；Logo 留空表示使用 Rust 内置鲸鱼；两个 Logo 都为空时不写 `logo` 键。
- 设置保存采用临时文件 + rename 原子落盘。

## 说明

- 新代码面向 DSH `0.2.0 ~ 0.2.2`（基线 `0.2.1-rc.5`）；不声明 `engines.dsh`。
- 依赖真实 `@deepseek-ai/dsh-*` 类型，运行构建 / 类型检查前需要先在 workspace 根目录 `pnpm install`。
- 构建后的插件未在 dev profile 实际安装验证（按仓库要求不自动安装、不改 `~/.dsh/profiles/web`）。
- `magicaEventLog` 是可选服务：存在时 PWA 通过 `ctx.get` 使用日志；服务不在时仍可加载。
- Rust 壳把 `dsh web` 的 stderr 直接追加到 `dsh-web-YYYY-MM-DD.log`，不创建 stderr pipe；壳退出后 `dsh web` 继续运行时也不会留下读端已关闭的断管。stdout 仍由壳读取启动 URL 并脱敏写入日志。

## 安装后把 exe 放到桌面（postinstall）

`package.json` 里有 `postinstall`（`node scripts/postinstall.mjs`）：安装完成后把包内 `build/` 的
`DeepSeek Harness Pwa.exe` 复制到桌面；如果桌面已有旧版会尝试覆盖，升级后自动更新。若旧 exe 正在运行导致
`EBUSY/EPERM/EACCES` 无法覆盖，则忽略本次覆盖、不阻塞安装。

注意：**pnpm 10+ 默认不运行依赖包的 build 脚本**（会报 `Ignored build scripts: @meiyukichan/dsh-magica-pwa`），
所以 `dsh plugin --profile web add .` 往往看不到 postinstall 的输出。两种处理方式：

- 在 profile 的 `pnpm-workspace.yaml` 里给 `allowBuilds` 加上本包：

  ```yaml
  allowBuilds:
    '@meiyukichan/dsh-magica-pwa': true
  ```

  然后在 profile 目录执行 `pnpm rebuild @meiyukichan/dsh-magica-pwa`（或重新安装）让 postinstall 跑起来。
- 不处理也可以：插件**加载时**宿主半侧（`src/index.ts`）会再做一次同样的覆盖尝试；同样，运行中无法覆盖会忽略。
