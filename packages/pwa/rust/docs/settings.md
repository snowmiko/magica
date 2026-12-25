# `settings.json` 字段说明

桌面壳（`DeepSeek Harness Pwa.exe`）启动时读取一份 JSON 配置，控制标题栏、端口、logo 和 `dsh web` 的启动方式。

也可以在桌面壳标题栏的 **⋯ → 设置** tab 里改（壳会写同一个文件）。

## 文件位置

```
C:\Users\<你>\.dsh\storages\dsh-pwa\settings.json
```

也就是 `~/.dsh/storages/dsh-pwa/settings.json`。文件/目录不存在时全部用默认值，不报错。

## 完整示例

```json
{
  "barHeight": 32,
  "port": 3080,
  "logo": {
    "light": "C:/Users/<user>/Pictures/logo-light.png",
    "dark": "C:/Users/<user>/Pictures/logo-dark.png"
  },
  "launchCommand": "dsh web --port 3080 --no-open",
  "githubUrl": "https://github.com/snowmiko/magica.git"
}
```

所有字段都可省略。JSON 不支持注释和尾逗号。

## 字段

| 字段 | 类型 | 默认 | 取值范围 | 说明 |
|---|---|---|---|---|
| `barHeight` | 数字 | `32` | 21 ~ 64 | 标题栏高度（px / 逻辑像素，等于 CSS 像素）。页签、按钮、tooltip、菜单、toast 都会跟着它调整 |
| `port` | 整数 | `3080` | 1 ~ 65535 | 桌面壳使用的 `dsh web` 端口。**不写时**会从 `launchCommand` 里的 `--port` 取；两边都写时以 `port` 为准（建议两处保持一致） |
| `logo` | 字符串 **或** 对象 | 内置鲸鱼 SVG | — | 标题栏左上角的 logo，见下文 |
| `launchCommand` | 字符串 | `dsh web --port 3080 --no-open` | — | 桌面壳拉起 `dsh web` 时执行的命令（通过 `cmd /C` 执行）。写 `port` 时默认命令会改用那个端口 |
| `githubUrl` | 字符串 | `https://github.com/snowmiko/magica.git` | `http://` 或 `https://` | 标题栏 GitHub 按钮和菜单打开的地址 |

### `barHeight`

- 范围 21~64，超出范围或不是数字会忽略并回退 32（`shell.log` 里会有记录）。
- 例：`"barHeight": 40`

### `port`

- `"port": 3090` 时，桌面壳会向 3090 端口请求 token、打开 `http://127.0.0.1:3090/`，重启 `dsh web` 时也按这个端口来。
- 例：

  ```json
  {
    "port": 3090,
    "launchCommand": "dsh web --port 3090 --no-open"
  }
  ```

- 只写 `launchCommand` 里的 `--port` 也可以（壳会读出来）。

### `logo`

三种写法：

```json
"logo": "C:/Pictures/whale.png"
```

浅色、深色主题共用这一张（任意 PNG/SVG/ICO）。

```json
"logo": { "light": "C:/Pictures/whale-light.png", "dark": "C:/Pictures/whale-dark.png" }
```

按标题栏当前主题分别使用。

```json
"logo": { "light": "C:/Pictures/whale-light.png" }
```

只写了一张 → 两个主题都用它。

- 支持 `svg` / `png` / `jpg` / `jpeg` / `gif` / `webp` / `ico` / `bmp`；其它扩展名按 `image/png` 处理。
- **用正斜杠 `C:/...` 或双反斜杠 `C:\\...`**（JSON 里单个 `\` 是转义字符）。
- 文件不存在或读不出来：写一条日志，该主题回退内置鲸鱼。
- 默认（不写 `logo` 或两张都空）：内置鲸鱼 SVG，按主题自动着色（深色白、浅色黑）。

### `launchCommand`

- 默认：`dsh web --port 3080 --no-open`。
- 自定义时通过 `cmd /C <命令>` 执行，所以可以直接写 `dsh web --port 3080 --no-open` 这种形式。
- 示例：`"launchCommand": "dsh web --port 3080 --no-open"`

### `githubUrl`

- 默认：`https://github.com/snowmiko/magica.git`。
- 只接受 `http://` / `https://`；空值或非法值回退默认地址。
- 标题栏的 GitHub 图标、`⋯` 菜单里的「GitHub 仓库」、以及标题栏右键菜单的 GitHub 项都使用它，并在 App 内新 tab 打开。
- 设置页里的修改需要重启桌面壳后才由按钮/菜单使用。

## 生效方式

- 桌面壳**启动时**读一次（之后保存在内存里）。改完 `settings.json` 或点壳内设置页的「保存」后，需要**重启桌面壳**才会应用。
- 壳内设置页里改的是草稿：点「保存」才写入文件；直接编辑文件也同理（改完重启桌面壳）。

## 相关文件（不是配置，别手动改）

| 文件 | 位置 | 用途 |
|---|---|---|
| `downloads.json` | `~/.dsh/storages/dsh-pwa/` | 「我的下载」页的记录（桌面壳自动维护） |
| `token.json` / `runtime.json` | `%LOCALAPPDATA%\dsh-magica-pwa\` | token 缓存、上次启动的 dsh web 进程登记 |
| `shell.log` / `dsh-web.log` | `%LOCALAPPDATA%\dsh-magica-pwa\` | 日志 |

## 排查

改完没生效时看 `%LOCALAPPDATA%\dsh-magica-pwa\shell.log` 开头几行，桌面壳启动时会打印读到的配置：

```
配置：C:\Users\...\.dsh\storages\dsh-pwa\settings.json（barHeight=32 port=3080 logoLight=None logoDark=None launchCommand=None）
```

没有这一行 = 文件不存在（全部默认）；有 `logo 读取失败` / `超出范围` 之类的提示就按提示改。
