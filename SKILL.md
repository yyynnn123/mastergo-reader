---
name: mastergo-reader
description: Read-only MasterGo design extractor powered by ego-browser and window.mg. Use when the user shares a mastergo.com/file/... or mastergo.com/goto/... URL (including full copied share text) or asks to inspect MasterGo designs, extract exact CSS/typography/layout tokens, download sliced images/icons (PNG/SVG), or convert MasterGo screens to code without needing a developer seat.
---

# MasterGo Reader (Read-Only · Low-Token · Exact CSS & Slices)

Extracts ground-truth design data directly from a logged-in MasterGo web tab (`window.mg` + `node.exportAsync`) via `ego-browser`, even on **view-only (`仅可查看` / `MCP 不可用`)** accounts.

Why use this instead of raw binary MCPs or dumping raw JSON:
- **Exact truth**: reads real `characters` (not stale layer names), `isVisible` flags, `textStyles`, gradients, mixed border radii, shadows, and `autoLayout`.
- **Slice & icon downloads**: exports full-frame `preview.png`, auto-exports masked `IMAGE` layers at `2x PNG` (plus original `imageRef` CDN URL), and auto-exports small vector icon groups as `SVG` (fallback `2x PNG`).
- **Low token usage**: skips hidden layers/fills, strips default values, collapses icon sub-trees, and emits both compact `summary.json` and ready-to-use `styles.css`.
- **Read-only**: never creates, edits, or deletes anything in the MasterGo file.

## Supported Links

Accepts all of these directly in `--url`:
- Full file URL: `https://mastergo.com/file/<fileId>?page_id=0%3A2&layer_id=40%3A23406`
- Copied container share link: `https://mastergo.com/goto/<code>?page_id=0:2&layer_id=40:23406&file=<fileId>` (or the entire copied share sentence including `邀请您进入《...》`)

## Commands

Run via `node ~/.gemini/config/skills/mastergo-reader/scripts/cli.mjs` (adjust the path if installed elsewhere; requires `ego-browser` running and signed in to MasterGo).

### 1. Extract a design frame (CSS + JSON + preview + slices + icons)

```bash
node ~/.gemini/config/skills/mastergo-reader/scripts/cli.mjs \
  --url "https://mastergo.com/goto/<code>?page_id=0:2&layer_id=<layerId>&file=<fileId>" \
  --design-scale 2 \
  --out "/absolute/output/dir"
```

Useful flags:
- `--search "登录页"` — find a frame/node by name when `layer_id` is absent.
- `--layer "40:23406"` — explicit node ID override.
- `--page "0:2"` — explicit page ID override.
- `--design-scale 2` — divide exported CSS `px` values by `2` (for `750px` mobile 2x drafts → `375px` CSS px). Default `1`.
- `--scale 1` — `preview.png` / slice export scale (default `1` for preview, `2` for image slices via `--asset-scale`).
- `--no-icons` — skip auto-exporting small vector icon groups (still collapses them in `summary.json`).
- `--max-depth 12` — limit tree depth (default `12`).

### 2. List pages and top-level frames

```bash
node ~/.gemini/config/skills/mastergo-reader/scripts/cli.mjs \
  --url "https://mastergo.com/file/<fileId>?page_id=0%3A2" \
  --list-frames
```

### 3. Download any specific slice / cut image

```bash
node ~/.gemini/config/skills/mastergo-reader/scripts/cli.mjs \
  --url "https://mastergo.com/file/<fileId>?page_id=0%3A2" \
  --export-id "<nodeId>" \
  --format png \
  --scale 2 \
  --out "/absolute/output/dir"
```

`--format` supports `png`, `svg`, `jpg`, `pdf`.

### 4. Close the reusable browser task space when finished

```bash
node ~/.gemini/config/skills/mastergo-reader/scripts/cli.mjs --close
```

## Outputs (in `--out`)

| File | Contents |
| :--- | :--- |
| `summary.json` | Compact visible node tree with real `characters`, `css` objects, `imageRef`/CDN URLs, and exported asset relative paths |
| `styles.css` | Ready-to-copy CSS rules derived directly from exact `window.mg` properties and `getWebStyleCodeById` |
| `preview.png` | Exported PNG preview of the target frame |
| `assets/*` | Auto-downloaded masked image cutouts (`2x PNG`) and vector icons (`SVG` / `2x PNG`) |

## Workflow Tips

1. **Keep the tab open between frames**: the script reuses the `mastergo-reader` task space and stays on the same file tab, so reading the next screen takes ~1 second instead of reloading the editor.
2. **Read `summary.json` first, then `preview.png`**: `summary.json` gives exact copy, colors, typography, and layout numbers; inspect `preview.png` once to verify visual alignment before coding.
3. **Verify asset paths**: reference downloaded files in `assets/` instead of inventing placeholder SVGs.
4. **If MasterGo shows a login prompt**: stop and ask the user to sign in inside `ego lite`, then retry the same command.
5. **Cleanup**: call `--close` once the user is done inspecting MasterGo designs.
