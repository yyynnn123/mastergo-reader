# mastergo-reader

免研发席位、零依赖、低 Token 的 **MasterGo 只读设计稿提取 Skill** —— 基于 `ego-browser` 直读网页端 `window.mg` 真值与 `node.exportAsync()`，让 Agent 精准读取设计稿、获取精确 CSS、自动下载切图和 SVG 图标。

> **TL;DR (EN)**: A zero-dependency, read-only Agent Skill powered by `ego-browser` and MasterGo's web `window.mg` API. Works even on view-only (`仅可查看` / `MCP 不可用`) accounts without a paid developer seat. Extracts accurate text (`characters`), CSS (gradients, mixed radii, shadows, typography, autoLayout), preview PNGs, masked 2x PNG cutouts, and SVG vector icons with minimal token overhead.

---

## 为什么做这个？

| 对比维度 | 官方 Magic MCP | 逆向 `/data` 二进制 MCP | **`mastergo-reader` Skill** |
| :--- | :--- | :--- | :--- |
| **需要研发席位** | 需要（团队版+） | 不需要（需手动贴 Cookie） | **不需要**（复用浏览器登录态） |
| **「仅可查看」账号** | 不可用 | 可读但残缺 | **可用**（网页端完整暴露 `window.mg`） |
| **数据准确度** | 高 | 低（易读成旧图层名、漏隐藏层、新格式 `FRAME` 为 `null`） | **高**（真实 `characters`、`isVisible`、渐变、字体、阴影） |
| **导出切图 / SVG** | 支持有限 | 不支持 | **支持**（自动导出蒙版 2x PNG + SVG 图标 + 整页预览） |
| **Token 开销** | 较高（常驻 Schema + DSL） | 很高（全页树易爆上下文 + 返工） | **低**（按需触发，脚本先过滤隐藏项、剔默认值、折叠图标） |
| **依赖与维护** | 需 Token / 团队项目 | 私有二进制变动易失效、Cookie 会过期 | **零 npm 依赖**，直读标准 `mg.*` API |

## 前置条件

- **Node.js ≥ 18**（零第三方依赖，仅使用 Node 内置模块）
- 已安装并启动 **[ego lite / ego-browser](https://lite.ego.app/)**（且已在浏览器内登录 MasterGo）
- 支持 Skills 的 AI 编码助手（如 Antigravity、Claude Code 等）

> 注意：`ego-browser` 在脚本中通过标准 `ego-browser nodejs` 与浏览器通信；在带沙箱的 Agent 环境中需要放行调用 `ego lite`。

## 安装

推荐通过 [skills.sh](https://skills.sh/) 一键安装（支持 Antigravity、Claude Code、Cursor、Codex 等）：

```bash
# 全局安装
npx skills add yyynnn123/mastergo-reader -g

# 仅安装到当前项目
npx skills add yyynnn123/mastergo-reader
```

> 也可以直接把仓库链接发给支持 Skills 的 Agent，让它帮你安装到对应目录；或手动 `git clone https://github.com/yyynnn123/mastergo-reader.git` 后放入你的 Skills 目录。

## 使用示例

安装好之后，不需要手敲命令，直接在对话里发链接给 Agent 就行。

### 1. 右键设计图「复制容器链接」还原单个页面（最推荐）

在 MasterGo 里右键选中目标画板/容器 → **复制容器链接**（短链 `/goto/...` 或整段分享文案都可以直接贴）：

```text
用 mastergo-reader 读取这个设计稿，按 750 2x 稿还原成 HTML/Vue/React 页面，并自动下载切图和图标：
https://mastergo.com/goto/<code>?page_id=0:2&layer_id=<layerId>&file=<fileId> 邀请您进入《项目名》，点击链接开始协作
```

Agent 会自动：
- 提取精确布局、渐变背景、圆角、阴影和真实文字样式（跳过隐藏层和过期图层名）
- 自动下载带蒙版的 `2x PNG` 图片切图与小图标 `SVG`
- 导出整张画板预览图用于还原后自检

### 2. 直接丢整个设计稿项目链接，按画板名还原

不用提前找 `layer_id`，直接发整个文件链接让 Agent 帮你看有哪些页面和画板：

```text
用 mastergo-reader 看一下这个设计稿里有哪些画板，然后帮我还原「登录页」：
https://mastergo.com/file/<fileId>?page_id=0%3A2
```

### 3. 单独提取切图 / 图标或 CSS

```text
用 mastergo-reader 把这个设计稿里的图标导出成 SVG，背景图导出 2x PNG，并给我一份对应区域的 CSS：
https://mastergo.com/file/<fileId>?page_id=0%3A2&layer_id=<layerId>
```

### 4. 用完关闭复用的浏览器标签页

同一份设计稿在连续读取多张画板时会自动复用同一个标签页（切换画板约 1 秒）；全部完成后可以直接说：

```text
设计稿读完了，帮我关闭 mastergo-reader 的浏览器任务空间。
```

---

<details>
<summary><strong>进阶：脱离 Agent 单独运行 CLI</strong></summary>

在仓库目录内直接调用相对路径 `scripts/cli.mjs`：

```bash
# 提取画板（CSS + 精简 JSON + 预览图 + 切图/图标）
node scripts/cli.mjs --url "<MasterGo 链接或整段分享文案>" --design-scale 2 --out "./out/screen"

# 列出页面与顶层画板
node scripts/cli.mjs --url "<MasterGo 文件链接>" --list-frames

# 按名称查找画板并提取
node scripts/cli.mjs --url "<MasterGo 文件链接>" --search "登录页" --design-scale 2 --out "./out/login"

# 单独导出某个节点切图（png | svg | jpg | pdf）
node scripts/cli.mjs --url "<MasterGo 文件链接>" --export-id "<nodeId>" --format svg --out "./out/assets"

# 关闭复用的 ego-browser 任务空间
node scripts/cli.mjs --close
```

常用参数：`--design-scale 2`（`750` 2x 稿转 `375px`）、`--scale`（预览/切图倍率）、`--asset-scale`（自动导出图片倍率，默认 `2`）、`--max-depth`（树深限制，默认 `12`）、`--no-icons`（关闭自动导出图标）、`--no-preview`（跳过导出预览图）。

</details>

## 输出产物

每次提取都会在输出目录生成以下内容：

```text
<outDir>/
├── summary.json     # 精简可见节点树（真实 text、精确 css、imageRef CDN 地址、切图相对路径）
├── styles.css       # 可直接复制使用的 CSS 类声明
├── preview.png      # 目标画板完整预览图
└── assets/
    ├── <id>_<name>.png   # 自动导出的带蒙版 2x 图片切图
    └── <id>_<name>.svg   # 自动导出的矢量图标（失败时自动回退 2x PNG）
```

## 安全与边界说明

- **严格只读**：脚本仅调用读取与导出接口（`getNodeById`、`getWebStyleCodeById`、`exportAsync`），不会创建、修改或删除设计稿中的任何内容。
- **不收集、不存储 Cookie / Token**：完全复用你在本地 `ego lite` 浏览器中的登录态；配置文件仅写入系统临时目录（`os.tmpdir()`）。
- **合规提醒**：请仅用于你有访问权限的设计稿与日常研发提效，并遵守 MasterGo 服务条款与团队数据安全规范。
- **已知限制**：依赖当前版本 MasterGo 网页端暴露的 `window.mg`；如果官方后续收紧权限或调整前端对象结构，可能需要同步适配。

## License

[MIT](./LICENSE)
