# 08 · teamwork-client

> 本批实现：把旧 castboard 里的项目管理四页迁成独立的 `teamwork-client` client 插件，并提供一个可由其他 client 插件调用的 tab 注册服务。

## 1. 包边界

| 位置 | 职责 |
|---|---|
| `@meiyukichan/dsh-magica-teamwork-client` host 半侧 | 注册 `/api/teamwork/panel/*` BFF；只注入 `teamwork`，全部数据通过 `ctx.teamwork`，不直接访问 store/server，也不 import castboard 内部实现；`webServer` 是可选依赖 |
| `@meiyukichan/dsh-magica-teamwork-client/client` | 注册 `sidebar.panellist` 与 `main` slot；提供 `ctx.teamworkClient` tab 注册服务；注册四个默认 tab；带独立 zh/en 文案与样式注入 |
| `tab 注册服务` | 只在 client 侧存在；host 不持有 tab 状态 |

## 2. 四个默认 tab

四个 tab 也通过 `ctx.teamworkClient.registerTab()` 注册，不在容器里硬编码：

| id | i18n key | 内容 |
|---|---|---|
| `my-projects` | `teamwork.page.my-projects` | 我参与的项目、排序、搜索、项目详情 |
| `my-issues` | `teamwork.page.my-issues` | 我的 issue、状态筛选、搜索、评论 |
| `my-devices` | `teamwork.page.my-devices` | 我的设备、状态筛选、搜索、新增/删除 |
| `projects` | `teamwork.page.projects` | 项目列表、创建、成员/角色/owner/删除 |

旧 `TeamworkPanel` 的按钮、表单、菜单、抽屉和确认对话框保留；tab 容器外层渲染 tab 条，旧面板内的 tab 条通过 `hideTabs` 隐藏。

## 3. 扩展 API

其他 client 插件注入 `teamworkClient` 后调用：

```ts
import type { Context } from '@deepseek-ai/cordis'
import type { TeamworkTabDefinition } from '@meiyukichan/dsh-magica-teamwork-client'

export const inject = ['teamworkClient', 'locale']
export function apply(ctx: Context): void {
  const dispose = ctx.teamworkClient.registerTab({
    id: 'my-plugin-tab',
    order: 500,
    label: { zh: '我的插件', en: 'My Plugin' },
    component: MyTabComponent,
    // 可选：按下方的注入回调拿组件 props
    // inject: () => ({ ... }),
  })
  ctx.effect(() => dispose)
}
```

- `registerTab` 返回 disposer；同一 id 重复注册直接抛错。
- tab 按 `order` 升序、同序按 `id` 排列。
- `listTabs()` 返回稳定快照；`subscribe()` 订阅变更。
- 服务跟着 `teamwork-client` client fiber 卸载自动回收。

### 3.1 i18n label

`label` 支持三种形态，全部经 DSH locale 解析，不允许组件内自行拼语言：

1. `LocalizedText`：`{ zh: '我的插件', en: 'My Plugin' }`；由 `ctx.locale.resolveText()` 解析。
2. 翻译函数：`() => t('my-plugin.tab.title')`；适合外部插件使用自己的 locale namespace。
3. `teamwork-client` 命名空间 key：`{ key: 'teamwork.page.my-projects', params? }`；四个默认 tab 用这一形态。

外部插件如果用自己的 locale namespace，应优先使用翻译函数或 `LocalizedText`；两种方式都已在真实 3081 中验证。

## 4. Host BFF

前缀：`/api/teamwork/panel`。路由由 `teamwork-client` host 半侧注册，数据全部经 `ctx.teamwork`：

- `GET /auth`
- `GET/POST /projects`、`GET /projects/mine`、`GET/PUT/DELETE /projects/:id`
- `GET/POST /projects/:id/members`、`DELETE /projects/:id/members/:accountId`
- `GET /projects/:id/accounts`、`PUT /projects/:id/owner`
- `GET /devices/mine`、`POST /devices`、`DELETE /devices/:id`
- `GET /issues/mine`、`GET /issues/:id/state`、`GET /issues/:id/cloud-comments`、`POST /issues/:id/comment`

BFF 只返回面板需要的投影（如项目/issue/评论），不向浏览器暴露 token。

## 5. 验收

- 单测：tab 排序、注销、重复 id、订阅通知；zh/en 词典键集一致。
- **真实 3081**：
  - 四个 tab 全部点击；
  - 项目排序/搜索/创建/编辑/成员角色/成员移除/添加/owner 转移/删除；
  - issue 状态筛选（全部 8 项）、搜索、详情、评论发送；
  - device 状态筛选（全部 3 项）、搜索、新增/删除；
  - 所有弹窗的 Cancel/确认、私有项目复选框、重复成员弹窗的 Update role；
  - 外部测试插件通过 `ctx.teamworkClient.registerTab()` 注册 LocalizedText tab 和翻译函数 tab，切换后内容正常；
  - 英文和中文 locale 下内置 tab 与外部 tab 文案都正确；
  - 浏览器无 page error。
- **真实 3080**：已安装到实际 web profile；`/api/teamwork/panel/auth` 返回 `authenticated/yukino`；真实浏览器打开 3080 后四个 tab 全部可见且逐个点击切换成功，真实项目列表可见，无 page error。为不改动 3080 的真实账号数据，写入型按钮的完整点击在 3081 的临时数据目录完成。
