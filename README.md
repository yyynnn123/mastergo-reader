# mastergo-reader

免研发席位、零依赖、低 Token 的 **MasterGo 只读设计稿提取 Skill** —— 基于 `ego-browser` 直读网页端 `window.mg` 真值与 `node.exportAsync()`，一键输出精简节点树、精确 CSS、整页预览图及切图/SVG 图标。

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
- 已安装并启动 **[ego lite / ego-browser](https://ego-browser.ai)**（且已在浏览器内登录 MasterGo）
- 支持 Skills 的 AI 编码助手（如 Antigravity、Claude Code 等）

> 注意：`ego-browser` 在脚本中通过标准 `ego-browser nodejs` 与浏览器通信；在带沙箱的 Agent 环境中需要放行调用 `ego lite`。

## 安装

将仓库放到你的全局 Skills 目录即可：

```bash
git clone https://github.com/yyynnn123/mastergo-reader.git \
  ~/.gemini/config/skills/mastergo-reader
```

或者直接克隆到任意目录，通过 CLI 单独运行：

```bash
git clone https://github.com/yyynnn123/mastergo-reader.git
cd mastergo-reader
node scripts/cli.mjs --help
```

## 快速使用

### 1. 直接丢链接提取整张画板（CSS + JSON + 预览图 + 切图/图标）

支持完整 `/file/...` 链接、MasterGo「复制容器链接」生成的 `/goto/...` 短链，**甚至直接粘贴整段分享文案**：

```bash
node ~/.gemini/config/skills/mastergo-reader/scripts/cli.mjs \
  --url "https://mastergo.com/goto/<code>?page_id=0:2&layer_id=<layerId>&file=<fileId> 邀请您进入《项目名》，点击链接开始协作" \
  --design-scale 2 \
  --out "./out/my-screen"
```

### 2. 列出文件页面与顶层画板

```bash
node ~/.gemini/config/skills/mastergo-reader/scripts/cli.mjs \
  --url "https://mastergo.com/file/<fileId>?page_id=0%3A2" \
  --list-frames
```

### 3. 单独下载任意节点切图（`png` / `svg` / `jpg` / `pdf`）

```bash
node ~/.gemini/config/skills/mastergo-reader/scripts/cli.mjs \
  --url "https://mastergo.com/file/<fileId>?page_id=0%3A2" \
  --export-id "<nodeId>" \
  --format svg \
  --out "./out/my-screen"
```

### 4. 按名称搜索并提取画板

```bash
node ~/.gemini/config/skills/mastergo-reader/scripts/cli.mjs \
  --url "https://mastergo.com/file/<fileId>?page_id=0%3A2" \
  --search "登录页" \
  --design-scale 2 \
  --out "./out/login"
```

### 5. 关闭复用的浏览器任务空间

```bash
node ~/.gemini/config/skills/mastergo-reader/scripts/cli.mjs --close
```

> 同一个设计文件在 `--close` 之前会**复用同一个浏览器标签页**，连续提取多张画板时无需重新加载编辑器，通常只需约 1 秒。

## 参数说明

| 参数 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `--url <url>` | MasterGo 文件 URL、`/goto/` 分享链或整段复制文案 | 必填（与 `--file` 二选一） |
| `--file <id>` | MasterGo 文件 ID | — |
| `--page <id>` | 指定页面 ID（如 `0:2`） | 从 URL 读取 |
| `--layer <id>` | 指定目标节点/画板 ID（如 `40:23406`） | 从 URL 读取 |
| `--search <keyword>` | 在目标页面按名称模糊查找画板 | — |
| `--out <dir>` | 输出目录 | `<tmpdir>/mastergo-reader-out/<id>` |
| `--design-scale <n>` | CSS `px` 缩放除数（`750` 2x 稿转 `375px` 传 `2`） | `1` |
| `--scale <n>` | `preview.png` 及 `--export-id` 位图导出倍率 | `1` |
| `--asset-scale <n>` | 自动导出图片/蒙版切图倍率 | `2` |
| `--max-depth <n>` | 节点树最大展开深度 | `12` |
| `--no-icons` | 不自动导出小矢量图标组（仍会折叠省 Token） | 开启自动导出 |
| `--no-preview` | 跳过导出整页 `preview.png` | 开启预览导出 |
| `--list-frames` | 仅列出页面与顶层画板 | `false` |
| `--export-id <id>` | 单独导出指定节点切图 | — |
| `--format <fmt>` | 切图格式：`png` / `svg` / `jpg` / `pdf` | `png` |
| `--close` | 关闭复用的 `ego-browser` 任务空间 | `false` |

## 输出目录结构

```text
out/my-screen/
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
