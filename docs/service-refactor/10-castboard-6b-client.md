# 10 · castboard 6B client 拆分

> 目标：拆出 `castboard-client`，由顶层壳提供 `ctx.castboardUi`，castboard 不再拥有 teamwork 项目管理页、登录 UI、登录 BFF 或 teamwork 侧栏。
>
> 后续包结构调整见 [12-suite-installer-and-imp-packages.md](12-suite-installer-and-imp-packages.md)：顶层安装壳移至 `packages/suite` 且不再有 client 半边，`castboardUi` 已删除；`castboard-client` 改为自己注册 `sidebar.panellist` + `main`；助手设置页移至 `packages/imp/host` 的 client 半边。以下保留 6B 当时记录。

## 1. 新包与职责

| 包 | 职责 |
|---|---|
| `@meiyukichan/dsh-magica-castboard`（`packages/castboard/shell`） | 顶层 bundle：`cordis.patch.yml` 插入 host/imp/client/agent-dsh 行；client 半边提供 `ctx.castboardUi` |
| `@meiyukichan/dsh-magica-castboard-client`（`packages/castboard/client`） | board 页面、issue 抽屉、交互 overlay、助手设置；通过 `castboardUi.registerPanel` 注册 `castboard` 面板 |
| `@meiyukichan/dsh-magica-castboard-contract` | 新增 browser-safe 子入口 `./wire`、`./interaction-protocol`；host/client 共用协议实现 |

`castboardUi` 负责成对注册 `sidebar.panellist` + `main`：`registerPanel()` 返回 disposer，consumer 用
`ctx.effect` 包住；重复 id 直接抛错。shell 不注册任何 board 页面或业务路由。

## 2. 从 castboard client 删除的内容

- `features/teamwork/*`（teamwork `TeamworkPanel` 页面）
- `features/auth/*`（AuthGate、LoginModal、ServiceErrorModal）
- `data/endpoints/auth.ts`（`/auth`、`/auth/login`、`/auth/register`、`/auth/logout`、`/data-plane`）
- `app/teamwork-icon.tsx`
- `teamwork` panel 注册、`castboard-auth` shell overlay 注册
- `@meiyukichan/dsh-magica-teamwork/client` 的 `UI_CSS` import

保留的 `shell.overlay` 只有 castboard 自己的 interaction inbox；保留的 `settings.section` 只有助手设置。

## 3. 目录结构

```text
packages/castboard/
├── contract/src/{index,imp,ui,wire,interaction-protocol}.ts
├── host/src/*                 # 原 src/host 摊平
├── imp/src/*                  # 原 src/imp 摊平
├── client/src/client/*        # 标准 client 半边
├── client/src/shared/*        # 对 contract 协议子入口的 re-export
└── shell/src/{index,client/index}.ts
```

`teamwork/client/src/client`、`teamwork/login/src/client` 仍保留：这是 host/client 双入口包的标准
client 半边。

## 4. 验证

- `castboard-client` 与 shell 的 typecheck/build/test 通过；根 `pnpm typecheck`、`pnpm test`、
  `pnpm build` 通过。
- 3081 临时 profile `castboard-6b`（顶层 shell 入口）浏览器验证：
  - 侧栏出现「任务面板」，点击后 board 正常渲染旧任务/issue 数据；
  - 「项目管理」仍由 teamwork-client 提供并可打开；
  - 页面无 `pageerror`；
  - castboard 不再出现旧登录弹窗或 teamwork 侧栏。
- 3080 的 `web` profile 仍未改动；46 项 issue 全链路场景回归尚未执行。
