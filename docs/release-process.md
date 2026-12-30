# 发布流程与版本顺序

> 适用：madoka 的 0.2.x **pnpm workspace** 发布。目标是把“版本号、workspace 依赖、npm 发布、验证、失败处理”做成可重复的 release playbook。
>
> 最近一次执行方案：**2026-12-30，`0.2.1-alpha.15`**。后续发布只替换版本号，流程不变。
>
> 旧流程（根目录独立包、`link:../dsh-magica-*`、发布前切 npm range、发布后恢复 link）已不适用于当前仓库。

---

## 1. 版本策略

当前 workspace 共 20 个发布包。0.2.1 线统一使用同一个版本号：

- 本轮目标：**`0.2.1-alpha.15`**
- 下一轮统一递增为 `0.2.1-alpha.16`，不要每个包各自递增
- 根包 `@meiyukichan/madoka-root` 是 `private`，不发布；其版本号与发布线保持一致
- `rune`、`index` 不在当前 `packages/` workspace 内，不随本次 workspace 发布

| # | 包 | workspace 路径 | 形态 |
|---|---|---|---|
| 1 | `@meiyukichan/dsh-magica-spellbook-contract` | `packages/spellbook/contract` | 契约/类型 |
| 2 | `@meiyukichan/dsh-magica-event-log` | `packages/spellbook/event-log` | 运行时库 |
| 3 | `@meiyukichan/dsh-magica-toolkit` | `packages/spellbook/toolkit` | 运行时库 |
| 4 | `@meiyukichan/dsh-magica-agent-executor` | `packages/spellbook/agent-executor` | 运行时库 |
| 5 | `@meiyukichan/dsh-magica-imp-contract` | `packages/imp/contract` | 契约/类型 |
| 6 | `@meiyukichan/dsh-magica-teamwork-contract` | `packages/teamwork/contract` | 契约/类型 |
| 7 | `@meiyukichan/dsh-magica-teamwork-store` | `packages/teamwork/store` | 存储实现 |
| 8 | `@meiyukichan/dsh-magica-teamwork-server` | `packages/teamwork/server` | 本地 HTTP 服务 |
| 9 | `@meiyukichan/dsh-magica-teamwork-sdk` | `packages/teamwork/sdk` | SDK/provider |
| 10 | `@meiyukichan/dsh-magica-teamwork-auth` | `packages/teamwork/auth` | 出站认证 |
| 11 | `@meiyukichan/dsh-magica-teamwork-client` | `packages/teamwork/client` | 客户端/UI |
| 12 | `@meiyukichan/dsh-magica-teamwork-login` | `packages/teamwork/login` | 登录实现 |
| 13 | `@meiyukichan/dsh-magica-castboard-contract` | `packages/castboard/contract` | 契约/类型 |
| 14 | `@meiyukichan/dsh-magica-castboard-client` | `packages/castboard/client` | 客户端/UI |
| 15 | `@meiyukichan/dsh-magica-castboard-host` | `packages/castboard/host` | 控制面 host |
| 16 | `@meiyukichan/dsh-magica-agent-dsh` | `packages/agent/dsh` | 执行面插件 |
| 17 | `@meiyukichan/dsh-magica-imp` | `packages/imp/host` | 助手宿主插件 |
| 18 | `@meiyukichan/dsh-magica-imp-lark` | `packages/imp/lark` | 飞书接入插件 |
| 19 | `@meiyukichan/dsh-magica-castboard` | `packages/suite` | 顶层安装壳/插件 |
| 20 | `@meiyukichan/dsh-magica-pwa` | `packages/pwa` | 独立插件/桌面壳（不注册服务） |

发布前检查 npm 上最新版本，避免版本冲突：

```powershell
npm view @meiyukichan/dsh-magica-castboard version
npm view @meiyukichan/dsh-magica-imp-lark version
npm view @meiyukichan/dsh-magica-pwa version
npm view @meiyukichan/dsh-magica-castboard-host version
```

说明：2026-12-21 发布时，前 15 个拆分包尚未在 npm 存在；`castboard`、`agent-dsh`、`imp`、`imp-lark`、`pwa` 已有 `0.2.1-alpha.10`。2026-12-25 全部 20 个包统一从 `0.2.1-alpha.11` 升级到 `0.2.1-alpha.12`。2026-12-28 全部 20 个包统一从 `0.2.1-alpha.12` 升级到 `0.2.1-alpha.13`。2026-12-30 全部 20 个包统一从 `0.2.1-alpha.13` 升级到 `0.2.1-alpha.14`，随后因旧设备身份回退逻辑移除，再从 `0.2.1-alpha.14` 升级并发布 `0.2.1-alpha.15`。

## 2. 依赖顺序

依赖边用 `workspace:*` 表达，发布顺序必须是：

1. `@meiyukichan/dsh-magica-spellbook-contract`
2. `@meiyukichan/dsh-magica-event-log`
3. `@meiyukichan/dsh-magica-toolkit`
4. `@meiyukichan/dsh-magica-agent-executor`
5. `@meiyukichan/dsh-magica-imp-contract`
6. `@meiyukichan/dsh-magica-teamwork-contract`
7. `@meiyukichan/dsh-magica-teamwork-store`
8. `@meiyukichan/dsh-magica-teamwork-server`
9. `@meiyukichan/dsh-magica-teamwork-sdk`
10. `@meiyukichan/dsh-magica-teamwork-auth`
11. `@meiyukichan/dsh-magica-teamwork-client`
12. `@meiyukichan/dsh-magica-teamwork-login`
13. `@meiyukichan/dsh-magica-castboard-contract`
14. `@meiyukichan/dsh-magica-castboard-client`
15. `@meiyukichan/dsh-magica-castboard-host`
16. `@meiyukichan/dsh-magica-agent-dsh`
17. `@meiyukichan/dsh-magica-imp`
18. `@meiyukichan/dsh-magica-imp-lark`
19. `@meiyukichan/dsh-magica-pwa`
20. `@meiyukichan/dsh-magica-castboard`

规则：

- **先契约、后实现、再消费者、最后顶层壳**。
- `teamwork-server` 必须在 `teamwork-sdk` 之前；`teamwork-store` 必须在 `teamwork-server` 之前。
- `castboard`（`packages/suite`）依赖已经包含 teamwork / spellbook / agent / imp 组件，必须最后发。
- `imp-lark` 与 `castboard` 没有互相依赖；建议 `imp` / `imp-lark` 先于顶层 `castboard`，便于验证安装闭包。
- `pwa` 是独立插件/桌面壳，不注册 Cordis 服务；它不进入顶层 `castboard` 的安装闭包，按需单独安装。
- 顶层用户安装入口仍是 `@meiyukichan/dsh-magica-castboard`，用户不需要逐个安装内部组件。

## 3. workspace 依赖与发布

本仓库是 pnpm monorepo：

```yaml
# pnpm-workspace.yaml
packages:
  - 'packages/*/*'
  - 'packages/suite'
```

包内 `dependencies` 使用 `workspace:*`，例如：

```json
"@meiyukichan/dsh-magica-castboard-contract": "workspace:*"
```

发布机制：

- **使用 `pnpm publish`，不要用 `npm publish`**；
- pnpm 会在发布的 tarball 中把 `workspace:*` 改写成当前版本（如 `0.2.1-alpha.15`），但工作树里的 `package.json` 仍保持 `workspace:*`；
- 不需要、也不应该在发布前把依赖改成 `^版本` 或恢复成 `link:`；
- 发布后 tag 直接打在 workspace 的 release 提交上即可；消费者从 npm 拿到的是具体版本依赖，从 Git 构建则走 workspace；
- 发布前用 `pnpm pack` / `npm pack --dry-run` 检查 tarball，确认 `package.json` 内的依赖已经是具体版本，而不是 `workspace:*`。
- **workspace 发布不需要依赖包先出现在 npm**：`pnpm publish` 打包时已把 `workspace:*` 改写为目标版本，registry 也不会校验依赖版本是否存在；只要按依赖顺序发布即可。消费者安装和发布后 `npm view` 验证才需要等 registry 传播完成。

不要改内部依赖为手写 `link:`；本地开发由 workspace 自动解析。

## 4. npm 登录与 2FA

### 4.1 配置 token

`npm whoami` 成功只说明 token 能认证，不代表能免 2FA 发布。

在 `~/.npmrc`（本机是 `C:\Users\snowYuki\.npmrc`）中需要：

```ini
registry=https://registry.npmjs.org/
//registry.npmjs.org/:_authToken=<TOKEN>
```

不要把 token 写进仓库、提交、日志或聊天。`~/.npmrc` 已经有 `_authToken` 时，先确认能否 `npm whoami`。

### 4.2 为什么设置了 token 还会弹浏览器

npm 发布是写操作。若账号开启 **two-factor authentication / auth-and-writes**，即使 `_authToken` 有效，发布仍可能要求：

- 在浏览器里点允许；或者
- 提供 OTP：`npm publish --otp=<code>`。

这是账号 2FA 策略，不是 `~/.npmrc` 没配好。需要免人工确认时，用 Granular Access Token：

- 勾选 **Bypass two-factor authentication (2FA)**；
- Permissions 选 **Read and write (publish and stage)**；
- 限制到 `@meiyukichan` scope；
- 发布完成后撤销/轮换，token 只在 `~/.npmrc` 里。

### 4.3 prerelease 必须指定 tag

npm 11 发布 prerelease 版本时，如果没有 `--tag` 会报错：

```text
You must specify a tag using --tag when publishing a prerelease version.
```

当前仓库 dist-tags 使用 `latest`：

```powershell
pnpm --filter <package-name> publish --access public --tag latest
```

不要混用 `latest` 和 `alpha`；如果以后改 dist-tag，需同步更新安装说明。

## 5. 单包发布命令

在仓库根目录执行（先确认 `package.json` 的 version 已经是目标版本，且工作树 clean）：

```powershell
pnpm --filter @meiyukichan/dsh-magica-spellbook-contract publish --access public --tag latest
```

其余包同理，按第 2 节的顺序执行。示例：

```powershell
pnpm --filter @meiyukichan/dsh-magica-spellbook-contract publish --access public --tag latest
pnpm --filter @meiyukichan/dsh-magica-event-log publish --access public --tag latest
pnpm --filter @meiyukichan/dsh-magica-toolkit publish --access public --tag latest
pnpm --filter @meiyukichan/dsh-magica-agent-executor publish --access public --tag latest
# ... 按第 2 节继续
pnpm --filter @meiyukichan/dsh-magica-pwa publish --access public --tag latest
pnpm --filter @meiyukichan/dsh-magica-castboard publish --access public --tag latest
```

发布前建议：

- `pnpm --filter <package-name> pack --pack-destination <临时目录>`，检查 tarball 内的 `package.json`；
- tarball 中内部依赖应为 `0.2.1-alpha.15`，不能是 `workspace:*`；
- 确认 `lib/` 产物存在、没有 `*.js.map`（仓库已忽略 `lib/`，发布前需要先 build）；
- PWA 还要先构建 Rust 壳：`pnpm --filter @meiyukichan/dsh-magica-pwa build`，确认 `build/DeepSeek Harness Pwa.exe` 在 tarball 内。该 build 默认会覆盖桌面上的 exe，构建前先关闭正在运行的桌面壳；发布/CI 可用 `DSH_PWA_SKIP_DESKTOP_COPY=1` 只构建包产物、暂不覆盖桌面；
- 确认 package.json 版本与 Git tag 对应。

## 6. 发布后必须等待传播

npm 发布后 registry 可能需要一段时间才在所有节点可见。**不要因为刚发完 `npm view` 看不到就重复 publish**（版本不可覆盖）。

每个包发布后验证：

```powershell
npm view @meiyukichan/dsh-magica-teamwork-sdk@0.2.1-alpha.15 version --prefer-online
npm view @meiyukichan/dsh-magica-teamwork-sdk dist-tags --json
```

依赖包的验证重点是：

```powershell
npm view @meiyukichan/dsh-magica-castboard@0.2.1-alpha.15 dependencies --json
npm view @meiyukichan/dsh-magica-imp-lark@0.2.1-alpha.15 dependencies --json
```

预期：依赖里出现 `0.2.1-alpha.15`，不出现 `workspace:` 或 `link:`。

若 `npm view` 暂时未返回：

1. 等待 1–5 分钟重试，使用 `--prefer-online`；
2. 检查 `pnpm publish` 的退出码和输出；
3. 确认 `dist-tags.latest` 指向目标版本；
4. 确认是 registry 传播延迟，而不是版本号写错/包名写错；
5. 只有确认版本真的未发布、且发布命令从未成功时，才重新执行发布。

> 注意：有些包可能走额外发布流水线；如果仓库后续增加 workflow，先让流水线完成，不要同时手动 publish 同一版本。当前仓库没有发布 workflow，按本手册手动逐包发布。

## 7. Git tag 与收尾

全部发布并验证后：

```powershell
git status
git tag v0.2.1-alpha.15
git push origin v0.2.1-alpha.15
```

- 当前 workspace 发布**不需要**“发布后恢复 link 开发态”这一阶段；依赖始终是 `workspace:*`，由 pnpm 在发布 tarball 时改写；
- tag 指向发布版本的 workspace 提交；
- 若团队改为按包打 tag，使用包名 + 版本，例如 `@meiyukichan/dsh-magica-castboard@0.2.1-alpha.15`；
- 发布完成后，把最终版本表同步回根 README 的“包地图”。

## 8. 失败处理

- npm 版本号不可覆盖；**发布成功后不要重发同一版本**。
- 若发布内容有错：发布下一个 alpha（例如 `0.2.1-alpha.15`），必要时对错误版本执行 `npm deprecate`；
- 若某个包在依赖顺序中失败：
  - 未成功发布：修复后重试；
  - 已成功发布但依赖未就绪：先确认依赖版本可解析，再继续上层包；
  - 不要为了绕过 registry 延迟而反复 `pnpm publish`。
- 发布本身不校验 registry 中依赖是否已存在；但不要在依赖版本尚不可解析时让消费者安装/放过验证，先等传播完成。
- 不要把 token 写进 Git、README、issue 或 shell 历史；泄露后立即在 npm 上 revoke 并轮换。

## 9. 本次发布检查表（0.2.1-alpha.15）

- [x] workspace 20 个包版本已统一到 `0.2.1-alpha.15`
- [x] `npm whoami` 成功；发布免 2FA 的 token 已配置（或准备好逐次浏览器确认）
- [x] `pnpm -r build` / `pnpm -r typecheck` 通过（必要时 `pnpm -r test`）
- [x] PWA 的 `build/DeepSeek Harness Pwa.exe` 已构建，Rust `cargo test` 通过
- [x] `pnpm pack` 抽查 tarball 的依赖已写成具体版本
- [x] 按第 2 节顺序发布并验证：
  - [x] `spellbook-contract`
  - [x] `event-log`
  - [x] `toolkit`
  - [x] `agent-executor`
  - [x] `imp-contract`
  - [x] `teamwork-contract`
  - [x] `teamwork-store`
  - [x] `teamwork-server`
  - [x] `teamwork-sdk`
  - [x] `teamwork-auth`
  - [x] `teamwork-client`
  - [x] `teamwork-login`
  - [x] `castboard-contract`
  - [x] `castboard-client`
  - [x] `castboard-host`
  - [x] `agent-dsh`
  - [x] `imp`
  - [x] `imp-lark`
  - [x] `pwa`
  - [x] `castboard`
- [x] 所有 `npm view ...@0.2.1-alpha.15 version` 和 `dependencies` 检查通过
- [x] Git tag / README 版本表同步

## 10. 历史记录

### 2026-12-20（0.2.1-alpha.10，旧流程）

根目录独立包通过 `link:` 开发、发布前切 `^0.2.1-alpha.10`、发布后恢复 `link:`；当时 8 个包分别为 spellbook、imp、teamwork、agent-dsh、castboard、imp-lark、pwa、rune。该流程已废弃，保留记录仅用于历史对照。

### 2026-12-21（0.2.1-alpha.11，workspace 流程）

- 20 个 workspace 包全部发布；15 个拆分包首次发布，`castboard`、`agent-dsh`、`imp`、`imp-lark`、`pwa` 由 `0.2.1-alpha.10` 升级。
- 按第 2 节顺序发布；所有包的 `dist-tags.latest` 已验证指向 `0.2.1-alpha.11`；顶层 suite / PWA / imp-lark 依赖均为具体版本，无 `workspace:` / `link:`。
- PWA 首次作为 workspace 包发布，tarball 含 `build/DeepSeek Harness Pwa.exe`。
- 发布准备提交：`dfb9def`；本记录随最终收尾提交打 tag `v0.2.1-alpha.11`。

### 2026-12-25（0.2.1-alpha.12）

- 20 个 workspace 包统一从 `0.2.1-alpha.11` 升级并发布；PWA 独立插件同步发布。
- 按第 2 节依赖顺序发布；所有 `dist-tags.latest` 均指向 `0.2.1-alpha.12`；suite / imp-lark / PWA 的发布依赖均为具体版本，无 `workspace:` / `link:`。
- 发布前全量 build / typecheck / test 通过；PWA Rust `cargo test` 通过；tarball 已抽查依赖改写。
- 发布准备提交：`6099700`；本记录随最终收尾提交打 tag `v0.2.1-alpha.12`。

### 2026-12-28（0.2.1-alpha.13）

- 20 个 workspace 包统一从 `0.2.1-alpha.12` 升级并发布。
- 新增 teamwork `config.json` 的 `prefix` 可配置（默认 `/dsh-teamwork/v1`）；补齐 `agent-executor` 的 Cordis plugin id 为 `dsh-magica-agent-executor`。
- 全量 build / typecheck / test 通过；custom prefix 全协议 E2E 通过（73/73 端点）；PWA Rust `cargo test` 通过；tarball 依赖检查通过。
- 发布准备提交：`b952bdf`；本记录随最终收尾提交打 tag `v0.2.1-alpha.13`。

### 2026-12-30（0.2.1-alpha.14）

- 20 个 workspace 包统一从 `0.2.1-alpha.13` 升级并发布。
- 本轮改动：suite 插件 id 统一；`group_members` 分页/解包/复合数组修复；auth 可提供本机 `mineInstance`；teamwork 配置按 `SDK defaults < auth.config < 本地 config.json` 合并。
- 全量 build / typecheck / test 通过；PWA Rust `cargo test` 通过；tarball 依赖改写与 PWA 外壳检查通过。
- castboard 46 项 E2E：45 项通过，K4 的 `recorded` 分支受单实例限制未能验证；未发现 castboard 发布阻塞项。
- 所有 `dist-tags.latest` 均指向 `0.2.1-alpha.14`；suite / imp-lark / PWA 的发布依赖均为具体版本，无 `workspace:` / `link:`。
- 发布准备提交：`2a48fda`；本记录随最终收尾提交打 tag `v0.2.1-alpha.14`。

### 2026-12-30（0.2.1-alpha.15）

- 20 个 workspace 包统一从 `0.2.1-alpha.14` 升级并发布。
- 本轮改动：移除旧的本地设备身份文件回退逻辑；不再读取外部设备身份文件。
- 全量 build / typecheck / test 通过；PWA Rust `cargo test` 通过；tarball 依赖改写与 PWA 外壳检查通过。
- 所有 `dist-tags.latest` 均指向 `0.2.1-alpha.15`；suite / imp-lark / PWA 的发布依赖均为具体版本，无 `workspace:` / `link:`。
- `0.2.1-alpha.14` 已全部 deprecate，提示升级到 `0.2.1-alpha.15`。
- 修复提交：`e3de62d`；发布准备提交：`e539f51`；本记录随最终收尾提交打 tag `v0.2.1-alpha.15`。
